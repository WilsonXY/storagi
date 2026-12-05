# 285: Architecture follow-up, deferred delete

- Status: completed
- Started / completed: 2026-12-05 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `b29321d7-0508-4179-91fb-3ef4ac414560`, plan in [stage 280](280-architecture-plan.md) (row 2, interface default 2)
- Agent/task: delegated implementer, Claude Code subagent `agent-a56697e9ee42a4feb` under session `615f4e60-dd31-4609-8f4b-27636be6bf14`
- Provider/model/effort: Claude `claude-opus-5-5`, effort high, from this agent's own log under `"$HOME/.claude/projects/"` (every assistant turn records `"model":"claude-opus-5-5"` and `"effort":"high"`)
- Workspace/branch and starting commit: `t3/arch-2-deferred-delete` from `t3/arch-1-web-client` at `3afa19b`
- Scope and acceptance criteria: the deferred-delete module owns the per-item lifecycle (Confirm, then Deleted with Undo and a countdown, then Deleting) for both the Inbox and Text: the grace, the countdown, the flush when the page closes, 404/410 counting as deleted and never deleting an item twice. Inbox keeps its bulk Undo toast and Text its per-card Undo. `rowGestures` takes an options object in which selection and order are optional. Behaviour unchanged; existing web tests stay green; `web/tests/deferred-delete.test.ts` is rewritten around the new module, one test per rule. `npm run format:check` and `npm run check` pass.

## Decisions

- **Final interface.** `deleteQueue({ remove, render, tick?, grace? })`, one per list:
  - `remove(id)` sends one DELETE and returns its promise. The module starts every DELETE of a batch at once (requests started before unload are the only ones sent) and reads the rejected error's `status` (as thrown by `src/request.ts`): 404 and 410 count as deleted, anything else restores that item.
  - `render()` redraws the list; `tick(ids, seconds)` gets the countdown every 250 ms and defaults to `render()`. The Inbox passes a `tick` that only rewrites its clocks, as before, because its render rebuilds the rows.
  - `get(id)` returns `{ state: 'confirm' | 'deleted' | 'deleting', left, bulk }` or nothing; `has(id)` is true while an item counts down or is being deleted.
  - `confirm(id)`, `cancel(id?)` (no id closes every confirmation, for the Inbox's Escape).
  - `queue(ids, { bulk?, done? })` leaves out ids already counting down or deleting, and returns `{ ids, undo }` for the batch, or nothing when no id was left. `done(removed, error)` runs once the batch's DELETEs settle: `removed` lists the ids that are gone, `error` is the first other failure.
  - `undo(id)` and the batch's `undo()` return whether anything was undone; after the grace they do nothing.
  - `flush()` sends every batch still in its grace now; `destroy()` stops the timers, forgets every state and calls nothing more, even for DELETEs already sent.
- **404 and 410 are done for both lists.** The server answers `DELETE /api/texts/:id` with 404 when the text is gone and 410 when it expired (`server/src/storage.ts`, `deleteText`), and `DELETE /api/files/:id` does the same through `checkFile` in `server/src/app.ts`, so the rule sits in the module rather than in either caller.
- **Who renders.** Calls the list makes itself (confirm, cancel, queue, undo) leave rendering to the list, which already rendered at those points and in some cases must not (below). Changes the module makes on its own (ticks, Deleting, the end of a batch) call `render` or `tick`.
- **`remove(id)` per item, not `remove(ids)`.** The plan sketched `remove(ids)`; per item lets the module own the 404/410 rule and the "all at once" rule instead of each caller doing `allSettled` itself.
- **`done` per `queue` call, not per list.** Text's focus rule depends on how the delete started (the card's Delete button moves focus on when the card goes, a swipe does not), so its `done` closes over that flag, as the old `remove(id, focus)` did. The Inbox passes the same `done` every time. A folded bulk batch takes the latest call's `done`.
- **Bulk folding lives in the module** (`bulk: true`): a bulk batch takes in earlier bulk batches still in their grace, with one fresh grace; a batch whose DELETEs have started is never folded. `bulk` on the state replaces the dashboard's `hidden` set (a bulk-deleted copy leaves the list; the toast holds its Undo).
- **Confirm is module state.** Text's click handler still shows and hides the confirmation directly as well, because Text's render waits while a swipe settles and focus must move to Cancel at once. Text's render closes the confirmation of a card that leaves the list (search, expiry, refresh), which matches the old behaviour: a re-created card started closed. Text's `engaged` now asks `deletes.get(id)` instead of scanning the DOM for a visible confirmation. The Escape handler still checks the card's confirmation and clicks Cancel, so the click handler's guards still apply.
- **No clock parameter.** Vitest's fake timers drive both `Date.now()` and `setInterval`, so the tests need nothing more; adding a clock would be unused code.
- **The `pagehide` listener stays in the dashboard.** The `leaving` flag that turns on keepalive must wrap both lists' flushes, so the dashboard keeps calling `deletes.flush()` and `texts.flush()` inside it. The flush rule itself is the module's.
- **The dashboard's `if (!active) return` before the DELETEs was dropped.** `active` turns false only in `locked()` and `destroy()`, and both run the cleanups that destroy the queue first, so a grace could never end while inactive.
- **`rowGestures` options.** `rowGestures({ groups, selection?, order?, engaged, remove, render, signal, rowSelector? })`; `order` defaults to `() => []`. Text passes neither selection nor order.

