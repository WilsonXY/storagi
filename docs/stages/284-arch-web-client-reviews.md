# 284: Web request module, independent reviews

- Status: completed, PASS
- Started / completed: 2026-12-05 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `b29321d7-0508-4179-91fb-3ef4ac414560` (writes this record from the reviewers' reports and evidence it checked)
- Workspace/branch: `t3/arch-1-web-client`, stacked on `t3/arch-0-docs`
- Scope: read-only reviews of stage 283 under the owner's reviewer routing; each reviewer ran in its own fresh T3 worktree.

## Reviewers

| Reviewer    | Requested                       | Confirmed from the session log                                                                                                         | Result                    |
| ----------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| Claude      | `claude-opus-5-5`, effort high  | `claude-opus-5-5`, `effort: high` in each review worktree's Claude Code session log                                                    | PASS, re-check PASS       |
| Codex       | `gpt-6.2-sol`, high             | —                                                                                                                                      | Unavailable (see 282)     |
| Antigravity | `gemini-4-neon`, high           | `gemini-4-neon-high` in brain transcripts `86b63f56…` (round 1), `b4b5e381…` (round 2), `db6d7a3c…` (round 3)                          | PASS, PASS, PASS          |
| OpenCode    | `deepseek-v4.1-flash-free`, max | `deepseek-v4.1-flash-free`, variant `max` in sessions `ses_dbcde114…` (round 1), `ses_dbc86ddd…` (round 2), `ses_dbc7fd24…` (round 3) | PASS, PASS, PASS          |

Every reviewer worktree was still at its starting commit with a clean status afterwards and was removed with its branch. `git ls-remote --heads origin` gained only the coordinator's own `t3/arch-0-docs` push.

## Round 1 (reviewed 794eede): all PASS with suggestions

All three judged the four deliberate changes safe: 507 is not "offline" (the server sends it only from upload code), a 404/410 without `gone` shows the server's text (the removed Text message was unreachable), CSRF on every method except GET/HEAD/OPTIONS (the server's own rule), and the session check and hover preview's text read staying on raw `fetch`.

| #   | Reviewer              | Finding                                                                                 | Verdict                                                                                                             |
| --- | --------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| 1   | Opus, Antigravity     | No test that caller headers can't replace the CSRF token or JSON type; `signal` untested | Fixed: one POST test covers both                                                                                    |
| 2   | Opus, Antigravity     | A JSON `null` error body would throw without a status                                   | Fixed: `reply?.error`; regression test fails without it (round 3)                                                   |
| 3   | Antigravity           | A 304 the caller allowed skipped `onOffline(false)`, coupling `notModified` to `listing` | Fixed: the two flags are independent                                                                                |
| 4   | Antigravity, OpenCode | Stage 283 said the server never sends 410 outside file routes; `DELETE /api/texts/:id` can | Fixed in the record; Text's DELETE (and the next stage's queue) treats 410 as done                                  |
| 5   | OpenCode              | No test that tus HEAD sends no CSRF token                                               | Fixed                                                                                                               |
| 6   | OpenCode              | `keepalive` optional though always passed                                               | Fixed: required                                                                                                     |
| 7   | Opus                  | `listing` could be named for what it does                                               | Declined: the comment at its declaration says it; two call sites; no behaviour gain. Opus accepted.                 |
| 8   | OpenCode              | Exported `Request` type shadows the DOM `Request`                                       | Declined: imported by name in two files, neither uses the DOM type. OpenCode accepted.                              |

Fix commit `0cd90e5`; full `npm run format:check && npm run check` passed on it on the remote box (server 75, web 214, cli 17, acceptance 11, deploy 154, three type checks and builds).

## Round 2 (reviewed 0cd90e5): all PASS

Antigravity and OpenCode noted the null-body fix had no test; OpenCode noted stage 283's verification predated the fix. Opus noted a lowercase `x-csrf-token` from a caller would be merged by `Headers` rather than replaced; declined, since no caller passes either header.

Fixed in `329cf64` (test, which fails with `reply.error` and passes with `reply?.error`, 7/7) and `6601a6b` (stage 283 note).

## Round 3 (reviewed 6601a6b): Antigravity and OpenCode PASS

## Handoff

Ready for its PR against `t3/arch-0-docs`. The deferred-delete stage (285) is stacked on this branch and is rebased onto it.
