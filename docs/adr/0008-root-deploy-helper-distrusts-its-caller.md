# The root deploy helper treats its caller as hostile

`scripts/storagi-promote` runs as root through a passwordless sudo rule (`deploy/storagi-deploy.sudoers`) that the auto-deploy account may use. That account picks the release code, so the helper assumes the caller and the release are both hostile: release code only ever runs as the `storagi` account under systemd, root never runs it, never reads the staging directory with its own uid, never installs units or sudoers files, and writes only under `/opt/storagi` and `/var/backups/storagi`. [System service](../system-service.md) ("What the helper never does") and [auto-deploy](../auto-deploy.md) ("Threat model") describe the full procedure; this ADR records the reasons that only lived in code comments.

## Decision

- The sudoers rule names the helper without arguments because sudo-rs allows no wildcards inside arguments; the helper checks its one argument itself.
- The helper starts with `#!/bin/bash -p` and unsets every exported variable before `set -euo pipefail`, so nothing from the caller's environment reaches a child. The unset loop tolerates failures because `SHELLOPTS` is read-only.
- Installed paths are constants. Tests rewrite only those lines in a copy; no argument or variable can change them.
- The staging-path checks (canonical absolute path, owned by the caller, no `.`, `..`, `//` or symlinks) are a sanity check, not the security boundary: the copy reads the tree with the caller's uid, so a swapped tree reaches only what the caller could already read.
- Release code runs through `systemd-run` bounded by `RuntimeMaxSec`, not a `timeout` around `systemd-run`: killing `systemd-run` would leave the unit running and holding the pipe.
- The app's own config check runs inside `try`/`catch` and prints only `config.ts`'s message, because an uncaught error would print environment values. Its output is limited to a port, a host and the fixed database path before root uses it.
- The health probe passes `-q` as curl's first argument so root's `~/.curlrc` is never read, and sends the public origin as `Host`, because the app answers 400 to any other host.

## Evidence

Stages 39-74 (system service), the auto-deploy stages, and the comment audit (stage 297), which moved these reasons out of comments.
