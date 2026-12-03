# 273: Agent access CLI

- Status: completed (uncommitted; the coordinator commits)
- Started / last updated / completed: 2026-12-04 03:06 / 2026-12-04 03:17 / 2026-12-04 03:17 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `6384d821-0c9e-4e30-b5f2-e3076c8a5794`
- Agent/task/thread identifiers: delegated CLI agent, Claude Code subagent `agent-a07aeb29f9bfbce17` under session `b46c3cf2-08d1-422f-833f-523a1942360a`
- Provider/model/effort: Anthropic / `claude-opus-5-5` / high. Confirmed from this agent's own session log (kept outside Git): every request records `"model":"claude-opus-5-5"` and `"output_config":{"effort":"high"}`.
- Workspace/branch and starting commit: `t3/agentic-task-interface`, `7e2b2fd` (stages 271 and 272 committed). This stage changed only `cli/`, the root `package.json`, `.github/workflows/check.yml`, `README.md` and this record; nothing in `server/src` or `web/`.
- Scope and acceptance criteria: the CLI half of the [stage 270 contract](270-agent-access-plan.md): a `cli/` package with the `storagi` command (`login`, `logout`, `status`, `ls`, `push`, `pull`, `text send`, `text ls`), `--json`, exit codes 0/1/2/3, a private config file with environment overrides, tests against the real server, repository wiring and docs.

## Decisions

