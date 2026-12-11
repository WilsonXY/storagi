import {
  PeerConnection,
  cleanup as cleanupRtc,
  type DataChannel,
  type RtcConfig,
} from 'node-datachannel';
import type { WriteStream } from 'node:fs';
import { open, stat } from 'node:fs/promises';
import path from 'node:path';
import { HttpError, type Storage } from './storage.js';
import {
  HEADROOM_CHECK_INTERVAL,
  type FileLocks,
  type Transfers,
} from './transfers.js';

const ID = /^[a-f0-9-]{36}$/;
const MAX_PEERS = 4;
const MAX_MESSAGE_SIZE = 262144;
const IDLE_TIMEOUT_MS = 60_000;
const GATHER_TIMEOUT_MS = 5_000;
const SESSION_CHECK_INTERVAL = 2 * 1024 * 1024;
const DOWNLOAD_CHUNK_SIZE = 64 * 1024;
const BUFFERED_LOW_THRESHOLD = 256 * 1024;
const BUFFERED_HIGH_WATER = 1024 * 1024;
const STUN_SERVERS = [
  'stun:stun.l.google.com:19302',
  'stun:stun.cloudflare.com:3478',
];

function rtcConfigFor(origin: string): RtcConfig {
  const host = new URL(origin).hostname;
  if (
    host === '127.0.0.1' ||
    host === 'localhost' ||
    host === '[::1]' ||
    host === '::1'
  )
    return {
      iceServers: [],
      bindAddress: '127.0.0.1',
      maxMessageSize: MAX_MESSAGE_SIZE,
    };
  return {
    iceServers: STUN_SERVERS,
    maxMessageSize: MAX_MESSAGE_SIZE,
  };
}

function sendControl(dc: DataChannel, payload: Record<string, unknown>): void {
  try {
    if (dc.isOpen()) dc.sendMessage(JSON.stringify(payload));
  } catch {}
}

function sendError(dc: DataChannel, status: number, error: string): void {
  sendControl(dc, { op: 'error', status, error });
}

type ChannelOp = {
  onChunk?: (chunk: Buffer) => void;
  onEnd?: () => void;
  cancel: () => Promise<void>;
};

class DirectPeer {
  readonly pc: PeerConnection;
  readonly channels = new Set<DataChannel>();
  private readonly ops = new Set<ChannelOp>();
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private revokeTimer: ReturnType<typeof setTimeout> | undefined;
  private abortGather: (() => void) | undefined;
  private closed = false;
  private revoked = false;
  private closing: Promise<void> | undefined;

  constructor(
    rtcConfig: RtcConfig,
    private readonly storage: Storage,
    private readonly transfers: Transfers,
    private readonly locks: FileLocks,
    private readonly verifySession: () => boolean,
    private readonly onClose: (peer: DirectPeer) => void,
  ) {
    this.pc = new PeerConnection('storagi-' + crypto.randomUUID(), rtcConfig);
    this.pc.onDataChannel((dc) => this.attachChannel(dc));
    this.pc.onStateChange((state) => {
      if (state === 'failed' || state === 'closed') void this.close();
    });
  }

  async answer(offerSdp: string): Promise<string> {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let resolveNow: ((sdp?: string) => void) | undefined;
    const gathered = new Promise<string>((resolve, reject) => {
      const done = (sdp?: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.abortGather = undefined;
        if (sdp) resolve(sdp);
        else reject(new HttpError(503, 'Direct connection unavailable'));
      };
      resolveNow = done;
      this.abortGather = () => done();
      timer = setTimeout(() => {
        done(this.pc.localDescription()?.sdp);
      }, GATHER_TIMEOUT_MS);
      timer.unref();
      this.pc.onGatheringStateChange((state) => {
        if (state === 'complete') done(this.pc.localDescription()?.sdp);
      });
    });
    try {
      this.pc.setRemoteDescription(offerSdp, 'offer');
    } catch {
      this.abortGather?.();
      await gathered.catch(() => {});
      await this.close();
      throw new HttpError(400, 'Invalid SDP offer');
    }
    if (this.pc.gatheringState() === 'complete')
      resolveNow?.(this.pc.localDescription()?.sdp);
    try {
      const sdp = await gathered;
      if (this.closed)
        throw new HttpError(503, 'Direct connection unavailable');
      this.resetIdle();
      return sdp;
    } catch (error) {
      await this.close();
      throw error;
    }
  }

  private resetIdle(): void {
    clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
    if (this.closed || this.revoked || this.ops.size > 0) return;
    this.idleTimer = setTimeout(() => void this.close(), IDLE_TIMEOUT_MS);
    this.idleTimer.unref();
  }

