# 299: Comment audit, design explorations

- Status: completed (uncommitted, handed to the coordinator)
- Started / completed: 2026-12-06 (Asia/Kuala_Lumpur)
- Coordinator thread: see stage 295
- Agent/task: Claude Code subagent `ac666326920edf7c0` ("Comment audit design explorations")
- Provider/model/effort: Claude `claude-opus-5-5`, effort high, both read from this agent's own session log and its metadata file
- Workspace/branch and starting commit: `t3/audit-delete-comments` from `main` at `8ae8e88`
- Scope and acceptance criteria: every comment in the tracked code files under `design/explorations/` (`.js`, `.css`, `.html`, including inline `<script>` and `<style>`), sorted into Tautology, Stale, Excuse or Decision Record and acted on per the stage 295 plan. Only comment lines and the blank lines they leave are removed; `node --check` passes on every changed `.js`; issue drafts and verbatim decision records are below; nothing committed; no Prettier (the design explorations are not formatted).

## Decisions

- **Judged against the prototype's own code.** `design/explorations/` is frozen history ([`HANDOFF.md`](../../design/explorations/HANDOFF.md)); `web/` was built from it and has since moved on (for example the Undo grace is 4 s in `web/` and 6 s here). A comment counts as Stale only when it misdescribes the prototype itself.
- **Decision Records already written down.** Most of the prototype's real decisions are already recorded in `design/explorations/HANDOFF.md`, `REFERENCES.md`, [stage 78](78-frontend-design-exploration.md) or the [glossary](../../GLOSSARY.md). Each is listed below with where it is recorded, so the coordinator need not copy it into an ADR. Four are not recorded anywhere else, and three of those are carried over in `web/` with no comment: the drag-and-drop end rule, swallowing the click after a drag, and the select-all checkbox's missing `preventDefault`. The fourth is the recipe for regenerating the brand bitmap.
- **Below the ADR bar means Tautology.** A comment that only explains how nearby code works, or repeats a HANDOFF.md table row, is Tautology even when it gives a small local reason (for example the solid flash colour in `flashPulse`). The prototype is frozen, so nobody will be misled into "fixing" it.
- **No Excuses.** No comment in the area excuses a shortcut (no TODO, hack, workaround, "for now" or similar). The simulated host, sample clock and fixed UTC+8 zone are deliberate prototype simulation that HANDOFF.md tells the next stage to replace; `web/` did replace them. No issue is proposed.
- **Two comments the inventory missed.** The throwaway inventory takes comment ranges from AST node positions, so it misses a comment sitting just before a closing `}`. Here that was `final/app.js:213` and `shared/koi.js:315`, both found by grepping and both deleted. The same gap affects other areas (see Findings).

## Changes

Comments deleted from `final/app.js`, `final/index.html`, `final/style.css`, `shared/brand/mark.js`, `shared/koi.js`, `shared/storagi.js` and `shared/tokens.css`. `design/explorations/index.html` has no comments. A whole-line comment was removed along with any blank line its removal would have doubled or left at the start or end of a file. A trailing comment was removed along with the whitespace before it. No code changed. Uncommitted.

## Ledger

Lines are at `8ae8e88`. T = Tautology, S = Stale, DR = Decision Record. Paths are relative to `design/explorations/`.

