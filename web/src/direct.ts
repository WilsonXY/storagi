import type { Request } from './request';

const STUN_SERVERS = [
  'stun:stun.l.google.com:19302',
  'stun:stun.cloudflare.com:3478',
];
const ICE_GATHER_MS = 1200;
const CHANNEL_OPEN_MS = 2500;
const COOLDOWN_MS = 15_000;
const PAUSE_ACK_MS = 2000;
const UPLOAD_CHUNK = 65536;
const ACK_INTERVAL = 512 * 1024;
const FLOW_WINDOW = 2 * 1024 * 1024;
const BUFFERED_LOW = 256 * 1024;
const BUFFERED_HIGH = 1024 * 1024;

export class DirectError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'DirectError';
  }
}

export class DirectTransportError extends Error {
  readonly etag: string;
  readonly size: number;

  constructor(message: string, info: { etag?: string; size?: number } = {}) {
    super(message);
    this.name = 'DirectTransportError';
    this.etag = info.etag ?? '';
    this.size = info.size ?? 0;
  }
}

export type DirectClient = ReturnType<typeof createDirectClient>;

function abortError() {
  return new DOMException('Cancelled', 'AbortError');
}

function sendJson(dc: RTCDataChannel, payload: Record<string, unknown>) {
  try {
    if (dc.readyState === 'open') dc.send(JSON.stringify(payload));
  } catch {}
}

function readBlob(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer();
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('Read failed'));
    reader.readAsArrayBuffer(blob);
  });
}

function toBytes(data: unknown): Uint8Array {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data))
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return new Uint8Array(0);
}

function isLoopbackHost(hostname: string) {
  return (
    hostname === '127.0.0.1' ||
    hostname === 'localhost' ||
    hostname === '[::1]' ||
    hostname === '::1'
  );
}

