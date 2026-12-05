# 286: Deferred delete, independent reviews

- Status: completed, PASS
- Started / completed: 2026-12-05 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `b29321d7-0508-4179-91fb-3ef4ac414560` (writes this record from the reviewers' reports and evidence it checked)
- Workspace/branch: `t3/arch-2-deferred-delete`, stacked on `t3/arch-1-web-client`
- Scope: read-only reviews of stage 285 under the owner's reviewer routing; each reviewer ran in its own fresh T3 worktree.

## Reviewers

| Reviewer    | Requested                       | Confirmed from the session log                        | Result                |
| ----------- | ------------------------------- | ----------------------------------------------------- | --------------------- |
| Claude      | `claude-opus-5-5`, effort high  | `claude-opus-5-5`, `effort: high` in both review logs | PASS, re-check PASS   |
| Codex       | `gpt-6.2-sol`, high             | —                                                     | Unavailable (see 282) |
| Antigravity | `gemini-4-neon`, high           | `gemini-4-neon-high`, brains `81dcc362…`, `3805e7a6…` | PASS, re-check PASS   |
| OpenCode    | `deepseek-v4.1-flash-free`, max | variant `max`, session `ses_dbc865f2…`                | PASS                  |

Every reviewer worktree was still at its starting commit with a clean status afterwards and was removed with its branch. `git ls-remote --heads origin` gained only the coordinator's own pushes. Commit ids are as reviewed; the branch was rebased afterwards as the branches below it changed, without changing this stage's code.

## Round 1 (reviewed df251c3): all PASS with suggestions

| #   | Reviewer              | Finding                                                                                               | Verdict                                                             |
| --- | --------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| 1   | Opus                  | A rejection that is not an Error was lost                                                             | Fixed: any failure is reported                                      |
| 2   | Opus                  | `left` unused in the confirm state                                                                    | Declined: keeps `DeleteState` one shape                             |
| 3   | Opus, Antigravity     | Tests: flush shows Deleting first; a remove that throws at once                                       | Fixed                                                               |
| 4   | Antigravity, OpenCode | Duplicate ids in one `queue` call                                                                     | Fixed: dropped                                                      |
| 5   | Antigravity           | No `dead` guards in confirm and commit                                                                | Fixed                                                               |
| 6   | Antigravity           | A bulk batch re-rendered its hidden rows at grace end, dropping focus from another row's confirmation | Fixed: bulk batches do not re-render then                           |
| 7   | OpenCode              | `?.status!` reads awkwardly                                                                           | Declined: style only                                                |
| 8   | OpenCode              | The `grace` option is never passed                                                                    | Declined: inherited from the old module, unrelated to this refactor |
| 9   | Opus                  | Stage record cites pre-rebase commits                                                                 | Fixed: post-review note                                             |

Fix commit: "delete queue review fixes". Five new or extended tests fail with the module reverted.

## Round 2 (reviewed ced012b): Opus and Antigravity PASS

Suggestions, all fixed in "delete queue re-check suggestions": a failure without a message becomes the fallback Error; no render after a `done` that destroyed the list; a test for a list torn down by its own render or `done` (fails without the guards); stage 285's stale bulk re-render note. OpenCode passed round 1 with suggestions only; its one substantive item (4) was fixed and checked by the other two re-checks, so it was not asked again.

## Final check

The full `npm run format:check && npm run check` result on the pushed branch tip is in the PR's Verification section.