| File                 | Line    | Kind | Reason                                                            |
| -------------------- | ------- | ---- | ----------------------------------------------------------------- |
| final/app.js         | 1       | S    | "Variant A" header; variants were merged into `final/` (stage 78) |
| final/app.js         | 12      | T    | section banner over makeWorld                                     |
| final/app.js         | 26      | DR   | no re-render mid-gesture; recorded in HANDOFF.md                  |
| final/app.js         | 31      | T    | restates the sample-clock expression                              |
| final/app.js         | 33      | T    | section banner                                                    |
| final/app.js         | 40      | T    | section banner                                                    |
| final/app.js         | 65      | T    | banner; repeats HANDOFF.md Offline row                            |
| final/app.js         | 76      | T    | restates tickRetry; HANDOFF.md Offline row                        |
| final/app.js         | 88      | T    | section banner                                                    |
| final/app.js         | 89      | T    | repeats HANDOFF.md Sorting row                                    |
| final/app.js         | 90      | T    | restates the sort object's shape                                  |
| final/app.js         | 114     | DR   | same decision as line 26 (HANDOFF.md)                             |
| final/app.js         | 120     | T    | restates the flat-group branch                                    |
| final/app.js         | 132     | T    | restates checked/indeterminate assignment                         |
| final/app.js         | 138     | T    | restates syncRows                                                 |
| final/app.js         | 174     | T    | restates deleteNow and its 6000 ms grace                          |
| final/app.js         | 184-185 | DR   | checkbox click must not preventDefault; not recorded              |
| final/app.js         | 189     | T    | section banner                                                    |
| final/app.js         | 190-193 | T    | repeats HANDOFF.md drag and swipe rows                            |
| final/app.js         | 199     | T    | repeats HANDOFF.md "anywhere on a row"                            |
| final/app.js         | 202     | T    | restates the touch hold timer; HANDOFF.md                         |
| final/app.js         | 213     | T    | restates the scroll fallthrough (missed by inventory)             |
| final/app.js         | 219     | DR   | non-passive touchmove; recorded in HANDOFF.md                     |
| final/app.js         | 222     | DR   | swallow click after drag; not recorded                            |
| final/app.js         | 229     | T    | repeats HANDOFF.md drag-to-select wording                         |
| final/app.js         | 233     | T    | restates the row-above fallback                                   |
| final/app.js         | 239     | T    | restates scrollNearEdge                                           |
| final/app.js         | 247     | T    | repeats HANDOFF.md swipe row                                      |
| final/app.js         | 257     | T    | restates the damping expression                                   |
| final/app.js         | 279     | T    | repeats HANDOFF.md touchpad wheel note                            |
| final/app.js         | 284     | DR   | wheel preventDefault blocks back navigation; HANDOFF.md           |
| final/app.js         | 289     | T    | section banner                                                    |
| final/app.js         | 294     | T    | restates the body class toggle                                    |
| final/app.js         | 314     | T    | section banner                                                    |
| final/app.js         | 330     | T    | restates the 4000 ms leave logic                                  |
| final/app.js         | 356     | S    | says "one scale"; code scales up and down separately              |
| final/app.js         | 359     | T    | restates mu/md and pick                                           |
| final/app.js         | 365     | T    | restates the peak dash fallback                                   |
| final/app.js         | 374     | T    | restates the pulse line render                                    |
| final/app.js         | 379     | T    | restates columns() glyph choice                                   |
| final/app.js         | 398     | T    | section banner                                                    |
| final/app.js         | 407     | T    | restates block geometry set in style.css                          |
| final/app.js         | 414     | T    | section banner                                                    |
| final/app.js         | 426     | T    | section banner                                                    |
| final/app.js         | 433     | T    | restates togglePanel                                              |
| final/app.js         | 439     | T    | section banner                                                    |
| final/app.js         | 440     | T    | restates showView                                                 |
| final/app.js         | 463     | DR   | #app carries data-view; recorded in stage 78                      |
| final/app.js         | 466     | T    | restates the brand click handler                                  |
| final/app.js         | 471     | T    | restates openTransfers                                            |
| final/app.js         | 473     | T    | local colour rationale, below ADR bar                             |
| final/app.js         | 476     | DR   | #app carries data-tab; recorded in stage 78                       |
| final/app.js         | 486     | T    | section banner                                                    |
| final/app.js         | 508     | T    | section banner                                                    |
| final/app.js         | 509     | T    | restates openSignout                                              |
| final/app.js         | 532     | T    | section banner                                                    |
| final/index.html     | 25      | T    | label for the `#app` block                                        |
| final/index.html     | 163     | T    | label for the locked section                                      |
| final/index.html     | 165     | DR   | decoy holds no real data; HANDOFF.md Locked row                   |
| final/index.html     | 191     | T    | label for the loading section                                     |
| final/style.css      | 1-3     | S    | "Variant A"; says details 17.5rem/280, code is 300px              |
| final/style.css      | 13      | T    | section banner                                                    |
| final/style.css      | 16      | T    | restates the 62% alpha                                            |
| final/style.css      | 23      | DR   | decoy holds no real data; HANDOFF.md Locked row                   |
| final/style.css      | 43      | T    | section banner                                                    |
| final/style.css      | 47      | T    | section banner                                                    |
| final/style.css      | 63      | T    | restates the block bar rules                                      |
| final/style.css      | 76      | T    | restates .confirm-pop placement                                   |
| final/style.css      | 110     | T    | section banner                                                    |
| final/style.css      | 121     | T    | section banner                                                    |
| final/style.css      | 132     | T    | restates the knob transition                                      |
| final/style.css      | 155     | T    | section banner                                                    |
| final/style.css      | 161     | T    | restates the absolute arrow                                       |
| final/style.css      | 173     | T    | restates overflow-x: clip                                         |
| final/style.css      | 198     | DR   | touch-action pan-y / none; HANDOFF.md drag row                    |
| final/style.css      | 202     | T    | repeats HANDOFF.md swipe row                                      |
| final/style.css      | 212     | T    | restates the morph placement                                      |
| final/style.css      | 237     | T    | restates the offline dimming rules                                |
| final/style.css      | 243     | T    | section banner                                                    |
| final/style.css      | 287     | T    | placement of a prototype-only control                             |
| final/style.css      | 291     | T    | section banner                                                    |
| final/style.css      | 301     | T    | section banner                                                    |
| final/style.css      | 315     | T    | section banner                                                    |
| final/style.css      | 342     | T    | restates the 44px phone header                                    |
| final/style.css      | 376     | T    | restates the narrow banner offset                                 |
| final/style.css      | 383     | T    | restates body.selecting .toast                                    |
| final/style.css      | 387     | T    | restates the sticky pulse line                                    |
| final/style.css      | 390     | T    | restates the .top::after band                                     |
| final/style.css      | 396     | T    | restates the offline static position                              |
| shared/brand/mark.js | 1-3     | DR   | baked bitmap and its regeneration recipe                          |
| shared/koi.js        | 1-5     | T    | header; repeats REFERENCES.md and HANDOFF.md table                |
| shared/koi.js        | 8-9     | T    | explains the draw pipeline the code shows                         |
| shared/koi.js        | 21      | T    | documents halfWidth's parameter                                   |
| shared/koi.js        | 29      | T    | documents spine's parameters                                      |
| shared/koi.js        | 42      | T    | documents `at`'s parameters                                       |
| shared/koi.js        | 49      | T    | restates paint order and alpha                                    |
| shared/koi.js        | 58      | T    | one-word label "body"                                             |
| shared/koi.js        | 69      | T    | separator line                                                    |
| shared/koi.js        | 71-73   | T    | restates the options and defaults object                          |
| shared/koi.js        | 83      | T    | restates the non-mouse pointerup reset                            |
| shared/koi.js        | 85      | T    | restates the splash listener; HANDOFF.md                          |
| shared/koi.js        | 91-92   | T    | restates the ResizeObserver re-seed                               |
| shared/koi.js        | 94      | T    | restates the font-load re-measure                                 |
| shared/koi.js        | 102     | T    | restates the drop scare loop                                      |
| shared/koi.js        | 138     | T    | restates the fear steering                                        |
| shared/koi.js        | 150     | T    | restates stepWaves                                                |
| shared/koi.js        | 165     | T    | restates the still-pond early return                              |
| shared/koi.js        | 175     | T    | restates trail drawing                                            |
| shared/koi.js        | 199-200 | T    | describes crest() glyphs the code shows                           |
| shared/koi.js        | 201     | T    | restates `life: 1`                                                |
| shared/koi.js        | 217     | T    | restates the cell extent formula                                  |
| shared/koi.js        | 221     | T    | restates the offset sign                                          |
| shared/koi.js        | 227     | T    | restates the coverage check                                       |
| shared/koi.js        | 235     | T    | separator line                                                    |
| shared/koi.js        | 236     | T    | restates markData's source; HANDOFF.md                            |
| shared/koi.js        | 237     | T    | restates the grey range; line 309 holds the decision              |
| shared/koi.js        | 239-240 | T    | explains the 5×5 blur loop                                        |
| shared/koi.js        | 252-253 | T    | repeats REFERENCES.md 9b; src default visible                     |
| shared/koi.js        | 258-259 | DR   | touch-action none on the mark; HANDOFF.md Phones                  |
| shared/koi.js        | 288     | T    | restates the luminance cut-off                                    |
| shared/koi.js        | 295-296 | DR   | no canvas readback; HANDOFF.md and stage 78                       |
| shared/koi.js        | 301     | T    | restates the jittered grid loop                                   |
| shared/koi.js        | 306     | T    | restates the 1.25 lift                                            |
| shared/koi.js        | 309     | DR   | owner kept the static grain; stage 78                             |
| shared/koi.js        | 315     | T    | restates draw order (missed by inventory)                         |
| shared/koi.js        | 327     | T    | restates `p.noise ? 0`                                            |
| shared/koi.js        | 336     | T    | one-word label "flicker"                                          |
| shared/koi.js        | 342     | T    | separator line                                                    |
| shared/koi.js        | 343     | T    | repeats REFERENCES.md 9a                                          |
| shared/koi.js        | 367-368 | T    | describes orbitAt's path the code shows                           |
| shared/koi.js        | 371     | T    | names the two start angles                                        |
| shared/koi.js        | 376     | T    | names the return arc                                              |
| shared/storagi.js    | 1-3     | S    | "for every variant"; only `final/` remains (stage 78)             |
| shared/storagi.js    | 6       | T    | restates simNow                                                   |
| shared/storagi.js    | 9       | T    | fixed zone; HANDOFF.md lists it as simulation                     |
| shared/storagi.js    | 15      | T    | banner describing the sample rows                                 |
| shared/storagi.js    | 37      | T    | restates ARRIVAL's use in createHost                              |
| shared/storagi.js    | 40      | T    | section banner                                                    |
| shared/storagi.js    | 57      | T    | restates the +8 h offset                                          |
| shared/storagi.js    | 69      | T    | section banner                                                    |
| shared/storagi.js    | 77-78   | T    | repeats REFERENCES.md speed and ETA paragraph                     |
| shared/storagi.js    | 116     | T    | restates queueEta's sum                                           |
| shared/storagi.js    | 125     | T    | banner; repeats HANDOFF.md Auto-refresh row                       |
| shared/storagi.js    | 142     | T    | section banner                                                    |
| shared/storagi.js    | 155     | T    | banner; attribution in REFERENCES.md 7                            |
| shared/storagi.js    | 170-171 | DR   | client-side grace; REFERENCES.md 6, HANDOFF.md, glossary          |
| shared/storagi.js    | 179     | T    | section banner                                                    |
| shared/storagi.js    | 194-198 | DR   | dragover timeout, not enter/leave counting; not recorded          |
| shared/storagi.js    | 212-213 | DR   | OS reduced motion ignored; stage 78, HANDOFF.md                   |
| shared/storagi.js    | 220     | T    | repeats HANDOFF.md Swipe gestures row                             |
| shared/tokens.css    | 1-7     | DR   | T3 base, one hue, numbers in mono; REFERENCES.md                  |
| shared/tokens.css    | 9-10    | DR   | full self-hosted JetBrains Mono; stage 78, HANDOFF.md             |
| shared/tokens.css    | 23      | T    | group label for ground tokens                                     |
| shared/tokens.css    | 31      | T    | contrast claim holds (7.4 and 5.1:1)                              |
| shared/tokens.css    | 35      | T    | repeats REFERENCES.md 1                                           |
| shared/tokens.css    | 37      | S    | says 6.9:1; `#ff7a59` on black is 8.2:1                           |
| shared/tokens.css    | 40      | T    | describes --sumi's use                                            |
| shared/tokens.css    | 41      | T    | group label; contrast claim holds                                 |
| shared/tokens.css    | 45      | T    | repeats REFERENCES.md 1 (white inversion)                         |
| shared/tokens.css    | 46      | T    | group label "type"                                                |
| shared/tokens.css    | 50      | T    | group label; 8px is 0.5rem                                        |
| shared/tokens.css    | 53      | T    | provenance of one easing value                                    |
| shared/tokens.css    | 76      | T    | section banner                                                    |
| shared/tokens.css    | 105     | T    | banner; attribution in REFERENCES.md 6                            |
| shared/tokens.css    | 119     | T    | banner; attribution in REFERENCES.md 7                            |
| shared/tokens.css    | 138     | T    | section banner                                                    |
| shared/tokens.css    | 150     | T    | section banner                                                    |
| shared/tokens.css    | 160     | DR   | font shorthand resets tabular figures; stage 78                   |
| shared/tokens.css    | 163-164 | DR   | no prefers-reduced-motion override; stage 78                      |

