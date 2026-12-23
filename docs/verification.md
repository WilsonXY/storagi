# Verification

What Storagi's checks cover, how to run them, and what they cannot show. Results of each run are in the [stage records](stages/README.md), not here, so this page does not go stale with test counts.

## Routine checks

Use Node 22.22+ and npm. On this host keep `TMPDIR` under the home directory, then run from the repository root:

```sh
mkdir -p "$HOME/.cache/storagi/tmp"
export TMPDIR="$HOME/.cache/storagi/tmp"
npm run setup
npm run format:check
npm run check
```

`npm run check` runs, in order and stopping at the first failure:

1. **Package tests** (`npm test`): the `server`, `web` and `cli` test suites. The server's preview tests need `ffmpeg` with `libwebp` and `libx264`; without it they are skipped locally, while CI installs it and fails if it is missing.
2. **Independent HTTP acceptance** (`npm run test:acceptance`): `scripts/acceptance-api.test.ts` and `scripts/acceptance-review-fixes.test.ts`, written apart from the server tests.
3. **Deploy-script tests** (`npm run test:deploy`): `scripts/deploy.test.ts` and `scripts/autodeploy.test.ts`.
4. **Type checks** (`npm run typecheck`) for `server`, `web` and `cli`.
5. **Production builds** (`npm run build`) for `server`, `web` and `cli`.

No separate lint is configured. The [development workflow](../README.md#formatting-and-secret-checks) adds `npm run format:check`, a staged Gitleaks check (`npm run secrets:check`) and full-history scanning (`npm run secrets:history`). Use the documented pinned binary and keep any findings outside Git.

The HTTP acceptance suites use isolated storage and a signed synthetic OIDC provider with the real verifier. They cover anonymous and forged requests to every endpoint, owner restriction, CSRF/Host/Origin boundaries, flooding, tampering, replay and expiry, quota, half-open upload takeover, restart integrity, ranges and validators, Unicode names, and deletion or expiry while a download still holds the file. They add no production authentication bypass.

## CI

[`.github/workflows/check.yml`](../.github/workflows/check.yml) runs on pull requests, pushes to `main`, weekly and on demand. It runs `npm run setup`, `npm run format:check`, `npm run secrets:history`, installs `ffmpeg`, runs `npm run check`, then installs a pinned Playwright Chromium and runs three browser checks against the real built dashboard and service with synthetic identities:

- `scripts/acceptance-text-browser.test.ts`: Text sent in one browser arrives in another.
- `scripts/acceptance-retention-browser.test.ts`: the shared Inbox/Text retention setting, its confirmation and Cancel/Escape, and a second browser seeing the saved policy.
- `scripts/acceptance-bulk-delete-browser.test.ts`: 300 pending file deletes all reach the server when the page reloads, closes, or closes just after the grace.

Locally these need the optional Playwright prerequisites described in `scripts/acceptance-browser.mjs` (or `PLAYWRIGHT_MODULE` and `CHROME_EXECUTABLE`), and a built dashboard (`npm run build --prefix web`). Run them with `server/node_modules/.bin/tsx --test <script>`.

## Optional manual checks

These are not part of `npm run check` or CI. Each script's header gives its exact command and prerequisites.

| Script                                            | What it shows                                                                                                                                                                              |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `scripts/acceptance-browser.mjs`                  | The [local demo](../web/README.md#local-demo) (`npm run test:preview --prefix web`), with the real service and sample files: sign-in, layouts at 1440/728/390 px, search, duplicates, upload pause/resume/hash, cancellation, quota and session-lock errors.       |
| `scripts/acceptance-service-browser.test.ts`      | Real built dashboard, tus, SQLite and filesystem: upload/download hashes, mobile deletion, revoked-session 401, hostile-Origin 403, resume at the same offset, and 404/410 fresh copies.   |
| `scripts/acceptance-transfer-panel.mjs`           | The Transfers panel and toolbar against the same demo.                                                                                                                                |
| `scripts/acceptance-large-file.ts`                | A generated 2 GiB + 1 byte upload streamed back with a matching SHA-256, resuming after a service restart at 1 GiB, then deletion to zero usage. Writes to `"$HOME/.cache/storagi/tmp"` and needs about 3.1 GiB free there (payload, 1 GiB reserve and overhead). |
| `scripts/acceptance-deployment.mjs` (`.test.mjs`) | Anonymous probes of a live private deployment, from the first rollout (stages 30–35); reads private local metadata and prints no hostnames.                                                |

The 403 in the real-service browser check is relayed by Playwright after the script asserts that the service itself returned it, because Chromium does not keep a direct `Origin` override. Screenshots and logs go to ignored `artifacts/` folders and are local evidence only.

## Evidence history

- Stages [04](stages/04-integration.md) and [05](stages/05-acceptance.md) hold the first baseline; [08](stages/08-backend-review-fixes.md), [09](stages/09-session-resume-fix.md) and [11](stages/11-fix-acceptance.md) the first review fixes, browser proof and the 2 GiB run; [12](stages/12-cleanup-timeout-fix.md), [15](stages/15-failure-path-fixes.md) and [16](stages/16-final-fix-integration.md) the failure-path fixes. Review [06](stages/06-review-round-1.md) failed and led to the first review fixes (08, 09, 11); reviews [10](stages/10-review-round-2.md), [13](stages/13-review-round-3.md), [14](stages/14-review-round-3-fallback.md) and [17](stages/17-final-fix-review.md) passed.
- Later features record their own checks and reviews in their stage records, for example adjustable retention ([172](stages/172-adjustable-expiry-implementation.md)), shared refresh ([256](stages/256-shared-refresh-verification.md)) and agent access ([275](stages/275-agent-access-reviews.md)).

Synthetic tests and reviews do not establish real Google, HTTPS, network or deployment behaviour; that evidence is below.

## Real-world behaviour

Confirmed by the owner:

- Real Google owner sign-in, rejection of a different Google account, and Inbox access from a browsing device with Tailscale disconnected ([stage 31](stages/31-funnel-rollout.md)).
- Inbox and session continuity after the service handoff, and a first live file transfer between devices, reported as working without measurements ([stage 42](stages/42-wan-transfer-acceptance.md)).
- Boot autostart, accepted on 2026-10-21 from the reviewed configuration; the owner waived a physical reboot test and reports that power and lid behaviour were already configured and working.

Verified by agents: graceful handoff and automatic crash recovery under the earlier user service ([stage 41](stages/41-service-activation.md)). [Stage 67](stages/67-system-account.md) replaced it with a sandboxed system service with the same restart settings; its live checks are the owner-run migration steps in the [system-service guide](system-service.md).

Not yet measured or observed:

- Representative ZIP/MP4 WAN throughput. The owner has reported only average downloads of about 1.6–1.7 MB/s, before the move to Storagi's own node ([stage 101](stages/101-tunnel-investigation.md)).
- Hashes and resume behaviour for large real files over the internet.
- Interruptions and backgrounding on physical Windows, Fedora and Android devices, and browser download recovery.
- An observed cold boot, or any agent test of power settings. Neither is a pending acceptance blocker.

Synthetic identities and phone-sized desktop screenshots do not establish these.
