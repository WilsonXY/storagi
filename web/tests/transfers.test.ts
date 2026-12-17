import { afterEach, expect, test, vi } from 'vitest';
import type { UploadOptions } from 'tus-js-client';
import { createDashboard } from '../src/dashboard';

const mocks = vi.hoisted(() => {
  const stored = new Map<
    string,
    {
      fingerprint: string;
      uploadUrl: string;
      size?: number;
      creationTime: string;
    }
  >();
  let seq = 0;
  return {
    findPrevious: undefined as (() => Promise<unknown[]>) | undefined,
    uploads: [] as {
      file: File;
      options: UploadOptions;
      start: ReturnType<typeof vi.fn>;
      abort: ReturnType<typeof vi.fn>;
      resumeFromPreviousUpload: ReturnType<typeof vi.fn>;
    }[],
    stored,
    urlStorage: {
      async findUploadsByFingerprint(fingerprint: string) {
        return [...stored.entries()]
          .filter(([, entry]) => entry.fingerprint === fingerprint)
          .map(([urlStorageKey, entry]) => ({ ...entry, urlStorageKey }));
      },
      async addUpload(
        fingerprint: string,
        upload: { uploadUrl?: string; size?: number; creationTime: string },
      ) {
        const key = `tus::${fingerprint}::${++seq}`;
        stored.set(key, {
          fingerprint,
          uploadUrl: upload.uploadUrl ?? '',
          size: upload.size,
          creationTime: upload.creationTime,
        });
        return key;
      },
      async removeUpload(key: string) {
        stored.delete(key);
      },
    },
  };
});
vi.mock('tus-js-client', () => ({
  Upload: class {
    start = vi.fn();
    abort = vi.fn().mockResolvedValue(undefined);
    findPreviousUploads = vi.fn(() =>
      mocks.findPrevious
        ? mocks.findPrevious()
        : Promise.resolve([
            { uploadUrl: 'http://localhost:3000/api/uploads/existing' },
          ]),
    );
    resumeFromPreviousUpload = vi.fn();
    constructor(
      public file: File,
      public options: UploadOptions,
    ) {
      mocks.uploads.push(this);
    }
  },
  canStoreURLs: true,
  defaultOptions: {
    fingerprint: async (file: File) =>
      `fp:${file.name}:${file.size}:${file.lastModified}`,
    urlStorage: mocks.urlStorage,
  },
}));
const tick = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
};
async function mount(retentionDays = 30, firstListing?: Promise<Response>) {
  document.body.innerHTML = '<main id="app"></main>';
  let initial = firstListing;
  await createDashboard(document.querySelector('#app')!, {
    fetch: vi.fn(async (url: RequestInfo | URL) => {
      if (String(url) === '/api/files' && initial) {
        const response = initial;
        initial = undefined;
        return response;
      }
      if (String(url) === '/api/texts') return Response.json({ texts: [] });
      return Response.json(
        String(url) === '/api/session'
          ? { authenticated: true, csrfToken: 'test-csrf', retentionDays }
          : {
              retentionDays: 60,
              files: [],
              usedBytes: 0,
              reservedBytes: 0,
              budgetBytes: 200 * 1024 ** 3,
            },
      );
    }),
  });
}
function select(...files: File[]) {
  const input = document.querySelector<HTMLInputElement>('#picker')!;
  Object.defineProperty(input, 'files', { configurable: true, value: files });
  input.dispatchEvent(new Event('change'));
}
afterEach(() => {
  mocks.uploads.length = 0;
  mocks.stored.clear();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

test('uploads sequentially with 32 MiB chunks, persisted resume and CSRF on every mutation', async () => {
  await mount();
  select(new File(['first'], 'first.zip'), new File(['second'], 'second.mp4'));
  await tick();
  expect(mocks.uploads).toHaveLength(1);
  const upload = mocks.uploads[0];
  expect(upload.options).toMatchObject({
    chunkSize: 32 * 1024 ** 2,
    parallelUploads: 1,
    storeFingerprintForResuming: true,
    removeFingerprintOnSuccess: true,
  });
  expect(upload.resumeFromPreviousUpload).toHaveBeenCalled();
  expect(upload.start).toHaveBeenCalledOnce();
  for (const method of ['POST', 'PATCH', 'DELETE']) {
    const xhr = { withCredentials: false };
    const setHeader = vi.fn();
    await upload.options.onBeforeRequest!({
      getMethod: () => method,
      getURL: () => '/api/uploads/id',
      getUnderlyingObject: () => xhr,
      setHeader,
    } as never);
    expect(setHeader).toHaveBeenCalledWith('X-CSRF-Token', 'test-csrf');
    expect(xhr.withCredentials).toBe(true);
  }
  const headSetHeader = vi.fn();
  await upload.options.onBeforeRequest!({
    getMethod: () => 'HEAD',
    getURL: () => '/api/uploads/id',
    getUnderlyingObject: () => ({ withCredentials: false }),
    setHeader: headSetHeader,
  } as never);
  expect(headSetHeader).not.toHaveBeenCalled();
  upload.options.onSuccess!({} as never);
  await tick();
  expect(mocks.uploads).toHaveLength(2);
  expect(document.body.textContent).toContain('On your shelf');
});

test('pause releases the queue and resume waits its turn; cancel terminates the partial upload', async () => {
  await mount();
  select(new File(['first'], 'first.zip'), new File(['second'], 'second.mp4'));
  await tick();
  document.querySelector<HTMLButtonElement>('[data-action="pause"]')!.click();
  await tick();
  expect(mocks.uploads[0].abort).toHaveBeenCalledWith(false);
  expect(mocks.uploads).toHaveLength(2);
  document.querySelector<HTMLButtonElement>('[data-action="resume"]')!.click();
  expect(mocks.uploads[0].start).toHaveBeenCalledTimes(1);
  document.querySelector<HTMLButtonElement>('[data-action="cancel"]')!.click();
  await tick();
  expect(mocks.uploads[0].abort).toHaveBeenCalledWith(true);
  expect(document.body.textContent).toContain('Cancelled');
});

test('halts every upload and clears private content when the session expires', async () => {
  await mount();
  select(new File(['first'], 'first.zip'), new File(['second'], 'second.mp4'));
  await tick();
  mocks.uploads[0].options.onError!(
    Object.assign(new Error('unauthorized'), {
      originalResponse: { getStatus: () => 401 },
    }),
  );
  await tick();
  expect(document.querySelector('a[href="/auth/login"]')).not.toBeNull();
  expect(document.querySelector('#groups')).toBeNull();
  expect(mocks.uploads).toHaveLength(1);
  expect(mocks.uploads[0].abort).toHaveBeenCalledWith(false);
});

test('offers quota recovery without automatic retries and rejects cross-origin tus locations', async () => {
  await mount();
  select(new File(['first'], 'first.zip'));
  await tick();
  const options = mocks.uploads[0].options;
  expect(() =>
    options.onBeforeRequest!({
      getURL: () => 'https://attacker.invalid/api/uploads/id',
    } as never),
  ).toThrow('unsafe upload address');
  expect(
    options.onShouldRetry!(
      { originalResponse: { getStatus: () => 507 } } as never,
      0,
      options,
    ),
  ).toBe(false);
  options.onError!(
    Object.assign(new Error('full'), {
      originalResponse: { getStatus: () => 507 },
    }),
  );
  expect(document.body.textContent).toContain('Not enough space');
  expect(document.querySelector('[data-action="resume"]')?.textContent).toBe(
    'Retry',
  );
});

test('refreshes reserved storage when the server creates a partial upload', async () => {
  document.body.innerHTML = '<main id="app"></main>';
  let reservedBytes = 0;
  await createDashboard(document.querySelector('#app')!, {
    fetch: vi.fn(
      async (url: RequestInfo | URL) =>
        new Response(
          JSON.stringify(
            String(url) === '/api/session'
              ? {
                  authenticated: true,
                  csrfToken: 'test-csrf',
                  retentionDays: 30,
                }
              : {
                  files: [],
                  usedBytes: 0,
                  reservedBytes,
                  budgetBytes: 200 * 1024 ** 3,
                },
          ),
        ),
    ),
  });
  select(new File(['first'], 'first.zip'));
  await tick();
  reservedBytes = 16 * 1024 ** 2;
  mocks.uploads[0].options.onUploadUrlAvailable?.();
  await tick();
  expect(document.querySelector('#reserved')!.textContent).toContain(
    '16 MiB reserved',
  );
});

type Entry = [File, { isDirectory: boolean } | undefined];
const drop = (...entries: Entry[]) => transfer('drop', entries);
const paste = (...entries: Entry[]) => transfer('paste', entries);
function transfer(
  type: 'drop' | 'paste',
  entries: Entry[],
  { text = !entries.length, target = window as EventTarget } = {},
) {
  const event = new Event(type, { cancelable: true, bubbles: true });
  Object.defineProperty(
    event,
    type === 'drop' ? 'dataTransfer' : 'clipboardData',
    {
      value: {
        types: [
          ...(entries.length ? ['Files'] : []),
          ...(text ? ['text/plain'] : []),
        ],
        files: entries.map(([file]) => file),
        items: entries.map(([file, entry]) => ({
          kind: 'file',
          getAsFile: () => file,
          ...(entry && { webkitGetAsEntry: () => entry }),
        })),
      },
    },
  );
  target.dispatchEvent(event);
  return event;
}
test('a dropped folder is refused with a notice; files dropped beside it still upload', async () => {
  await mount();
  const zip = new File(['x'], 'posters.zip');
  const event = drop(
    [new File([], 'posters'), { isDirectory: true }],
    [zip, { isDirectory: false }],
  );
  await tick();
  expect(event.defaultPrevented).toBe(true);
  expect(mocks.uploads.map((upload) => upload.file)).toEqual([zip]);
  expect(
    [...document.querySelectorAll('.tr-name')].map((n) => n.textContent),
  ).toEqual(['posters.zip']);
  expect(document.querySelector('#notice span')?.textContent).toBe(
    "Folders can't be uploaded. Zip posters first.",
  );
  mocks.uploads[0].options.onSuccess!({} as never);
  await tick();
  expect(mocks.uploads).toHaveLength(1);
});
test('without the entry API a drop still uploads its files', async () => {
  await mount();
  const zip = new File(['x'], 'posters.zip');
  drop([zip, undefined]);
  await tick();
  expect(mocks.uploads.map((upload) => upload.file)).toEqual([zip]);
});
HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
HTMLDialogElement.prototype.close = function () {
  if (!this.open) return;
  this.open = false;
  setTimeout(() => this.dispatchEvent(new Event('close')));
};
const confirmBox = () =>
  document.querySelector<HTMLDialogElement>('#paste-confirm')!;
const listed = () =>
  [...confirmBox().querySelectorAll('li')].map((li) => li.textContent);
const press = (id: string) =>
  document.querySelector<HTMLButtonElement>(id)!.click();
test('pasted files wait for confirmation, and a pasted folder is refused like a dropped one', async () => {
  await mount();
  const shot = new File(['x'], 'image.png');
  const event = paste(
    [shot, { isDirectory: false }],
    [new File([], 'posters'), { isDirectory: true }],
  );
  await tick();
  expect(event.defaultPrevented).toBe(true);
  expect(document.querySelector('#notice span')?.textContent).toBe(
    "Folders can't be uploaded. Zip posters first.",
  );
  expect(confirmBox().open).toBe(true);
  expect(confirmBox().querySelector('#paste-title')!.textContent).toBe(
    'Upload 1 pasted file?',
  );
  expect(listed()).toEqual(['image.png1 B']);
  expect(confirmBox().querySelector('#paste-note')!.textContent).toContain(
    'Kept 60 days.',
  );
  expect(mocks.uploads).toHaveLength(0);
  press('#paste-upload');
  await tick();
  expect(confirmBox().open).toBe(false);
  expect(mocks.uploads.map((upload) => upload.file)).toEqual([shot]);
});
test('cancelling or dismissing a paste uploads nothing; a second paste joins the open list', async () => {
  await mount();
  const a = new File(['x'], 'a.png'),
    b = new File(['yy'], 'b.zip');
  paste([a, { isDirectory: false }]);
  paste([b, { isDirectory: false }]);
  await tick();
  expect(confirmBox().querySelector('#paste-title')!.textContent).toBe(
    'Upload 2 pasted files?',
  );
  expect(listed()).toEqual(['a.png1 B', 'b.zip2 B']);
  press('#paste-cancel');
  await tick();
  expect(confirmBox().open).toBe(false);
  paste([a, { isDirectory: false }]);
  await tick();
  expect(listed()).toEqual(['a.png1 B']);
  confirmBox().close();
  press('#paste-upload');
  await tick();
  expect(mocks.uploads).toHaveLength(0);
});
test('a pasted file name is shown as text, never as markup', async () => {
  await mount();
  paste([new File(['x'], '<img src=x onerror=alert(1)>.png'), undefined]);
  await tick();
  expect(confirmBox().querySelector('img')).toBeNull();
  expect(listed()[0]).toContain('<img src=x onerror=alert(1)>.png');
});
test('pasting text is left alone', async () => {
  await mount();
  const event = paste();
  await tick();
  expect(event.defaultPrevented).toBe(false);
  expect(confirmBox().open).toBe(false);
});
test('a clipboard with text and a file pastes text into a field, and offers the file elsewhere', async () => {
  await mount();
  const shot = new File(['x'], 'image.png');
  const mixed = (target: EventTarget) =>
    transfer('paste', [[shot, { isDirectory: false }]], { text: true, target });
  const typed = mixed(document.querySelector('#search')!);
  await tick();
  expect(typed.defaultPrevented).toBe(false);
  expect(confirmBox().open).toBe(false);
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  document.body.append(checkbox);
  expect(mixed(checkbox).defaultPrevented).toBe(true);
  await tick();
  expect(confirmBox().open).toBe(true);
  press('#paste-cancel');
  checkbox.remove();
  expect(mixed(document.body).defaultPrevented).toBe(true);
  await tick();
  expect(confirmBox().open).toBe(true);
  expect(mocks.uploads).toHaveLength(0);
});
test('dashboard shortcuts stay quiet while the paste confirmation is open', async () => {
  await mount();
  const picker = vi.spyOn(
    document.querySelector<HTMLInputElement>('#picker')!,
    'click',
  );
  paste([new File(['x'], 'a.png'), undefined]);
  await tick();
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'u' }));
  expect(picker).not.toHaveBeenCalled();
  press('#paste-cancel');
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'u' }));
  expect(picker).toHaveBeenCalledOnce();
});
test('a paste right after Cancel starts a fresh list that survives the late close event', async () => {
  await mount();
  const a = new File(['x'], 'a.png'),
    b = new File(['yy'], 'b.png');
  paste([a, undefined]);
  await tick();
  press('#paste-cancel');
  paste([b, undefined]);
  expect(listed()).toEqual(['b.png2 B']);
  await tick();
  press('#paste-upload');
  await tick();
  expect(mocks.uploads.map((upload) => upload.file)).toEqual([b]);
});

