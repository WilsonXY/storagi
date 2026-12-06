# The brand mark is baked into the code, never read back from a canvas

The stippled koi (`web/src/koi.ts`, `KoiMark`) samples its dots from `MARK` in `web/src/mark.ts`: the owner's mark stored as a 179×196 grayscale bitmap, one byte per pixel. Loading the PNG and reading it back from a canvas was the obvious path and was rejected: an image from another origin cannot be read back, and some browsers add random noise to canvas readback as a privacy measure, which turned the mark into static. Baking the bitmap also saves an image request. The owner kept the look of that readback bug as the optional `static` grain around the koi.

To regenerate the bitmap when the mark changes: crop `design/explorations/shared/brand/icon-512.png` to the pixels brighter than 30, halve it, and store one byte per pixel.

## Evidence

Stage 78 ("Owner-reported rendering bugs"), `design/explorations/HANDOFF.md`, and the comment audit (stages 298 and 299).
