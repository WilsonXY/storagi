# Shell and OS behaviour the scripts and CLI rely on

Like [ADR 0014](0014-browser-behaviour-the-dashboard-relies-on.md), these are constraints the code depends on and that look like simplifications waiting to happen. They were comments until the comment audit.

- **`return 0` in `wait_for`** (`scripts/storagi-promote`). In bash 5.2 and earlier, a bare `return` during the EXIT trap (rollback) reuses the status from before the trap, so a successful wait would read as failed.
- **The poller lives inside `main`** (`scripts/storagi-autodeploy`). Bash reads a script as it runs; the poller updates its own clone, so the whole body is a function called on the last line and parsed before anything runs.
- **`&&` inside command substitution** (`scripts/verify-release.sh`, `content_hash`). `errexit` is off inside `$(...)`, so the pipeline is chained with `&&` and the caller checks the status. `scripts/deploy.test.ts` covers a failing `find`.
- **Pathspec modes** (`.githooks/pre-commit`). `git --literal-pathspecs commit` and similar pass their mode to the hook, and its patterns need the default, so the hook unsets the `GIT_*_PATHSPECS` variables.
- **Zombie processes in the deploy test shim** (`scripts/deploy.test.ts`, `fixture`). `kill -0` succeeds for a killed process nobody has reaped yet; orphans are reaped at once under a desktop user manager but can linger on CI, so the fake service counts as running only while `/proc/<pid>/stat` shows a `sleep` that is not a zombie (`Z`).
- **Netlink for the dedicated tailscaled** (`deploy/tailscaled-storagi.service`). `RestrictAddressFamilies` keeps `AF_NETLINK` so tailscaled can follow the host's network changes.
- **Windows config rename** (`cli/src/storagi.ts`, `login`). Antivirus or indexing can hold the new config file for a moment, so the rename over the old one retries briefly on `EPERM`, `EBUSY` or `EACCES`.
- **Windows `npm`** (`cli/src/storagi.ts`, `update`). `npm` is `npm.cmd` on Windows, which Node starts only through a shell, and the shell would parse the shelf URL; the CLI runs the `npm-cli.js` that ships with `node.exe` directly instead.
- **`chmod` after `writeFile` in CLI symlink test** (`cli/test/cli.test.ts`). `storagi-autodeploy.service` runs `npm run check` with `UMask=0077`, which masks a `writeFile` create mode down to `0o600`, so the test sets `0o644` with `chmod` after creating the file.
- **Deploy-host test time limits** (`web/vite.config.ts`, `server/test/waits.ts`, `server/test/interruption.test.ts`). Auto-deploy runs `npm run check` on a busy 4-core host, so Vitest uses `testTimeout: 20000`, the server tests' shared waits (`until`, `untilWritten` and `promptly`) allow 15 s for something that should happen, and the tus lock-drain test aborts at 20 s (before tus's 30 s acquire timeout) with a 15 s elapsed budget over tus's 3 s drain.

## Evidence

Stages 39-74, the auto-deploy stages, stage 134 (pre-commit hook), stages 295 and 326 (deploy-host test time limits), and the comment audit (stages 296 and 297).
