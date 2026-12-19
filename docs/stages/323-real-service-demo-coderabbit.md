# 323: Local demo on the real service, CodeRabbit findings

- Status: completed
- Started / completed: 2026-12-19 (Asia/Kuala_Lumpur)
- Coordinator thread: as in [stage 321](321-real-service-demo.md); the coordinator made the fixes
- Provider/model/effort: CodeRabbit, model not disclosed
- Workspace/branch and reviewed commit: `t3/real-server-preview`, `b0450ee`
- Scope and acceptance criteria: the owner asked for the CodeRabbit review on PR #79 to be handled; each valid finding is fixed and checked

## Findings and responses

| Finding | CodeRabbit severity | Response |
| --- | --- | --- |
| `npm test` fails after the install shown at the top of `web/README.md` | Major | Fixed: it now says `npm run setup` from the repository root |
| Stopping during startup leaves the data folder | Minor | Fixed: the cleanup is installed as soon as the folder exists, for every user of the startup helper, and replaces the demo's own handlers. Contrary to the finding, SIGTERM after startup was already handled, by Vite |
| Another site's page could reset the demo | Minor | Fixed: a foreign Origin gets 403, and every control except `state` needs POST. Requests without an Origin still work, as the acceptance scripts send none; browsers add one to every cross-site POST |
| `state` fails while an upload is reserved but has no file | Minor | Fixed: the offset is 0 |
| An upload erased by a reset could still report success | Minor | Fixed: the delayed response is dropped if the service was replaced |
| A forced kill leaves the data folder | Trivial | Accepted: no process can clean up after `kill -9`. The README says so |

## Verification

- Six new cases in `web/tests/preview.test.ts` each failed before their fix and pass after it: foreign Origin and GET, missing upload file, reset during an upload, and SIGINT, SIGTERM and SIGHUP.
- `npm run check` passes: 8 comment lint, 97 server, 270 web, 19 CLI, 11 acceptance and 155 deploy tests, type checks and builds.
- All five browser acceptance scripts pass in Chromium. Their first run failed at launch because the default Chromium path was missing on that machine; they passed with `CHROME_EXECUTABLE` set to an installed one.
- Stopping the real demo with SIGINT, SIGHUP and SIGTERM, during startup and while running, left no data folder in any of the six cases.

## Findings and limitations

These fixes had no separate independent review when this record was written.

## Handoff

Push, answer the CodeRabbit threads and wait for CI. The owner decides on merging.
