# 271: Agent access server

- Status: completed (uncommitted; the coordinator commits)
- Started / last updated / completed: 2026-12-04 01:13 / 2026-12-04 03:10 / 2026-12-04 03:10 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `6384d821-0c9e-4e30-b5f2-e3076c8a5794`
- Agent/task/thread identifiers: delegated server agent, Claude Code session `b46c3cf2-08d1-422f-833f-523a1942360a`
- Provider/model/effort: Anthropic / `claude-opus-5-5` / high. Confirmed from this agent's own Claude Code session log (kept outside Git): every request records `"model":"claude-opus-5-5"` and `"output_config":{"effort":"high"}`.
- Workspace/branch and starting commit: `t3/agentic-task-interface`, `41b78ee`, shared checkout with the stage 272 web agent (this stage touched only `server/`, `docs/api-agreement.md` and this record).
- Scope and acceptance criteria: the server half of the [stage 270 contract](270-agent-access-plan.md): schema and migration, pairing endpoints, bearer authentication including the tus locker, scopes and rejections, `lastUsedAt` throttling, `source` recording and JSON, pruning, tests and API docs. Acceptance: new tests for every listed case pass; existing server tests, typecheck, build and HTTP acceptance still pass.

## Decisions

Where the contract left a detail open, the safest minimal option was taken:

- **Any `Authorization` header makes a request a bearer request.** A malformed value (including `Basic …` or a token without `Bearer `) is 401 with `WWW-Authenticate: Bearer`, never a fallback to the cookie. The scheme word is matched case-insensitively.
- **Order of checks** on `/api` and `/auth` paths: Host, then Origin/cross-site (unchanged), then cookie plus bearer → 400, then the public pairing routes, then token validity (401) before route/scope (403). A bearer token on the public pairing routes is 403 (they are not on the allowlist); a session cookie there is 400 per contract.
- **The 5-pairing cap counts every unexpired pairing**, approved or not, so the table stays bounded even if approved pairings are never collected.
- **The 20-agent cap counts live tokens plus approved pairings not yet collected**, so approving several codes before their agents poll cannot exceed 20.
- **Lookup and approve only match unapproved pairings.** A second approve of the same code is 404 rather than a silent repeat.
- **`scopes` in requests and responses is a JSON array**; storage stays space-separated. Responses list scopes in the fixed order `files:read files:write text:read text:write`. An empty array, unknown scope or a string is 400.
- **Name validation** rejects Unicode `Cc`, `Cf`, `Cs`, `Zl` and `Zp` characters, so bidi overrides and zero-width or line-separator characters cannot disguise the name in the owner's confirm box. Length is counted in code points after trimming. Emoji built with zero-width joiners are therefore refused.
- **Download `HEAD` is refused for agents.** The contract lists `GET` only.
- **`source` for tus uploads** is set by a new tus `onUploadCreate` hook from the request's own credentials, and any client-supplied `source` metadata is dropped (also for the owner). `Transfers.create` copies `metadata.source` into the reservation. The hook re-resolves the token, so a token revoked in between gets 401.
- **`lastUsedAt`** is updated by one conditional `UPDATE … WHERE lastUsedAt IS NULL OR lastUsedAt < now − 60 s` on each successful token check, including the re-checks.
- Pairing bodies use the existing JSON reader (renamed `readJSON`, now taking a size limit and a label; the Text messages are unchanged) with a 4 KiB limit and the same 415/413/400 handling.
- `hash` and `random` are now exported from `server/src/auth.ts` and reused; no new dependencies.

## Changes

- `server/src/storage.ts`: `agent_pairings` and `agent_tokens` tables; `source TEXT` added to `files` and `texts` with `ALTER TABLE` only when `PRAGMA table_info` lacks it (fresh databases go through the same path). Inserts now name their columns. `addText` and `reserve` take an optional `source`; `FileRow` and `TextRow` gain `source`.
- `server/src/agents.ts` (new): the `Agents` class: `start`, `poll` (token created and pairing deleted in one immediate transaction), `lookup`, `approve`, `list`, `disconnect`, `verify` (with throttled `lastUsedAt`) and `prune`.
- `server/src/app.ts`: `agentScope()` allowlist; `principal()` re-check (agent for bearer, owner session otherwise) used by the tus locker on every lock, the text POST after its body read, and the file lock; the bearer/session guard; the six agent and pairing routes; `source` in `/api/files` entries (Text entries get it from the row); `agents.prune()` in the minute cleanup; `WWW-Authenticate: Bearer` on every 401 to a bearer request. The tus error branch now throws an `HttpError` instead of writing JSON directly, so it shares that header logic (the response body and status are unchanged).
- `server/src/transfers.ts`: reservations record the server-set `source`.
- `server/src/auth.ts`: exports `hash` and `random`.
- `server/test/agents.test.ts` (new): 10 tests.
- `server/README.md` and `docs/api-agreement.md`: the new endpoints, shapes, errors and `source`.

No commits were made by this stage.

## Verification

Test-driven: `server/test/agents.test.ts` was written first and run before any implementation: 10 tests, 0 pass, 10 fail.

