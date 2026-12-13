# 309: Fix node-datachannel DataChannel GC use-after-free SIGSEGV

- Status: completed
- Started / completed: 2026-12-14 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `075e25b6-a104-4ba8-8083-e0675ee3d59e` (made this change itself; focused root-cause bugfix)
- Agent/task/thread identifiers: coordinator only; reviews in [310](310-datachannel-gc-segfault-reviews.md)
- Provider/model/effort: Antigravity `gemini-4-neon-high` (confirmed from session transcript `b660ef41…`)
- Workspace/branch and starting commit: `fix/datachannel-gc-segfault` from `origin/main` at `38342c8` (`v1.2.3`)
- Scope and acceptance criteria: `v1.2.3` failed `storagi-autodeploy` with `SIGSEGV` in `server/test/direct.test.ts` after passing 95/96 server tests. Identify the native crash root cause, fix both production server and test DataChannel teardown so `cleanup()` and GC cannot dereference freed `DataChannelWrapper` pointers, document the constraint in ADR 0016, and verify with deterministic GC stress tests and the full check suite under `umask 077`.

## Root cause

Inspecting `node-datachannel@0.33.7` (`src/cpp/data-channel-wrapper.cpp`, `src/cpp/rtc-wrapper.cpp`):
- `DataChannelWrapper::DataChannelWrapper()` inserts `this` into the static `DataChannelWrapper::instances` set and constructs a no-op `mOnClosedCallback`, but does **not** register `mDataChannelPtr->onClosed(...)`.
- Unlike `PeerConnectionWrapper::~PeerConnectionWrapper()` (which calls `doCleanup(); doClose();`), `DataChannelWrapper::~DataChannelWrapper()` only calls `doClose()` and **omits `doCleanup()` / `instances.erase(this)`**.
- `instances.erase(this)` only runs inside `DataChannelWrapper::doCleanup()`, which is triggered by `mOnClosedCallback` (only registered when JS calls `dc.onClosed(...)`) or `DataChannelWrapper::CleanupAll()`.
- Consequently, any `DataChannel` closed without `dc.onClosed(...)` (or garbage-collected before its `onClosed` `ThreadSafeCallback` runs `doCleanup()`) leaves a dangling `DataChannelWrapper*` pointer in `DataChannelWrapper::instances`. When `cleanup()` (`DataChannelWrapper::CloseAll()`) runs at shutdown or test teardown, dereferencing the freed pointer causes `SIGSEGV` (exit 139).
- Two paths triggered this:
  1. `server/src/direct.ts` (`DirectPeer.attachChannel`) closed rejected DataChannels (extra channel, wrong label, or already-closed/revoked peer) without calling `dc.onClosed(...)`.
  2. `server/test/direct.test.ts` (peer-cap test) closed `extraDc` without calling `extraDc.onClosed(...)`.
- Reproduced 100% deterministically under `node --expose-gc` (both with a 10-line standalone reproducer and by running `server/test/direct.test.ts` with a 50 ms `global.gc()` interval, which segfaulted at exit 139 right after test 7, matching the `v1.2.3` autodeploy failure).

## Decisions

- **Retain every `DataChannel` with `dc.onClosed(...)` until `onClosed` fires or `cleanup()` completes.**
  - In `server/src/direct.ts`, `DirectPeer.attachChannel` now adds every incoming `dc` (accepted or rejected) to a module-level `closingChannels` `Set` and registers `dc.onClosed(...)` before reading its label or calling `dc.close()`. `closingChannels.delete(dc)` runs inside `onClosed` (after which `node-datachannel` calls `doCleanup()` and erases `this` from `instances`), and `cleanupDirectRuntime()` clears `closingChannels` after `rtcModule?.cleanup()` succeeds.
  - In `server/test/direct.test.ts`, `retainChannel(dc, onClose?)` applies the same guarantee to every client-side `DataChannel` (including `extraDc` in the peer-cap test), clearing `retainedChannels` in `after()` after `cleanup()`.
  - Recorded in `docs/adr/0016-direct-webrtc-and-transfer-fast-path.md` so future edits do not remove the non-obvious `onClosed` registration on rejected channels.

## Changes

- `server/src/direct.ts`: added `closingChannels` retention set, unified `dc.onClosed(...)` registration at the start of `DirectPeer.attachChannel` before rejected-channel `dc.close()`, and cleared `closingChannels` in `cleanupDirectRuntime()`.
- `server/test/direct.test.ts`: added `retainChannel` / `retainedChannels` for every client `DataChannel` (including `extraDc` in the peer-cap test) and cleared `retainedChannels` in `after()`.
- `docs/adr/0016-direct-webrtc-and-transfer-fast-path.md`: documented the `node-datachannel@0.33.7` `~DataChannelWrapper()` constraint under Consequences and linked this stage.

## Verification

- **Before (RED):** Running `server/test/direct.test.ts` under `node --expose-gc` with a 50 ms `global.gc()` interval crashed on run 1 with `SIGSEGV` (exit 139) right after test 7 (matching the `v1.2.3` auto-deploy failure).
- **After (GREEN):** 10/10 consecutive runs of `server/test/direct.test.ts` under `node --expose-gc` with a 20 ms `global.gc()` interval passed (exit 0).
- **Remote full verification (`remote-run.sh`) under `umask 077`:**
  - `npm run format:check`: passed
  - `npm run lint:comments`: 8/8 unit tests + repo check passed
  - `npm test`: server 96/96, web 251/251, cli 19/19 passed
  - `npm run test:acceptance`: 11/11 passed
  - `npm run test:deploy`: 154/154 passed
  - `npm run typecheck` & `npm run build` (`server`, `web`, `cli`): passed
- `npm run secrets:check` (Gitleaks 8.30.1): 0 leaks.

## Findings and limitations

- `0.33.7` is the latest published version of `node-datachannel` on npm; this JS-side retention + `onClosed` registration works around the upstream C++ destructor bug cleanly without patching native code.
- If a remote channel closes in the narrow window before `attachChannel` registers `dc.onClosed(...)` and `onClosed` does not fire retroactively, that channel stays retained in `closingChannels` until `cleanupDirectRuntime()` (bounded by owner-only auth and `MAX_PEERS = 4`), which is safer than dropping the reference and risking a `SIGSEGV`.

## Handoff

Independent reviews in [310](310-datachannel-gc-segfault-reviews.md), then PR and release tag `v1.2.4`.