## Changes

- `web/src/deferred-delete.ts`: `deferredDelete` (one timer per op) replaced by `deleteQueue` (above). `GRACE_SECONDS` stays.
- `web/src/dashboard.ts`: the `morph` map, `hidden` set, `pending` and `bulkOps` and the per-op callbacks are gone; `deleteFiles` queues and shows the bulk toast; the row, click, Escape, `pagehide` and cleanup code ask the queue.
- `web/src/text-shelf.ts`: the `pending` and `deleting` sets and the `remove(id, focus)` function are gone; render, click, `flush` and `destroy` use the queue.
- `web/src/gestures.ts`: options object.
- `web/tests/deferred-delete.test.ts`: rewritten with fake timers, one test per rule: grace and countdown then Deleting, Undo, flush, 404/410 counts as deleted, other failures restore the item and report the first error, no double delete, bulk folding (and a started batch not folded), confirmation, destroy.
- `web/README.md`: one sentence names `src/deferred-delete.ts` and its rules.

No other test changed: `text-shelf.test.ts` and `dashboard.test.ts` drive the lists through the DOM and never called the old interface.

Commits: the `refactor(web)` commit and the `docs(stages)` commit on `t3/arch-2-deferred-delete`.

## Verification

- `npx --yes prettier@3.9.10 --write` on the changed TypeScript files, locally.
- On the remote box via `remote-run.sh`, before committing: `npm run setup`, `npm run format:check` (all files pass), `vitest run` on the deferred-delete, text-shelf and dashboard test files (3 files, 126 tests passed) and `tsc --noEmit` in `web` (passed).
- Full `npm run setup && npm run format:check && npm run check` on the remote box (it ran there, not the local fallback) on the tree committed as `2737492`: exit 0, so the format check, the server, web, cli, acceptance and deploy tests, the three type checks and the three builds all passed. Only the tail of the log was kept: it shows deploy 154/154 and the three builds; the other per-suite counts were cut off.
- Not run: the CI browser checks (`scripts/acceptance-text-browser.test.ts`, which covers Text delete, and `scripts/acceptance-retention-browser.test.ts`) need a pinned Playwright Chromium and ffmpeg the box does not have. CI runs them on the PR.

- After review (coordinator, stage 286): the branch was rebased twice onto the updated `t3/arch-1-web-client` (the web code under review did not change; only the request module's review fixes and records came in below it). Review fixes: duplicate ids in one `queue` call are dropped; any rejection, even a synchronous throw or `undefined`, is reported as a failure; nothing can be confirmed after `destroy`, and a render that destroys the queue stops the DELETEs; a bulk batch no longer re-renders its hidden rows when its grace ends (restoring the old focus behaviour for another row's open confirmation). Five new or extended tests in `web/tests/deferred-delete.test.ts` fail with the module reverted and pass with it; deferred-delete, dashboard and text-shelf tests 129/129 and `tsc --noEmit` passed on the remote box before the full check below.

## Findings and limitations

Behaviour is unchanged as far as the tests and a line-by-line trace show. Three differences remain, none visible:

- When a bulk batch's grace ends, the Inbox now re-renders once (the module renders on Deleting for every batch). Before, only inline rows triggered that render. The bulk rows are hidden either way, so the rebuilt list is identical.
- `flush()` no longer emits a final countdown tick of 0; the row turns to Deleting in the same call, which hides the clock.
- When a batch ends, the list's `done` runs before the module's render. Before, the Inbox rendered and then toasted and refreshed; all of it is synchronous, so nothing paints in between.

The jsdom "Not implemented: HTMLMediaElement.prototype.pause/load" noise in the dashboard tests is from the Hover preview, as stage 283 noted.

## Handoff

PR 2 of the stack, based on `t3/arch-1-web-client`. Ready for the four-reviewer review. Row 3 (dashboard split) builds on this; the dashboard's delete code is now `deleteFiles` plus the `deletes` queue near the top of `createDashboard`.
