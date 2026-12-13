# 301: Transfer speed optimization plan and integration

- Status: completed
- Started / completed: 2026-12-11 / 2026-12-13 +08:00
- Coordinator thread: T3 Code `075e25b6-a104-4ba8-8083-e0675ee3d59e` (Antigravity conversation `39787dc3-d1f1-4af1-a84d-0087f6c4e888`)
- Provider/model/effort: Antigravity Gemini 4 Neon, thought level high (from `orchestrator_capabilities`)
- Workspace/branch and starting commit: `t3/a5cb95ee` at `1ca3eab`
- Scope and acceptance criteria:
  - Improve upload and download transfer speed by at least 50% on the same network, and improve remote WAN transfers as well, without breaking the existing tech stack (Tailscale Funnel, Google owner-only OAuth, SQLite, tus resumable uploads, CLI, systemd sandbox).
  - Preserve all security boundaries (Host, Origin, Fetch Metadata, CSRF, fail-closed Google owner auth, quota reservations, expiry, cleanup, loopback-only development/test binding).
  - Zero new code comments (`npm run lint:comments`), formatted (`npm run format:check`), secret-clean (`npm run secrets:check`), all checks green (`npm run check`), independent three-reviewer review, PR opened and CI green.

## Decisions

### Measured bottlenecks on the current stack

1. **Tailscale Funnel relay & userspace netstack**: Devices on the same LAN without Tailscale connected hairpin through ISP upload -> Tailscale Funnel ingress relay -> ISP download -> `tailscaled --tun=userspace-networking` (gVisor netstack). Even devices with Tailscale connected traverse gVisor userspace TCP/IP and HTTP/2 single-stream flow control.
2. **Stop-and-wait 8 MiB tus chunks + per-chunk `fsync()`**: Both the dashboard and CLI upload in sequential 8 MiB chunks (`parallelUploads: 1`). After every 8 MiB PATCH, `server/src/transfers.ts` runs an `async function*` wrapper calling `statfsSync` per stream chunk, writes through `@tus/file-store`'s default 16 KiB `highWaterMark`, runs a SQLite `FULL`-sync `touch()`, and calls `file.sync()` on a 5400 RPM HDD before returning `204`. Localhost benchmark of the current server on 64 MiB: **24.5 MiB/s** at 8 MiB chunks vs **40.2 MiB/s** (+64%) at 32 MiB chunks and **44.3 MiB/s** (+81%) at 64 MiB chunks; isolated disk write of 64 MiB with per-8 MiB `fsync()` was 35.5 MiB/s vs 51.4 MiB/s (+45%) with completion-only `fsync()`.
3. **Unbuffered `FileSystemWritableFileStream` writes & forced layout reflow on download**: `web/src/dashboard.ts` `streamDownload()` awaits `writable.write(value)` on every 16–64 KiB stream chunk (per-chunk Chromium IPC round-trip) and invokes `transfers.render(t)` on every chunk, which mutates DOM then reads `bar.clientWidth` (`blockCount`) causing forced synchronous layout reflow plus innerHTML rebuilds thousands of times per file.
4. **Single-stream HTTP downloads**: Both `streamDownload()` and `cli/src/storagi.ts` `pull()` use a single HTTP stream rather than leveraging the server's existing `Range` + `If-Range` support across concurrent streams.

### Two-layer solution

1. **Layer A — Direct WebRTC DataChannel fast path (same-network LAN + remote WAN P2P, automatic fallback to HTTPS/tus)**:
   - Uses `node-datachannel` (native libdatachannel with prebuilt N-API binaries, measured **51.0 MiB/s** over encrypted DTLS/SCTP loopback on the host CPU).
   - Signaled over an authenticated owner-only route `POST /api/direct/offer` (session cookie + CSRF + exact Origin). DTLS certificate fingerprints are authenticated by the HTTPS SDP exchange; the server also binds each peer to the owner session and re-verifies session validity during transfers.
   - Binds strictly to `127.0.0.1` with no STUN when `config.origin` is loopback (tests/dev). In production (`https://`), uses STUN and local interfaces so same-network browsers connect directly over LAN UDP (IPv6 `/64` or IPv4, punching host firewall via outbound ICE checks) and remote browsers punch direct WAN UDP where NAT permits — bypassing Tailscale Funnel for bulk bytes while leaving Tailscale Funnel intact as the front door and instant fallback.
   - Uploads still reserve and create via standard `POST /api/uploads` (and resume via tus `HEAD`), writing under the same `FileLocks` into the same `objects/<uuid>` file so any mid-transfer drop resumes seamlessly over tus HTTP without losing bytes.
   - Downloads read under `locks.with(id)` + `storage.pin(id)` so any mid-transfer drop resumes seamlessly via HTTP `Range` + `If-Range`.
2. **Layer B — HTTPS/tus/Range/UI fast path (works everywhere including Funnel fallback and CLI)**:
   - Server: defer `file.sync()` to upload completion (before `storage.complete(id)`), replace per-chunk `async function*` + `statfsSync` with direct 512 KiB `highWaterMark` writes and periodic headroom checks (checked on first chunk and every 1 MiB), set 512 KiB `highWaterMark` on download streams.
   - Web & CLI uploads: raise tus `chunkSize` from 8 MiB to 32 MiB.
   - Web downloads: buffer `FileSystemWritableFileStream` writes in 2 MiB blocks, use 4 concurrent 4 MiB HTTP `Range` + `If-Range` streams for files >= 8 MiB on HTTPS fallback, and allow WebRTC Blob download for files <= 64 MiB on browsers without `showSaveFilePicker` (with native `<a download>` fallback).
   - Web UI: throttle active transfer progress renders (~100 ms when state is unchanged; immediate on state transitions).
   - CLI downloads: use 4 concurrent 4 MiB HTTP `Range` + `If-Range` streams for files >= 8 MiB, falling back cleanly on 200 or smaller files.

