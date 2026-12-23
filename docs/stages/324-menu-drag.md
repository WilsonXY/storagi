# 324: Drag the phone menu open and closed

- Status: completed; reviews are in [stage 325](325-menu-drag-reviews.md)
- Started / last updated: 2026-12-23 (Asia/Kuala_Lumpur)
- Coordinator thread: this T3 thread
- Agent/task/thread identifiers: the coordinator implemented this single stage itself; reviews get their own record
- Provider/model/effort: Claude Code, `claude-opus-5-6` (from the session log); effort unverified
- Workspace/branch and starting commit: `t3/mobile-swipe-side-panel` at `ff36200`
- Scope and acceptance criteria: the owner asked that on mobile, dragging from the left shows the side panel and dragging from the right closes it. The menu button, file delete swipes, drag-select, scrolling and the gesture switch must keep working.

## Decisions

- **The drag can start anywhere**, not only at the left edge: phones keep edge swipes for Back ([ADR 0014](../adr/0014-browser-behaviour-the-dashboard-relies-on.md)). Dragging right was unused on file and Text rows; dragging left on them still deletes.
- **A checkbox gives up only the rightward drag.** Up, down and left from a checkbox still drag-select.
- **Release rule:** more than 30% of the width, or at least 40 px within 300 ms, completes the drag. Anything else snaps back.
- **One switch.** Settings → Swipe gestures also turns this off, and its description says so.
- **`touch-action` keeps the browser from scrolling sideways**, not `preventDefault` on `touchmove` as first written: Safari may take the touch before the drag is recognised.
- **Touch only, up to 860 px wide**, where the menu button exists. Text fields, a pinch-zoomed page, a second finger and selected text do not start it, and a second finger cancels it.

## Changes

- `web/src/gestures.ts`: `menuDrag`; `rowGestures` leaves rightward touch drags on a checkbox alone.
- `web/src/dashboard.ts`, `web/src/shelf.html`, `web/src/style.css`: wiring, focusable panel, a one-pixel edge line so black slides visibly over black, Settings text.
- `web/tests/dashboard.test.ts`: nine tests. `scripts/acceptance-text-browser.test.ts` (runs in CI): real touch drags on the Text shelf.

## Verification

- The open/close, flick and exclusion tests were seen failing before the code. The "changes nothing" test passed from the start, because nothing opened the menu yet.
- `npm run check` parts, run separately on the cloud box: comments 8, web 279, server 97, CLI 19, HTTP acceptance 11, deploy 155, type checks and builds pass.
- Chromium with real touch input at 390 px: the CI Text check, and a throwaway Inbox script (29 checks, starting with 1 to 6 px moves like a real finger): opening from a checkbox, a file name, the pond and the Choose files button; closing; short and cancelled drags; vertical scrolling; the delete swipe and its Undo; reduced motion; menu links; a file row replaced mid-drag; a drag that curves upward; opening from the retention list.

## Findings and limitations

- The Inbox browser script caught a bug the unit test missed: a finger on a checkbox lands on its `<input>`, which the text-field rule excluded. The unit test now uses the real element and was seen failing first.
- Opening by drag first showed the keyboard focus ring on Close; focus now goes to the panel itself.
- Not tried on a physical phone or in Safari.

## Handoff

PR and CI.
