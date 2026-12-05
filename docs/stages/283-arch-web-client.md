# 283: Architecture follow-up, web request module

- Status: completed
- Started / completed: 2026-12-05 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `b29321d7-0508-4179-91fb-3ef4ac414560`, plan in [stage 280](280-architecture-plan.md) (row 1, interface default 1)
- Agent/task: delegated implementer, Claude Code subagent `agent-adda243d7f18af5f6` under session `615f4e60-dd31-4609-8f4b-27636be6bf14`
- Provider/model/effort: Claude `claude-opus-5-5`, effort high, from this agent's own log under `"$HOME/.claude/projects/"` (every assistant turn records `"model":"claude-opus-5-5"` and `"effort":"high"`)
- Workspace/branch and starting commit: `t3/arch-1-web-client` from `t3/arch-0-docs` at `e647bdf`
- Scope and acceptance criteria: one web request module owns the rules for talking to the server (CSRF, 401/403 lock, offline, 304, 404/410), used by the dashboard, Text, Agents, downloads and the tus hooks. Behaviour unchanged. Existing web tests stay green, changed only where the old call shape disappears. One focused test file for the module. `npm run format:check` and `npm run check` pass.

## Decisions

- **Interface as planned, plus one getter.** `createRequest({ fetch, csrf, onLocked, onOffline, keepalive })` returns `request(path, { method, body, headers, signal, gone, notModified, listing })`. `keepalive: () => boolean` is the one addition: the dashboard's `leaving` flag must reach Text's DELETEs too, and a getter in the config means neither Text nor the Inbox has to pass it on every call. Failed calls still throw an `Error` with `status`.
- **Callers say what used to be path checks.** `notModified: true` replaces `path === '/api/texts'` for 304; `listing: true` replaces the `/api/files`/`/api/texts` check that leaves recovery to the shared refresh; `gone` replaces the `startsWith('/api/texts/')` message choice.
- **404/410 without `gone` now shows the server's error instead of the Inbox wording.** Every 404/410 the dashboard can see was traced: Inbox and Text DELETE swallow 404/410; Agents' `message()` overrides 404 and its DELETE swallows it; the server's only other 410 is `DELETE /api/texts/:id` for an expired text (`server/src/storage.ts`), which Text's DELETE also swallows; `GET /api/files`, `GET`/`POST /api/texts`, `PUT /api/settings`, `POST /auth/logout` and `GET /api/agents` only 404 if the route is missing. So the only visible 404/410 message is a download's, which passes the same Inbox text. The Text message ("This text expired or was removed…") could never reach the screen and was dropped.
- **One offline rule, 507 excluded everywhere.** `offline(status)` is `!status || (status >= 500 && status !== 507)`. The server sends 507 only from the tus store (`storage.reserve` from the tus `create`, and the disk-headroom guard in the tus `write`), so the dashboard's own requests (files, texts, settings, agents, logout, download) can never receive it; excluding it there changes nothing. The shared refresh's "is this failure offline?" check uses the same helper. Caveat: a proxy in front of the server (Tailscale Funnel) could in theory invent a 507; it never has and would be a full-disk message, not an outage.
- **One CSRF rule, matching the server.** `needsCsrf(method)` is true for everything except GET, HEAD and OPTIONS, which is exactly what `server/src/app.ts` checks. The dashboard used "not GET" and tus used "POST, PATCH or DELETE"; for the methods each actually sends (GET/POST/PUT/DELETE and HEAD/POST/PATCH/DELETE) both give the same answers as before.
- **tus keeps its own HTTP calls** and imports `CSRF_HEADER`, `needsCsrf`, `sessionExpired` and `offline`. `onAfterResponse` keeps its "only a real 5xx" guard (`status && offline(status)`), so a status-0 response there still goes through `onShouldRetry`/`onError` as before.
- **Error bodies ride on the error as `body`.** The old error carried `deleteCount`, a retention-only field; the module now attaches the parsed JSON body and the retention save reads `body.deleteCount`.
- **Two calls stay on raw `fetch`, on purpose:**
  - `GET /api/session` at startup: 401/403 there means "not signed in" (sign-in page without the expired banner), it runs before a CSRF token exists, and a failure shows the startup retry button rather than Offline.
  - The Hover preview's 4 KiB text read: any failure must quietly fall back to "no preview". Through the module, a 401 would lock the page, a 5xx or network error would flip Offline, and a success would clear Offline, all for a hover.
  - Downloads already went through `request()` and still do; streaming works because the module returns the `Response` untouched.
