# 296: Test time limits, independent reviews

- Status: completed, PASS
- Started / completed: 2026-12-06 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `b29321d7-0508-4179-91fb-3ef4ac414560` (writes this record from the reviewers' reports and evidence it checked)
- Workspace/branch: `t3/test-time-limits`, reviewed at `c3f62b8`
- Scope: read-only reviews of stage 295. The owner's reviewer list for this work is Claude Opus 5.5 and OpenCode DeepSeek (2026-12-06: Antigravity removed; if one is unavailable, the other runs twice). Each ran in its own fresh T3 worktree.

## Reviewers

| Reviewer | Requested                       | Confirmed from the session log                                       | Result |
| -------- | ------------------------------- | -------------------------------------------------------------------- | ------ |
| Claude   | `claude-opus-5-5`, effort high  | `claude-opus-5-5`, `effort: high` in its review log                  | PASS   |
| OpenCode | `deepseek-v4.1-flash-free`, max | `deepseek-v4.1-flash-free`, variant `max`, session `ses_db5b4091…`   | PASS   |

Both worktrees were still at `c3f62b8` with a clean status afterwards and were removed with their branches. `git ls-remote --heads origin` was unchanged.

Both confirmed that each raised limit still fails a real hang, that `chmod` after writing gives the expected mode under any umask, and that no other create mode is asserted later in the suites.

## Round 1 (reviewed c3f62b8): both PASS with suggestions

| #   | Reviewer | Finding                                                                                                        | Verdict                                                                                                  |
| --- | -------- | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| 1   | both     | The HEAD comment and record name the 15 min request timeout; a stuck lock is bounded by tus's 30 s lock timeout | Fixed in the comment and stage 295                                                                       |
| 2   | Opus     | Bring the HEAD bound back to about 10 s                                                                        | Declined: on the host a 3 s timer plus slow handling leaves too little room; `@tus/server` is pinned      |
| 3   | DeepSeek | `download-lifecycle.test.ts` races three operations against 1 s, the tightest limit in the check               | Fixed: 10 s; a paused download blocks forever                                                            |
| 4   | DeepSeek | `session-revocation.test.ts` destroys its probe after 5 s idle                                                 | Fixed: 20 s                                                                                              |
| 5   | DeepSeek | DELETE has no latency bound once the abort is 20 s                                                             | Declined: the old 6 s abort was a hang check, not a latency check                                        |
| 6   | Opus     | Ten `vi.waitFor` calls on Vitest's 1 s default; 100 × 10 ms polls for bytes on disk                            | Recorded in stage 295 as left alone: they passed in every host run that reached them                     |
| 7   | DeepSeek | 8 s acceptance limits; the preview test's 200 ms slot wait                                                     | Recorded in stage 295 as left alone, for the same reason                                                 |
| 8   | DeepSeek | Stage 295 lacks the template's identifier and model lines and a commit range                                   | Fixed                                                                                                    |

## Final check

The full `npm run format:check && npm run check` result under `umask 077` on the pushed branch tip is in the PR's Verification section.