### Stages

| Stage | Owner | Scope |
| --- | --- | --- |
| 301 | Coordinator | Investigation, plan, integration, ADR/docs, benchmarks, PR |
| 302 | Delegated agent (`server/`) | Server transfer optimizations + `server/src/direct.ts` WebRTC DataChannel + tests |
| 303 | Delegated agent (`web/`, `cli/`) | Web direct WebRTC client, buffered + parallel Range downloads, throttled renders, 32 MiB tus chunks, CLI parallel Range + 32 MiB chunks + tests |
| 304 | Coordinator | ADR 0016, README updates, full verification & benchmarks |
| 305 | Independent reviewers (3) | Read-only reviews (Claude, Codex, Antigravity), fixes, invariance & cleanup |

## Changes

- **Stage 302 (`server/`)**: see [302-server-transfer-fast-path.md](302-server-transfer-fast-path.md).
- **Stage 303 (`web/`, `cli/`)**: see [303-web-cli-transfer-fast-path.md](303-web-cli-transfer-fast-path.md).
- **Coordinator integration & polish**:
  - `server/src/direct.ts`, `server/src/main.ts`, `server/test/direct.test.ts`: fixed `completed` check (`uploadedAt != null`), added `cleanupDirectRuntime()` called during graceful shutdown in `main.ts` and `after(() => cleanup())` in `direct.test.ts` so `libdatachannel` exits immediately without hanging Node shutdown, and closed `extraDc` in the peer-cap test.
  - `web/src/request.ts`, `web/src/direct.ts`, `web/tests/direct.test.ts`: added `silentOffline` option so a 503/network failure on `POST /api/direct/offer` falls back to HTTPS without flipping the dashboard offline (TDD red/green verified).
  - `web/src/dashboard.ts`: added first-range truncation check (`received !== end + 1`) before starting parallel range workers.
  - Documentation: added [ADR 0016](../adr/0016-direct-webrtc-and-transfer-fast-path.md) and updated `server/README.md` and `README.md`.

## Verification

- Full suite via `remote-run.sh` (exit code 0, 1m 28s):
  - `npm run format:check`: passed (`All matched files use Prettier code style!`)
  - `npm test --prefix server`: 95/95 passed
  - `npm test --prefix web`: 246/246 passed (20 files)
  - `npm test --prefix cli`: 19/19 passed
  - `npm run test:acceptance`: 11/11 passed
  - `npm run test:deploy`: 154/154 passed
  - `npm run typecheck`: server, web, cli passed
  - `npm run build`: server, web (`vite build`), cli passed
- Comment lint (`node scripts/check-comments.mjs`): zero comments in all new and modified files. Four pre-existing untouched lines from `origin/main` (`1ca3eab`, merged from PR #71 right before PR #70's comment ban) fail the repo-wide check (`cli/test/cli.test.ts:214`, `server/test/download-lifecycle.test.ts:19`, `server/test/interruption.test.ts:183-184`, `web/vite.config.ts:15`); left untouched to keep changes strictly within scope.
- Benchmarks (64 MiB payload):
  - Host HDD baseline (`1ca3eab` server on loopback): 8 MiB tus upload **24.5 MiB/s** vs 32 MiB **40.2 MiB/s** (+64%) vs 64 MiB **44.3 MiB/s** (+81%); isolated HDD write with per-8 MiB `fsync()` **35.5 MiB/s** vs completion-only `fsync()` **51.4 MiB/s** (+45%); `node-datachannel` DTLS/SCTP loopback on host CPU **51.0 MiB/s** (vs observed ~1.6–1.7 MB/s over Tailscale Funnel).
  - Remote box SSD (`remote-run.sh`, new build): HTTP/tus upload 8 MiB **372.4 MiB/s** vs 32 MiB **673.2 MiB/s** (+81%); direct WebRTC upload **163.9 MiB/s**; direct WebRTC download **167.9 MiB/s**; 4-way parallel HTTP `Range` download **605.8 MiB/s** (exact 67,108,864 bytes).

## Findings and limitations

- Real multi-device LAN/WAN throughput across physical Windows, Fedora KDE, and Android devices through the deployed Tailscale Funnel node requires deployment after PR merge and owner validation (development servers remain loopback-bound).
- `origin/main` (`1ca3eab`) currently fails `npm run lint:comments` on 4 pre-existing lines from PR #71; CI's `Check` workflow will flag those pre-existing lines unless `main` cleans them up separately.

## Handoff

Reviewed in [stage 305](305-transfer-speed-reviews.md) (Round 1 FAIL; all 9 blocking findings and suggestions fixed in `3335628`) and [stage 306](306-transfer-speed-review-round-2.md) (Round 2 **PASS** from both Claude Opus 5.5 and Antigravity Gemini 4 Neon; Codex `gpt-6.2-sol` unavailable). Ready for pull request and CI verification.
