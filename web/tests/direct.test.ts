import { afterEach, expect, test, vi } from 'vitest';
import {
  createDirectClient,
  DirectError,
  DirectTransportError,
} from '../src/direct';
import { createRequest, type Request } from '../src/request';

class FakeDataChannel extends EventTarget {
  readyState: RTCDataChannelState = 'connecting';
  binaryType: BinaryType = 'blob';
  bufferedAmount = 0;
  bufferedAmountLowThreshold = 0;
  sent: (string | ArrayBuffer)[] = [];
  closed = false;
  onopen: ((ev: Event) => void) | null = null;
  onclose: ((ev: Event) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onbufferedamountlow: ((ev: Event) => void) | null = null;

  constructor(
    readonly label: string,
    readonly options?: RTCDataChannelInit,
  ) {
    super();
  }

  send(data: string | ArrayBuffer | ArrayBufferView) {
    if (this.readyState !== 'open') throw new Error('DataChannel is not open');
    if (typeof data === 'string') {
      this.sent.push(data);
    } else if (data instanceof ArrayBuffer) {
      this.sent.push(data.slice(0));
    } else {
      this.sent.push(
        new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice()
          .buffer,
      );
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.readyState = 'closed';
    this.emit('close', new Event('close'));
  }

  open() {
    this.readyState = 'open';
    this.emit('open', new Event('open'));
  }

  receive(data: string | ArrayBuffer | Uint8Array) {
    this.emit('message', new MessageEvent('message', { data }));
  }

  drain(nextAmount = 0) {
    this.bufferedAmount = nextAmount;
    this.emit('bufferedamountlow', new Event('bufferedamountlow'));
  }

  emit(type: string, event: Event) {
    this.dispatchEvent(event);
    const handler = (this as unknown as Record<string, unknown>)[
      `on${type}`
    ] as ((ev: Event) => void) | null | undefined;
    handler?.(event);
  }
}

class FakePeerConnection extends EventTarget {
  static instances: FakePeerConnection[] = [];
  static autoCompleteIce = true;
  static autoOpenChannel = true;

  iceGatheringState: RTCIceGatheringState = 'new';
  connectionState: RTCPeerConnectionState = 'new';
  localDescription: RTCSessionDescriptionInit | null = null;
  remoteDescription: RTCSessionDescriptionInit | null = null;
  channel: FakeDataChannel | null = null;
  closed = false;
  onicegatheringstatechange: ((ev: Event) => void) | null = null;
  onconnectionstatechange: ((ev: Event) => void) | null = null;

  constructor(readonly config?: RTCConfiguration) {
    super();
    FakePeerConnection.instances.push(this);
  }

  createDataChannel(label: string, options?: RTCDataChannelInit) {
    this.channel = new FakeDataChannel(label, options);
    return this.channel as unknown as RTCDataChannel;
  }

  async createOffer(): Promise<RTCSessionDescriptionInit> {
    return { type: 'offer', sdp: 'v=0\r\no=client 1 1 IN IP4 127.0.0.1\r\n' };
  }

  async setLocalDescription(desc: RTCSessionDescriptionInit) {
    this.localDescription = desc;
    if (FakePeerConnection.autoCompleteIce) {
      this.iceGatheringState = 'complete';
      this.emit(
        'icegatheringstatechange',
        new Event('icegatheringstatechange'),
      );
    }
  }

  async setRemoteDescription(desc: RTCSessionDescriptionInit) {
    this.remoteDescription = desc;
    if (FakePeerConnection.autoOpenChannel && this.channel) {
      queueMicrotask(() => {
        if (!this.closed && this.channel && !this.channel.closed)
          this.channel.open();
      });
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.connectionState = 'closed';
    this.channel?.close();
    this.emit('connectionstatechange', new Event('connectionstatechange'));
  }

  emit(type: string, event: Event) {
    this.dispatchEvent(event);
    const handler = (this as unknown as Record<string, unknown>)[
      `on${type}`
    ] as ((ev: Event) => void) | null | undefined;
    handler?.(event);
  }
}

function installFakeRTC() {
  FakePeerConnection.instances = [];
  FakePeerConnection.autoCompleteIce = true;
  FakePeerConnection.autoOpenChannel = true;
  vi.stubGlobal('RTCPeerConnection', FakePeerConnection);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  FakePeerConnection.instances = [];
});

test('returns unavailable without network calls when RTCPeerConnection is missing', async () => {
  vi.stubGlobal('RTCPeerConnection', undefined);
  const request = vi.fn<Request>();
  const direct = createDirectClient(request);
  expect(direct.supported()).toBe(false);
  expect(await direct.connect()).toBe(false);
  await expect(
    direct.upload(new File(['abc'], 'a.bin'), 'id', 0, {
      onProgress: vi.fn(),
    }),
  ).rejects.toBeInstanceOf(DirectTransportError);
  await expect(
    direct.download('id', 0, { onChunk: vi.fn() }),
  ).rejects.toBeInstanceOf(DirectTransportError);
  expect(request).not.toHaveBeenCalled();
});

test('connects via POST /api/direct/offer with STUN off-loopback and without STUN on loopback, reuses open channel, and closes on destroy', async () => {
  installFakeRTC();
  const request = vi.fn<Request>(async () =>
    Response.json({ sdp: 'v=0\r\no=server 1 1 IN IP4 127.0.0.1\r\n' }),
  );
  const direct = createDirectClient(request);
  expect(direct.supported()).toBe(true);
  expect(await direct.connect()).toBe(true);
  expect(request).toHaveBeenCalledWith(
    '/api/direct/offer',
    expect.objectContaining({
      method: 'POST',
      body: { sdp: 'v=0\r\no=client 1 1 IN IP4 127.0.0.1\r\n' },
    }),
  );
  expect(FakePeerConnection.instances).toHaveLength(1);
  const pc = FakePeerConnection.instances[0];
  expect(pc.config?.iceServers).toEqual([]);
  expect(pc.channel?.label).toBe('storagi');
  expect(pc.channel?.options).toEqual({ ordered: true });
  expect(pc.channel?.binaryType).toBe('arraybuffer');
  expect(pc.channel?.bufferedAmountLowThreshold).toBe(256 * 1024);

  expect(await direct.connect()).toBe(true);
  expect(request).toHaveBeenCalledTimes(1);

  direct.destroy();
  expect(pc.closed).toBe(true);
  expect(pc.channel?.closed).toBe(true);

  vi.stubGlobal('location', { hostname: 'storagi.example.ts.net' });
  const prod = createDirectClient(request);
  expect(await prod.connect()).toBe(true);
  expect(FakePeerConnection.instances[1].config?.iceServers).toEqual([
    {
      urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'],
    },
  ]);
  prod.destroy();
});

test('caches a 15 second cooldown after connection timeout and retries after cooldown', async () => {
  vi.useFakeTimers();
  installFakeRTC();
  FakePeerConnection.autoOpenChannel = false;
  const request = vi.fn<Request>(async () =>
    Response.json({ sdp: 'v=0\r\no=server\r\n' }),
  );
  const direct = createDirectClient(request);

  const first = direct.connect();
  await vi.advanceTimersByTimeAsync(2500);
  expect(await first).toBe(false);
  expect(request).toHaveBeenCalledTimes(1);

  expect(await direct.connect()).toBe(false);
  expect(request).toHaveBeenCalledTimes(1);

  await vi.advanceTimersByTimeAsync(15_000);
  FakePeerConnection.autoOpenChannel = true;
  expect(await direct.connect()).toBe(true);
  expect(request).toHaveBeenCalledTimes(2);
});

test('streams upload chunks with backpressure, reports progress, and resolves on upload-done', async () => {
  installFakeRTC();
  const request = vi.fn<Request>(async () =>
    Response.json({ sdp: 'v=0\r\no=server\r\n' }),
  );
  const direct = createDirectClient(request);
  expect(await direct.connect()).toBe(true);
  const dc = FakePeerConnection.instances[0].channel!;

  const payload = new Uint8Array(150 * 1024);
  for (let i = 0; i < payload.length; i++) payload[i] = i & 255;
  const file = new File([payload], 'big.bin');
  const progress: number[] = [];

  let sentBinary = 0;
  const origSend = dc.send.bind(dc);
  dc.send = (data) => {
    origSend(data);
    if (typeof data === 'string') {
      const msg = JSON.parse(data);
      if (msg.op === 'upload') {
        queueMicrotask(() =>
          dc.receive(
            JSON.stringify({ op: 'upload-ready', id: msg.id, offset: 0 }),
          ),
        );
      } else if (msg.op === 'upload-end') {
        queueMicrotask(() =>
          dc.receive(
            JSON.stringify({
              op: 'upload-done',
              id: '11111111-1111-4111-8111-111111111111',
              offset: payload.length,
              completed: true,
            }),
          ),
        );
      }
    } else {
      sentBinary++;
      if (sentBinary === 1) {
        dc.bufferedAmount = 1024 * 1024;
        setTimeout(() => dc.drain(0), 5);
      }
    }
  };

  const result = await direct.upload(
    file,
    '11111111-1111-4111-8111-111111111111',
    0,
    { onProgress: (sent) => progress.push(sent) },
  );
  expect(result).toEqual({ offset: payload.length, completed: true });
  expect(progress).toEqual([65536, 131072, payload.length]);
  const binaryChunks = dc.sent.filter(
    (entry): entry is ArrayBuffer => entry instanceof ArrayBuffer,
  );
  expect(binaryChunks).toHaveLength(3);
  expect(binaryChunks.map((c) => c.byteLength)).toEqual([
    65536,
    65536,
    payload.length - 131072,
  ]);
});

test('upload supports pause, cancel, server status errors, and channel drops', async () => {
  installFakeRTC();
  const request = vi.fn<Request>(async () =>
    Response.json({ sdp: 'v=0\r\no=server\r\n' }),
  );
  const direct = createDirectClient(request);
  expect(await direct.connect()).toBe(true);
  const dc = FakePeerConnection.instances[0].channel!;

  const pauseController = new AbortController();
  const file = new File([new Uint8Array(200 * 1024)], 'pause.bin');
  const origSend = dc.send.bind(dc);
  dc.send = (data) => {
    origSend(data);
    if (typeof data === 'string') {
      const msg = JSON.parse(data);
      if (msg.op === 'upload')
        queueMicrotask(() =>
          dc.receive(
            JSON.stringify({ op: 'upload-ready', id: msg.id, offset: 0 }),
          ),
        );
      if (msg.op === 'upload-pause')
        queueMicrotask(() =>
          dc.receive(
            JSON.stringify({
              op: 'upload-done',
              id: '11111111-1111-4111-8111-111111111111',
              offset: 65536,
              completed: false,
            }),
          ),
        );
    }
  };
  const paused = await direct.upload(
    file,
    '11111111-1111-4111-8111-111111111111',
    0,
    {
      pause: pauseController.signal,
      onProgress: (sent) => {
        if (sent >= 65536) pauseController.abort();
      },
    },
  );
  expect(paused).toEqual({ offset: 65536, completed: false });
  expect(
    dc.sent.some(
      (entry) =>
        typeof entry === 'string' && JSON.parse(entry).op === 'upload-pause',
    ),
  ).toBe(true);

  dc.sent = [];
  dc.send = (data) => {
    origSend(data);
    if (typeof data === 'string' && JSON.parse(data).op === 'upload') {
      queueMicrotask(() =>
        dc.receive(
          JSON.stringify({
            op: 'error',
            status: 507,
            error: 'Insufficient disk headroom',
          }),
        ),
      );
    }
  };
  await expect(
    direct.upload(file, '11111111-1111-4111-8111-111111111111', 0, {
      onProgress: vi.fn(),
    }),
  ).rejects.toMatchObject({
    name: 'DirectError',
    status: 507,
  });

  expect(await direct.connect()).toBe(true);
  const dc2 = FakePeerConnection.instances[1].channel!;
  const origSend2 = dc2.send.bind(dc2);
  dc2.send = (data) => {
    origSend2(data);
    if (typeof data === 'string' && JSON.parse(data).op === 'upload') {
      queueMicrotask(() => dc2.close());
    }
  };
  await expect(
    direct.upload(file, '11111111-1111-4111-8111-111111111111', 0, {
      onProgress: vi.fn(),
    }),
  ).rejects.toBeInstanceOf(DirectTransportError);
});

test('download preserves strict frame order with async onChunk and reports received bytes on drop', async () => {
  installFakeRTC();
  const request = vi.fn<Request>(async () =>
    Response.json({ sdp: 'v=0\r\no=server\r\n' }),
  );
  const direct = createDirectClient(request);
  expect(await direct.connect()).toBe(true);
  const dc = FakePeerConnection.instances[0].channel!;

  const origSend = dc.send.bind(dc);
  dc.send = (data) => {
    origSend(data);
    if (typeof data === 'string' && JSON.parse(data).op === 'download') {
      queueMicrotask(() => {
        dc.receive(
          JSON.stringify({
            op: 'download-ready',
            id: '22222222-2222-4222-8222-222222222222',
            size: 6,
            etag: '"22222222-2222-4222-8222-222222222222"',
          }),
        );
        dc.receive(new Uint8Array([1, 2, 3]).buffer);
        dc.receive(new Uint8Array([4, 5, 6]).buffer);
        dc.receive(
          JSON.stringify({
            op: 'download-done',
            id: '22222222-2222-4222-8222-222222222222',
            bytes: 6,
          }),
        );
      });
    }
  };

  const order: number[] = [];
  const onReady = vi.fn();
  const res = await direct.download('22222222-2222-4222-8222-222222222222', 0, {
    onReady,
    async onChunk(chunk) {
      if (chunk[0] === 1) await new Promise((r) => setTimeout(r, 15));
      order.push(...chunk);
    },
  });
  expect(onReady).toHaveBeenCalledWith({
    size: 6,
    etag: '"22222222-2222-4222-8222-222222222222"',
  });
  expect(order).toEqual([1, 2, 3, 4, 5, 6]);
  expect(res).toEqual({
    bytes: 6,
    size: 6,
    etag: '"22222222-2222-4222-8222-222222222222"',
  });

  dc.send = (data) => {
    origSend(data);
    if (typeof data === 'string' && JSON.parse(data).op === 'download') {
      queueMicrotask(() => {
        dc.receive(
          JSON.stringify({
            op: 'download-ready',
            id: '22222222-2222-4222-8222-222222222222',
            size: 10,
            etag: '"etag-mid"',
          }),
        );
        dc.receive(new Uint8Array([10, 20, 30, 40]).buffer);
        dc.close();
      });
    }
  };
  const droppedChunks: number[] = [];
  await expect(
    direct.download('22222222-2222-4222-8222-222222222222', 0, {
      async onChunk(chunk) {
        await new Promise((r) => setTimeout(r, 5));
        droppedChunks.push(...chunk);
      },
    }),
  ).rejects.toMatchObject({
    name: 'DirectTransportError',
    etag: '"etag-mid"',
    size: 10,
  });
  expect(droppedChunks).toEqual([10, 20, 30, 40]);
});

test('download propagates server errors and abort sends cancel', async () => {
  installFakeRTC();
  const request = vi.fn<Request>(async () =>
    Response.json({ sdp: 'v=0\r\no=server\r\n' }),
  );
  const direct = createDirectClient(request);
  expect(await direct.connect()).toBe(true);
  const dc = FakePeerConnection.instances[0].channel!;
  const origSend = dc.send.bind(dc);

  dc.send = (data) => {
    origSend(data);
    if (typeof data === 'string' && JSON.parse(data).op === 'download') {
      queueMicrotask(() =>
        dc.receive(
          JSON.stringify({ op: 'error', status: 401, error: 'Auth required' }),
        ),
      );
    }
  };
  await expect(
    direct.download('22222222-2222-4222-8222-222222222222', 0, {
      onChunk: vi.fn(),
    }),
  ).rejects.toBeInstanceOf(DirectError);

  const direct2 = createDirectClient(request);
  expect(await direct2.connect()).toBe(true);
  const dc2 = FakePeerConnection.instances[1].channel!;
  const origSend2 = dc2.send.bind(dc2);
  const ac = new AbortController();
  dc2.sent = [];
  dc2.send = (data) => {
    origSend2(data);
    if (typeof data === 'string' && JSON.parse(data).op === 'download') {
      queueMicrotask(() => ac.abort());
    }
  };
  await expect(
    direct2.download('22222222-2222-4222-8222-222222222222', 0, {
      signal: ac.signal,
      onChunk: vi.fn(),
    }),
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(
    dc2.sent.some(
      (entry) => typeof entry === 'string' && JSON.parse(entry).op === 'cancel',
    ),
  ).toBe(true);
});

test('a 503 direct offer response falls back without marking the dashboard offline', async () => {
  installFakeRTC();
  const onOffline = vi.fn();
  const onLocked = vi.fn();
  const request = createRequest({
    fetch: vi.fn(async () =>
      Response.json({ error: 'Too many direct connections' }, { status: 503 }),
    ),
    csrf: () => 'csrf-token',
    onLocked,
    onOffline,
    keepalive: () => false,
  });
  const direct = createDirectClient(request);
  expect(await direct.connect()).toBe(false);
  expect(onOffline).not.toHaveBeenCalled();
  expect(onLocked).not.toHaveBeenCalled();
});

test('busy flag claims the channel before acquire resolves so concurrent ops cannot collide', async () => {
  installFakeRTC();
  let resolveOffer!: (res: Response) => void;
  const request = vi.fn<Request>(
    () =>
      new Promise<Response>((resolve) => {
        resolveOffer = resolve;
      }),
  );
  const direct = createDirectClient(request);
  const first = direct.download('11111111-1111-4111-8111-111111111111', 0, {
    onChunk: vi.fn(),
  });
  const second = direct.download('22222222-2222-4222-8222-222222222222', 0, {
    onChunk: vi.fn(),
  });
  await expect(second).rejects.toMatchObject({
    name: 'DirectTransportError',
    message: 'Direct channel busy',
  });
  resolveOffer(Response.json({ sdp: 'v=0\r\no=server\r\n' }));
  await vi.waitFor(
    () => {
      const ch = FakePeerConnection.instances[0]?.channel;
      expect(
        ch?.sent.some(
          (m) => typeof m === 'string' && JSON.parse(m).op === 'download',
        ),
      ).toBe(true);
    },
    { timeout: 5000 },
  );
  const dc = FakePeerConnection.instances[0].channel!;
  dc.receive(
    JSON.stringify({
      op: 'download-ready',
      id: '11111111-1111-4111-8111-111111111111',
      size: 0,
      etag: '"11111111-1111-4111-8111-111111111111"',
    }),
  );
  dc.receive(
    JSON.stringify({
      op: 'download-done',
      id: '11111111-1111-4111-8111-111111111111',
      bytes: 0,
    }),
  );
  await expect(first).resolves.toMatchObject({ bytes: 0, size: 0 });
});

test('upload respects upload-ack window, ignores mismatched ids, and closes peer on DirectError', async () => {
  installFakeRTC();
  const request = vi.fn<Request>(async () =>
    Response.json({ sdp: 'v=0\r\no=server\r\n' }),
  );
  const direct = createDirectClient(request);
  expect(await direct.connect()).toBe(true);
  const pc = FakePeerConnection.instances[0];
  const dc = pc.channel!;
  const origSend = dc.send.bind(dc);
  const id = '33333333-3333-4333-8333-333333333333';
  let binarySent = 0;
  dc.send = (data) => {
    origSend(data);
    if (typeof data === 'string') {
      const msg = JSON.parse(data);
      if (msg.op === 'upload') {
        queueMicrotask(() => {
          dc.receive(
            JSON.stringify({
              op: 'upload-done',
              id: '99999999-9999-4999-8999-999999999999',
              offset: 0,
              completed: true,
            }),
          );
          dc.receive(JSON.stringify({ op: 'upload-ready', id, offset: 0 }));
        });
      }
    } else if (data instanceof ArrayBuffer) {
      binarySent += data.byteLength;
    }
  };
  const big = new File(
    [new Uint8Array(2 * 1024 * 1024 + 128 * 1024)],
    'big.bin',
  );
  const run = direct.upload(big, id, 0, { onProgress: vi.fn() });
  await vi.waitFor(
    () => {
      expect(binarySent).toBe(2 * 1024 * 1024);
    },
    { timeout: 5000 },
  );
  await new Promise((r) => setTimeout(r, 20));
  expect(binarySent).toBe(2 * 1024 * 1024);
  dc.receive(
    JSON.stringify({ op: 'error', id, status: 507, error: 'Disk full' }),
  );
  await expect(run).rejects.toBeInstanceOf(DirectError);
  expect(pc.closed).toBe(true);
});

test('download sends download-ack every 512 KiB and rejects server over-delivery', async () => {
  installFakeRTC();
  const request = vi.fn<Request>(async () =>
    Response.json({ sdp: 'v=0\r\no=server\r\n' }),
  );
  const direct = createDirectClient(request);
  expect(await direct.connect()).toBe(true);
  const pc = FakePeerConnection.instances[0];
  const dc = pc.channel!;
  const origSend = dc.send.bind(dc);
  const id = '44444444-4444-4444-8444-444444444444';
  const acks: number[] = [];
  dc.send = (data) => {
    origSend(data);
    if (typeof data === 'string') {
      const msg = JSON.parse(data);
      if (msg.op === 'download-ack') acks.push(msg.offset);
      if (msg.op === 'download') {
        queueMicrotask(() => {
          dc.receive(
            JSON.stringify({
              op: 'download-ready',
              id,
              size: 512 * 1024,
              etag: `"${id}"`,
            }),
          );
          dc.receive(new Uint8Array(512 * 1024).buffer);
          dc.receive(new Uint8Array(16).buffer);
        });
      }
    }
  };
  await expect(
    direct.download(id, 0, { onChunk: vi.fn() }),
  ).rejects.toBeInstanceOf(DirectTransportError);
  expect(acks).toEqual([512 * 1024]);
  expect(pc.closed).toBe(true);
});
