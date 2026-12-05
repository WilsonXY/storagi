# 297: Comment audit, scripts and operations files

- Status: completed (uncommitted; the coordinator integrates and commits)
- Started / completed: 2026-12-06 (Asia/Kuala_Lumpur)
- Coordinator thread: see stage 295
- Agent/task: Claude Code subagent `a0c42ff700141b6d5` ("Comment audit scripts+ops"), delegated by the stage 295 coordinator
- Provider/model/effort: Claude `claude-opus-5-5`, effort `high`, both read from this agent's own session log
- Workspace/branch and starting commit: `t3/audit-delete-comments` from `main` at `8ae8e88`
- Scope and acceptance criteria: every comment in the tracked files under `scripts/`, `deploy/`, `.githooks/`, `.github/` and in `.prettierignore` (Markdown and JSON excluded), classified as Tautology, Stale, Excuse or Decision Record per the stage 295 brief and acted on: Tautology and Stale deleted; Excuse deleted with a drafted issue; Decision Record deleted and recorded verbatim below. Only comment lines and the blank lines they leave are removed; Prettier run on changed TypeScript and JavaScript; `sh -n`/`bash -n` pass on every changed shell script; nothing committed.

## Decisions

- **Installed copies are not compared by any tool or test.** `deploy/*` units, `deploy/storagi-deploy.sudoers` and `scripts/storagi-promote` are installed on the host by hand. No script, test or deploy step compares an installed copy with the repository: `scripts/storagi-promote` only reads `ExecStart` from the installed unit, `scripts/deploy.sh` reads it from the staged release, and `scripts/deploy.test.ts` compares a fixture unit with itself. Only the owner's manual procedures in `docs/system-service.md` (step 4, step 10, "What the helper never does") and `docs/auto-deploy.md` (steps 3 and 5, "Operating it") run `cmp` between repository and installed copies. Per the coordinator's rule (a tool or test), these files were audited like the rest. See Findings for the owner-visible effect.
- **Manual acceptance headers kept.** `docs/verification.md` says of the optional manual checks: "Each script's header gives its exact command and prerequisites", and `docs/verification.md` (CI section) and `web/README.md` point to the header of `scripts/acceptance-browser.mjs` for the Playwright prerequisites. The run-command and prerequisite lines of those headers are kept (see Kept); their descriptive lines, which the verification table already states, are deleted.
- **Tests read script text, not comments.** `scripts/deploy.test.ts` and `scripts/autodeploy.test.ts` rewrite exact code lines (`opt=/opt/storagi` and the other path constants, `live_manifest=…`), insert after `set -euo pipefail`, replace ` cli/storagi.tgz)` in `verify-release.sh`, and compare line counts of a copy with its own source. None matches comment text, and every matched line is still present once.
- **Decision Records already in the docs** are still listed verbatim below so the coordinator can check them, with the doc that already records them; those need no new ADR text.

## Changes

Comment lines removed from 25 files; five trailing comments stripped from code lines (`scripts/storagi-promote` `healthy()` and `app_config()`, `scripts/deploy.test.ts` `staged`, two `writeFileSync` calls in `scripts/autodeploy.test.ts`). No code, test or configuration value changed. `.github/workflows/check.yml` keeps its two `# v6` Actions pins (exempt).

## Ledger

Lines are at the starting commit `8ae8e88`. Consecutive lines that form one comment share a row.

