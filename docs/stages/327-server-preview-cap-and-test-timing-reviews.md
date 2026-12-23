# 327: Preview slots, enrollment and test timing, independent reviews

- Status: completed, PASS from both available reviewers in both rounds
- Started / completed: 2026-12-23 (Asia/Kuala_Lumpur)
- Coordinator thread: as in [stage 326](326-server-preview-cap-and-test-timing.md); the stage 326 thread writes this record from the reviewers' reports and evidence it checked
- Workspace/branch and reviewed commits: `fix/server-preview-cap-and-test-timing`; `61f03a7`, then `2c20916`, both against `814cb86`
- Scope: independent read-only reviews of stage 326 in separate T3 worktrees

## Reviewers

Models and efforts are as requested and reported by T3 Code; session logs were not checked.

| Commit | Reviewer | Requested | Result |
| --- | --- | --- | --- |
| `61f03a7` | Claude | `claude-opus-5-6`, effort high | PASS, 4 suggestions |
| `61f03a7` | Antigravity | `gemini-4-neon`, `thought_level: high` | PASS, 4 suggestions |
| any | Codex | `gpt-6.2-sol`, effort high | Unavailable: not offered in T3 Code |
| `2c20916` | Claude, fresh session | as above | PASS, 1 suggestion, 1 nit |
| `2c20916` | Antigravity, fresh session | as above | PASS, 2 suggestions |

## Findings and responses

All findings were suggestions; none was blocking.

| Finding | Reported by | Response | Accepted by |
| --- | --- | --- | --- |
| The record said the openid-client flag covers only requests; it also covers the login and logout URLs the library builds | Claude | Fixed in the record; the conclusion holds | Both |
| Two 10 second request limits were left | Both | Raised to 20 and 15 seconds | Both |
| The preview test's 15 s limit is closer to the server's 20 s limit than the record said, and its last check could fail falsely | Claude | Check dropped; record reworded, and again after round two | Both, before the last rewording |
| Fixtures are made before `try`, so a failed setup could leave a server listening | Claude | Declined: every server test does this, and it matters only once setup has failed | Claude |
| The stand-in ffmpeg had paths pasted into its script | Antigravity | It now finds its files next to itself | Both |
| Three hand-written timers in `direct.test.ts` repeated the shared limit | Antigravity | They use `promptly` | Both |
| The stand-in could stop if `cd` fails | Antigravity | Declined: its folder always exists while the test runs, and without it the script already exits | not sent back |
| "Its three polls" was unclear in the record | Antigravity | Reworded | not sent back |
| The link to this record was missing | Claude | This file | not sent back |

## Repository checks

Each reviewer worktree was clean at its starting commit afterwards and was removed with its branch. The number of remote branches did not change during the reviews.

## Handoff

Push, open the PR and wait for CI. The owner decides on merging.
