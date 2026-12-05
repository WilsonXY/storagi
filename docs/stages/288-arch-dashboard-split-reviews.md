# 288: Dashboard split, independent reviews

- Status: completed, PASS
- Started / completed: 2026-12-05 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `b29321d7-0508-4179-91fb-3ef4ac414560` (writes this record from the reviewers' reports and evidence it checked)
- Workspace/branch: `t3/arch-3-dashboard-split`, stacked on `t3/arch-2-deferred-delete`
- Scope: read-only reviews of stage 287 under the owner's reviewer routing; each reviewer ran in its own fresh T3 worktree.

## Reviewers

| Reviewer    | Requested                       | Confirmed from the session log                           | Result                |
| ----------- | ------------------------------- | -------------------------------------------------------- | --------------------- |
| Claude      | `claude-opus-5-5`, effort high  | `claude-opus-5-5`, `effort: high` in both review logs    | PASS, re-check PASS   |
| Codex       | `gpt-6.2-sol`, high             | —                                                        | Unavailable (see 282) |
| Antigravity | `gemini-4-neon`, high           | `gemini-4-neon-high`, brains `2bf61447…`, `f11bebc6…`    | PASS, re-check PASS   |
| OpenCode    | `deepseek-v4.1-flash-free`, max | variant `max`, sessions `ses_dbc7d378…`, `ses_dbc5f44f…` | PASS, re-check PASS   |

Every reviewer worktree was still at its starting commit with a clean status afterwards and was removed with its branch. `git ls-remote --heads origin` gained only the coordinator's own pushes. Commit ids are as reviewed; the branch was rebased afterwards as the branches below it changed, without changing this stage's code.

## Round 1 (reviewed cb71bfc): all PASS with suggestions

| #   | Reviewer              | Finding                                                      | Verdict                                                                   |
| --- | --------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------- |
| 1   | all three             | A local `current` shadows the option                         | Fixed: `focused`                                                          |
| 2   | Opus, OpenCode        | The Retention setting exposed its picker and menu open/close | Fixed: `owns(target)` and `takesKey(e)`                                   |
| 3   | Opus                  | Use `vi.spyOn` for the dialog methods                        | Declined: jsdom has neither method, so there is nothing to spy on (tried) |
| 4   | Antigravity           | Hover preview `destroy()` left the box and cache             | Fixed                                                                     |
| 5   | Antigravity, OpenCode | Tighten the counting test; add teardown tests                | Fixed                                                                     |
| 6   | OpenCode              | `previous` in the dashboard                                  | Fixed: `previousDays`                                                     |

## Round 2 (reviewed c470484): all PASS

Fixed afterwards: stage 287 described the old interface and counts; the retention teardown test now checks an enabled picker, so it fails without the listener abort; the counting-row check now covers a file never read (fails with the counting rule removed). Declined: a test that observes the cleared preview cache, since nothing can read it once the listeners are gone.

## Final check

The full `npm run format:check && npm run check` result on the pushed branch tip is in the PR's Verification section.
