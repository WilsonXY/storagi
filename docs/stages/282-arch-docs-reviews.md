# 282: Docs cleanup, independent reviews

- Status: completed, PASS
- Started / completed: 2026-12-05 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `b29321d7-0508-4179-91fb-3ef4ac414560` (writes this record from the reviewers' reports)
- Workspace/branch: `t3/arch-0-docs` from `main` at `21cf8d9`
- Scope: read-only reviews of stages 280–281 under the owner's reviewer routing. `AGENTS.md` changed, and the routing counts agent instruction files as code, so all four reviewers were asked. Each ran in its own fresh T3 worktree.

## Reviewers

| Reviewer    | Requested                       | Confirmed from the session log                                                                                                                                | Result                                                                                |
| ----------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Claude      | `claude-opus-5-5`, effort high  | `claude-opus-5-5`, `effort: high` in each review worktree's Claude Code session log                                                                           | Round 1 FAIL, round 2 PASS                                                            |
| Codex       | `gpt-6.2-sol`, high             | —                                                                                                                                                             | Unavailable: `delegate_task` returned `provider_unavailable` (Codex status timed out) |
| Antigravity | `gemini-4-neon`, high           | `gemini-4-neon-high` in brain transcripts `fe384672…` (round 1), `7a48d93d…` (round 2), `9360ef4c…` (nit re-check)                                           | Round 1 FAIL, round 2 PASS with one nit, nit re-check PASS                           |
| OpenCode    | `deepseek-v4.1-flash-free`, max | `deepseek-v4.1-flash-free`, variant `max` in sessions `ses_dbceaa60…` (round 1), `ses_dbcdec6e…` (round 2)                                                    | Round 1 FAIL, round 2 PASS                                                            |

Every reviewer worktree was still at its starting commit with a clean status afterwards and was removed with its branch. `git ls-remote --heads origin` kept the same heads throughout; this checkout moved only by the coordinator's fix commits.

## Round 1 (reviewed e647bdf)

| #   | Reviewer                         | Finding                                                                                                     | Verdict                                                  |
| --- | -------------------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| 1   | All three (blocking)             | `server/README.md` said a non-owner sign-in callback is 401; `server/src/auth.ts` returns 403               | Fixed: 401 failed, 403 other account, 429 ledger full    |
| 2   | Antigravity (blocking), OpenCode | The tus section said only the session cookie is checked; agent tokens with `files:write` reach tus too      | Fixed                                                    |
| 3   | Antigravity (blocking)           | ADR 0006 cited stage 40, where no review ran, instead of stage 43                                           | Fixed                                                    |
| 4   | Opus, Antigravity                | The Text section read as owner-only                                                                         | Fixed: points to the agent access section                |
| 5   | Antigravity                      | The public allowlist named only `/favicon.svg`                                                              | Fixed: the eight icon paths from `server/src/static.ts`  |
| 6   | Antigravity                      | "dropping every other character" was ambiguous                                                              | Fixed                                                    |
| 7   | Antigravity                      | The large-file check writes to `"$HOME/.cache/storagi/tmp"` and needs about 3.1 GiB, not 2 GiB in `TMPDIR` | Fixed                                                    |
| 8   | Antigravity                      | Review 06 was listed as passed; it failed                                                                   | Fixed                                                    |
| 9   | Opus                             | Glossary "Expiry" implied a policy save re-dates partial uploads                                            | Fixed                                                    |
| 10  | Opus                             | README hover-preview bullet omitted long press                                                              | Fixed                                                    |

Fix commit `cb91dc6`.

## Round 2 (reviewed cb91dc6)

All three accepted every fix and found no new factual error, broken link or private data. Antigravity added one nit: the sentence about review 06 sat next to the later failure-path fixes. Fixed in `c41a79a` (review 06 led to 08, 09 and 11); Antigravity's re-check passed.

## Handoff

The docs PR is ready. The web request module (stage 283) is stacked on this branch.