## Decision records

Paths are relative to `design/explorations/`. "Recorded" means the decision is already written down in the place named, so it needs no new ADR text from this stage; where `web/` carries the same comment, stage 298 meets it too.

### Not recorded anywhere else

1. `shared/storagi.js`, `fileDrop`. Theme: dashboard browser-event quirks. Still live: `web/src/ui.ts` `fileDrop` keeps the same 150 ms `dragover` rule with no comment.

   ```
   // Counting dragenter against dragleave goes wrong easily (a drag that leaves the window or is cancelled with Esc may
   // never send its last dragleave, especially inside an iframe), and leaves the drop state stuck on. Instead the drop
   // state follows dragover, which the browser repeats while a drag is over the page: no dragover for 150 ms ends it.
   // Only drags that carry files count.
   ```

2. `final/app.js`, the capturing `click` listener after the touch listeners (`eatClick`). Theme: dashboard browser-event quirks. Still live: `web/src/gestures.ts` keeps an uncommented capturing `click` listener with an `eat` flag.

   ```
   // a drag ends with a click on the row it started from; that click must not tick the box again
   ```

3. `final/app.js`, the `#select-all` click handler. Theme: dashboard browser-event quirks. Still live: `web/src/dashboard.ts` `#select-all` handler, uncommented.

   ```
   // The box toggles itself as usual (no preventDefault, which would undo the tick after the handler ran); the render then
   // sets the true state: everything selected, or nothing. A dash (some selected) selects the rest.
   ```

