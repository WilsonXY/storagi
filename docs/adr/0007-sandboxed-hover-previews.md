# Hover previews: sandboxed ffmpeg on the server, sniffed downloads in the browser

**Hover previews** of images and videos are small copies that the server re-encodes with the host's `ffmpeg` on each request (`server/src/app.ts`, `preview` and `previewArgs`). A stored file is whatever the uploader sent, so ffmpeg is fenced in rather than trusted. The dashboard falls back to the original download, and treats a failed preview as "no preview" rather than an error (`web/src/hover-preview.ts`).

## Decision

- ffmpeg receives the already-open stored file as file descriptor 3 and reads `/proc/self/fd/3`, so a file deleted meanwhile still reads and no path is handed over.
- Only local file input (`-protocol_whitelist file`) and a fixed list of image and video demuxers (`-format_whitelist`) are allowed, so an uploaded playlist or similar container cannot make ffmpeg open other files or URLs. `server/test/preview.test.ts` covers the playlist case.
- The fallback uses the plain download URL even though downloads are `application/octet-stream`: browsers sniff `<img>` and `<video>` content, so no second content-type route is needed.
- The 4 KiB text read uses raw `fetch`, not `web/src/request.ts`, so a failed read never locks the page or marks it Offline.
- Videos are capped by the owner's choice: 6 seconds after a preview starts downloading, it stops. A video on show freezes on its current frame; one still loading is dropped without a preview. Browsers otherwise keep downloading ahead of the loop.

## Evidence

Previews were added in stages 142-146. The comment audit (stages 296 and 298) moved these reasons here from code comments.
