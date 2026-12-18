# Storagi dashboard

Plain TypeScript, Vite and tus-js-client. Node 22+.

```sh
npm ci
npm test
npm run typecheck
npm run build
```

The service serves `dist/` on its own origin with tiered HTTP caching, `ETag`/`304`, and static Brotli/Gzip compression. Production fetches `/api/session` (which includes the initial `shelf` listing when authenticated, falling back to `/api/files` when absent) and lazily loads `KoiMark` and `tus-js-client` only when needed. All service requests use same-origin cookies. `src/request.ts` holds the rules for talking to the service: every method except GET, HEAD and OPTIONS carries the session CSRF token, 401/403 shows sign-in, and no answer or a 5xx other than 507 shows Offline. The dashboard, Text and Agents call through it; tus uploads use the same CSRF, expiry and offline rules. `src/deferred-delete.ts` holds the Inbox's and Text's delete lifecycle (Confirm, then Deleted with Undo for the four-second grace, then Deleting): it sends the DELETEs when the grace ends or the page closes, never twice for one item, and counts a 404 or 410 as deleted. `src/retention-setting.ts` holds the Settings retention picker and its save, including the confirmation when a shorter policy would delete items; `src/hover-preview.ts` holds the Hover preview of Inbox rows. Response types and shared constants come from the server's `../server/src/contract.ts`, which Vite bundles (the dev servers allow that one file outside `web/`). There are no production mock/auth settings.

Uploads run one file at a time with 8 MiB chunks. Paused files yield their slot to queued files. tus saves unfinished URL fingerprints in browser storage; after closing/reloading, choose the same original file in the same browser to resume. Completed fingerprints are removed so a later identical upload is a separate copy. Clearing site storage, private browsing, or selecting a modified file can prevent recovery. Keep the tab open; mobile background execution is not guaranteed. Server partials expire after 24 hours of inactivity. Cancel asks the server to terminate the partial and release its reservation; if offline, retry cancel or allow the partial to expire.

An expired session stops the entire queue and shows sign-in. Resume HEAD 401/403 responses preserve the saved tus URL: sign in and reselect the same original file to continue at the server's offset without creating another reservation. A missing/expired partial (HEAD 404/410) follows tus's normal fresh-upload path. `tests/session-resume.test.ts` runs the installed tus-js-client 4.3.1 browser client, file reader and WebStorage with a synthetic HTTP transport to check these flows and fresh-session CSRF use.

## Synthetic browser acceptance harness

```sh
mkdir -p "$HOME/.cache/storagi/tmp"
TMPDIR="$HOME/.cache/storagi/tmp" npm run test:preview
```

Loopback-only `http://127.0.0.1:5174`, strict port. The dashboard is real; service/authentication/files are synthetic and labelled in the page banner. Do not treat this as real Google/service/deployment proof. The separate `tests/vite.mock.config.ts` is never loaded by production build. It is a hand-written copy of part of the service: it has no Text, Settings or preview routes, so Text, the retention setting and re-encoded Hover previews can't be exercised with it; use the real-service browser tests (`scripts/acceptance-*-browser.test.ts`) for them. No production authentication bypass exists. Do not leave this test server running when finished.

The harness starts authenticated with sample Inbox metadata, including duplicate filenames. Fixture downloads send Content-Length for streamed progress and contain labelled synthetic text, **not** the represented large files. Newly uploaded synthetic files (up to 64 MiB) are kept in memory and download their actual bytes. PATCH responses wait 600 ms so pause/resume can be exercised. Synthetic state is erased on process exit.

Browser `fetch` controls (test server only):

- `POST /__test/offline`, JSON `{ "offline": true }` (or false): every `/api/*` request returns 503 while offline. Use Retry now or wait for the ten-second countdown to recover after clearing it.
- `POST /__test/reset`: reset authenticated session, sample files, budget, failures and partials.
- `GET /__test/state`: inspect synthetic budget/reservations, partial IDs/sizes/offsets and the latest 100 upload requests (method/path/offset), without file contents or credentials.
- `POST /__test/session`, JSON `{ "authenticated": false }`: simulate session expiry. Refresh the page or attempt a transfer to observe the lock screen. Synthetic Google login immediately unlocks this harness.
- `POST /__test/quota`, JSON `{ "budgetBytes": 1 }`: simulate exhausted budget. Click Refresh to show the full-shelf notice; uploads return 507.
- `POST /__test/failure`, JSON `{ "status": 410 }`: inject upload failure (except DELETE); use 0 to clear. Supports checking expired partial/session/storage/network-server error messages.
- `POST /__test/resume-auth`, JSON `{ "status": 401 }` (or 403): expire the session on the next upload HEAD, returning that status once while retaining the partial. Synthetic Google login preserves partials; reset clears them. For resume proof: upload/pause after a chunk, record state and browser tus storage, arm this control, reload/reselect, check login and unchanged reservation/fingerprint, sign in/reselect, then verify HEAD/PATCH use the original ID/offset with no extra POST. Repeat for 403. Use synthetic files up to 64 MiB.

Synthetic files/artifacts only. Acceptance screenshots should retain the synthetic banner. Useful viewport checks: 390×844, 728×900, 1440×1000. Interactions: search a missing name and clear it; compare duplicate suffixes; open/cancel/confirm delete; download; upload a 24 MiB synthetic file, pause/resume, cancel; reselect after reload; expire the mock session; exhaust quota. Coordinator owns actual integrated service checks and review/PR.

Single downloads use a save picker and streamed progress when available on desktop Chromium; phones and browsers without that API use browser downloads. Selection downloads use ordinary links; browsers may ask to allow multiple downloads. Streamed downloads have Cancel, with no pause/resume.

## Adjustable retention browser proof

After building the dashboard, run the focused real-service flow with the optional local Playwright/Chromium prerequisites documented in `scripts/acceptance-browser.mjs`:

```sh
npm run build --prefix web
TMPDIR="$HOME/.cache/storagi/tmp" server/node_modules/.bin/tsx --test scripts/acceptance-retention-browser.test.ts
```

It starts an isolated loopback service with a signed synthetic identity and empty file fixtures, exercises Settings saves and native Cancel/Escape confirmation, advances the clock to increase the deletion count, and checks a separate browser context sees the saved policy. It captures labelled screenshots at 1440, 728 and 390 pixels under ignored `artifacts/retention/`, then closes the browser/service and removes its temporary data. Real Google authorization and production data are never used. The ordinary repository check does not require these optional browser binaries.
