# Two typefaces: Leon Sans for words, a full JetBrains Mono for figures

Leon Sans 2.0 sets the words. It has proportional digits and no tabular figures, so every figure that updates (speed, ETA, size, counts) is set in JetBrains Mono, which is also the face the ASCII layer is drawn in (`web/src/tokens.css`).

## Consequences

- JetBrains Mono is self-hosted in full, not from Google Fonts: Google's subsets leave out the block and box characters the ASCII layer draws with, and fallback fonts for them have other widths. `web/tests/font-build.test.ts` checks the build ships it.
- The `font` shorthand resets `font-variant-numeric`, so rules that use a shorthand on figures restate tabular figures.

## Evidence

`design/explorations/REFERENCES.md` (row 10), `design/explorations/HANDOFF.md` (Fonts), stage 78, and the comment audit (stages 298 and 299).
