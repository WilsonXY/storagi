# 328: One Refresh click, one Text read

- Status: completed
- Started / completed: 2026-12-23 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 `12923f32-d591-4729-a5a6-d2413b0ee56d`
- Agent/task/thread identifiers: one T3 thread did this stage; its reviewers are in [stage 329](329-text-refresh-check-reviews.md)
- Provider/model/effort: Claude `claude-opus-5-6`, effort high, as reported by T3 Code; session logs not checked
- Workspace/branch and starting commit: `fix/text-refresh-check`, from `814cb86`
- Scope and acceptance criteria: [issue #65](https://github.com/WilsonXY/storagi/issues/65). `scripts/acceptance-text-browser.test.ts` clicks Refresh once, with no Text read in flight, and asserts that the click started exactly one. No retry loop or fixed sleep; the check is shown failing; the whole script passes repeatedly, also under CPU load. Test-only

## Decisions

- The page clock is paused before the click, so the 60-second refresh cannot fire between the wait and the count. Then `#fresh.busy` going away shows that no read is running or queued.
- Reads are counted from the browser's own requests, as the 60-second check later in the script does. The injected `fetch` wrapper, click listeners and counters had no other use and are gone.
- Exactly one is the app's real behaviour when nothing is in flight; no product bug was found.

## Changes

`3d938fb` and `8e0cc2a`, one file:

- The ten-click loop is replaced by pause, wait for idle, one click, wait for idle, `textReads === 1`, resume.
- The script waits for the text it sends just before to be accepted, because that send starts a read of its own.
- The later 60-second check paused the clock 100 ms ahead, which Playwright rejects if a slow machine takes longer than that. Both pauses now use 10 seconds.

## Verification

On the cloud box (4 cores, shared with other running jobs), on `8e0cc2a`, with Playwright 1.64.1 and its Chromium as in CI:

- `npm run format:check` passes, and so does every part of `npm run check`, run side by side: 8 comment lint, 97 server, 282 web, 19 CLI, 11 acceptance and 155 deploy tests, type checks and builds.
- The whole browser script passed 10 times out of 10, two copies at a time: 5 with no added load (load average 8 to 11 from other jobs, 64 to 74 s each) and 5 with four busy loops on the four cores (load average 11 to 26, 74 to 134 s each).

The check was shown failing by breaking Refresh in throwaway copies of the checkout, so nothing had to be restored here; the passing runs use the untouched app:

| Break in the Refresh button | New script | Script from `814cb86` |
| --- | --- | --- |
| Its fourth click, the one this check makes, does nothing | Fails: `0 !== 1` | Passes, missing the fault |
| Each click reads twice | Fails: `2 !== 1` | not run |

## Findings and limitations

- Turning Refresh off completely fails the script at an earlier step (a text from the phone never shows), before this check. The break that drops only one click is the one that reaches it.
- In earlier runs with the box's load average at 26 to 36, two runs failed before reaching this check, waiting for a "copied" notification: one with the new script at `3d938fb` and one with the old script. The notification lasts 4 seconds and that part needs several steps within it. It was there before this change and is left alone.
- CI's own machine is checked by the PR.

## Handoff

Reviews are in [stage 329](329-text-refresh-check-reviews.md). Next: PR and CI; the owner merges.
