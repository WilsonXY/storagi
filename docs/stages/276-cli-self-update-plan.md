# 276: CLI served by the shelf, plan and contract

- Status: in progress
- Started: 2026-12-04 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `6384d821-0c9e-4e30-b5f2-e3076c8a5794`
- Agent/task: coordinator (this thread)
- Provider/model/effort: Anthropic / `claude-opus-5-5` / default, from the coordinator's own session environment
- Workspace/branch and starting commit: `t3/cli-self-update`, stacked on `t3/agentic-task-interface` (PR #50) at `bcef65d`
- Scope and acceptance criteria: an agent machine installs and updates the `storagi` CLI with one command against the shelf, with no Git clone or build. The CLI's version is the release tag, and the CLI warns when the shelf serves a different version.

## Owner decisions (2026-12-04, this thread)

- The shelf serves its own matching CLI package, the way self-hosted tools such as Concourse (`fly`) and Jenkins do. No public npm package.
- The CLI version is the release tag: `v1.4.0` of the shelf serves `storagi` 1.4.0.
- When the versions differ, the CLI still runs the command and warns on stderr, so `--json` output stays clean. `storagi update` reinstalls from the shelf.
- The package download needs no sign-in: the code is already public and the package holds no secrets.
- Stacked on PR #50; the owner reviews both together.

## Stage plan

| Stage | Agent | Scope |
|---|---|---|
| 277 | Delegated (server, deploy, CLI) | Everything in the contract below, tests, docs |
| 278+ | Coordinator | Integration, Windows check on `katte`, independent reviews, PR |

One delegated stage: the server route, the deploy step and the CLI change share one small contract and are tested together.

## Contract

### Release

- `scripts/deploy.sh`, after `npm run check`, sets `cli/package.json`'s version to the tag without the `v` (for example `npm pkg set version=1.4.0 --prefix cli`, or an equivalent that touches no Git state) and packs the built CLI to `cli/storagi.tgz` in the staging folder. It then removes `cli/node_modules` and anything else in `cli/` the release doesn't need. Only `cli/storagi.tgz` matters at run time.
- `scripts/verify-release.sh` includes `cli/storagi.tgz` in the content hash, so the start-time gate refuses a release whose package was changed.
- In the repository, `cli/package.json` keeps a development version (`0.0.0-dev` or similar) that no tag uses.

### Server

- `GET` and `HEAD` `/cli/storagi.tgz`: public (no session, no bearer, no CSRF), same Host and cross-site rules as other public routes. It streams `cli/storagi.tgz` from the release root with `Content-Type: application/gzip`, `Content-Length` and `Cache-Control: no-cache`. It returns 404 when the file is missing (development) and 405 for other methods. Nothing else under `/cli/` is served.
- The shelf's version comes from `TAG` in the release's `BUILD_MANIFEST` (the file `verify-release.sh` checks at start), without the `v`. With no manifest (development or tests), the shelf has no version. Tests may inject the release root or version.
- Responses to bearer-authenticated requests, including 401 and 403, carry `Storagi-Version: <version>` when the shelf has one. Pairing start and poll responses carry it too, so `login` can warn. No other responses carry it.

### CLI

- `storagi --version` prints the CLI's own version. `--json` gives `{version}`.
- After any command that talked to the shelf, if the response carried `Storagi-Version` and it differs from the CLI's version, the CLI writes one line to stderr, for example `storagi: this shelf has storagi 1.4.0 (you have 1.3.0). Run: storagi update`. It doesn't change stdout or the exit code. It warns once per run.
- `storagi update` (works without a token, but needs a saved or `STORAGI_URL` URL) runs `npm install -g <url>/cli/storagi.tgz` and passes through npm's output and exit status. The URL is the validated origin the CLI already uses. It must work on Windows, where npm is `npm.cmd`, without passing untrusted text through a shell. `--json` isn't supported for `update`.
- `storagi status` also prints both versions when they differ, for example `connected to <url> (shelf 1.4.0, this CLI 1.3.0)`. Its `--json` gains `version` and `shelfVersion` (`null` when the shelf sent none).

### Docs

- `cli/README.md` and the root `README.md` Agents section: the install command becomes `npm install -g https://<shelf>/cli/storagi.tgz` (Node 22 or newer only). Installing from a checkout becomes the development path. Describe updating and the version warning.
- `docs/system-service.md` or the deploy docs: the release now includes `cli/storagi.tgz`, and it is hashed.
- `server/README.md` and `docs/api-agreement.md`: the new route and header.
