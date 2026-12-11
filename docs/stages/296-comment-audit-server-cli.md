# 296: Comment audit, server and CLI

- Status: completed
- Started / completed: 2026-12-06 (Asia/Kuala_Lumpur)
- Coordinator thread: see [stage 295](295-comment-audit-plan.md)
- Agent/task: delegated area agent, Claude Code subagent `agent-a1b8bf817814dcbda` under the coordinator's session
- Provider/model/effort: Claude `claude-opus-5-5`, effort high, from this agent's own session log (every assistant turn records `"model":"claude-opus-5-5"` and `"effort":"high"`)
- Workspace/branch and starting commit: `t3/audit-delete-comments` from `main` at `8ae8e88`, shared with the three other area agents; nothing committed
- Scope and acceptance criteria: every comment in the tracked files under `server/` (including `server/.env.example`) and `cli/`, Markdown and JSON excluded, classified as Tautology, Stale, Excuse or Decision Record per the [plan](295-comment-audit-plan.md), and acted on: all deleted, Excuses drafted as issues, Decision Records copied here verbatim. Only comment lines and the blank lines they leave are removed; Prettier run on the changed TypeScript files.

## Decisions

- **Inventory.** The shared inventory listed 156 entries for this area, but it repeated three `server/.env.example` lines and missed three trailing comments (`cli/src/storagi.ts:262`, `server/src/agents.ts:117`, `server/src/app.ts:213`), because it collected trailing comment ranges only at node starts. A rescan with TypeScript 5.9's leading and trailing comment ranges at every node's start and end found 152 comments in TypeScript, plus 4 in `server/.env.example`: 156 comment lines, which group into 144 ledger rows. No JavaScript, shell or other comment-bearing files are in the area; `server/src/config.ts` and several test files have none.
- **Decision Record or Tautology when docs already say it.** A comment that meets the ADR bar stays a Decision Record even when a README or ADR already records it, so the coordinator sees each decision once; the "already recorded" column says where. A comment below the bar that a doc repeats is a Tautology.
- **"Why" comments below the ADR bar** (for example the CLI's 15-minute login give-up, `status` accepting 403, the lone-surrogate regex's `/u`) are classed Tautology: the code and its tests show the behaviour, and a future editor would not plausibly break a hidden constraint by changing them.
- **`server/.env.example`.** Nothing reads its text (`git grep` for `.env.example` finds only `.gitignore`), and it is not installed on the host byte for byte. Each of its four comments is already in [setup](../setup.md) (lines on the OAuth client, enrollment, `DATA_DIR` and loopback bind) and `server/README.md`, so all four are Tautology. The keys and example values stay.
- **`server/src/contract.ts` and `cli/test/contract.typecheck.ts`.** The header describing the shared contract is a Decision Record already recorded in `server/README.md` (HTTP API), `cli/README.md` (Development) and [stage 293](293-arch-shared-contract.md). The typecheck file's opening "not a runtime test" lines repeat `cli/README.md` word for word in substance, so they are Tautology; its "exact equality" line is a Decision Record (stage 293 records exact equality, but not that optional, readonly and `any` differences count).
- **Tests reading comment text.** None. `git grep` found no test or script that reads these files' text except `scripts/deploy.test.ts`, which compiles `server/src/config.ts` (no comments) and runs it.

## Changes

Comment deletions only, in 25 files: `cli/src/storagi.ts`, `cli/test/cli.test.ts`, `cli/test/contract.typecheck.ts`, `server/.env.example`, `server/src/{agents,app,auth,contract,enroll,main,shelf,static,storage,transfers}.ts`, and `server/test/{agents,auth,lifecycle,preview,release,routes,session-revocation,settings,shelf,texts}.test.ts` plus `server/test/fixtures.ts`. Seven trailing comments were cut from the end of their code lines; the other 149 comments were whole lines. One blank line went with the `server/src/contract.ts` header. Prettier reformatted nothing beyond the deletions. No code, test, README or doc changed. Not committed, as the brief requires.

## Verification

