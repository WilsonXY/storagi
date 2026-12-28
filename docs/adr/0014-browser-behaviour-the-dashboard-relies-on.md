# Browser behaviour the dashboard relies on

These are constraints, not choices: browser rules the dashboard's event code depends on. Each looks like something to simplify, and each breaks the dashboard if "fixed". They were code comments until the comment audit; the code they govern is named so each can be found.

- **Checkbox clicks** (`web/src/dashboard.ts`, the row-group click handler and `#select-all`). Cancelling a click on a checkbox makes the browser restore its old state after the handler runs (HTML's legacy-canceled-activation), so only the label's click is cancelled, and the select-all box toggles itself with no `preventDefault`; the next render sets the real state.
- **Drag-to-select ends with a click** (`web/src/gestures.ts`, capturing `click` listener). The click that ends a drag lands on the row it started from and is swallowed, or it would tick the box again.
- **Rows stay still under a gesture** (`web/src/gestures.ts`, `rowGestures`, `render`). Adding, removing or moving rows mid-drag would pull them out from under the pointer, so that waits until the gesture settles. Until then a render only updates each row's delete state in place, and leaves a deleted row alone while it slides out. Both lists render through this one function.
- **Touch** (`web/src/gestures.ts`, `touchstart`/`touchmove`). Painting from `touchstart` on stops Chrome from scrolling the page instead and sending `pointercancel`.
- **Menu drag** (`web/src/gestures.ts`, `menuDrag`; `web/src/style.css`, `.app.gestures:not(.zoomed)`). It may start anywhere, not only at the left edge, because phones keep edge swipes for Back. `touch-action` gives sideways touches to the page before the first move; cancelling `touchmove` once a drag is recognised can be too late in Safari. It is lifted while the page is pinch-zoomed, which needs sideways panning. A Text note and the retention list scroll by themselves, so each needs its own rule.
- **Old text selections** (`web/src/gestures.ts`, `pointerdown`). Blank Text chrome is not selectable, so the browser does not clear an old selection when a mouse press starts there; the code clears it.
- **Drop state follows `dragover`** (`web/src/ui.ts`, `fileDrop`). Counting `dragenter` against `dragleave` gets stuck when a drag leaves the window or is cancelled with Esc, so the drop state ends 150 ms after the last `dragover`, and only drags carrying files count.
- **Folders** (`web/src/ui.ts`, `deliver`). A dropped or pasted folder arrives as a `File`; only its entry tells them apart, and without the entry API everything is treated as a file.
- **Save picker** (`web/src/dashboard.ts`, `download`). `showSaveFilePicker` needs transient user activation, so it runs synchronously in the click.
- **Dialog close timing** (`web/src/transfers.ts`, the paste confirmation). Browsers fire `close` a task later, so the `close` handler cannot reset the pending list; the next paste starts a fresh list when the dialog is not open.
- **tus resume after the session expires** (`web/src/transfers.ts`, `onAfterResponse`). The hook throws on a 401/403 resume `HEAD` before `tus-js-client` treats it as a missing upload and removes its saved URL ([ADR 0002](0002-tus-resumable-uploads.md)).
- **Text composer** (`web/src/style.css`, `.text-composer textarea`). Transparent borders, not padding, keep the editing insets outside the textarea's scrolling viewport.
- **Selectors** (`web/src/dashboard.ts`). `#shelf-app` carries `data-view` and `data-tab` for the current view and tab, so view and tab click handlers match only real links and controls.

## Evidence

Stages 118-127 (checkbox state, double-tap drag, list labels, folder drops), `design/explorations/HANDOFF.md`, and the comment audit (stages 298 and 299).
