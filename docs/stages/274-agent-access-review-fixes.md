# 274: Agent access review fixes

- Status: completed (uncommitted; the coordinator commits)
- Started / last updated / completed: 2026-12-04 03:15 / 2026-12-04 03:40 / 2026-12-04 03:40 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `6384d821-0c9e-4e30-b5f2-e3076c8a5794`
- Agent/task/thread identifiers: the stage 271 server agent, continued for these fixes (Claude Code session `b46c3cf2-08d1-422f-833f-523a1942360a`)
- Provider/model/effort: Anthropic / `claude-opus-5-5` / high, confirmed from this agent's own Claude Code session log (kept outside Git): requests record `"model":"claude-opus-5-5"` and `"output_config":{"effort":"high"}`.
- Workspace/branch and starting commit: `t3/agentic-task-interface`, `e993598`, shared checkout with a web agent editing `web/` (not touched here).
- Scope and acceptance criteria: the coordinator's review fixes. (1) Approve creates the agent at once, with the token issued at pairing start. (2) A full pairing table drops its oldest entries instead of answering 429. (3) CLI login uses the new shapes and saves only after a 200 poll. (4) CLI config is written atomically to a private temp file. (5) CLI `safeName` strips C1 controls and leading dots, and `pull` prints its target cleaned. Failing tests first; server and CLI tests, typecheck and `npm run check` pass; docs and the [270 contract](270-agent-access-plan.md) match.

## Decisions

All fixes were decided by the coordinator. Details chosen here:

- `poll` for an approved agent returns its live `agent_tokens` row (`id`, `name`, `scopes`, `expiresAt`) while the agent is younger than one pairing lifetime (10 minutes), then 404, so poll is not a lasting unrecorded token check; it does not update `lastUsedAt`, because polling is not bearer use. A disconnected or expired agent's token gets 404 from poll, like an unknown one.
- Lookup and approve match any live pairing by code. Approval deletes the pairing, so a second approve or lookup of the same code is 404.
- The cap of 100 counts every live pairing after pruning expired ones. When it is reached, the oldest by `createdAt` (then `rowid`) are deleted, enough to leave room for exactly one new row.
- `agent_pairings` was changed in its `CREATE TABLE` with no migration, as instructed. A development database created by the stage 271 build keeps its old `agent_pairings` table, and pairing fails there until that table is dropped. The schema was never deployed.
- CLI: a network error while polling still retries. With the local expiry check gone, only a server answer (200 or 404) ends the wait, so the coordinator added a local 15-minute limit measured with `performance.now()` (independent of the machine clock); hitting it prints a message covering both an unapproved code and an unreachable server. A failed config save after approval says so and tells the owner to disconnect that agent in Settings, because the agent is already live.
- CLI config: the temp file is `config.json.<12 hex>.tmp` beside the config, created with `{flag: 'wx', mode: 0o600}`, then renamed over `config.json`. It is removed if the write or rename fails. `rename` replaces a symlink at `config.json` instead of following it, which the new test checks.
- `safeName` turns a run of leading dots into a single `_` (`.envrc` → `_envrc`, `..npmrc` → `_npmrc`). It still strips trailing dots and spaces first, so `..` becomes `download` as before. The dead `.`/`..` comparisons were removed.
- `--json` output from `pull` is unchanged, because JSON already escapes control characters. Only the human-readable path goes through `clean()`.

## Changes

- `server/src/storage.ts`: `agent_pairings` now has `hash` (SHA-256 of the token) instead of `deviceHash`, and no `approvedAt`.
- `server/src/agents.ts`:
  - `start` generates the `stgi_` token, stores its hash and returns 201 `{userCode, token, expiresAt, interval: 5}`.
  - `MAX_PAIRINGS` is 100. The cap now evicts the oldest pairings, and the 429 path and its message are gone.
  - `poll({token})` returns 200 with the agent, 202 while pending, or 404 otherwise.
  - `approve` runs one immediate transaction: it checks the cap of 20 against live `agent_tokens` only, inserts the token row with the pairing's hash, name and scopes (30 days from approval), and deletes the pairing.
  - The "issue once" and "approved but uncollected" logic was removed.