test('composers omit retention sentences while paste confirmation keeps the latest listed policy', async () => {
  await mount(45);
  expect(document.querySelector('#composer .composer-hint')).toBeNull();
  expect(document.querySelector('#text-hint')).toBeNull();
  const describedBy = document
    .querySelector('#text-draft')!
    .getAttribute('aria-describedby')!
    .split(/\s+/);
  for (const id of describedBy)
    expect(document.getElementById(id)).not.toBeNull();
  paste([new File(['x'], 'policy.txt'), { isDirectory: false }]);
  await tick();
  expect(document.querySelector('#paste-note')?.textContent).toContain(
    'Kept 60 days',
  );
});

test('paste policy uses committed session metadata while its first listing is pending, then follows the listing', async () => {
  let release!: (response: Response) => void;
  const pending = mount(
    7,
    new Promise<Response>((resolve) => {
      release = resolve;
    }),
  );
  await tick();
  const file = new File(['x'], 'shared-policy.txt');
  paste([file, { isDirectory: false }]);
  await tick();
  const initialNote = document.querySelector('#paste-note')!.textContent;
  press('#paste-cancel');
  release(
    Response.json({
      retentionDays: 14,
      files: [],
      usedBytes: 0,
      reservedBytes: 0,
      budgetBytes: 200 * 1024 ** 3,
    }),
  );
  await pending;
  paste([file, { isDirectory: false }]);
  await tick();
  expect(initialNote).toContain('Kept 7 days.');
  expect(document.querySelector('#paste-note')!.textContent).toContain(
    'Kept 14 days.',
  );
});