4. `shared/brand/mark.js`, top of file. Theme: brand mark bitmap. The baked-bitmap decision is recorded in [stage 78](78-frontend-design-exploration.md) ("Owner-reported rendering bugs"), but the regeneration recipe (third line) is written down nowhere else except the identical comment in `web/src/mark.ts`.

   ```
   // The owner's mark (shared/brand/icon-512.png), cropped to the drawing and stored as a 179×196 grayscale bitmap,
   // so the stippled KoiMark needs no image request (an image from another origin cannot be read back from a canvas).
   // Regenerate if the mark changes: crop icon-512.png to pixels brighter than 30, halve, one byte per pixel.
   ```

### Already recorded

5. `shared/storagi.js`, above `MOTION_KEY`; and `shared/tokens.css`, end of file. Theme: koi motion is the owner's switch. Recorded in stage 78 ("Owner decisions (2026-10-21)"), `HANDOFF.md` (Settings → Swimming koi) and `REFERENCES.md` (Koi motion). The same text is in `web/src/preferences.ts` and `web/src/tokens.css`.

   ```
   // Koi motion, the owner's switch: 'swim' (default) or 'static' (one still picture). Stored per browser;
   // changes apply live, with no reload, so uploads keep going. The system's reduced-motion setting is not consulted.
   ```

   ```
   /* Motion is the owner's choice, not the OS's: interface transitions always play, and the koi follow the
      Swimming koi switch (shared/storagi.js). There is deliberately no prefers-reduced-motion override here. */
   ```

