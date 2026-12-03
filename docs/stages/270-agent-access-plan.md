# 270: Agent access plan and contract

- Status: in progress
- Started: 2026-12-04 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `6384d821-0c9e-4e30-b5f2-e3076c8a5794`
- Agent/task: coordinator (this thread)
- Provider/model/effort: Anthropic / `claude-opus-5-5` / default, from the coordinator's own session environment
- Workspace/branch and starting commit: `t3/agentic-task-interface`, `41b78ee`
- Scope and acceptance criteria: let AI agents use the shelf through a command-line tool, with access the owner grants by typing a short pairing code into Settings. Server, Settings and CLI; no MCP server yet.

## Owner decisions (2026-12-04, this thread)

- Agents use a `storagi` CLI on the machine where the agent runs (for example a Windows desktop), talking to the deployed server over HTTPS. MCP is deferred.
- Access is granted by a device-style pairing flow: the CLI shows a short code, the owner types it into Settings. Nothing pops up by itself; the owner starts every step.
- Tokens use the prefix `stgi_`.
- Settings UI (owner sketch): a new card below the existing cards, after a divider. It reuses the `.set-row` card. Right side: a **Connect an agent** button. Bottom left: a **Connected ›** toggle that opens an attached list of agents (`name · last used …` with **Disconnect**). Pressing Connect an agent grows the card in place, greys the button out, and shows an **Enter code…** box with a tick button that reuses the Keep files and text save button's look and behaviour (faded until valid, spinner, green flash). Escape or pressing the greyed button again collapses it.
- After the tick, the existing Keep files confirm box (`confirm-pop`) is reused, anchored to the tick, showing the agent's name and requested access with Cancel / Approve. It only appears because the owner pressed the tick.
- Logbook: only `lastUsedAt` on the token. No activity table. Items an agent creates record the agent's name in a `source` column.
- Agents cannot delete anything and cannot change settings in this version.

## Stage plan

| Stage | Agent | Scope |
|---|---|---|
| 271 | Delegated (server) | Schema, pairing endpoints, bearer authentication, scopes, `source`, tests |
| 272 | Delegated (web) | Settings Agents card, confirm reuse, tests, UI proof |
| 273 | Delegated (CLI) | `cli/` package, tests against the real server, docs |
| 274+ | Coordinator | Integration, independent reviews, PR |

## Contract

### Storage (SQLite, same database)

- `agent_pairings(hash TEXT PRIMARY KEY, userCode TEXT UNIQUE NOT NULL, name TEXT NOT NULL, scopes TEXT NOT NULL, createdAt INTEGER NOT NULL, expiresAt INTEGER NOT NULL)`.
  `hash` is the SHA-256 of the token the agent received at start. A pairing lives 10 minutes. Expired rows are pruned. Approval moves the row into `agent_tokens` (revised in stage 274).
  At most 100 live pairings are kept: a new start deletes the oldest ones to make room.
- `agent_tokens(hash TEXT PRIMARY KEY, id TEXT UNIQUE NOT NULL, name TEXT NOT NULL, scopes TEXT NOT NULL, createdAt INTEGER NOT NULL, expiresAt INTEGER NOT NULL, lastUsedAt INTEGER)`.
  `hash` is the SHA-256 of the full token. Tokens live 30 days. Disconnect deletes the row; expired rows are pruned.
- `files.source TEXT` and `texts.source TEXT`, added with `ALTER TABLE … ADD COLUMN` only when missing. Null means the owner's browser; otherwise the agent's name at creation time (a copy, not a foreign key).
- Scopes are stored space-separated. Allowed values: `files:read files:write text:read text:write`. There is no delete or settings scope.

### Secrets and codes

- Token: `stgi_` + 43 base64url characters (32 random bytes). Generated at pairing start and returned to the CLI once, in that response; never stored in plain text. It opens nothing until the owner approves.
- User code: 8 characters from `BCDFGHJKLMNPQRSTVWXZ`, shown as `XXXX-XXXX`. Input is normalised by uppercasing and removing everything but those letters.

### Endpoints

All bodies are JSON with a small size limit; errors are `{error}` as elsewhere. Existing Host and cross-site checks still apply.

Public (no session; requests carrying a Storagi session cookie are rejected 400):

- `POST /api/agent/pairings` `{name, scopes?}`. `name` is 1–60 characters after trimming, without control characters; `scopes` defaults to all four. Returns 201 `{userCode, token, expiresAt, interval: 5}`. When 100 live pairings exist, the oldest are deleted to make room.
- `POST /api/agent/pairings/poll` `{token}`. Returns 200 `{agent: {id, name, scopes, expiresAt}}` while a live agent created in the last 10 minutes has that token (repeat polls may return 200 again during that time), 202 `{status: "pending"}` while a live pairing has it, and 404 otherwise. The token is never sent back.

Owner session (cookie + CSRF + same Origin, as today):

- `POST /api/agent/pairings/lookup` `{userCode}` returns 200 `{name, scopes, expiresAt}`, or 404.
- `POST /api/agent/pairings/approve` `{userCode}` returns 200 `{name, scopes}`, or 404. In one immediate transaction it checks the cap (409 when 20 live agents are already connected), creates the agent's `agent_tokens` row from the pairing's hash, name and scopes (30 days from approval) and deletes the pairing, so the agent is listed at once.
- `GET /api/agents` returns `{agents: [{id, name, scopes, createdAt, expiresAt, lastUsedAt}]}`, newest first, ISO timestamps, live tokens only.
- `DELETE /api/agents/:id` returns 204, or 404.

Bearer (`Authorization: Bearer stgi_…`):

- A request with both a bearer token and a session cookie gets 400. An unknown or expired token gets 401 with `WWW-Authenticate: Bearer`.
- No CSRF token is needed for bearer requests: browsers never attach them automatically.
- Allowed routes and the scope each needs:
  - `GET /api/files` and `GET /api/files/:id/download`: `files:read`
  - tus `POST`/`PATCH`/`HEAD`/`OPTIONS` on `/api/uploads`: `files:write`
  - `GET /api/texts`: `text:read`
  - `POST /api/texts`: `text:write`
- A missing scope, or any other route, gets 403. That includes deletes, tus termination, settings, session, logout, previews and the agent and pairing management routes.
- `lastUsedAt` is updated when it is null or more than 60 seconds old.
- Files and texts created with a bearer token record the agent's name in `source`. `GET /api/files` entries and text entries gain `source: string | null`.

### CLI

- Package `cli/` with a `storagi` command for Node 22 on Linux and Windows.
- Configuration: `$XDG_CONFIG_HOME/storagi/config.json` (default `~/.config`), or `%APPDATA%\storagi\config.json` on Windows, holding `{url, token}`, written with mode 0600. `STORAGI_URL` and `STORAGI_TOKEN` override it.
- Commands: `login --url <origin> [--name <name>]`, `logout` (forget the local token), `status`, `ls [--query q]`, `push <file…>` (tus, resumable), `pull <id> [-o path]`, `text send <text|->`, `text ls`.
- `--json` on output commands. Exit codes: 0 ok, 1 error, 2 usage, 3 not connected (401).
