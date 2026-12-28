# 332: Renders during a swipe

- Status: completed; reviews are in [stage 333](333-swipe-held-renders-reviews.md)
- Started / last updated: 2026-12-23 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `12923f32-d591-4729-a5a6-d2413b0ee56d`
- Agent/task/thread identifiers: one T3 thread owned the stage end to end; reviewers are listed in stage 333
- Provider/model/effort: Claude Code, `claude-opus-5-6` (from the session's own environment); effort unverified
- Workspace/branch and starting commit: `fix/swipe-held-renders` at `814cb86`
- Scope and acceptance criteria: [issue #69](https://github.com/WilsonXY/storagi/issues/69). One rule, in one place, for a render requested during a swipe, so that the hand-toggled Text buttons and the live re-filter of the Inbox order can go. What the owner sees must not change.

## Decisions

- **The rule**, in `rowGestures` (`web/src/gestures.ts`, `render`): during a gesture no row is added, removed or moved, but every row shows its current delete state. The one exception is a deleted row while it slides out, which keeps its old look until it is gone. Rows due to disappear (bulk-deleted, or no longer on the shelf) are also left as they are. The full redraw runs once when the gesture ends, as before.
- **Queueing one render was not enough.** The redraw at the end already does that, and focus needs the confirm buttons straight away.
- **Deferring only the swiped row was too much.** A refresh would then insert or remove rows around the moving one, against [ADR 0014](../adr/0014-browser-behaviour-the-dashboard-relies-on.md).
- **Ending the animation early on a tap was rejected**: it cuts the exit short, which the owner would see.
- **A row that springs back is updated too.** Only a deleted row is left alone, so Delete works on a row that is still springing back, as it did before.
- **The cached Inbox `order` is gone.** `selectable` reads the rows on screen and leaves out any that are being deleted or no longer on the shelf. Reading the file list instead would have let Select all take a file that arrived during the swipe and is not on screen yet.

Both workarounds are removed; neither turned out to be necessary.

## Changes

Code in `7e66412` and `7b180f8`; later commits change only these records.

- `web/src/gestures.ts`: `rowGestures` takes `draw` (whole list) and `update` (one row) and returns `render`.
- `web/src/text-shelf.ts`: `updateCard`, moved out of the old `render`, is the only code that sets a card's delete buttons.
- `web/src/dashboard.ts`: `updateRow` replaces a row's buttons when its delete state changed; `order` removed; a click on a row whose file is gone does nothing.
- ADR 0014 states the new rule.

Two things improve as a result. In the Inbox, tapping Delete on another row during a swipe used to show the buttons late and lose keyboard focus; it now works like Text. In Text, Undo on another row during a swipe also lost focus.

## Verification

- With both workarounds removed and nothing else changed, five new tests failed: Delete/Cancel/Undo on another row (Text and Inbox), Delete on a row springing back, a Text delete finishing mid-swipe, and select all / shift-select. The tests for a refresh or expiry mid-swipe passed from the start, because the old rule also held rows still; they fail when the rule is taken out.
- Three tests added after review were seen failing first.
- `npm run format:check` and every part of `npm run check`, run separately on the cloud box: comments 8, web 292, server 97, CLI 19, HTTP acceptance 11, deploy 155, type checks and builds pass. Both CI browser scripts pass.
- Chromium against the real service, in Inbox and Text, at 390 px with touch and 1440 px with a mouse, with animations slowed 25 times so there is time to act mid-swipe: all 97 checks pass. They cover the slide out and spring back, the red strip, rows staying put, Delete/Cancel/Undo and focus on another row, the countdown, a refresh while the finger is down, the row leaving after the grace, trackpad swipes, select all, shift-select, drag selection and the phone menu drag. The script was a throwaway and is not in the repository.
- The same script on `814cb86` failed the Inbox Delete buttons and focus checks at 390 px.

## Findings and limitations

- **Existing, not changed:** the phone menu drag checks only the Inbox's `busy()`, so on Text the menu can be dragged open while a Text row settles. The same happens on `814cb86`.
- **Existing, not changed:** if the first Text card's delete finishes while another row is swiped, focus goes to that card's hidden Copy button and is lost.
- **Existing, not changed:** if a file leaves the shelf during a drag selection, the drag can add it back to the selection. The count stays right and no wrong file is deleted; a bulk delete straight afterwards would report one copy too many.
- Some runs of the browser script failed because of the script, not the dashboard. On the overloaded test machine the slowed animation or the four-second grace ended before its next step. Its Select all click also sometimes came in the same instant as the release, and `rowGestures` swallows the click that ends a gesture: six of six clicks at 0 ms were swallowed, none of six at 50 ms. That guard is unchanged.
- Not tried on a physical phone or in Safari.

## Handoff

PR and CI. The owner merges.