class MockDirectChannel extends EventTarget {
  readyState: RTCDataChannelState = 'connecting';
  binaryType: BinaryType = 'blob';
  bufferedAmount = 0;
  bufferedAmountLowThreshold = 0;
  onSend?: (
    data: string | ArrayBuffer | ArrayBufferView,
    dc: MockDirectChannel,
  ) => void;
  send(data: string | ArrayBuffer | ArrayBufferView) {
    if (this.readyState !== 'open') throw new Error('closed');
    this.onSend?.(data, this);
  }
  close() {
    if (this.readyState === 'closed') return;
    this.readyState = 'closed';
    this.dispatchEvent(new Event('close'));
  }
  open() {
    this.readyState = 'open';
    this.dispatchEvent(new Event('open'));
  }
  receive(data: string | ArrayBuffer) {
    this.dispatchEvent(new MessageEvent('message', { data }));
  }
}

function stubDirectRTC(
  onSend: (
    data: string | ArrayBuffer | ArrayBufferView,
    dc: MockDirectChannel,
  ) => void,
) {
  const channels: MockDirectChannel[] = [];
  class MockPeer extends EventTarget {
    iceGatheringState: RTCIceGatheringState = 'complete';
    connectionState: RTCPeerConnectionState = 'connected';
    localDescription: RTCSessionDescriptionInit | null = null;
    channel: MockDirectChannel | null = null;
    createDataChannel() {
      this.channel = new MockDirectChannel();
      this.channel.onSend = onSend;
      channels.push(this.channel);
      return this.channel as unknown as RTCDataChannel;
    }
    async createOffer(): Promise<RTCSessionDescriptionInit> {
      return { type: 'offer', sdp: 'v=0\r\n' };
    }
    async setLocalDescription(desc: RTCSessionDescriptionInit) {
      this.localDescription = desc;
    }
    async setRemoteDescription() {
      queueMicrotask(() => this.channel?.open());
    }
    close() {
      this.connectionState = 'closed';
      this.channel?.close();
    }
  }
  vi.stubGlobal('RTCPeerConnection', MockPeer);
  return channels;
}

