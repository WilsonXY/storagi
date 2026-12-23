# 334: Preview slots, enrollment and test timing, review round 2 and CodeRabbit

- Status: completed, PASS from both available reviewers; CodeRabbit's two minor findings are fixed
- Started / completed: 2026-12-23 (Asia/Kuala_Lumpur)
- Coordinator thread: as in [stage 326](326-server-preview-cap-and-test-timing.md); the stage 326 thread writes this record
- Workspace/branch and reviewed commits: `fix/server-preview-cap-and-test-timing`; `2c20916` (re-check) and `121a830` (CodeRabbit, on PR #82), against `814cb86`
- Scope: re-check of the fixes for [stage 327](327-server-preview-cap-and-test-timing-reviews.md), and CodeRabbit's review of the PR. Stages 328 to 333 were reserved for other threads

## Reviewers

Models and efforts are as requested and reported by T3 Code; session logs were not checked.

| Commit | Reviewer | Requested | Result |
| --- | --- | --- | --- |
| `2c20916` | Claude, fresh session | `claude-opus-5-6`, effort high | PASS, 1 suggestion, 1 nit |
| `2c20916` | Antigravity, fresh session | `gemini-4-neon`, `thought_level: high` | PASS, 2 suggestions |
| `121a830` | CodeRabbit | full review, default settings | 2 minor findings |

## Findings and responses

| Finding | Reported by | Response |
| --- | --- | --- |
| The record overstated the preview test's timing margin | Claude | Reworded |
| The link to the review record was missing | Claude | Stage 327 was added |
| The stand-in ffmpeg could stop if `cd` fails | Antigravity | Declined: its folder always exists while the test runs, and without it the script already exits |
| "Its three polls" was unclear in the record | Antigravity | Reworded |
| `until` had no limit on a check that never answers | CodeRabbit | Fixed. A throwaway script showed the old helper still waiting after 19 s and the new one stopping at 15 s |
| Each review round needs its own record | CodeRabbit | This file |

These answers were not sent back to the reviewers; none of the findings was blocking.

## Verification of the last fix

- Three plain runs of the server suite and four under load (load average 36) passed, 99 of 99 each. Type check, format check and comment check pass.

## Repository checks

Each reviewer worktree was clean at its starting commit afterwards and was removed with its branch. The number of remote branches did not change during the reviews.

## Handoff

Wait for CI on the PR. The owner decides on merging.
