import { previewPref } from './preferences';
// Resting the mouse on (or long pressing) an image, video or text row previews it. Images and videos load the server's small re-encoded copy; if that fails, the original once.
// Browsers sniff <img> and <video> content, so the download URL works despite its octet-stream type.

export function previewKind(name: string) {
  return /\.(png|jpe?g|gif|webp|avif|bmp|ico)$/i.test(name)
    ? 'image'
    : /\.(mp4|m4v|webm|mov)$/i.test(name)
      ? 'video'
      : /\.(txt|md|markdown|log|csv|tsv|json|xml|ya?ml|toml|ini|conf|cfg|sh|py|js|ts|jsx|tsx|css|html?|c|h|cpp|java|go|rs|rb|php|sql)$/i.test(
            name,
          )
        ? 'text'
        : undefined;
}
// Previews the Inbox rows inside `groups`, in `previewBox`.
export function createHoverPreview(
  groups: HTMLElement,
  previewBox: HTMLElement,
  {
    fileFor,
    counting,
    gesturing,
    fetch,
  }: {
    fileFor: (id: string) => { name: string; expiresAt: string } | undefined;
    // A row counting down to its delete, or being deleted.
    counting: (id: string) => boolean;
    // A row gesture (swipe or drag to select) is running.
    gesturing: () => boolean;
    // Raw fetch for the 4 KiB text read, not the request module: a failed read quietly means no preview, never a locked page or Offline.
    fetch: (path: string, init: RequestInit) => Promise<Response>;
  },
) {
  const events = new AbortController();
  const listen = (
    target: EventTarget,
    name: string,
    fn: (event: any) => void,
  ) => target.addEventListener(name, fn, { signal: events.signal });
  const previews = new Map<string, HTMLElement>();
  let previewId = '',
    dismissedId = '',
    loading: { id: string; keep: boolean; cancel: () => void } | undefined,
    previewTimer: ReturnType<typeof setTimeout> | undefined,
    skeletonTimer: ReturnType<typeof setTimeout> | undefined,
    pointer = { x: 0, y: 0 },
    press: { x: number; y: number } | undefined;
  // Each video's own 6 s cap, so stopping one video never clears another's.
  const videoCaps = new WeakMap<
    HTMLVideoElement,
    ReturnType<typeof setTimeout>
  >();
  // Checked again on every render and finished load, so a preview never outlives its row.
  const previewable = (id: string) => {
    const f = fileFor(id);
    return (
      !!f &&
      previewPref() === 'on' &&
      !counting(id) &&
      +new Date(f.expiresAt) > Date.now() &&
      !!previewKind(f.name) &&
      [...groups.querySelectorAll<HTMLElement>('.row')].some(
        (row) => row.dataset.id === id,
      )
    );
  };
  const stopVideo = (video: HTMLVideoElement) => {
    clearTimeout(videoCaps.get(video));
    video.onloadeddata = video.onerror = video.ontimeupdate = null;
    video.pause();
    video.removeAttribute('src');
    video.load();
  };
  // One download at a time: an unfinished load is cancelled when another file is wanted.
  const cancelLoad = () => {
    loading?.cancel();
    loading = undefined;
  };
  const hidePreview = () => {
    clearTimeout(previewTimer);
    clearTimeout(skeletonTimer);
    previewId = '';
    press = undefined;
    previewBox.hidden = true;
    // Videos are not kept: hiding one, shown or still loading, stops it and its download.
    const video = previewBox.querySelector('video');
    if (video) {
      stopVideo(video);
      previewBox.replaceChildren();
    }
    if (loading && !loading.keep) cancelLoad();
  };
  // Beside the cursor, flipped to the other side near the window's right or bottom edge, and kept on screen.
  // A finger's preview goes above it when there is room, so the hand does not cover it.
  function place() {
    const w = previewBox.offsetWidth || 320,
      h = previewBox.offsetHeight || 240,
      { x, y } = pointer;
    previewBox.style.left = `${Math.max(8, x + 16 + w > innerWidth ? x - 16 - w : x + 16)}px`;
    previewBox.style.top = `${Math.max(8, Math.min(innerHeight - 8 - h, (press ? y - 16 - h >= 8 : y + 16 + h > innerHeight) ? y - 16 - h : y + 16))}px`;
  }
  function reveal(el: HTMLElement) {
    previewBox.replaceChildren(el);
    previewBox.hidden = false;
    place();
    if (el instanceof HTMLVideoElement) void el.play().catch(() => {});
  }
  function showPreview(id: string) {
    if (previewId !== id || !previewable(id)) return hidePreview();
    if (loading?.id !== id) cancelLoad();
    const ready = previews.get(id);
    if (ready) return reveal(ready);
    if (loading) return;
    const url = `/api/files/${encodeURIComponent(id)}/download`,
      small = `/api/files/${encodeURIComponent(id)}/preview`,
      kind = previewKind(fileFor(id)!.name),
      load = { id, keep: kind !== 'video', cancel: () => {} };
    loading = load;
    // Only the load still being tracked may finish: a cancelled one can resolve late.
    const done = (el: HTMLElement) => {
      if (loading !== load) return;
      loading = undefined;
      if (el instanceof HTMLVideoElement) {
        if (previewId === id && previewable(id)) reveal(el);
        else stopVideo(el);
        return;
      }
      previews.set(id, el);
      // ponytail: keeps the 20 newest images and text snippets, since downloads are no-store; size it by bytes if memory matters.
      if (previews.size > 20) previews.delete(previews.keys().next().value!);
      if (previewId === id) showPreview(id);
    };
    // A failed load is tried again once the mouse leaves the row and comes back.
    const failed = () => {
      if (loading !== load) return;
      load.cancel();
      loading = undefined;
      if (previewId !== id) return;
      dismissedId = id;
      hidePreview();
    };
    const fallback = (el: HTMLImageElement | HTMLVideoElement) => () => {
      if (el.getAttribute('src') === small) el.src = url;
      else failed();
    };
    if (kind === 'image') {
      const img = new Image();
      img.alt = '';
      img.onload = () => done(img);
      img.onerror = fallback(img);
      load.cancel = () => {
        img.onload = img.onerror = null;
        img.removeAttribute('src');
      };
      img.src = small;
    } else if (kind === 'video') {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      // Only the first 3 seconds play, over and over; a shorter video loops whole.
      video.loop = true;
      video.ontimeupdate = () => {
        if (video.currentTime >= 3) video.currentTime = 0;
      };
      video.onloadeddata = () => done(video);
      video.onerror = fallback(video);
      load.cancel = () => stopVideo(video);
      video.src = small;
      // Browsers keep downloading ahead of the loop, so the owner capped it: 6 s after the download starts, it stops.
      // A video on show freezes on its current frame; one still loading is dropped without a preview.
      videoCaps.set(
        video,
        setTimeout(() => {
          if (previewBox.contains(video)) {
            const still = document.createElement('canvas');
            still.width = video.videoWidth;
            still.height = video.videoHeight;
            still.getContext('2d')?.drawImage(video, 0, 0);
            previewBox.replaceChildren(still);
          }
          if (loading === load) failed();
          stopVideo(video);
        }, 6000),
      );
    } else {
      const abort = new AbortController();
      load.cancel = () => abort.abort();
      void (async () => {
        try {
          const response = await fetch(url, {
            credentials: 'same-origin',
            headers: { Range: 'bytes=0-4095' },
            signal: abort.signal,
          });
          if (!response.ok || !response.body) throw new Error('No preview');
          // Read at most 4 KiB, counted in bytes, even if the server ignored the range and sent the whole file.
          const reader = response.body.getReader(),
            bytes = new Uint8Array(4096);
          let size = 0;
          try {
            while (size < bytes.length) {
              const chunk = await reader.read();
              if (chunk.done) break;
              const part = chunk.value.subarray(0, bytes.length - size);
              bytes.set(part, size);
              size += part.length;
            }
          } finally {
            void reader.cancel().catch(() => {});
          }
          const pre = document.createElement('pre');
          // A character cut at the 4 KiB edge is dropped (stream mode) rather than shown as a replacement mark.
          pre.textContent = new TextDecoder()
            .decode(bytes.subarray(0, size), { stream: true })
            .split('\n')
            .slice(0, 16)
            .join('\n');
          done(pre);
        } catch {
          failed();
        }
      })();
    }
  }
  // A placeholder while a preview loads. A preview already loaded or on show skips it.
  const placeholder = (id: string) => {
    if (previewId !== id || previews.has(id) || !previewBox.hidden) return;
    const skeleton = document.createElement('div');
    skeleton.className = 'preview-skeleton';
    reveal(skeleton);
  };
  // Only the name column previews, the full height of the row (the phone's details line under the name and the row's own padding count), so the rest of the row stays clear for its buttons.
  const nameId = (e: PointerEvent) => {
    const t = e.target as Element,
      row = t.closest<HTMLElement>('.row');
    if (!row) return '';
    if (t.closest('.name, .meta-phone')) return row.dataset.id!;
    const name = row.querySelector('.name')!.getBoundingClientRect();
    return t === row && e.clientX >= name.left && e.clientX <= name.right
      ? row.dataset.id!
      : '';
  };
  // A finger has no hover: holding it still on a name for half a second previews that file until it lifts or moves.
  // Not while a row gesture runs: a touch straight after a tap is a drag to select.
  listen(groups, 'pointerdown', (e: PointerEvent) => {
    hidePreview();
    const id = nameId(e);
    if (e.pointerType !== 'touch' || gesturing() || !previewable(id)) return;
    pointer = press = { x: e.clientX, y: e.clientY };
    previewId = id;
    previewTimer = setTimeout(() => {
      if (gesturing()) return hidePreview();
      showPreview(id);
      placeholder(id);
    }, 500);
  });
  listen(groups, 'pointermove', (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) >= 8)
        hidePreview();
      return;
    }
    const id = nameId(e);
    // Escape dismisses the preview until the mouse leaves that name.
    if (id !== dismissedId) dismissedId = '';
    if (
      e.pointerType !== 'mouse' ||
      e.buttons ||
      id === dismissedId ||
      !previewable(id)
    )
      return hidePreview();
    pointer = { x: e.clientX, y: e.clientY };
    place();
    if (previewId === id) return;
    hidePreview();
    previewId = id;
    // A short pause, so sweeping the mouse across the list does not start a download per row.
    previewTimer = setTimeout(() => showPreview(id), 300);
    // A placeholder after 0.2 s, before the load even starts, so the mouse resting there visibly did something.
    skeletonTimer = setTimeout(() => placeholder(id), 200);
  });
  listen(groups, 'pointerleave', () => {
    dismissedId = '';
    hidePreview();
  });
  listen(groups, 'wheel', hidePreview);
  listen(window, 'scroll', hidePreview);
  // Rows and day labels in order: if they move, the row under a resting cursor may have changed.
  const listOrder = () =>
    [...groups.querySelectorAll<HTMLElement>('.row, h3')]
      .map((el) => el.dataset.id ?? el.textContent)
      .join('\n');
  return {
    hide: hidePreview,
    // Escape: hide, and stay hidden until the mouse leaves that name.
    dismiss() {
      if (previewId) dismissedId = previewId;
      hidePreview();
    },
    // Call `snapshot()` before re-rendering the rows and `rendered(snapshot)` after: a preview whose row moved or left hides.
    snapshot: () => previewId && listOrder(),
    rendered(before: string) {
      if (previewId && (listOrder() !== before || !previewable(previewId)))
        hidePreview();
    },
    destroy() {
      events.abort();
      hidePreview();
      cancelLoad();
      previews.clear();
      previewBox.replaceChildren();
    },
  };
}
