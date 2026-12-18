# 318: Web boot optimizations

- Status: completed
- Started / last updated / completed: 2026-12-17 23:48 +0800 / 2026-12-17 23:56 +0800 / 2026-12-17 23:56 +0800
- Coordinator thread: Antigravity conversation `f302a192-04e0-44c0-b895-d94b1c008b85`
- Agent/task/thread identifiers: Antigravity subagent `133bbcd8-0d70-44ac-a73f-9718ec5f83a8`
- Provider/model/effort: Antigravity subagent (provider/model/effort unverified from session evidence)
- Workspace/branch and starting commit: `t3/optimize-phone-boot-time` at `4aa4aab`
- Scope and acceptance criteria:
  - Edit only files under `web/` plus this stage record (`docs/stages/318-web-boot-optimization.md`).
  - Ship `web/public/manifest.webmanifest` and link it in `web/index.html` alongside a CSP-safe pre-rendered dark loading shell inside `<main id="root">`.
  - Add `AutoRefresh.seed()` in `web/src/refresh.ts` and hydrate `web/src/dashboard.ts` from `GET /api/session`'s optional `shelf: FileListing` in a single round-trip (zero `/api/files` fetch on Inbox or Text boot when `session.shelf` is present), hiding `#empty` and deferring empty-shelf `KoiMark` until the first listing settles.
  - Split `KoiMark` (`web/src/koi-mark.ts` + `web/src/mark.ts`) and `tus-js-client` (`web/src/transfers.ts`) into lazy dynamic chunks with zero new dependencies.
  - Defer `document.fonts.load('500 11px "Storagi Mono"')` in `KoiPond` until `resize()` observes non-zero dimensions.
  - Follow TDD (failing tests observed first), write zero code comments (`npm run lint:comments`), and pass Prettier, web tests, web typecheck, and web build.

## Decisions

- **Instant dark boot shell reuse**: `web/index.html` pre-renders `<section class="loading" id="loading"><div class="loading-inner" id="loader"><p>Opening your shelf…</p></div></section>` without inline styles or scripts. `createDashboard()` reuses `#loader` via `replaceChildren(loader, status)` when present (preventing duplicate elements on retry) and renders the same markup when mounted into an empty root in unit tests.
- **Single-RTT `session.shelf` hydration with legacy mock fallback**: `dashboard.ts` requests `/api/session` with `{ credentials: 'same-origin', priority: 'high' }`, tracks `listed` to keep `#empty` hidden and `KoiMark` unloaded until a listing arrives, and shares `applyShelf()` between initial `session.shelf` hydration and `inbox()`. On `initialTab === 'text'` with `session.shelf`, a `bootingText` guard suppresses the redundant `/api/files` refresh inside `texts.activate(true)` and fetches only `/api/texts` via `texts.refresh()`. When `session.shelf` is absent, boot falls back to `await auto.now()` unchanged.
- **Acyclic code splitting**: Moving `KoiMark` and the `./mark` import into `web/src/koi-mark.ts` (importing `paintFish`, `VARIETIES`, `Point`, and `Variety` from `./koi` without a reverse import) cleanly removes the 46.8 KB bitmap from the entry chunk. `web/src/transfers.ts` switches to type-only `tus-js-client` imports and loads `tus-js-client` lazily via a reset-on-failure `loadTus()` helper only on upload start or stored upload removal, deferring the `!canStoreURLs` notice until upload initialization.
- **Deferred hidden-pond font loading**: `KoiPond` tracks `fontRequested` and calls `document.fonts?.load('500 11px "Storagi Mono"')` once inside `resize()` after confirming non-zero bounds, avoiding unnecessary font work for hidden `#text-pond` on Inbox boot while keeping both pond instances intact for `dashboard-ponds.test.ts`.

## Changes

