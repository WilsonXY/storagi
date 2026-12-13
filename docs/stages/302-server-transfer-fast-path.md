# 302: Server transfer fast path (HTTP/tus optimization and direct WebRTC DataChannel)

- Status: completed
- Started / last updated / completed: 2026-12-11 +08:00
- Coordinator thread: T3 Code `075e25b6-a104-4ba8-8083-e0675ee3d59e` (Antigravity conversation `39787dc3-d1f1-4af1-a84d-0087f6c4e888`)
- Agent/task/thread identifiers: Antigravity subagent `dd47ebc2-d25d-4b3b-a383-6c6eab439785`
- Provider/model/effort: Antigravity subagent (inherited from coordinator; exact model/effort unverified in-session — confirm from session transcript log)
- Workspace/branch and starting commit: `t3/a5cb95ee` at `1ca3eab`
- Scope and acceptance criteria:
  - Optimize HTTP/tus upload and download streaming in `server/src/transfers.ts` and `server/src/app.ts` (defer `file.sync()` to upload completion before `storage.complete(id)`, replace per-chunk `async function*` + `statfsSync` wrapper with direct 512 KiB `highWaterMark` writes and periodic 1 MiB headroom checks preserving HTTP 507, set 512 KiB `highWaterMark` on HTTP downloads).
  - Add pinned `node-datachannel@0.33.7` dependency and implement `server/src/direct.ts` wired into `POST /api/direct/offer` (owner-only, 64 KiB body limit, CSRF/Origin/Host/Fetch Metadata protected) and `app.close()` cleanup.
  - Follow strict TDD, zero code comments in new/modified files, Prettier formatting, and verify with server unit/integration tests, HTTP acceptance tests, TypeScript check, and build.

## Decisions

- **Direct `Transfers.write` streaming with shared helpers**: Bypassed `@tus/file-store`'s `super.write` (which used default 16 KiB buffers and converted stream errors into HTTP 500) in favor of `pipeline(readable, guard, openWriteStream(id, offset))` with a 512 KiB `highWaterMark`, checking `storage.freeBytes()` on the first chunk and every 1 MiB written and preserving `HttpError(507, 'Insufficient disk headroom')`. Exported `TRANSFER_HIGH_WATER_MARK`, `HEADROOM_CHECK_INTERVAL`, `checkHeadroom()`, and `openWriteStream()` on `Transfers` for reuse by `server/src/direct.ts`.
- **Completion-only `file.sync()`**: Moved `file.sync()` into `Transfers.reconcile(id)` so it executes only when `info.size === row.size && row.uploadedAt === null`, strictly before `this.storage.complete(id)`. Intermediate partial PATCHes still update `storage.touch(id)` and run `reconcile(id)` without blocking on per-chunk disk sync.
- **Direct WebRTC DataChannel (`server/src/direct.ts`)**:
  - Uses loopback-only `{ iceServers: [], bindAddress: '127.0.0.1', maxMessageSize: 262144 }` when `new URL(config.origin).hostname` is `127.0.0.1`, `localhost`, `[::1]`, or `::1`, and STUN (`stun.l.google.com:19302`, `stun.cloudflare.com:3478`) otherwise.
  - Caps concurrent peers at 4 (503 when full), closes idle peers after 60 s with no active transfer, keeps strong references to attached `DataChannel` instances to prevent GC mid-transfer, and tears down all peers and active transfers in `DirectTransfers.close()` before `storage.close()`.
  - Re-verifies the creating owner session before each op and every 2 MiB streamed; on revocation, sends `{"op":"error","status":401,"error":"Authentication required"}`, aborts active transfers immediately, and closes the peer after a 50 ms flush window.
  - Direct uploads acquire `FileLocks` with a `requestRelease` callback so competing `HEAD`/`DELETE` requests promptly flush, touch, reconcile, and take over the upload with zero quota leaks. Direct downloads acquire `locks.with(id)` only to validate and open the fd + `storage.pin(id)`, then stream 64 KiB chunks outside the lock using `bufferedAmount` backpressure (`setBufferedAmountLowThreshold(256 KiB)`, pause at `>= 1 MiB` with a 50 ms fallback wakeup).
  - Observed `node-datachannel` `DataChannel.sendMessageBinary()` returns `false` when a message is queued in the SCTP send buffer (throwing on actual errors); download streaming ignores the boolean return and catches exceptions.

## Changes