  private revoke(dc: DataChannel): void {
    if (this.revoked) return;
    this.revoked = true;
    clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
    sendError(dc, 401, 'Authentication required');
    for (const op of [...this.ops]) void op.cancel();
    this.revokeTimer = setTimeout(() => void this.close(), 50);
    this.revokeTimer.unref();
  }

  private attachChannel(dc: DataChannel): void {
    if (this.closed || this.revoked || dc.getLabel() !== 'storagi') {
      try {
        dc.close();
      } catch {}
      return;
    }
    this.channels.add(dc);
    dc.setBufferedAmountLowThreshold(BUFFERED_LOW_THRESHOLD);
    let activeOp: ChannelOp | undefined;
    let wakeDrain: (() => void) | undefined;
    dc.onBufferedAmountLow(() => wakeDrain?.());
    const clearOp = (op: ChannelOp) => {
      if (activeOp === op) activeOp = undefined;
      this.ops.delete(op);
      this.resetIdle();
    };
    const cleanupChannel = () => {
      const op = activeOp;
      activeOp = undefined;
      wakeDrain?.();
      if (op) void op.cancel();
      this.channels.delete(dc);
    };
    dc.onClosed(cleanupChannel);
    dc.onError(() => cleanupChannel());
    dc.onMessage((raw) => {
      if (this.closed || this.revoked) return;
      if (typeof raw !== 'string') {
        const chunk = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
        if (activeOp?.onChunk) activeOp.onChunk(chunk);
        else sendError(dc, 400, 'No active upload');
        return;
      }
      let msg: unknown;
      try {
        msg = JSON.parse(raw);
      } catch {
        sendError(dc, 400, 'Invalid control JSON');
        return;
      }
      if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
        sendError(dc, 400, 'Control message must be an object');
        return;
      }
      const frame = msg as Record<string, unknown>;
      if (frame.op === 'upload-end' || frame.op === 'upload-pause') {
        activeOp?.onEnd?.();
        return;
      }
      if (frame.op === 'cancel') {
        if (activeOp) void activeOp.cancel();
        return;
      }
      if (frame.op === 'upload') {
        if (activeOp) {
          sendError(dc, 409, 'Transfer already in progress');
          return;
        }
        const op = this.startUpload(dc, frame.id, frame.offset, () => {
          if (op) clearOp(op);
        });
        if (op) {
          activeOp = op;
          this.ops.add(op);
          clearTimeout(this.idleTimer);
          this.idleTimer = undefined;
        }
        return;
      }
      if (frame.op === 'download') {
        if (activeOp) {
          sendError(dc, 409, 'Transfer already in progress');
          return;
        }
        const op = this.startDownload(
          dc,
          frame.id,
          frame.offset,
          (fn) => {
            wakeDrain = fn;
          },
          () => {
            if (op) clearOp(op);
          },
        );
        if (op) {
          activeOp = op;
          this.ops.add(op);
          clearTimeout(this.idleTimer);
          this.idleTimer = undefined;
        }
        return;
      }
      sendError(dc, 400, 'Unsupported operation');
    });
  }

  private startUpload(
    dc: DataChannel,
    rawId: unknown,
    rawOffset: unknown,
    onDone: () => void,
  ): ChannelOp | undefined {
    if (!this.verifySession()) {
      this.revoke(dc);
      return undefined;
    }
    if (
      typeof rawId !== 'string' ||
      !ID.test(rawId) ||
      typeof rawOffset !== 'number' ||
      !Number.isSafeInteger(rawOffset) ||
      rawOffset < 0
    ) {
      sendError(dc, 400, 'Invalid upload request');
      return undefined;
    }
    const id = rawId;
    const offset = rawOffset;
    const filePath = path.join(this.storage.filesDir, id);
    const lock = this.locks.newLock(id);
    const lockAbort = new AbortController();
    let ready = false;
    let locked = false;
    let ws: WriteStream | undefined;
    let rowSize = 0;
    let written = offset;
    let sinceHeadroom = HEADROOM_CHECK_INTERVAL;
    let sinceSession = 0;
    let writeError: Error | undefined;
    let finishing: Promise<void> | undefined;

    const finish = (
      mode: 'done' | 'abort',
      errorStatus?: number,
      errorMessage?: string,
    ): Promise<void> => {
      if (finishing) return finishing;
      ready = false;
      lockAbort.abort();
      finishing = (async () => {
        try {
          if (ws && !ws.closed) {
            const closed = new Promise<void>((resolve) =>
              ws!.once('close', () => resolve()),
            );
            if (!ws.writableEnded) ws.end();
            await closed;
          }
          let finalOffset = written;
          let completed = false;
          if (locked) {
            try {
              if (ws) {
                this.storage.touch(id);
                await this.transfers.reconcile(id);
                const info = await stat(filePath);
                finalOffset = info.size;
                completed = this.storage.get(id)?.uploadedAt != null;
              }
            } catch (error) {
              if (!errorStatus) {
                errorStatus = error instanceof HttpError ? error.status : 500;
                errorMessage =
                  error instanceof HttpError ? error.message : 'Upload failed';
              }
            } finally {
              locked = false;
              await lock.unlock().catch(() => {});
            }
          }
          if (errorStatus === 401) this.revoke(dc);
          else if (errorStatus)
            sendError(dc, errorStatus, errorMessage ?? 'Upload failed');
          else if (writeError) sendError(dc, 500, 'Upload write failed');
          else if (mode === 'done')
            sendControl(dc, {
              op: 'upload-done',
              id,
              offset: finalOffset,
              completed,
            });
        } finally {
          onDone();
        }
      })();
      return finishing;
    };

    const op: ChannelOp = {
      onChunk: (chunk) => {
        if (!ready || finishing || this.closed || this.revoked) return;
        if (written + chunk.length > rowSize) {
          void finish('abort', 400, 'Upload exceeds declared length');
          return;
        }
        if (sinceHeadroom >= HEADROOM_CHECK_INTERVAL) {
          try {
            this.transfers.checkHeadroom(chunk.length);
          } catch (error) {
            void finish(
              'abort',
              error instanceof HttpError ? error.status : 507,
              error instanceof HttpError
                ? error.message
                : 'Insufficient disk headroom',
            );
            return;
          }
          sinceHeadroom = 0;
        }
        if (sinceSession >= SESSION_CHECK_INTERVAL) {
          if (!this.verifySession()) {
            void finish('abort', 401, 'Authentication required');
            return;
          }
          sinceSession = 0;
        }
        ws!.write(chunk);
        written += chunk.length;
        sinceHeadroom += chunk.length;
        sinceSession += chunk.length;
        if (written === rowSize) void finish('done');
      },
      onEnd: () => {
        void finish('done');
      },
      cancel: () => finish('abort'),
    };

    void (async () => {
      try {
        await lock.lock(lockAbort.signal, () =>
          finish('abort', 409, 'Upload interrupted'),
        );
      } catch {
        await finish('abort', 409, 'Upload lock unavailable');
        return;
      }
      locked = true;
      if (finishing || this.closed || this.revoked || !dc.isOpen()) {
        await finish('abort');
        return;
      }
      if (!this.verifySession()) {
        await finish('abort', 401, 'Authentication required');
        return;
      }
      const row = this.storage.get(id);
      if (!row) {
        await finish('abort', 404, 'Not found');
        return;
      }
      if (this.storage.expired(row)) {
        await finish('abort', 410, 'File expired');
        return;
      }
      if (row.uploadedAt !== null) {
        await finish('abort', 409, 'Upload already completed');
        return;
      }
      let info;
      try {
        info = await stat(filePath);
      } catch {
        await finish('abort', 404, 'Not found');
        return;
      }
      if (info.size !== offset) {
        await finish('abort', 409, 'Upload offset mismatch');
        return;
      }
      rowSize = row.size;
      ws = this.transfers.openWriteStream(id, offset);
      ws.on('error', (error) => {
        writeError = error;
        void finish('abort', 500, 'Upload write failed');
      });
      ready = true;
      sendControl(dc, { op: 'upload-ready', id, offset });
    })();

    return op;
  }

  private startDownload(
    dc: DataChannel,
    rawId: unknown,
    rawOffset: unknown,
    setWakeDrain: (fn: (() => void) | undefined) => void,
    onDone: () => void,
  ): ChannelOp | undefined {
    if (!this.verifySession()) {
      this.revoke(dc);
      return undefined;
    }
    if (
      typeof rawId !== 'string' ||
      !ID.test(rawId) ||
      (rawOffset !== undefined &&
        (typeof rawOffset !== 'number' ||
          !Number.isSafeInteger(rawOffset) ||
          rawOffset < 0))
    ) {
      sendError(dc, 400, 'Invalid download request');
      return undefined;
    }
    const id = rawId;
    const offset = rawOffset ?? 0;
    let cancelled = false;
    let wake: (() => void) | undefined;

    const waitDrain = () =>
      new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          if (wake === finish) wake = undefined;
          setWakeDrain(undefined);
          resolve();
        };
        const timer = setTimeout(finish, 50);
        timer.unref();
        wake = finish;
        setWakeDrain(finish);
        if (
          cancelled ||
          this.closed ||
          this.revoked ||
          !dc.isOpen() ||
          dc.bufferedAmount() < BUFFERED_HIGH_WATER
        )
          finish();
      });

    const run = (async () => {
      try {
        const opened = await this.locks.with(id, async () => {
          if (cancelled || this.closed || this.revoked || !dc.isOpen())
            return null;
          if (!this.verifySession()) {
            this.revoke(dc);
            return null;
          }
          const row = this.storage.get(id);
          if (!row) {
            sendError(dc, 404, 'Not found');
            return null;
          }
          if (this.storage.expired(row)) {
            sendError(dc, 410, 'File expired');
            return null;
          }
          if (row.uploadedAt === null) {
            sendError(dc, 404, 'Not found');
            return null;
          }
          if (offset > row.size) {
            sendError(dc, 409, 'Invalid download offset');
            return null;
          }
          let file;
          try {
            file = await open(path.join(this.storage.filesDir, id), 'r');
          } catch {
            sendError(dc, 404, 'Not found');
            return null;
          }
          const release = this.storage.pin(id);
          return {
            file,
            release,
            size: row.size,
            etag: `"${row.id}"`,
          };
        });
        if (!opened) return;
        const { file, release, size, etag } = opened;
        try {
          sendControl(dc, { op: 'download-ready', id, size, etag });
          const buffer = Buffer.allocUnsafe(DOWNLOAD_CHUNK_SIZE);
          let pos = offset;
          let sent = 0;
          let sinceSession = 0;
          while (
            pos < size &&
            !cancelled &&
            !this.closed &&
            !this.revoked &&
            dc.isOpen()
          ) {
            if (sinceSession >= SESSION_CHECK_INTERVAL) {
              if (!this.verifySession()) {
                this.revoke(dc);
                return;
              }
              sinceSession = 0;
            }
            while (
              !cancelled &&
              !this.closed &&
              !this.revoked &&
              dc.isOpen() &&
              dc.bufferedAmount() >= BUFFERED_HIGH_WATER
            )
              await waitDrain();
            if (cancelled || this.closed || this.revoked || !dc.isOpen())
              return;
            const toRead = Math.min(DOWNLOAD_CHUNK_SIZE, size - pos);
            const { bytesRead } = await file.read(buffer, 0, toRead, pos);
            if (bytesRead === 0) break;
            if (cancelled || this.closed || this.revoked || !dc.isOpen())
              return;
            const slice =
              bytesRead === buffer.length
                ? buffer
                : buffer.subarray(0, bytesRead);
            try {
              dc.sendMessageBinary(slice);
            } catch {
              return;
            }
            pos += bytesRead;
            sent += bytesRead;
            sinceSession += bytesRead;
          }
          if (!cancelled && !this.closed && !this.revoked && dc.isOpen())
            sendControl(dc, { op: 'download-done', id, bytes: sent });
        } finally {
          setWakeDrain(undefined);
          await file.close().catch(() => {});
          release();
        }
      } catch {
        sendError(dc, 500, 'Download failed');
      } finally {
        onDone();
      }
    })();

    return {
      cancel: async () => {
        cancelled = true;
        wake?.();
        await run;
      },
    };
  }

  close(): Promise<void> {
    if (this.closing) return this.closing;
    this.closed = true;
    clearTimeout(this.idleTimer);
    clearTimeout(this.revokeTimer);
    this.idleTimer = undefined;
    this.revokeTimer = undefined;
    this.abortGather?.();
    this.closing = (async () => {
      await Promise.allSettled([...this.ops].map((op) => op.cancel()));
      for (const dc of [...this.channels]) {
        try {
          dc.close();
        } catch {}
      }
      this.channels.clear();
      try {
        this.pc.close();
      } catch {}
      this.onClose(this);
    })();
    return this.closing;
  }
}

export function cleanupDirectRuntime(): void {
  cleanupRtc();
}

export class DirectTransfers {
  private readonly rtcConfig: RtcConfig;
  private readonly peers = new Set<DirectPeer>();
  private closed = false;

  constructor(
    origin: string,
    private readonly storage: Storage,
    private readonly transfers: Transfers,
    private readonly locks: FileLocks,
    private readonly maxPeers = MAX_PEERS,
  ) {
    this.rtcConfig = rtcConfigFor(origin);
  }

  async accept(sdp: string, verifySession: () => boolean): Promise<string> {
    if (this.closed) throw new HttpError(503, 'Direct connections unavailable');
    if (this.peers.size >= this.maxPeers)
      throw new HttpError(503, 'Too many direct connections');
    const peer = new DirectPeer(
      this.rtcConfig,
      this.storage,
      this.transfers,
      this.locks,
      verifySession,
      (closedPeer) => this.peers.delete(closedPeer),
    );
    this.peers.add(peer);
    return peer.answer(sdp);
  }

  async close(): Promise<void> {
    this.closed = true;
    await Promise.allSettled([...this.peers].map((peer) => peer.close()));
  }
}
