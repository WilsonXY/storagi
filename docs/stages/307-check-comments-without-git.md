# 307: Run comment check without .git and fix direct transfer completion race

- Status: completed
- Started / completed: 2026-12-13 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `075e25b6-a104-4ba8-8083-e0675ee3d59e` (made this change itself; small two-file bugfix)
- Agent/task/thread identifiers: coordinator only; reviews in [308](308-check-comments-without-git-reviews.md)
- Provider/model/effort: Antigravity `gemini-4-neon-high` (confirmed from session transcript `b660ef41…`)
- Workspace/branch and starting commit: `fix/check-comments-archive` from `origin/main` at `3003363` (`v1.2.2`)
- Scope and acceptance criteria: `v1.2.2` failed `storagi-autodeploy` because `scripts/deploy.sh` builds from a `git archive` staging directory (no `.git`) and runs `npm run check` → `node scripts/check-comments.mjs`, which crashed on `git ls-files -z`. Make `scripts/check-comments.mjs` work in non-git archive trees as well as git checkouts/worktrees, keep auto-deploy running the full `npm run check` suite per the owner's explicit preference, and fix the back-to-back direct download `409` race exposed during `umask 077` verification.

## Decisions

- **Keep full `npm run check` in auto-deploy (owner decision).** The owner explicitly chose to keep running the full test suite on the deploy host to catch host-specific runtime bugs before cutover, rather than skipping tests during auto-deploy.
- **Check `existsSync(join(root, '.git'))` before calling `git ls-files -z`.**
  - When `.git` exists (directory in a clone, file in a git worktree), `listFiles` keeps using `git ls-files -z` so untracked local scratch files in a developer checkout are never scanned.
  - When `.git` is absent (such as `scripts/deploy.sh`'s `git archive` staging directory, even if nested under an unrelated parent git repository where `git ls-files` would silently return empty), `listFiles` recursively walks `root` using `readdirSync(..., { withFileTypes: true })`, skips `.git`, `node_modules`, and `dist` directories at any depth, collects regular files with `/` separators, and returns them sorted.
  - Verified that walking a fresh `git archive HEAD` tree yields the exact same files as `git ls-files -z` (538 at `3003363`, 539 at `1def5b5`).
- **Clear `activeOp` and close handles before emitting terminal direct-transfer control frames.** During remote verification, `server/test/direct.test.ts` (`direct download streams full and offset-resumed files with exact byte integrity`) hit `409 Transfer already in progress` on the second back-to-back download because `server/src/direct.ts` sent `download-done` before awaiting `file.close()`, releasing the pin, and calling `onDone()`. In both `startDownload` and `startUpload`, `onDone()` (and handle cleanup/pin release) now runs before sending `download-done`, `upload-done`, or `error`, guaranteeing the channel is ready as soon as the client receives the terminal frame. (The mid-download `401` session revocation path still calls `this.revoke(dc)` immediately, which sets `this.revoked = true` so subsequent frames are ignored while `finally` completes handle/pin cleanup.)

## Changes

- `scripts/check-comments.mjs`: added `listFiles(root = '.')` and `walkFiles(...)` with `SKIPPED_DIRS = new Set(['.git', 'node_modules', 'dist'])`, and wired the CLI entry point to call `listFiles()`.
- `scripts/check-comments.test.mjs`: added a regression test covering `listFiles(dir)` and end-to-end CLI execution (pass on clean files with comments inside `node_modules`/`dist`, fail on an unbaselined source comment) in a temp directory without `.git`.
- `server/src/direct.ts`: deferred sending `download-done` and early `locks.with` errors until after `file.close()`, `release()`, lock unlock, and `onDone()`; called `onDone()` before terminal frames in `startUpload` and `startDownload` `catch` as well.

## Verification

- RED before `scripts/check-comments.mjs` change: `node --test scripts/check-comments.test.mjs` failed (missing `listFiles` export); `v1.2.2` auto-deploy failed with `fatal: not a git repository` on `git ls-files -z`.
- Local simulated `git archive` staging check under `umask 077` (with fake commented files in `node_modules/` and `server/dist/`): `npm run lint:comments` passed 8/8 and repo check exited 0.
- Remote box (`remote-run.sh`) under `umask 077`:
  - `npm run format:check`: passed
  - `npm run lint:comments`: 8/8 unit tests + repo check passed
  - `npm test`: server 96/96, web 251/251, cli 19/19 passed
  - `npm run test:acceptance`: 11/11 passed
  - `npm run test:deploy`: 154/154 passed
  - `npm run typecheck` & `npm run build` (`server`, `web`, `cli`): passed
  - 5 consecutive runs of `server/test/direct.test.ts`: 5/5 passed
- `npm run secrets:check` (Gitleaks 8.30.1): 0 leaks.

## Findings and limitations

- Walking a non-git tree scans all regular files outside `.git`, `node_modules`, and `dist`; in `deploy.sh`, `npm run check` runs on a fresh `git archive` extract after `npm run setup`, so no untracked local files exist there.
- Playwright browser acceptance tests run in GitHub Actions CI on the PR.

## Handoff

Independent read-only reviews in [308](308-check-comments-without-git-reviews.md), then PR and release tag `v1.2.3`.