- `node_modules/.bin/prettier --write` on the 24 changed TypeScript files: completed with no further edits.
- Rescan of every tracked `.ts` file in the area after the edits: 0 comments left. `server/.env.example` has no `#` lines left.
- `git diff -U0 -- server cli`: every removed line is a comment, the one blank line, or one of the seven code lines whose trailing comment was cut (each re-added unchanged without the comment).
- `git diff --numstat -- server cli`: 7 insertions, 157 deletions, so 150 lines shed (149 comment lines and 1 blank line), and 7 lines shortened.
- Counts by ledger row (comment lines in brackets): Tautology 117 (121), Stale 1 (1), Excuse 4 (4), Decision Record 22 (30); Kept 0. Total 144 rows, 156 comment lines.
- Not run, per the brief (memory): `npm test`, typecheck and builds. The coordinator runs `npm run check` remotely. `node --check` and shell syntax checks do not apply (TypeScript and an env file only).

## Findings and limitations

- `server/test/session-revocation.test.ts:31` (Stale) named `readTextBody`; the body reader in `server/src/app.ts` is now `readJSON`.
- `server/src/enroll.ts:59` (Excuse): the comment says `oidc.allowInsecureRequests(config)` is what lets the loopback CLI use an HTTP callback. In openid-client 6 that call only lifts the HTTPS-only rule for requests the library makes (discovery, token endpoint, JWKS); it does not govern the `redirect_uri` or the callback URL. Google's endpoints are HTTPS and the test issuer uses `https://` URLs with a custom fetch, so the call looks unnecessary. Checked against openid-client's own typings in a sibling checkout's `node_modules` only; not exercised against real Google. Drafted as an issue below rather than changed.
- `server/src/app.ts:150` (Excuse): the preview concurrency counter `transcoding` is module state, shared by every `createApp` in a process. Classed Excuse because the comment's `ponytail:` marker and "one global cap" justify that shortcut; a coordinator could reasonably read it as a Decision Record about the number two instead (the cap of two is in `server/README.md`).
- `cli/src/storagi.ts:282` (Windows rename retry) is classed Decision Record (platform quirk) rather than Excuse; the retry with short sleeps is the usual answer to Windows file locks, not a shortcut with a better fix.
- Decision Records that no doc records yet: `cli/src/storagi.ts:282`, `server/src/agents.ts:45` (the reason), `server/src/app.ts:115-116`, `server/src/main.ts:29`, and `server/src/transfers.ts:34` (only partly). The rest are already recorded where the table below says.

## Handoff

The coordinator receives the ledger, 22 Decision Records (5 not yet recorded anywhere) grouped into proposed ADR themes, and 4 drafted issues to file. Nothing in the area was kept, so this area adds nothing to the ratchet baseline.

## Ledger

Line numbers are at `8ae8e88`.

