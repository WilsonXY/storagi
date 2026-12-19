# 321: Local demo on the real service

- Status: completed
- Started / last updated / completed: 2026-12-19 (Asia/Kuala_Lumpur)
- Coordinator thread: this T3 thread, started by T3 thread `294561df-04e5-4456-82b2-36a25dac4a0d`
- Agent/task/thread identifiers: the coordinator implemented this single stage itself; independent reviewers are in [stage 322](322-real-service-demo-reviews.md)
- Provider/model/effort: Claude Code, `claude-opus-5-5` (`effort: medium`, from the session log)
- Workspace/branch and starting commit: `t3/real-server-preview` at `e528b87`
- Scope and acceptance criteria: `npm run test:preview` in `web/` must run the real service with a synthetic owner, so it cannot fall behind it. Text, Settings and Inbox work in a browser; browser acceptance scripts pass with equivalent coverage; the hand-written API routes are gone; `web/README.md` matches. No login bypass or test control in production, loopback only, synthetic data only. The startup must be reusable for a separate recordings task, with no recording tooling here.

## Decisions

- **Real service inside Vite.** The demo hands `/api`, `/auth` and `/cli` requests to the server returned by `createApp`. The dashboard still comes from source, so no build is needed. Vite treats the imported server files as part of its config and restarts the demo when one changes.
- **Sign-in through the real routes.** Only Google is replaced: the synthetic service makes `auth.begin()` return its own `/auth/callback` address instead of Google's. Continue with Google then signs a person in with the real flow cookie, signed identity, session and CSRF token. Playwright can open `/auth/login` or add the cookie from `signIn()`. Pointing the OpenID client at a local consent page was tried first and dropped, because the client refuses a non-HTTPS address unless its checks are relaxed.
- **Reset restarts the service** with an empty folder instead of clearing known tables, so a future feature is reset too. Reset and session expiry therefore sign the browser out, as in production.
- **Test controls act on the real service.** 401 and 403 on resume are the service's own answers (sessions removed, foreign Origin). Only `offline` and `failure` invent a response.
- **The 600 ms PATCH delay holds the response, not the request.** Holding the request hid a browser's abort from the service: a paused chunk was written late and the resumed one got 409.
- **Samples are small or sparse files**, because the service serves real bytes. The old samples only claimed to be gigabytes.

## Changes

- `scripts/synthetic-service.ts` (new): `startSyntheticService()` and `addSamples()`. The Text, retention and service browser tests use it instead of their own copies of the setup.
- `web/tests/vite.preview.config.ts` replaces `web/tests/vite.mock.config.ts`: banner, test controls and hand-off only.
- `web/tests/preview.test.ts` (new): sign-in, Inbox, Text, Settings, agents, every control and loopback binding. It runs in `npm test`, so CI now covers the demo.
- `web/tests/font-build.test.ts`: the production build contains no banner text or test control path.
- `scripts/acceptance-browser.mjs` and `scripts/acceptance-service-browser.test.ts`: updated for the current dashboard (below).
- `server/test/helpers.ts`: the test identity also accepts its nonce inside the synthetic code, so overlapping sign-ins work.
- `web/README.md`, `docs/verification.md`, `docs/setup.md`.

## Verification

Run through `remote-run.sh` on the cloud box:

- `tests/preview.test.ts` was first run against the old fake and failed on the missing Text and Settings routes; it passes now.
- `npm run check`: exit 0 (comments 8, server 97, web 264, CLI 19, HTTP acceptance 11, deploy 155, type checks, builds).
- `acceptance-browser.mjs` 10/10 flows, `acceptance-transfer-panel.mjs`, `acceptance-service-browser.test.ts`, `acceptance-retention-browser.test.ts` and `acceptance-text-browser.test.ts` pass in Chromium.
- Demo walkthrough in Chromium: sign-in, Inbox, image Hover preview, a direct (WebRTC) upload with no PATCH, sending a text, saving 1-day retention with its delete confirmation, and reset at 390 px. No page errors and no request to another host. Sign-in also works in Firefox.
- Editing `server/src/app.ts` while the demo ran changed its answers without a restart by hand. Ctrl-C, SIGTERM and a closed terminal (SIGHUP) leave no data folder behind. `--host` refuses to start.

## Findings and limitations

- `acceptance-browser.mjs` (0 of 10 flows) and `acceptance-service-browser.test.ts` already failed on `e528b87`. They are not in CI and predate the current dashboard: row and lock-screen markup, inline delete with Undo, the sign-out confirmation, 32 MiB chunks (24 MiB files no longer gave a chunk to pause between) and direct transfers, which skip PATCH. The same flows are covered with updated selectors and 72 MiB files, with WebRTC turned off.
- Safari was not tried. It may refuse the service's `Secure` cookie over plain HTTP.
- `acceptance-browser.mjs`, `acceptance-transfer-panel.mjs` and `acceptance-service-browser.test.ts` remain manual. CI runs the Text and retention browser tests.

## Handoff

Independent reviews in [stage 322](322-real-service-demo-reviews.md), then PR and CI. The recordings task can import `startSyntheticService()` or open `/auth/login` on the demo.
