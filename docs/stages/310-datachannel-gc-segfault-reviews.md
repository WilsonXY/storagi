# 310: DataChannel GC SIGSEGV fix, Round 1 reviews

- Status: completed (Claude PASS, Antigravity FAIL -> fixed, re-check in [311](311-datachannel-gc-segfault-review-round-2.md))
- Started / completed: 2026-12-14 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `075e25b6-a104-4ba8-8083-e0675ee3d59e` (writes this record from reviewer reports and checked evidence)
- Workspace/branch and reviewed commit: `fix/datachannel-gc-segfault`, commit `3e73b7d` (`38342c8..3e73b7d`)
- Scope: independent read-only reviews of [stage 309](309-datachannel-gc-segfault.md) in isolated T3 worktrees.

## Reviewers

| Reviewer    | Requested                              | Confirmed from session log                              | Result |
| ----------- | -------------------------------------- | ------------------------------------------------------- | ------ |
| Claude      | `claude-opus-5-5`, effort high         | `claude-opus-5-5`, `effort: high` (session `71b22823…`) | PASS   |
| Codex       | `gpt-6.2-sol`, effort high             | —                                                       | Unavailable (`gpt-6.2-sol` not offered by `codex` in T3 Code; skipped with no fallback) |
| Antigravity | `gemini-4-neon`, `thought_level: high` | `gemini-4-neon-high` (transcript `b4465bea…`)           | FAIL   |

## Round 1 findings and responses

| # | Reviewer(s) | Severity | Finding | Response |
| - | ----------- | -------- | ------- | -------- |
| 1 | Antigravity | Blocking | `attachChannel` did not guard `setBufferedAmountLowThreshold` / `onBufferedAmountLow` / `onError` / `onMessage` after `this.channels.add(dc)` | Fixed: defined `cleanupChannel` and set `onChannelClosed` first, wrapped native setup in `try/catch` calling `cleanupChannel()` + `dc.close()` |
| 2 | Antigravity, Claude | Blocking (Antigravity) / Suggestion (Claude) | `dc.onClosed` `catch` block removed `dc` from `closingChannels` and fell through instead of rejecting | Fixed: kept `dc` in `closingChannels`, called `dc.close()`, and returned immediately |
| 3 | Claude | Suggestion | `cleanupDirectRuntime()` cleared `closingChannels` in `finally` even if `cleanup()` threw | Fixed: clear `closingChannels` only after `cleanup()` returns normally |
| 4 | Antigravity | Suggestion | Track `channelClosed` boolean in `attachChannel` for defense against hypothetical synchronous `onClosed` | Fixed |
| 5 | Antigravity | Suggestion | Register `retainChannel` immediately after `createDataChannel` in `connectDirect` | Fixed |
| 6 | Claude | Suggestion | Clarify no-op `mOnClosedCallback` in Stage 309 root cause and note pre-`attachChannel` close retention trade-off | Fixed in Stage 309 |

## Repository checks

- Coordinator before and after Round 1 reviews: `HEAD` unchanged at `3e73b7d029dca69fd9e3c463bd0ee9344efc7bf0`, clean `git status`, `fix/datachannel-gc-segfault` not on `origin`.
- Claude worktree (`t3/24b32e73`): verified clean at `3e73b7d029dca69fd9e3c463bd0ee9344efc7bf0`, removed with its branch.
- Antigravity worktree (`t3/e3bb2ede`): verified clean at `3e73b7d029dca69fd9e3c463bd0ee9344efc7bf0`, removed with its branch.

## Handoff

Re-verify with aggressive GC + full `umask 077` suite, commit fixes, and send to Antigravity for Round 2 re-check in [311](311-datachannel-gc-segfault-review-round-2.md) (Claude already passed Round 1; re-check Antigravity on its blocking findings).