test('direct WebRTC upload creates via tus POST, streams bytes, supports pause/resume/cancel and tus fallback on drop', async () => {
  const uploadId = '11111111-1111-4111-8111-111111111111';
  let serverOffset = 0;
  let mode: 'complete' | 'pause' | 'drop' | 'quota' | 'expired' = 'complete';
  const calls: {
    url: string;
    method: string;
    headers: Record<string, string>;
  }[] = [];

  stubDirectRTC((data, dc) => {
    if (typeof data !== 'string') {
      const size =
        data instanceof ArrayBuffer ? data.byteLength : data.byteLength;
      if (mode === 'drop') {
        queueMicrotask(() => dc.close());
        return;
      }
      serverOffset += size;
      return;
    }
    const msg = JSON.parse(data);
    if (msg.op === 'upload') {
      if (mode === 'quota') {
        queueMicrotask(() =>
          dc.receive(
            JSON.stringify({
              op: 'error',
              status: 507,
              error: 'Insufficient disk headroom',
            }),
          ),
        );
        return;
      }
      if (mode === 'expired') {
        queueMicrotask(() =>
          dc.receive(
            JSON.stringify({
              op: 'error',
              status: 401,
              error: 'Authentication required',
            }),
          ),
        );
        return;
      }
      queueMicrotask(() =>
        dc.receive(
          JSON.stringify({
            op: 'upload-ready',
            id: msg.id,
            offset: msg.offset,
          }),
        ),
      );
    } else if (msg.op === 'upload-end') {
      if (mode === 'drop') return;
      queueMicrotask(() =>
        dc.receive(
          JSON.stringify({
            op: 'upload-done',
            id: uploadId,
            offset: serverOffset,
            completed: true,
          }),
        ),
      );
    } else if (msg.op === 'upload-pause') {
      queueMicrotask(() =>
        dc.receive(
          JSON.stringify({
            op: 'upload-done',
            id: uploadId,
            offset: serverOffset,
            completed: false,
          }),
        ),
      );
    }
  });

  const fetcher = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const u = String(url);
    const method = (init?.method ?? 'GET').toUpperCase();
    const h = Object.fromEntries(new Headers(init?.headers).entries());
    calls.push({ url: u, method, headers: h });
    if (u === '/api/session')
      return Response.json({
        authenticated: true,
        csrfToken: 'test-csrf',
        retentionDays: 30,
      });
    if (u === '/api/direct/offer') return Response.json({ sdp: 'v=0\r\n' });
    if (u === '/api/uploads' && method === 'POST')
      return new Response(null, {
        status: 201,
        headers: { Location: `/api/uploads/${uploadId}` },
      });
    if (u.endsWith(`/api/uploads/${uploadId}`) && method === 'HEAD')
      return new Response(null, {
        status: 200,
        headers: { 'Upload-Offset': String(serverOffset) },
      });
    if (u.endsWith(`/api/uploads/${uploadId}`) && method === 'DELETE')
      return new Response(null, { status: 204 });
    return Response.json({
      retentionDays: 30,
      files: [],
      usedBytes: 0,
      reservedBytes: 0,
      budgetBytes: 200 * 1024 ** 3,
    });
  });

  document.body.innerHTML = '<main id="app"></main>';
  await createDashboard(document.querySelector('#app')!, { fetch: fetcher });

  select(new File(['hello direct'], 'direct.bin'));
  await vi.waitFor(() =>
    expect(document.body.textContent).toContain('On your shelf'),
  );
  expect(mocks.uploads).toHaveLength(0);
  const postCall = calls.find(
    (c) => c.url === '/api/uploads' && c.method === 'POST',
  )!;
  expect(postCall.headers['tus-resumable']).toBe('1.0.0');
  expect(postCall.headers['x-csrf-token']).toBe('test-csrf');
  expect(postCall.headers['upload-length']).toBe('12');

  mode = 'drop';
  serverOffset = 0;
  select(new File(['drop-me'], 'drop.bin'));
  await vi.waitFor(() => expect(mocks.uploads).toHaveLength(1));
  expect(mocks.uploads[0].options.uploadUrl).toContain(
    `/api/uploads/${uploadId}`,
  );
  mocks.uploads[0].options.onSuccess!({} as never);
  await tick();

  mode = 'quota';
  serverOffset = 0;
  select(new File(['too-big'], 'quota.bin'));
  await vi.waitFor(() =>
    expect(document.body.textContent).toContain('Not enough space'),
  );
  expect(mocks.uploads).toHaveLength(1);

  mode = 'expired';
  select(new File(['unauth'], 'unauth.bin'));
  await vi.waitFor(() =>
    expect(document.querySelector('a[href="/auth/login"]')).not.toBeNull(),
  );
});

