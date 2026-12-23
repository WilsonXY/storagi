# Deferred deletes are sent when the page closes

A **Deferred delete** waits out its **Grace** in the dashboard, because the server deletes immediately. Leaving or reloading the page inside the grace counts as not undoing: the `pagehide` listener in `web/src/dashboard.ts` flushes every pending delete at once with `keepalive` requests, so they outlive the page (`web/src/deferred-delete.ts`, `deleteQueue`). Pending file deletes go together in one `POST /api/files/delete`; Text deletes, at most 100, go one by one. They are all started together because only requests started before unload are sent. The design explorations chose the opposite (leaving kept the file); the owner reversed that in stage 128.

## Consequences

- Swipe gestures register their delete when the finger or mouse is released, not when the animation ends, so a bulk delete or its Undo cannot race it. A gesture that is still held when the page closes is not a decision: it snaps back instead of committing (`web/src/gestures.ts`, `rowGestures`).
- Browsers limit what a closing page can send: Chromium allows 256 keepalive requests, and the Fetch standard allows 64 KiB of keepalive bodies in flight. One request therefore lists up to 1,600 files. Any beyond that go out as single `DELETE`s, which have no body, until the 256 requests are used up. About 1,850 files, less any Text deletes pending at the same moment, can be deleted by closing the page; the rest stay on the shelf with no error. More requests with bodies would be refused, so nothing in the page can lift this.
- A bulk delete whose Grace simply ends uses the same request, without `keepalive`, again for up to 1,600 files. Deletes sent one by one, as any beyond 1,600 are, can still be queued in the browser, and lost, if the page closes a moment later.
- The server deletes each listed file on its own and answers with the ids that failed, so one failure neither stops nor hides the others, and a page restored from the back/forward cache shows the true state.

## Evidence

Stages 128-133 (delete on leave), 137 (four-second grace), the comment audit (stage 298), and one request for many files (stage 330, [issue #67](https://github.com/WilsonXY/storagi/issues/67)).
