# 291: Architecture follow-up, shelf lifecycle

- Status: completed
- Started / completed: 2026-12-05 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `b29321d7-0508-4179-91fb-3ef4ac414560`, plan in [stage 280](280-architecture-plan.md) (row 5, interface default 5)
- Agent/task: delegated implementer, Claude Code subagent `agent-abacba4d08f76c01a` under session `615f4e60-dd31-4609-8f4b-27636be6bf14`
- Provider/model/effort: Claude `claude-opus-5-5`, effort high, from this agent's own log under `"$HOME/.claude/projects/"` (every assistant turn records `"model":"claude-opus-5-5"` and `"effort":"high"`)
- Workspace/branch and starting commit: `t3/arch-5-shelf-lifecycle` from `t3/arch-4-route-table` at `8fbfe08`
- Scope and acceptance criteria: one expiry rule shared by listing, download, deletion, recovery and Cleanup; startup recovery and Cleanup callable directly from tests; `createApp` takes the interval timer instead of creating it, with the production default unchanged. Behaviour unchanged: deadlines, the 24-hour partial-upload rule, expired items never revived, download pins, quota accounting, Cleanup cadence and race safety. Existing server, acceptance and deploy tests stay green with no assertion changed; new tests reach recovery and Cleanup directly where existing tests had to go through HTTP, restarts or raw SQL. No new framework or dependency. `npm run format:check` and `npm run check` pass.

## Decisions

### Where the expiry rule lived, and where it lives now

Every place already agreed at the boundary: an **Item** is gone from its deadline on (`expiresAt <= now` is expired, `expiresAt > now` is live), so unifying changed no comparison. The 24-hour **Partial upload** rule is not a separate predicate: `reserve` and `touch` write `now + DAY` into the same `expiresAt`, so partials go through the same rule.

| Where (before)                                       | Comparison                              | Now                                                       |
| ---------------------------------------------------- | --------------------------------------- | --------------------------------------------------------- |
| `checkFile` in `app.ts` (download, preview, uploads) | `row.expiresAt <= storage.now()`        | `storage.expired(row)`                                    |
| file listing filter in `app.ts`                      | `r.expiresAt > storage.now()`           | `!storage.expired(r)`                                     |
| `recover` in `app.ts`                                | `row.expiresAt <= storage.now()`        | `storage.expired(row)`, in `shelf.ts`                     |
| `cleanup` in `app.ts`, before and under the lock     | `expiresAt <= storage.now()` (x2)       | `storage.expired(row)` (x2), in `shelf.ts`                |
| `Storage.deleteText`                                 | `row.expiresAt <= this.now()`           | `this.expired(row)`                                       |
| `Storage.pruneTexts`                                 | SQL `expiresAt<=?`                      | `expiredSQL()`                                            |
| `Storage.texts`, `textsEtag`, `textCount`            | SQL `expiresAt>?`                       | `LIVE`                                                    |
| `Storage.saveRetention`, live items                  | SQL `expiresAt>?` (x4)                  | `LIVE`                                                    |
| `Storage.saveRetention`, "would expire" count        | SQL `uploadedAt+?<=?`, `createdAt+?<=?` | `expiredSQL('uploadedAt+?')`, `expiredSQL('createdAt+?')` |

`expired(expiresAt, now)` is exported from `server/src/storage.ts`; `Storage.expired(row)` applies it with the injected clock. Its SQL twin is in the same file, a few lines below: `expiredSQL(deadline = 'expiresAt')` gives `deadline<=?` and `LIVE` is `expiresAt>?`. Both are needed because texts are filtered and removed in SQL while files are filtered in TypeScript; moving either to the other side would have meant rewriting queries.

Sessions, login flow replays, pairings and agent tokens (`auth.ts`, `agents.ts`) use the same `<=`/`>` boundary but are not Items; they were left alone.

### Shelf lifecycle module

- `server/src/shelf.ts` exports `shelfLifecycle(storage, transfers, locks, prune)`, returning `{recover, cleanup, running}`. `recover` and `cleanup` are the old closures from `createApp`, moved without change apart from the expiry calls. `prune` is the owner's and agents' expired-record pruning (`auth.prune(); agents.prune()`), passed in so it stays inside Cleanup's no-overlap guard and in its old order (before `pruneTexts`). `running()` returns the pass in flight, so `close()` still awaits it and still rethrows its failure.
- The startup prune of expired texts moved from the `Storage` constructor to the start of `recover()`, so recovery covers both kinds of Item in one place. In `createApp` nothing reads texts between the two points (only `Auth`, `Agents` and `Transfers` are constructed), so startup behaves the same. A `Storage` built outside `createApp` (unit tests) no longer prunes texts on construction; no test relied on it.
- Texts stay removed eagerly in one SQL statement and files lazily, one at a time under the per-file lock with a recheck. That difference is deliberate, not drift: a file can be mid-write (a write refreshes its deadline) or pinned by a download, and its unlink precedes quota release; a text has neither. A comment in `shelf.ts` says so.
- **Naming.** The plan says `sweep()`. The glossary's term for the periodic job is **Cleanup**, and `app.cleanup()` already has about twenty callers in server and acceptance tests, so the function keeps the name `cleanup`. Renaming would touch those tests for no behavioural gain.
- `recover` is not returned from `createApp`: it is only safe before the server listens. Tests call it through `shelfLifecycle` on their own `Storage`.

