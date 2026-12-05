# 293: Architecture follow-up, shared contract

- Status: completed
- Started / completed: 2026-12-05 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `b29321d7-0508-4179-91fb-3ef4ac414560`, plan in [stage 280](280-architecture-plan.md) (row 6, interface default 6)
- Agent/task: delegated implementer, Claude Code subagent `agent-a75ee5e4f68e0e96c` under session `615f4e60-dd31-4609-8f4b-27636be6bf14`
- Provider/model/effort: Claude `claude-opus-5-5`, effort high, from this agent's own log under `"$HOME/.claude/projects/"` (every assistant turn records `"model":"claude-opus-5-5"` and `"effort":"high"`)
- Workspace/branch and starting commit: `t3/arch-6-shared-contract` from `t3/arch-5-shelf-lifecycle` at `14d8127`
- Scope and acceptance criteria: one shared contract for the HTTP response shapes (Inbox files, Text, agents and pairing) and the constants written in several places (agent scopes, Hover preview kinds, retention choices), imported by the server, the dashboard and the CLI, without changing any package's build or pack layout: the server's `dist/src/main.js`, the dashboard's Vite bundle, and the CLI tarball the shelf serves. Where a package cannot import it, share the types only and add a test that fails on drift. Retire the hand-written mock server (`web/tests/vite.mock.config.ts`) if the two manual browser scripts can use the real server without a big rewrite or a heavier CI; otherwise delete only what is unused and record why the rest stays. No new dependency or workspace tooling. Behaviour unchanged; existing tests stay green; `npm run format:check` and `npm run check` pass.

## Decisions

### Where the contract lives: `server/src/contract.ts`

Each package compiles on its own, and only one of the three can import a file outside its folder:

| Package | How it builds                                                                                             | Can it import a file outside its folder?                                                                                                                                                                                                                                                                                                                                                          |
| ------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| server  | `tsc` with `rootDir: "."`, so `src/main.ts` lands at `dist/src/main.js` (systemd unit, `storagi-promote`) | No. A file from `../` would push `rootDir` up a level and move the output to `dist/server/src/main.js`.                                                                                                                                                                                                                                                                                           |
| web     | Vite bundles from `web/`; `tsc --noEmit` only type-checks                                                 | Yes. The bundle inlines it. The dev servers (`vite.config.ts`, `tests/vite.mock.config.ts`) restrict `server.fs.allow` to `web/`, so each now also allows that one file.                                                                                                                                                                                                                          |
| cli     | `tsc` with `rootDir: "src"` to `dist/storagi.js` (the `bin`); `npm pack` ships only `dist/`               | No, not even type-only. A type-only import still puts the file in the program, and `tsc` refuses any source file outside `rootDir` (checked on the box, below). Widening `rootDir` would move the `bin` to `dist/cli/src/storagi.js`, and a value import would also need the server file inside the tarball. A copy step (prebuild script) or a workspace would add machinery the task rules out. |

So the server owns the contract, as it owns the HTTP description in `server/README.md`: the file has no imports, so the dashboard and the CLI's test program can compile it with their own settings. The server compiles it to `dist/src/contract.js`; nothing else in `dist/src` moves.

### What it holds