| File                                     | Line    | Kind            | Reason                                                             |
| ---------------------------------------- | ------- | --------------- | ------------------------------------------------------------------ |
| `cli/src/storagi.ts`                     | 26-27   | Decision Record | CLI keeps contract copies; recorded in READMEs and stage 293       |
| `cli/src/storagi.ts`                     | 57      | Tautology       | type name and `Pick` check say it                                  |
| `cli/src/storagi.ts`                     | 129     | Tautology       | regex and call sites show control-character stripping              |
| `cli/src/storagi.ts`                     | 135     | Tautology       | cli/README.md Install explains the version                         |
| `cli/src/storagi.ts`                     | 140     | Tautology       | body shows it; cli/README.md Update describes the warning          |
| `cli/src/storagi.ts`                     | 160     | Tautology       | code shows it; cli/README.md Connect states it                     |
| `cli/src/storagi.ts`                     | 246     | Tautology       | variable name says it; cli/README.md Development states it         |
| `cli/src/storagi.ts`                     | 249     | Tautology       | monotonic 15-minute loop bound is visible in code                  |
| `cli/src/storagi.ts`                     | 262     | Tautology       | catch-continue and 404-break show it                               |
| `cli/src/storagi.ts`                     | 270-271 | Decision Record | atomic private config write; recorded in cli/README.md Connect     |
| `cli/src/storagi.ts`                     | 282     | Decision Record | Windows rename retry quirk; not recorded anywhere                  |
| `cli/src/storagi.ts`                     | 320     | Tautology       | function name `safeName` says it                                   |
| `cli/src/storagi.ts`                     | 325     | Decision Record | no-dotfile rule; recorded in cli/README.md Commands                |
| `cli/src/storagi.ts`                     | 430-431 | Decision Record | npm 12 `--allow-remote=all`; recorded in cli/README.md Install     |
| `cli/src/storagi.ts`                     | 443-444 | Decision Record | no cmd.exe on Windows; recorded in cli/README.md Update            |
| `cli/src/storagi.ts`                     | 521     | Tautology       | `ok: [200, 403]` shows it; status semantics only                   |
| `cli/test/cli.test.ts`                   | 46      | Tautology       | helper body shows it                                               |
| `cli/test/cli.test.ts`                   | 106     | Tautology       | helper body shows the pairing flow                                 |
| `cli/test/cli.test.ts`                   | 145     | Tautology       | the following assertions say it                                    |
| `cli/test/cli.test.ts`                   | 167     | Tautology       | readdir assertion says it; cli/README.md states it                 |
| `cli/test/cli.test.ts`                   | 176     | Tautology       | the following assertions say it                                    |
| `cli/test/cli.test.ts`                   | 185     | Tautology       | the following assertions say it                                    |
| `cli/test/cli.test.ts`                   | 232     | Tautology       | test name and setup say it                                         |
| `cli/test/cli.test.ts`                   | 372     | Tautology       | the following assertions say it                                    |
| `cli/test/cli.test.ts`                   | 398     | Tautology       | the following assertions say it                                    |
| `cli/test/cli.test.ts`                   | 448     | Tautology       | the following assertions say it                                    |
| `cli/test/cli.test.ts`                   | 505     | Tautology       | the following assertions say it                                    |
| `cli/test/cli.test.ts`                   | 565     | Tautology       | the following assertions say it                                    |
| `cli/test/cli.test.ts`                   | 586     | Tautology       | the following assertions say it                                    |
| `cli/test/cli.test.ts`                   | 620     | Tautology       | skip reason; cli/README.md Update documents Windows path           |
| `cli/test/cli.test.ts`                   | 624     | Tautology       | the fake npm script shows it                                       |
| `cli/test/cli.test.ts`                   | 651     | Tautology       | the following assertions say it                                    |
| `cli/test/cli.test.ts`                   | 660     | Tautology       | the following assertions say it                                    |
| `cli/test/cli.test.ts`                   | 685     | Tautology       | test name says it                                                  |
| `cli/test/contract.typecheck.ts`         | 1-2     | Tautology       | cli/README.md Development states it                                |
| `cli/test/contract.typecheck.ts`         | 6       | Decision Record | drift check must be exact; recorded in stage 293                   |
| `server/.env.example`                    | 1       | Tautology       | docs/setup.md and server/README.md state it                        |
| `server/.env.example`                    | 5       | Tautology       | docs/setup.md enrollment section states it                         |
| `server/.env.example`                    | 7       | Tautology       | docs/setup.md and server/README.md state it                        |
| `server/.env.example`                    | 9       | Tautology       | server/README.md and docs/setup.md state it                        |
| `server/src/agents.ts`                   | 12      | Tautology       | server/README.md Agent access API describes pairing                |
| `server/src/agents.ts`                   | 45      | Decision Record | name character ban protects approval box; reason unrecorded        |
| `server/src/agents.ts`                   | 70      | Decision Record | evict oldest pairing; recorded in server/README.md                 |
| `server/src/agents.ts`                   | 107     | Tautology       | return type and README poll entry say it                           |
| `server/src/agents.ts`                   | 117     | Decision Record | poll window limit; recorded in server/README.md                    |
| `server/src/agents.ts`                   | 170     | Tautology       | insert shows it; README approve entry states it                    |
| `server/src/agents.ts`                   | 215     | Tautology       | signature says it                                                  |
| `server/src/app.ts`                      | 33      | Tautology       | server/README.md Test injection documents `schedule`               |
| `server/src/app.ts`                      | 115-116 | Decision Record | ffmpeg fd 3 and whitelists; not recorded                           |
| `server/src/app.ts`                      | 150     | Excuse          | "ponytail" module-global preview counter                           |
| `server/src/app.ts`                      | 201-202 | Tautology       | union and README route table describe access kinds                 |
| `server/src/app.ts`                      | 211     | Tautology       | field name and type say it                                         |
| `server/src/app.ts`                      | 212     | Tautology       | `route.limit ?? 0` shows it                                        |
| `server/src/app.ts`                      | 213     | Tautology       | field name says it                                                 |
| `server/src/app.ts`                      | 219     | Tautology       | README states only sign-in navigations are cross-site              |
| `server/src/app.ts`                      | 220     | Tautology       | field name says it                                                 |
| `server/src/app.ts`                      | 223     | Tautology       | loop body shows it                                                 |
| `server/src/app.ts`                      | 245     | Tautology       | regex shows it; README CLI package states it                       |
| `server/src/app.ts`                      | 290     | Tautology       | body shows it; README states re-checks                             |
| `server/src/app.ts`                      | 338     | Decision Record | server-set `source`; recorded in server/README.md                  |
| `server/src/app.ts`                      | 381     | Tautology       | README CLI package section states it                               |
| `server/src/app.ts`                      | 461     | Tautology       | kind check shows it; README preview entry states it                |
| `server/src/app.ts`                      | 535     | Decision Record | open-inode pin; recorded in server/README.md and ADR 0003          |
| `server/src/app.ts`                      | 556     | Tautology       | README Test injection describes the route table                    |
| `server/src/app.ts`                      | 771     | Tautology       | server/README.md Text states the JSON-escaping cap                 |
| `server/src/app.ts`                      | 802     | Tautology       | `upload` and `stored` bodies show the checks                       |
| `server/src/app.ts`                      | 851     | Tautology       | README CLI package documents the header                            |
| `server/src/app.ts`                      | 869     | Decision Record | bearer skips CSRF only; recorded in server/README.md               |
| `server/src/app.ts`                      | 875     | Tautology       | else branch shows it                                               |
| `server/src/auth.ts`                     | 215     | Tautology       | host check shows it; README session entry states it                |
| `server/src/contract.ts`                 | 1-4     | Decision Record | import-free shared contract; recorded in READMEs and stage 293     |
| `server/src/contract.ts`                 | 14      | Tautology       | README and web test state it                                       |
| `server/src/contract.ts`                 | 16      | Tautology       | name and value say it                                              |
| `server/src/contract.ts`                 | 19      | Tautology       | function name and README preview entry say it                      |
| `server/src/contract.ts`                 | 32      | Tautology       | server/README.md and cli/README.md state it                        |
| `server/src/contract.ts`                 | 41      | Tautology       | route label; README HTTP API lists shapes                          |
| `server/src/contract.ts`                 | 50      | Tautology       | route label; README HTTP API lists shapes                          |
| `server/src/contract.ts`                 | 58      | Tautology       | route label; README HTTP API lists shapes                          |
| `server/src/contract.ts`                 | 60      | Tautology       | route label; README HTTP API lists shapes                          |
| `server/src/contract.ts`                 | 73      | Tautology       | route label; README HTTP API lists shapes                          |
| `server/src/contract.ts`                 | 75      | Tautology       | route label; README HTTP API lists shapes                          |
| `server/src/contract.ts`                 | 89      | Tautology       | route label; README HTTP API lists shapes                          |
| `server/src/enroll.ts`                   | 7       | Decision Record | enrollment never writes config; recorded in ADR 0005 and README    |
| `server/src/enroll.ts`                   | 59      | Excuse          | wrong rationale for disabling openid-client HTTPS check            |
| `server/src/main.ts`                     | 29      | Decision Record | startup error allowlist relies on secret-free messages; unrecorded |
| `server/src/shelf.ts`                    | 6-7     | Tautology       | server/README.md Test injection states it                          |
| `server/src/shelf.ts`                    | 14      | Tautology       | app.ts calls it before listening; README Persistence states it     |
| `server/src/shelf.ts`                    | 47-48   | Tautology       | server/README.md Persistence and lifecycle states it               |
| `server/src/static.ts`                   | 8       | Tautology       | the ternary shows it                                               |
| `server/src/static.ts`                   | 16      | Tautology       | README CLI package states it                                       |
| `server/src/storage.ts`                  | 7       | Tautology       | README Test injection and GLOSSARY Expiry state it                 |
| `server/src/storage.ts`                  | 11      | Tautology       | README Test injection names the SQL twin                           |
| `server/src/storage.ts`                  | 75      | Tautology       | README Agent access API states it                                  |
| `server/src/storage.ts`                  | 103     | Tautology       | README Text describes the ETag inputs                              |
| `server/src/storage.ts`                  | 118     | Tautology       | README states the rule; emoji tests guard `/u`                     |
| `server/src/transfers.ts`                | 34      | Decision Record | tus `expiration` extension left out; partly recorded               |
| `server/src/transfers.ts`                | 51      | Decision Record | server-set `source`; recorded in server/README.md                  |
| `server/src/transfers.ts`                | 68      | Decision Record | unlink before quota release; recorded in server/README.md          |
| `server/src/transfers.ts`                | 87      | Decision Record | fsync before completion; recorded in server/README.md              |
| `server/src/transfers.ts`                | 106     | Decision Record | shared tus MemoryLocker; recorded in README and ADR 0003           |
| `server/test/agents.test.ts`             | 101     | Tautology       | the following assertions say it                                    |
| `server/test/agents.test.ts`             | 108     | Tautology       | the following assertions say it                                    |
| `server/test/agents.test.ts`             | 157     | Tautology       | the following assertions say it                                    |
| `server/test/agents.test.ts`             | 181     | Tautology       | the following assertions say it                                    |
| `server/test/agents.test.ts`             | 194     | Tautology       | the following assertion says it                                    |
| `server/test/agents.test.ts`             | 372     | Tautology       | the inserted row shows it                                          |
| `server/test/agents.test.ts`             | 399     | Tautology       | the following assertions say it                                    |
| `server/test/agents.test.ts`             | 467     | Tautology       | the following assertions say it                                    |
| `server/test/agents.test.ts`             | 500     | Tautology       | the following assertions say it                                    |
| `server/test/agents.test.ts`             | 591     | Tautology       | the following steps say it                                         |
| `server/test/auth.test.ts`               | 90      | Tautology       | the following assertion says it                                    |
| `server/test/fixtures.ts`                | 10      | Tautology       | parameter name and README Test injection say it                    |
| `server/test/lifecycle.test.ts`          | 165     | Tautology       | session update shows what it isolates                              |
| `server/test/preview.test.ts`            | 9       | Tautology       | `!process.env.CI` condition shows it                               |
| `server/test/preview.test.ts`            | 14      | Tautology       | `-f lavfi` call shows it                                           |
| `server/test/preview.test.ts`            | 41      | Tautology       | assertion and README preview entry say it                          |
| `server/test/preview.test.ts`            | 58      | Excuse          | works around timing-sensitive parallel tests                       |
| `server/test/preview.test.ts`            | 81      | Tautology       | the 422 loop shows the fixture's purpose                           |
| `server/test/preview.test.ts`            | 110     | Tautology       | the playlist literal shows it                                      |
| `server/test/preview.test.ts`            | 136     | Tautology       | the stand-in script shows it                                       |
| `server/test/preview.test.ts`            | 155     | Excuse          | fixed 200 ms sleep instead of waiting for release                  |
| `server/test/release.test.ts`            | 42      | Tautology       | the following assertion says it                                    |
| `server/test/release.test.ts`            | 47      | Tautology       | the following assertions say it                                    |
| `server/test/release.test.ts`            | 72      | Tautology       | the fixture and assertion say it                                   |
| `server/test/release.test.ts`            | 112     | Tautology       | the following assertions say it                                    |
| `server/test/routes.test.ts`             | 10      | Tautology       | constant name says it                                              |
| `server/test/routes.test.ts`             | 24      | Tautology       | the list shows it                                                  |
| `server/test/routes.test.ts`             | 48      | Tautology       | the function body shows it                                         |
| `server/test/routes.test.ts`             | 88      | Tautology       | the following assertion says it                                    |
| `server/test/routes.test.ts`             | 126     | Tautology       | the following assertions say it                                    |
| `server/test/routes.test.ts`             | 183     | Tautology       | the following assertion says it                                    |
| `server/test/routes.test.ts`             | 253     | Tautology       | the loop over both headers shows it                                |
| `server/test/session-revocation.test.ts` | 17      | Tautology       | the listener code shows it                                         |
| `server/test/session-revocation.test.ts` | 25      | Tautology       | placement after `yield` shows it                                   |
| `server/test/session-revocation.test.ts` | 31      | Stale           | names `readTextBody`; the reader is now `readJSON`                 |
| `server/test/session-revocation.test.ts` | 62      | Tautology       | the split computation shows it                                     |
| `server/test/settings.test.ts`           | 224     | Tautology       | the following assertions say it                                    |
| `server/test/settings.test.ts`           | 389     | Tautology       | ADR 0004 states startup never rewrites deadlines                   |
| `server/test/settings.test.ts`           | 575     | Tautology       | the surrounding hook shows it                                      |
| `server/test/shelf.test.ts`              | 43      | Tautology       | helper body shows it                                               |
| `server/test/shelf.test.ts`              | 107     | Tautology       | the `utimes` call shows it                                         |
| `server/test/shelf.test.ts`              | 177     | Tautology       | the update under the lock shows it                                 |
| `server/test/texts.test.ts`              | 19      | Tautology       | helper body shows it                                               |
| `server/test/texts.test.ts`              | 195     | Tautology       | README Text states the escaping cap                                |

