# 305: Independent review round 1 (commit `4973c7b`)

- Status: completed (FAIL — fixes in progress for Round 2)
- Started / completed: 2026-12-11 +08:00
- Coordinator thread: T3 Code `075e25b6-a104-4ba8-8083-e0675ee3d59e` (Antigravity conversation `39787dc3-d1f1-4af1-a84d-0087f6c4e888`)
- Workspace/branch and reviewed commit: `t3/a5cb95ee` at `4973c7b415985b375ea74d3136e3d6c54aa16e5b` (vs base `1ca3eab`)

## Reviewers and session-log evidence

| Reviewer | Provider / requested | Confirmed from session log | Worktree invariance | Verdict |
| --- | --- | --- | --- | --- |
| Claude | `claudeAgent` / `claude-opus-5-5`, `effort: high` | `claude-opus-5-5`, `effort=high` (`~/.claude/projects/.../f0f2a4ae-3760-4079-8345-b00f0b71b63e.jsonl`) | Clean at `4973c7b`, removed (`t3/review-transfer-performance`) | **FAIL** |
| Codex | `codex` / `gpt-6.2-sol`, `reasoningEffort: high` | Unavailable (`model_unavailable`: `gpt-6.2-sol` not advertised by `codex`; no fallback per reviewer routing) | N/A | **Skipped (unavailable)** |
| Antigravity | `antigravity` / `gemini-4-neon`, `thought_level: high` | `gemini-4-neon-high` (`brain/3f5dedb5-cd94-4560-a97d-fd1669a9784c/.system_generated/logs/transcript.jsonl`) | Clean at `4973c7b`, removed (`t3/review-transfer-performance-1`) | **FAIL** |

Repository invariance after Round 1: coordinator `HEAD` remained `4973c7b415985b375ea74d3136e3d6c54aa16e5b`, `git status` clean, `origin` unchanged (`t3/a5cb95ee` not pushed).

## Findings and coordinator verdicts

### Blocking findings

| # | Reported by | Location | Finding | Verdict | Action |
| --- | --- | --- | --- | --- | --- |
| B1 | Claude, Antigravity | `server/src/direct.ts:375` | `ws.write(chunk)` ignores backpressure; multi-GB direct uploads can grow server RAM unbounded when LAN outruns HDD | **Fix** | Add symmetric 2 MiB sliding credit window (`upload-ack` / `download-ack` every 512 KiB) + 4 MiB hard server buffer cap |
| B2 | Claude | `web/src/transfers.ts:151,254,318` | `tryDirect` skips tus `findPreviousUploads()` / `urlStorage`, losing reload resume and leaking 24 h reservations | **Fix** | Reuse `tus-js-client` fingerprint + `urlStorage` before `POST` and remove on completion/cancel/404/410 |
| B3 | Claude, Antigravity | `web/src/direct.ts:250-254,426-435` | `busy` checked before `await acquire()` and set after, letting concurrent transfers share one DataChannel | **Fix** | Set `busy = true` before `await acquire()` in `try/finally` and decouple shared handshake from per-caller `AbortSignal` |
| B4 | Claude, Antigravity | `server/src/direct.ts:57,212,228`; `web/src/direct.ts:265-289,325-335,346-405,491-508` | Missing `id` validation on control/error frames and reusing channel after `DirectError` or `pauseNow()` timeout causes cross-transfer desync | **Fix** | Tag transfer-scoped control & error frames with `id`, verify `msg.id === id` on client, send `cancel` and close peer on abnormal exit |
| B5 | Antigravity | `server/src/direct.ts:289-344,387-437` | Early cancel/pause/takeover during `lock.lock()` or `stat()` leaks the file lock or opens an unguarded `WriteStream` | **Fix** | Explicitly unlock if aborted during `lock.lock()`, and re-check abort/closed after `stat()` before opening `ws` or emitting `upload-ready` |
| B6 | Antigravity | `deploy/storagi.service:27`, `docs/adr/0016` | `RestrictAddressFamilies` omits `AF_NETLINK`, preventing glibc `getifaddrs()` from gathering LAN host ICE candidates under systemd | **Fix** | Add `AF_NETLINK` to `deploy/storagi.service` and update ADR 0016 & PR rollout notes |
| B7 | Antigravity | `server/src/direct.ts:156-163` | Single peer can attach unlimited `'storagi'` DataChannels, bypassing `MAX_PEERS` | **Fix** | Cap to 1 `'storagi'` DataChannel per peer and reject messages from detached channels |
| B8 | Antigravity | `web/src/transfers.ts:217-218` | Returning `'stopped'` when `!result.completed` while still `'uploading'` freezes the upload queue | **Fix** | Return `'fallback'` so `tus-js-client` reconciles via `HEAD` and finishes or fails cleanly |
| B9 | Antigravity | `web/src/dashboard.ts:933-945`, `web/src/direct.ts:496` | Dropping after the final byte (`received === total > 0`) builds an inverted `Range` header (416), and over-delivery is unchecked | **Fix** | Enforce `received === size` / reject `received > size` in `web/src/direct.ts`; guard `received >= total` in `streamDownload()` |

### Suggestions

| # | Reported by | Finding | Verdict | Action |
| --- | --- | --- | --- | --- |
| S1 | Claude | Unbounded browser receive queue on slow save-picker writes | **Fix** | Covered by symmetric `download-ack` credit window (B1) |
| S2 | Claude | `disconnected` peer state ignored and no per-op inactivity timeout | **Fix** | Add 5 s `disconnected` grace close and 30 s per-op inactivity timeout |
| S3 | Claude | Eager `node-datachannel` import can break HTTP startup if native binding fails | **Fix** | Lazy-load `node-datachannel` in `DirectTransfers.accept()`, returning 503 if unavailable |
| S4 | Claude | Document STUN IP/timing disclosure in ADR 0016 | **Fix** | Documented explicitly in ADR 0016 |
| S5 | Claude, Antigravity | Duplicate ~120-line reorder-window Range downloader in `dashboard.ts` & `cli/src/storagi.ts` (+ `wakeAll()` on cancel) | **Fix** | Simplify both to batched 4-way `Promise.all` written in order |
| S6 | Claude | Dead `DirectTransportError.received` field and dead `FileReader`/`Blob` fallbacks in `web/src/direct.ts` | **Fix** | Remove unused `received` field and call `blob.arrayBuffer()` directly |
| S7 | Antigravity | Skip STUN on loopback in browser, 60 s `revokeObjectURL` delay, CLI open-error listener cleanup + 512 KiB write HWM, drop unused `maxPeers` constructor param | **Fix** | Apply all four cleanups |

## Handoff

Applying all fixes with TDD tests before Round 2 re-review by Claude Opus 5.5 and Antigravity Gemini 4 Neon.
