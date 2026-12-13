# 314: Split host auto-deploy check and replace flaky direct test sleeps

- Status: completed
- Started: 2026-12-14 (Asia/Kuala_Lumpur)
- Completed: 2026-12-14 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `075e25b6-a104-4ba8-8083-e0675ee3d59e` (made this change itself; focused fix across deploy scripts and two web test assertions)
- Agent/task/thread identifiers: coordinator only; reviews in [315](315-deploy-host-check-and-test-sleeps-reviews.md)
- Provider/model/effort: Antigravity `gemini-4-neon-high` (confirmed from session transcript `b660ef41…`)
- Workspace/branch and starting commit: `fix/deploy-host-check-and-test-sleeps` from `origin/main` at `5fc1d22` (`v1.2.4`)
- Scope and acceptance criteria:
  1. Replace the hardcoded `setTimeout(r, 30)` in `web/tests/direct.test.ts:630` (which caused `v1.2.4` auto-deploy to fail on the 4-core laptop when only 27/32 chunks had sent in 30 ms) and `setTimeout(r, 10)` at line 572 with condition-based `vi.waitFor(..., { timeout: 5000 })`, without capping Vitest workers so GitHub CI keeps full speed.
  2. Split host-relevant checks (`npm run check:host`) for auto-deploy (`STORAGI_DEPLOY_CHECK=host`) so auto-deploy continues running `lint:comments`, `server` and `cli` tests, `acceptance`, `deploy`, `typecheck`, and `build` on the host (catching host-specific runtime/OS/umask/native bugs) while letting GitHub CI cover the 251 fake-browser `web/` jsdom unit tests and Playwright checks. Manual `scripts/deploy.sh` continues running full `npm run check`.
  3. Verify with both remote full CI (`npm run check` + `npm run check:host`) and a real local `git archive` + `umask 077` deploy dry-run on this laptop before opening the PR.

## Decisions

- **Keep Vitest workers uncapped (owner decision).** Rather than slowing CI by capping Vitest workers in `web/vite.config.ts`, `storagi-autodeploy` runs `STORAGI_DEPLOY_CHECK=host scripts/deploy.sh <tag>` after confirming GitHub CI passed full `npm run check` on the exact tag commit.
- **`npm run check:host` with safe fallback.** `scripts/deploy.sh` checks `STORAGI_DEPLOY_CHECK=host` and verifies `package.json` defines `scripts['check:host']` via `node -e` before choosing `check:host`, falling back to `check` for older release tags or manual runs.
- **Condition-based waits in `web/tests/direct.test.ts`.** Replaced `setTimeout(r, 10)` and `setTimeout(r, 30)` with `vi.waitFor(..., { timeout: 5000 })`, plus a brief post-window pause to confirm the 2 MiB upload-ack window holds without overrunning.

## Changes

- `package.json`: added `test:host` (`server` + `cli` tests) and `check:host` (`lint:comments`, `test:host`, `test:acceptance`, `test:deploy`, `typecheck`, `build`).
- `scripts/deploy.sh`: selected `check:host` when `STORAGI_DEPLOY_CHECK=host` and `package.json` defines `check:host`, else `check`.
- `scripts/storagi-autodeploy`: passed `STORAGI_DEPLOY_CHECK=host` when invoking `scripts/deploy.sh`.
- `scripts/deploy.test.ts` & `scripts/autodeploy.test.ts`: added tests covering `STORAGI_DEPLOY_CHECK=host` (selection, fallback on older tags, manual full `check`) and poller env propagation.
- `web/tests/direct.test.ts`: replaced short fixed sleeps at lines 572 and 630 with `vi.waitFor(..., { timeout: 5000 })`.
- `docs/system-service.md` & `docs/auto-deploy.md`: documented `STORAGI_DEPLOY_CHECK=host` / `npm run check:host`.

## Verification

- `bash -n scripts/deploy.sh && bash -n scripts/storagi-autodeploy`: exit 0.
- Remote CI (`remote-run.sh` under `umask 077`): `npm run format:check && npm run check && npm run check:host` — exit 0 (`lint:comments` 8/8, server 96/96, web 251/251, cli 19/19, acceptance 11/11, deploy 155/155, `typecheck`, `build`).
- Local 4-core host `git archive` + `umask 077` deploy dry-run (staged under `"$HOME/.cache/storagi/tmp/dryrun-deploy-*"` and cleaned up on exit): `npm run setup`, `npm run check:host` (`lint:comments` 8/8, server 96/96, cli 19/19, acceptance 11/11, deploy 155/155, `typecheck`, `build`), `npm prune --omit=dev`, `npm pack` CLI into `cli/storagi.tgz`, `/usr/bin/node` `better-sqlite3` check, and `scripts/verify-release.sh --print-hash` (`node=v22.22.1`, exit 0, 6m11s).

## Findings and limitations

- `storagi-autodeploy` resets its clone to `origin/main` and re-`exec`s itself with `--updated` before deploying, so the first tag after merge immediately uses `STORAGI_DEPLOY_CHECK=host` and `npm run check:host`.
- `scripts/deploy.sh` does not reject unknown values of `STORAGI_DEPLOY_CHECK` — any value other than `host` runs full `npm run check` (safe fail-closed default).

## Handoff

Independent reviews in [315](315-deploy-host-check-and-test-sleeps-reviews.md), then PR and release deploy.
