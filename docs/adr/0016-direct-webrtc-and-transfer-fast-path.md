# Direct WebRTC data channel and transfer fast path

Tailscale Funnel stays the front door for the **Shelf** ([ADR 0001](0001-tailscale-funnel-for-access.md)), but Funnel's shared relay and userspace netstack throttle bulk transfers even when a browser is on the same home network, and the application stack added per-chunk `fsync()` stalls, 8 MiB stop-and-wait tus chunks, unbuffered save-picker writes, forced layout reflows on every chunk, and single-stream downloads.

We keep the existing Tailscale Funnel, Google owner sign-in, SQLite, and tus stack intact and accelerate transfers in two complementary layers:

1. **Direct WebRTC DataChannel fast path** (`server/src/direct.ts`, `web/src/direct.ts`, `POST /api/direct/offer`):
   - After the **Owner** signs in over HTTPS, the dashboard negotiates an ephemeral `node-datachannel` PeerConnection over `POST /api/direct/offer` (session cookie, exact `Origin`, and CSRF protected) with STUN (`stun.l.google.com:19302`, `stun.cloudflare.com:3478`). Loopback origins (`127.0.0.1`, `localhost`, `[::1]`) bind strictly to `127.0.0.1` with no STUN so tests and local dev never open external sockets. `node-datachannel` is loaded lazily on the first offer so the HTTP service still starts if the native binding is unavailable (returning 503 on `/api/direct/offer`).
   - Same-network devices connect directly over LAN UDP (DTLS/SCTP encrypted and authenticated by the HTTPS-exchanged SDP fingerprints), bypassing Tailscale Funnel and ISP hairpinning; remote devices punch direct WAN UDP where NAT permits. Outbound ICE connectivity checks from the host open stateful firewall tracking without exposing a permanent listening port.
   - Uploads still reserve and create via standard tus `POST /api/uploads` (reusing `tus-js-client` fingerprint storage for reload resume and resuming via `HEAD`) and write under the same `FileLocks` into `objects/<uuid>`. Downloads open immutable files under `locks.with(id)` and `storage.pin(id)`. Both directions pace flow with a symmetric 2 MiB sliding credit window (`upload-ack` / `download-ack` every 512 KiB) so neither server RAM nor browser RAM grows unbounded when the network outruns disk I/O. Any ICE failure, timeout, or mid-transfer drop falls back automatically to tus `HEAD`/`PATCH` or HTTP `Range`/`If-Range` without losing progress.
   - Active peers are capped at 4 (503 when full) with at most 1 `'storagi'` DataChannel per peer, idle peers close after 60 s, active operations time out after 30 s of inactivity (and `disconnected` peers close after 5 s), and the creating owner session is re-checked before every operation and every 2 MiB streamed; revocation sends 401 and tears down the peer.
2. **HTTPS, tus, Range, and UI fast path** (`server/src/transfers.ts`, `server/src/app.ts`, `web/src/transfers.ts`, `web/src/dashboard.ts`, `web/src/transfer-view.ts`, `cli/src/storagi.ts`):
   - Defer `file.sync()` to upload completion in `Transfers.reconcile()` (strictly before `storage.complete(id)` publishes the file to **Inbox**). Partial chunks recover from on-disk `stat(file).size` on restart ([ADR 0002](0002-tus-resumable-uploads.md)).
   - Stream uploads and downloads with 512 KiB buffers and check disk headroom on the first chunk and every 1 MiB written instead of every stream chunk.
   - Raise tus `chunkSize` from 8 MiB to 32 MiB in the dashboard and CLI.
   - Buffer `showSaveFilePicker` writes in 2 MiB blocks, throttle active transfer progress renders to 100 ms (immediate on state transitions), and use 4-way 4 MiB parallel HTTP `Range` + `If-Range` downloads for files >= 8 MiB in both the dashboard and CLI (plus direct WebRTC Blob downloads up to 64 MiB when `showSaveFilePicker` is absent, falling back to native browser downloads).

## Considered options

- **Replacing Tailscale Funnel with Cloudflare Tunnel or a paid VPS.** Rejected in [ADR 0001](0001-tailscale-funnel-for-access.md) due to Cloudflare's large-file policy and the $0 hosting budget, and breaks the requirement to preserve the existing Funnel stack.
- **Direct local HTTP/HTTPS LAN endpoint.** Rejected because browsers block HTTP mixed content from an HTTPS origin and reject self-signed LAN certificates without manual trust installation on every phone and laptop.
- **Pure-JS WebRTC (`werift`) or tus `concatenation` parallel uploads.** `werift` adds ~18 MB and CPU-heavy JS DTLS/SCTP compared to `node-datachannel`'s prebuilt native C++ N-API addon (~0.7 MB, 51 MiB/s on host loopback). tus `concatenation` doubles disk space and forces a multi-GB copy on a 5400 RPM HDD.

## Consequences

- `server/` adds one pinned runtime dependency (`node-datachannel@0.33.7`) using prebuilt platform N-API binaries, loaded lazily on first offer. `deploy/storagi.service` adds `AF_NETLINK` to `RestrictAddressFamilies` so glibc `getifaddrs()` can enumerate LAN interfaces for host ICE candidates (matching `deploy/tailscaled-storagi.service`); the owner must reinstall `deploy/storagi.service` and restart the service on the host for LAN host candidate discovery (without it, transfers still work over STUN or HTTPS fallback).
- Production direct offers send STUN binding requests from both the browser and the host to Google (`stun.l.google.com:19302`) and Cloudflare (`stun.cloudflare.com:3478`), revealing the host's public IP address and the timing of direct-transfer handshakes to those STUN servers (no file data or credentials are sent to STUN).
- Partial uploads are no longer `fsync()`-flushed after every intermediate chunk; only completed files are synced before publication to **Inbox**. A power loss mid-upload simply resumes from whatever bytes reached disk.
- On networks that block UDP or use symmetric NAT on both ends, WebRTC times out after ~2.5 s (with a 15 s cooldown) and transfers proceed over the optimized HTTPS/tus/Range path.

## Evidence

[Stage 301](../stages/301-transfer-speed-plan.md), [Stage 302](../stages/302-server-transfer-fast-path.md), [Stage 303](../stages/303-web-cli-transfer-fast-path.md).