## Decision records

Proposed ADR themes: **A.** the shared HTTP contract and the CLI's copies; **B.** CLI handling of tokens and untrusted shelf data; **C.** CLI self-update through npm; **D.** agent pairing and bearer access; **E.** Hover preview transcoding sandbox; **F.** upload, storage and deletion ordering; **G.** owner enrollment and startup secrets.

### 1. `cli/src/storagi.ts`, the exported response types (`ShelfFile` to `FileListing`)

```ts
// The shelf's answers. The CLI is packed on its own, so these copy the server's
// server/src/contract.ts; test/contract.typecheck.ts fails the typecheck if they drift.
```

Theme A. Already recorded: `cli/README.md` (Development), `server/README.md` (HTTP API), [stage 293](293-arch-shared-contract.md).

### 2. `cli/test/contract.typecheck.ts`, type `Same`

```ts
// Exact equality: optional, extra, missing, readonly and `any` fields all count as drift.
```

Theme A. Partly recorded: stage 293 says each pair must be exactly equal; the list of what counts as drift is not recorded.

### 3. `server/src/contract.ts`, file header

```ts
// The HTTP contract the dashboard (web/) and the CLI (cli/) read: response shapes and shared constants.
// The server owns this file. web/ imports it directly (Vite bundles it); the CLI is packed alone, so it
// keeps copies of the shapes it reads, and cli/test/contract.typecheck.ts fails the typecheck when they drift.
// Keep it free of imports so every package can compile it. server/README.md documents each route.
```

