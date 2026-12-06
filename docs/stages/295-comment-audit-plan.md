# 295: Comment audit, plan and integration

- Status: completed, pending independent review
- Started: 2026-12-06 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 Code, Claude session `fac95a32-3450-41d6-a11c-4104fb18330a`
- Provider/model/effort: coordinator Claude `claude-opus-5-5`; effort not set by the owner, unverified
- Workspace/branch and starting commit: `t3/audit-delete-comments` from `main` at `8ae8e88`
- Scope and acceptance criteria: the owner asked to look at every code comment and sort it into one of four kinds, then act on it:
  - **Tautology** (repeats what the code already shows) and **Stale** (describes code or behaviour that is gone): delete.
  - **Excuse** (lets a hacky implementation stand): delete and file a GitHub issue to fix the implementation.
  - **Decision Record** (an important, non-obvious decision): move into an ADR in `docs/adr/`, then delete.

  Afterwards: a lint rule that bans comments across the codebase, as a ratchet that assumes some comments survive this PR; a repository `/delete-comment` skill to repeat the audit; and an estimate of the lines shed by deleting every comment. Behaviour unchanged; `npm run format:check` and `npm run check` pass.

## Decisions

- **What counts as a comment.** Every comment in a tracked code or configuration file: TypeScript and JavaScript (`//`, `/* */`), CSS, HTML (`<!-- -->`), shell scripts, the Git hook, systemd units, the sudoers rule, YAML and `server/.env.example`. Markdown and JSON are prose or data, not code. Shebangs are not comments.
- **Exempt from the ban.** Only comments a tool reads: GitHub Actions version pins (`uses: owner/action@<sha> # v6`), which Dependabot rewrites. Nothing else in the tree is a directive (checked: no `@ts-`, `eslint`, `prettier-ignore`, `gitleaks:allow` or `/// <reference>` comments).
- **Design explorations are in scope.** `design/explorations/` is code kept as history; it holds about a fifth of all comments, so it is audited like the rest.
- **Decision Records meet the ADR bar.** A comment is a Decision Record only when a future editor could reasonably "fix" the code the wrong way without it: hard to reverse or easy to break, surprising, and the result of a real trade-off. The audit groups them into a few themed ADRs instead of one ADR per comment; each ADR names the code it governs so it can still be found.
- **Stages.** Four delegated agents classify and delete in disjoint areas, each writing its own stage record with a per-comment ledger, and drafting (not filing) issues and ADR text. The coordinator writes the ADRs, files the issues, writes the lint rule and the skill, and records integration here.

| Stage | Area                                                               | Comments at start (approximate) |
| ----- | ------------------------------------------------------------------ | ------------------------------- |
| 296   | `server/` (including `.env.example`), `cli/`                       | 156                             |
| 297   | `scripts/`, `deploy/`, `.githooks/`, `.github/`, `.prettierignore` | 303                             |
| 298   | `web/`                                                             | 320                             |
| 299   | `design/explorations/`                                             | 196                             |