- **No per-endpoint methods or types,** as planned; stage 280 row 6 brings shared types.

## Changes

- `web/src/request.ts` (new): `createRequest`, the `Request`/`RequestOptions` types, and the `CSRF_HEADER`, `needsCsrf`, `sessionExpired` and `offline` rules.
- `web/src/dashboard.ts`: the in-file `request()` (about 55 lines) and the Text/Agents adapter lambdas are gone; callers use the options object. Download passes `gone`, the Inbox listing passes `listing`, the retention conflict reads `body.deleteCount`, and the shared refresh uses `offline()`.
- `web/src/text-shelf.ts`, `web/src/agents.ts`: their own `Request` types replaced by the module's; calls use the options object; Text's refresh passes `notModified` and `listing`.
- `web/src/transfers.ts`: CSRF, expiry and offline checks use the module's rules.
- `web/tests/request.test.ts` (new): CSRF on writes only and the method rule, JSON body and headers, keepalive, 401/403 lock, network error vs abort, 5xx offline vs 507, recovery vs `listing`, 304 with and without `notModified`, 404/410 with and without `gone`.
- `web/tests/text-shelf.test.ts`: the mock `request` and four assertions follow the new call shape; the eleven "no DELETE sent" checks now read `x[1]?.method` (comparing the options object to `'DELETE'` would have passed vacuously). No other test changed.
- `web/README.md`: one paragraph names `src/request.ts` and its rules.

Commits: the `refactor(web)` commit and the `docs(stages)` commit on `t3/arch-1-web-client`.

## Verification

- `npx --yes prettier@3.9.10 --write` on the changed TypeScript files, locally.
- On the remote box via `remote-run.sh`, from the worktree: `npm run setup`, `npm run format:check` (all files pass), then `vitest run` on the request, text-shelf, transfers, dashboard, agents, retention and session-resume test files (7 files, 179 tests passed) and `tsc --noEmit` in `web` (passed).
- Full `npm run setup && npm run format:check && npm run check` on the remote box (it ran there, not the local fallback), on the tree committed as `222e926`: exit 0. Format check clean; server 75/75, web 17 files and 214/214 tests, cli 17/17, acceptance 11/11, deploy 154/154; the three type checks and three builds passed.
- After review (coordinator, stage 284): the branch was rebased onto the fixed docs branch (refactor now `67ebdb7`); review fixes `0cd90e5` and `329cf64` followed. The full `npm run format:check && npm run check` passed again on `0cd90e5` on the remote box (server 75, web 214, cli 17, acceptance 11, deploy 154, three type checks and builds). `329cf64` adds only one test, which fails with the null-body fix reverted and passes with it (`vitest run tests/request.test.ts`, 7/7).
- The two CI browser checks (`scripts/acceptance-text-browser.test.ts`, `scripts/acceptance-retention-browser.test.ts`) were not run: they need a pinned Playwright Chromium and ffmpeg installed on the box, which this stage did not set up. CI runs them on the PR.

## Findings and limitations

- jsdom prints "Not implemented: HTMLMediaElement.prototype.pause/load" during the dashboard tests when the Hover preview tears down a video. It is noise from the existing preview code, not a failure, and this stage did not touch it.
- The startup session check and the Hover preview still call `fetch` directly (reasons above). Stage 280 row 3 moves the Hover preview into its own module; it can keep the raw read.
- Text's send-error wording (`status < 500` shows the server's message) and Agents' "couldn't reach the host" (`!status`) are message choices, not offline decisions, and were left alone.

## Handoff

PR 1 of the stack, based on `t3/arch-0-docs`. Ready for the four-reviewer review. Row 2 (deferred delete) and row 3 (dashboard split) can build on `request(path, options)` and the `gone` option.
