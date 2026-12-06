# 295: Test time limits survive a busy deploy host

- Status: completed
- Started / completed: 2026-12-06 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `b29321d7-0508-4179-91fb-3ef4ac414560` (made this change itself; too small to delegate)
- Workspace/branch and starting commit: `t3/test-time-limits` from `main` at `8ae8e88`
- Scope and acceptance criteria: the owner asked to raise the test time limits that refused v1.2.0 twice. A slow but working test must pass on a busy host; a hang must still fail. No product code changes.

## Decisions

- Auto-deploy runs `npm run check` on the host before cutover. The host has 4 cores and 7 GiB and is shared with agent sessions, so tests ran two to three times slower than in CI. The first v1.2.0 attempt failed both runs of "deletion safely cancels a half-open PATCH": the DELETE's 6 s abort fired (load about 15, 89% iowait). The second attempt failed "Inbox and Text share one 60 s refresh…" at 5039 ms against Vitest's 5 s default (1944 ms in CI on the same commit). The same interruption tests passed 8 of 8 on an idle machine at `8ae8e88`.
- The web tests had no limit of their own, so Vitest's 5 s default applied. `testTimeout: 20000` in `web/vite.config.ts` gives every web test 20 s.
- The two interruption requests that abort at 6 s (HEAD takeover and the DELETE pair) now abort at 20 s. These limits catch a deadlock, which never finishes, so a higher limit still fails it.
- The HEAD test's elapsed-time assertion goes from 5.5 s to 15 s. It tells tus's 3 s lock drain apart from the app's 15 min request timeout, and 15 s still does.
- Left alone: the 1 s range request in `download-lifecycle.test.ts` and the 8 s acceptance requests. Both passed in both host attempts, and changing them was not asked for.

## Changes

- `web/vite.config.ts`: `testTimeout: 20000`, with the reason.
- `server/test/interruption.test.ts`: two `AbortSignal.timeout(6000)` become `20000`; the HEAD elapsed assertion is `< 15000`.

## Verification

See the PR's Verification section for the full `npm run format:check && npm run check` result on the pushed branch tip.

## Findings and limitations

- Not reproduced: a deploy under the same load. The change only widens limits, so a run that passed before still passes.
- The second retry was also held up by the GitHub API's unauthenticated limit (60 an hour for each address), shared with other unauthenticated callers on the network. That is separate from this change.

## Handoff

The owner merges and tags. Each later release builds with these limits; if a v1.2.0 retry fails on the host again, a patch tag such as `v1.2.1` carries them.
