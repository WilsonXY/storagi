# Storagi dashboard

Plain TypeScript, Vite and tus-js-client. Node 22+. From the repository root (the tests start the real service, so they need the `server` packages too):

```sh
npm run setup
npm test --prefix web
npm run typecheck --prefix web
npm run build --prefix web
```

The service serves `dist/` on its own origin with tiered HTTP caching, `ETag`/`304`, and static Brotli/Gzip compression. Production fetches `/api/session` (which includes the initial `shelf` listing when authenticated, falling back to `/api/files` when absent) and lazily loads `KoiMark` and `tus-js-client` only when needed. All service requests use same-origin cookies. `src/request.ts` holds the rules for talking to the service: every method except GET, HEAD and OPTIONS carries the session CSRF token, 401/403 shows sign-in, and no answer or a 5xx other than 507 shows Offline. The dashboard, Text and Agents call through it; tus uploads use the same CSRF, expiry and offline rules. `src/deferred-delete.ts` holds the Inbox's and Text's delete lifecycle (Confirm, then Deleted with Undo for the four-second grace, then Deleting): it sends the deletes when the grace ends or the page closes (several files in one request, see [ADR 0010](../docs/adr/0010-deferred-delete-flushes-on-page-close.md)), never twice for one item, and counts a 404 or 410 as deleted. `src/retention-setting.ts` holds the Settings retention picker and its save, including the confirmation when a shorter policy would delete items; `src/hover-preview.ts` holds the Hover preview of Inbox rows. Response types and shared constants come from the server's `../server/src/contract.ts`, which Vite bundles (the dev servers allow that one file outside `web/`). There are no production mock/auth settings.

Uploads run one file at a time with 8 MiB chunks. Paused files yield their slot to queued files. tus saves unfinished URL fingerprints in browser storage; after closing/reloading, choose the same original file in the same browser to resume. Completed fingerprints are removed so a later identical upload is a separate copy. Clearing site storage, private browsing, or selecting a modified file can prevent recovery. Keep the tab open; mobile background execution is not guaranteed. Server partials expire after 24 hours of inactivity. Cancel asks the server to terminate the partial and release its reservation; if offline, retry cancel or allow the partial to expire.

An expired session stops the entire queue and shows sign-in. Resume HEAD 401/403 responses preserve the saved tus URL: sign in and reselect the same original file to continue at the server's offset without creating another reservation. A missing/expired partial (HEAD 404/410) follows tus's normal fresh-upload path. `tests/session-resume.test.ts` runs the installed tus-js-client 4.3.1 browser client, file reader and WebStorage with a synthetic HTTP transport to check these flows and fresh-session CSRF use.

## Local demo

```sh
npm run setup
npm run test:preview --prefix web
```

Run both from the repository root; the demo needs the `server` and `web` packages installed, but no build. Open `http://127.0.0.1:5174` and choose **Continue with Google**, or open `http://127.0.0.1:5174/auth/login` to go straight to the signed-in shelf. The port is strict; append `-- --port 5192` to use another. The demo signs in anyone who opens it, so it refuses to start on any address except `127.0.0.1`.

The dashboard comes from source through Vite. Behind it is the real service from `server/src`, so every route (Inbox, Text, Settings, Hover previews, agents, direct transfers) behaves as it does in production, and a new server feature appears without touching the demo. Editing a server file restarts the demo with fresh samples. Only these parts are synthetic:

- **Google.** The service runs its real sign-in, session and CSRF code against a signed test identity, "Synthetic Owner". Nothing contacts Google and the production code has no bypass.
- **Data.** Five sample files (two share a name, one came from an agent), two texts and two connected agents live in a new folder under `"$HOME/.cache/storagi/tmp"`, which is deleted when the demo stops (a forced kill, `kill -9`, leaves it; delete it by hand). The zip samples are sparse: they take almost no disk space and download as mostly zero bytes. Uploads are stored for real until then.
- **The page banner** and the test controls below.

[`scripts/synthetic-service.ts`](../scripts/synthetic-service.ts) starts the service; `tests/vite.preview.config.ts` adds the dashboard, banner and controls. Neither is loaded by the production build. `tests/preview.test.ts` checks the sign-in, Inbox, Text, Settings and controls in `npm test`. This is not proof of real Google, HTTPS or deployment behaviour.

Scripts that need a signed-in browser without the demo can use the same startup. It serves the built dashboard (`npm run build --prefix web`) on a free loopback port:

```ts
const { app, origin, signIn, close } = await startSyntheticService();
await addSamples(app.storage);
await context.addCookies([(await signIn()).cookie]);
```

### Test controls

These exist only in the demo. Changing anything needs POST, and requests from another site's page are refused. Each returns the state described under `GET /__test/state`.

- `GET /__test/state`: whether any session is live, space used and reserved, Partial uploads (ID, size, offset) and the upload requests since the last reset, without file contents or credentials.
- `POST /__test/reset`: start the service again with an empty folder and fresh samples. This signs you out, and an upload in progress fails instead of reporting success.
- `POST /__test/expire-session`: end every session. Refresh the page or start a transfer to see the lock screen.
- `POST /__test/offline`, JSON `{ "offline": true }` (or false): answer every `/api/*` request with 503.
- `POST /__test/quota`, JSON `{ "budgetBytes": 1 }`: change the Budget. Refresh to see the full-shelf notice; the service refuses uploads with 507.
- `POST /__test/failure`, JSON `{ "status": 410 }`: answer upload requests (except DELETE) with this status; 0 clears it.
- `POST /__test/resume-auth`, JSON `{ "status": 401 }` (or 403): make the service refuse the next upload HEAD, by ending every session (401) or sending it a foreign Origin (403). The Partial upload is kept, so signing in and choosing the same file resumes it.

Responses to upload PATCH requests wait 600 ms so that pause and resume can be exercised. Browsers that support direct transfers skip PATCH; the acceptance scripts turn WebRTC off to test the tus path.

With the demo running, `node scripts/acceptance-browser.mjs` and `node scripts/acceptance-transfer-panel.mjs` drive it in Chromium; see [verification](../docs/verification.md#optional-manual-checks).

Single downloads use a save picker and streamed progress when available on desktop Chromium; phones and browsers without that API use browser downloads. Selection downloads use ordinary links; browsers may ask to allow multiple downloads. Streamed downloads have Cancel, with no pause/resume.

## Adjustable retention browser proof

After building the dashboard, run the focused real-service flow with the optional local Playwright/Chromium prerequisites documented in `scripts/acceptance-browser.mjs`:

```sh
npm run build --prefix web
TMPDIR="$HOME/.cache/storagi/tmp" server/node_modules/.bin/tsx --test scripts/acceptance-retention-browser.test.ts
```

It starts an isolated loopback service with a signed synthetic identity and empty file fixtures, exercises Settings saves and native Cancel/Escape confirmation, advances the clock to increase the deletion count, and checks a separate browser context sees the saved policy. It captures labelled screenshots at 1440, 728 and 390 pixels under ignored `artifacts/retention/`, then closes the browser/service and removes its temporary data. Real Google authorization and production data are never used. The ordinary repository check does not require these optional browser binaries.
