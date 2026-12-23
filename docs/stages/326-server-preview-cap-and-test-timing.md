# 326: Preview slots per app, HTTPS-only enrollment and server test timing

- Status: completed; reviews are in [stage 327](327-server-preview-cap-and-test-timing-reviews.md) and [stage 334](334-server-preview-cap-and-test-timing-review-round-2.md)
- Started / last updated: 2026-12-23 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `12923f32-d591-4729-a5a6-d2413b0ee56d`
- Agent/task/thread identifiers: one T3 thread, started by the coordinator, did this stage itself
- Provider/model/effort: Claude Code, `claude-opus-5-6`; effort unverified
- Workspace/branch and starting commit: `fix/server-preview-cap-and-test-timing` at `814cb86`
- Scope and acceptance criteria: fix [#59](https://github.com/WilsonXY/storagi/issues/59), [#60](https://github.com/WilsonXY/storagi/issues/60), [#61](https://github.com/WilsonXY/storagi/issues/61) and [#62](https://github.com/WilsonXY/storagi/issues/62) in one PR. Two apps in one process must not share preview slots, the server suite must pass repeatedly under CPU load, and `npm run format:check` and `npm run check` must pass.

## Coordinator's plan

The coordinator checked the issues left by the comment audit (stage 295) against `main` at `814cb86` and split them over four threads, stages 326 to 333.

| Issues | Work |
| --- | --- |
| #59, #60, #61, #62 | this stage |
| #65 | the Text Refresh check in `scripts/acceptance-text-browser.test.ts` |
| #67 | a bulk delete endpoint, for deletes sent when the page closes |
| #69 | held renders during a swipe, `web/src/gestures.ts` and its callers |

Not taken: #63 and #64 (scripts that run only by hand, outside CI), #66 (it would mostly test our own copy of systemd's parser) and #68 (previews are already scaled to at most 640 px, so 20 of them hold about 33 MB).

## Decisions

- **`allowInsecureRequests` is not needed (#60).** In the installed openid-client 6.8.8 it only sets `tlsOnly = false`, which lifts the HTTPS check on requests the library sends and on the provider endpoints it builds login and logout URLs from. Google's endpoints are all HTTPS. `authorizationCodeGrant` reads the callback URL's parameters with `validateAuthResponse` and uses the rest of the URL as `redirect_uri`; neither step checks its protocol.
- **One wait limit, 15 seconds.** `server/test/waits.ts` holds `until`, `untilWritten` and `promptly` (moved from the download test). They return as soon as the condition holds, so the limit costs time only when a test fails. No injected clocks or serial groups were needed.
- **The 15 s limit stays below the server's own 20 s limit on ffmpeg**, so a cancelled preview that is not killed still fails its test. The 20 s start a little earlier, so on a machine that needs more than about 5 s for the steps between, the test could miss that fault. It could fail a working server only if the held previews pass 20 s.
- **Left alone:** `delay(20)` twice in `interruption.test.ts` and `delay(50)` in `download-lifecycle.test.ts`, which show that something does not happen, and the lock-drain limits from stage 295.

## Changes

- `server/src/app.ts`: each `createApp` owns its preview slot count. Still two slots, then a 503.
- `server/src/enroll.ts`: `allowInsecureRequests` is gone.
- `server/test/preview.test.ts`: the stand-in ffmpeg blocks until the test lets go, instead of sleeping for one second, so the test waits for real states. One new test runs two apps side by side.
- `server/test/enroll.test.ts`: new test that enrollment never sends the code to an `http://` token endpoint.
- `server/test/interruption.test.ts`, `direct.test.ts`, `download-lifecycle.test.ts`: the nine one-second polls use the shared waits. In `direct.test.ts` the 2, 3 and 5 second limits on things that should happen now use `promptly` or a 20 second request limit; the two remaining 10 second request limits, in `download-lifecycle.test.ts` and `preview.test.ts`, became 20 and 15 seconds. The three polls in `direct.test.ts` also fail now when the bytes never arrive; before, they carried on silently.
- The idle-timeout test had a second race: its shortened 100 ms timer ran while the test was still deleting the file. The timer now starts after the check that the quota is still held.
- [ADR 0015](../adr/0015-shell-and-os-behaviour-the-scripts-rely-on.md) names the shared waits.

## Verification

On the owner's remote 4-core box, through `remote-run.sh`:

- **Seen failing first:** the two-app test (`503 !== 422`) and the HTTP token endpoint test (one token request sent, none expected).
- **The original `preview.test.ts` from `814cb86`** passes unchanged against the new server code.
- **Faults put in on purpose, each caught:** not killing a cancelled ffmpeg, never freeing a slot, and a download idle timeout that does nothing.
- **Under load, full server suite:** 12 of 12 runs passed on the first commit and 8 of 8 on the reviewed code. Four suites ran at once beside eight busy loops, load average 26 to 36.
- **Heavier load, the four changed timing files only:** 3 of 3 runs passed beside 40 busy loops, load average up to 48. This ran just before the last test edits in `2c20916`.
- **`main` passed too** under the same loads (8 of 8 full, 3 of 3 heavier). The old one-second limits were not caught failing here, so this change removes a risk that was read from the code, not a failure that was reproduced.
- `npm run format:check` and every part of `npm run check` pass on `2c20916` (parts run side by side): comments 8, server 99, web, cli 19, acceptance 11, deploy 155, type checks and builds. CI runs `npm run check` as one command on the PR.

## Findings and limitations

- **For the owner:** #60 asks for one real Google enrollment (`docs/setup.md`) to confirm it still completes. It was not attempted, so #60 stays open.
- `preview.test.ts` stays alive about 20 seconds after its tests, before and after this change: when ffmpeg is missing, Node never clears the `spawn` timeout timer. Not changed here.

## Handoff

Open the PR, wait for CI and report to the coordinator thread. The owner merges, then runs one real enrollment to close #60.