test('direct upload pause preserves uploadUrl, resume checks HEAD offset, and cancel sends DELETE', async () => {
  const uploadId = '22222222-2222-4222-8222-222222222222';
  let serverOffset = 0;
  let holdReady = false;
  const calls: {
    url: string;
    method: string;
    headers: Record<string, string>;
  }[] = [];
  const startOffsets: number[] = [];

  stubDirectRTC((data, dc) => {
    if (typeof data !== 'string') {
      serverOffset += data.byteLength;
      return;
    }
    const msg = JSON.parse(data);
    if (msg.op === 'upload') {
      startOffsets.push(msg.offset);
      if (!holdReady) {
        queueMicrotask(() =>
          dc.receive(
            JSON.stringify({
              op: 'upload-ready',
              id: msg.id,
              offset: msg.offset,
            }),
          ),
        );
      }
    } else if (msg.op === 'upload-pause') {
      queueMicrotask(() =>
        dc.receive(
          JSON.stringify({
            op: 'upload-done',
            id: uploadId,
            offset: serverOffset,
            completed: false,
          }),
        ),
      );
    }
  });

  const fetcher = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const u = String(url);
    const method = (init?.method ?? 'GET').toUpperCase();
    calls.push({
      url: u,
      method,
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
    });
    if (u === '/api/session')
      return Response.json({
        authenticated: true,
        csrfToken: 'test-csrf',
        retentionDays: 30,
      });
    if (u === '/api/direct/offer') return Response.json({ sdp: 'v=0\r\n' });
    if (u === '/api/uploads' && method === 'POST')
      return new Response(null, {
        status: 201,
        headers: { Location: `/api/uploads/${uploadId}` },
      });
    if (u.endsWith(`/api/uploads/${uploadId}`) && method === 'HEAD')
      return new Response(null, {
        status: 200,
        headers: { 'Upload-Offset': String(serverOffset) },
      });
    if (u.endsWith(`/api/uploads/${uploadId}`) && method === 'DELETE')
      return new Response(null, { status: 204 });
    return Response.json({
      retentionDays: 30,
      files: [],
      usedBytes: 0,
      reservedBytes: 0,
      budgetBytes: 200 * 1024 ** 3,
    });
  });

  document.body.innerHTML = '<main id="app"></main>';
  await createDashboard(document.querySelector('#app')!, { fetch: fetcher });

  holdReady = true;
  select(new File([new Uint8Array(128 * 1024)], 'pausable.bin'));
  await vi.waitFor(() =>
    expect(
      calls.some((c) => c.url === '/api/uploads' && c.method === 'POST'),
    ).toBe(true),
  );
  serverOffset = 65536;
  document.querySelector<HTMLButtonElement>('[data-action="pause"]')!.click();
  await vi.waitFor(() =>
    expect(document.querySelector('.tr.paused')).not.toBeNull(),
  );

  document.querySelector<HTMLButtonElement>('[data-action="resume"]')!.click();
  await vi.waitFor(() =>
    expect(
      calls.some(
        (c) =>
          c.method === 'HEAD' && c.url.endsWith(`/api/uploads/${uploadId}`),
      ),
    ).toBe(true),
  );
  await vi.waitFor(() => expect(startOffsets).toEqual([0, 65536]));

  document.querySelector<HTMLButtonElement>('[data-action="cancel"]')!.click();
  await vi.waitFor(() =>
    expect(document.body.textContent).toContain('Cancelled'),
  );
  const delCall = calls.find(
    (c) => c.method === 'DELETE' && c.url.endsWith(`/api/uploads/${uploadId}`),
  )!;
  expect(delCall.headers['tus-resumable']).toBe('1.0.0');
  expect(delCall.headers['x-csrf-token']).toBe('test-csrf');
});

