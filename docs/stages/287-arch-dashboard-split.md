# 287: Architecture follow-up, dashboard split

- Status: completed
- Started / completed: 2026-12-05 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `b29321d7-0508-4179-91fb-3ef4ac414560`, plan in [stage 280](280-architecture-plan.md) (row 3, interface default 3)
- Agent/task: delegated implementer, Claude Code subagent `agent-ae1eec860a249607d` under session `615f4e60-dd31-4609-8f4b-27636be6bf14`
- Provider/model/effort: Claude `claude-opus-5-5`, effort high, from this agent's own log under `"$HOME/.claude/projects/"` (every assistant turn records `"model":"claude-opus-5-5"` and `"effort":"high"`)
- Workspace/branch and starting commit: `t3/arch-3-dashboard-split` from `t3/arch-2-deferred-delete` at `df251c3`
- Scope and acceptance criteria: move the Retention setting and the Hover preview out of `web/src/dashboard.ts` into their own modules, each given only what it reads, so each can be tested without mounting the dashboard. Move code rather than rewrite it; behaviour unchanged. Existing web tests stay green; focused tests mount only each module. `npm run format:check` and `npm run check` pass.

## Decisions

- **Retention setting interface.** `createRetentionSetting(root, request, { current, onSaved, visible })`:
  - `current()` returns the saved policy from the latest listing (`shelf.retentionDays`), undefined until the first one loads.
  - `onSaved(days)` runs after a successful save; the dashboard records `shelf.retentionDays` and returns `auto.now()`, so the save still waits for the refresh before the saved cue.
  - `visible()` says whether Settings is on screen, for the saved cue.
  - It returns `owns(target)` and `takesKey(e)` for the dashboard's window keydown handler (an open menu takes every key and Escape closes it; shortcuts stay off while focus is in the picker; before review these were `picker` and `menuOpen()`/`closeMenu(focus?)`); `saving()`; `listed(previous)`, which the Inbox listing calls after it replaced the shelf, with the policy from before it; `reset()` for opening Settings; `leave()` for leaving it; `destroy()`.
- **`listed(previous)` instead of a stored copy of the policy.** The old code compared the draft to the policy before the listing replaced it. Passing that value keeps `shelf.retentionDays` the one copy, which transfers also read. A module-owned copy would have meant two sources that disagree between a save and its refresh.
- **Settings entry stays in the dashboard.** `view()` still decides when a Settings entry resets the draft (`!retention.saving()`) and refreshes, because the refresh is the dashboard's scheduler.
- **Hover preview interface.** `createHoverPreview(groups, previewBox, { fileFor, counting, gesturing, fetch })`:
  - `fileFor(id)` returns `{ name, expiresAt }` or undefined; `counting(id)` is the delete queue's `has`; `gesturing()` is `rowGestures`'s `busy()`.
  - It returns `hide()` (view switching), `dismiss()` (Escape: hide and stay hidden until the mouse leaves that name), `snapshot()` and `rendered(before)` (called around the Inbox render, so a preview whose row moved or left hides) and `destroy()`.
  - `previewKind(name)` is a separate export, because the row template uses it for the name tooltip.
- **The 4 KiB text read stays on raw `fetch`**, passed in as `dependencies.fetch`. Stage 280's default 3 said the preview would fetch through the request module; stage 283 found that a 401 there would lock the page and a 5xx or network error would flip Offline, all for a hover, and kept the raw read. The module has no lock or offline hooks at all, so a failed read can only mean no preview. Images and videos load through `src`, as before.
- **Both modules own their listeners** with their own `AbortController`, as `text-shelf.ts` does, and are created where their code used to sit, so listener and cleanup order are unchanged. Their `destroy()` runs from the dashboard's cleanups, which both `locked()` and `destroy()` run; the retention module's `alive` flag therefore turns false exactly when the dashboard's `active` did, and replaces it in the save.
- **Tests moved, not copied.** Three retention tests that need nothing from the dashboard (menu choice, the 409 confirmation with Cancel and Escape sending nothing, the larger-count confirmation) moved from `retention.test.ts` to the focused file. The rest stay: they check the dashboard wiring (refresh, view switching, shortcuts, CSRF headers, locking). No dashboard preview test changed; the new preview tests cover what none did (the kind table, the 20-entry cache, a failed text read, the long press dropped by a gesture that starts during it, a counting row).

