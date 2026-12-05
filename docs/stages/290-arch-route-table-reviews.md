# 290: Route table, independent reviews

- Status: completed, PASS
- Started / completed: 2026-12-05 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `b29321d7-0508-4179-91fb-3ef4ac414560` (writes this record from the reviewers' reports and evidence it checked)
- Workspace/branch: `t3/arch-4-route-table`, stacked on `t3/arch-3-dashboard-split`
- Scope: read-only reviews of stage 289 under the owner's reviewer routing; each reviewer ran in its own fresh T3 worktree.

## Reviewers

| Reviewer    | Requested                       | Confirmed from the session log                           | Result                |
| ----------- | ------------------------------- | -------------------------------------------------------- | --------------------- |
| Claude      | `claude-opus-5-5`, effort high  | `claude-opus-5-5`, `effort: high` in both review logs    | PASS, re-check PASS   |
| Codex       | `gpt-6.2-sol`, high             | —                                                        | Unavailable (see 282) |
| Antigravity | `gemini-4-neon`, high           | `gemini-4-neon-high`, brains `90449e06…`, `45e6b6c1…`    | PASS, re-check PASS   |
| OpenCode    | `deepseek-v4.1-flash-free`, max | variant `max`, sessions `ses_dbc73af9…`, `ses_dbc4e0e3…` | PASS, re-check PASS   |

Every reviewer worktree was still at its starting commit with a clean status afterwards and was removed with its branch. `git ls-remote --heads origin` gained only the coordinator's own pushes. Commit ids are as reviewed; the branch was rebased afterwards as the branches below it changed, without changing this stage's code.

All three compared the dispatcher with the old `app.ts` gate path by path and found the access checks, statuses, headers and check order unchanged.

## Round 1 (reviewed 8fbfe08): all PASS with test suggestions

| #   | Reviewer       | Finding                                         | Verdict                                                          |
| --- | -------------- | ----------------------------------------------- | ---------------------------------------------------------------- |
| 1   | Opus, OpenCode | Near-miss paths would catch a dropped anchor    | Fixed: eleven near misses that must reach no route               |
| 2   | Opus, OpenCode | Cross-site 403 per route                        | Fixed, for a foreign Origin and for `sec-fetch-site: cross-site` |
| 3   | Antigravity    | Wrong-scope 403 and no-credential 401 per route | Fixed                                                            |
| 4   | OpenCode       | Cookie plus token 400 unasserted                | Fixed, per route                                                 |
| 5   | OpenCode       | 404 vs 405 parity untested                      | Fixed: three of each pinned                                      |
| 6   | Opus           | Drop the `limit` plumbing                       | Declined: the body cap stays visible beside each route's access  |
| 7   | Antigravity    | Duplicate `Scope` type                          | Deferred to stage 293, which replaced it with the contract's     |
| 8   | Antigravity    | Drop `c` from the handler call                  | Declined: three handlers read it                                 |
| 9   | OpenCode       | Record said six route patterns                  | Fixed: five                                                      |

## Round 2 (reviewed e6043ff; OpenCode 8aa6c59): all PASS

Fixed afterwards: the cross-site routes are pinned to the two Google sign-in routes; the scope 403 checks its message; a literal uppercase id; stage 289's test count and wording.

## Final check

The full `npm run format:check && npm run check` result on the pushed branch tip is in the PR's Verification section.
