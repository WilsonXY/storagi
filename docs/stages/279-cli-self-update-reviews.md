# 279: CLI served by the shelf, independent reviews

- Status: completed
- Started / completed: 2026-12-04 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `6384d821-0c9e-4e30-b5f2-e3076c8a5794` (writes this record from the reviewers' reports)
- Workspace/branch: `t3/cli-self-update`, stacked on `t3/agentic-task-interface` (PR #50)
- Scope: read-only reviews of stages 276–278 under the owner's reviewer routing; each reviewer ran in its own fresh T3 worktree.

## Reviewers

| Reviewer    | Requested                       | Confirmed from the session log                                                                                | Result                                                    |
| ----------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Claude      | `claude-opus-5-5`, effort high  | `claude-opus-5-5`, `effort: high` in each review worktree's Claude Code session log                           | Ran rounds 1–3                                            |
| Codex       | `gpt-6.2-sol`, high             | —                                                                                                             | Unavailable: T3's Codex provider offers only `gpt-6-luna` |
| Antigravity | `gemini-4-neon`, high           | `gemini-4-neon-high` in brain transcripts `98d3b464…` (round 1), `caab42b4…` (round 2), `ada37cc7…` (round 3) | Ran rounds 1–3                                            |
| OpenCode    | `deepseek-v4.1-flash-free`, max | `deepseek-v4.1-flash-free`, variant `max` in sessions `ses_dc0b4eb1…`, `ses_dc0a5dd4…`, `ses_dc093187…`       | Ran rounds 1–3                                            |

Three reviewers ran each round. Each reviewer worktree was still at its starting commit with a clean status afterwards and was removed with its branch. `git ls-remote --heads origin` kept the same 11 heads; this checkout's HEAD moved only by the coordinator's own fix commits.

## Round 1 (reviewed 1bc0ccd): Opus PASS, Antigravity FAIL, OpenCode FAIL

| #   | Reviewer                         | Finding                                                                                               | Verdict                                                                         |
| --- | -------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| 1   | Antigravity, OpenCode (blocking) | Rolling back by deploying an older tag failed: no existing tag has `cli/`                             | Fixed: pack only when the tag has `cli/`; pre-CLI fixture tag and rollback test |
| 2   | All three (suggestion)           | The served package left transitive dependencies unpinned                                              | First fixed with a shrinkwrap, which round 2 disproved; then fixed by bundling  |
| 3   | Opus, OpenCode, Antigravity      | Any `open()` failure was 404; a directory would send 200 then fail                                    | Fixed                                                                           |
| 4   | Antigravity                      | Version compared before control characters were removed                                               | Fixed                                                                           |
| 5   | Opus                             | Test-only `STORAGI_TEST_NPM` shipped in the CLI                                                       | Removed; fake `npm` on `PATH`                                                   |
| 6   | Antigravity                      | CRLF manifest would put `\r` in the header                                                            | Fixed (and tested in round 2)                                                   |
| 7   | Opus                             | Volta-style managers bypassed by `update`                                                             | README note                                                                     |
| 8   | OpenCode                         | Stale stage-record line                                                                               | Fixed                                                                           |
| —   | OpenCode, Opus, Antigravity      | Tarball name from npm, more tests, `status` double lookup, looser cross-site rule, `--ignore-scripts` | Declined, reasons in stage 278                                                  |

## Round 2 (re-checked bce8378): Opus PASS, Antigravity FAIL, OpenCode FAIL

| #   | Reviewer                         | Finding                                                                                                                                                                    | Verdict                                                                                        |
| --- | -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 9   | Antigravity, OpenCode (blocking) | npm ignores `npm-shrinkwrap.json` inside a tarball installed by path or URL, so nothing was pinned; npm 12 also removed `npm shrinkwrap`. Opus had accepted the shrinkwrap | Confirmed by the coordinator (`ms` 2.0.0 locked, 2.1.3 installed). Fixed: `bundleDependencies` |
| 10  | Antigravity                      | The fake-npm test would hit the network on Windows                                                                                                                         | Fixed: skipped on Windows                                                                      |
| 11  | Opus                             | `ENOTDIR` became 500                                                                                                                                                       | Fixed                                                                                          |
| 12  | OpenCode                         | CRLF and control-character fixes untested                                                                                                                                  | CRLF test added                                                                                |

## Round 3 (re-checked a718004): Opus PASS, Antigravity PASS, OpenCode FAIL

| #   | Reviewer            | Finding                                                                                                                      | Verdict                                                                                                                              |
| --- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 13  | OpenCode (blocking) | npm 12 refuses to install from a URL by default (`EALLOWREMOTE`), breaking the documented install and `storagi update` there | Confirmed by the coordinator on npm 12.2.3. Fixed: `--allow-remote=all` in `update` and the docs; checked on npm 9–12 and on Windows |
| 14  | OpenCode            | Nothing guards that new runtime dependencies are bundled                                                                     | Fixed: a CLI test compares `dependencies` with `bundleDependencies`                                                                  |
| 15  | All three (nits)    | Stage-record counts and wording, a doubled "with"                                                                            | Fixed                                                                                                                                |
| —   | Antigravity         | Split the Windows-skipped test so validation runs there                                                                      | Declined: CI runs on Linux                                                                                                           |

Round 3 was the last round the review process allows. The round 3 fixes are small and verified (stage 278) but were not sent for another re-check.
