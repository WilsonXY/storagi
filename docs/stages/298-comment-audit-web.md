# 298: Comment audit, web

- Status: completed (uncommitted; the coordinator integrates and commits)
- Started / completed: 2026-12-06 (Asia/Kuala_Lumpur)
- Coordinator thread: see stage 295
- Agent/task: Claude Code subagent `a61463928aa302226` ("Comment audit web")
- Provider/model/effort: Claude `claude-opus-5-5`, effort high, confirmed from this agent's own session log (subagent metadata and per-turn `effort: high`)
- Workspace/branch and starting commit: `t3/audit-delete-comments` from `main` at `8ae8e88`
- Scope and acceptance criteria: every comment in tracked `web/` code (TypeScript, CSS, HTML, tests, Vite configs; not Markdown or JSON) is classified in the ledger as Tautology, Stale, Excuse or Decision Record and acted on per the stage 295 brief. Only comment lines and the blank lines they leave are removed. Prettier runs on the changed TypeScript, CSS and HTML files (not `web/src/mark.ts`, which `.prettierignore` excludes). Issue drafts and verbatim Decision Records are recorded here. Nothing is committed.

## Decisions

- **Inventory.** The coordinator's inventory listed 320 comments in `web/`. It reads TypeScript comment ranges only at each node's start, so it missed seven trailing comments: `web/src/deferred-delete.ts:13` and `:55`, `web/src/gestures.ts:78`, `web/src/koi.ts:876`, `web/src/request.ts:20`, `web/src/text-shelf.ts:193` and `web/tests/deferred-delete.test.ts:244`. A rescan using TypeScript comment ranges at both ends of every node and token found 327. Those 327 are the ledger. CSS and HTML were matched by `/* */` and `<!-- -->`. `web/index.html` and `web/public/favicon.svg` have no comments.
- **Stated elsewhere counts as Tautology** when the place is a README, the glossary or an ADR (for example the `src/request.ts` rules and the deferred-delete lifecycle in `web/README.md`). When a comment meets the ADR bar and an ADR already holds it, it is listed as a Decision Record that is "already recorded", so the coordinator can see it.
- **Design-exploration notes are not where a decision belongs.** `design/explorations/HANDOFF.md` and `REFERENCES.md` already describe several of these choices (fonts, canvas readback, motion). Because that folder is kept as history, the comments are still listed as Decision Records, with a pointer to those notes.
- **Test step labels** (`// A quick tap shows nothing.` before the assertions) are Tautology: the assertions and the test name say the same thing.
- **Kept:** one Vitest directive (see Kept).

## Changes

Only comments were deleted, in 34 files under `web/` (`git diff --stat -- web`: 34 files, 34 insertions, 339 deletions). The 34 "insertions" are lines whose trailing comment was cut: the code stays and only ` // ...` or ` /* ... */` goes. The removed lines are 302 whole comment lines and 3 blank lines left behind (above `@font-face` at the top of `web/src/tokens.css`, at the end of `web/src/tokens.css`, and at the top of `web/src/style.css`). `web/src/mark.ts` lost its three-line header without Prettier. HTML comments in `web/src/shelf.html` and `web/src/locked.html` were deleted. Those files are imported with `?raw` and set as `innerHTML`, and no code or test reads their comment nodes (no `childNodes`/`firstChild` on those roots).

## Verification

- `node_modules/.bin/prettier --write` on the 33 changed TS/CSS/HTML files (all except `web/src/mark.ts`): every file `(unchanged)`, so the deletions left valid syntax that is already formatted. TypeScript files can't be checked with `node --check`, and the brief rules out typecheck and tests here, so the coordinator's remote `npm run check` is the behavioural check.
- A script read `git diff -U0 -- web` and checked that every removed line is a comment, a block-comment continuation or blank, and that every added line is a removed line with its trailing comment cut. The only lines it flagged were inner lines of the multi-line block comments at `web/src/style.css:1-3` and `web/src/tokens.css:1-7`, which are comment text.
- A rescan of the working tree finds one comment left in `web/`: the kept `// @vitest-environment node`.
- `git grep` for tests or scripts that read `web/` source text found only `?raw` imports of `shelf.html` into `innerHTML` (`web/src/dashboard.ts`, `web/tests/retention-setting.test.ts`, `web/tests/text-shelf.test.ts`, `web/tests/transfer-view.test.ts`). None of them match comment text, take snapshots or count lines. `web/tests/font-build.test.ts` builds the CSS and checks fonts and `@font-face`, not comments.
- Counts per kind (ledger rows / individual comments): Tautology 269 / 284, Stale 5 / 10, Excuse 4 / 4, Decision Record 22 / 28, Kept 1 / 1. Total 301 rows, 327 comments. (The coordinator reclassified the three contrast notes after review; see stage 300.)
- `git diff --numstat -- web` (added, removed):

```text
1	8	web/src/agents.ts
2	16	web/src/dashboard.ts
3	11	web/src/deferred-delete.ts
0	3	web/src/formatting.ts
2	10	web/src/gestures.ts
0	30	web/src/hover-preview.ts
12	56	web/src/koi.ts
0	2	web/src/locked.html
0	3	web/src/mark.ts
0	1	web/src/preferences.ts
1	6	web/src/refresh.ts
4	9	web/src/request.ts
0	8	web/src/retention-setting.ts
0	3	web/src/shelf.html
2	46	web/src/style.css
0	6	web/src/text-shelf.ts
4	28	web/src/tokens.css
0	2	web/src/transfer-metrics.ts
0	1	web/src/transfer-view.ts
0	3	web/src/transfers.ts
0	5	web/src/ui.ts
0	1	web/tests/agents.test.ts
0	50	web/tests/dashboard.test.ts
1	3	web/tests/deferred-delete.test.ts
2	3	web/tests/formatting.test.ts
0	3	web/tests/hover-preview.test.ts
0	2	web/tests/refresh.test.ts
0	3	web/tests/request.test.ts
0	3	web/tests/retention-setting.test.ts
0	3	web/tests/session-resume.test.ts
0	3	web/tests/text-shelf.test.ts
0	4	web/tests/transfers.test.ts
0	3	web/tests/vite.mock.config.ts
0	1	web/vite.config.ts
```

