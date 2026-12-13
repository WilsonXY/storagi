# 312: Fix CLI pull WriteStream destroy error race

- Status: completed
- Started / completed: 2026-12-14 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `075e25b6-a104-4ba8-8083-e0675ee3d59e` (made this change itself; small two-file bugfix)
- Agent/task/thread identifiers: coordinator only; reviews in [313](313-cli-pull-stream-destroy-reviews.md)
- Provider/model/effort: Antigravity `gemini-4-neon-high` (confirmed from session transcript `b660ef41…`)
- Workspace/branch and starting commit: `fix/cli-pull-stream-destroy` from `origin/main` at `7cea6e3`
- Scope and acceptance criteria: CI on `7cea6e3` failed `cli/test/cli.test.ts:835` (`mismatch.bin` still existed after `pull` exited with code 1). Find the root cause, fix `cli/src/storagi.ts` so mid-transfer errors never crash with an unhandled `ERR_STREAM_DESTROYED` before removing the partial output file, tighten the test assertion, and verify with a 60x stress reproducer and full `umask 077` check.

## Root cause

In `cli/src/storagi.ts` (`pull`):
- After `open`, `stream!.off('error', onError)` removed the only `'error'` listener on the `WriteStream`.
- The first 4 MiB range wrote into `stream` (`highWaterMark: 512 * 1024`), leaving libuv `writev` operations still flushing asynchronously when the next parallel range requests returned HTTP 200 (`File changed during download`).
- The `catch` block called `stream.destroy()` while libuv still had queued writes, causing `WriteStream` to emit `Error [ERR_STREAM_DESTROYED]: Cannot call writev after a stream was destroyed`.
- With no `'error'` listener attached, Node crashed immediately with an unhandled `'error'` event (exit code 1) **before** `await rm(target, { force: true })` could delete the partial file.
- Reproduced on attempt 2 (`i = 1`) of a 60x standalone reproducer against `cli/src/storagi.ts`.

## Decisions

- Attach a persistent `stream.on('error', (err) => { streamError ??= err; })` listener immediately after `open`, check `streamError` in `writeChunk` and before `stream.end()`, and in `catch` wait for `stream` `'close'` after `stream.destroy()` before calling `await rm(target, { force: true })`.
- Assert `assert.match(bad.stderr, /File changed during download/)` in `cli/test/cli.test.ts` so an unhandled stream crash can never pass the `bad.code === 1` check.

## Changes

- `cli/src/storagi.ts`: kept a persistent `'error'` listener on the `WriteStream` after `open`, propagated `streamError`, and awaited `'close'` after `stream.destroy()` before `rm(target, { force: true })`.
- `cli/test/cli.test.ts`: tightened the mismatch cleanup test to assert the `File changed during download` error message on stderr.

## Verification

- **Before (RED):** 60x standalone mismatch reproducer failed on attempt 2 (`i = 1`) with `Error [ERR_STREAM_DESTROYED]: Cannot call writev after a stream was destroyed` and left the partial file on disk.
- **After (GREEN):** 60/60 clean on the same reproducer (exit 1, clean error message, partial file removed).
- **Remote full verification (`remote-run.sh`) under `umask 077`:**
  - `npm run format:check`: passed
  - `npm run lint:comments`: 8/8 unit tests + repo check passed
  - `npm test`: server 96/96, web 251/251, cli 19/19 passed
  - `npm run test:acceptance`: 11/11 passed
  - `npm run test:deploy`: 154/154 passed
  - `npm run typecheck` & `npm run build` (`server`, `web`, `cli`): passed
- `npm run secrets:check` (Gitleaks 8.30.1): 0 leaks.

## Findings and limitations

- The `ERR_STREAM_DESTROYED` race depends on libuv `writev` timing and is not triggered on every single run of `cli/test/cli.test.ts`; the 60x standalone stress reproducer used to verify RED→GREEN was ephemeral and is not committed.

## Handoff

Independent reviews in [313](313-cli-pull-stream-destroy-reviews.md), then PR and release deploy.