The starting counts come from a throwaway inventory (TypeScript 5.9's comment ranges for TypeScript and JavaScript, patterns for the rest); the shell count is approximate.

- **The owner's ADR guidance.** The owner pointed to a post by Matt Pocock on ADRs. Only the post itself could be read; its replies did not load. Its three points match the bar above: write an ADR when the decision is made, delete or mark ADRs that are no longer true, and write one only for a decision that is hard to reverse, surprising and a real trade-off. Its "straight to main, no PR" advice is not followed here, because the owner's workflow puts every change through a PR.
- **Ratchet, not a big bang.** The rule fails a file that has more comments than `scripts/comment-baseline.json` allows; files not listed allow none. A count below the baseline also fails until `--update` lowers it, so the baseline always matches the tree and cannot refill. `--update` never raises a count.
- **A small scanner, not ESLint.** The repository has no linter. ESLint would need a plugin for a "no comments" rule and would not read shell, systemd, YAML, CSS or HTML. Instead, `scripts/check-comments.mjs` (Node, no dependencies) tokenizes TypeScript and JavaScript, CSS, HTML with its embedded scripts and styles, and `#`-comment files. The server and CLI pin TypeScript 7.0, which has no compiler API; `web/`'s TypeScript 5.9 has one, but the root check would then depend on `web/node_modules`. Instead the scanner was cross-checked against TypeScript 5.9 (see Verification).
- **Decision records already written elsewhere are not copied.** Of the 97 Decision Records (100 before review reclassified three contrast notes), about two thirds were already recorded in a README, a guide in `docs/`, an ADR or the design handoff. The agents' records say where. The rest became nine themed ADRs, an amendment to ADR 0002, and two sentences in READMEs: the Dependabot major-version policy (README) and the reason for the agent-name character rule (`server/README.md`), which review found below the ADR bar or in the wrong ADR.
- **The owner was away.** The owner asked the coordinator to use its judgement through to the PR. They first ruled out Gemini Neon (Antigravity) on this thread, then allowed it for the review.

## Changes

- **Comments.** The four area stages deleted every comment except eight kept ones. See [296](296-comment-audit-server-cli.md), [297](297-comment-audit-scripts-ops.md), [298](298-comment-audit-web.md) and [299](299-comment-audit-design.md).
- **Lint rule.** `scripts/check-comments.mjs`, with its tests in `scripts/check-comments.test.mjs` and the baseline in `scripts/comment-baseline.json`. `npm run lint:comments` runs the tests and the check, and `npm run check` (and so CI) runs it first.
  - Exempt: GitHub Actions version pins and `// @vitest-environment`, the only tool directives in the tree.
  - Only whole-line comments count in systemd units (`#` or `;`), the sudoers rule and ignore files (`#`), as those formats define. Env files count whole-line `#` and `;` (systemd's `EnvironmentFile`) and trailing `#` after whitespace (Node's `--env-file`). YAML counts any `#` after whitespace, without tracking quotes, so a quoted `#` is a loud false positive. Shell scripts count `#` outside quotes and heredocs; a quote or heredoc left open fails the check instead of hiding later comments. A `@vitest-environment` directive is exempt only on a file's first line.
- **ADRs.**
  - New: [0007](../adr/0007-sandboxed-hover-previews.md) Hover preview sandbox, [0008](../adr/0008-root-deploy-helper-distrusts-its-caller.md) root deploy helper, [0009](../adr/0009-startup-errors-never-echo-config-values.md) startup errors, [0010](../adr/0010-deferred-delete-flushes-on-page-close.md) deferred delete on close, [0011](../adr/0011-koi-motion-is-the-owners-switch.md) koi motion, [0012](../adr/0012-brand-mark-is-baked-data.md) brand mark, [0013](../adr/0013-two-typefaces-figures-in-mono.md) typefaces, [0014](../adr/0014-browser-behaviour-the-dashboard-relies-on.md) browser behaviour and [0015](../adr/0015-shell-and-os-behaviour-the-scripts-rely-on.md) shell and OS behaviour.
  - Amended: [0002](../adr/0002-tus-resumable-uploads.md) now says tus's `expiration` extension is left out on purpose.
  - Not moved: the contrast-ratio notes on colour tokens are facts, not decisions, and one was wrong (6.9:1 against a measured 8.2:1); stage 298's ledger now lists them as Tautology and Stale.
- **Issues for the 11 Excuses:**

  | Issue                                                | Shortcut                                                              | Stage |
  | ---------------------------------------------------- | --------------------------------------------------------------------- | ----- |
  | [#59](https://github.com/WilsonXY/storagi/issues/59) | Preview concurrency cap is module-global                              | 296   |
  | [#60](https://github.com/WilsonXY/storagi/issues/60) | Enrollment calls `allowInsecureRequests`, apparently without need     | 296   |
  | [#61](https://github.com/WilsonXY/storagi/issues/61) | Preview tests sized around timing-sensitive tests elsewhere           | 296   |
  | [#62](https://github.com/WilsonXY/storagi/issues/62) | Preview cancellation test sleeps 200 ms                               | 296   |
  | [#63](https://github.com/WilsonXY/storagi/issues/63) | Fixed 1.5 s sleep in the mocked browser acceptance                    | 297   |
  | [#64](https://github.com/WilsonXY/storagi/issues/64) | Forced style flush in the Transfers panel check                       | 297   |
  | [#65](https://github.com/WilsonXY/storagi/issues/65) | Retry loop around the Text Refresh check                              | 297   |
  | [#66](https://github.com/WilsonXY/storagi/issues/66) | The `systemd-run` shim parses `EnvironmentFile` with shell rules      | 297   |
  | [#67](https://github.com/WilsonXY/storagi/issues/67) | Deletes beyond Chromium's 256 keepalive requests are dropped on close | 298   |
  | [#68](https://github.com/WilsonXY/storagi/issues/68) | Hover preview cache capped by count, not memory                       | 298   |
  | [#69](https://github.com/WilsonXY/storagi/issues/69) | Held renders during a swipe force callers to patch around them        | 298   |

- **Skill.** `.claude/skills/delete-comment/SKILL.md` repeats this audit and lowers the ratchet.
- **Docs.** README "Formatting and secret checks" describes the ban. `AGENTS.md` tells agents to write no comments.

## Verification

- **Scanner against TypeScript.** At `8ae8e88`, `findComments` and TypeScript 5.9's comment ranges were run over every tracked `.ts`, `.js` and `.mjs` file. They agree on all 708 comments, except the exempt `@vitest-environment` directive. The throwaway inventory had missed comments just before a closing `}`, which the agents found by reading the files.
- **Tests.**
  - `node --test scripts/check-comments.test.mjs` passes 7 of 7 after the review fixes (6 of 6 before).
  - Four mutations of the scanner each made a test fail: regex literals treated as code, the pin exemption removed, trailing shell comments ignored, and `lowered` keeping zero counts.
- **Remote check.** `npm run setup && npm run format:check && npm run check` ran on the remote box via `remote-run.sh`, on the full audited tree before the ADRs and skill were added, and exited 0:
  - format check clean;
  - `lint:comments` 6 of 6;
  - server 87 of 87, web 232 of 232 in 19 files, cli 17 of 17;
  - acceptance 11 of 11; the deploy tests passed;
  - all three type checks and builds passed.
- **Not run.** The CI-only browser checks (`scripts/acceptance-text-browser.test.ts`, `scripts/acceptance-retention-browser.test.ts`) need a pinned Chromium; CI runs them on the PR.
- **Lines shed.** At `8ae8e88` the 118 code and configuration files hold 35,345 lines, with 952 comments as the rule counts them. This PR removes 972 lines from code and adds back 74 that only lost a trailing comment: 898 fewer lines, about 2.5%.

  | Area                                              | Lines shed |
  | ------------------------------------------------- | ---------- |
  | `web/`                                            | 305        |
  | `scripts/`                                        | 224        |
  | `design/explorations/`                            | 184        |
  | `server/`                                         | 111        |
  | `cli/`                                            | 39         |
  | `deploy/`, hooks, workflows and `.prettierignore` | 35         |

  The eight kept comments are whole lines, so deleting them too sheds about 906 lines in all.

## Findings and limitations

- **Kept: the eight header lines of six manual acceptance scripts.** `docs/verification.md` and `web/README.md` send readers to those headers for each script's command and prerequisites. They can go once the commands move into `docs/verification.md`. They are the whole baseline.
- **Host copies now differ from the repository by comments.** The owner's manual `cmp` steps in `docs/system-service.md` and `docs/auto-deploy.md` will report differences for `scripts/storagi-promote`, the four `deploy/` units and the sudoers rule. Only comments changed, and no tool compares them automatically, so deploys are unaffected. Reinstall those files when convenient, so the next `cmp` is clean.
- **Possible weakened check, [#60](https://github.com/WilsonXY/storagi/issues/60).** `server/src/enroll.ts` calls `allowInsecureRequests`, and the comment that justified it looks wrong for openid-client 6. This needs a real enrollment to confirm before the call is removed.
- **History now disagrees with code.** `design/explorations/HANDOFF.md` says interface transitions always play, but `web/src/style.css` honours reduced motion for panel transitions. HANDOFF is history, so ADR 0011 records the current rule.

## Handoff

Reviewed in [stage 300](300-comment-audit-reviews.md); the review fixes are listed there.