6. `shared/koi.js`, `KoiMark.sampleMark`. Theme: brand mark rendering. Recorded in `HANDOFF.md` ("Constraints the prototype does not face", the dotted koi) and stage 78. The same text is in `web/src/koi.ts`.

   ```
   // Dots straight from the baked bitmap. Reading pixels back from a canvas is avoided on purpose: some browsers
   // add random noise to canvas readback as a privacy measure, which turned the mark into static.
   ```

7. `shared/koi.js`, `KoiMark.sampleMark`, the `static` branch. Theme: brand mark rendering. Recorded in stage 78 ("Final design": "the dotted koi over a band of static") and `HANDOFF.md` ("optional static band"). The same text is in `web/src/koi.ts`.

   ```
   // `static`: the owner kept the look of a readback bug, a fine dark grain across the canvas, outside the koi.
   ```

8. `shared/tokens.css`, file header. Theme: design tokens and type. Recorded in `REFERENCES.md` rows 1 and 10 and `HANDOFF.md` (Fonts). The same text is in `web/src/tokens.css`.

   ```
   /* Storagi design exploration — shared foundation.
      Base theme: T3 Code's pure-black dark theme (apps/web/src/index.css, pingdotgg/t3code):
      background #000, foreground #f1f3f7, accent surface #191a1d, border white 8%, muted #a3a3a3.
      T3's blue primary is replaced by one koi hue, used on data and the live transfer only.
      Type: Leon Sans 2.0 (variable, OFL) for words. It has proportional digits and no tnum,
      so every figure that updates (speed, ETA, size, counts) is set in the mono — which is also
      the face the ASCII layer is drawn in. Two faces, each with one job. */
   ```

