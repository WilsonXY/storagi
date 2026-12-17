# 316: Phone boot-time optimization plan and integration

- Status: completed
- Started / completed: 2026-12-17 / 2026-12-18 +08:00
- Coordinator thread: Antigravity conversation `f302a192-04e0-44c0-b895-d94b1c008b85`
- Provider/model/effort: Antigravity Gemini 4 Neon (high), running in T3 Code
- Workspace/branch and starting commit: `t3/optimize-phone-boot-time` at `4aa4aab`
- Scope and acceptance criteria:
  - Cut mobile boot-up time from Storagi's side by at least 50% (measured before/after in mobile-emulated Chromium against the real built server on both cold first visits and repeat phone opens).
  - Preserve every security boundary: fail-closed Google owner-only auth, `Cache-Control: no-store` on all `/api/*`, `/auth/*`, private downloads, and error/404 responses, no compression of authenticated responses (avoiding BREACH), exact Host/Origin/Fetch Metadata/CSRF checks, and loopback-only dev/test binding.
  - Zero new code comments (`npm run lint:comments`), formatted (`npm run format:check`), secret-clean (`npm run secrets:check`), all checks green (`npm run check`), independent code review, PR opened and CI green.

## Decisions

### Measured baseline bottlenecks (`4aa4aab`)

Measured with real headless Chromium (`390x844`, 3x DPR, 4x mobile CPU slowdown, 3-run medians) against the built Storagi server seeded with 10 Inbox files and 2 texts:

| Profile | Visit | FCP | Shell Ready | Inbox Ready (10 files) | Full Load | Wire Bytes | Net / Cache Reqs | Empty Flash |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Slow Funnel (`100 KB/s`, `250 ms` RTT) | Cold | 4,968 ms | 5,430 ms | **5,843 ms** | 8,786 ms | 836.6 KB | 9 / 0 | Yes |
| Slow Funnel (`100 KB/s`, `250 ms` RTT) | Repeat | 4,976 ms | 5,396 ms | **5,775 ms** | 8,734 ms | 833.1 KB | 8 / 1 | Yes |
| 4G Funnel (`500 KB/s`, `120 ms` RTT) | Cold | 1,104 ms | 1,370 ms | **1,588 ms** | 1,921 ms | 836.6 KB | 9 / 0 | Yes |
| 4G Funnel (`500 KB/s`, `120 ms` RTT) | Repeat | 1,116 ms | 1,388 ms | **1,623 ms** | 1,912 ms | 833.1 KB | 8 / 1 | Yes |

Root causes confirmed by request waterfall and source inspection:

