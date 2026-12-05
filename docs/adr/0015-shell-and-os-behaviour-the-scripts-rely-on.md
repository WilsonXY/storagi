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
- **Agent names** (`server/src/agents.ts`, `Agents.start`). The owner approves a pairing by reading the name, so control, format (`Cf`, which includes bidi overrides), surrogate and line or paragraph separator characters (`Zl`, `Zp`) are refused: they could disguise the name in the confirm box.

## Evidence

Stages 39-74, the auto-deploy stages, stage 134 (pre-commit hook), the agent stages, and the comment audit (stages 296 and 297).
