# 275: Agent access independent reviews

- Status: completed
- Started / completed: 2026-12-04 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `6384d821-0c9e-4e30-b5f2-e3076c8a5794` (writes this record from the reviewers' reports)
- Workspace/branch: `t3/agentic-task-interface`
- Scope: read-only reviews of stages 270–274 under the owner's reviewer routing; each reviewer ran in its own fresh T3 worktree.

## Reviewers

| Reviewer | Requested | Confirmed from the session log | Result |
|---|---|---|---|
| Claude | `claude-opus-5-5`, effort high | `claude-opus-5-5`, `effort: high` in each review worktree's Claude Code session log | Ran rounds 1–3 |
| Codex | `gpt-6.2-sol`, high | — | Unavailable: T3's Codex provider doesn't offer `gpt-6.2-sol` (only `gpt-6-luna` and `gpt-5.6-luna`) |
| Antigravity | `gemini-4-neon`, high | `gemini-4-neon-high` in brain transcripts `66a5920d…` (round 1), `7b3ef810…` (round 2) and `8ab66b55…` (round 3) | Ran rounds 1–3 |
| OpenCode | `deepseek-v4.1-flash-free`, max | — | Unavailable: free usage limit reached before it read the diff |

Two reviewers ran, which meets the minimum of two. After each round, `git rev-parse HEAD`, `git status` and `git ls-remote --heads origin` in this checkout matched their earlier values. Each reviewer worktree was still at its starting commit with a clean status, and was then removed along with its branch.

## Round 1 (reviewed 38eb4bd): both FAIL

| # | Reviewer | Finding | Verdict |
|---|---|---|---|
| 1 | Opus (blocking), Antigravity (suggestion) | Anyone could keep the 5 shared pending-pairing slots full and lock out pairing | Fixed in stage 274: cap of 100, oldest pending pairings evicted instead of a 429. The remaining flood risk is recorded |
| 2 | Antigravity (blocking) | `X-HTTP-Method-Override: DELETE` through tus lets a bearer token delete files | Doesn't hold: `@tus/server` 2.4.6 dispatches on `req.method` only (`dist/server.js:161`). Antigravity confirmed this in round 2 |
| 3 | Antigravity (blocking) | Connected list empty right after Approve, because the token row only appeared on the CLI's next poll; the collapse timer cleared status and moved focus | Fixed: Approve creates the agent in the same transaction; the timer keeps status and focus |
| 4 | Opus, Antigravity | CLI compared the server's expiry with the local clock | Fixed: the server's 404 ends the wait, with a local `performance.now()` limit |
| 5 | Opus | `pull` could create dotfiles | Fixed: leading dots become `_` |
| 6 | Antigravity | C1 controls survived `safeName`; `pull` printed its target uncleaned | Fixed |
| 7 | Antigravity | Non-atomic config write could expose a token in a looser file | Fixed: private temp file, then rename |
| 8 | Antigravity | `access()` accepted a string shape the server never sends | Fixed |
| 9 | Antigravity | The pre-commit hook skipped `cli`; stage 272 had a host path | Fixed |
| 10 | Opus | `readJSON`'s `what` parameter is over-engineered | Declined: it keeps the existing text error messages and gives pairing correct wording |

## Round 2 (re-checked 894e15e): all round 1 findings resolved, no blocking regressions

| # | Reviewer | Finding | Verdict |
|---|---|---|---|
| 11 | Opus, Antigravity | A failed save after Approve leaves a live agent with a lost token and a raw error; no retry on Windows rename locks; cleanup could mask the error | Fixed: the message names the agent to disconnect, rename retries 5 times, cleanup errors are ignored |
| 12 | Opus, Antigravity | Stage 274 said an unreachable server keeps login waiting forever; the give-up message was misleading | Fixed |
| 13 | Opus | Poll became a permanent, unrecorded "is this token live?" check | Fixed: 200 only within 10 minutes of approval |
| 14 | Antigravity | Typing a second code during the 900 ms Approve flash was collapsed away | Fixed, with a test that fails without the fix |

Accepted as negligible: Ctrl-C between the config write and the rename can leave a private `.tmp` file.

## Round 3 (re-checked 5607de2): all round 2 findings resolved, no blocking regressions

| # | Reviewer | Finding | Verdict |
|---|---|---|---|
| 15 | Opus, Antigravity | `mkdir` and `chmod` after approval ran outside the guarded save, so a failure there lost the disconnect guidance | Fixed in `6b4d01c`, with a CLI test that fails without the fix |
| 16 | Opus | An outage of over 10 minutes after approval ends in a message that implies the agent wasn't approved | Fixed in `6b4d01c`: the message also says to disconnect the agent if it was approved |
| 17 | Opus | The new CLI failure paths had no tests | Fixed in `6b4d01c` (save-failure test) |
| 18 | Antigravity | Advancing the clock past the poll window hid the post-disconnect poll check | Fixed in `84b50a7`: the window check moved to its own test |

Round 3 was the last round the review process allows. Its fixes are small and test-covered but were not sent back for another re-check. The final `npm run check` passed: server 70/70, web 207/207, CLI 12/12, acceptance 11/11, deploy 154/154.
