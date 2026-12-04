# 278: CLI served by the shelf, integration and review fixes

- Status: completed
- Started / completed: 2026-12-04 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `6384d821-0c9e-4e30-b5f2-e3076c8a5794`
- Agent/task: coordinator (this thread)
- Provider/model/effort: Anthropic / `claude-opus-5-5` / default, from the coordinator's own session environment
- Workspace/branch and starting commit: `t3/cli-self-update` at `1bc0ccd`
- Scope and acceptance criteria: check `storagi update` on Windows, then fix the round 1 review findings (stage 279) and re-verify.

## Windows check

On the owner's Windows desktop (Node 24; the npm on `PATH` in cmd and PowerShell is 11.12.1, and `update` runs the npm beside `node.exe`), in a temporary npm prefix and `APPDATA` under `%TEMP%` so the real global install and config were untouched:

- Packed the stage 277 CLI as 1.3.0 and 1.4.0. Served 1.4.0 at `/cli/storagi.tgz` from a loopback-only Node server on that machine.
- Installed 1.3.0, then ran `storagi update` through the `storagi.cmd` shim from cmd: exit 0, `--version` then printed `1.4.0`.
- Reinstalled 1.3.0 and ran `storagi update` through the `storagi.ps1` shim from PowerShell: exit 0, `1.4.0`; `--version --json` printed `{"version":"1.4.0"}`.
- npm replacing the running shim caused no error in either shell. The temporary folder was removed afterwards.

## Changes (review fixes)

- `scripts/deploy.sh`: packs the CLI only when the tag has `cli/`, so rolling back by deploying an older tag (all existing tags `v1.0.0`–`v1.1.0` predate the CLI) works again. The package bundles its dependencies (`bundleDependencies: ["tus-js-client"]` in `cli/package.json`; the lockfile gains the same list on its root entry and `inBundle` markers), so `npm pack` copies `tus-js-client` and its 20 runtime dependencies from the build's lockfile install into the package. Installing it fetches nothing from the registry, and the bundled code is covered by the release hash. A first attempt with `npm-shrinkwrap.json` (commit `a59d66f`) didn't work: round 2 showed that npm ignores a shrinkwrap inside a tarball installed by path or URL (below).
- `scripts/deploy.test.ts`: the fixture gains a tag `v0.9.0` from before the CLI (no `cli/`, a `verify-release.sh` that doesn't hash one); the main deploy test rolls back to it, and checks that the package contains the bundled `node_modules/tus-js-client`.
- `server/src/app.ts`: only a missing package file (`ENOENT`, or `ENOTDIR` when `cli` isn't a folder) is 404; other open errors are rethrown, and a non-file is 404 before any header is sent. The manifest tag regex stops at `\r`.
- `cli/src/storagi.ts` and the install docs: `npm install -g --allow-remote=all <url>`. npm 12 refuses a URL install without it (`EALLOWREMOTE`, round 3, OpenCode); npm 9–11 accept the flag.
- `cli/test/cli.test.ts`: a test that every runtime dependency is in `bundleDependencies`; the `update` test is skipped on Windows, where `update` runs the npm beside `node.exe` rather than the fake one on `PATH`.
- `cli/src/storagi.ts`: the shelf version is cleaned (control characters and whitespace removed) before it is compared, warned about or returned, and an empty result counts as no version. `STORAGI_TEST_NPM` is gone; the test puts a fake `npm` first on `PATH`.
- Docs: the CLI README notes the bundled dependencies and that Volta-style Node managers should run the install command themselves; `docs/system-service.md` describes the bundled dependencies and tags without a CLI; `server/README.md` the non-file 404.

Commits: `a59d66f`, `defb7f9`, `9bf9608`, `6733df2` (round 1 fixes), then `421480f` and `a718004` (round 2 fixes), then the round 3 fixes after them.

## Verification

- Shrinkwrap, disproved: a test package depending on `ms@^2.0.0` with `ms` 2.0.0 locked and shrinkwrapped installed `ms` 2.1.3 from both a local tarball and a loopback URL (npm 9.2.0; Antigravity saw the same on npm 10.9.9). The earlier check here, where all 21 versions matched, passed only because the lockfile's versions are currently the newest.
- Bundling, confirmed: the same package with `ms` 2.0.0 bundled installed 2.0.0 from a loopback URL. A release-style CLI package (real `cli/`, `npm ci`, version set, packed) holds 203 files including 21 bundled runtime packages and no dev dependencies (604 KB); `npm install -g` from a loopback URL added 1 package with no registry fetches, and `storagi --version` printed `1.4.0`.
- Windows again, with the bundled packages and `npm_config_registry` pointed at a closed loopback port so any registry fetch would fail (npm 11.12.1 in that PowerShell session): installing 1.3.0 and `storagi update` through both shims to 1.4.0 worked, the bundled `tus-js-client` was 4.3.1, and `storagi ls` with no shelf exited 3 with the not-connected message.
- `server/test/release.test.ts` gains a CRLF `BUILD_MANIFEST` test (round 2 suggestion); server 75/75.
- npm 12, round 3: a plain package installed from a loopback URL failed with `EALLOWREMOTE` on npm 12.2.3 and worked with `--allow-remote=all`. The release-style CLI package then installed from a loopback URL with `--allow-remote=all` and `--registry` pointed at a closed port on npm 9.9.4, 10.9.9, 11.21.3 and 12.2.3, each printing `1.4.0`. On Windows (npm 11.12.1), the first install from the URL and `storagi update` with the flag moved 1.3.0 to 1.4.0.
- `remote-run.sh npm run check` at the final commit exited 0: server 75/75, web 16/16 files, CLI 17/17, acceptance 11/11, deploy 154/154, typecheck and build.
- `npx prettier@3.9.10 --check` clean; gitleaks 8.30.1 over `bcef65d..HEAD`: no leaks.
- Owner request after the PR: the Agents settings message is red (`var(--negative)`), since it only ever shows errors. The owner checked it in the synthetic preview and approved it; it had no independent review.

## Declined

- Using npm's reported tarball name instead of `storagi-cli-<version>.tgz` (OpenCode): the package name is fixed in the repository, and a rename would fail the deploy at build time, before production is touched.
- Tests for the spawn-error path and the pairing error statuses' header (OpenCode): the code paths are simple and were read by all three reviewers; a missing-npm test would need a `PATH` without npm but with node, which isn't portable across CI images.
- `status` reading the version twice (OpenCode): harmless, the warning is once per run.
- Allowing cross-site requests to the package route (Opus): kept stricter; npm sends no Origin or `Sec-Fetch-Site`.
- `--ignore-scripts` on `update` (Antigravity): with bundled dependencies nothing is fetched at install time, and none of the 21 bundled packages has an install script.

## Handoff

Reviews are in stage 279; the round 3 fixes were not re-reviewed, because round 3 is the last round. Next: the PR stacked on PR #50.