Theme A. Already recorded: `server/README.md` (HTTP API: "It has no imports, so the dashboard compiles and bundles it directly"), `cli/README.md` (Development), stage 293 (why the server owns it and the CLI cannot import it).

### 4. `cli/src/storagi.ts`, `login`, saving the config

```ts
// A fresh private file renamed over the config: the token never sits in a looser file,
// an interrupted write cannot truncate the config, and a symlink there is replaced, not followed.
```

Theme B. Already recorded: `cli/README.md` (Connect).

### 5. `cli/src/storagi.ts`, `login`, the rename retry loop

```ts
// Windows antivirus or indexing can hold the file for a moment; retry briefly.
```

Theme B. Not recorded anywhere.

### 6. `cli/src/storagi.ts`, `safeName`

```ts
// no dotfiles such as .envrc or .npmrc
```

Theme B. Already recorded: `cli/README.md` (Commands: "turns leading dots into `_` (so it never creates dotfiles such as `.envrc`)").

### 7. `cli/src/storagi.ts`, `update`, the npm arguments

```ts
// npm install -g <origin>/cli/storagi.tgz, with npm's own output and exit status. npm 12 installs
// from a URL only with --allow-remote=all; older npm accepts the flag too.
```

Theme C. Already recorded: `cli/README.md` (Install and Update).