- **Types:** `ShelfFile` (with `source`, which the dashboard's copy lacked), `FileListing` (`GET /api/files`), `TextItem` (with `source`), `PairingStart`, `PairedAgent` (poll), `PairingRequest` (lookup) and `ConnectedAgent` (`GET /api/agents`). Only shapes a client reads are listed; `/api/session` and the approve answer have one reader each, or none, and stay where they are.
- **Constants:** `SCOPES` with its `Scope` type (replacing the route table's local union, as [stage 289](289-arch-route-table.md) suggested), `RETENTION_DAYS`, `TEXT_LIMIT` (the 64 KiB Text limit was also written twice, server and Text shelf) and `previewKind(name)`, the image, video and text extension rule.
- `SCOPES` is a `readonly string[]` view of an `as const` tuple, so the existing `SCOPES.includes(someString)` checks compile unchanged while `Scope` is derived from the same four names.

### How each package uses it

- **Server.** `agents.ts` and `app.ts` import `SCOPES`, `Scope` and `previewKind`; `storage.ts` imports `RETENTION_DAYS` and `TEXT_LIMIT`. The server's answers are tied to the types: `Agents.start/poll/lookup/list` declare their return types, `textJSON` returns `TextItem`, and the `/api/files` body is checked with `satisfies FileListing`. The preview route uses `previewKind` and still 404s for anything but an image or video, so a text name keeps getting the same 404 as before (it got `undefined` from the old regexes).
- **Dashboard.** `dashboard.ts`, `text-shelf.ts`, `agents.ts` and `hover-preview.ts` import types and constants from `../../server/src/contract`. `hover-preview.ts` re-exports `previewKind` so its callers and test are unchanged. The Inbox's `Shelf` is `FileListing` with the policy and Text count optional, because they are unknown before the first listing. `access()` in `agents.ts` types its scope names as `Scope`, so a renamed scope fails the web typecheck. The retention picker stays static markup in `shelf.html` (generating it would change the page); a new test in `tests/retention-setting.test.ts` checks its options equal `RETENTION_DAYS`.
- **CLI.** `src/storagi.ts` names and exports its copies of `ShelfFile`, `TextItem`, `PairingStart` and `PairedAgent` (they were anonymous inline casts), and since review also `PairingApproved`, `TextListing` and the `files` part of `FileListing`. `test/contract.typecheck.ts` (compiled, never run) imports both sides as types and asserts each pair is exactly equal, so `npm run typecheck --prefix cli` (whose `tsconfig.test.json` already has `rootDir: ".."`) fails when they drift. The CLI uses no scope names, retention choices or preview kinds, so it has no constants to share.

### The mock server stays, typed against the contract

`web/tests/vite.mock.config.ts` is not retired. The two manual scripts depend on what only a fake can do:

- `scripts/acceptance-browser.mjs` uses `/__test/session`, `/__test/quota`, `/__test/failure`, `/__test/resume-auth`, `/__test/state` and `/__test/reset` to expire the session mid-resume, fill the budget, inject 410/5xx upload failures, inspect partial reservations and replay pause/resume against a PATCH slowed to 600 ms, over sample files that claim GiB sizes. The real `createApp` has none of these controls; adding them would mean test hooks in the server or rewriting most of the script's 620 lines.
- `scripts/acceptance-transfer-panel.mjs` needs only `/__test/reset` and uploads, and could run on the real server, but the mock would still be needed for the first script and the manual preview that `web/README.md` documents (including the `/__test/offline` control), so moving it alone removes nothing.

Nothing in the mock is unused: every `/__test/*` control is called by the script or documented for manual use, and the Agents routes serve Settings in the manual preview. Instead the mock now types its files as the contract's `ShelfFile` (they gain `source: null`), so its file shape can no longer drift silently, and `web/README.md` says which parts of the dashboard it cannot exercise (Text, Settings, re-encoded previews) and points to the real-service browser tests. CI is unchanged: neither script runs there.

## Changes

- `server/src/contract.ts` (new): the types and constants above.
- `server/src/agents.ts`, `server/src/app.ts`, `server/src/storage.ts`: import the contract; the local `Scope` union, the `SCOPES`, `RETENTION_DAYS` and `TEXT_LIMIT` definitions and the preview regexes are gone; return types and `satisfies` tie the answers to the types.
- `server/test/routes.test.ts`: imports `SCOPES` from the contract.
- `web/src/dashboard.ts`, `web/src/text-shelf.ts`, `web/src/agents.ts`, `web/src/hover-preview.ts`: local response types, the Text limit and `previewKind` replaced by contract imports.
- `web/vite.config.ts`, `web/tests/vite.mock.config.ts`: `server.fs.allow` also lists `../server/src/contract.ts`; the mock's file type is `ShelfFile`.
- `web/tests/retention-setting.test.ts`: the picker offers exactly `RETENTION_DAYS`.
- `cli/src/storagi.ts`: named, exported copies of the seven shapes it reads. `cli/test/contract.typecheck.ts` (new): the type-level drift check.
- `server/README.md`, `web/README.md`, `cli/README.md`: where the contract lives and how each package uses it; the mock's limits.

Commits: the `refactor` commit and the `docs(stages)` commit on `t3/arch-6-shared-contract`.

## Verification

- `npx --yes prettier@3.9.10 --write` on every changed TypeScript file, locally.
- Full `npm run setup && npm run format:check && npm run check` on the remote box via `remote-run.sh` (it ran there, not the local fallback), on the tree that was committed: exit 0. Format check clean; server 81/81, web 19 files and 224/224 tests (one new), cli 18/18 (one new), acceptance 11/11, deploy 154/154 (which packs the CLI into a release and checks the tarball); the three type checks and three builds passed.
- Server layout, after that build: `server/dist/src` holds `agents.js app.js auth.js config.js contract.js enroll.js main.js shelf.js static.js storage.js transfers.js`, so `dist/src/main.js` is where systemd and `storagi-promote` expect it, with `contract.js` beside it.
- CLI pack: `npm pack --dry-run` in `cli` lists `README.md`, `dist/storagi.js`, `package.json` and the 21 bundled dependencies, as before. A real `npm pack`, then `npm install -g --prefix <temp>` of the tarball: `storagi --version` printed `0.0.0-dev` (exit 0) and `storagi ls` with no login exited 3, "Not connected".
- Why the CLI cannot import the contract: a probe `cli/src/probe.ts` containing only `import type { ShelfFile } from "../../server/src/contract.js"` made `tsc --noEmit -p tsconfig.json` in `cli` fail with TS6059, "File … server/src/contract.ts is not under 'rootDir' … cli/src". The probe was removed.
- The first drift check (mutual assignability, since replaced) bit: on the box, making the CLI's `ShelfFile.source` optional made `npm run typecheck` in `cli` fail at `test/contract.test.ts` (TS2322, "Type 'true' is not assignable to type 'false'"). Reverted there.
- Dev servers: with `vite.config.ts` and with `tests/vite.mock.config.ts`, `/src/text-shelf.ts` and `/@fs/…/server/src/contract.ts` answered 200, while another server file (`/@fs/…/server/src/auth.ts`) still answered 403.
- Not run: the CI browser checks (`scripts/acceptance-*-browser.test.ts`) need a pinned Playwright Chromium and ffmpeg the box does not have; CI runs them on the PR. The manual mock scripts (`scripts/acceptance-browser.mjs`, `scripts/acceptance-transfer-panel.mjs`) were not run either; their mock changed only by `source: null` on each file and the extra allowed file.

- After review (coordinator, stage 294): the drift check was mutual assignability, which let an added optional field on either side through. It is now exact type equality in `cli/test/contract.typecheck.ts`, a compiled-only file (the runtime test asserted nothing), and adding an optional field to the CLI's `ShelfFile` copy fails the CLI typecheck. The `{agent}`, `{texts}` and `{agents}` envelopes are contract types the server `satisfies`, and the CLI's copies of the first two (plus the `files` part of the listing) are checked too. `RETENTION_DAYS` is read-only; the CLI's `text send` reads a `TextItem`; the mock lists agents with the contract's shape and `SCOPES`; the 413 message and the Text counter's "64 KiB" come from `TEXT_LIMIT`. The CLI now has 17 runtime tests again.

## Findings and limitations

- The CLI shares types by copy plus a compile-time check, not by import; a field added to the contract that the CLI does not read still has to be added to its copy (the check is exact both ways). That is the cost of keeping the tarball self-contained.
- `previewKind`'s text extensions now sit in a server file although the server never previews text; the rule is the dashboard's, kept beside the image and video kinds so all three are stated once.
- The mock still lacks `/api/texts`, `/api/settings`, `/preview`, `textCount` and `retentionDays`; filling them in would add a second implementation of exactly the parts that already have real-service browser tests.

## Handoff

PR 6 of the stack, based on `t3/arch-5-shelf-lifecycle`. Ready for the four-reviewer review. Nothing pushed.