- `web/public/manifest.webmanifest`: Added standalone dark Web App Manifest referencing `/icon-192.png` and `/icon-512.png`.
- `web/index.html`: Linked `/manifest.webmanifest` and pre-rendered `#loading`/`#loader` inside `<main id="root">`.
- `web/src/refresh.ts`: Added `AutoRefresh.seed()`.
- `web/src/koi-mark.ts`: Extracted `KoiMark`, `MarkOptions`, `markData`, `staticGrey`, and `./mark` import.
- `web/src/koi.ts`: Removed `KoiMark`/`./mark`, exported shared fish painting helpers/types for `koi-mark.ts`, and deferred `KoiPond` `document.fonts.load` until visible (`resize()` sees non-zero width and height).
- `web/src/transfers.ts`: Converted `tus-js-client` to type-only imports plus lazy `loadTus()` dynamic import.
- `web/src/dashboard.ts`: Added `#loader` reuse, high-priority `/api/session`, `applyShelf()`, `listed` guard against empty-shelf flash, single-RTT `session.shelf` Inbox/Text hydration with `auto.seed()`, and lazy `import('./koi-mark')` in `mark()`.
- `web/tests/boot.test.ts`: Added TDD tests for single-RTT Inbox boot, single-RTT empty-shelf boot, single-RTT Text boot, fallback boot without `session.shelf` (no empty flash), and `#loader` reuse/retry.
- `web/tests/font-build.test.ts`: Updated build assertions for single entry chunk, lazy `koi-mark` and `tus-js-client` chunks, manifest JSON, boot shell HTML, and CSP-safe fonts.
- `web/tests/refresh.test.ts`: Added `AutoRefresh.seed()` test.
- `web/tests/koi.test.ts`: Updated `KoiMark` import to `../src/koi-mark` and added `KoiPond` zero-size font deferral test.
- `web/tests/dashboard-ponds.test.ts`: Mocked `../src/koi-mark` alongside `../src/koi`.

### Production `vite build` chunk sizes

| Asset | Before (`4aa4aab`) | After (Stage 318) | Delta |
| --- | --- | --- | --- |
| Entry JS (`dist/assets/index-*.js`) | `236.58 kB` (`71.60 kB` gzip) | `127.79 kB` (`41.44 kB` gzip) | `-108.79 kB` (`-46.0%`) / `-30.16 kB` (`-42.1%` gzip) |
| Lazy `tus-js-client` chunk (`dist/assets/index-*.js`) | bundled in entry | `60.49 kB` (`16.02 kB` gzip) | lazy-loaded on upload |
| Lazy `koi-mark` chunk (`dist/assets/koi-mark-*.js`) | bundled in entry | `51.06 kB` (`14.50 kB` gzip) | lazy-loaded on empty/locked screens |
| `dist/index.html` | `1.05 kB` (`0.48 kB` gzip) | `1.27 kB` (`0.56 kB` gzip) | `+0.22 kB` (manifest link + boot shell) |
| `dist/assets/index-*.css` | `40.85 kB` (`9.41 kB` gzip) | `40.85 kB` (`9.41 kB` gzip) | `0` |

## Verification

All checks were run from the repository root via `"$HOME/.local/share/kook/scripts/remote-run.sh"`:

1. Baseline `vite build` (before edits):
   - `"$HOME/.local/share/kook/scripts/remote-run.sh" npm run build --prefix web`
   - Result: entry `dist/assets/index-CPw3Rjfa.js` `236.58 kB` (`71.60 kB` gzip).
2. TDD RED check (after writing/updating tests, before production edits):
   - `"$HOME/.local/share/kook/scripts/remote-run.sh" npm test --prefix web -- tests/font-build.test.ts tests/refresh.test.ts tests/koi.test.ts tests/boot.test.ts`
   - Result: 14 passed, 8 failed as expected (missing `AutoRefresh.seed`, eager `document.fonts.load`, missing lazy chunks/manifest/boot shell, redundant `/api/files` fetches, empty-shelf flash while `/api/files` pending, and `#loading` replacement).
3. Final full web verification (after production edits and formatting):
   - `"$HOME/.local/share/kook/scripts/remote-run.sh" sh -c 'npm run lint:comments && npm run format:check && npm test --prefix web && npm run typecheck --prefix web && npm run build --prefix web'`
   - Results:
     - `npm run lint:comments`: pass (8/8 tests, 0 comment violations).
     - `npm run format:check`: pass (all matched files formatted).
     - `npm test --prefix web`: pass (21 test files, 258/258 tests).
     - `npm run typecheck --prefix web`: pass (`tsc --noEmit`).
     - `npm run build --prefix web`: pass (entry `dist/assets/index-3oCmBd60.js` `127.79 kB` / `41.44 kB` gzip; lazy `koi-mark-BeGb3ymu.js` `51.06 kB` / `14.50 kB` gzip; lazy `index-BnOiMQ-s.js` `60.49 kB` / `16.02 kB` gzip).

Not exercised in this stage: `server/` tests, `cli/` tests, full `npm run check`, and real Chromium before/after benchmarks (owned by Stage 319 and coordinator integration).

## Findings and limitations

- No failures or blockers.
- Local `prettier` binary was not installed on this host checkout, so `npm run format:check` was verified via `remote-run.sh` after applying formatting edits locally.

## Handoff

Ready for Stage 319 (independent review, full `npm run check`, and final Chromium mobile benchmarks). Working tree changes from this stage are uncommitted and restricted to `web/` and `docs/stages/318-web-boot-optimization.md`.