- `server/package.json`, `server/package-lock.json`: Added pinned dependency `"node-datachannel": "0.33.7"`.
- `server/src/transfers.ts`: Added `TRANSFER_HIGH_WATER_MARK` (512 KiB), `HEADROOM_CHECK_INTERVAL` (1 MiB), `Transfers.checkHeadroom()`, `Transfers.openWriteStream()`, direct streaming `Transfers.write()`, and completion-only `file.sync()` in `Transfers.reconcile()`.
- `server/src/direct.ts`: Implemented `DirectTransfers` and `DirectPeer` supporting single ordered `'storagi'` DataChannel upload, pause/end, download, offset resume, cancellation, session revocation, lock takeover, headroom checks, peer limit, idle timeout, and clean shutdown.
- `server/src/app.ts`: Set `highWaterMark: TRANSFER_HIGH_WATER_MARK` on download `file.createReadStream()`, wired `DirectTransfers` into `POST /api/direct/offer` (`access: 'owner'`, `limit: 64 * 1024`), and awaited `direct.close()` during `app.close()`.
- `server/test/transfer.test.ts`: Added TDD test verifying periodic 1 MiB headroom checks and HTTP 507 on mid-PATCH disk exhaustion.
- `server/test/routes.test.ts`: Added `/api/direct/offer` (and near-miss `/api/direct/offer/x`) to route access, CSRF, Origin, Fetch Metadata, anonymous, agent-token, and dual-auth security checks.
- `server/test/direct.test.ts`: Added 7 end-to-end WebRTC DataChannel tests covering invalid offer 400s, multi-chunk upload + SHA-256 verification, pause & abrupt-disconnect resume via tus `HEAD`/`PATCH`, full & offset-resumed downloads, pre-transfer & mid-stream session revocation (401 + close), 404/410/409/507 errors + competing `DELETE` cancellation, and 4-peer limit + clean `app.close()`.
- Working tree left uncommitted per stage instructions.

## Verification

- TDD red/green cycles verified via `remote-run.sh`:
  - `server/test/transfer.test.ts` headroom test failed before optimization (`expected periodic headroom checks, got 28`) and passed after (`9/9` across `transfer.test.ts` and `interruption.test.ts`).
  - `server/test/direct.test.ts` Slice 1 tests failed with `404` before wiring `POST /api/direct/offer`, passed after upload implementation (`10/10` across `routes.test.ts` and `direct.test.ts`).
  - `server/test/direct.test.ts` download tests failed with `400 Unsupported operation` before implementing download; caught `sendMessageBinary()` buffered return value (`false`) on the 1.5 MiB test; all `7/7` passed after fix.
- Final verification run via `remote-run.sh` (exit code 0):
  - `npm run format:check`: passed (`All matched files use Prettier code style!`).
  - `npm run typecheck --prefix server`: passed (`tsc --noEmit`).
  - `npm run build --prefix server`: passed (`tsc`).
  - `npm test --prefix server`: passed (`95/95` tests, including all `interruption.test.ts`, `routes.test.ts`, `transfer.test.ts`, and `direct.test.ts`).
  - `npm run test:acceptance`: passed (`11/11` independent HTTP acceptance tests).
- Comment lint check (`node scripts/check-comments.mjs`):
  - Zero comments reported in any Stage 302 new or modified file.
  - Pre-existing untouched files at `1ca3eab` (`cli/test/cli.test.ts:212`, `server/test/download-lifecycle.test.ts:19`, `server/test/interruption.test.ts:183-184`, `web/vite.config.ts:15`) caused the repo-wide script to exit non-zero; left untouched to stay within Stage 302 scope.
- Not exercised in this stage: WAN/LAN STUN ICE connectivity across physical hosts (covered by Stage 304 benchmarks/integration; tests ran on loopback `127.0.0.1`).

## Findings and limitations

- `node-datachannel` keeps its native threadpool active for ~8 s at Node process exit after all `PeerConnection` instances are closed; `app.close()` itself completes in < 100 ms with open peers and does not hang.
- `node scripts/check-comments.mjs` currently fails on 4 pre-existing untouched files outside Stage 302 scope (listed under Verification); the coordinator may want to handle or check baseline state during Stage 304 integration.

## Handoff

- Stage 303 (`web/`, `cli/`) can connect to `POST /api/direct/offer` (sending `{ sdp }` with owner cookie, exact `Origin`, and `x-csrf-token`, receiving `{ sdp }`) and open an ordered reliable DataChannel labeled `'storagi'` using the JSON control / binary payload protocol implemented in `server/src/direct.ts`.
- All changes remain uncommitted in the working tree for coordinator review and integration.
