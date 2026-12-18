# 319: Boot optimization review (Round 1)

- Status: completed
- Started / completed: 2026-12-17 / 2026-12-18 +08:00
- Coordinator thread: Antigravity conversation `f302a192-04e0-44c0-b895-d94b1c008b85`
- Agent/task/thread identifiers: Independent read-only reviewer `f964437d-f372-4288-9fad-2f7d343460f9` (`research` subagent)
- Provider/model/effort: Antigravity Gemini 4 Neon (high), inherited by `research` subagent (unverified separately)
- Workspace/branch and starting commit: `t3/optimize-phone-boot-time` at `4aa4aab` + Stage 317/318 edits
- Scope and acceptance criteria:
  - Read-only review of all server, web, test, and documentation changes for security/privacy invariants, caching/compression/ETag RFC compliance, single-RTT bootstrap correctness, lazy chunk edge cases, and zero-comment / ponytail rules.

## Decisions

- All 3 Medium blocking findings and 3 Low suggestions from Round 1 were accepted and fixed directly by the coordinator before Round 2 re-review.
- Per owner feedback, the draft ADR 0017 was removed as unnecessary for standard HTTP caching/compression and lazy chunk splitting; `AGENTS.md` line 12 was also trimmed per owner instruction.

## Changes

Coordinator fixes applied after Round 1 findings:

- `web/src/transfers.ts`: Added per-item monotonic `attempt` counter incremented in `pump()` and `act()` (pause/cancel), guarding every post-`await` continuation (`tryDirect`, `loadTus`, `findPreviousUploads`, `start`) and `catch` (with `stopped` check) so pausing and resuming while lazy tus preparation is in flight cannot start duplicate or orphaned uploads.
- `web/src/dashboard.ts`: Added `.catch(...)` to lazy `import('./koi-mark')` in `mark()`, resetting `emptyMark = false` on chunk-load failure so transient offline failures do not cause unhandled rejections or permanently suppress `#koi-mark`.
- `server/src/static.ts`: Updated `negotiateEncoding()` to honor explicit `identity` and `*` weights per RFC 9110 §12.5.3, accept trailing decimal points (`q=1.` / `q=0.`), and recognize `x-gzip`.
- `web/src/koi.ts`: Added `.catch(() => {})` on `document.fonts?.load(...)`.
- `server/test/static.test.ts` & `web/tests/transfers.test.ts`: Added regression tests covering `identity;q=1, gzip;q=0.5`, `br;q=0.5, gzip;q=0.5, *;q=1`, `x-gzip`, `q=1.`, and pause/resume while `findPreviousUploads()` is pending.
- `AGENTS.md`: Removed the ADR-or-test sentence on line 12 per owner instruction.

## Verification

- Reviewer verified `node scripts/check-comments.mjs` passed with zero comment violations and confirmed all security/privacy boundaries (`Cache-Control: no-store` on `/api/*`, `/auth/*`, downloads, errors, and symlinks; uncompressed API routes; bounded 64-entry static cache keyed after `realpath` + `stat`).
- Full check suite re-run via `remote-run.sh` (`npm run format:check && npm run check`) after applying all fixes.

## Findings and limitations

Round 1 verdict: **FAIL** (3 Medium blocking issues, 3 Low suggestions):

1. **(Medium — Fixed)** `web/src/transfers.ts`: pause → resume during pending `loadTus()` / `findPreviousUploads()` could start duplicate uploads.
2. **(Medium — Fixed)** `web/src/dashboard.ts`: missing `.catch()` on lazy `import('./koi-mark')` and premature `emptyMark = true` could cause unhandled rejections and permanently lose `#koi-mark`.
3. **(Medium — Fixed)** `server/src/static.ts`: `negotiateEncoding()` ignored explicit `identity` / `*` weights in `Accept-Encoding`.
4. **(Low — Fixed)** `web/src/transfers.ts` `catch` missing `stopped` guard; `server/src/static.ts` trailing-dot `q` and `x-gzip`; `web/src/koi.ts` `document.fonts.load` missing `.catch()`.

## Handoff

All Round 1 findings fixed and covered by tests; proceeding to Round 2 independent review (`docs/stages/320-boot-optimization-review-round-2.md`).
