# 317: Server boot optimizations

- Status: completed
- Started / last updated / completed: 2026-12-17 23:42 +0800 / 2026-12-17 23:46 +0800 / 2026-12-17 23:46 +0800
- Coordinator thread: Antigravity conversation `f302a192-04e0-44c0-b895-d94b1c008b85`
- Agent/task/thread identifiers: Antigravity subagent `043063cf-d953-477f-ad65-9169333ce33c`
- Provider/model/effort: Antigravity subagent (provider/model/effort unverified from session evidence)
- Workspace/branch and starting commit: `t3/optimize-phone-boot-time` at `4aa4aab`
- Scope and acceptance criteria:
  - Edit only files under `server/` plus this stage record (`docs/stages/317-server-boot-optimization.md`).
  - Add `/manifest.webmanifest` serving (`application/manifest+json; charset=utf-8`), tiered static `Cache-Control` (`immutable` for Vite-hashed assets, `public, max-age=86400` for icons and manifest, `no-cache` for `/`, `/index.html`, and unhashed `/assets/*`), strong per-encoding ETags with `If-None-Match` (`304 Not Modified`), and Brotli/Gzip negotiation (`Vary: Accept-Encoding`) with a bounded 64-entry in-memory asset cache in `server/src/static.ts` using only Node 22 built-ins.
  - Preserve `Cache-Control: no-store` and uncompressed delivery on all `/api/*`, `/auth/*`, private downloads, and 4xx/5xx/rejected static paths.
  - Add `SessionInfo` to `server/src/contract.ts` and include `shelf: FileListing` in `GET /api/session` via a shared `listFiles()` helper in `server/src/app.ts` without modifying `FileListing`.
  - Follow TDD (failing tests observed first), write zero code comments (`npm run lint:comments`), and pass Prettier, server tests, acceptance tests, server/CLI typechecks, and server build.

## Decisions

- **Per-encoding strong ETags and bounded LRU cache**: `server/src/static.ts` computes a 16-hex SHA-256 prefix of the file bytes and appends `-br` or `-gzip` for compressed representations (`"<hash>"`, `"<hash>-br"`, `"<hash>-gzip"`). Entries are cached in a 64-entry `Map` keyed by `${file}:${mtimeMs}:${size}:${encoding}` only after `realpath` and `stat` verify the file resides inside `webDir` and is a regular file, keeping symlink and traversal rejection intact and avoiding repeated disk reads or re-compression.
- **Brotli quality 6 for public text assets only**: Only `.html`, `.js`, `.css`, `.svg`, and `.webmanifest` are compressed and receive `Vary: Accept-Encoding`. Already-compressed `.woff2`, `.png`, and `.ico` files bypass compression and omit `Vary`. `Accept-Encoding` quality weights (`q=0..1`, wildcard `*`) are parsed per RFC 9110, preferring `br` on ties and falling back to `gzip` or `identity`.
- **Fail-closed header order**: `loadAsset` completes before mutating `Cache-Control`, `ETag`, or `Vary`, so any error path retains `Cache-Control: no-store` set in `server/src/app.ts`. `304 Not Modified` responses return `ETag`, `Cache-Control`, and `Vary` (when compressible) with no `Content-Length` and no body.
- **Single-RTT session bootstrap**: `listFiles(q = '')` in `server/src/app.ts` is shared by `GET /api/files` and `GET /api/session`, exposing `shelf: FileListing` on `SessionInfo` while keeping `FileListing` unchanged for CLI contract compatibility (`cli/test/contract.typecheck.ts`).

## Changes

- `server/src/static.ts`: Added `/manifest.webmanifest` route and MIME type, tiered `cachePolicy()`, RFC 9110 `negotiateEncoding()`, `matchesEtag()` (`*`, comma-separated lists, optional `W/` prefix), bounded 64-entry `loadAsset()` cache with Node `node:zlib` Brotli/Gzip and SHA-256 ETags, `304` handling, and matching `HEAD` headers.
- `server/src/contract.ts`: Exported `SessionInfo` with `shelf: FileListing`.
- `server/src/app.ts`: Extracted `listFiles(q = ''): FileListing` shared by `GET /api/files` and `GET /api/session`; included `shelf` in `GET /api/session` 200 JSON.
- `server/test/static.test.ts`: Added `rawRequest` (`node:http`) tests for `/manifest.webmanifest`, `immutable`/`no-cache`/`max-age=86400` policies, strong ETags, `304` (exact, `W/`, comma list, `*`, `HEAD`, mtime/content invalidation, cross-encoding mismatch), `br`/`gzip`/`q=0`/weight/identity negotiation, non-compression of `.woff2`/`.png`/`.ico`, and strict `no-store` + uncompressed assertions across 404/405/symlink/API/download routes.
- `server/test/auth.test.ts`: Added test confirming `GET /api/session` returns `shelf` matching `GET /api/files` for the authenticated owner and returns 401 with no `shelf` when unauthenticated.
- `server/README.md`: Updated static asset caching/manifest summary and `GET /api/session` response shape.

## Verification

All checks were run from the repository root via `"$HOME/.local/share/kook/scripts/remote-run.sh"` (formatting run locally first with Prettier):

1. TDD RED check (before production edits):
   - `"$HOME/.local/share/kook/scripts/remote-run.sh" server/node_modules/.bin/tsx --test server/test/static.test.ts server/test/auth.test.ts`
   - Result: 8 passed, 2 failed as expected (`session.shelf` was `undefined`; `GET /manifest.webmanifest` returned 404).
2. Local formatting:
   - `npx prettier --write server/src/static.ts server/src/contract.ts server/src/app.ts server/test/static.test.ts server/test/auth.test.ts`
   - Result: exit 0.
3. Full server + contract + acceptance verification (after production edits):
   - `"$HOME/.local/share/kook/scripts/remote-run.sh" sh -c 'npm run lint:comments && npx prettier --check server/src/static.ts server/src/contract.ts server/src/app.ts server/test/static.test.ts server/test/auth.test.ts && npm test --prefix server && npm run test:acceptance && npm run typecheck --prefix server && npm run typecheck --prefix cli && npm run build --prefix server'`
   - Results:
     - `npm run lint:comments`: pass (8/8 tests, 0 comment violations).
     - `npx prettier --check ...`: pass.
     - `npm test --prefix server`: pass (97/97 tests).
     - `npm run test:acceptance`: pass (2 suites / 11 tests).
     - `npm run typecheck --prefix server`: pass.
     - `npm run typecheck --prefix cli`: pass (`cli/test/contract.typecheck.ts` green).
     - `npm run build --prefix server`: pass.

Not exercised in this stage: `web/` unit tests, `web/` build, browser benchmarks, and full repo `npm run check` (owned by Stage 318 and coordinator integration).

## Findings and limitations

- No failures or blockers.
- Because `web/` was intentionally untouched in Stage 317, the dashboard does not yet consume `session.shelf` or ship `web/public/manifest.webmanifest` until Stage 318 completes.

## Handoff

Ready for Stage 318 (`web/`) and coordinator integration/review (Stage 319). Working tree changes are uncommitted and restricted to `server/` and `docs/stages/317-server-boot-optimization.md`.