### 8. `cli/src/storagi.ts`, `update`, the Windows branch

```ts
// npm is npm.cmd here, which Node only starts through a shell. Run the npm that ships with
// this node.exe directly instead, so nothing is parsed by cmd.exe.
```

Theme C. Partly recorded: `cli/README.md` (Update) says it runs `npm-cli.js` with `node.exe` "so no shell is involved"; the reason (`npm.cmd` needs a shell, and a shell would parse the URL) is not.

### 9. `server/src/agents.ts`, `Agents.start`, the name check

```ts
// Cf/Zl/Zp cover bidi overrides and line separators, which could disguise the name in the confirm box.
```

Theme D. Partly recorded: `server/README.md` (Agent access API) states the rule; the reason (the owner approves by reading the name) is not.

### 10. `server/src/agents.ts`, `Agents.start`, full pairing table

```ts
// A full table drops its oldest pairings rather than refusing new ones.
```

Theme D. Already recorded: `server/README.md` (Agent access API: "a new start deletes the oldest to make room").

### 11. `server/src/agents.ts`, `Agents.poll`, the `createdAt` bound

```ts
// Only while pairing: afterwards poll must not become an unrecorded "is this token live?" check.
```

Theme D. Already recorded: `server/README.md` (Agent access API: "so poll can't later serve as an unrecorded token check").