9. `shared/tokens.css`, above the `@font-face` rules. Theme: design tokens and type. Recorded in stage 78 ("Owner-reported rendering bugs") and `HANDOFF.md` (Fonts). The same text is in `web/src/tokens.css`.

   ```
   /* JetBrains Mono 2.304 (SIL OFL 1.1), self-hosted in full: Google Fonts' subsets leave out the block and box
      characters the ASCII layer draws with, and the fallback fonts that fill in for them have other widths. */
   ```

10. `shared/tokens.css`, the tabular-figures rule before the motion note. Theme: design tokens and type. Recorded in stage 78 ("`font` shorthands dropping tabular figures").

    ```
    /* the font shorthand resets font-variant-numeric; restate tabular figures where shorthands are used */
    ```

11. `shared/storagi.js`, `deferredDelete`. Theme: deferred delete. Recorded in `REFERENCES.md` row 6, `HANDOFF.md` (Delete with Undo) and the glossary (**Deferred delete**). `web/` has since reversed the page-leave half: closing the page now sends the delete (glossary; `web/src/deferred-delete.ts`). So only the "grace lives in the client" half is still current.

    ```
    // ---------- delete with undo: the copy hides at once, the DELETE is sent when the grace ends ----------
    // The real service deletes immediately, so the grace lives in the client; leaving the page inside it keeps the file (the safe side).
    ```

12. `final/style.css`, `.locked-decoy`; and `final/index.html`, inside `#locked`. Theme: locked screen shows no shelf data. Recorded in `HANDOFF.md` (Locked screen) and stage 78 ("Final design"). The HTML text is also in `web/src/locked.html`.

    ```
    /* signed out: a faint decoy of a shelf sits behind the pond and the card; it holds no real data */
    ```

    ```
    <!-- a decoy behind the locked card: the shape of a shelf, never the shelf's real data -->
    ```

13. `final/app.js`, `makeWorld` and `renderInbox`. Theme: dashboard browser-event quirks. Recorded in `HANDOFF.md` (Drag to select: "Do not re-render the rows mid-drag").

    ```
    // mid-gesture the rows stay in place (a re-render would pull them out from under the pointer); only their ticks change
    ```

    ```
    // the rows stay put under a drag or swipe; endGesture renders
    ```

14. `final/app.js`, the `touchmove` and `contextmenu` listeners; `final/style.css`, the gestures rules; `shared/koi.js`, `KoiMark` constructor. Theme: dashboard browser-event quirks. Recorded in `HANDOFF.md` (Drag to select: `touch-action`, non-passive `touchmove`; Phones: the dotted koi uses `touch-action: none`).

    ```
    // once a touch gesture has started, the page must not scroll under it; a held press must not open the long-press menu
    ```

    ```
    /* gestures: rows keep vertical scrolling on touch; the checkbox column is the drag-to-select handle */
    ```

    ```
    // Mouse, pen and finger: on touch the canvas keeps the gesture (no page pan), dots follow the finger while it
    // drags, and the hole closes when it lifts (a touch has no hover, so it never sends a plain pointerleave).
    ```

15. `final/app.js`, the row `wheel` listener. Theme: dashboard browser-event quirks. Recorded in `HANDOFF.md` (Swipe to delete: "call `preventDefault` so the browser does not go back").

    ```
    // and no back-navigation swipe
    ```

16. `final/app.js`, the document `click` listeners for views and tabs. Theme: dashboard browser-event quirks. Recorded in stage 78 ("Found while testing: A's tab click handler matched the app container's own `data-tab` attribute"). `web/src/dashboard.ts` keeps the narrow selector, uncommented.

    ```
    // only real view links: #app carries data-view (the current view) too
    ```

    ```
    // only real tab controls: #app also carries data-tab (the current tab) and must not count as one
    ```

