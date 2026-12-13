import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { PeerConnection, cleanup, type DataChannel } from 'node-datachannel';
import { fixture } from './fixtures.js';
import { upload } from './uploads.js';

type F = Awaited<ReturnType<typeof fixture>>;

const retainedChannels = new Set<DataChannel>();

function retainChannel(dc: DataChannel, onClose?: () => void): void {
  retainedChannels.add(dc);
  dc.onClosed(() => {
    retainedChannels.delete(dc);
    onClose?.();
  });
}

type ClientChannel = {
  pc: PeerConnection;
  dc: DataChannel;
  nextControl: () => Promise<Record<string, unknown>>;
  nextMessage: () => Promise<string | Buffer>;
  closed: Promise<void>;
  close: () => void;
};

async function createOffer(pc: PeerConnection): Promise<string> {
  if (pc.gatheringState() === 'complete' && pc.localDescription()?.sdp)
    return pc.localDescription()!.sdp;
  return new Promise<string>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('Client ICE gathering timeout')),
      5000,
    );
    pc.onGatheringStateChange((state) => {
      if (state === 'complete') {
        clearTimeout(timer);
        const desc = pc.localDescription();
        if (desc?.sdp) resolve(desc.sdp);
        else reject(new Error('Missing local SDP'));
      }
    });
  });
}

async function connectDirect(f: F): Promise<ClientChannel> {
  const pc = new PeerConnection('test-client', {
    iceServers: [],
    bindAddress: '127.0.0.1',
    maxMessageSize: 262144,
  });
  const dc = pc.createDataChannel('storagi');
  const close = () => {
    try {
      dc.close();
    } catch {}
    try {
      pc.close();
    } catch {}
  };
  let openTimer: ReturnType<typeof setTimeout> | undefined;
  try {
    const queue: (string | Buffer)[] = [];
    const waiters: ((msg: string | Buffer) => void)[] = [];
    let isClosed = false;
    let resolveClosed!: () => void;
    const closed = new Promise<void>((resolve) => {
      resolveClosed = resolve;
    });
    dc.onMessage((msg) => {
      const item =
        typeof msg === 'string'
          ? msg
          : Buffer.isBuffer(msg)
            ? msg
            : Buffer.from(msg);
      const waiter = waiters.shift();
      if (waiter) waiter(item);
      else queue.push(item);
    });
    retainChannel(dc, () => {
      isClosed = true;
      resolveClosed();
    });
    const opened = new Promise<void>((resolve, reject) => {
      openTimer = setTimeout(
        () => reject(new Error('DataChannel open timeout')),
        5000,
      );
      dc.onOpen(() => {
        clearTimeout(openTimer);
        resolve();
      });
      dc.onError((err) => {
        clearTimeout(openTimer);
        reject(new Error(err));
      });
    });
    const offerSdp = await createOffer(pc);
    const response = await f.request('/api/direct/offer', {
      method: 'POST',
      headers: { ...f.headers, 'content-type': 'application/json' },
      body: JSON.stringify({ sdp: offerSdp }),
    });
    assert.equal(response.status, 200, await response.clone().text());
    const { sdp: answerSdp } = (await response.json()) as { sdp: string };
    pc.setRemoteDescription(answerSdp, 'answer');
    await opened;
    const nextMessage = (): Promise<string | Buffer> => {
      const queued = queue.shift();
      if (queued !== undefined) return Promise.resolve(queued);
      if (isClosed) return Promise.reject(new Error('Channel closed'));
      return new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error('Timed out waiting for message')),
          5000,
        );
        waiters.push((msg) => {
          clearTimeout(timer);
          resolve(msg);
        });
      });
    };
    const nextControl = async (): Promise<Record<string, unknown>> => {
      const msg = await nextMessage();
      assert.equal(typeof msg, 'string', 'expected JSON control message');
      return JSON.parse(msg as string) as Record<string, unknown>;
    };
    return {
      pc,
      dc,
      nextControl,
      nextMessage,
      closed,
      close,
    };
  } catch (error) {
    clearTimeout(openTimer);
    close();
    throw error;
  }
}

async function createUpload(f: F, size: number, name = 'direct.bin') {
  const created = await f.request('/api/uploads', {
    method: 'POST',
    headers: {
      ...f.headers,
      'upload-length': String(size),
      'upload-metadata': 'filename ' + Buffer.from(name).toString('base64'),
    },
  });
  assert.equal(created.status, 201, await created.clone().text());
  const location = created.headers.get('location')!;
  return { location, id: location.split('/').at(-1)! };
}