### 12. `server/src/app.ts`, `createApp`, dispatcher's bearer branch in `handle`

```ts
// Bearer requests need no CSRF token (browsers never attach one) but only reach scoped routes.
```

Theme D. Already recorded: `server/README.md` (Agent access API, Bearer paragraph).

### 13. `server/src/app.ts`, `createApp`, tus `onUploadCreate`

```ts
// Only the server sets `source`: the agent's name, or nothing for the owner.
```

Theme D. Already recorded: `server/README.md` (Agent access API: "The server sets tus `source` metadata itself and drops any client-supplied value").

### 14. `server/src/transfers.ts`, `Transfers.create`

```ts
// `source` is set by the server's onUploadCreate hook, never by the client.
```

Theme D, same decision as 13. Already recorded there.

### 15. `server/src/app.ts`, `previewArgs` and `preview`

```ts
// Hover previews: ffmpeg re-encodes the stored file (passed as fd 3, so a file deleted meanwhile still reads) into a small copy.
// Only local file input and these demuxers are allowed, so a stored playlist cannot make ffmpeg read anything else.
```

Theme E. Not recorded: `server/README.md` describes the preview output, not the fd hand-off or the `-protocol_whitelist file` and `-format_whitelist` sandbox. `server/test/preview.test.ts` guards the playlist case.

### 16. `server/src/app.ts`, `stored`, the download branch

```ts
// Linux retains the immutable inode after unlink; the pin keeps its quota charged.
```

Theme F. Already recorded: `server/README.md` (Persistence and lifecycle) and [ADR 0003](../adr/0003-one-process-sqlite.md) (open-download pins).

### 17. `server/src/transfers.ts`, `Transfers` constructor, `extensions`

```ts
// Our policy is inactivity-based, not file-store's creation-date expiry.
```

Theme F. Partly recorded: `server/README.md` (24 hours without a PATCH write) and [ADR 0002](../adr/0002-tus-resumable-uploads.md) (the subclass adds expiry); that tus's own `expiration` extension is deliberately left out is not.

### 18. `server/src/transfers.ts`, `Transfers.remove`

```ts
// Disk deletion precedes quota release. A failed unlink retains its reservation.
```

Theme F. Already recorded: `server/README.md` (Persistence and lifecycle: "Deletion unlinks the path before removing metadata; failed deletion keeps its reservation").

### 19. `server/src/transfers.ts`, `Transfers.write`

```ts
// Persist completed data before metadata can advertise it as downloadable.
```

Theme F. Already recorded: `server/README.md` (Persistence and lifecycle: "Successful patches fsync data and publish completion before releasing the shared file lock").

### 20. `server/src/transfers.ts`, `FileLocks`

```ts
// One process shares tus's maintained lock and its cancellation/takeover semantics.
```

Theme F. Already recorded: `server/README.md` (Persistence and lifecycle: "share tus's maintained in-process MemoryLocker") and ADR 0003.