Commands actually run (tests, typecheck and builds through the owner's remote runner script from the repository root or `server/`; Prettier locally after a root `npm ci` that installs only Prettier):

| Command | Result |
|---|---|
| `remote-run.sh npm run setup` | exit 0 |
| `remote-run.sh node_modules/.bin/tsx --test test/agents.test.ts` (in `server/`, before implementation) | 10 tests, 0 pass, 10 fail |
| same, after implementation | 10 tests, 10 pass, 0 fail |
| `npx prettier --write` on the changed server files | done |
| `remote-run.sh npm test --prefix server` | 69 tests, 69 pass, 0 fail |
| `remote-run.sh npm run typecheck --prefix server` | exit 0 (first run found one type error in the new test, fixed) |
| `remote-run.sh npm run typecheck` (server and web, including the parallel web agent's work at that moment) | exit 0 |
| `remote-run.sh npm run test:acceptance` | 11 tests, 11 pass, 0 fail |
| `remote-run.sh npm run build --prefix server` | exit 0 |
| `remote-run.sh npx prettier --check server/src server/test` | all files formatted |

The new tests cover: the full pairing flow (start, pending poll, owner lookup with a lowercased, spaced code, approve, one-time token issue, second poll 404, token and device secret stored only hashed, list, `lastUsedAt`, disconnect, disconnected token 401 with `WWW-Authenticate`); owner-only steps refusing no session (401) and missing CSRF (403); name, scope, content type, size and cross-site validation and the session-cookie 400 on public routes; expired pairings (poll, lookup and approve 404, pruned by cleanup); the 429 cap and its recovery after expiry; the 409 cap with an expired token not counted; bearer tus `OPTIONS`/`POST`/`PATCH`/`HEAD`, list, download, text read and send without CSRF or Origin; 403 for file delete, tus `DELETE`, text delete, preview, download `HEAD`, settings, session, logout, agent list and disconnect, all four pairing routes and an unknown route, with nothing changed afterwards; cross-site and foreign-Origin bearer requests 403; a token missing scopes; cookie plus bearer 400 on three routes; four kinds of bad token 401; a disconnect while a PATCH waits for the tus lock (lock re-check, 401 with the header, upload left incomplete); an expired token 401 and pruned; `lastUsedAt` unchanged at exactly 60 s and updated after; `source` on files and texts for agent and owner, including a spoofed tus `source` from both; and migration of an old database without `source` (rows keep null, reopening is idempotent, new rows store the name).

Not exercised: the web Settings card (stage 272) and the CLI (stage 273); `npm run check` as a whole (its parts above were run separately except `test:deploy` and the web tests and build, which this stage did not touch).

## Findings and limitations

- Contract consequence: because pairing start is public and capped at five live pairings, anyone who can reach the server can keep five pairings alive and block the owner from pairing until they stop (each lasts ten minutes). Nothing is exposed and no access is granted; it is availability only. A per-address limit would need trusted client addresses behind Funnel, which the contract does not cover.
- Poll has no `slow_down` enforcement; `interval: 5` is advisory, as in the contract.
- Agent names are a copy in `source`; renaming is not possible and disconnecting an agent keeps the name on its items, as intended.
- The tus `HEAD` response's `Upload-Metadata` now includes the server-set `source` for agent uploads.

## Handoff

For the web stage (272) and CLI stage (273), exact shapes and codes (all errors are `{error: string}`; timestamps are ISO strings; scopes are arrays):

- `POST /api/agent/pairings` `{name, scopes?}` → 201 `{userCode: "XXXX-XXXX", deviceSecret, expiresAt, interval: 5}`; 400 invalid name/scopes/body; 400 with a session cookie; 403 with `Authorization`; 413 body over 4 KiB; 415 non-JSON content type; 429 five live pairings.
- `POST /api/agent/pairings/poll` `{deviceSecret}` → 202 `{status: "pending"}`; 200 `{token: "stgi_…", agent: {id, name, scopes, expiresAt}}` once; 404 unknown, expired or already collected; 400 missing `deviceSecret`.
- `POST /api/agent/pairings/lookup` `{userCode}` (owner, CSRF) → 200 `{name, scopes, expiresAt}`; 404.
- `POST /api/agent/pairings/approve` `{userCode}` (owner, CSRF) → 200 `{name, scopes}`; 404; 409 at 20 agents.
- `GET /api/agents` (owner) → 200 `{agents: [{id, name, scopes, createdAt, expiresAt, lastUsedAt: string | null}]}`, newest first.
- `DELETE /api/agents/:id` (owner, CSRF) → 204; 404.
- Bearer: 400 with a session cookie too; 401 plus `WWW-Authenticate: Bearer` for a bad, expired or disconnected token (the CLI's exit code 3); 403 for a missing scope or any route outside the allowlist. No CSRF header or Origin is needed; tus requests still need `Tus-Resumable: 1.0.0` and a `filename` metadata entry.
- `GET /api/files` entries and Text entries now carry `source: string | null`.

The coordinator commits this stage, runs the independent reviews and integrates it with stages 272 and 273.