after(() => {
  try {
    cleanup();
  } finally {
    retainedChannels.clear();
  }
});

test('POST /api/direct/offer rejects non-object JSON and missing or invalid SDP with 400', async () => {
  const f = await fixture();
  try {
    for (const body of [
      JSON.stringify('not-an-object'),
      JSON.stringify([]),
      JSON.stringify({}),
      JSON.stringify({ sdp: 123 }),
      JSON.stringify({ sdp: '   ' }),
      JSON.stringify({ sdp: 'not a valid sdp' }),
    ]) {
      const res = await f.request('/api/direct/offer', {
        method: 'POST',
        headers: { ...f.headers, 'content-type': 'application/json' },
        body,
      });
      assert.equal(res.status, 400, body);
    }
  } finally {
    await f.close();
  }
});

test('direct WebRTC upload completes multi-chunk transfer with exact SHA-256 and zero reserved bytes', async () => {
  const payload = randomBytes(512 * 1024 + 123);
  const f = await fixture(4 * 1024 * 1024);
  let client: ClientChannel | undefined;
  try {
    const { id } = await createUpload(f, payload.length, 'fast.bin');
    client = await connectDirect(f);
    client.dc.sendMessage(JSON.stringify({ op: 'upload', id, offset: 0 }));
    assert.deepEqual(await client.nextControl(), {
      op: 'upload-ready',
      id,
      offset: 0,
    });
    for (let pos = 0; pos < payload.length; pos += 64 * 1024)
      client.dc.sendMessageBinary(
        payload.subarray(pos, Math.min(pos + 64 * 1024, payload.length)),
      );
    let done = await client.nextControl();
    while (done.op === 'upload-ack') done = await client.nextControl();
    assert.deepEqual(done, {
      op: 'upload-done',
      id,
      offset: payload.length,
      completed: true,
    });
    const listing = await (
      await f.request('/api/files', { headers: f.headers })
    ).json();
    assert.equal(listing.files.length, 1);
    assert.equal(listing.files[0].id, id);
    assert.equal(listing.files[0].size, payload.length);
    assert.equal(listing.reservedBytes, 0);
    assert.equal(listing.usedBytes, payload.length);
    const downloaded = Buffer.from(
      await (
        await f.request(`/api/files/${id}/download`, { headers: f.headers })
      ).arrayBuffer(),
    );
    assert.equal(
      createHash('sha256').update(downloaded).digest('hex'),
      createHash('sha256').update(payload).digest('hex'),
    );
  } finally {
    client?.close();
    await f.close();
  }
});

test('direct upload pause and abrupt disconnect resume cleanly over tus HEAD and PATCH', async () => {
  const payload = randomBytes(256 * 1024 + 37);
  const f = await fixture(2 * 1024 * 1024);
  let client1: ClientChannel | undefined;
  let client2: ClientChannel | undefined;
  try {
    const { id, location } = await createUpload(
      f,
      payload.length,
      'resume.bin',
    );
    client1 = await connectDirect(f);
    client1.dc.sendMessage(JSON.stringify({ op: 'upload', id, offset: 0 }));
    assert.deepEqual(await client1.nextControl(), {
      op: 'upload-ready',
      id,
      offset: 0,
    });
    const firstPart = payload.subarray(0, 64 * 1024);
    client1.dc.sendMessageBinary(firstPart);
    client1.dc.sendMessage(JSON.stringify({ op: 'upload-pause' }));
    assert.deepEqual(await client1.nextControl(), {
      op: 'upload-done',
      id,
      offset: firstPart.length,
      completed: false,
    });
    client1.close();
    client1 = undefined;

    const head1 = await f.request(location, {
      method: 'HEAD',
      headers: f.headers,
    });
    assert.equal(head1.status, 200);
    assert.equal(head1.headers.get('upload-offset'), String(firstPart.length));

    client2 = await connectDirect(f);
    client2.dc.sendMessage(
      JSON.stringify({ op: 'upload', id, offset: firstPart.length }),
    );
    assert.deepEqual(await client2.nextControl(), {
      op: 'upload-ready',
      id,
      offset: firstPart.length,
    });
    const secondPart = payload.subarray(firstPart.length, 128 * 1024);
    client2.dc.sendMessageBinary(secondPart);
    const expectedAfterDrop = firstPart.length + secondPart.length;
    for (let i = 0; i < 100; i++) {
      const size = (await stat(path.join(f.app.storage.filesDir, id))).size;
      if (size === expectedAfterDrop) break;
      await delay(10);
    }
    client2.close();
    client2 = undefined;

    const head2 = await f.request(location, {
      method: 'HEAD',
      headers: f.headers,
    });
    assert.equal(head2.status, 200);
    const resumedOffset = Number(head2.headers.get('upload-offset'));
    assert.equal(resumedOffset, expectedAfterDrop);

    const patch = await f.request(location, {
      method: 'PATCH',
      headers: {
        ...f.headers,
        'content-type': 'application/offset+octet-stream',
        'upload-offset': String(resumedOffset),
      },
      body: payload.subarray(resumedOffset),
    });
    assert.equal(patch.status, 204, await patch.text());
    const downloaded = Buffer.from(
      await (
        await f.request(`/api/files/${id}/download`, { headers: f.headers })
      ).arrayBuffer(),
    );
    assert.equal(
      createHash('sha256').update(downloaded).digest('hex'),
      createHash('sha256').update(payload).digest('hex'),
    );
  } finally {
    client1?.close();
    client2?.close();
    await f.close();
  }
});