## Excuses

None. No comment in the area excuses a shortcut. The prototype's simulations (`createHost`, sample files, `NOW`/`simNow`, the fixed `Asia/Singapore` zone, the simulated link speeds) are deliberate, and `HANDOFF.md` already tells the porting stage to replace them. `web/` did: it uses the real service and the browser's own time zone. No issue is proposed. The prototype is frozen, so even a real shortcut here would not merit a fix unless it also lived on in `web/`.

## Kept

None. Nothing outside the repository reads these files' text. `git grep` finds no test, script or build step that reads `design/explorations/` code: only `.prettierignore` names its asset folders, and `README.md` describes `design/` in one line.

## Verification

- Inventory check: each of the 196 inventoried comments was matched against its line at `8ae8e88` before deletion. Afterwards, a grep for `//`, `/*` and `<!--` across the area found two comments the inventory missed (above), and they were deleted. A final grep finds no comment left in the area; the only `//` left is inside string literals such as `http://www.w3.org/2000/svg`.
- Every removed line is a comment or a blank line it left. The 28 modified lines differ from the original only by a removed trailing comment, checked by reading `git diff -U0 -- design/explorations/`. There are no doubled blank lines, no blank line at the start or end of a file, and no new blank line after `{` or before `}` (checked with awk against the original).
- `node --check` passes on `final/app.js`, `shared/koi.js`, `shared/storagi.js` and `shared/brand/mark.js`.
- Contrast claims were checked with the WCAG formula: `#a3a3a3` and `#858585` on `#111214` are 7.43:1 and 5.08:1; `#3fc07a` and `#f2555a` on black are 9.03:1 and 6.22:1; `#ff7a59` on black is 8.18:1, not the 6.9:1 the comment said.
- Counts: 198 comments, 169 ledger rows. Each ledger row is one comment, and consecutive `//` lines count as one. Tautology 142, Stale 5, Excuse 0, Decision Record 22 (4 not recorded elsewhere, 18 already recorded), Kept 0.
- `git diff --numstat -- design/explorations/`:

  | Added | Removed | File                 |
  | ----- | ------- | -------------------- |
  | 8     | 60      | final/app.js         |
  | 0     | 4       | final/index.html     |
  | 2     | 32      | final/style.css      |
  | 0     | 3       | shared/brand/mark.js |
  | 13    | 56      | shared/koi.js        |
  | 1     | 28      | shared/storagi.js    |
  | 4     | 29      | shared/tokens.css    |

  The diff removes 212 lines and adds back 28 with their trailing comments stripped, so the area shrinks by 184 lines.

- Not run, as the brief directs: Prettier, tests, builds and type checks. The prototype was not opened in a browser, because only comments changed.

## Findings and limitations

- **Inventory gap (other areas).** The inventory script collects comment ranges at AST node positions, so a comment that is the last thing before a closing `}` is missed. A rerun over `8ae8e88` that also visits tokens (`getChildren`) finds 12 such comments: the two here, plus `cli/src/storagi.ts:262`, `server/src/agents.ts:117`, `server/src/app.ts:213`, `web/src/deferred-delete.ts:13` and `:55`, `web/src/gestures.ts:78`, `web/src/koi.ts:876`, `web/src/request.ts:20`, `web/src/text-shelf.ts:193` and `web/tests/deferred-delete.test.ts:244`. The lint ratchet should count with the linter itself, not this inventory.
- Many prototype comments have identical copies in `web/` (`web/src/koi.ts`, `web/src/mark.ts`, `web/src/tokens.css`, `web/src/locked.html`, `web/src/preferences.ts`). Decision records 4 to 9 and 12 above should be merged with stage 298's entries for the same text rather than recorded twice.
- `web/src/style.css` has a `@media (prefers-reduced-motion: reduce)` block at `8ae8e88`, while `web/src/tokens.css` says there is deliberately no such override. That is outside this area and not checked further; stage 298 or the coordinator may want to confirm the block only covers something other than the koi and interface transitions.

## Handoff

The coordinator receives the uncommitted deletions in `design/explorations/` and this record. Decision records 1 to 4 need ADR text, under the themes "dashboard browser-event quirks" and "brand mark bitmap". The rest are already recorded where named. No issues are needed from this area.
