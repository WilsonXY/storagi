# 315: Host auto-deploy check split and direct test sleeps, independent reviews

- Status: completed, PASS (all available reviewers after Round 2 re-check)
- Started / completed: 2026-12-14 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `075e25b6-a104-4ba8-8083-e0675ee3d59e` (writes this record from reviewer reports and checked evidence)
- Workspace/branch and reviewed commits: `fix/deploy-host-check-and-test-sleeps`, Round 1 `0c2637d` (`5fc1d22..0c2637d`), Round 2 `4ed73cc` (`0c2637d..4ed73cc` and `5fc1d22..4ed73cc`)
- Scope: independent read-only reviews of [stage 314](314-deploy-host-check-and-test-sleeps.md) (`package.json`, `scripts/deploy.sh`, `scripts/storagi-autodeploy`, `scripts/deploy.test.ts`, `scripts/autodeploy.test.ts`, `web/tests/direct.test.ts`, `docs/auto-deploy.md`, `docs/system-service.md`, and stage record) in isolated T3 worktrees.

## Reviewers

| Round | Reviewer    | Requested                              | Confirmed from session log                              | Result                                                                                 |
| ----- | ----------- | -------------------------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| R1    | Claude      | `claude-opus-5-5`, effort high         | `claude-opus-5-5`, `effort: high` (session `1c76717a…`) | PASS                                                                                   |
| R1    | Codex       | `gpt-6.2-sol`, effort high             | —                                                       | Unavailable (`gpt-6.2-sol` not offered by `codex` in T3 Code; skipped with no fallback) |
| R1    | Antigravity | `gemini-4-neon`, `thought_level: high` | `gemini-4-neon-high` (transcript `765bc1dd…`)           | FAIL (2 blocking findings in `scripts/deploy.test.ts`)                                 |
| R2    | Antigravity | `gemini-4-neon`, `thought_level: high` | `gemini-4-neon-high` (transcript `dbaf1186…`)           | PASS (both blocking findings and non-blocking items verified resolved)                 |

## Findings and responses

Round 1 blocking findings (Antigravity Gemini 4 Neon on `0c2637d`):
1. **Shared `origin` mutation in `scripts/deploy.test.ts`:** The new test pushed `v1.2.0` (with `"check": "exit 1"`) to the module-level shared `origin` bare repo. Fixed in `4ed73cc` by cloning `origin` into a per-fixture `${f.dir}/origin.git` and repointing `${f.clone}`'s `origin` remote before pushing.
2. **Bypassed `f.run(...)` / `finish(r)` PID cleanup in `scripts/deploy.test.ts`:** The custom `runWithEnv` helper called `spawnSync` directly without calling `finish(r)`, leaking fake `storagi.service` `/bin/sleep 600` PIDs and skipping secret-redaction checks. Fixed in `4ed73cc` by removing `runWithEnv` and invoking `f.run(...)` directly with per-fixture `f.env` toggles.

Non-blocking suggestions addressed in `4ed73cc`:
- **Stronger assertions in `scripts/deploy.test.ts` (Claude & Antigravity):** Asserted `/^> check$/m` and `/^> check:host$/m` output lines and added a case for unknown `STORAGI_DEPLOY_CHECK=other` failing closed to full `check`.
- **Doc precision & diff hygiene in `docs/auto-deploy.md` (Claude & Antigravity):** Clarified that Playwright runs as separate steps in CI's `check` job rather than inside `npm run check`, updated line 170 from "the full check" to "the host check", and reverted cosmetic table whitespace padding.
- **Stage 315 link (Claude):** Resolved by adding this record.
- **Deferred (Claude):** Keeping the 20 ms post-window stability pause at `web/tests/direct.test.ts:646` and existing `download` op check at line 576 (both noted fine to leave).

Post-fix verification on `4ed73cc`:
- Remote CI (`remote-run.sh` under `umask 077`): `npm run format:check && npm run check && npm run check:host` exited 0 (`lint:comments` 8/8, server 96/96, web 251/251, cli 19/19, acceptance 11/11, deploy 155/155, `typecheck`, `build`).
- Round 2 Antigravity re-check confirmed `PASS` with zero blocking or non-blocking findings.

## Repository checks

- Round 1 coordinator before and after reviews: `HEAD` unchanged at `0c2637da019259bd7e748ff178e112b5a95afb10`, clean `git status`, branch not on `origin`.
- Round 1 Claude worktree (`t3/review-host-deploy-check`): verified clean at `0c2637da019259bd7e748ff178e112b5a95afb10`, removed with its branch.
- Round 1 Antigravity worktree (`t3/review-host-deploy-check-1`): verified clean at `0c2637da019259bd7e748ff178e112b5a95afb10`, removed with its branch.
- Round 2 coordinator before and after re-check: `HEAD` unchanged at `4ed73ccf0aebf9ff0ada68a500b8da7f3017696c`, clean `git status`, branch not on `origin`.
- Round 2 Antigravity worktree (`t3/review-deploy-check-fixes`): verified clean at `4ed73ccf0aebf9ff0ada68a500b8da7f3017696c`, removed with its branch.

## Handoff

Push `fix/deploy-host-check-and-test-sleeps`, open PR, wait for CI `check` to pass, then hand back to the owner to merge and tag `v1.2.5`.