test('direct upload persists fingerprint for reload resume and falls back if upload-done returns incomplete', async () => {
  const uploadId = '33333333-3333-4333-8333-333333333333';
  let serverOffset = 0;
  let sendIncomplete = false;
  const calls: { url: string; method: string }[] = [];

  stubDirectRTC((data, dc) => {
    if (typeof data !== 'string') {
      serverOffset += data.byteLength;
      return;
    }
    const msg = JSON.parse(data);
    if (msg.op === 'upload') {
      queueMicrotask(() =>
        dc.receive(
          JSON.stringify({
            op: 'upload-ready',
            id: msg.id,
            offset: msg.offset,
          }),
        ),
      );
    } else if (msg.op === 'upload-end') {
      queueMicrotask(() =>
        dc.receive(
          JSON.stringify({
            op: 'upload-done',
            id: uploadId,
            offset: sendIncomplete ? 4 : serverOffset,
            completed: !sendIncomplete,
          }),
        ),
      );
    }
  });

  const fetcher = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const u = String(url);
    const method = (init?.method ?? 'GET').toUpperCase();
    calls.push({ url: u, method });
    if (u === '/api/session')
      return Response.json({
        authenticated: true,
        csrfToken: 'test-csrf',
        retentionDays: 30,
      });
    if (u === '/api/direct/offer') return Response.json({ sdp: 'v=0\r\n' });
    if (u === '/api/uploads' && method === 'POST')
      return new Response(null, {
        status: 201,
        headers: { Location: `/api/uploads/${uploadId}` },
      });
    if (u.endsWith(`/api/uploads/${uploadId}`) && method === 'HEAD')
      return new Response(null, {
        status: 200,
        headers: { 'Upload-Offset': String(serverOffset) },
      });
    return Response.json({
      retentionDays: 30,
      files: [],
      usedBytes: 0,
      reservedBytes: 0,
      budgetBytes: 200 * 1024 ** 3,
    });
  });

  const file = new File(['hello-reload'], 'reload.bin', { lastModified: 999 });
  sendIncomplete = true;
  document.body.innerHTML = '<main id="app"></main>';
  await createDashboard(document.querySelector('#app')!, { fetch: fetcher });
  select(file);
  await vi.waitFor(() => expect(mocks.uploads).toHaveLength(1));
  expect(mocks.stored.size).toBe(1);

  sendIncomplete = false;
  serverOffset = 5;
  calls.length = 0;
  mocks.uploads.length = 0;
  document.body.innerHTML = '<main id="app"></main>';
  await createDashboard(document.querySelector('#app')!, { fetch: fetcher });
  select(file);
  await vi.waitFor(() =>
    expect(document.body.textContent).toContain('On your shelf'),
  );
  expect(
    calls.some((c) => c.method === 'POST' && c.url === '/api/uploads'),
  ).toBe(false);
  expect(
    calls.some(
      (c) => c.method === 'HEAD' && c.url.endsWith(`/api/uploads/${uploadId}`),
    ),
  ).toBe(true);
  expect(mocks.stored.size).toBe(0);
});