test('direct download streams full and offset-resumed files with exact byte integrity', async () => {
  const payload = randomBytes(1500 * 1024 + 19);
  const f = await fixture(4 * 1024 * 1024);
  let client: ClientChannel | undefined;
  try {
    const id = await upload(f, payload, 'movie.bin');
    client = await connectDirect(f);

    const receiveDownload = async (offset?: number) => {
      const req: Record<string, unknown> = { op: 'download', id };
      if (offset !== undefined) req.offset = offset;
      client!.dc.sendMessage(JSON.stringify(req));
      const ready = await client!.nextControl();
      assert.deepEqual(ready, {
        op: 'download-ready',
        id,
        size: payload.length,
        etag: `"${id}"`,
      });
      const chunks: Buffer[] = [];
      let done: Record<string, unknown> | undefined;
      while (!done) {
        const msg = await client!.nextMessage();
        if (typeof msg === 'string') {
          done = JSON.parse(msg) as Record<string, unknown>;
        } else {
          chunks.push(msg);
        }
      }
      return { data: Buffer.concat(chunks), done };
    };

    const full = await receiveDownload();
    assert.deepEqual(full.done, {
      op: 'download-done',
      id,
      bytes: payload.length,
    });
    assert.equal(
      createHash('sha256').update(full.data).digest('hex'),
      createHash('sha256').update(payload).digest('hex'),
    );

    const resumeAt = 500 * 1024 + 7;
    const partial = await receiveDownload(resumeAt);
    assert.deepEqual(partial.done, {
      op: 'download-done',
      id,
      bytes: payload.length - resumeAt,
    });
    assert.equal(
      createHash('sha256').update(partial.data).digest('hex'),
      createHash('sha256').update(payload.subarray(resumeAt)).digest('hex'),
    );
  } finally {
    client?.close();
    await f.close();
  }
});

test('direct transfer rejects revoked session before and during streaming with 401 and closes peer', async () => {
  const f = await fixture(8 * 1024 * 1024);
  let client1: ClientChannel | undefined;
  let client2: ClientChannel | undefined;
  try {
    const id = await upload(f, randomBytes(1024), 'secret.bin');
    const bigUpload = await createUpload(f, 3 * 1024 * 1024, 'revoked.bin');
    client1 = await connectDirect(f);
    client2 = await connectDirect(f);
    client2.dc.sendMessage(
      JSON.stringify({ op: 'upload', id: bigUpload.id, offset: 0 }),
    );
    assert.deepEqual(await client2.nextControl(), {
      op: 'upload-ready',
      id: bigUpload.id,
      offset: 0,
    });
    const chunk = Buffer.alloc(64 * 1024, 3);
    for (let sent = 0; sent < 2 * 1024 * 1024; sent += chunk.length)
      client2.dc.sendMessageBinary(chunk);
    for (let i = 0; i < 100; i++) {
      const size = (await stat(path.join(f.app.storage.filesDir, bigUpload.id)))
        .size;
      if (size >= 2 * 1024 * 1024) break;
      await delay(10);
    }

    const logout = await f.request('/auth/logout', {
      method: 'POST',
      headers: f.headers,
    });
    assert.equal(logout.status, 204);

    client1.dc.sendMessage(JSON.stringify({ op: 'download', id }));
    assert.deepEqual(await client1.nextControl(), {
      op: 'error',
      status: 401,
      error: 'Authentication required',
    });
    await Promise.race([
      client1.closed,
      delay(3000).then(() => {
        throw new Error('Expected peer 1 channel to close after 401');
      }),
    ]);

    client2.dc.sendMessageBinary(chunk);
    let revokedMsg = await client2.nextControl();
    while (revokedMsg.op === 'upload-ack')
      revokedMsg = await client2.nextControl();
    assert.deepEqual(revokedMsg, {
      op: 'error',
      status: 401,
      error: 'Authentication required',
    });
    await Promise.race([
      client2.closed,
      delay(3000).then(() => {
        throw new Error(
          'Expected peer 2 channel to close after mid-stream 401',
        );
      }),
    ]);
  } finally {
    client1?.close();
    client2?.close();
    await f.close();
  }
});