| File                                           | Line                      | Kind            | Reason                                                               |
| ---------------------------------------------- | ------------------------- | --------------- | -------------------------------------------------------------------- |
| `.githooks/pre-commit`                         | 2-3                       | Tautology       | README development section describes the hook and whole-file staging |
| `.githooks/pre-commit`                         | 5                         | Decision Record | Git pathspec-mode variables leak in from the caller                  |
| `.githooks/pre-commit`                         | 7                         | Tautology       | explains Git pathspec glob semantics only                            |
| `.github/dependabot.yml`                       | 16-17                     | Decision Record | majors ignored; keeps `@types/node` on Node 22                       |
| `.github/workflows/check.yml`                  | 7                         | Tautology       | docs/verification.md records the weekly run                          |
| `.github/workflows/check.yml`                  | 20                        | Exempt          | Actions version pin                                                  |
| `.github/workflows/check.yml`                  | 23                        | Exempt          | Actions version pin                                                  |
| `.github/workflows/check.yml`                  | 46                        | Tautology       | docs/verification.md records ffmpeg with libwebp/libx264             |
| `.prettierignore`                              | 1                         | Tautology       | README lists what `.prettierignore` excludes                         |
| `.prettierignore`                              | 8                         | Tautology       | README lists what `.prettierignore` excludes                         |
| `deploy/storagi-autodeploy.service`            | 1-2                       | Tautology       | docs/auto-deploy.md describes the unit and hand install              |
| `deploy/storagi-autodeploy.service`            | 14                        | Tautology       | docs/auto-deploy.md webhook paragraph says the same                  |
| `deploy/storagi-autodeploy.service`            | 16                        | Tautology       | docs/auto-deploy.md Unit settings explains both timeouts             |
| `deploy/storagi-autodeploy.service`            | 21-25                     | Decision Record | sandbox omits NoNewPrivileges and capability limits for sudo         |
| `deploy/storagi-autodeploy.timer`              | 1                         | Tautology       | Description line and docs/auto-deploy.md say it                      |
| `deploy/storagi-deploy.sudoers`                | 1-2 (first two sentences) | Tautology       | docs/auto-deploy.md install step 3 and threat model                  |
| `deploy/storagi-deploy.sudoers`                | 2-3 (sudo-rs sentence)    | Decision Record | sudo-rs forbids argument wildcards; helper validates argument        |
| `deploy/storagi.service`                       | 1                         | Tautology       | docs/system-service.md layout and hand install                       |
| `deploy/storagi.service`                       | 6                         | Tautology       | docs/system-service.md: no start limit, discovery retries            |
| `deploy/storagi.service`                       | 15                        | Tautology       | docs/system-service.md Start-time check                              |
| `deploy/storagi.service`                       | 23                        | Tautology       | docs/system-service.md describes the sandbox                         |
| `deploy/storagi.service`                       | 31                        | Tautology       | docs/system-service.md lists address families and why                |
| `deploy/storagi.service`                       | 46                        | Decision Record | MemoryDenyWriteExecute omitted for V8's JIT                          |
| `deploy/tailscaled-storagi.service`            | 1-2                       | Tautology       | docs/tailscale-node.md explains the separate node                    |
| `deploy/tailscaled-storagi.service`            | 9                         | Decision Record | DynamicUser keeps node changes root-only                             |
| `deploy/tailscaled-storagi.service`            | 13                        | Tautology       | variable name and docs/tailscale-node.md say it                      |
| `deploy/tailscaled-storagi.service`            | 15                        | Tautology       | docs/tailscale-node.md describes userspace mode                      |
| `deploy/tailscaled-storagi.service`            | 23                        | Decision Record | AF_NETLINK allowed so tailscaled tracks network changes              |
| `scripts/storagi-promote`                      | 2-9                       | Tautology       | docs/system-service.md records role, install, usage, exit codes      |
| `scripts/storagi-promote`                      | 10-13                     | Decision Record | untrusted sudo caller; root helper's trust boundary                  |
| `scripts/storagi-promote`                      | 14                        | Decision Record | `bash -p` drops caller's BASH_ENV and functions                      |
| `scripts/storagi-promote`                      | 17                        | Decision Record | caller environment never reaches a child                             |
| `scripts/storagi-promote`                      | 23-24                     | Decision Record | path constants; tests rewrite lines, no seam                         |
| `scripts/storagi-promote`                      | 37-38                     | Decision Record | bash 5.2 EXIT-trap `return` status quirk                             |
| `scripts/storagi-promote`                      | 40                        | Tautology       | docs/system-service.md: an ss failure counts as open                 |
| `scripts/storagi-promote`                      | 46                        | Decision Record | Host rule recorded; `curl -q` ignores root's curlrc                  |
| `scripts/storagi-promote`                      | 48 (trailing)             | Tautology       | parameter visible at every call site                                 |
| `scripts/storagi-promote`                      | 55                        | Tautology       | docs/system-service.md describes rollback and exit codes             |
| `scripts/storagi-promote`                      | 93                        | Tautology       | section banner; docs list the gates                                  |
| `scripts/storagi-promote`                      | 99-101                    | Decision Record | path check is sanity; caller-uid copy is the boundary                |
| `scripts/storagi-promote`                      | 111-112                   | Decision Record | upgrade-only race guard repeated under the lock                      |
| `scripts/storagi-promote`                      | 123-124                   | Decision Record | RuntimeMaxSec bounds release code, not killing systemd-run           |
| `scripts/storagi-promote`                      | 127-130                   | Decision Record | app's own config check with minimal output                           |
| `scripts/storagi-promote`                      | 136 (trailing)            | Tautology       | function body shows what it sets                                     |
| `scripts/storagi-promote`                      | 141                       | Decision Record | root validates values printed by release code                        |
| `scripts/storagi-promote`                      | 147                       | Tautology       | docs gates: the running release's config check                       |
| `scripts/storagi-promote`                      | 156-157                   | Decision Record | copy reads staging as caller uid, writes sandboxed                   |
| `scripts/storagi-promote`                      | 174                       | Tautology       | docs/system-service.md Release checks step says it                   |
| `scripts/storagi-promote`                      | 176                       | Tautology       | die message and docs say the same                                    |
| `scripts/storagi-promote`                      | 182                       | Tautology       | section banner; docs Cutover step                                    |
| `scripts/storagi-promote`                      | 192-193                   | Decision Record | root never opens paths inside DATA_DIR                               |
| `scripts/storagi-promote`                      | 208                       | Tautology       | docs Cutover step states the retention counts                        |
| `scripts/storagi-autodeploy`                   | 2-8                       | Tautology       | docs/auto-deploy.md "How a tick works"                               |
| `scripts/storagi-autodeploy`                   | 11                        | Tautology       | docs say never sourced; test enforces one-line rewrite               |
| `scripts/storagi-autodeploy`                   | 20                        | Tautology       | function name `newer` says it                                        |
| `scripts/storagi-autodeploy`                   | 23-26                     | Decision Record | webhook secret via credential and `curl -K` pipe                     |
| `scripts/storagi-autodeploy`                   | 43                        | Tautology       | docs step 1 lock; code shows fd reuse                                |
| `scripts/storagi-autodeploy`                   | 47                        | Tautology       | docs step 2 says the same                                            |
| `scripts/storagi-autodeploy`                   | 55-57                     | Tautology       | docs step 3 and State file say it                                    |
| `scripts/storagi-autodeploy`                   | 62                        | Tautology       | loop shows it; docs step 3                                           |
| `scripts/storagi-autodeploy`                   | 73                        | Tautology       | docs step 4 says the same                                            |
| `scripts/storagi-autodeploy`                   | 115                       | Decision Record | `main` wrapper: self-update cannot change a running tick             |
| `scripts/deploy.sh`                            | 2-8                       | Tautology       | docs/system-service.md Deploying section                             |
| `scripts/deploy.sh`                            | 10                        | Tautology       | docs: any failing build step exits 1                                 |
| `scripts/deploy.sh`                            | 16                        | Tautology       | section banner; docs list the gates                                  |
| `scripts/deploy.sh`                            | 26                        | Tautology       | die message and docs: tag pushed to origin                           |
| `scripts/deploy.sh`                            | 38                        | Tautology       | section banner restating docs                                        |
| `scripts/deploy.sh`                            | 44-45                     | Tautology       | docs/system-service.md describes CLI packing                         |
| `scripts/deploy.sh`                            | 52                        | Tautology       | docs: native binding loaded with the unit's node                     |
| `scripts/deploy.sh`                            | 65                        | Tautology       | docs: helper takes signals, deploy.sh reports status                 |
| `scripts/verify-release.sh`                    | 2-4                       | Tautology       | docs Start-time check; argument handling visible                     |
| `scripts/verify-release.sh`                    | 8-9                       | Tautology       | docs Start-time check describes hash and symlinks                    |
| `scripts/verify-release.sh`                    | 18                        | Decision Record | errexit is off inside `$(...)`, so `&&` chains                       |
| `scripts/acceptance-api.test.ts`               | 1                         | Stale           | "after the service handoff"; now part of `npm run check`             |
| `scripts/acceptance-api.test.ts`               | 2                         | Tautology       | docs/verification.md: synthetic OIDC, no bypass                      |
| `scripts/acceptance-browser.mjs`               | 1                         | Tautology       | docs/verification.md table: mocked, against test:preview             |
| `scripts/acceptance-browser.mjs`               | 2-3                       | Kept            | docs point to this header for prerequisites                          |
| `scripts/acceptance-browser.mjs`               | 348                       | Tautology       | gate code and test name show the purpose                             |
| `scripts/acceptance-browser.mjs`               | 583                       | Excuse          | fixed 1500 ms sleep instead of a condition                           |
| `scripts/acceptance-deployment.mjs`            | 1                         | Tautology       | docs/verification.md: anonymous, prints no hostnames                 |
| `scripts/acceptance-deployment.mjs`            | 2                         | Kept            | docs/verification.md relies on the header command                    |
| `scripts/acceptance-deployment.mjs`            | 61                        | Tautology       | byte limit visible on the next line                                  |
| `scripts/acceptance-deployment.test.mjs`       | 1                         | Tautology       | vm-module imports show the isolation                                 |
| `scripts/acceptance-deployment.test.mjs`       | 2                         | Kept            | header command (needs `--experimental-vm-modules`)                   |
| `scripts/acceptance-deployment.test.mjs`       | 305                       | Tautology       | slack term visible in the assertion                                  |
| `scripts/acceptance-large-file.ts`             | 1                         | Tautology       | docs/verification.md: optional manual check                          |
| `scripts/acceptance-large-file.ts`             | 2                         | Kept            | header command with TMPDIR                                           |
| `scripts/acceptance-large-file.ts`             | 3                         | Tautology       | docs/verification.md describes payload and disk use                  |
| `scripts/acceptance-large-file.ts`             | 203                       | Tautology       | streaming loop shows it                                              |
| `scripts/acceptance-retention-browser.test.ts` | 1-4                       | Tautology       | docs/verification.md CI section and web/README give command          |
| `scripts/acceptance-retention-browser.test.ts` | 722                       | Tautology       | narrates the next block                                              |
| `scripts/acceptance-review-fixes.test.ts`      | 1                         | Tautology       | docs/verification.md: independent, no bypass                         |
| `scripts/acceptance-review-fixes.test.ts`      | 2                         | Stale           | "after final handoff"; now in `npm run test:acceptance`              |
| `scripts/acceptance-service-browser.test.ts`   | 1                         | Tautology       | docs/verification.md table describes it                              |
| `scripts/acceptance-service-browser.test.ts`   | 2-3                       | Kept            | header command and prerequisites                                     |
| `scripts/acceptance-service-browser.test.ts`   | 264-265                   | Decision Record | Chromium drops an Origin override; relay instead                     |
| `scripts/acceptance-service-browser.test.ts`   | 302-303                   | Tautology       | explains test step order, not a decision                             |
| `scripts/acceptance-service-browser.test.ts`   | 346                       | Tautology       | synthetic OIDC already documented                                    |
| `scripts/acceptance-text-browser.test.ts`      | 1-3                       | Tautology       | docs/verification.md CI section gives command and prerequisites      |
| `scripts/acceptance-text-browser.test.ts`      | 237                       | Tautology       | init script shows the counting                                       |
| `scripts/acceptance-text-browser.test.ts`      | 298                       | Tautology       | owner history; assertions show it                                    |
| `scripts/acceptance-text-browser.test.ts`      | 481                       | Tautology       | `fastForward(60_000)` shows it                                       |
| `scripts/acceptance-text-browser.test.ts`      | 570                       | Tautology       | `route.fulfill` shows the interception                               |
| `scripts/acceptance-text-browser.test.ts`      | 593                       | Tautology       | fixture names show it                                                |
| `scripts/acceptance-text-browser.test.ts`      | 600                       | Tautology       | narrates the next statement                                          |
| `scripts/acceptance-text-browser.test.ts`      | 642                       | Tautology       | narrates the assertions                                              |
| `scripts/acceptance-text-browser.test.ts`      | 659                       | Tautology       | narrates the assertions                                              |
| `scripts/acceptance-text-browser.test.ts`      | 678                       | Tautology       | narrates the assertions                                              |
| `scripts/acceptance-text-browser.test.ts`      | 739                       | Tautology       | narrates the assertions                                              |
| `scripts/acceptance-text-browser.test.ts`      | 964                       | Tautology       | narrates the assertions                                              |
| `scripts/acceptance-text-browser.test.ts`      | 983                       | Tautology       | narrates the reload                                                  |
| `scripts/acceptance-text-browser.test.ts`      | 986                       | Tautology       | narrates the reload                                                  |
| `scripts/acceptance-text-browser.test.ts`      | 989                       | Tautology       | narrates the `mouseSwipe` helper                                     |
| `scripts/acceptance-text-browser.test.ts`      | 1054                      | Tautology       | narrates the swipe proof                                             |
| `scripts/acceptance-text-browser.test.ts`      | 1190                      | Tautology       | narrates the following steps                                         |
| `scripts/acceptance-text-browser.test.ts`      | 1251                      | Tautology       | assertion message says it                                            |
| `scripts/acceptance-text-browser.test.ts`      | 1272                      | Tautology       | narrates the upload                                                  |
| `scripts/acceptance-text-browser.test.ts`      | 1283                      | Tautology       | code reads both boxes in one `evaluate`                              |
| `scripts/acceptance-text-browser.test.ts`      | 1346                      | Tautology       | narrates the comparison                                              |
| `scripts/acceptance-text-browser.test.ts`      | 1396-1397                 | Excuse          | retry loop papers over a Refresh/poll race                           |
| `scripts/acceptance-text-browser.test.ts`      | 1406                      | Tautology       | narrates the `nth(14)` wait                                          |
| `scripts/acceptance-text-browser.test.ts`      | 1444-1445                 | Tautology       | narrates the loop and fake clock                                     |
| `scripts/acceptance-text-browser.test.ts`      | 1475                      | Tautology       | explains a 2 s fast-forward the code shows                           |
| `scripts/acceptance-text-browser.test.ts`      | 1524                      | Tautology       | narrates the session extension                                       |
| `scripts/acceptance-transfer-panel.mjs`        | 1                         | Tautology       | docs/verification.md: against the mocked preview                     |
| `scripts/acceptance-transfer-panel.mjs`        | 2                         | Kept            | header command, port and variable                                    |
| `scripts/acceptance-transfer-panel.mjs`        | 43                        | Excuse          | forced style flush through a discarded read                          |
| `scripts/acceptance-transfer-panel.mjs`        | 131                       | Tautology       | explains which test covers other widths                              |
| `scripts/acceptance-transfer-panel.mjs`        | 175                       | Tautology       | code clears `showSaveFilePicker`                                     |
| `scripts/autodeploy.test.ts`                   | 1-3                       | Tautology       | package.json `test:deploy` and docs/verification.md                  |
| `scripts/autodeploy.test.ts`                   | 51                        | Tautology       | a test asserts exactly this                                          |
| `scripts/autodeploy.test.ts`                   | 93-94                     | Tautology       | stub script body shows the behaviour                                 |
| `scripts/autodeploy.test.ts`                   | 112                       | Tautology       | shim body shows the behaviour                                        |
| `scripts/autodeploy.test.ts`                   | 153                       | Tautology       | helper body shows it                                                 |
| `scripts/autodeploy.test.ts`                   | 183                       | Tautology       | assertions and docs/auto-deploy.md say it                            |
| `scripts/autodeploy.test.ts`                   | 196                       | Tautology       | helper body asserts it                                               |
| `scripts/autodeploy.test.ts`                   | 217                       | Tautology       | `quiet` helper body shows it                                         |
| `scripts/autodeploy.test.ts`                   | 257                       | Tautology       | the assertion shows it                                               |
| `scripts/autodeploy.test.ts`                   | 266                       | Tautology       | narrates the next assertions                                         |
| `scripts/autodeploy.test.ts`                   | 353                       | Tautology       | narrates the next assertions                                         |
| `scripts/autodeploy.test.ts`                   | 520 (trailing)            | Tautology       | test name explains the manual deploy                                 |
| `scripts/autodeploy.test.ts`                   | 541                       | Tautology       | test name and docs/auto-deploy.md say it                             |
| `scripts/autodeploy.test.ts`                   | 555 (trailing)            | Tautology       | code shows a tracked edit                                            |
| `scripts/autodeploy.test.ts`                   | 556                       | Tautology       | `replace()` shows the marker                                         |
| `scripts/deploy.test.ts`                       | 1-3                       | Tautology       | package.json `test:deploy` and docs/verification.md                  |
| `scripts/deploy.test.ts`                       | 55 (trailing)             | Tautology       | the assignment in `before` shows it                                  |
| `scripts/deploy.test.ts`                       | 69                        | Tautology       | a test asserts exactly this                                          |
| `scripts/deploy.test.ts`                       | 102                       | Tautology       | fixture code shows it                                                |
| `scripts/deploy.test.ts`                       | 105                       | Tautology       | the `tsc` call shows it                                              |
| `scripts/deploy.test.ts`                       | 118                       | Tautology       | `if [ -f cli/package.json ]` shows it                                |
| `scripts/deploy.test.ts`                       | 144                       | Tautology       | `replace()` shows it                                                 |
| `scripts/deploy.test.ts`                       | 150                       | Tautology       | `replaceAll` shows it                                                |
| `scripts/deploy.test.ts`                       | 177                       | Tautology       | the capture shim shows it                                            |
| `scripts/deploy.test.ts`                       | 237                       | Tautology       | `replaceAll` shows it                                                |
| `scripts/deploy.test.ts`                       | 242                       | Tautology       | fixture quoting; docs show the live format                           |
| `scripts/deploy.test.ts`                       | 251                       | Tautology       | shim template shows it                                               |
| `scripts/deploy.test.ts`                       | 254-255                   | Decision Record | `kill -0` sees unreaped zombies on CI                                |
| `scripts/deploy.test.ts`                       | 257                       | Tautology       | shim body shows it                                                   |
| `scripts/deploy.test.ts`                       | 278-279                   | Tautology       | shim body shows it                                                   |
| `scripts/deploy.test.ts`                       | 281                       | Tautology       | restates the helper's `curl -q` decision                             |
| `scripts/deploy.test.ts`                       | 294-295                   | Tautology       | shim body shows it                                                   |
| `scripts/deploy.test.ts`                       | 310-311                   | Tautology       | shim body shows it                                                   |
| `scripts/deploy.test.ts`                       | 324                       | Tautology       | shim body shows it                                                   |
| `scripts/deploy.test.ts`                       | 333-334                   | Excuse          | shell sourcing stands in for systemd's EnvironmentFile parser        |
| `scripts/deploy.test.ts`                       | 335-336                   | Tautology       | the `config-hangs` branch shows it                                   |
| `scripts/deploy.test.ts`                       | 363                       | Tautology       | code shows it                                                        |
| `scripts/deploy.test.ts`                       | 415                       | Tautology       | code shows it                                                        |
| `scripts/deploy.test.ts`                       | 443                       | Tautology       | code shows it                                                        |
| `scripts/deploy.test.ts`                       | 471                       | Tautology       | function body shows it                                               |
| `scripts/deploy.test.ts`                       | 489                       | Tautology       | function body shows it                                               |
| `scripts/deploy.test.ts`                       | 499                       | Tautology       | function body shows it                                               |
| `scripts/deploy.test.ts`                       | 531                       | Tautology       | assertion; docs record `bash -p`                                     |
| `scripts/deploy.test.ts`                       | 583                       | Tautology       | narrates the assertions                                              |
| `scripts/deploy.test.ts`                       | 594                       | Tautology       | narrates the assertions                                              |
| `scripts/deploy.test.ts`                       | 604                       | Tautology       | narrates the assertions                                              |
| `scripts/deploy.test.ts`                       | 621                       | Tautology       | narrates the assertions                                              |
| `scripts/deploy.test.ts`                       | 634                       | Tautology       | narrates the assertion                                               |
| `scripts/deploy.test.ts`                       | 643                       | Tautology       | narrates the assertions                                              |
| `scripts/deploy.test.ts`                       | 650                       | Tautology       | narrates the assertions                                              |
| `scripts/deploy.test.ts`                       | 664                       | Tautology       | narrates the assertions                                              |
| `scripts/deploy.test.ts`                       | 671-672                   | Tautology       | narrates the assertions                                              |
| `scripts/deploy.test.ts`                       | 697                       | Tautology       | narrates the assertions                                              |
| `scripts/deploy.test.ts`                       | 734                       | Tautology       | narrates the loop                                                    |
| `scripts/deploy.test.ts`                       | 778                       | Tautology       | narrates the next step                                               |
| `scripts/deploy.test.ts`                       | 787                       | Tautology       | narrates the next step                                               |
| `scripts/deploy.test.ts`                       | 804                       | Tautology       | shim body shows it                                                   |
| `scripts/deploy.test.ts`                       | 837                       | Tautology       | case table shows the statuses                                        |
| `scripts/deploy.test.ts`                       | 897                       | Tautology       | case label shows it                                                  |
| `scripts/deploy.test.ts`                       | 904                       | Tautology       | case label shows it                                                  |
| `scripts/deploy.test.ts`                       | 934-935                   | Tautology       | type and case table show it                                          |
| `scripts/deploy.test.ts`                       | 1095                      | Tautology       | explains one case; label shows it                                    |
| `scripts/deploy.test.ts`                       | 1101                      | Tautology       | stage history; the cases show it                                     |
| `scripts/deploy.test.ts`                       | 1120                      | Tautology       | case labels show it                                                  |
| `scripts/deploy.test.ts`                       | 1156                      | Tautology       | expectations show it                                                 |
| `scripts/deploy.test.ts`                       | 1374-1375                 | Tautology       | narrates the injected trap                                           |
| `scripts/deploy.test.ts`                       | 1497                      | Tautology       | case labels show it                                                  |
| `scripts/deploy.test.ts`                       | 1517                      | Tautology       | subtest name shows it                                                |
| `scripts/deploy.test.ts`                       | 1584                      | Tautology       | helper body shows it                                                 |