1. **833 KB re-downloaded uncompressed on every repeat phone open**: `server/src/app.ts` sets `Cache-Control: no-store` globally and `server/src/static.ts` only overrides it for icons. Every hashed JS (`236.6 KB`), CSS (`40.8 KB`), and font (`548.7 KB` across 3 `.woff2` files) is fetched from the network on every open with `identity` encoding (no Brotli/Gzip) and no `ETag`/`304`.
2. **Serial API waterfall + empty-shelf flash**: `web/src/dashboard.ts` awaits `GET /api/session`, mounts the empty shelf (flashing `"A fresh shelf."`, triggering `KoiMark`'s 5×5 pixel blur and both `KoiPond` canvases), and only then starts `GET /api/files` as a second serial round-trip.
3. **Oversized initial JS bundle**: `web/src/mark.ts` (46.8 KB base64 bitmap, only used on locked/empty screens) and `tus-js-client` (~45 KB, only used when starting uploads) are eagerly bundled into the entry chunk.
4. **Delayed first paint and white Android splash**: `web/index.html` leaves `<main id="root"></main>` empty until CSS + JS finish executing and ships no `manifest.webmanifest` (despite `icon-192.png` and `icon-512.png` already existing in `web/public/`).

### Chosen minimal architecture (zero new dependencies)

1. **Server static caching, ETag/304, Brotli/Gzip, and Web App Manifest (`server/src/static.ts`)**:
   - Content-hashed `/assets/*` (Vite hashed filenames): `Cache-Control: public, max-age=31536000, immutable` + `ETag`.
   - `/`, `/index.html`, and unhashed `/assets/*`: `Cache-Control: no-cache` + `ETag` / `If-None-Match` (`304 Not Modified`) so deploys take effect immediately while repeat opens transfer 0 body bytes.
   - Icons and `/manifest.webmanifest`: `Cache-Control: public, max-age=86400` + `ETag` / `304`.
   - Brotli (`br`) and Gzip (`gzip`) compression via Node's built-in `node:zlib` for public static text assets only (`.html`, `.js`, `.css`, `.svg`, `.webmanifest`), cached in a small bounded in-memory map, with `Vary: Accept-Encoding` and per-encoding ETags. Never re-compress `.woff2`/`.png`/`.ico`; never compress authenticated `/api/*` or `/auth/*` responses; keep `Cache-Control: no-store` on all `/api/*`, `/auth/*`, downloads, and errors/404s.
2. **Single-RTT authenticated bootstrap (`server/src/app.ts`, `server/src/contract.ts`, `web/src/dashboard.ts`)**:
   - `GET /api/session` (owner-only, `no-store`) includes `shelf: FileListing` alongside existing fields (`authenticated`, `csrfToken`, `retentionDays`, `name`, `picture`).
   - `web/src/dashboard.ts` consumes `session.shelf` immediately when present (seeding `AutoRefresh` without a second `/api/files` RTT), falls back to `auto.now()` if absent (preserving compatibility with existing mocks), and hides `#empty` until the first listing settles so `"A fresh shelf."` never flashes on boot.
3. **Web boot shell, manifest, code splitting, and deferred canvas/font work (`web/`)**:
   - Add `web/public/manifest.webmanifest` (`display: "standalone"`, `#000000` background/theme, existing 192/512 icons) and link it in `web/index.html`.
   - Pre-render the CSP-safe loading markup inside `<main id="root">` in `web/index.html` and preload `/api/session` (verified for zero double-fetch in Chromium).
   - Split `KoiMark` (`web/src/koi-mark.ts` + `mark.ts`) and `tus-js-client` into lazy dynamic chunks loaded only when needed (locked/empty screen or upload start).
   - Skip `document.fonts.load` on hidden zero-size `KoiPond` canvases and request `/api/session` with high fetch priority.

### Stages

| Stage | Owner | Scope |
| --- | --- | --- |
| 316 | Coordinator | Baseline benchmark, plan, integration, final benchmarks, PR |
| 317 | Delegated agent (`server/`) | Static caching (`immutable`/`no-cache`), ETag/304, Brotli/Gzip, `/manifest.webmanifest`, `GET /api/session` `shelf` bootstrap + TDD tests |
| 318 | Delegated agent (`web/`) | `manifest.webmanifest`, instant dark boot shell, single-RTT `session.shelf` hydration, no empty flash, lazy `KoiMark` + `tus-js-client` splitting, pond font deferral + TDD tests |
| 319–320 | Independent reviewers + Coordinator | Read-only reviews (Round 1 FAIL with 3 Medium + 3 Low findings, fixed by coordinator; Round 2 PASS), final benchmarks, invariance & PR |

## Changes

- **Stage 317 (`server/`)**: see [317-server-boot-optimization.md](317-server-boot-optimization.md).
- **Stage 318 (`web/`)**: see [318-web-boot-optimization.md](318-web-boot-optimization.md).
- **Stage 319–320 (reviews & coordinator fixes)**: see [319-boot-optimization-reviews.md](319-boot-optimization-reviews.md) and [320-boot-optimization-review-round-2.md](320-boot-optimization-review-round-2.md).
- **Docs**: updated `server/README.md`, `web/README.md`, and trimmed `AGENTS.md` line 12 per owner instruction.

## Verification

- Full suite via `remote-run.sh` (`npm run format:check && npm run check`, exit code 0):
  - `npm run format:check`: passed
  - `npm run lint:comments`: passed (8/8, zero comments added)
  - `npm test --prefix server`: 97/97 passed
  - `npm test --prefix web`: 259/259 passed (21 files)
  - `npm test --prefix cli`: 19/19 passed
  - `npm run test:acceptance`: 11/11 passed
  - `npm run test:deploy`: 155/155 passed
  - `npm run typecheck` & `npm run build` (server, web, cli): all passed
- Final mobile Chromium benchmarks (`390x844`, 3x DPR, 4x CPU slowdown, 3-run medians, same harness as baseline):

| Profile | Visit | FCP (Before → After) | Inbox Ready (Before → After) | Full Load (Before → After) | Wire Bytes (Before → After) | Net Reqs | Empty Flash |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Slow Funnel (`100 KB/s`, `250 ms` RTT) | Repeat | 4,976 → **312 ms** (-93.7%) | 5,775 → **750 ms** (**-87.0%**, 7.7×) | 8,734 → **350 ms** (-96.0%) | 833.1 → **3.1 KB** (-99.6%) | 8 → 2 | Yes → No |
| Slow Funnel (`100 KB/s`, `250 ms` RTT) | Cold | 4,968 → **764 ms** (-84.6%) | 5,843 → **1,561 ms** (**-73.3%**, 3.7×) | 8,786 → **6,523 ms** (-25.8%) | 836.6 → **605.0 KB** (-27.7%) | 9 → 9 | Yes → No |
| 4G Funnel (`500 KB/s`, `120 ms` RTT) | Repeat | 1,116 → **216 ms** (-80.6%) | 1,623 → **470 ms** (**-71.0%**, 3.5×) | 1,912 → **222 ms** (-88.4%) | 833.1 → **3.1 KB** (-99.6%) | 8 → 2 | Yes → No |
| 4G Funnel (`500 KB/s`, `120 ms` RTT) | Cold | 1,104 → **332 ms** (-69.9%) | 1,588 → **669 ms** (**-57.9%**, 2.4×) | 1,921 → **1,576 ms** (-18.0%) | 836.6 → **605.0 KB** (-27.7%) | 9 → 10 | Yes → No |

Entry JS chunk dropped from `236.58 KB` (`71.60 KB` gzip, served uncompressed) to `128.04 KB` (`41.52 KB` gzip, `39.8 KB` Brotli on wire), with `KoiMark` (`51.06 KB`) and `tus-js-client` (`60.49 KB`) split into lazy chunks.

## Findings and limitations

- Android OS cold-launch overhead (~1–2s before Chromium begins navigation) and standalone splash screen appearance on physical hardware require deployment and owner verification on the phone.

## Handoff

Round 2 review passed ([stage 320](320-boot-optimization-review-round-2.md)); ready for PR and CI verification.