test('pause and resume while tus preparation is pending does not start duplicate uploads', async () => {
  let releasePrevious!: (value: unknown[]) => void;
  let calls = 0;
  let pendingFirst = true;
  mocks.findPrevious = () => {
    calls++;
    if (pendingFirst) {
      pendingFirst = false;
      return new Promise((resolve) => {
        releasePrevious = resolve;
      });
    }
    return Promise.resolve([]);
  };
  const fetcher = vi.fn(async (url: RequestInfo | URL) =>
    Response.json(
      String(url) === '/api/session'
        ? {
            authenticated: true,
            csrfToken: 'test-csrf',
            retentionDays: 30,
            shelf: {
              files: [],
              textCount: 0,
              retentionDays: 30,
              usedBytes: 0,
              reservedBytes: 0,
              budgetBytes: 200 * 1024 ** 3,
            },
          }
        : {
            files: [],
            textCount: 0,
            retentionDays: 30,
            usedBytes: 0,
            reservedBytes: 0,
            budgetBytes: 200 * 1024 ** 3,
          },
    ),
  );
  document.body.innerHTML = '<main id="app"></main>';
  await createDashboard(document.querySelector('#app')!, { fetch: fetcher });
  const file = new File(['hello'], 'race.bin', { lastModified: 42 });
  try {
    select(file);
    await vi.waitFor(() => expect(calls).toBe(1));
    document.querySelector<HTMLButtonElement>('[data-action="pause"]')!.click();
    await vi.waitFor(() =>
      expect(
        document.querySelector<HTMLButtonElement>('[data-action="resume"]'),
      ).not.toBeNull(),
    );
    document
      .querySelector<HTMLButtonElement>('[data-action="resume"]')!
      .click();
    await vi.waitFor(() =>
      expect(mocks.uploads[0].start).toHaveBeenCalledTimes(1),
    );
    releasePrevious([]);
    await Promise.resolve();
    await Promise.resolve();
    expect(mocks.uploads).toHaveLength(1);
    expect(mocks.uploads[0].start).toHaveBeenCalledTimes(1);
  } finally {
    mocks.findPrevious = undefined;
  }
});