### Injected timer

`AppOptions.schedule?: (task, ms) => stop`. The production default `every` is the old code: `setInterval(task, ms)`, `unref()`, and `clearInterval` as the stop. `createApp` still passes 60000 ms and the same task (start a pass, log "Storage cleanup failed; reserved capacity retained" on failure), still after recovery succeeds, and `close()` calls the stop where it called `clearInterval`. `server/test/fixtures.ts` takes an optional third `options` argument spread into both `createApp` calls so a test can pass `schedule`.

## Changes

- `server/src/storage.ts`: `expired`, `expiredSQL`, `LIVE`, `Storage.expired`; every text query and check and `saveRetention` use them; the constructor no longer prunes texts.
- `server/src/shelf.ts` (new): `shelfLifecycle` with `recover`, `cleanup` and `running`.
- `server/src/app.ts`: `checkFile` and the file listing use `storage.expired`; `recover`, `cleanup` and the timer moved out; `AppOptions.schedule` and its default `every`; `close()` stops the schedule and awaits `shelf.running()`. The returned object is unchanged.
- `server/test/shelf.test.ts` (new; three tests, four after review): Cleanup removes a partial, a completed file and a text exactly at each deadline and not a millisecond before, releasing the reservation and the object, and prunes the other records on every pass; recovery forgets a row whose object is missing, removes a row without tus metadata, an oversized object and an expired partial (at its exact deadline) and an expired text, completes a full partial dated no later than now even when its mtime is ahead, and keeps a resumable partial with its reservation; `createApp` schedules Cleanup at 60000 ms on the injected schedule, the scheduled task starts a real pass, and `close()` stops it once.
- `server/test/fixtures.ts`: optional `options: AppOptions`.
- `server/README.md`: the test-injection paragraph names `schedule`, `src/shelf.ts`, the expiry rule and the new test.

Commits: the `refactor(server)` commit and the `docs(stages)` commit, then after review the `test(server)` lifecycle review fixes and this record's update, on `t3/arch-5-shelf-lifecycle`.

## Verification

- `npx --yes prettier@3.9.10 --write` on the changed TypeScript files, locally; `--check` on `server/README.md`.
- On the remote box via `remote-run.sh` (it ran there; no local-fallback notice): `npm run setup && npm run format:check && npm run check`, exit 0. Format check clean; server 81/81 (78 existing plus the 3 new), web 19 files and 223/223 tests, cli 17/17, acceptance 11/11 (including `scripts/acceptance-api.test.ts` and `scripts/acceptance-review-fixes.test.ts`), deploy 154/154; the three type checks and three builds passed.
- No existing test file changed except `server/test/fixtures.ts` (a new optional parameter); no assertion changed.
- Not run: the CI browser checks (`scripts/acceptance-*-browser.test.ts`) need a pinned Playwright Chromium and ffmpeg the box does not have. They reach the lifecycle only through `createApp` and `app.cleanup()`, which keep their signatures; CI runs them on the PR.

- After review (coordinator, stage 292): `shelf.test.ts` has four tests. The deadline test also has a 3-byte completed file and checks `usedBytes` drops to 0 exactly at its deadline; the new test holds a file's lock while Cleanup starts, moves its deadline, and checks the file survives (it fails with the recheck under the lock removed). `server/README.md` lists `running`, and the SQL twin's comment says which `?` is now. Server tests 85/85 on this branch; the full check passed on the review fix commit (record 292).

## Findings and limitations

- No boundary disagreement was found, so nothing was kept apart for that reason.
- The production `every` default is not exercised by a new test (it would need mocked timers); it is the old `setInterval`/`unref`/`clearInterval` code moved into a function, and every existing fixture still runs on it.
- `storage.db` stays public: `shelf.ts` still reads the `tus` table directly in `recover`, as `app.ts` did, and `Transfers` and tests use it. Making it private did not fall out of this change.

## Handoff

PR 5 of the stack, based on `t3/arch-4-route-table`. Ready for the four-reviewer review. Nothing pushed.
