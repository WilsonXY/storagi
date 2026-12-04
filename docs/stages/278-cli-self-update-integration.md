# 278: CLI served by the shelf, integration and review fixes

- Status: completed
- Started / completed: 2026-12-04 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `6384d821-0c9e-4e30-b5f2-e3076c8a5794`
- Agent/task: coordinator (this thread)
- Provider/model/effort: Anthropic / `claude-opus-5-5` / default, from the coordinator's own session environment
- Workspace/branch and starting commit: `t3/cli-self-update` at `1bc0ccd`
- Scope and acceptance criteria: check `storagi update` on Windows, then fix the round 1 review findings (stage 279) and re-verify.

## Windows check

On the owner's Windows desktop (Node 24, npm 12), in a temporary npm prefix and `APPDATA` under `%TEMP%` so the real global install and config were untouched:

- Packed the stage 277 CLI as 1.3.0 and 1.4.0. Served 1.4.0 at `/cli/storagi.tgz` from a loopback-only Node server on that machine.
- Installed 1.3.0, then ran `storagi update` through the `storagi.cmd` shim from cmd: exit 0, `--version` then printed `1.4.0`.
- Reinstalled 1.3.0 and ran `storagi update` through the `storagi.ps1` shim from PowerShell: exit 0, `1.4.0`; `--version --json` printed `{"version":"1.4.0"}`.
- npm replacing the running shim caused no error in either shell. The temporary folder was removed afterwards.

## Changes (review fixes)

- `scripts/deploy.sh`: packs the CLI only when the tag has `cli/`, so rolling back by deploying an older tag (all existing tags `v1.0.0`–`v1.1.0` predate the CLI) works again. Runs `npm shrinkwrap` before `npm pack`, and `cli/package.json` lists `npm-shrinkwrap.json` in `files`, because `npm pack` leaves it out otherwise; the package now pins its dependencies to the lockfile the release was tested with.
- `scripts/deploy.test.ts`: the fixture gains a tag `v0.9.0` from before the CLI (no `cli/`, a `verify-release.sh` that doesn't hash one); the main deploy test rolls back to it, and checks that the package contains `npm-shrinkwrap.json`. The shrinkwrap assertion failed before `files` listed the file.
- `server/src/app.ts`: only a missing package file (`ENOENT`) is 404; other open errors are rethrown, and a non-file is 404 before any header is sent. The manifest tag regex stops at `\r`.
- `cli/src/storagi.ts`: the shelf version is cleaned (control characters and whitespace removed) before it is compared, warned about or returned, and an empty result counts as no version. `STORAGI_TEST_NPM` is gone; the test puts a fake `npm` first on `PATH`.
- Docs: the CLI README notes the pinned dependencies and that Volta-style Node managers should run the install command themselves; `docs/system-service.md` describes the shrinkwrap and tags without a CLI; `server/README.md` the non-file 404.

Commits: `a59d66f`, `defb7f9`, `9bf9608`, `6733df2`.

## Verification

- Installed a release-style package (version set, shrinkwrapped, packed from the real `cli/`) into a temporary prefix with real npm: `storagi --version` printed `1.4.0`, and all 21 locked runtime dependencies were installed at exactly the lockfile's versions.
- `remote-run.sh npm run check` exited 0: server 74/74, web 16/16 files, CLI 16/16, acceptance 11/11, deploy 154/154, typecheck and build.
- `npx prettier@3.9.10 --check` clean; gitleaks 8.30.1 over `bcef65d..HEAD`: no leaks.

## Declined

- Using npm's reported tarball name instead of `storagi-cli-<version>.tgz` (OpenCode): the package name is fixed in the repository, and a rename would fail the deploy at build time, before production is touched.
- Tests for the spawn-error path and the pairing error statuses' header (OpenCode): the code paths are simple and were read by all three reviewers; a missing-npm test would need a `PATH` without npm but with node, which isn't portable across CI images.
- `status` reading the version twice (OpenCode): harmless, the warning is once per run.
- Allowing cross-site requests to the package route (Opus): kept stricter; npm sends no Origin or `Sec-Fetch-Site`.
- `--ignore-scripts` on `update` (Antigravity): the shrinkwrap already pins every dependency with its integrity hash.

## Handoff

Round 2 re-check of `6733df2` and later (stage 279), then the PR stacked on PR #50.
