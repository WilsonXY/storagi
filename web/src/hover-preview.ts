import { previewPref } from './preferences';
import { previewKind } from '../../server/src/contract';

export { previewKind };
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
    counting: (id: string) => boolean;
    gesturing: () => boolean;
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
  const videoCaps = new WeakMap<
    HTMLVideoElement,
    ReturnType<typeof setTimeout>
  >();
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
    const video = previewBox.querySelector('video');
    if (video) {
      stopVideo(video);
      previewBox.replaceChildren();
    }
    if (loading && !loading.keep) cancelLoad();
  };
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
    const done = (el: HTMLElement) => {
      if (loading !== load) return;
      loading = undefined;
      if (el instanceof HTMLVideoElement) {
        if (previewId === id && previewable(id)) reveal(el);
        else stopVideo(el);
        return;
      }
      previews.set(id, el);
      if (previews.size > 20) previews.delete(previews.keys().next().value!);
      if (previewId === id) showPreview(id);
    };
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
      video.loop = true;
      video.ontimeupdate = () => {
        if (video.currentTime >= 3) video.currentTime = 0;
      };
      video.onloadeddata = () => done(video);
      video.onerror = fallback(video);
      load.cancel = () => stopVideo(video);
      video.src = small;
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
  const placeholder = (id: string) => {
    if (previewId !== id || previews.has(id) || !previewBox.hidden) return;
    const skeleton = document.createElement('div');
    skeleton.className = 'preview-skeleton';
    reveal(skeleton);
  };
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
    previewTimer = setTimeout(() => showPreview(id), 300);
    skeletonTimer = setTimeout(() => placeholder(id), 200);
  });
  listen(groups, 'pointerleave', () => {
    dismissedId = '';
    hidePreview();
  });
  listen(groups, 'wheel', hidePreview);
  listen(window, 'scroll', hidePreview);
  const listOrder = () =>
    [...groups.querySelectorAll<HTMLElement>('.row, h3')]
      .map((el) => el.dataset.id ?? el.textContent)
      .join('\n');
  return {
    hide: hidePreview,
    dismiss() {
      if (previewId) dismissedId = previewId;
      hidePreview();
    },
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