- `server/src/app.ts`: the poll route answers `{agent}` with 200, or `{status: "pending"}` with 202.
- `server/test/agents.test.ts`: the pairing tests are rewritten for the new flow. They cover:
  - the token issued at start, and 401 on a bearer route before approval;
  - the agent listed immediately after approve, with the pairing gone;
  - repeat 200 polls without the token;
  - poll 404 after disconnect;
  - the `deviceSecret` body rejected with 400;
  - eviction of the oldest at 100 pairings;
  - the cap of 20 counting only live tokens.
- `cli/src/storagi.ts`:
  - Login uses `token` from start and polls with `{token}`, and saves the config only after a 200. The `Date.now() > expires` check is gone.
  - The config is written atomically (temp file, then rename).
  - `safeName` also replaces `\x80-\x9f` and leading dots.
  - `pull` prints `clean(target)`.
- `cli/test/cli.test.ts`:
  - The config is checked to be absent while pending, and the folder holds only `config.json` after login.
  - New test: a symlinked config is replaced, never written through.
  - Sanitize cases for `.envrc`, `..npmrc` and C1 controls, with no dotfiles created.
  - The printed `-o` target is cleaned of ESC and CSI.
- `server/README.md`, `docs/api-agreement.md`, `cli/README.md` and the contract section of `docs/stages/270-agent-access-plan.md`: the new start and poll shapes, approve behaviour and eviction; 429 and the device secret removed; the CLI config write and file name rules.

No commits were made by this stage.

## Verification

Tests were written first. Run before the implementation (server `test/agents.test.ts` and `npm test --prefix cli` on the remote box via `remote-run.sh`):

- Server agent tests: 2 pass, 8 fail. The 8 are the pairing and bearer tests that depend on the new start and poll shapes.
- CLI tests: 9 pass, 2 fail (the symlinked config test and the sanitize test).

After the implementation, with Prettier run locally on the changed files first:

| Command (via `remote-run.sh`, from the repository root) | Result |
|---|---|
| `npm test --prefix server` | 69 tests, 69 pass, 0 fail |
| `npm test --prefix cli` | 11 tests, 11 pass, 0 fail |
| `npm run typecheck` (server, web and cli) | exit 0 |
| `npm run check` | exit 0: server 69/69, web 207/207 (16 files), cli 11/11, acceptance 11/11, deploy 154/154 pass; typecheck and builds pass |
| `npx prettier --check` on `server/` and `cli/` sources and tests (local) | all formatted |

The web agent's work in progress in `web/` was part of the snapshot that `npm run check` tested.

## Findings and limitations

- **Pairing flood (remaining risk).** Start stays public. Evicting the oldest pairings means a flood can no longer block pairing outright with 429, but a steady flood of more than 100 starts within the owner's code's lifetime can still push the owner's pending code out before it is approved; the owner then sees 404 and the CLI gets 404 and exits. Behind Tailscale Funnel the server has no trustworthy per-client identity to rate-limit by. Nothing is granted by a flood: evicted or unapproved tokens open nothing.
- The token now leaves the server at pairing start, before approval, instead of after it. It is useless until the owner approves that exact code, and it is sent only over the HTTPS (or loopback) channel the CLI already requires.
- Declined by the coordinator, no change: `readJSON`'s `what` parameter. Shown not to hold, no change: `X-HTTP-Method-Override: DELETE` through tus (`@tus/server` 2.4.6 dispatches on `req.method` only).

## Handoff

For the web and integration stages:

- `POST /api/agent/pairings` → 201 `{userCode, token, expiresAt, interval: 5}`; there is no 429.
- `POST /api/agent/pairings/poll` `{token}` → 200 `{agent: {id, name, scopes, expiresAt}}` (repeatable), 202 `{status: "pending"}`, 404 otherwise; 400 without a string `token`.
- Approve → 200 `{name, scopes}`. The agent appears in `GET /api/agents` immediately; 409 at 20 live agents. Lookup, approve, list and disconnect shapes are unchanged, so the Settings card needs no change.
- Existing development databases from the stage 271 build need their `agent_pairings` table dropped (see Decisions).
