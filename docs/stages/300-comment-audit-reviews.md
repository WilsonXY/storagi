# 300: Comment audit, independent reviews

- Status: in progress
- Started: 2026-12-06 (Asia/Kuala_Lumpur)
- Coordinator thread: see [stage 295](295-comment-audit-plan.md); the coordinator writes this record from the reviewers' reports and evidence it checked
- Workspace/branch: `t3/audit-delete-comments`
- Scope: read-only reviews of stages 295-299 under the owner's reviewer routing. Each reviewer ran in its own fresh T3 worktree, was told not to edit, commit, push or post, and was given the diff, the scope and the checks to make, not the coordinator's reasoning.

## Reviewers

| Reviewer    | Requested                       | Confirmed from the session log                                    | Result                               |
| ----------- | ------------------------------- | ----------------------------------------------------------------- | ------------------------------------ |
| Claude      | `claude-opus-5-5`, effort high  | `claude-opus-5-5`, `effort: high` on every turn of the review log | PASS; re-check PASS with 2 new items |
| Codex       | `gpt-6.2-sol`, high             | —                                                                 | Unavailable: model not offered       |
| Antigravity | `gemini-4-neon`, high           | `gemini-4-neon-high`, brain `c89be53a…`                           | FAIL; re-check FAIL on 1 new item    |
| OpenCode    | `deepseek-v4.1-flash-free`, max | provider `opencode`, variant `max`, session `ses_db74f57c…`       | PASS; re-check PASS with new items   |

- **Codex.** T3's Codex provider offered only `gpt-6-luna` and `gpt-5.6-luna`; the first attempt timed out on the provider status check, and the second was refused with "Model gpt-6.2-sol is not advertised". The routing has no fallback for it, so it is skipped.
- **First attempts.** The first Opus run hit the account's rate limit and the first OpenCode run lost its event stream. Neither produced a review or changed anything; both were rerun from scratch.
- **Antigravity.** The owner first excluded Gemini Neon on this thread, then allowed it for the review.

## Round 1 (reviewed 2f3faf6)

| #   | Reviewer(s)                  | Finding                                                                                                                    | Verdict                                                                                                                                                                                                |
| --- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Opus, Antigravity (blocking) | ADR 0014 named `#app`; the dashboard's element is `#shelf-app`                                                             | Fixed                                                                                                                                                                                                  |
| 2   | Opus                         | ADR 0008 understated where the helper writes                                                                               | Fixed: `/opt/storagi` and `/var/backups/storagi`                                                                                                                                                       |
| 3   | Opus, OpenCode, Antigravity  | systemd `;` comments were not counted, and a test asserted it                                                              | Fixed: whole-line `;` counts in unit and env files                                                                                                                                                     |
| 4   | Opus, Antigravity (blocking) | `#`-file quote tracking: YAML apostrophes, heredocs, escapes and `$'...'` could hide comments                              | Fixed: YAML no longer tracks quotes; shell skips heredocs and handles escapes, `$'...'` and `;#`; a quote left open fails                                                                              |
| 5   | Opus, OpenCode, Antigravity  | Regex detection: after `if (...)`, after `export default`, postfix `++`, `.return`                                         | Fixed                                                                                                                                                                                                  |
| 6   | Opus, Antigravity (blocking) | The `@vitest-environment` exemption could match elsewhere in a file                                                        | Fixed: only the whole first line is exempt                                                                                                                                                             |
| 7   | Opus                         | Counting per file lets one comment be swapped for another                                                                  | Fixed in the skill text; the ratchet stays a count                                                                                                                                                     |
| 8   | Opus                         | The plan's reason for not using TypeScript was inaccurate                                                                  | Fixed                                                                                                                                                                                                  |
| 9   | OpenCode                     | ADR 0009 overstated the startup-message rule (`new URL` throws `Invalid URL`)                                              | Fixed by narrowing the ADR; the code is unchanged because this PR must not change behaviour                                                                                                            |
| 10  | OpenCode, Antigravity        | `.jsx` was not scanned and `.tsx` JSX text could confuse the scanner                                                       | Fixed: JSX files fail the check with a clear message (there are none)                                                                                                                                  |
| 11  | OpenCode                     | The contrast notes were ledgered as Decision Records                                                                       | Fixed: Tautology and Stale in stage 298                                                                                                                                                                |
| 12  | Antigravity (blocking)       | HTML: case-sensitive tags, whitespace before `>`                                                                           | Fixed                                                                                                                                                                                                  |
| 13  | Antigravity (blocking)       | HTML: `</script>` inside a JavaScript string                                                                               | Doesn't hold: HTML ends a script element at the first `</script>`, even inside a string, so the scanner matches the browser. Antigravity accepted this in its re-check                                 |
| 14  | Antigravity (blocking)       | HTML: `<!--` inside an attribute value counts as a comment                                                                 | Declined and documented in the skill: a loud false positive that can never hide a comment; no such attribute exists, and a fix needs an attribute tokenizer. Antigravity accepted this in its re-check |
| 15  | Antigravity                  | ADR 0016 (Dependabot) fails the ADR bar; the agent-name rule sat in the wrong ADR; ADR 0014's Touch bullet mixed two rules | Fixed: 0016 removed and its policy moved to the README; the agent-name reason moved to `server/README.md`; the bullet split                                                                            |
| 16  | Antigravity                  | Actions pin exemption too loose; baseline read twice                                                                       | Fixed: YAML only, exact `# vN(.N)*`; read once                                                                                                                                                         |

Fix commit: `7a2855f`.

## Round 2 (re-checked 7a2855f)

All three reviewers confirmed every round 1 finding resolved (Antigravity accepted 13 and 14). New items:

| #   | Reviewer(s)                            | Finding                                                                                                                           | Verdict                                                                                                                        |
| --- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| 17  | Opus, OpenCode, Antigravity (blocking) | Round 1's heredoc code took `$((1 << 2))` and `<<<word` for heredocs, and a heredoc that never ended hid the rest of the file     | Fixed in `3c73fa3`: not after or before another `<`, the delimiter must start with a letter, and an unterminated heredoc fails |
| 18  | Opus, OpenCode, Antigravity (blocking) | The plan's sentence on env and YAML comments no longer matched the code; env files had stopped counting inline `#`                | Fixed in `3c73fa3`: env files count inline `#` (Node's `--env-file`) and whole-line `;`; the plan matches                      |
| 19  | OpenCode, Antigravity                  | `<<\EOF` heredocs and `\` line continuations before a comment                                                                     | Fixed in `e37276a`                                                                                                             |
| 20  | Antigravity                            | `for await (...) /re/`; the unclosed `$'` message                                                                                 | Fixed in `e37276a`                                                                                                             |
| 21  | OpenCode                               | A quoted `#` in YAML now counts as a comment                                                                                      | Declined: a loud false positive, documented in stage 295; no tracked YAML has it                                               |
| 22  | OpenCode                               | Stage 298 still said the contrast notes "are listed as Decision Records"; the README's Dependabot sentence covered all ecosystems | Fixed                                                                                                                          |
| 23  | Opus, OpenCode, Antigravity            | Stage 295 linked this record before it existed                                                                                    | Fixed: this record                                                                                                             |

Each scanner fix has a test, and reverting each fix makes a test fail. The scanner still agrees with TypeScript 5.9 on all 708 comments at `8ae8e88`.

## Round 3

In progress.

## Repository checks

After each round, this worktree's `HEAD`, a clean `git status`, and `git ls-remote --heads origin` matched their values before the reviews. Each reviewer worktree was still at its starting commit with a clean status, and was removed together with its branch.