### 21. `server/src/enroll.ts`, `startEnrollment`

```ts
// Standalone local tool: it prints a verified subject; it never edits owner config.
```

Theme G. Already recorded: [ADR 0005](../adr/0005-owner-only-google-sign-in.md) and `server/README.md` (Owner setup).

### 22. `server/src/main.ts`, the startup `catch`

```ts
// Environment validation messages contain names, never configured secret values.
```

Theme G. Not recorded: the startup error allowlist (`Missing `, `Invalid `, `PUBLIC_ORIGIN `, `DATA_DIR `, `OWNER_GOOGLE_SUB `) prints `loadConfig`'s message verbatim, so every message in `server/src/config.ts` with one of those prefixes must never include a configured value.

## Excuses

Drafts for the coordinator to file; none filed.

### Issue 1: Preview concurrency cap is module-global state

**Body.** `server/src/app.ts` limits ffmpeg Hover previews with `let transcoding = 0` at module level, checked in `preview()` (`transcoding >= 2` answers 503). The counter lives outside `createApp`, so every app created in one process shares it: test files that build several fixtures share one cap, and a slot leaked by one app would block previews in another. The cap also counts a cancelled preview until its killed ffmpeg exits, which the comment accepted as the reason for allowing two.

Proposed fix: move the counter into `createApp` (or a small per-app limiter object) so each app owns its cap, keep the limit of two, and keep the test in `server/test/preview.test.ts` that checks failed and cancelled previews free their slot.

Deleted comment:

```ts
// ponytail: one global cap; two leaves room for a cancelled hover whose ffmpeg is still being killed.
```

### Issue 2: Enrollment disables openid-client's HTTPS-only check without needing to

**Body.** `server/src/enroll.ts`, `startEnrollment`, calls `oidc.allowInsecureRequests(config)` on the Google configuration. The deleted comment said this is what allows the loopback HTTP callback. In openid-client 6 that function (marked deprecated by the library "to make it stand out") only lifts the HTTPS requirement on requests the library itself sends, such as discovery, the token endpoint and JWKS; it plays no part in accepting an `http://127.0.0.1` `redirect_uri` or callback URL. Google's endpoints are HTTPS and the test issuer in `server/test/helpers.ts` uses `https://` URLs, so the call only weakens a safety check.

Proposed fix: remove the call, run `server/test/enroll.test.ts`, then have the owner confirm a real enrollment still completes (per `docs/setup.md`). If the real flow does fail without it, record why instead of the comment.

Deleted comment:

```ts
// Only this loopback CLI permits an HTTP callback. Google endpoints remain HTTPS.
```

### Issue 3: Preview tests are shaped around timing-sensitive tests in other files

**Body.** `server/test/preview.test.ts`, test "images become a small WebP, videos a short MP4, and other content fails cleanly", keeps to one fixture and small sources because, per the deleted comment, other server test files run alongside it "with tight timing". That makes test design in one file depend on CPU headroom left for others: any heavier test can make unrelated tests flaky.

Proposed fix: find the server tests whose pass depends on wall-clock timing under load (candidates: lock takeover and interruption tests that wait on tus's three-second drain, download idle timeouts) and drive them with injected clocks or events instead of real delays, or run them in a serial group. Then the preview test's sizing becomes an ordinary choice.

Deleted comment:

```ts
// One fixture and small sources keep CPU low, since other test files run alongside with tight timing.
```

### Issue 4: Preview cancellation test waits a fixed 200 ms

**Body.** `server/test/preview.test.ts`, test "at most two previews transcode at once, and failed or cancelled ones free their slot", sleeps 200 ms after aborting a request and assumes the server has killed the stand-in ffmpeg and freed its slot by then (an earlier 200 ms sleep before the abort has the same shape). On a loaded machine the slot may not be free yet and the next pair of requests gets a 503, a flaky failure.

Proposed fix: wait for the condition instead of a time, for example poll the preview route until it stops answering 503 (bounded by a timeout), or expose the active preview count to the test through the app object.

Deleted comment:

```ts
// The server kills the cancelled ffmpeg on disconnect; give it a moment to see the close.
```

## Kept

None.
