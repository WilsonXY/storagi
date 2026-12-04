# 277: CLI served by the shelf

- Status: completed
- Started / last updated / completed: 2026-12-04 11:45 / 2026-12-04 12:25 / 2026-12-04 12:25 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `6384d821-0c9e-4e30-b5f2-e3076c8a5794`
- Agent/task/thread identifiers: delegated implementation agent, Claude Code subagent `agent-a8610f97d271f3b7c` under session `b46c3cf2-08d1-422f-833f-523a1942360a`
- Provider/model/effort: Anthropic / `claude-opus-5-5` / high. Confirmed from this agent's own session log (kept outside Git): its metadata records `"model":"claude-opus-5-5"` and every request records `"output_config":{"effort":"high"}`.
- Workspace/branch and starting commit: `t3/cli-self-update`, stacked on `t3/agentic-task-interface`, starting at `bcef65d`
- Scope and acceptance criteria: everything in the [stage 276 contract](276-cli-self-update-plan.md): the public `/cli/storagi.tgz` route and the `Storagi-Version` header, packing and hashing the CLI in a release, the CLI's `--version`, mismatch warning, `status` versions and `storagi update`, tests for each, and the docs.

## Decisions

- **Version source.** The server reads `TAG=v…` from `<release root>/BUILD_MANIFEST` once at startup and drops the `v`; no file (development, tests) means no version. A read error other than "missing" fails startup, as `verify-release.sh` has already read the same file as the same user at `ExecStartPre`. The release root defaults to the folder above `server/` (`defaultReleaseDir` in `server/src/static.ts`); `createApp` takes `releaseDir` for tests, and the test fixture takes files to write there.
- **Package route.** Only the exact path `/cli/storagi.tgz` is handled; every other `/cli/…` path falls through to the dashboard shell, which already answers 404 (405 for non-GET). The route applies the same Origin and `Sec-Fetch-Site: cross-site` refusal (403) as the public pairing routes. The contract says "same Host and cross-site rules as other public routes", and the dashboard shell (also public) allows cross-site navigation; the stricter rule was chosen as the conservative reading. npm sends neither header, so installs are unaffected. A session cookie or token sent along is ignored.
- **Which responses carry `Storagi-Version`.** Any `/api` or `/auth` request with an `Authorization` header (including the 400 for cookie plus bearer, 401, 403 and cross-site 403), and `POST` to the pairing start and poll paths, whatever their status. The header is set before any check, so error responses carry it too. Invalid-Host 400s, the package route, owner and public responses never carry it.
- **CLI version.** Read at run time from the package's own `package.json` (`../package.json` from both `src/` under tsx and `dist/` when installed). The repository keeps `0.0.0-dev` (with the matching `package-lock.json` root entries), which no tag uses; `deploy.sh` sets the tag.
- **Warning.** Every response the CLI sees passes its `Storagi-Version` to one function that warns at most once per run, so `fetch` calls (including 401s, which still exit 3), login's pairing start and poll, and tus upload responses (`onAfterResponse`) all count. The shelf's value is stripped of control characters before printing. `status` prints its own two-version line in addition to the warning.
- **`storagi update` and Windows.** On Linux and macOS it spawns `npm` from `PATH` without a shell. On Windows `npm` is `npm.cmd`, which Node refuses to spawn without a shell, and a shell would parse the URL: `new URL()` keeps characters such as `&` in hostnames, which `cmd.exe` treats as a command separator. So on Windows the CLI runs `process.execPath` (node.exe) with `<folder of node.exe>\node_modules\npm\bin\npm-cli.js`, which is where the official installer, nvm-windows and fnm put the npm bundled with that node. Arguments then go to node.exe as an argv array, and no shell is involved. If that file is missing, it exits 1 and prints the `npm install -g …` command for the user to run. This runs the npm bundled with node, not a globally upgraded npm, which is enough for `install -g`. The `npm.cmd` shim does the same: it runs node with an `npm-cli.js`.
- **Test-only npm.** `STORAGI_TEST_NPM` names a script that `update` runs with node in place of npm, so tests run the real spawn, stdio pass-through and exit-status path without installing anything. It sits beside `STORAGI_TEST_POLL_MS` and is documented as test-only in the CLI README's development section, not in `--help`.
- **No URL for `update`** exits 3 with the usual "Not connected. Run: storagi login" message; `update --json` and extra arguments are usage errors (exit 2) before npm runs. An invalid saved or environment URL is a usage error, like the other commands.
- **Packing.** `deploy.sh` runs `npm pkg set version=<tag without v>` and `npm pack --pack-destination ..` in the staging `cli/`, removes `cli/` (including `node_modules`, sources and the lockfile), and recreates it holding only `storagi.tgz`. This happens after `npm prune` and before the native-binding check and the hash, and it touches only the staging copy, never the checkout's Git state.

## Changes

Commits `bdab9e8..69f7929` plus this record:

- `bdab9e8` feat(server): `server/src/app.ts` (route, header, `releaseDir` option, shared `PAIRING` list), `server/src/static.ts` (`defaultReleaseDir`), `server/test/fixtures.ts` (release files option; every fixture gets its own empty release root), new `server/test/release.test.ts` (4 tests).
- `faf536b` build(deploy): `scripts/deploy.sh` packs the CLI; `scripts/verify-release.sh` hashes `cli/storagi.tgz` and refuses a release without it; `scripts/deploy.test.ts` gives the fixture project a CLI package and checks the packed release.
- `5b776de` feat(cli): `cli/src/storagi.ts` (`--version`, warning, `status` versions, `update`), `cli/package.json` and `cli/package-lock.json` (`0.0.0-dev`), `cli/test/cli.test.ts` (4 new tests, 2 extended).
- `69f7929` docs: `README.md` (Agents), `cli/README.md` (install, update, warning, JSON, development path), `server/README.md`, `docs/api-agreement.md`, `docs/system-service.md`.

## Verification

All test runs were on the owner's remote build box through `remote-run.sh` (Node 22.23.3, npm 10.9.9), with `TMPDIR` under `$HOME/.cache/storagi/tmp`.

- Each new test was run first against the unchanged code and failed: server (2 of 4 failed, the other two assert absence), deploy (the main deploy test failed), CLI (5 of 16 failed).
- `server/test/release.test.ts`: the package is served without sign-in with `application/gzip`, the right `Content-Length`, `Cache-Control: no-cache` and the exact bytes; `HEAD` gives the headers and no body; `POST`, `PUT`, `DELETE`, `PATCH` and `OPTIONS` are 405; other `/cli/` paths are 404; cross-site and foreign-Origin requests are 403; without a package it is 404. `Storagi-Version: 1.4.0` is on pairing start (201), poll (202 and 200), bearer 200, 403 and 401, and absent on owner approve, owner `/api/files` and `/api/session`, unauthenticated `/api/files`, `/` and `/auth/login`, and everywhere when there is no `BUILD_MANIFEST`.
- `cli/test/cli.test.ts`: `--version` and `--version --json`; against a 1.4.0 shelf, `login --json`, `ls --json`, `push --json` (several tus requests), `status --json` and a rejected token each print exactly one warning line on stderr with stdout unchanged, and the rejected token still exits 3; `status` prints `Connected to <url> (shelf 1.4.0, this CLI 0.0.0-dev)` and `--json` adds `version` and `shelfVersion`; against an equal-version shelf and a shelf with no version nothing warns and `shelfVersion` is `null`; `update` runs the stand-in npm with `install -g https://shelf.example/cli/storagi.tgz` (from a URL with a path and query), passes stderr and exit status 7 through, works from a saved URL with no token, and exits 3 without a URL and 2 for `http://example.com`, `--json` and an extra argument.
- `scripts/deploy.test.ts` (main deploy test): the release's `cli/` holds only `storagi.tgz`; its `package/package.json` version is `1.1.0` and it contains `package/dist/storagi.js`; the clone's `cli/package.json` still says `0.0.0-dev`; `verify-release.sh` refuses a release whose `cli/storagi.tgz` was changed (`CONTENT_SHA256`) or removed (`missing cli/storagi.tgz`).
- End to end with real npm on the box: built the CLI, packed a copy as 1.4.0 (`package/dist/storagi.js`, `package/package.json`, `package/README.md`), served it at `/cli/storagi.tgz` from a loopback-only `python3 -m http.server`, and ran the built `node cli/dist/storagi.js update` with `STORAGI_URL` pointing there and `npm_config_prefix` set to a temporary folder. npm installed it (exit 0, "added 22 packages") and the installed `storagi --version` printed `1.4.0`; the development build printed `0.0.0-dev`. Against a closed port `update` exited 1, passing npm's status through.
- `npx prettier@3.9.10 --check "{server,web,cli,scripts}/**/*.{ts,js,mjs,css,html}"`: all files formatted.
- `remote-run.sh npm run check`: exit 0. Server 74/74, web 16/16 test files, CLI 16/16, acceptance 11/11, deploy and auto-deploy 154/154, all three typechecks and builds.
- Gitleaks 8.30.1: `gitleaks git --log-opts=bcef65d..HEAD --redact .` scanned the four code and docs commits, and `gitleaks dir --redact` scanned this record before it was committed: no leaks found. A search of the changed files for home paths found none.

Not exercised here: `storagi update` on Windows (the `npm-cli.js` path), which the coordinator will check on a real Windows machine; a real `scripts/deploy.sh` run on the host (only the test fixture ran it); the real service serving the package through Funnel.

## Findings and limitations

- The packed tarball has no lockfile, so `npm install -g` resolves `tus-js-client` 4.3.1 exactly but its own dependencies to the newest matching versions at install time. Bundling dependencies or shipping a shrinkwrap would pin them; the contract did not ask for it.
- On Windows, `storagi update` replaces the `storagi.cmd` shim that is running it. npm writes the same shim for the same package, so this should be harmless, but it is part of what the Windows check should watch for (and PowerShell's `storagi.ps1`).
- A CLI from a checkout reports `0.0.0-dev`, so it warns against every released shelf. That is intended: it is the development path.
- Old releases have no `cli/storagi.tgz`; a rollback to one serves 404 at `/cli/storagi.tgz` and sends `Storagi-Version` only if that release's server has this change.

## Handoff

The coordinator receives the four commits above plus this record on `t3/cli-self-update` (not pushed). Remaining for stage 278+: the Windows check of `storagi update` and the version warning on the owner's Windows machine, independent reviews, and the PR. The stage 276 plan file was untracked at handoff; the coordinator committed it afterwards (`1bc0ccd`). Review fixes are in stage 278.
