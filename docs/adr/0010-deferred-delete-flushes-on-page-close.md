# Deferred deletes are sent when the page closes

A **Deferred delete** waits out its **Grace** in the dashboard, because the server deletes immediately. Leaving or reloading the page inside the grace counts as not undoing: the `pagehide` listener in `web/src/dashboard.ts` flushes every pending delete at once with `keepalive` requests, so they outlive the page (`web/src/deferred-delete.ts`, `deleteQueue`). They are all started together because only requests started before unload are sent. The design explorations chose the opposite (leaving kept the file); the owner reversed that in stage 128.

## Consequences

- Swipe gestures register their delete when the finger or mouse is released, not when the animation ends, so a bulk delete or its Undo cannot race it. A gesture that is still held when the page closes is not a decision: it snaps back instead of committing (`web/src/gestures.ts`, `rowGestures`).
- Chromium allows 256 keepalive requests per frame; deletes beyond that are dropped on close. [Issue #67](https://github.com/WilsonXY/storagi/issues/67) tracks a bulk delete endpoint.

## Evidence

Stages 128-133 (delete on leave), 137 (four-second grace), and the comment audit (stage 298).
