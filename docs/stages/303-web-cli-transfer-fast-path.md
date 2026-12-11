# 303: Web and CLI transfer fast path

- Status: completed
- Started / last updated / completed: 2026-12-11 +08:00
- Coordinator thread: T3 Code `075e25b6-a104-4ba8-8083-e0675ee3d59e` (Antigravity conversation `39787dc3-d1f1-4af1-a84d-0087f6c4e888`)
- Agent/task/thread identifiers: Antigravity subagent `68c3b624-a936-47c0-af6a-0f0a07932fe7`
- Provider/model/effort: Antigravity subagent (inherited from coordinator; exact model/effort unverified in-session — confirm from session transcript log)
- Workspace/branch and starting commit: `t3/a5cb95ee` at `1ca3eab` (building on Stage 302 uncommitted server changes)
- Scope and acceptance criteria:
  - Implement browser direct WebRTC DataChannel client (`web/src/direct.ts`) matching `server/src/direct.ts` wire protocol, with lazy `POST /api/direct/offer` signaling, 1200 ms ICE gather timeout, 2500 ms open timeout, 15 s failure cooldown, connection reuse across sequential transfers, and clean `destroy()`.
  - Upgrade web uploads (`web/src/transfers.ts`) to 32 MiB tus chunks and attempt direct WebRTC uploads when `RTCPeerConnection` is available (using standard tus `POST`/`HEAD`/`DELETE`, preserving `allowedURL()`, CSRF, 401/403 session lock, 507/413/404/410 error messages, and transparent tus handoff on drop/unavailable with zero lost bytes).
  - Throttle active transfer progress DOM renders in `web/src/transfer-view.ts` (~100 ms with trailing flush; immediate on first render, state transitions, and leaving).
  - Upgrade web downloads (`web/src/dashboard.ts`) with 2 MiB `bufferedWriter`, direct WebRTC first + seamless HTTP `Range` + `If-Range` resume, 4-way 4 MiB parallel HTTP `Range` downloads for >= 8 MiB files with bounded 4-chunk memory window and strict ordered writes, and direct WebRTC Blob download for <= 64 MiB files on browsers without `showSaveFilePicker` with browser-link fallback.
  - Upgrade CLI (`cli/src/storagi.ts`) `push` to 32 MiB tus chunks and `pull` to 4-way 4 MiB parallel HTTP `Range` + `If-Range` for >= 8 MiB files (handling 0-byte 416 fallback, 200 fallback, ordered writes, and partial-file cleanup on mismatch/error).
  - Follow strict TDD, zero new code comments, Prettier formatting, and verify with web tests, CLI tests, typechecks, builds, and formatting check via `remote-run.sh`.

## Decisions

- **Direct WebRTC client (`web/src/direct.ts`)**:
  - Uses `RTCPeerConnection` with STUN (`stun:stun.l.google.com:19302`, `stun:stun.cloudflare.com:3478`), ordered reliable `'storagi'` DataChannel (`binaryType = 'arraybuffer'`, `bufferedAmountLowThreshold = 256 KiB`), 1200 ms ICE gathering cap, 2500 ms open cap, and 15 s cooldown on failure/timeout (without applying cooldown on user-initiated abort).
  - Uses `FileReader` fallback when `Blob.prototype.arrayBuffer` is absent (e.g. jsdom) while calling native `blob.arrayBuffer()` directly in browsers.
  - Processes incoming download frames through a single serialized promise chain so async `onChunk` callbacks run strictly in arrival order and mid-stream drops report exact written `received`, `etag`, and `size` after queued chunks settle.
  - Closes the peer on `cancel` (without cooldown) to prevent stray in-flight SCTP frames from leaking into a subsequent transfer; `destroy()` bumps an epoch counter and closes active connections without permanently disabling reuse after `pagehide` bfcache restores.
- **Web uploads (`web/src/transfers.ts`)**:
  - Checks `direct.connect()` before creating a tus upload outside `tus-js-client` so UDP-blocked networks fall straight into `tus-js-client` (preserving `findPreviousUploads()`), while mid-upload drops hand `item.uploadUrl` to `tus-js-client` so it resumes via `HEAD` from the server's exact offset.
  - Direct pause preserves `item.uploadUrl` (Resume checks `HEAD` `Upload-Offset`); cancel sends `DELETE <uploadUrl>` with `Tus-Resumable: 1.0.0` and `X-CSRF-Token`.
  - When `RTCPeerConnection` is unavailable, skips direct completely with zero extra network calls.
- **Throttled transfer view (`web/src/transfer-view.ts`)**:
  - Coalesces active `uploading`/`downloading` ticks within 100 ms per transfer id into one trailing timer; flushes immediately on first render, state change, `leaving` change, or terminal states; adds `remove(t)` so aborted Blob direct fallback leaves no stale row.