## Changes

- `web/src/retention-setting.ts` (new; 264 lines, 272 after review): the duration menu with its keyboard handling, the save with the 409 `deleteCount` confirmation, and the saving and saved states, moved from the dashboard. Edits beyond the move: `shelf.retentionDays` reads became `current()`, the save's `shelf.retentionDays = …; await auto.now()` became `await onSaved(…)`, `active` became the module's `alive`, and `app.dataset.view === 'settings'` became `visible()`.
- `web/src/hover-preview.ts` (new; 314 lines, 316 after review): timers, the 20-entry cache, the 6-second video cap, the 4 KiB text read, the long press, `previewKind` and the row-order check (`listOrder`), moved from the dashboard. Edits beyond the move: `shelf.files.find` became `fileFor`, `gestures.busy()` became `gesturing()`, `dependencies.fetch` became `fetch`, `$('#groups')` became `groups`.
- `web/src/dashboard.ts`: 1575 to 1094 lines. It creates both modules and keeps the wiring: the Inbox listing calls `retention.listed`, `view()` calls `preview.hide`, `retention.leave` and `retention.reset`, the Escape handler calls `preview.dismiss`, `renderInbox` calls `preview.snapshot`/`rendered`, and the row template imports `previewKind`.
- `web/tests/retention-setting.test.ts` (new): mounts only `shelf.html` and the real request module with a fake `fetch`; the three moved tests, plus checks that `onSaved` gets the saved days once and is not called for a 409.
- `web/tests/hover-preview.test.ts` (new): mounts only a few rows and the preview box; four tests (above).
- `web/tests/retention.test.ts`: the three moved tests removed; nothing else changed.
- `web/README.md`: one sentence names the two modules.

Commits: the `refactor(web)` commit and the `docs(stages)` commit on `t3/arch-3-dashboard-split`.

## Verification

- `npx --yes prettier@3.9.10 --write` on the changed TypeScript files and `web/README.md`, locally.
- On the remote box via `remote-run.sh`, before committing: `npm run setup`, then `vitest run` on the hover-preview, retention-setting, retention and dashboard test files (4 files, 106 tests passed) and `tsc --noEmit` in `web` (passed).
- Full `npm run setup && npm run format:check && npm run check` on the remote box (it ran there, not the local fallback) on the tree committed as `418d461`: exit 0. Format check clean; server 75/75, web 19 files and 223/223 tests, cli 17/17, acceptance 11/11, deploy 154/154; the three type checks and three builds passed.
- Not run: the CI browser checks (`scripts/acceptance-retention-browser.test.ts`, which drives the retention Settings in Chromium, and `scripts/acceptance-text-browser.test.ts`) need a pinned Playwright Chromium and ffmpeg the box does not have. CI runs them on the PR.

- After review (coordinator, stage 288): the Retention setting now exposes `owns(target)` and `takesKey(e)` instead of its picker element and `menuOpen`/`closeMenu`; the Hover preview's `destroy()` also empties the box and its cache; the focused-option index is named `focused` and the dashboard's previous retention `previousDays`. Tests added: a key-handling test and two destroy tests in `retention-setting.test.ts` (a save landing late; a picker that no longer answers), and a destroy test in `hover-preview.test.ts`; the counting-row check now also covers a file never read. The full check passed on the fix commit (record 288).

## Findings and limitations

- No behaviour change was found in the tests or in a line-by-line comparison of the moved code. Two orderings changed, neither visible: after a successful save the draft value is set before `shelf.retentionDays` (both synchronous, before the refresh starts), and the preview's and retention's listeners are removed in their `destroy()` during the cleanups rather than by the dashboard's `events.abort()` just before them.
- The jsdom "Not implemented: HTMLMediaElement.prototype.pause/load" noise in the dashboard tests is still from the Hover preview tearing down a video, as stages 283 and 285 noted; its stack now runs through `hover-preview.ts`.

## Handoff

PR 3 of the stack, based on `t3/arch-2-deferred-delete`. Ready for the four-reviewer review. Row 6 (shared contract) can move `previewKind`'s extension lists and the retention choices into shared constants.