## Decision records

Proposed ADR themes: **A. Root deploy helper trust boundary** (the helper, sudoers rule and auto-deploy secret); **B. Shell, Git and test-harness quirks the deploy and hook scripts depend on**; **C. systemd sandbox exceptions**; **D. Dependency update policy**; **E. Browser test platform quirks**.

1. `scripts/storagi-promote`, file header (lines 10-13). Theme A. Already recorded: `docs/system-service.md` "What the helper never does", `docs/auto-deploy.md` "Threat model".

   ```sh
   # The caller is untrusted: it may be an unprivileged account whose passwordless sudo rule allows
   # only this file. It chooses the release code, and that code only ever runs as $app under systemd.
   # This script never runs release code as root, reads the staging dir only with the caller's own
   # uid, never installs or changes a unit or sudoers file, and writes only under $opt and $backups.
   ```

2. `scripts/storagi-promote`, file header (line 14), about the `#!/bin/bash -p` shebang. Theme A. Already recorded: `docs/system-service.md` "What the helper never does" (`bash -p`, every exported variable unset); `scripts/deploy.test.ts` asserts the shebang.

   ```sh
   # bash -p ignores BASH_ENV, SHELLOPTS and exported functions.
   ```

3. `scripts/storagi-promote`, environment clearing loop before `set -euo pipefail` (line 17). Theme A. Already recorded: `docs/system-service.md` "What the helper never does". Not recorded: why the loop tolerates `unset` failing (`SHELLOPTS` is readonly).

   ```sh
   # Nothing from the caller's environment reaches a child (SHELLOPTS is readonly; bash set it).
   ```

