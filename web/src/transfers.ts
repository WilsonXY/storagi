import type { Upload, DetailedError, UploadOptions } from 'tus-js-client';
import type { Transfer } from './transfer-view';
import { bytes } from './formatting';
import { fileDrop } from './ui';
import { CSRF_HEADER, needsCsrf, offline, sessionExpired } from './request';
import { DirectError, DirectTransportError, type DirectClient } from './direct';

let tusPromise: Promise<typeof import('tus-js-client')> | undefined;
const loadTus = () =>
  (tusPromise ??= import('tus-js-client').catch((error) => {
    tusPromise = undefined;
    throw error;
  }));

type Item = Transfer & {
  file: File;
  upload?: Upload;
  uploadUrl?: string;
  urlStorageKey?: string;
  directCancel?: AbortController;
  directPause?: AbortController;
  directDone?: Promise<void>;
  attempt?: number;
};

function encodeMetadata(meta: Record<string, string>) {
  return Object.entries(meta)
    .filter(([, value]) => value !== '')
    .map(([key, value]) => {
      const bytes = new TextEncoder().encode(value);
      let binary = '';
      for (const b of bytes) binary += String.fromCharCode(b);
      return `${key} ${btoa(binary)}`;
    })
    .join(',');
}

export function setupTransfers(
  root: HTMLElement,
  csrfToken: string,
  hooks: {
    refresh: () => Promise<void>;
    notice: (message: string, error?: boolean) => void;
    expired: () => void;
    offline: () => void;
    view: ReturnType<typeof import('./transfer-view').createTransferView>;
    queued: (count: number) => void;
    retentionDays: () => number;
    direct?: DirectClient;
    fetch?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  },
) {
  const items: Item[] = [];
  let active: Item | undefined;
  let stopped = false;
  const picker = root.querySelector<HTMLInputElement>('#picker')!;
  const allowedURL = (url: string) => {
    const target = new URL(url, location.href);
    return (
      target.origin === location.origin &&
      (target.pathname === '/api/uploads' ||
        target.pathname.startsWith('/api/uploads/'))
    );
  };
  const fetcher = hooks.fetch ?? globalThis.fetch.bind(globalThis);
  const render = (item: Item) => {
    if (!stopped) hooks.view.render(item);
  };
  let storageWarned = false;
  const warnNoStorage = (canStoreURLs: boolean) => {
    if (storageWarned || canStoreURLs || stopped) return;
    storageWarned = true;
    hooks.notice(
      'Browser storage is unavailable. Keep this tab open: resume after closing it may not work.',
      true,
    );
  };
  const forgetStored = (item: Item) => {
    const key = item.urlStorageKey;
    item.urlStorageKey = undefined;
    if (key)
      void loadTus()
        .then(({ defaultOptions }) =>
          defaultOptions?.urlStorage?.removeUpload(key),
        )
        .catch(() => {});
  };
  function fail(item: Item, status: number, customMessage?: string) {
    if (stopped || item.state !== 'uploading') return;
    if (status === 404 || status === 410) {
      item.uploadUrl = undefined;
      forgetStored(item);
    }
    active = undefined;
    item.state = 'error';
    item.message =
      customMessage ??
      (sessionExpired(status)
        ? 'Session expired. Sign in, then reselect this file.'
        : status === 413 || status === 507
          ? 'Not enough space. Delete a copy or wait for expiry, then retry.'
          : status === 404 || status === 410
            ? 'Unfinished copy expired. Retry to start a new copy.'
            : 'Transfer interrupted. Check your connection, then retry.');
    render(item);
    hooks.notice(item.message, true);
    if (sessionExpired(status)) hooks.expired();
    else {
      if (offline(status)) hooks.offline();
      void pump();
    }
  }
  async function tryDirect(
    item: Item,
  ): Promise<'handled' | 'stopped' | 'fallback'> {
    if (!hooks.direct?.supported() || item.file.size === 0) return 'fallback';
    const cancel = new AbortController();
    const pause = new AbortController();
    item.directCancel = cancel;
    item.directPause = pause;
    let resolveDone!: () => void;
    item.directDone = new Promise<void>((resolve) => {
      resolveDone = resolve;
    });
    try {
      const connected = await hooks.direct.connect(cancel.signal);
      if (stopped || item.state !== 'uploading') return 'stopped';
      if (!connected) return 'fallback';

      let offset = 0;
      const metadata = {
        filename: item.file.name,
        filetype: item.file.type || 'application/octet-stream',
      };
      let fingerprint: string | undefined;
      let tus: typeof import('tus-js-client') | undefined;
      try {
        tus = await loadTus();
        if (stopped || item.state !== 'uploading') return 'stopped';
        warnNoStorage(tus.canStoreURLs);
        if (
          tus.canStoreURLs &&
          tus.defaultOptions?.fingerprint &&
          tus.defaultOptions?.urlStorage
        ) {
          fingerprint = await tus.defaultOptions.fingerprint(item.file, {
            endpoint: '/api/uploads',
            metadata,
          });
          if (!item.uploadUrl) {
            const previous =
              await tus.defaultOptions.urlStorage.findUploadsByFingerprint(
                fingerprint,
              );
            const safe = previous.find(
              (entry) => entry.uploadUrl && allowedURL(entry.uploadUrl),
            );
            if (safe?.uploadUrl) {
              item.uploadUrl = safe.uploadUrl;
              item.urlStorageKey = safe.urlStorageKey ?? undefined;
            }
          }
        }
      } catch {}
      if (stopped || item.state !== 'uploading') return 'stopped';
      if (item.uploadUrl) {
        if (!allowedURL(item.uploadUrl)) {
          fail(
            item,
            0,
            'The host returned an unsafe upload address. Transfer stopped.',
          );
          return 'handled';
        }
        const head = await fetcher(item.uploadUrl, {
          method: 'HEAD',
          credentials: 'same-origin',
          headers: { 'Tus-Resumable': '1.0.0' },
          signal: cancel.signal,
        });
        if (stopped || item.state !== 'uploading') return 'stopped';
        if (
          sessionExpired(head.status) ||
          head.status === 404 ||
          head.status === 410
        ) {
          fail(item, head.status);
          return 'handled';
        }
        if (!head.ok) {
          if (offline(head.status)) hooks.offline();
          return 'fallback';
        }
        offset = Number(head.headers.get('Upload-Offset') ?? '0');
        if (
          !Number.isSafeInteger(offset) ||
          offset < 0 ||
          offset > item.file.size
        )
          return 'fallback';
        if (offset === item.file.size) {
          item.uploadUrl = undefined;
          forgetStored(item);
          item.state = 'done';
          item.sent = item.file.size;
          active = undefined;
          render(item);
          void hooks.refresh();
          void pump();
          return 'handled';
        }
      } else {
        const created = await fetcher('/api/uploads', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Tus-Resumable': '1.0.0',
            'Upload-Length': String(item.file.size),
            'Upload-Metadata': encodeMetadata(metadata),
            [CSRF_HEADER]: csrfToken,
          },
          signal: cancel.signal,
        });
        if (stopped || item.state !== 'uploading') return 'stopped';
        if (
          sessionExpired(created.status) ||
          [413, 507, 404, 410].includes(created.status)
        ) {
          fail(item, created.status);
          return 'handled';
        }
        if (!created.ok) {
          if (offline(created.status)) hooks.offline();
          return 'fallback';
        }
        const loc = created.headers.get('Location');
        if (!loc) return 'fallback';
        const resolved = new URL(loc, location.href).href;
        if (!allowedURL(resolved)) {
          fail(
            item,
            0,
            'The host returned an unsafe upload address. Transfer stopped.',
          );
          return 'handled';
        }
        item.uploadUrl = resolved;
        if (fingerprint && tus?.defaultOptions?.urlStorage) {
          try {
            item.urlStorageKey = await tus.defaultOptions.urlStorage.addUpload(
              fingerprint,
              {
                uploadUrl: resolved,
                size: item.file.size,
                creationTime: new Date().toUTCString(),
                metadata,
                urlStorageKey: '',
                parallelUploadUrls: [],
              },
            );
          } catch {}
        }
        void hooks.refresh();
      }

      const id = new URL(item.uploadUrl).pathname.slice('/api/uploads/'.length);
      const result = await hooks.direct.upload(item.file, id, offset, {
        signal: cancel.signal,
        pause: pause.signal,
        onProgress(sent) {
          if (stopped || item.state !== 'uploading') return;
          item.sent = sent;
          item.metrics.progress(sent, item.file.size);
          render(item);
        },
      });
      if (stopped || item.state !== 'uploading') {
        item.sent = result.offset;
        return 'stopped';
      }
      if (result.completed) {
        item.uploadUrl = undefined;
        forgetStored(item);
        item.state = 'done';
        item.sent = item.file.size;
        active = undefined;
        render(item);
        void hooks.refresh();
        void pump();
        return 'handled';
      }
      item.sent = result.offset;
      return 'fallback';
    } catch (error) {
      if (
        stopped ||
        item.state !== 'uploading' ||
        (error as Error).name === 'AbortError'
      )
        return 'stopped';
      if (error instanceof DirectError) {
        if (
          sessionExpired(error.status) ||
          [413, 507, 404, 410].includes(error.status)
        ) {
          fail(item, error.status);
          return 'handled';
        }
        return 'fallback';
      }
      if (error instanceof DirectTransportError) return 'fallback';
      return 'fallback';
    } finally {
      item.directCancel = undefined;
      item.directPause = undefined;
      item.directDone = undefined;
      resolveDone();
    }
  }
  async function pump() {
    if (active || stopped) return;
    const item = items.find((item) => item.state === 'queued');
    if (!item) return;
    active = item;
    const attempt = (item.attempt = (item.attempt ?? 0) + 1);
    item.state = 'uploading';
    item.metrics.reset();
    item.metrics.progress(item.sent, item.file.size);
    render(item);
    if (!item.upload) {
      const outcome = await tryDirect(item);
      if (outcome !== 'fallback') return;
    }
    if (stopped || item.state !== 'uploading' || item.attempt !== attempt)
      return;
    const options: UploadOptions = {
      endpoint: '/api/uploads',
      ...(item.uploadUrl ? { uploadUrl: item.uploadUrl } : {}),
      chunkSize: 32 * 1024 ** 2,
      parallelUploads: 1,
      metadata: {
        filename: item.file.name,
        filetype: item.file.type || 'application/octet-stream',
      },
      storeFingerprintForResuming: true,
      removeFingerprintOnSuccess: true,
      retryDelays: [0, 1000, 3000, 5000],
      onShouldRetry(error) {
        const status = error.originalResponse?.getStatus() || 0;
        if (!stopped && status === 0) hooks.offline();
        return !stopped && offline(status);
      },
      onBeforeRequest(request) {
        if (!allowedURL(request.getURL()))
          throw new Error(
            'The host returned an unsafe upload address. Transfer stopped.',
          );
        request.getUnderlyingObject().withCredentials = true;
        if (needsCsrf(request.getMethod()))
          request.setHeader(CSRF_HEADER, csrfToken);
      },
      onAfterResponse(_request, response) {
        const status = response.getStatus();
        if (!stopped && status && offline(status)) hooks.offline();
        if (sessionExpired(status)) {
          hooks.expired();
          throw new Error('Session expired. Sign in, then reselect this file.');
        }
      },
      onUploadUrlAvailable() {
        void hooks.refresh();
      },
      onProgress(sent) {
        item.sent = sent;
        item.metrics.progress(sent, item.file.size);
        render(item);
      },
      onSuccess() {
        item.uploadUrl = undefined;
        forgetStored(item);
        item.state = 'done';
        item.sent = item.file.size;
        active = undefined;
        render(item);
        void hooks.refresh();
        void pump();
      },
      onError(error) {
        if (stopped || item.state !== 'uploading') return;
        const status =
          (error as DetailedError).originalResponse?.getStatus() || 0;
        fail(item, status);
      },
    };
    try {
      if (!item.upload) {
        const { Upload, canStoreURLs } = await loadTus();
        if (stopped || item.state !== 'uploading' || item.attempt !== attempt)
          return;
        warnNoStorage(canStoreURLs);
        item.upload = new Upload(item.file, options);
        if (!item.uploadUrl) {
          const previous = await item.upload.findPreviousUploads();
          if (stopped || item.state !== 'uploading' || item.attempt !== attempt)
            return;
          const safe = previous.find(
            (upload) => upload.uploadUrl && allowedURL(upload.uploadUrl),
          );
          if (safe) item.upload.resumeFromPreviousUpload(safe);
        }
      }
      if (!stopped && item.state === 'uploading' && item.attempt === attempt)
        item.upload.start();
    } catch {
      if (stopped || item.state !== 'uploading' || item.attempt !== attempt)
        return;
      active = undefined;
      item.state = 'error';
      item.message =
        'Unable to prepare this transfer. Retry, or check browser storage permissions.';
      render(item);
      hooks.notice(item.message, true);
      void pump();
    }
  }
  function add(files: File[]) {
    if (stopped) return;
    let added = 0;
    for (const file of files) {
      if (
        items.some(
          (item) =>
            !['done', 'cancelled'].includes(item.state) &&
            item.file.name === file.name &&
            item.file.size === file.size &&
            item.file.lastModified === file.lastModified,
        )
      ) {
        hooks.notice(`${file.name} is already in your transfer queue.`);
        continue;
      }
      const item: Item = Object.assign(
        hooks.view.add(file.name, file.size, 'up'),
        { file },
      );
      item.action = (action) => {
        void act(item, action);
      };
      items.push(item);
      added++;
      render(item);
    }
    if (added) hooks.queued(added);
    void pump();
  }
  picker.addEventListener('change', () => {
    add(Array.from(picker.files || []));
    picker.value = '';
  });
  root
    .querySelector('#choose')!
    .addEventListener('click', () => picker.click());
  const confirm = root.querySelector<HTMLDialogElement>('#paste-confirm')!;
  let pasted: File[] = [];
  const offer = (files: File[]) => {
    if (!confirm.open) pasted = [];
    pasted.push(...files);
    const n = pasted.length;
    confirm.querySelector('#paste-title')!.textContent =
      `Upload ${n} pasted ${n === 1 ? 'file' : 'files'}?`;
    confirm.querySelector('#paste-files')!.replaceChildren(
      ...pasted.map((file) => {
        const li = document.createElement('li'),
          name = document.createElement('span'),
          size = document.createElement('span');
        name.textContent = file.name;
        size.className = 'mono';
        size.textContent = bytes(file.size);
        li.append(name, size);
        return li;
      }),
    );
    const days = hooks.retentionDays();
    confirm.querySelector('#paste-note')!.textContent =
      `${bytes(pasted.reduce((sum, file) => sum + file.size, 0))} in total. Kept ${days} ${days === 1 ? 'day' : 'days'}.`;
    if (!confirm.open) {
      confirm.showModal();
      confirm.querySelector<HTMLButtonElement>('#paste-cancel')!.focus();
    }
  };
  confirm
    .querySelector('#paste-cancel')!
    .addEventListener('click', () => confirm.close());
  confirm.querySelector('#paste-upload')!.addEventListener('click', () => {
    if (!confirm.open) return;
    const files = pasted;
    pasted = [];
    confirm.close();
    if (!stopped) add(files);
  });
  const stopDrop = fileDrop({
    enabled: () => !stopped,
    on: (over) => {
      root.querySelector('#composer')!.classList.toggle('dragging', over);
      root.querySelector('.composer-text')!.textContent = over
        ? 'Let go to put them on the shelf'
        : 'Drop or paste files to put them on the shelf';
    },
    drop: (files, folders) => {
      add(files);
      refuse(folders);
    },
    paste: (files, folders) => {
      if (files.length) offer(files);
      refuse(folders);
    },
  });
  function refuse(folders: string[]) {
    if (folders.length)
      hooks.notice(
        `Folders can't be uploaded. Zip ${folders.join(', ')} first.`,
        true,
      );
  }
  async function act(item: Item, action: string) {
    if (stopped) return;
    if (action === 'resume') {
      item.state = 'queued';
      render(item);
      void pump();
      return;
    }
    const wasActive = active === item;
    item.attempt = (item.attempt ?? 0) + 1;
    item.state = action === 'pause' ? 'paused' : 'cancelling';
    render(item);
    try {
      if (action === 'pause') item.directPause?.abort();
      else item.directCancel?.abort();
      if (item.directDone) await item.directDone;
      if (item.upload) await item.upload.abort(action === 'cancel');
      else if (action === 'cancel' && item.uploadUrl) {
        if (!allowedURL(item.uploadUrl)) throw new Error('Unsafe upload URL');
        const deleted = await fetcher(item.uploadUrl, {
          method: 'DELETE',
          credentials: 'same-origin',
          headers: {
            'Tus-Resumable': '1.0.0',
            [CSRF_HEADER]: csrfToken,
          },
        });
        if (sessionExpired(deleted.status)) {
          hooks.expired();
          return;
        }
        if (!deleted.ok && deleted.status !== 404 && deleted.status !== 410)
          throw new Error('Cancel failed');
        item.uploadUrl = undefined;
        forgetStored(item);
      }
      if (action === 'cancel') {
        item.state = 'cancelled';
        render(item);
        void hooks.refresh();
      }
    } catch {
      item.state = 'error';
      item.message =
        'Could not cancel the server copy. Retry cancel when connected; reservation expires after 24 hours without activity.';
      render(item);
      hooks.notice(item.message, true);
    } finally {
      if (wasActive) active = undefined;
      void pump();
    }
  }
  return () => {
    stopped = true;
    stopDrop();
    if (confirm.open) confirm.close();
    for (const item of items) {
      item.directPause?.abort();
      if (item.upload) void item.upload.abort(false).catch(() => {});
    }
  };
}
