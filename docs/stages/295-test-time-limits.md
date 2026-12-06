# 295: Tests pass on the deploy host

- Status: completed
- Started / completed: 2026-12-06 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `b29321d7-0508-4179-91fb-3ef4ac414560` (made this change itself; too small to delegate)
- Agent/task/thread identifiers: the coordinator only; reviews in [296](296-test-time-limits-reviews.md)
- Provider/model/effort: Claude `claude-opus-5-5` (the coordinator session's own model); effort not shown in its evidence, so unverified
- Workspace/branch and starting commit: `t3/test-time-limits` from `main` at `8ae8e88`
- Scope and acceptance criteria: the owner asked to raise the test time limits that refused v1.2.0, then to retry it; the retry exposed a CLI test that fails under the service's umask. A slow but working test must pass on a busy host, a hang must still fail, and the full check must pass under `umask 077`. No product code changes.

## Decisions

- Auto-deploy runs `npm run check` on the host before cutover. The host has 4 cores and 7 GiB and is shared with agent sessions, so tests ran two to three times slower than in CI. The first v1.2.0 attempt failed both runs of "deletion safely cancels a half-open PATCH": the DELETE's 6 s abort fired (load about 15, 89% iowait). The second attempt failed "Inbox and Text share one 60 s refresh…" at 5039 ms against Vitest's 5 s default (1944 ms in CI on the same commit). The same interruption tests passed 8 of 8 on an idle machine at `8ae8e88`.
- The web tests had no limit of their own, so Vitest's 5 s default applied. `testTimeout: 20000` in `web/vite.config.ts` gives every web test 20 s.
- The two interruption requests that abort at 6 s (HEAD takeover and the DELETE pair) now abort at 20 s. A lock that is never released still fails: at the 20 s abort, or at tus's 30 s lock acquire timeout (`MemoryLocker`'s default, which `FileLocks` keeps).
- The HEAD test's elapsed-time assertion goes from 5.5 s to 15 s: tus drains a held lock after 3 s, and 15 s is slack for a busy host. It now accepts a successful takeover between 5.5 and 15 s, which the old bound failed; nothing in the server produces such a delay, and `@tus/server` is pinned exactly.
- The third attempt (04:15) failed before any test ran: Vitest could not start 9 of 19 web test workers within its fixed 60 s, while journald logged memory pressure. Vitest has no setting for that limit, so this change does not address it; it needs a quieter host.
- The fourth attempt (15:31, host idle) passed the server and web tests and failed `login replaces a symlinked config instead of writing through it`. The test created a file with mode `0o644` and expected `0o644`, but `storagi-autodeploy.service` sets `UMask=0077`, so the file was `0o600`. The CLI arrived after v1.1.0 (#50), so this was its first run on the host. The test now sets the mode with `chmod` after writing.
- Review found two more short limits of the same kind, raised here: `download-lifecycle.test.ts` races the range request, the DELETE and Cleanup against 1 s (`promptly` and the request's abort), now 10 s, since a paused download blocks forever; `session-revocation.test.ts` destroys its half-open body probe after 5 s idle, now 20 s.
- Left alone, all passed in every host run that reached them: the 8 s acceptance requests and waits, the ten `vi.waitFor` calls on Vitest's 1 s default in `session-resume.test.ts` and `retention-setting.test.ts`, the 100 × 10 ms polls for bytes on disk in `interruption.test.ts` and `download-lifecycle.test.ts`, and the 200 ms wait for a cancelled preview's slot in `preview.test.ts`. They are the next candidates if the host refuses a release again.

## Changes

- `web/vite.config.ts`: `testTimeout: 20000`, with the reason.
- `server/test/interruption.test.ts`: two `AbortSignal.timeout(6000)` become `20000`; the HEAD elapsed assertion is `< 15000`.
- `server/test/download-lifecycle.test.ts`: `promptly` and the range request's abort, 1 s to 10 s.
- `server/test/session-revocation.test.ts`: the body probe's idle timeout, 5 s to 20 s.
- `cli/test/cli.test.ts`: the symlink test sets its file's mode with `chmod` instead of a create mode.

Commits `8ae8e88..` the branch tip (see the PR).

## Verification

- Full `npm run format:check && npm run check` under `umask 077` (the service's): server 87, web 232 in 19 files, CLI 17, acceptance 11, deploy 154, type checks and builds, all passed.
- RED for the CLI fix: the host's own run at `8ae8e88` under `UMask=0077` (actual `384`, expected `420`).

See the PR's Verification section for the final result on the pushed branch tip.

## Findings and limitations

- Not reproduced: a deploy under the same load. The change only widens limits, so a run that passed before still passes.
- Not fixed: Vitest's 60 s worker start limit under memory pressure (third attempt).
- The second retry was also held up by the GitHub API's unauthenticated limit (60 an hour for each address), shared with other unauthenticated callers on the network. That is separate from this change.

## Handoff

v1.2.0 is recorded as failed (`exit-1`) in the host's state file after the fourth attempt. The owner merges this and tags a patch release such as `v1.2.1`, which auto-deploy builds with these fixes.