- **Web downloads (`web/src/dashboard.ts`) & CLI downloads (`cli/src/storagi.ts`)**:
  - Both parallel `Range` engines enforce a bounded sliding window (`nextIdx - writeIdx < concurrency`, max 4 chunks = 16 MiB) with a single serialized `drain()` loop writing strictly in byte order and aborting all workers on non-206/ETag mismatch or write error.
  - CLI `pull` probes with `Range: bytes=0-4194303` (`ok: [200, 206, 416]`) and falls back to plain `GET` on `416` so 0-byte files download cleanly.

## Changes

- `web/src/direct.ts`: New browser WebRTC DataChannel client (`createDirectClient`, `DirectError`, `DirectTransportError`).
- `web/src/transfers.ts`: Raised tus `chunkSize` to 32 MiB; added direct WebRTC upload path with tus `POST`/`HEAD`/`DELETE`, pause/resume/cancel, status error handling, and transparent tus fallback.
- `web/src/transfer-view.ts`: Added 100 ms trailing render throttle for unchanged active transfers and `remove(t)` cleanup helper.
- `web/src/dashboard.ts`: Wired `createDirectClient(request)` lifecycle (`cleanups` + `pagehide`), added 2 MiB `bufferedWriter`, upgraded `streamDownload` with direct-first + HTTP Range resume + 4-way 4 MiB parallel Range downloads, and added direct WebRTC Blob download with browser-link fallback when `showSaveFilePicker` is absent.
- `cli/src/storagi.ts`: Raised `push` tus `chunkSize` to 32 MiB; upgraded `pull` with 4-way 4 MiB parallel `Range` + `If-Range` downloads, 0-byte 416 fallback, 200 fallback, ordered writes, and partial-file cleanup.
- `web/tests/direct.test.ts`: Added 7 unit tests covering unavailable WebRTC, STUN signaling/reuse/destroy, 15 s cooldown, chunked upload with backpressure, pause/cancel/server errors/drops, ordered async download, and mid-stream drop resume metadata.
- `web/tests/transfer-view.test.ts`: Added test verifying 100 ms active render throttling, immediate state-transition rendering, and `remove()`.
- `web/tests/transfers.test.ts`: Updated chunk size assertion to 32 MiB and added 2 integration tests covering direct upload creation, progress, drop-to-tus handoff, 507/401 errors, pause/resume `HEAD`, and cancel `DELETE`.
- `web/tests/dashboard.test.ts`: Added 3 integration tests covering 2 MiB buffered + parallel Range `If-Range` downloads, direct-to-Range resume on channel drop, and pickerless Blob direct download with browser fallback.
- `cli/test/cli.test.ts`: Added 2 integration tests covering 0-byte `pull` against the real server and 32 MiB single-PATCH `push` + concurrent `Range`/`If-Range` `pull` + `200` fallback + mismatch partial-file cleanup.
- Working tree left uncommitted per stage instructions.

## Verification

- Vertical TDD RED -> GREEN cycles verified via `remote-run.sh` for all 5 slices (`direct.test.ts`, `transfer-view.test.ts`, `transfers.test.ts`, `dashboard.test.ts`, `cli.test.ts`).
- Full verification run via `remote-run.sh` (exit code 0):
  - `npm run setup`: passed.
  - `npm test --prefix web`: passed (`20` test files, `245/245` tests).
  - `npm test --prefix cli`: passed (`19/19` tests).
  - `npm run typecheck`: passed (`server`, `web`, and `cli` including `cli/test/contract.typecheck.ts`).
  - `npm run build`: passed (`server` `tsc`, `web` `vite build`, `cli` `tsc`).
  - `npm run format:check`: passed (`All matched files use Prettier code style!`).
- Comment check via `scripts/check-comments.mjs`:
  - Zero comments in all Stage 303 new/modified files (`web/src/direct.ts`, `web/src/transfers.ts`, `web/src/transfer-view.ts`, `web/src/dashboard.ts`, `web/tests/direct.test.ts`, `web/tests/transfers.test.ts`, `web/tests/transfer-view.test.ts`, `web/tests/dashboard.test.ts`, `cli/src/storagi.ts`).
  - `cli/test/cli.test.ts` retains only its single pre-existing untouched baseline comment (now at line 214 after 2 import lines); no new comments introduced.
- Not exercised in this stage: Live browser-to-server WebRTC transfer over physical LAN/WAN (covered by Stage 304 integration and benchmarks; browser tests used mocked `RTCPeerConnection` under jsdom).

## Findings and limitations

- jsdom 26 lacks `Blob.prototype.arrayBuffer()`, caught by running `direct.test.ts` under Vitest's jsdom environment; `web/src/direct.ts` uses a `FileReader` fallback when `arrayBuffer` is unavailable while calling native `blob.arrayBuffer()` directly in real browsers.
- `node scripts/check-comments.mjs` repo-wide still flags the same 4 pre-existing baseline comments noted in Stage 302; zero new comments were added in Stage 303.

## Handoff

- Stage 304 (coordinator) receives verified `web/` and `cli/` fast-path implementations alongside Stage 302 `server/` changes, uncommitted in the working tree, ready for ADR 0016, README updates, full `npm run check`, end-to-end benchmarks, and independent three-reviewer review.