export function createDirectClient(request: Request) {
  let pc: RTCPeerConnection | null = null;
  let dc: RTCDataChannel | null = null;
  let connecting: Promise<RTCDataChannel | null> | null = null;
  let cooldownUntil = 0;
  let busy = false;
  let epoch = 0;

  const supported = () => typeof RTCPeerConnection !== 'undefined';

  function closePeer(targetPc?: RTCPeerConnection | null) {
    const p = targetPc ?? pc;
    const c = targetPc ? null : dc;
    if (!targetPc || targetPc === pc) {
      pc = null;
      dc = null;
    }
    try {
      c?.close();
    } catch {}
    try {
      p?.close();
    } catch {}
  }

  async function openChannel(myEpoch: number): Promise<RTCDataChannel | null> {
    if (!supported()) return null;
    let peer: RTCPeerConnection | null = null;
    let channel: RTCDataChannel | null = null;
    const fail = (cool: boolean) => {
      try {
        channel?.close();
      } catch {}
      try {
        peer?.close();
      } catch {}
      if (cool && epoch === myEpoch) cooldownUntil = Date.now() + COOLDOWN_MS;
      return null;
    };
    try {
      const loopback =
        typeof location !== 'undefined' && isLoopbackHost(location.hostname);
      peer = new RTCPeerConnection({
        iceServers: loopback ? [] : [{ urls: STUN_SERVERS }],
      });
      channel = peer.createDataChannel('storagi', { ordered: true });
      channel.binaryType = 'arraybuffer';
      channel.bufferedAmountLowThreshold = BUFFERED_LOW;

      const offer = await peer.createOffer();
      if (epoch !== myEpoch) return fail(false);
      await peer.setLocalDescription(offer);
      if (epoch !== myEpoch) return fail(false);

      if (peer.iceGatheringState !== 'complete') {
        await new Promise<void>((resolve) => {
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            peer!.removeEventListener('icegatheringstatechange', onGather);
            resolve();
          };
          const onGather = () => {
            if (peer!.iceGatheringState === 'complete') finish();
          };
          const timer = setTimeout(finish, ICE_GATHER_MS);
          peer!.addEventListener('icegatheringstatechange', onGather);
        });
      }
      if (epoch !== myEpoch) return fail(false);
      const localSdp = peer.localDescription?.sdp;
      if (!localSdp) return fail(true);

      const response = await request('/api/direct/offer', {
        method: 'POST',
        body: { sdp: localSdp },
        silentOffline: true,
      });
      if (epoch !== myEpoch) return fail(false);
      const answer = (await response.json()) as { sdp?: string };
      if (!answer?.sdp) return fail(true);

      const opened = new Promise<boolean>((resolve) => {
        let done = false;
        const finish = (ok: boolean) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          channel!.removeEventListener('open', onOpen);
          channel!.removeEventListener('close', onFail);
          channel!.removeEventListener('error', onFail);
          peer!.removeEventListener('connectionstatechange', onState);
          resolve(ok);
        };
        const onOpen = () => finish(true);
        const onFail = () => finish(false);
        const onState = () => {
          if (
            peer!.connectionState === 'failed' ||
            peer!.connectionState === 'closed'
          )
            finish(false);
        };
        const timer = setTimeout(() => finish(false), CHANNEL_OPEN_MS);
        channel!.addEventListener('open', onOpen);
        channel!.addEventListener('close', onFail);
        channel!.addEventListener('error', onFail);
        peer!.addEventListener('connectionstatechange', onState);
        if (channel!.readyState === 'open') finish(true);
      });

      await peer.setRemoteDescription({ type: 'answer', sdp: answer.sdp });
      const ok = await opened;
      if (!ok || epoch !== myEpoch) return fail(true);

      const activePeer = peer;
      const activeChannel = channel;
      const onDrop = () => {
        if (pc === activePeer) closePeer(activePeer);
      };
      activeChannel.addEventListener('close', onDrop, { once: true });
      activeChannel.addEventListener('error', onDrop, { once: true });
      activePeer.addEventListener('connectionstatechange', () => {
        if (
          activePeer.connectionState === 'failed' ||
          activePeer.connectionState === 'closed'
        )
          onDrop();
      });
      pc = activePeer;
      dc = activeChannel;
      return activeChannel;
    } catch {
      return fail(true);
    }
  }

  async function acquire(signal?: AbortSignal): Promise<RTCDataChannel | null> {
    if (!supported() || signal?.aborted) return null;
    if (dc && dc.readyState === 'open') return dc;
    if (Date.now() < cooldownUntil) return null;
    if (!connecting) {
      const myEpoch = epoch;
      const pending = openChannel(myEpoch).finally(() => {
        if (connecting === pending) connecting = null;
      });
      connecting = pending;
    }
    const ch = signal
      ? await new Promise<RTCDataChannel | null>((resolve) => {
          let settled = false;
          const finish = (value: RTCDataChannel | null) => {
            if (settled) return;
            settled = true;
            signal.removeEventListener('abort', onAbort);
            resolve(value);
          };
          const onAbort = () => finish(null);
          signal.addEventListener('abort', onAbort, { once: true });
          void connecting!.then(finish);
        })
      : await connecting;
    if (signal?.aborted) return null;
    return ch && ch.readyState === 'open' ? ch : null;
  }

  async function connect(signal?: AbortSignal): Promise<boolean> {
    return (await acquire(signal)) !== null;
  }

  async function upload(
    file: File,
    id: string,
    offset: number,
    hooks: {
      onProgress: (sent: number) => void;
      signal?: AbortSignal;
      pause?: AbortSignal;
    },
  ): Promise<{ offset: number; completed: boolean }> {
    if (busy) throw new DirectTransportError('Direct channel busy');
    busy = true;
    let channel: RTCDataChannel | null = null;
    try {
      channel = await acquire(hooks.signal);
      if (!channel)
        throw new DirectTransportError('Direct connection unavailable');
      let ready = false;
      let acked = offset;
      let doneMsg: { offset: number; completed: boolean } | null = null;
      let failure: Error | null = null;
      let closed = false;
      let wake: (() => void) | null = null;
      const notify = () => {
        const fn = wake;
        wake = null;
        fn?.();
      };
      const onMessage = (event: MessageEvent) => {
        if (typeof event.data !== 'string') return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        if (msg.op === 'upload-ready' && msg.id === id) {
          ready = true;
          notify();
        } else if (
          msg.op === 'upload-ack' &&
          msg.id === id &&
          typeof msg.offset === 'number'
        ) {
          if (msg.offset > acked) acked = msg.offset;
          notify();
        } else if (msg.op === 'upload-done' && msg.id === id) {
          doneMsg = {
            offset: typeof msg.offset === 'number' ? msg.offset : offset,
            completed: Boolean(msg.completed),
          };
          notify();
        } else if (
          msg.op === 'error' &&
          (msg.id === undefined || msg.id === id)
        ) {
          failure = new DirectError(
            typeof msg.status === 'number' ? msg.status : 500,
            typeof msg.error === 'string' ? msg.error : 'Upload failed',
          );
          notify();
        }
      };
      const onClose = () => {
        closed = true;
        notify();
      };
      const onDrain = () => notify();
      const onSignal = () => notify();

      channel.addEventListener('message', onMessage);
      channel.addEventListener('close', onClose);
      channel.addEventListener('error', onClose);
      channel.addEventListener('bufferedamountlow', onDrain);
      hooks.signal?.addEventListener('abort', onSignal);
      hooks.pause?.addEventListener('abort', onSignal);

      const waitEvent = (timeoutMs?: number) =>
        new Promise<void>((resolve) => {
          let settled = false;
          let timer: ReturnType<typeof setTimeout> | undefined;
          const finish = () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (wake === finish) wake = null;
            resolve();
          };
          wake = finish;
          if (timeoutMs !== undefined) timer = setTimeout(finish, timeoutMs);
        });

      const abandon = () => {
        sendJson(channel!, { op: 'cancel' });
        closePeer();
      };

      const cancelNow = () => {
        abandon();
        throw abortError();
      };

      const pauseNow = async (pos: number) => {
        sendJson(channel!, { op: 'upload-pause' });
        const deadline = Date.now() + PAUSE_ACK_MS;
        while (!doneMsg && !failure && !closed && !hooks.signal?.aborted) {
          const left = deadline - Date.now();
          if (left <= 0) break;
          await waitEvent(left);
        }
        if (hooks.signal?.aborted) cancelNow();
        if (!doneMsg) {
          abandon();
          return { offset: pos, completed: false };
        }
        return { offset: doneMsg.offset, completed: false };
      };

      let clean = false;
      try {
        if (hooks.signal?.aborted) cancelNow();
        sendJson(channel, { op: 'upload', id, offset });
        while (!ready && !doneMsg && !failure && !closed) {
          if (hooks.signal?.aborted) cancelNow();
          if (hooks.pause?.aborted) {
            const res = await pauseNow(offset);
            clean = true;
            return res;
          }
          await waitEvent();
        }
        if (hooks.signal?.aborted) cancelNow();
        if (failure) throw failure;
        if (doneMsg) {
          clean = true;
          return doneMsg;
        }
        if (closed || channel.readyState !== 'open')
          throw new DirectTransportError('Direct channel closed');

        let pos = offset;
        while (pos < file.size) {
          if (hooks.signal?.aborted) cancelNow();
          if (hooks.pause?.aborted) {
            const res = await pauseNow(pos);
            clean = true;
            return res;
          }
          if (failure) throw failure;
          if (doneMsg) {
            clean = true;
            return doneMsg;
          }
          if (closed || channel.readyState !== 'open')
            throw new DirectTransportError('Direct channel closed');

          while (
            (channel.bufferedAmount >= BUFFERED_HIGH ||
              pos - acked >= FLOW_WINDOW) &&
            !failure &&
            !doneMsg &&
            !closed &&
            !hooks.signal?.aborted &&
            !hooks.pause?.aborted &&
            channel.readyState === 'open'
          ) {
            await waitEvent(50);
          }
          if (hooks.signal?.aborted) cancelNow();
          if (hooks.pause?.aborted) {
            const res = await pauseNow(pos);
            clean = true;
            return res;
          }
          if (failure) throw failure;
          if (doneMsg) {
            clean = true;
            return doneMsg;
          }
          if (closed || channel.readyState !== 'open')
            throw new DirectTransportError('Direct channel closed');

          const buf = await readBlob(file.slice(pos, pos + UPLOAD_CHUNK));
          if (hooks.signal?.aborted) cancelNow();
          if (hooks.pause?.aborted) {
            const res = await pauseNow(pos);
            clean = true;
            return res;
          }
          if (failure) throw failure;
          if (doneMsg) {
            clean = true;
            return doneMsg;
          }
          if (closed || channel.readyState !== 'open')
            throw new DirectTransportError('Direct channel closed');

          try {
            channel.send(buf);
          } catch {
            throw new DirectTransportError('Direct channel send failed');
          }
          pos += buf.byteLength;
          hooks.onProgress(pos);
        }

        if (!doneMsg && !failure && !closed && channel.readyState === 'open')
          sendJson(channel, { op: 'upload-end' });

        while (!doneMsg && !failure && !closed) {
          if (hooks.signal?.aborted) cancelNow();
          await waitEvent();
        }
        if (hooks.signal?.aborted) cancelNow();
        if (failure) throw failure;
        if (doneMsg) {
          clean = true;
          return doneMsg;
        }
        throw new DirectTransportError(
          'Direct channel closed before completion',
        );
      } finally {
        if (!clean) abandon();
        channel.removeEventListener('message', onMessage);
        channel.removeEventListener('close', onClose);
        channel.removeEventListener('error', onClose);
        channel.removeEventListener('bufferedamountlow', onDrain);
        hooks.signal?.removeEventListener('abort', onSignal);
        hooks.pause?.removeEventListener('abort', onSignal);
      }
    } finally {
      busy = false;
    }
  }

  async function download(
    id: string,
    offset: number,
    hooks: {
      onReady?: (info: { size: number; etag: string }) => void;
      onChunk: (chunk: Uint8Array) => Promise<void> | void;
      signal?: AbortSignal;
    },
  ): Promise<{ bytes: number; size: number; etag: string }> {
    if (busy) throw new DirectTransportError('Direct channel busy');
    busy = true;
    try {
      const channel = await acquire(hooks.signal);
      if (!channel)
        throw new DirectTransportError('Direct connection unavailable');
      let ready = false;
      let received = offset;
      let lastAcked = offset;
      let size = 0;
      let etag = '';
      let settled = false;
      let chain = Promise.resolve();

      return await new Promise<{ bytes: number; size: number; etag: string }>(
        (resolve, reject) => {
          const finish = (
            ok: boolean,
            value: { bytes: number; size: number; etag: string } | Error,
          ) => {
            if (settled) return;
            settled = true;
            channel.removeEventListener('message', onMessage);
            channel.removeEventListener('close', onClose);
            channel.removeEventListener('error', onClose);
            hooks.signal?.removeEventListener('abort', onAbort);
            if (!ok) {
              sendJson(channel, { op: 'cancel' });
              closePeer();
            }
            if (ok)
              resolve(value as { bytes: number; size: number; etag: string });
            else reject(value);
          };

          const onAbort = () => finish(false, abortError());

          const onClose = () => {
            void chain.then(() => {
              finish(
                false,
                new DirectTransportError('Direct channel closed', {
                  etag,
                  size,
                }),
              );
            });
          };

          const onMessage = (event: MessageEvent) => {
            if (settled) return;
            const data = event.data;
            chain = chain.then(async () => {
              if (settled) return;
              if (typeof data === 'string') {
                let msg: Record<string, unknown>;
                try {
                  msg = JSON.parse(data);
                } catch {
                  return;
                }
                if (msg.op === 'download-ready' && msg.id === id) {
                  ready = true;
                  size = typeof msg.size === 'number' ? msg.size : 0;
                  etag = typeof msg.etag === 'string' ? msg.etag : '';
                  hooks.onReady?.({ size, etag });
                } else if (msg.op === 'download-done' && msg.id === id) {
                  if (!ready || received !== size) {
                    finish(
                      false,
                      new DirectTransportError('Direct download truncated', {
                        etag,
                        size,
                      }),
                    );
                    return;
                  }
                  finish(true, { bytes: received - offset, size, etag });
                } else if (
                  msg.op === 'error' &&
                  (msg.id === undefined || msg.id === id)
                ) {
                  finish(
                    false,
                    new DirectError(
                      typeof msg.status === 'number' ? msg.status : 500,
                      typeof msg.error === 'string'
                        ? msg.error
                        : 'Download failed',
                    ),
                  );
                }
                return;
              }
              try {
                const bytes = toBytes(data);
                if (settled) return;
                if (!ready || received + bytes.byteLength > size) {
                  finish(
                    false,
                    new DirectTransportError(
                      'Direct download exceeded expected size',
                      { etag, size },
                    ),
                  );
                  return;
                }
                await hooks.onChunk(bytes);
                received += bytes.byteLength;
                if (received - lastAcked >= ACK_INTERVAL) {
                  lastAcked = received;
                  sendJson(channel, {
                    op: 'download-ack',
                    id,
                    offset: lastAcked,
                  });
                }
              } catch (error) {
                finish(
                  false,
                  error instanceof Error ? error : new Error(String(error)),
                );
              }
            });
          };

          channel.addEventListener('message', onMessage);
          channel.addEventListener('close', onClose);
          channel.addEventListener('error', onClose);
          hooks.signal?.addEventListener('abort', onAbort, { once: true });

          if (hooks.signal?.aborted) {
            onAbort();
            return;
          }
          sendJson(channel, { op: 'download', id, offset });
        },
      );
    } finally {
      busy = false;
    }
  }

  function destroy() {
    epoch++;
    connecting = null;
    closePeer();
  }

  return {
    supported,
    connect,
    upload,
    download,
    destroy,
  };
}
