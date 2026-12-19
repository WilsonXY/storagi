# 322: Local demo on the real service, independent reviews

- Status: completed, PASS from the one available reviewer
- Started / completed: 2026-12-19 (Asia/Kuala_Lumpur)
- Coordinator thread: as in [stage 321](321-real-service-demo.md); it writes this record from the reviewer's reports and evidence it checked
- Workspace/branch and reviewed commits: `t3/real-server-preview`, round 1 `a3bb382` (`e528b87..a3bb382`), round 2 `24ddaa5` (`a3bb382..24ddaa5`)
- Scope: independent read-only reviews of stage 321 in separate T3 worktrees

## Reviewers

| Round | Reviewer | Requested | Confirmed from session log | Result |
| --- | --- | --- | --- | --- |
| 1 | Claude | `claude-opus-5-5`, effort high | same (`7708bc32…`) | PASS, 8 suggestions |
| 1 | Antigravity | `gemini-4-neon`, `thought_level: high` | none | Unavailable: quota reached before any review |
| 1 | Codex | `gpt-6.2-sol`, effort high | none | Unavailable: not offered in T3 Code |
| 2 | Claude, fresh session | `claude-opus-5-5`, effort high | same (`ccc63bbd…`) | PASS, 2 new suggestions |

## Findings and responses

No finding was blocking.

| Finding | Response |
| --- | --- |
| `--host` could expose a demo that signs anyone in | Fixed in `24ddaa5`: it refuses any host but `127.0.0.1`; test seen failing first |
| The host redirect could leave the demo's address (`//evil.example/x`) | Fixed in `24ddaa5`; test seen failing first |
| Closing the terminal left the data folder | Fixed in `24ddaa5`; SIGHUP, SIGINT and SIGTERM each checked |
| Overlapping sign-ins shared one nonce | Fixed in `24ddaa5`; test seen failing first |
| `close()` might leave a script running after a direct transfer | Does not hold: such a script uploaded over WebRTC, closed and exited with code 0. Accepted in round 2 |
| Two browser checks were weaker than before | Fixed in `24ddaa5`: logout checks the error text; Resume and Retry use real clicks. Pause and Cancel still dispatch theirs because the row moves. Accepted in round 2 |
| Duplicate port probe | Fixed in `24ddaa5` |
| Stage record wording and missing stage 322 | Fixed in `24ddaa5` and by this file |
| Round 2: signal handlers pile up on each restart | Fixed after round 2: 13 restarts gave no warning |
| Round 2: Ctrl-C exited with 1 instead of 130 | Fixed after round 2: exits 130 |

The two round 2 fixes were not sent back for a third round. The preview tests and web type check pass with them.

## Repository checks

`HEAD`, a clean status and the remote branches were unchanged across round 1. Each reviewer worktree was still clean at its starting commit and was removed with its branch.

## Handoff

Push, open the PR and wait for CI. The owner decides on merging.
