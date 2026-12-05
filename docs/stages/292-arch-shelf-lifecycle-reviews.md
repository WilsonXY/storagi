# 292: Shelf lifecycle, independent reviews

- Status: completed, PASS
- Started / completed: 2026-12-05 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `b29321d7-0508-4179-91fb-3ef4ac414560` (writes this record from the reviewers' reports and evidence it checked)
- Workspace/branch: `t3/arch-5-shelf-lifecycle`, stacked on `t3/arch-4-route-table`
- Scope: read-only reviews of stage 291 under the owner's reviewer routing; each reviewer ran in its own fresh T3 worktree.

## Reviewers

| Reviewer    | Requested                       | Confirmed from the session log                           | Result                |
| ----------- | ------------------------------- | -------------------------------------------------------- | --------------------- |
| Claude      | `claude-opus-5-5`, effort high  | `claude-opus-5-5`, `effort: high` in both review logs    | PASS, re-check PASS   |
| Codex       | `gpt-6.2-sol`, high             | —                                                        | Unavailable (see 282) |
| Antigravity | `gemini-4-neon`, high           | `gemini-4-neon-high`, brains `341d31eb…`, `14a3881c…`    | PASS, re-check PASS   |
| OpenCode    | `deepseek-v4.1-flash-free`, max | variant `max`, sessions `ses_dbc6cdb2…`, `ses_dbc521e0…` | PASS, re-check PASS   |

Every reviewer worktree was still at its starting commit with a clean status afterwards and was removed with its branch. `git ls-remote --heads origin` gained only the coordinator's own pushes. Commit ids are as reviewed; the branch was rebased afterwards as the branches below it changed, without changing this stage's code.

All three mapped every old deadline comparison and SQL fragment to the new rule and found no boundary moved, the SQL parameters in the same order, and recovery, Cleanup, locking and shutdown unchanged.

## Round 1 (reviewed 14d8127): all PASS with suggestions

| #   | Reviewer              | Finding                                                                | Verdict                                                                     |
| --- | --------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| 1   | all three             | `server/README.md` omits `running`                                     | Fixed                                                                       |
| 2   | Antigravity, OpenCode | The SQL twin's comment ("each `?` is now") misleads for `uploadedAt+?` | Fixed                                                                       |
| 3   | Antigravity           | A non-empty completed file for `usedBytes`; a lock-recheck test        | Fixed; the new test fails with the recheck removed                          |
| 4   | Opus                  | `LIVE` as `NOT (expired)`                                              | Declined: `expiresAt>?` is the plain negation; reviewers agreed in round 2  |
| 5   | Opus                  | `schedule` may be unneeded                                             | Declined: the only way to test the timer wiring and stop; agreed            |
| 6   | Opus                  | Await Cleanup first in the schedule test                               | Declined: the test proves the scheduled task itself starts the pass; agreed |
| 7   | Antigravity           | Guard the stop so it runs once                                         | Declined: one caller, and stopping twice is harmless; agreed                |
| 8   | OpenCode              | The default timer is untested                                          | Declined: every fixture-based server test runs it; OpenCode accepted        |

## Round 2 (reviewed 0d0b509; OpenCode 1fed64d): all PASS

Fixed afterwards: stage 291's test count, counts and commit list.

## Final check

The full `npm run format:check && npm run check` result on the pushed branch tip is in the PR's Verification section.