4. `scripts/storagi-promote`, installed path constants `opt=` … `deployer=` (lines 23-24). Theme A. Already recorded: `docs/system-service.md` "What the helper never does" (paths are constants; tests rewrite only those lines).

   ```sh
   # Installed paths. Tests run a copy with only these lines rewritten: no argument or variable
   # from the caller can change them.
   ```

5. `scripts/storagi-promote`, `wait_for()` (lines 37-38). Theme B. Not recorded anywhere; a future editor could drop the explicit `return 0`.

   ```sh
   # Explicit "return 0": in bash <= 5.2 a bare return during the EXIT trap (rollback) reuses the
   # status from before the trap, so a successful wait would read as failed.
   ```

6. `scripts/storagi-promote`, `code()` health probe (line 46). Theme A. The Host rule is recorded in `docs/system-service.md` step 5 ("with the origin host as `Host`"); `curl -q` (must be the first argument, so root's own curl configuration is never read) is not recorded in the docs, only enforced by the curl shim in `scripts/deploy.test.ts`.

   ```sh
   # The app answers 400 unless Host is the PUBLIC_ORIGIN authority. -q: no ~/.curlrc.
   ```

7. `scripts/storagi-promote`, refusal gate on the staging path (lines 99-101). Theme A. Already recorded: `docs/system-service.md` steps 1 and 3 (the copy reads as the caller, so a swapped directory reaches only what the caller could read). The explicit "not the security boundary" framing is not stated.

   ```sh
   # Sanity, not the security boundary (the caller can still swap the tree; the copy below reads it
   # with the caller's uid): a canonical absolute path to a real directory the caller owns, with
   # no ".", "..", "//" or symlink anywhere in it.
   ```

8. `scripts/storagi-promote`, auto-deploy account tag check under the lock (lines 111-112). Theme A. Already recorded: `docs/auto-deploy.md` exit 75 row and "Threat model" (a race guard, not a security boundary).

   ```sh
   # The auto-deploy account (docs/auto-deploy.md) only upgrades. Its poller checked before building;
   # this repeats the check under the lock, after any deploy that ran meanwhile. Others may deploy any tag.
   ```

9. `scripts/storagi-promote`, `as_app` array (lines 123-124). Theme A/B. `RuntimeMaxSec` is recorded in `docs/system-service.md` step 2; why it is used instead of a `timeout` around `systemd-run` is not.

   ```sh
   # Release code runs only as $app, in a sandbox, bounded by RuntimeMaxSec (killing systemd-run
   # would leave the unit running and holding the pipe).
   ```

10. `scripts/storagi-promote`, `config_js` and `app_config()` (lines 127-130). Theme A. Already recorded: `docs/system-service.md` step 2. Not recorded: the `try`/`catch` exists because an uncaught error would print environment values.

    ```sh
    # The app's own config check, with the service's EnvironmentFile: systemd decodes the file and
    # config.ts validates the result, as at service start. Only port, the database file (path.join,
    # as storage.ts) and origin host come out; on error only config.ts's message (an uncaught error
    # prints values).
    ```

11. `scripts/storagi-promote`, `app_config()` output validation (line 141). Theme A. Already recorded: `docs/system-service.md` step 2, last sentence.

    ```sh
    # Release code wrote these, and root uses them: keep them to a port, a host and the fixed database.
    ```

12. `scripts/storagi-promote`, copy section (lines 156-157). Theme A. Already recorded: `docs/system-service.md` step 3.

    ```sh
    # --- Copy: the caller's uid reads the staging dir, so no link or swapped directory can make root
    # read for it; root-without-capabilities, sandboxed to $dest, writes. Links are copied as links.
    ```

13. `scripts/storagi-promote`, `read_as_app()` database backup (lines 192-193). Theme A. Already recorded: `docs/system-service.md` step 5.

    ```sh
    # Root never opens a path in $data: storagi owns it and could hand it to the caller, who could swap
    # a checked file for a link or FIFO. storagi reads (bounded), root writes the 0600 copy.
    ```

14. `deploy/storagi-deploy.sudoers`, header (lines 2-3, last sentence). Theme A. Not recorded: `docs/auto-deploy.md` shows the rule but not why it names no argument.

    ```text
    # Installed by hand as /etc/sudoers.d/storagi-deploy (docs/auto-deploy.md). sudo-rs allows no
    # wildcards inside arguments, so the rule names the command only; the helper checks its one argument.
    ```

15. `scripts/storagi-autodeploy`, `alert()` (lines 23-26). Theme A. Already recorded: `docs/auto-deploy.md` "Discord" and "The webhook URL is a secret".

    ```sh
    # Post one Discord embed: $1 ok|warn|fail (the colour bar), $2 tag (the title links to it), $3 title,
    # $4 description (Discord caps titles at 256 characters). The URL is a secret: bash reads it from the systemd credential and hands it to
    # curl as a config on a pipe, so it is never in argv or the log. A failed post is logged and
    # changes nothing else.
    ```

16. `scripts/storagi-autodeploy`, the final `main "$@"` call (line 115). Theme B. Not recorded: `docs/auto-deploy.md` says the tick resets the clone and re-runs the poller, not that the whole body must stay inside `main` because bash reads a script as it runs.

    ```sh
    # Parsed whole before it runs, so updating the clone cannot change this run mid-way; main always exits.
    ```

17. `scripts/verify-release.sh`, `content_hash()` (line 18). Theme B. Not recorded; covered by the test "a failing find in the release hash fails verify-release" in `scripts/deploy.test.ts`.

    ```sh
      # && and the caller's status check: errexit is off inside $(...).
    ```

18. `.githooks/pre-commit`, before `unset GIT_LITERAL_PATHSPECS …` (line 5). Theme B. Not recorded.

    ```sh
    # `git --literal-pathspecs commit` and the like pass their mode down; the patterns below need the default.
    ```

19. `scripts/deploy.test.ts`, `fixture()` `alive` check for the fake service (lines 254-255). Theme B. Not recorded.

    ```ts
    // The fake service runs while its sleep is alive. kill -0 also succeeds for a killed sleep nobody has
    // reaped yet (a zombie): orphans are reaped at once under a desktop user manager but can linger on CI.
    ```

20. `deploy/storagi.service`, end of `[Service]` (line 46). Theme C. Already recorded: `docs/system-service.md` unit paragraph.

    ```ini
    # Not MemoryDenyWriteExecute: V8's JIT needs writable, executable memory.
    ```

21. `deploy/storagi-autodeploy.service`, sandbox block (lines 21-25). Theme C. Already recorded: `docs/auto-deploy.md` "Unit settings" table.

    ```ini
    # Sandbox; reasons per setting in docs/auto-deploy.md. sudo must gain root through its setuid bit
    # and the helper needs root's capabilities, so no NoNewPrivileges or CapabilityBoundingSet. sudo
    # and the helper run inside this namespace: everything here also binds them, so only what neither
    # uses is restricted, and the paths the helper writes stay writable (permissions keep this
    # account out of them).
    ```

22. `deploy/tailscaled-storagi.service`, `DynamicUser=yes` (line 9). Theme A/C. Already recorded: `docs/tailscale-node.md` (only root or that account can change the node's settings).

    ```ini
    # Runs as a throwaway account: only root can change this node's settings through its socket.
    ```

23. `deploy/tailscaled-storagi.service`, `RestrictAddressFamilies` (line 23). Theme C. Not recorded.

    ```ini
    # Netlink lets tailscaled follow the host's network changes.
    ```

24. `.github/dependabot.yml`, npm `ignore` block (lines 16-17). Theme D. Not recorded.

    ```yaml
    # Major updates are planned tasks, not weekly PRs; this also keeps @types/node
    # on the deployed Node major (22). Security updates are not affected.
    ```

25. `scripts/acceptance-service-browser.test.ts`, hostile-Origin resume HEAD route (lines 264-265). Theme E. Already recorded: `docs/verification.md` "Optional manual checks" (the 403 is relayed by Playwright because Chromium does not keep a direct `Origin` override).

    ```ts
    // Chromium did not preserve an Origin override on continue. Fetch the actual
    // protected response through Playwright's request layer, then relay it intact.
    ```

## Excuses

Drafted, not filed.

### 1. Replace the fixed 1.5 s sleep in the mocked session-expiry upload check

- **Where:** `scripts/acceptance-browser.mjs`, the session-expiry flow, `await page.waitForTimeout(1500)` before reading `/__test/state`.
- **Shortcut:** the test sleeps a fixed 1500 ms to get past the mock's 600 ms PATCH delay, then asserts that the upload queue stopped.
- **Why it is a problem:** a fixed sleep is slow when the queue stops early and flaky when a loaded machine takes longer than 1.5 s; it also ties the test to the mock's delay constant.
- **Proposed fix:** poll `/__test/state` (or `expect.poll`) until no upload request is in flight and the request count is stable, with a bounded timeout, then assert.
- **Deleted comment:**

  ```js
  // Wait past the mock's 600ms chunk delay to observe stopped queue behavior.
  ```

### 2. Stop forcing a style flush to observe the Transfers panel transition

- **Where:** `scripts/acceptance-transfer-panel.mjs`, `animateToggle()`, the bare `getComputedStyle(document.querySelector('#details')).opacity;` expression.
- **Shortcut:** a discarded computed-style read forces style resolution so the transition has started before `document.getAnimations()` runs.
- **Why it is a problem:** the statement looks like dead code and relies on a browser side effect; removing it, or a browser batching style work differently, silently makes the check see no animations.
- **Proposed fix:** wait for the `transitionrun` (or `transitionstart`) event on `#details` after the click, then read `getAnimations()`.
- **Deleted comment:**

  ```js
  // Force style resolution while the opening/closing transition is running.
  ```

### 3. Make the Text manual-Refresh read check deterministic instead of retrying

- **Where:** `scripts/acceptance-text-browser.test.ts`, the full-page koi scroll section, the `for (let attempt = 0; attempt < 10 && !refreshRead; attempt++)` loop clicking `#refresh`.
- **Shortcut:** when Refresh joins an in-flight periodic read, no new read is counted, so the test clicks up to ten times until one does.
- **Why it is a problem:** the retry hides a timing dependency on the 60-second poll; it can still fail under load, and a regression that only sometimes starts a fresh read would pass.
- **Proposed fix:** install the page clock (as the scheduler section already does) or wait until no Text read is in flight before one click, then assert that this click started exactly one read.
- **Deleted comment:**

  ```ts
  // Capture and bubble listeners measure only this real browser click's dispatch:
  // a periodic poll cannot run between them. Retry if Refresh joins an in-flight read.
  ```

### 4. Parse EnvironmentFile like systemd in the deploy tests' systemd-run shim

- **Where:** `scripts/deploy.test.ts`, `fixture()`, the `systemd-run` shim (`set -a; . "$0"`).
- **Shortcut:** the shim loads the fixture environment by sourcing it with `sh`, standing in for systemd's `EnvironmentFile=` parser; it only matches systemd for the simple values the fixtures use.
- **Why it is a problem:** the helper's config gate deliberately relies on systemd decoding the file. Values where shell and systemd quoting differ (backslashes, `$`, single quotes, unmatched quotes, trailing whitespace) are not tested the way production reads them, and the "padding" cases depend on the shell's behaviour, not systemd's.
- **Proposed fix:** implement systemd's documented `EnvironmentFile=` rules in a small parser for the shim (or, where available, run the real `systemd-run --user --pipe -p EnvironmentFile=…`), and add cases where shell and systemd disagree.
- **Deleted comment:**

  ```ts
  // Fake transient unit: a clean environment loaded from EnvironmentFile (shell quoting stands in
  // for systemd's, fine for these values), the command run in WorkingDirectory with stdin/stdout.
  ```

## Kept

Left in place because `docs/verification.md` ("Each script's header gives its exact command and prerequisites"; the CI section's pointer to `scripts/acceptance-browser.mjs`) and `web/README.md` (pointer to the same header) send readers to these lines, and the docs are outside this area. Moving each command into the "Optional manual checks" table of `docs/verification.md` and the prerequisites next to it would let them go.

- `scripts/acceptance-browser.mjs` lines 2-3: `// npm install --prefix ~/.cache/storagi/browser-harness playwright-core` and `// TMPDIR=~/.cache/storagi/tmp node scripts/acceptance-browser.mjs`
- `scripts/acceptance-deployment.mjs` line 2: `// Run: node scripts/acceptance-deployment.mjs`
- `scripts/acceptance-deployment.test.mjs` line 2: `// Run: node --experimental-vm-modules --test scripts/acceptance-deployment.test.mjs`
- `scripts/acceptance-large-file.ts` line 2: `// TMPDIR=~/.cache/storagi/tmp server/node_modules/.bin/tsx --test scripts/acceptance-large-file.ts`
- `scripts/acceptance-service-browser.test.ts` lines 2-3: `// Build web first, then: server/node_modules/.bin/tsx --test scripts/acceptance-service-browser.test.ts` and `// Optional playwright-core lives outside the repository; see acceptance-browser.mjs.`
- `scripts/acceptance-transfer-panel.mjs` line 2: `// STORAGI_PREVIEW_URL=http://127.0.0.1:5192 node scripts/acceptance-transfer-panel.mjs`

Exempt and not counted: the two `# v6` pins in `.github/workflows/check.yml`.

## Verification

- `node_modules/.bin/prettier --write` on the 12 changed `scripts/*.ts` and `scripts/*.mjs` files: all reported unchanged after the deletions.
- `node --check` on the four `scripts/*.mjs` files: pass.
- `bash -n` on `scripts/storagi-promote`, `scripts/storagi-autodeploy`, `scripts/deploy.sh`, `scripts/verify-release.sh`, and `sh -n` on `.githooks/pre-commit`: pass.
- `git diff -U0` over the area: every removed line is a `#` or `//` comment; the only added lines are the five code lines whose trailing comments were stripped.
- Blank-line check against `HEAD` for every changed file: no new double blank lines, blank lines after an opening bracket or before a closing one, or leading blank lines.
- Grep after editing: the only comments left in the area are the Kept lines and the two exempt pins.
- Not run (per the brief, the coordinator runs them remotely): `npm run format:check`, `npm run check`, the deploy tests, `systemd-analyze verify` on the units and `visudo -c` on the sudoers file.

Counts, by ledger row (one comment per row; the two exempt pins excluded): Tautology 159, Stale 2, Excuse 4, Decision Record 25, Kept 6; 196 comments in total.

`git diff --numstat` for the area (added, removed):

```text
0	4	.githooks/pre-commit
0	2	.github/dependabot.yml
0	2	.github/workflows/check.yml
0	2	.prettierignore
0	9	deploy/storagi-autodeploy.service
0	1	deploy/storagi-autodeploy.timer
0	3	deploy/storagi-deploy.sudoers
0	6	deploy/storagi.service
0	6	deploy/tailscaled-storagi.service
0	2	scripts/acceptance-api.test.ts
0	3	scripts/acceptance-browser.mjs
0	2	scripts/acceptance-deployment.mjs
0	2	scripts/acceptance-deployment.test.mjs
0	3	scripts/acceptance-large-file.ts
0	5	scripts/acceptance-retention-browser.test.ts
0	2	scripts/acceptance-review-fixes.test.ts
0	6	scripts/acceptance-service-browser.test.ts
0	30	scripts/acceptance-text-browser.test.ts
0	4	scripts/acceptance-transfer-panel.mjs
2	18	scripts/autodeploy.test.ts
0	15	scripts/deploy.sh
1	65	scripts/deploy.test.ts
0	21	scripts/storagi-autodeploy
2	45	scripts/storagi-promote
0	6	scripts/verify-release.sh
```

264 lines removed and 5 rewritten: 259 lines net, all comment lines; 5 trailing comments removed from code lines.

## Findings and limitations

- **Owner `cmp` checks will report differences.** After this merges, the owner's documented `cmp` between repository and installed copies (`docs/system-service.md` step 4 and step 10, `docs/auto-deploy.md` steps 3 and 5) will differ for `scripts/storagi-promote`, `deploy/storagi.service`, `deploy/storagi-autodeploy.service`, `deploy/storagi-autodeploy.timer`, `deploy/storagi-deploy.sudoers` and `deploy/tailscaled-storagi.service`. The differences are comments only, so behaviour is unchanged and nothing needs reinstalling for deploys to work. The owner should still reinstall them at a convenient time (sudoers with `visudo -c` as documented) so the next `cmp` before a real change is meaningful. If the coordinator prefers not to create this owner action, these six files' comments can be restored as Kept (deferred) with that reason; the classification above stays valid.
- **Inventory duplicates.** The shell/hash inventory listed many comments twice (303 entries; 196 distinct comments when multi-line comments are counted once, plus the 2 exempt pins); the ledger is from reading each file.
- **Second opinions wanted:** whether the Kept run-command headers should instead be moved into `docs/verification.md` now; whether Decision Record 19 (test-harness zombie quirk) and Excuse 2 (forced style flush) meet their bars; and Decision Record 6, where only the `-q` half is new information.

## Handoff

The coordinator receives the uncommitted deletions in the 25 files above, 25 Decision Records (8 not recorded anywhere: numbers 5, 14, 16, 17, 18, 19, 23 and 24; 4 recorded except for one detail: 3, 6, 9 and 10; the other 13 already recorded in the docs named above), 4 drafted issues, and 6 Kept comments (8 lines) for the ratchet baseline. No test reads comment text in this area.