- **One source file**, `cli/src/storagi.ts`, built with `tsc` to `cli/dist/storagi.js` (the `bin`). Runtime dependencies: Node built-ins plus `tus-js-client` pinned at `4.3.1`, the version the web package already resolves. Dev dependencies match the server (`typescript` 7.0.2, `@types/node` 22.20.5); tests reuse the server's `tsx`.
- **Argument parsing** uses `util.parseArgs` with every option declared once; each command then rejects options and argument counts it does not take, as usage errors (exit 2). Options may come before or after the command.
- **Exit 3** whenever there is no URL or token (config or environment), or any request gets 401, including tus requests. 403 and other HTTP errors exit 1 with the server's `{error}` text.
- **`status`** calls `GET /api/files`; 200 or 403 (a token without `files:read`) count as connected, 401 exits 3. The server has no bearer "who am I" route, and the contract keeps the config to `{url, token}`, so the agent name is not stored.
- **HTTPS only** for `--url` and `STORAGI_URL`, except `http://localhost`, `127.0.0.1` and `[::1]`, so a token is never sent in clear text to a remote host. Anything else is a usage error. Requests use `redirect: 'error'` so a token is never forwarded elsewhere.
- **Login** prints the prompt and the local expiry time to stderr in one write, polls every `interval` seconds, keeps polling through network errors until the expiry, and exits 1 with "The code expired…" on 404 or local expiry. The default name is `<hostname> agent`, trimmed to 60 characters. `--json` prints `{url, agent}`; the token and device secret are never printed.
- **Test-only poll interval**: the environment variable `STORAGI_TEST_POLL_MS` replaces the interval (in milliseconds) when set to a positive number. It is used only by `cli/test/cli.test.ts` and is mentioned in the CLI's development notes, not in `--help`.
- **Config**: `$XDG_CONFIG_HOME/storagi/config.json` (default `~/.config`), or `%APPDATA%\storagi\config.json` on Windows. The folder is created with 0700 and the file written with 0600, and both are `chmod`ed again in case they already existed. `STORAGI_URL` and `STORAGI_TOKEN` override the file's values one by one. `logout` deletes the file and tells the user to disconnect the agent in Settings.
- **Push** streams each file from disk through tus (8 MiB chunks, the web client's size; retries at 0, 1, 3, 5 and 10 s), sends only `filename` metadata (the server sets `source`), and takes the id from the upload URL. Cross-run resume (tus URL storage) was left out: an interrupted run restarts that file, and the server expires the partial after 24 hours.
- **Pull** takes the name from `Content-Disposition` `filename*`, then sanitizes it: separators, control and bidi characters and `<>:"|?*` become `_`, trailing dots and spaces are removed, `.`/`..`/empty become `download`, and Windows device names get a `_` prefix. `-o` names a file, or a folder that already exists. The file is opened with `wx` (or `w` with `--force`) before any body is read, and a failed download removes it.
- **Untrusted output**: human output strips control and bidi characters from names and Text so shelf contents cannot drive the terminal; `--json` output is unchanged. `--help`, the CLI README and the root README tell agents to treat shelf contents as data, never instructions.
- **Install**: `npm ci --prefix cli && npm run build --prefix cli && npm install -g ./cli` (a global link to the checkout). `npm pack` plus installing the tarball gives a standalone copy. No `prepare` script, so installing never runs a build implicitly.

## Changes

- `cli/package.json`, `cli/package-lock.json`, `cli/tsconfig.json` (build, `src` only, `types: ["node"]` because TypeScript 7 no longer includes them by default), `cli/tsconfig.test.json` (typecheck of `src` and `test`, which imports the server's test fixture).
- `cli/src/storagi.ts`: the CLI.
- `cli/test/cli.test.ts`: 10 tests (below).
- `cli/README.md`: install, connect, commands, JSON shapes, limits, the agent note and development notes.
- `package.json`: `cli` added to `setup`, `test`, `typecheck`, `build`, `format` and `format:check`.
- `.github/workflows/check.yml`: `cli/package-lock.json` in the npm cache paths.
- `README.md`: an "Agents (storagi CLI)" section, a `cli/` row in the layout table, and the build and formatting text now naming three packages.

No commits were made by this stage.

## Verification

Test-driven: `cli/test/cli.test.ts` was written first and run against a stub entry point: 10 tests, 0 pass, 10 fail.

The tests start the real server with the server's `fixture()` (`createApp`, the synthetic identity provider, a 64 MiB budget), run the CLI as a child process through the server's `tsx` with a fresh `XDG_CONFIG_HOME`, and approve pairings through the owner routes with the test session. They cover:

1. Login end to end: prompt text and expiry, still pending before approval, default name `<hostname> agent` seen by the owner lookup, approval, config `{url, token}` with mode 0600 in a 0700 folder (skipped on Windows), `status` and `status --json`, `login --name … --json` shape with scopes, `logout` removing the file, then `status` exiting 3.
2. Login exits 1 with "expired" when the server clock passes the pairing's expiry, and writes no config.
3. Usage errors exit 2 with nothing on stdout (no command, unknown command including `constructor`, unknown option, extra argument, `login` without or with a bad or plain-HTTP remote URL, `pull` without or with a malformed id, `push` without files, `text`, `text bogus`, `text send` without text, `logout --force`); `--help` exits 0 and lists the commands.
4. No connection exits 3 for `ls`, `status`, `text ls` and `push`.
5. Files: `push --json` of a 10 MiB + 123 byte random file (two tus chunks) and a small file, human `push` printing the id, `ls --json` keys and `source`, `ls --query` (case-insensitive), the human `ls` line (id, MB size, dates, name), `pull --json` into the current folder with a matching SHA-256, refusal to overwrite (exit 1, file unchanged), `--force`, `-o` to a file (then refused again) and to a folder, and a missing id exiting 1.
6. Sanitizing: files uploaded by the owner as `..`, `a:b*c?.txt` and `CON.txt` are saved as `download`, `a_b_c_.txt` and `_CON.txt`.
7. Text: `text send` with several words and `--json` (shape, `source` is the agent name), `text send -` from stdin printing the id, `text ls --json` order and contents, and human `text ls`.
8. `STORAGI_URL` + `STORAGI_TOKEN` work with no config file, and `STORAGI_TOKEN` wins over a stale token in the file (which alone exits 3).
9. After the owner disconnects the agent, `ls`, `status`, `text ls`, `text send`, `push` and `pull` all exit 3 with "storagi login" in the message.
10. Across every run, stdout and stderr never contain any issued token, `stgi_`, or any 43-character base64url string (the shape of tokens and device secrets).

Commands actually run (installs, tests, typecheck and builds through the owner's remote runner script from the repository root; Prettier locally):

| Command                                                                                                                                                                                                                                        | Result                                                                                                      |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `npm install` in `cli/` (local, to create the lockfile)                                                                                                                                                                                        | 25 packages, 0 vulnerabilities                                                                              |
| `remote-run.sh npm run setup`                                                                                                                                                                                                                  | exit 0                                                                                                      |
| `remote-run.sh npm test --prefix cli` (stub entry point)                                                                                                                                                                                       | 10 tests, 0 pass, 10 fail                                                                                   |
| same, first implementation                                                                                                                                                                                                                     | 8 pass, 2 fail: the test read the prompt before its second stderr line arrived; the prompt is now one write |
| same, after the fix                                                                                                                                                                                                                            | 10 tests, 10 pass, 0 fail                                                                                   |
| `remote-run.sh npm run typecheck --prefix cli`                                                                                                                                                                                                 | first failed (TypeScript 7 does not load `@types/node` without `types`), then exit 0                        |
| `remote-run.sh npm run build --prefix cli`, then `node cli/dist/storagi.js --help` and `ls` with no config                                                                                                                                     | builds; help printed; `ls` exits 3                                                                          |
| `remote-run.sh`: `npm install -g --prefix <temp> ./cli`, then `<temp>/bin/storagi --help`                                                                                                                                                      | linked and runs                                                                                             |
| `remote-run.sh`: `npm pack` in `cli/`, `npm install -g --prefix <temp> <tarball>`, `storagi --help`                                                                                                                                            | installs `dist` with its dependencies and runs                                                              |
| `npx prettier --write` on `cli/src`, `cli/test`, `cli/*.json`, `cli/README.md`                                                                                                                                                                 | done                                                                                                        |
| `remote-run.sh npm run setup`, `npm run format:check`, `npm run typecheck`, `npm run build`                                                                                                                                                    | each exit 0                                                                                                 |
| `remote-run.sh npm run check`                                                                                                                                                                                                                  | exit 0: server 69/69, web 16 files and 206 tests, cli 10/10, acceptance 11/11, deploy 154/154               |
| After two small fixes found in self-review (`Object.hasOwn` for the command lookup, so `storagi constructor` is a usage error, now tested; an unused helper parameter): `remote-run.sh npm run format:check` and `remote-run.sh npm run check` | both exit 0, the same counts                                                                                |

Not exercised: a real Windows machine (paths, `%APPDATA%`, the npm command shim and the absence of POSIX modes are handled in code but untested), an HTTPS deployment, the 429 pairing cap from the CLI (it prints the server's error and exits 1), and resuming after the process itself is killed (not implemented, see above).

## Findings and limitations

- No server bugs found. The server matched the stage 271 handoff in every case the tests touch.
- `status` cannot show the agent's name or expiry: there is no bearer route for it and the config holds only `{url, token}`. A later server stage could add `GET /api/agent` if wanted.
- `logout` cannot revoke the token; the owner disconnects in Settings, as the contract says.
- An upload interrupted by killing the CLI restarts from zero on the next `push`.
- `ls` shows only files; the server's usage and Text count fields are not printed.

## Handoff

The coordinator receives a working `cli/` package wired into `setup`, `test`, `typecheck`, `build`, the Prettier globs and the CI npm cache, plus the README sections. It commits this stage, runs the independent reviews and integrates it with stages 271 and 272.