Net 305 lines shorter. Not run here: tests, typecheck and build (they are for the coordinator's remote check).

## Findings and limitations

- **A second tool directive.** `web/tests/font-build.test.ts:1` is `// @vitest-environment node`, which Vitest reads to run that one file in Node instead of jsdom. Stage 295 says nothing but Actions pins is a directive, so this is a second exemption the lint rule must allow.
- **A recorded decision that has drifted.** `web/src/tokens.css:414-415` said "interface transitions always play" and that there is "deliberately no prefers-reduced-motion override". `web/src/style.css` now ends with `@media (prefers-reduced-motion: reduce)`, which turns off the panel transitions of `.body`, `.details` and `#nav-transfers`. So the comment was Stale, and `design/explorations/HANDOFF.md` (Settings → Swimming koi row) is out of date in the same way. The decision that still holds, in `web/src/preferences.ts`, is narrower: the koi motion switch ignores the OS setting.
- **Two comments contradicted each other** about touch `pointerleave`. `web/src/koi.ts:725` said a touch "never sends a plain pointerleave", and `web/tests/dashboard.test.ts:1425` said "a touch sends pointerleave after pointerup". Both were deleted (Tautology), so nothing in the code makes either claim now.
- **Uncertain calls** where a second opinion would help:
  - The contrast tokens (`web/src/tokens.css:41`, `:47`, `:51`) were listed as Decision Records, but they may be below the ADR bar. (The coordinator later reclassified them as Tautology and Stale; see the ledger.)
  - So may the smaller browser quirks: `web/src/gestures.ts:71` and `:305`, `web/src/transfers.ts:185`, `web/src/style.css:2315` and `web/src/tokens.css:407`.
  - `web/src/text-shelf.ts:316` and `web/src/dashboard.ts:228` are listed as one Excuse (held renders). You could read them as plain explanations instead.

## Handoff

The coordinator receives:

- the uncommitted deletions in `web/`;
- 25 Decision Record rows (22 after the coordinator's review reclassification) grouped under nine proposed ADR themes below, three of them already recorded in part;
- three issue drafts covering the four Excuse rows;
- one Kept directive.

Nothing in `docs/adr/` or outside `web/` was edited, apart from this record.

## Ledger

Lines are at the starting commit `8ae8e88`.

| File                                  | Line      | Kind            | Reason                                                           |
| ------------------------------------- | --------- | --------------- | ---------------------------------------------------------------- |
| `web/src/agents.ts`                   | 9         | Tautology       | Module purpose; file and exports show it                         |
| `web/src/agents.ts`                   | 13        | Tautology       | Restates what `access` returns                                   |
| `web/src/agents.ts`                   | 39        | Tautology       | Restates what `permissions` builds                               |
| `web/src/agents.ts`                   | 124       | Tautology       | Explains a call; agents test covers it                           |
| `web/src/agents.ts`                   | 183-184   | Tautology       | Narrates the setTimeout body below it                            |
| `web/src/agents.ts`                   | 256       | Tautology       | Code shows 404 is ignored                                        |
| `web/src/agents.ts`                   | 276       | Tautology       | Restates what `reset` does                                       |
| `web/src/dashboard.ts`                | 35        | Tautology       | Type shows both fields are optional                              |
| `web/src/dashboard.ts`                | 183       | Tautology       | onload handler shows the swap                                    |
| `web/src/dashboard.ts`                | 224       | Tautology       | Restates `hidden`; Undo toast is visible below                   |
| `web/src/dashboard.ts`                | 226       | Tautology       | Restates `counting` alias of `deletes.has`                       |
| `web/src/dashboard.ts`                | 228       | Excuse          | Excuses live filter for stale render during swipes               |
| `web/src/dashboard.ts`                | 235       | Decision Record | Leaving during grace sends DELETEs with keepalive                |
| `web/src/dashboard.ts`                | 236       | Excuse          | Known 256-keepalive drop; bulk endpoint deferred                 |
| `web/src/dashboard.ts`                | 302       | Tautology       | Narrates the scroll listener                                     |
| `web/src/dashboard.ts`                | 311       | Tautology       | Narrates the AutoRefresh callback                                |
| `web/src/dashboard.ts`                | 319       | Tautology       | Narrates the failure filter below                                |
| `web/src/dashboard.ts`                | 436       | Tautology       | Narrates the focus-restore block                                 |
| `web/src/dashboard.ts`                | 592       | Tautology       | Narrates the change listener                                     |
| `web/src/dashboard.ts`                | 610       | Decision Record | HTML legacy-canceled-activation forces label-only cancel         |
| `web/src/dashboard.ts`                | 622       | Tautology       | Trailing label; the guard above shows it                         |
| `web/src/dashboard.ts`                | 706       | Decision Record | Save picker needs transient user activation                      |
| `web/src/dashboard.ts`                | 998       | Tautology       | Code shows the open-dialog guard                                 |
| `web/src/deferred-delete.ts`          | 4         | Tautology       | Field name and type say it                                       |
| `web/src/deferred-delete.ts`          | 13        | Tautology       | Optional timer field; stop() shows it                            |
| `web/src/deferred-delete.ts`          | 15-16     | Tautology       | Lifecycle already in web/README.md and GLOSSARY                  |
| `web/src/deferred-delete.ts`          | 23        | Tautology       | 404/410 rule already in web/README.md                            |
| `web/src/deferred-delete.ts`          | 39        | Tautology       | Narrates the bulk render guard                                   |
| `web/src/deferred-delete.ts`          | 42        | Decision Record | Concurrent DELETEs so unload sends them all                      |
| `web/src/deferred-delete.ts`          | 55        | Tautology       | Narrates the error normalisation below                           |
| `web/src/deferred-delete.ts`          | 87        | Tautology       | Restates `has`                                                   |
| `web/src/deferred-delete.ts`          | 92        | Tautology       | Code shows the undefined branch                                  |
| `web/src/deferred-delete.ts`          | 97        | Tautology       | Narrates queue merging logic                                     |
| `web/src/formatting.ts`               | 1         | Tautology       | Prototype history; exports show units and zones                  |
| `web/src/formatting.ts`               | 30        | Tautology       | Name `localDay` says it; DST test guards it                      |
| `web/src/formatting.ts`               | 49        | Tautology       | Return type and regex show the split                             |
| `web/src/gestures.ts`                 | 9         | Tautology       | Field doc; usage in pointerdown shows it                         |
| `web/src/gestures.ts`                 | 16        | Tautology       | Optional `selection` parameter shows it                          |
| `web/src/gestures.ts`                 | 71        | Decision Record | Delete registered on release to avoid races                      |
| `web/src/gestures.ts`                 | 78        | Tautology       | Trailing note on an unconditional render                         |
| `web/src/gestures.ts`                 | 164       | Decision Record | Browser keeps old selection over non-selectable chrome           |
| `web/src/gestures.ts`                 | 172       | Tautology       | Mouse swipe on blank area already in README                      |
| `web/src/gestures.ts`                 | 192       | Tautology       | Tap-then-drag; condition shows it, tests cover it                |
| `web/src/gestures.ts`                 | 224       | Tautology       | Distance check shows it                                          |
| `web/src/gestures.ts`                 | 236       | Decision Record | Chrome scrolls and pointercancels without touchstart handling    |
| `web/src/gestures.ts`                 | 305       | Decision Record | Unreleased gesture must never commit a delete                    |
| `web/src/hover-preview.ts`            | 3         | Tautology       | Feature already in README and GLOSSARY Hover preview             |
| `web/src/hover-preview.ts`            | 4         | Decision Record | Previews rely on image/video sniffing of octet-stream            |
| `web/src/hover-preview.ts`            | 7         | Tautology       | Restates function signature                                      |
| `web/src/hover-preview.ts`            | 18        | Tautology       | Parameter doc; name and dashboard caller show it                 |
| `web/src/hover-preview.ts`            | 20        | Tautology       | Parameter doc; name shows it                                     |
| `web/src/hover-preview.ts`            | 22        | Decision Record | Raw fetch deliberately bypasses the request module               |
| `web/src/hover-preview.ts`            | 40        | Tautology       | WeakMap keyed per video shows it                                 |
| `web/src/hover-preview.ts`            | 45        | Tautology       | Restates `previewable`                                           |
| `web/src/hover-preview.ts`            | 66        | Tautology       | Restates `cancelLoad`                                            |
| `web/src/hover-preview.ts`            | 77        | Tautology       | Narrates the video teardown below                                |
| `web/src/hover-preview.ts`            | 85-86     | Tautology       | Narrates `place` geometry                                        |
| `web/src/hover-preview.ts`            | 111       | Tautology       | `loading !== load` guard shows it                                |
| `web/src/hover-preview.ts`            | 121       | Excuse          | Cache capped by count, not bytes                                 |
| `web/src/hover-preview.ts`            | 125       | Tautology       | Narrates `failed`                                                |
| `web/src/hover-preview.ts`            | 152       | Tautology       | loop and timeupdate code show it                                 |
| `web/src/hover-preview.ts`            | 161-162   | Decision Record | Owner's 6 s video download cap                                   |
| `web/src/hover-preview.ts`            | 188       | Tautology       | Narrates the bounded reader loop                                 |
| `web/src/hover-preview.ts`            | 204       | Tautology       | `stream: true` option shows it                                   |
| `web/src/hover-preview.ts`            | 217       | Tautology       | Restates `placeholder` guard                                     |
| `web/src/hover-preview.ts`            | 224       | Tautology       | Narrates `nameId` hit test                                       |
| `web/src/hover-preview.ts`            | 235-236   | Tautology       | Long press already in GLOSSARY; code shows gesturing check       |
| `web/src/hover-preview.ts`            | 256       | Tautology       | Narrates dismissedId reset                                       |
| `web/src/hover-preview.ts`            | 270       | Tautology       | Restates the 300 ms timer                                        |
| `web/src/hover-preview.ts`            | 272       | Tautology       | Restates the 200 ms timer                                        |
| `web/src/hover-preview.ts`            | 281       | Tautology       | Restates `listOrder`                                             |
| `web/src/hover-preview.ts`            | 288       | Tautology       | Restates `dismiss`                                               |
| `web/src/hover-preview.ts`            | 293       | Tautology       | Usage note; dashboard caller shows the pairing                   |
| `web/src/koi.ts`                      | 1-5       | Stale           | "Design exploration" label is gone; credits in REFERENCES.md     |
| `web/src/koi.ts`                      | 8-9       | Tautology       | Narrates the glyph rendering approach                            |
| `web/src/koi.ts`                      | 114       | Tautology       | Parameter range note for `halfWidth`                             |
| `web/src/koi.ts`                      | 124       | Tautology       | Restates `spine` parameters                                      |
| `web/src/koi.ts`                      | 153       | Tautology       | Restates `at(s, u)`                                              |
| `web/src/koi.ts`                      | 167       | Tautology       | Section label in draw order                                      |
| `web/src/koi.ts`                      | 191       | Tautology       | Section label `body`                                             |
| `web/src/koi.ts`                      | 226       | Tautology       | Divider banner                                                   |
| `web/src/koi.ts`                      | 255-257   | Tautology       | Duplicates the `PondOptions` type                                |
| `web/src/koi.ts`                      | 301       | Tautology       | Narrates the pointerup listener                                  |
| `web/src/koi.ts`                      | 310       | Tautology       | Narrates the splash listener                                     |
| `web/src/koi.ts`                      | 321-322   | Tautology       | Narrates the ResizeObserver                                      |
| `web/src/koi.ts`                      | 329       | Tautology       | Narrates the font-load re-measure                                |
| `web/src/koi.ts`                      | 345       | Tautology       | Narrates the startle loop                                        |
| `web/src/koi.ts`                      | 454       | Tautology       | Narrates the fear steering                                       |
| `web/src/koi.ts`                      | 481       | Tautology       | Narrates `stepWaves`                                             |
| `web/src/koi.ts`                      | 505       | Tautology       | Narrates the still-pond early return                             |
| `web/src/koi.ts`                      | 524       | Tautology       | Section label for ripples                                        |
| `web/src/koi.ts`                      | 600       | Tautology       | Trailing label for a local                                       |
| `web/src/koi.ts`                      | 607       | Tautology       | Trailing sign convention of `off`                                |
| `web/src/koi.ts`                      | 628       | Tautology       | Trailing label for an alpha check                                |
| `web/src/koi.ts`                      | 647-648   | Tautology       | Describes wave glyphs the code draws                             |
| `web/src/koi.ts`                      | 649       | Tautology       | Restates WAVE.life                                               |
| `web/src/koi.ts`                      | 663       | Tautology       | Divider banner                                                   |
| `web/src/koi.ts`                      | 664       | Stale           | Names brand/mark.js; data is web/src/mark.ts                     |
| `web/src/koi.ts`                      | 665       | Tautology       | Trailing description of random grey                              |
| `web/src/koi.ts`                      | 667-668   | Tautology       | Narrates the box blur                                            |
| `web/src/koi.ts`                      | 709-710   | Stale           | Names brand/mark.js; data is web/src/mark.ts                     |
| `web/src/koi.ts`                      | 724-725   | Tautology       | Narrates touchAction and pointer listeners                       |
| `web/src/koi.ts`                      | 808       | Tautology       | Trailing label for a luminance cut                               |
| `web/src/koi.ts`                      | 823-824   | Decision Record | Canvas readback avoided: browser privacy noise                   |
| `web/src/koi.ts`                      | 839       | Tautology       | Narrates the jittered grid                                       |
| `web/src/koi.ts`                      | 847       | Tautology       | Trailing note on a brightness lift                               |
| `web/src/koi.ts`                      | 858       | Tautology       | Option flag; the look is in HANDOFF.md                           |
| `web/src/koi.ts`                      | 876       | Tautology       | Trailing note on draw order                                      |
| `web/src/koi.ts`                      | 916       | Tautology       | Trailing note on a noise branch                                  |
| `web/src/koi.ts`                      | 943       | Tautology       | Trailing label `flicker`                                         |
| `web/src/koi.ts`                      | 951       | Tautology       | Divider banner                                                   |
| `web/src/koi.ts`                      | 952       | Tautology       | Describes `orbitLoader`; REFERENCES.md row 9a                    |
| `web/src/koi.ts`                      | 1018-1019 | Tautology       | Describes `orbitAt` path and return                              |
| `web/src/koi.ts`                      | 1024      | Tautology       | Trailing angle labels                                            |
| `web/src/koi.ts`                      | 1033      | Tautology       | Trailing angle label                                             |
| `web/src/locked.html`                 | 1         | Tautology       | Section label; class `locked` says it                            |
| `web/src/locked.html`                 | 3         | Tautology       | Decoy is static markup; HANDOFF.md records it                    |
| `web/src/mark.ts`                     | 1-3       | Decision Record | Encoded mark provenance and regeneration recipe                  |
| `web/src/preferences.ts`              | 1         | Decision Record | Koi motion ignores OS reduced-motion by choice                   |
| `web/src/refresh.ts`                  | 2         | Tautology       | Field doc; name and default show it                              |
| `web/src/refresh.ts`                  | 6         | Tautology       | Field doc; listeners show it                                     |
| `web/src/refresh.ts`                  | 14        | Tautology       | Visibility guard shows it                                        |
| `web/src/refresh.ts`                  | 40-41     | Tautology       | Narrates `now()` coalescing; refresh tests cover it              |
| `web/src/refresh.ts`                  | 51        | Tautology       | Explains `await Promise.resolve()` placement                     |
| `web/src/request.ts`                  | 1-2       | Tautology       | Module rules already in web/README.md                            |
| `web/src/request.ts`                  | 4         | Tautology       | CSRF rule already in web/README.md                               |
| `web/src/request.ts`                  | 9         | Tautology       | 507 rule already in web/README.md                                |
| `web/src/request.ts`                  | 15        | Tautology       | Field doc; JSON.stringify shows it                               |
| `web/src/request.ts`                  | 18        | Tautology       | Field doc; usage shows it                                        |
| `web/src/request.ts`                  | 19        | Tautology       | Field doc; name shows it                                         |
| `web/src/request.ts`                  | 20        | Tautology       | Field doc; usage shows it                                        |
| `web/src/request.ts`                  | 32        | Tautology       | Field name `keepalive` says it                                   |
| `web/src/retention-setting.ts`        | 2         | Tautology       | Module purpose already in web/README.md                          |
| `web/src/retention-setting.ts`        | 11        | Tautology       | Parameter doc; return type shows it                              |
| `web/src/retention-setting.ts`        | 13        | Tautology       | Parameter doc; name shows it                                     |
| `web/src/retention-setting.ts`        | 15        | Tautology       | Parameter doc; name shows it                                     |
| `web/src/retention-setting.ts`        | 234       | Tautology       | Restates `owns`                                                  |
| `web/src/retention-setting.ts`        | 236       | Tautology       | Restates `takesKey`                                              |
| `web/src/retention-setting.ts`        | 246       | Tautology       | Narrates `listed`                                                |
| `web/src/retention-setting.ts`        | 254       | Tautology       | Restates `reset`                                                 |
| `web/src/shelf.html`                  | 1         | Tautology       | Section label; id `shelf-app` says it                            |
| `web/src/shelf.html`                  | 680       | Tautology       | Dialog id and agents.ts show it                                  |
| `web/src/shelf.html`                  | 701       | Tautology       | Dialog id; duplicates transfers.ts comment                       |
| `web/src/style.css`                   | 1-3       | Tautology       | Layout restated from the grid rules below                        |
| `web/src/style.css`                   | 49        | Tautology       | Divider banner                                                   |
| `web/src/style.css`                   | 69        | Tautology       | Trailing note on a translucent background                        |
| `web/src/style.css`                   | 103       | Tautology       | Selector name says it; HANDOFF.md records decoy                  |
| `web/src/style.css`                   | 225       | Tautology       | Divider banner                                                   |
| `web/src/style.css`                   | 239       | Tautology       | Divider banner                                                   |
| `web/src/style.css`                   | 326       | Tautology       | Selectors `.meter, .blocks` say it                               |
| `web/src/style.css`                   | 393       | Tautology       | Selector `.confirm-pop` says it                                  |
| `web/src/style.css`                   | 435       | Tautology       | Selector `dialog.paste-confirm` says it                          |
| `web/src/style.css`                   | 614       | Tautology       | Divider banner                                                   |
| `web/src/style.css`                   | 718       | Tautology       | Selector and opacity say it                                      |
| `web/src/style.css`                   | 759       | Tautology       | Selector `.save-tick` says it                                    |
| `web/src/style.css`                   | 828       | Tautology       | Selector `.agent-perms` says it                                  |
| `web/src/style.css`                   | 877       | Tautology       | Pseudo-element rule shows it                                     |
| `web/src/style.css`                   | 896       | Tautology       | Colour rule shows it                                             |
| `web/src/style.css`                   | 942       | Tautology       | Radius rule shows it                                             |
| `web/src/style.css`                   | 951       | Tautology       | Inset shadows show it                                            |
| `web/src/style.css`                   | 1004      | Tautology       | Transition rules show it                                         |
| `web/src/style.css`                   | 1090      | Tautology       | Overflow and scrollbar rules show it                             |
| `web/src/style.css`                   | 1127      | Tautology       | Divider banner                                                   |
| `web/src/style.css`                   | 1141      | Tautology       | user-select rule shows it                                        |
| `web/src/style.css`                   | 1157      | Tautology       | Positioning rules show it                                        |
| `web/src/style.css`                   | 1214      | Tautology       | Trailing note; overflow rule shows it                            |
| `web/src/style.css`                   | 1331      | Tautology       | touch-action rules show it                                       |
| `web/src/style.css`                   | 1345      | Tautology       | Swipe rules show it                                              |
| `web/src/style.css`                   | 1388      | Tautology       | Positioning rules show it                                        |
| `web/src/style.css`                   | 1500      | Tautology       | Offline selectors show it                                        |
| `web/src/style.css`                   | 1521      | Tautology       | Divider banner                                                   |
| `web/src/style.css`                   | 1750      | Tautology       | Divider banner                                                   |
| `web/src/style.css`                   | 1792      | Tautology       | Divider banner over a media query                                |
| `web/src/style.css`                   | 1834      | Tautology       | Divider banner over a media query                                |
| `web/src/style.css`                   | 1917      | Tautology       | Phone list-head rules show it                                    |
| `web/src/style.css`                   | 2048      | Tautology       | Media query and selector show it                                 |
| `web/src/style.css`                   | 2064      | Tautology       | Toast transition rules show it                                   |
| `web/src/style.css`                   | 2093      | Tautology       | Sticky rule shows it                                             |
| `web/src/style.css`                   | 2103      | Tautology       | Pseudo-element rule shows it                                     |
| `web/src/style.css`                   | 2126      | Tautology       | Offline override shows it                                        |
| `web/src/style.css`                   | 2130      | Tautology       | Banner rules show it                                             |
| `web/src/style.css`                   | 2202      | Tautology       | Selector `.hover-preview` says it                                |
| `web/src/style.css`                   | 2225      | Tautology       | user-select and touch-callout properties say it                  |
| `web/src/style.css`                   | 2251      | Tautology       | Text-tab selectors show it                                       |
| `web/src/style.css`                   | 2315      | Decision Record | Transparent borders, not padding, for textarea insets            |
| `web/src/style.css`                   | 2524      | Tautology       | Selector shows the reuse                                         |
| `web/src/text-shelf.ts`               | 26        | Tautology       | Parameter doc; name and dashboard caller show it                 |
| `web/src/text-shelf.ts`               | 87-88     | Decision Record | Keep Text nodes on refresh; already in ADR 0004                  |
| `web/src/text-shelf.ts`               | 193       | Tautology       | Narrates absent error clearing                                   |
| `web/src/text-shelf.ts`               | 316       | Excuse          | Duplicates render's button toggling during swipes                |
| `web/src/text-shelf.ts`               | 339       | Tautology       | Parameter doc; body shows it                                     |
| `web/src/tokens.css`                  | 1-7       | Decision Record | Two faces: figures in mono, words in Leon Sans                   |
| `web/src/tokens.css`                  | 9-10      | Decision Record | Self-host full JetBrains Mono for block glyphs                   |
| `web/src/tokens.css`                  | 33        | Tautology       | Section label for tokens                                         |
| `web/src/tokens.css`                  | 41        | Tautology       | Measured contrast; a fact, below the ADR bar (coordinator)       |
| `web/src/tokens.css`                  | 45        | Tautology       | Token names and values say it                                    |
| `web/src/tokens.css`                  | 47        | Stale           | Says 6.9:1; `#ff7a59` on black is 8.2:1 (coordinator)            |
| `web/src/tokens.css`                  | 50        | Tautology       | Token name says it                                               |
| `web/src/tokens.css`                  | 51        | Tautology       | Measured contrast; a fact, below the ADR bar (coordinator)       |
| `web/src/tokens.css`                  | 55        | Tautology       | Token value says it                                              |
| `web/src/tokens.css`                  | 56        | Tautology       | Section label for tokens                                         |
| `web/src/tokens.css`                  | 67        | Tautology       | Token values say it                                              |
| `web/src/tokens.css`                  | 72        | Tautology       | Provenance of one easing value                                   |
| `web/src/tokens.css`                  | 147       | Tautology       | Divider banner                                                   |
| `web/src/tokens.css`                  | 237       | Tautology       | Divider banner; credit in REFERENCES.md                          |
| `web/src/tokens.css`                  | 286       | Tautology       | Divider banner; credit in REFERENCES.md                          |
| `web/src/tokens.css`                  | 366       | Tautology       | Divider banner                                                   |
| `web/src/tokens.css`                  | 407       | Decision Record | Font shorthand resets tabular figures                            |
| `web/src/tokens.css`                  | 414-415   | Stale           | style.css now has a reduced-motion rule; names shared/storagi.js |
| `web/src/transfer-metrics.ts`         | 1         | Tautology       | Class and method names say it                                    |
| `web/src/transfer-metrics.ts`         | 38        | Tautology       | Narrates the interpolation loop                                  |
| `web/src/transfer-view.ts`            | 47        | Tautology       | Narrates `pausable` filter                                       |
| `web/src/transfers.ts`                | 80        | Decision Record | Stop before tus drops the saved resume URL                       |
| `web/src/transfers.ts`                | 181       | Tautology       | Paste confirmation; dialog and code show it                      |
| `web/src/transfers.ts`                | 185       | Decision Record | Dialog close fires a task later                                  |
| `web/src/ui.ts`                       | 29        | Tautology       | Narrates the toast queue                                         |
| `web/src/ui.ts`                       | 106-107   | Decision Record | Folders only distinguishable by webkitGetAsEntry                 |
| `web/src/ui.ts`                       | 142       | Tautology       | Paste upload already in README Features                          |
| `web/src/ui.ts`                       | 147       | Tautology       | `typing` check shows it                                          |
| `web/vite.config.ts`                  | 7         | Tautology       | Already in web/README.md                                         |
| `web/tests/agents.test.ts`            | 251       | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 374       | Tautology       | Explains a jsdom navigation stub the code shows                  |
| `web/tests/dashboard.test.ts`         | 428       | Tautology       | Explains assertion timing; quirk recorded at dashboard.ts:610    |
| `web/tests/dashboard.test.ts`         | 646       | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1198      | Tautology       | Explains the mocked geometry set up below                        |
| `web/tests/dashboard.test.ts`         | 1236      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1291      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1311      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1318      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1333      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1402      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1411      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1417      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1421      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1425      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1428      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1434      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1441      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1448      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1464      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1529      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1534      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1540      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1550      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1555      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1560      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1568      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1623      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1636      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1642      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1652      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1657      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1727      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1810      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1814      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1819      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1831      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1871      | Tautology       | Describes the fixture the branch returns                         |
| `web/tests/dashboard.test.ts`         | 1904      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1909      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1917      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1930      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1934      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1939      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1950      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 1962      | Tautology       | Explains fake timers the code enables                            |
| `web/tests/dashboard.test.ts`         | 2001      | Tautology       | Explains an await the code shows                                 |
| `web/tests/dashboard.test.ts`         | 2018      | Tautology       | Explains an await the code shows                                 |
| `web/tests/dashboard.test.ts`         | 2103      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 2372      | Tautology       | Step label; the assertions below show it                         |
| `web/tests/dashboard.test.ts`         | 2411      | Tautology       | Explains the ordering await in the mock                          |
| `web/tests/deferred-delete.test.ts`   | 61        | Tautology       | Explains what the mock records                                   |
| `web/tests/deferred-delete.test.ts`   | 215       | Tautology       | Explains the render stub below                                   |
| `web/tests/deferred-delete.test.ts`   | 244       | Tautology       | Trailing note on a call-count assertion                          |
| `web/tests/font-build.test.ts`        | 1         | Kept            | Vitest directive; deleting it changes the test environment       |
| `web/tests/formatting.test.ts`        | 36        | Tautology       | Restates the assertion; vite.config.ts sets TZ                   |
| `web/tests/formatting.test.ts`        | 40        | Tautology       | Trailing note on a fixture date                                  |
| `web/tests/formatting.test.ts`        | 44        | Tautology       | Trailing note on a fixture date                                  |
| `web/tests/hover-preview.test.ts`     | 4         | Tautology       | Describes setup scope the imports show                           |
| `web/tests/hover-preview.test.ts`     | 99        | Tautology       | Step label; the assertions below show it                         |
| `web/tests/hover-preview.test.ts`     | 149       | Tautology       | Step label; the assertions below show it                         |
| `web/tests/refresh.test.ts`           | 80        | Tautology       | Step label; the assertions below show it                         |
| `web/tests/refresh.test.ts`           | 186       | Tautology       | Step label; the assertions below show it                         |
| `web/tests/request.test.ts`           | 51        | Tautology       | Step label; the assertions below show it                         |
| `web/tests/request.test.ts`           | 63        | Tautology       | Step label; the assertions below show it                         |
| `web/tests/request.test.ts`           | 134       | Tautology       | Step label; the assertions below show it                         |
| `web/tests/retention-setting.test.ts` | 7         | Tautology       | Describes setup scope the imports show                           |
| `web/tests/retention-setting.test.ts` | 28        | Tautology       | Explains jsdom dialog stubs the code shows                       |
| `web/tests/retention-setting.test.ts` | 59        | Tautology       | Step label; the assertions below show it                         |
| `web/tests/session-resume.test.ts`    | 10-11     | Tautology       | Describes the vi.mock; web/README.md records it                  |
| `web/tests/session-resume.test.ts`    | 369       | Tautology       | Step label; the assertions below show it                         |
| `web/tests/text-shelf.test.ts`        | 46        | Tautology       | Explains the stub passed below                                   |
| `web/tests/text-shelf.test.ts`        | 170       | Tautology       | Step label; the assertions below show it                         |
| `web/tests/text-shelf.test.ts`        | 359       | Tautology       | Step label; the assertions below show it                         |
| `web/tests/transfers.test.ts`         | 227       | Tautology       | Explains the conditional fixture field                           |
| `web/tests/transfers.test.ts`         | 263       | Tautology       | Explains jsdom dialog stubs the code shows                       |
| `web/tests/transfers.test.ts`         | 318       | Tautology       | Step label; the assertions below show it                         |
| `web/tests/transfers.test.ts`         | 350       | Tautology       | Step label; the assertions below show it                         |
| `web/tests/vite.mock.config.ts`       | 1         | Tautology       | Test-only status already in web/README.md                        |
| `web/tests/vite.mock.config.ts`       | 25        | Tautology       | Describes the fixture factory below                              |
| `web/tests/vite.mock.config.ts`       | 38        | Tautology       | Describes the fixture constant below                             |

## Decision records

All of these were deleted from the code. Each entry gives the location, the verbatim text, a proposed ADR theme and any existing record. Stage records are history, so they are named only as evidence.

### Theme A: Deferred delete on page close

1. `web/src/dashboard.ts`, `createDashboard`, comment above the `pagehide` listener. The README and GLOSSARY ("Deferred delete") already say that leaving sends the DELETEs; they don't say that keepalive is what makes it work. Background: stage 128.

```ts
// Refreshing or leaving during the grace counts as not undoing: send the DELETEs now, with keepalive so they outlive the page.
```

2. `web/src/deferred-delete.ts`, `deleteQueue`, inside `send` before `Promise.allSettled`. Not recorded.

```ts
// All at once: only requests started before unload are sent.
```

### Theme B: Row gestures never delete by accident

3. `web/src/gestures.ts`, `rowGestures` → `finishSwipe`. Not recorded.

```ts
// The delete is registered on release, not when the animation ends, so nothing (a bulk delete or its Undo) can race it.
```

4. `web/src/gestures.ts`, `rowGestures` → `cancel` (called on `pagehide`). Not recorded.

```ts
// An unreleased gesture is not a decision: leaving the page snaps it back instead of letting its timer commit later.
```

### Theme C: Browser behaviour the dashboard depends on

5. `web/src/dashboard.ts`, `createDashboard`, the `groups` click handler, `.lead` branch. Background: stages 118-119.

```ts
// Cancelling a click on the box makes the browser restore its old state after syncRows (HTML's legacy-canceled-activation), so only the label's click is cancelled.
```

6. `web/src/dashboard.ts`, `download`: the `showSaveFilePicker` call needs transient user activation. Not recorded.

```ts
const handle = picker({ suggestedName: f.name }); // Must run synchronously in the user's click.
```

7. `web/src/gestures.ts`, `rowGestures`, the `pointerdown` handler (mouse on blank Text chrome). Not recorded.

```ts
// Blank chrome is non-selectable, so the browser does not clear an old range for us.
```

8. `web/src/gestures.ts`, `rowGestures`, the `touchstart`/`touchmove` listeners. Background: stages 120-121.

```ts
// Painting from touchstart on stops Chrome from scrolling the page instead (and sending pointercancel).
```

9. `web/src/transfers.ts`, the paste confirmation `offer`. Not recorded.

```ts
// A closed dialog starts a fresh list. Browsers fire close a task later, so it can't do the reset.
```

10. `web/src/ui.ts`, `deliver` (drop and paste). Not recorded.

```ts
// A dropped or pasted folder arrives as a File; only its entry tells them apart.
// Without the entry API, everything is treated as a file.
```

11. `web/src/style.css`, the `.text-composer textarea` rule: transparent borders instead of padding. Not recorded.

```css
/* Native borders keep the editing insets outside its scrolling viewport. */
```

### Theme D: Hover preview loading

12. `web/src/hover-preview.ts`, module header. The server sends downloads as `application/octet-stream`. Background: stage 142.

```ts
// Browsers sniff <img> and <video> content, so the download URL works despite its octet-stream type.
```

13. `web/src/hover-preview.ts`, `createHoverPreview` options, `fetch`: deliberately bypasses `src/request.ts`. Not recorded.

```ts
// Raw fetch for the 4 KiB text read, not the request module: a failed read quietly means no preview, never a locked page or Offline.
```

14. `web/src/hover-preview.ts`, `showPreview`, the video branch (`videoCaps` timer). The owner's decision. Background: stages 142-146.

```ts
// Browsers keep downloading ahead of the loop, so the owner capped it: 6 s after the download starts, it stops.
// A video on show freezes on its current frame; one still loading is dropped without a preview.
```

### Theme E: Text refresh keeps existing cards

15. `web/src/text-shelf.ts`, `render`. **Already recorded** in [ADR 0004](../adr/0004-shared-adjustable-retention.md), Decision, last bullet: "existing Text cards refresh their expiry without replacing selectable content or focus". Do not copy it again.

```ts
// Keep existing nodes during polling: selecting text, scrolling and keyboard focus stay put.
// A card that leaves the list closes its confirmation, so it comes back with Copy and Delete.
```

### Theme F: Resume after session expiry (tus)

16. `web/src/transfers.ts`, the tus `onAfterResponse` hook. `web/README.md` records the behaviour ("Resume HEAD 401/403 responses preserve the saved tus URL") but not how it works: the hook throws before tus-js-client sees the response. Fits next to [ADR 0002](../adr/0002-tus-resumable-uploads.md).

```ts
// Stop before tus treats a rejected resume HEAD as a missing upload and removes its URL.
```

### Theme G: Motion follows the owner's switch, not the OS

17. `web/src/preferences.ts`, module header. Also in `design/explorations/HANDOFF.md` (Settings → Swimming koi). That note also says "interface transitions always play", which `web/src/style.css` no longer does (see Findings). The ADR should cover only the koi motion switch.

```ts
// Owner preferences only. The OS reduced-motion setting is deliberately not consulted.
```

### Theme H: The brand mark is baked data, never read back from a canvas

18. `web/src/mark.ts`, header of `MARK`. This is the only record of how to regenerate the bitmap. Not recorded elsewhere.

```ts
// The owner's mark (shared/brand/icon-512.png), cropped to the drawing and stored as a 179×196 grayscale bitmap,
// so the stippled KoiMark needs no image request (an image from another origin cannot be read back from a canvas).
// Regenerate if the mark changes: crop icon-512.png to pixels brighter than 30, halve, one byte per pixel.
```

19. `web/src/koi.ts`, `KoiMark.sampleMark`. Also in `design/explorations/HANDOFF.md` ("The dotted koi samples the baked bitmap rather than reading a canvas back...").

```ts
// Dots straight from the baked bitmap. Reading pixels back from a canvas is avoided on purpose: some browsers
// add random noise to canvas readback as a privacy measure, which turned the mark into static.
```

### Theme I: Type and colour foundation

20. `web/src/tokens.css`, file header. The font choice is also in `design/explorations/HANDOFF.md` (Fonts) and `design/explorations/REFERENCES.md` row 10. The ADR should keep the typography decision, not the "design exploration" label.

```css
/* Storagi design exploration — shared foundation.
   Base theme: T3 Code's pure-black dark theme (apps/web/src/index.css, pingdotgg/t3code):
   background #000, foreground #f1f3f7, accent surface #191a1d, border white 8%, muted #a3a3a3.
   T3's blue primary is replaced by one koi hue, used on data and the live transfer only.
   Type: Leon Sans 2.0 (variable, OFL) for words. It has proportional digits and no tnum,
   so every figure that updates (speed, ETA, size, counts) is set in the mono — which is also
   the face the ASCII layer is drawn in. Two faces, each with one job. */
```

21. `web/src/tokens.css`, above the first `@font-face`. Also in `design/explorations/HANDOFF.md` (Fonts).

```css
/* JetBrains Mono 2.304 (SIL OFL 1.1), self-hosted in full: Google Fonts' subsets leave out the block and box
   characters the ASCII layer draws with, and the fallback fonts that fill in for them have other widths. */
```

22-24. `web/src/tokens.css`, `:root` colour tokens (`--text`/`--muted`/`--faint`, `--koi-ink`, `--positive`/`--negative`). Reclassified by the coordinator after review (stage 300): the two ratio notes are Tautology and the `--koi-ink` ratio is Stale (8.2:1, not 6.9:1). Kept here for the record.

```css
/* ink: two greys that read apart, both >= 4.5:1 on #111214 */
--koi-ink: #ff7a59; /* koi as text on black, 6.9:1 */
/* status (T3's emerald / red, lifted for 4.5:1 on black) */
```

25. `web/src/tokens.css`, the `.kbd, .select-bar .count b, .toast .clock` rule. Not recorded.

```css
/* the font shorthand resets font-variant-numeric; restate tabular figures where shorthands are used */
```

## Excuses

These are drafts only, not filed.

### Draft 1: Leaving the page drops deletes beyond Chromium's keepalive limit

- **Where:** `web/src/dashboard.ts`, `createDashboard`, the `pagehide` listener (`deletes.flush()`, `texts.flush()`), which sends one keepalive `DELETE` per item through `web/src/deferred-delete.ts` `deleteQueue`.
- **Shortcut:** each item in its grace period is deleted with its own keepalive request. Chromium allows 256 keepalive requests per frame, so if more than that are pending when the page closes, the rest are silently dropped and those copies stay on the shelf.
- **Why it matters:** a bulk delete of many files followed by a reload or a closed tab leaves some of them undeleted, with no error shown.
- **Proposed fix:** add a bulk delete endpoint to the server (one request listing the ids) and use it from `deleteQueue` when flushing, so a close sends one keepalive request whatever the count. Cover it in the server contract and in the dashboard deferred-delete tests.
- **Deleted comment:**

```ts
// ponytail: Chromium allows 256 keepalive requests per frame; beyond that the rest are dropped and those copies stay. A bulk-delete endpoint lifts it.
```

### Draft 2: Hover preview cache is capped by count, not memory

- **Where:** `web/src/hover-preview.ts`, `createHoverPreview` → `showPreview` → `done`, the `previews` map.
- **Shortcut:** loaded image and text previews are kept in a map capped at 20 entries, oldest first. Downloads are `no-store`, so each cached element holds its decoded image in memory. Twenty large images can use a lot of memory on a phone.
- **Proposed fix:** bound the cache by an estimate of bytes (for example `naturalWidth × naturalHeight × 4` for images, text length for snippets), or a smaller cap on coarse pointers. Add a test that evicts once the byte budget is exceeded.
- **Deleted comment:**

```ts
// ponytail: keeps the 20 newest images and text snippets, since downloads are no-store; size it by bytes if memory matters.
```

### Draft 3: Renders held during a swipe force callers to patch around them

- **Where:** `web/src/gestures.ts` `rowGestures` sets `settling`, and `busy()` makes `render()` return early in `web/src/text-shelf.ts` (`render`) and `web/src/dashboard.ts` (the Inbox render). The workarounds are in `web/src/text-shelf.ts`, the card click handler for `data-text-delete`/`data-text-cancel` (it toggles the confirm, Delete and Copy buttons itself), and in `web/src/dashboard.ts` `selectable` (it re-filters `order` live because `order` and the DOM can be a render behind).
- **Shortcut:** instead of letting state changes render, each caller copies part of the render logic or re-derives state, so the list can get out of step with what `render()` would produce.
- **Proposed fix:** while a swipe settles, defer only the swiped row (or queue one render to run when `settling` clears and have every caller rely on it), then remove the hand-written button toggling and the live re-filter.
- **Deleted comments:**

```ts
// Shown here too: renders wait while a swipe settles, and focus needs the buttons now.
// Checked live, because `order` (and the DOM) can lag a render behind while a swipe settles.
```

## Kept

- `web/tests/font-build.test.ts:1`, `// @vitest-environment node`. This is a Vitest per-file directive, not a remark: it runs the production Vite build test in Node instead of the configured jsdom environment. Deleting it would change how the test runs. It should be exempt like the Actions version pins, and the lint rule must allow it.