test('direct transfer enforces 404/410, 409 offset mismatch, 507 headroom, and competing DELETE cancellation', async () => {
  let available = 10 * 1024 * 1024;
  const f = await fixture(
    4 * 1024 * 1024,
    {},
    {
      freeBytes: () => available,
    },
  );
  let client: ClientChannel | undefined;
  try {
    client = await connectDirect(f);
    const missingId = '00000000-0000-4000-8000-000000000000';
    client.dc.sendMessage(JSON.stringify({ op: 'download', id: missingId }));
    assert.equal((await client.nextControl()).status, 404);

    const partialUpload = await createUpload(f, 1024, 'partial.bin');
    client.dc.sendMessage(
      JSON.stringify({ op: 'download', id: partialUpload.id }),
    );
    assert.equal((await client.nextControl()).status, 404);

    const expiredId = await upload(f, Buffer.from('old-data'), 'expired.bin');
    f.app.storage.db
      .prepare('UPDATE files SET expiresAt=? WHERE id=?')
      .run(f.now() - 1, expiredId);
    client.dc.sendMessage(JSON.stringify({ op: 'download', id: expiredId }));
    assert.equal((await client.nextControl()).status, 410);

    const validId = await upload(f, Buffer.from('hello'), 'valid.bin');
    client.dc.sendMessage(
      JSON.stringify({ op: 'download', id: validId, offset: 99 }),
    );
    assert.equal((await client.nextControl()).status, 409);

    client.dc.sendMessage(
      JSON.stringify({ op: 'upload', id: partialUpload.id, offset: 5 }),
    );
    assert.equal((await client.nextControl()).status, 409);

    client.dc.sendMessage(
      JSON.stringify({ op: 'upload', id: partialUpload.id, offset: 0 }),
    );
    assert.deepEqual(await client.nextControl(), {
      op: 'upload-ready',
      id: partialUpload.id,
      offset: 0,
    });
    available = 0;
    client.dc.sendMessageBinary(Buffer.alloc(512, 7));
    const headroomErr = await client.nextControl();
    assert.equal(headroomErr.status, 507);
    assert.equal(headroomErr.error, 'Insufficient disk headroom');
    available = 10 * 1024 * 1024;

    const doomed = await createUpload(f, 1024 * 1024, 'doomed.bin');
    client.dc.sendMessage(
      JSON.stringify({ op: 'upload', id: doomed.id, offset: 0 }),
    );
    assert.deepEqual(await client.nextControl(), {
      op: 'upload-ready',
      id: doomed.id,
      offset: 0,
    });
    client.dc.sendMessageBinary(Buffer.alloc(32 * 1024, 9));
    for (let i = 0; i < 100; i++) {
      const size = (await stat(path.join(f.app.storage.filesDir, doomed.id)))
        .size;
      if (size === 32 * 1024) break;
      await delay(10);
    }
    const del = await f.request(`/api/uploads/${doomed.id}`, {
      method: 'DELETE',
      headers: f.headers,
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(del.status, 204);
    assert.equal((await client.nextControl()).status, 409);
    assert.equal(f.app.storage.get(doomed.id), undefined);
    await assert.rejects(stat(path.join(f.app.storage.filesDir, doomed.id)));
    assert.equal(
      (
        await f.request(`/api/uploads/${partialUpload.id}`, {
          method: 'DELETE',
          headers: f.headers,
        })
      ).status,
      204,
    );
    assert.equal(f.app.storage.usage().reservedBytes, 0);
  } finally {
    client?.close();
    await f.close();
  }
});

test('direct transfer caps concurrent peers at 4 and app.close tears down open peers cleanly', async () => {
  const f = await fixture(2 * 1024 * 1024);
  const clients: ClientChannel[] = [];
  let extraPc: PeerConnection | undefined;
  try {
    for (let i = 0; i < 4; i++) clients.push(await connectDirect(f));
    extraPc = new PeerConnection('extra-client', {
      iceServers: [],
      bindAddress: '127.0.0.1',
      maxMessageSize: 262144,
    });
    const extraDc = extraPc.createDataChannel('storagi');
    retainChannel(extraDc);
    const offer = await createOffer(extraPc);
    const rejected = await f.request('/api/direct/offer', {
      method: 'POST',
      headers: { ...f.headers, 'content-type': 'application/json' },
      body: JSON.stringify({ sdp: offer }),
    });
    assert.equal(rejected.status, 503);
    extraDc.close();
    extraPc.close();
    extraPc = undefined;

    await Promise.race([
      f.close(),
      delay(5000).then(() => {
        throw new Error('app.close() hung with open direct peers');
      }),
    ]);
  } finally {
    try {
      extraPc?.close();
    } catch {}
    for (const c of clients) c.close();
  }
});

test('direct upload emits upload-ack with id and enforces single channel per peer and download-ack window', async () => {
  const payload = randomBytes(3 * 1024 * 1024 + 17);
  const f = await fixture(8 * 1024 * 1024);
  let client: ClientChannel | undefined;
  let extraDc: DataChannel | undefined;
  try {
    const { id } = await createUpload(f, payload.length, 'acked.bin');
    client = await connectDirect(f);
    extraDc = client.pc.createDataChannel('storagi');
    let extraClosed = false;
    const extraClosedP = new Promise<void>((resolve) => {
      retainChannel(extraDc!, () => {
        extraClosed = true;
        resolve();
      });
    });
    await Promise.race([
      extraClosedP,
      delay(2000).then(() => {
        throw new Error('Expected second DataChannel on same peer to close');
      }),
    ]);
    assert.equal(extraClosed, true);

    client.dc.sendMessage(JSON.stringify({ op: 'upload', id, offset: 0 }));
    assert.deepEqual(await client.nextControl(), {
      op: 'upload-ready',
      id,
      offset: 0,
    });
    const acks: number[] = [];
    let pos = 0;
    let done: Record<string, unknown> | undefined;
    while (pos < payload.length) {
      const end = Math.min(pos + 64 * 1024, payload.length);
      client.dc.sendMessageBinary(payload.subarray(pos, end));
      pos = end;
      if (pos % (1024 * 1024) === 0) {
        const msg = await client.nextControl();
        if (msg.op === 'upload-ack') {
          assert.equal(msg.id, id);
          acks.push(msg.offset as number);
        } else if (msg.op === 'upload-done') {
          done = msg;
        }
      }
    }
    while (!done) {
      const msg = await client.nextControl();
      if (msg.op === 'upload-ack') {
        assert.equal(msg.id, id);
        acks.push(msg.offset as number);
      } else {
        done = msg;
      }
    }
    assert.ok(acks.length >= 2, 'expected periodic upload-ack frames');
    assert.deepEqual(done, {
      op: 'upload-done',
      id,
      offset: payload.length,
      completed: true,
    });

    client.dc.sendMessage(JSON.stringify({ op: 'download', id, offset: 0 }));
    const ready = await client.nextControl();
    assert.equal(ready.op, 'download-ready');
    assert.equal(ready.id, id);
    let dlBytes = 0;
    let acked = 0;
    const chunks: Buffer[] = [];
    let dlDone: Record<string, unknown> | undefined;
    while (!dlDone) {
      const msg = await client.nextMessage();
      if (typeof msg === 'string') {
        dlDone = JSON.parse(msg) as Record<string, unknown>;
      } else {
        chunks.push(msg);
        dlBytes += msg.length;
        if (dlBytes - acked >= 512 * 1024) {
          acked = dlBytes;
          client.dc.sendMessage(
            JSON.stringify({ op: 'download-ack', id, offset: acked }),
          );
        }
      }
    }
    assert.deepEqual(dlDone, {
      op: 'download-done',
      id,
      bytes: payload.length,
    });
    assert.equal(
      createHash('sha256').update(Buffer.concat(chunks)).digest('hex'),
      createHash('sha256').update(payload).digest('hex'),
    );
  } finally {
    try {
      extraDc?.close();
    } catch {}
    client?.close();
    await f.close();
  }
});
