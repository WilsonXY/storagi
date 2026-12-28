import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import { access, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from './fixtures.js';

type F = Awaited<ReturnType<typeof fixture>>;
async function add(f: F, content = '') {
  const id = randomUUID();
  f.app.storage.reserve(id, 'synthetic.bin', content.length);
  await writeFile(path.join(f.app.storage.filesDir, id), content);
  f.app.storage.complete(id);
  return id;
}
const post = (
  f: F,
  body: unknown,
  headers: Record<string, string> = f.headers,
) =>
  f.request('/api/files/delete', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
const left = (f: F) => f.app.storage.rows().map((row) => row.id);

test('a bulk delete removes every listed file, skipping repeated, missing and expired ids', async () => {
  const f = await fixture();
  try {
    const [first, expired, last, kept] = [
      await add(f, 'a'),
      await add(f, 'b'),
      await add(f, 'c'),
      await add(f, 'd'),
    ];
    f.app.storage.db
      .prepare('UPDATE files SET expiresAt=? WHERE id=?')
      .run(f.now(), expired);
    const response = await post(f, {
      ids: [first, randomUUID(), expired, first, last],
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { failed: [] });
    assert.deepEqual(left(f), [kept]);
    for (const id of [first, expired, last])
      await assert.rejects(access(path.join(f.app.storage.filesDir, id)));
    await access(path.join(f.app.storage.filesDir, kept));
  } finally {
    await f.close();
  }
});

test('a file that cannot be deleted is reported and does not stop the rest', async () => {
  const f = await fixture();
  try {
    const [first, stuck, last] = [await add(f), await add(f), await add(f)];
    const file = path.join(f.app.storage.filesDir, stuck);
    await rm(file);
    await mkdir(file);
    const response = await post(f, { ids: [first, stuck, last] });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { failed: [stuck] });
    assert.deepEqual(left(f), [stuck]);
  } finally {
    await f.close();
  }
});

test('a bulk delete removes a partial upload and releases its reservation', async () => {
  const f = await fixture();
  try {
    const id = randomUUID();
    f.app.storage.reserve(id, 'partial.bin', 50);
    await writeFile(path.join(f.app.storage.filesDir, id), 'part');
    assert.equal(f.app.storage.usage().reservedBytes, 50);
    assert.deepEqual(await (await post(f, { ids: [id] })).json(), {
      failed: [],
    });
    assert.deepEqual(left(f), []);
    assert.equal(f.app.storage.usage().reservedBytes, 0);
  } finally {
    await f.close();
  }
});

test('signing out partway through keeps the files not yet deleted', async () => {
  const f = await fixture();
  try {
    const [first, second] = [await add(f), await add(f)];
    const get = f.app.storage.get;
    f.app.storage.get = function (id) {
      f.app.storage.db.prepare('DELETE FROM sessions').run();
      return get.call(this, id);
    };
    assert.deepEqual(await (await post(f, { ids: [first, second] })).json(), {
      failed: [second],
    });
    assert.deepEqual(left(f), [second]);
  } finally {
    await f.close();
  }
});

test('a bulk delete refuses malformed bodies and ids without deleting anything', async () => {
  const f = await fixture();
  try {
    const id = await add(f);
    for (const body of [
      'not json',
      'null',
      [id],
      {},
      { ids: id },
      { ids: [id, 7] },
      { ids: [id, null] },
      { ids: [id, '../' + id] },
      { ids: [id, id.toUpperCase().replace(/[0-9]/g, 'A')] },
      { ids: [id, id + '\n'] },
    ])
      assert.equal((await post(f, body)).status, 400, JSON.stringify(body));
    assert.equal(
      (
        await post(
          f,
          { ids: [id] },
          { ...f.headers, 'content-type': 'text/plain' },
        )
      ).status,
      415,
    );
    assert.equal(
      (await post(f, { ids: [id], padding: 'x'.repeat(64 * 1024) })).status,
      413,
    );
    assert.deepEqual(left(f), [id]);
  } finally {
    await f.close();
  }
});

test('only the owner session, with its CSRF token and origin, can bulk delete', async () => {
  const f = await fixture();
  try {
    const id = await add(f);
    const start = await f.request('/api/agent/pairings', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Every scope' }),
    });
    const { userCode, token } = await start.json();
    const approved = await f.request('/api/agent/pairings/approve', {
      method: 'POST',
      headers: { ...f.headers, 'content-type': 'application/json' },
      body: JSON.stringify({ userCode }),
    });
    assert.equal(approved.status, 200);
    const { cookie, origin } = f.headers,
      csrf = f.headers['x-csrf-token'];
    for (const [status, headers] of [
      [403, { authorization: `Bearer ${token}` }],
      [401, { origin, 'x-csrf-token': csrf }],
      [403, { cookie, origin }],
      [403, { cookie, origin, 'x-csrf-token': 'wrong' }],
      [403, { cookie, 'x-csrf-token': csrf }],
      [403, { ...f.headers, origin: 'https://elsewhere.example' }],
      [403, { ...f.headers, 'sec-fetch-site': 'cross-site' }],
    ] as [number, Record<string, string>][])
      assert.equal(
        (await post(f, { ids: [id] }, headers)).status,
        status,
        JSON.stringify(Object.keys(headers)),
      );
    assert.deepEqual(left(f), [id]);
  } finally {
    await f.close();
  }
});

test('a session signed out while the body is arriving deletes nothing', async () => {
  const f = await fixture();
  try {
    const id = await add(f),
      body = JSON.stringify({ ids: [id] });
    const status = await new Promise<number | undefined>((resolve, reject) => {
      const request = http.request(
        f.config.origin + '/api/files/delete',
        {
          method: 'POST',
          headers: {
            ...f.headers,
            'content-type': 'application/json',
            'content-length': body.length,
          },
        },
        (response) => {
          response.resume();
          resolve(response.statusCode);
        },
      );
      request.once('error', reject);
      f.app.server.once('request', () =>
        setImmediate(() => {
          f.app.storage.db.prepare('DELETE FROM sessions').run();
          request.end(body.slice(1));
        }),
      );
      request.write(body.slice(0, 1));
    });
    assert.equal(status, 401);
    assert.deepEqual(left(f), [id]);
  } finally {
    await f.close();
  }
});

test('a bulk delete keeps the quota of a file still being downloaded until the download ends', async () => {
  const data = 'x'.repeat(8 * 1024 ** 2),
    f = await fixture(data.length);
  let paused: http.IncomingMessage | undefined;
  try {
    const id = await add(f, data);
    paused = await new Promise<http.IncomingMessage>((resolve, reject) => {
      http
        .get(
          `${f.config.origin}/api/files/${id}/download`,
          { headers: f.headers },
          (response) => {
            response.pause();
            resolve(response);
          },
        )
        .once('error', reject);
    });
    const response = await post(f, { ids: [id] });
    assert.deepEqual(await response.json(), { failed: [] });
    assert.deepEqual(left(f), []);
    assert.equal(f.app.storage.usage().usedBytes, data.length);
    let received = 0;
    for await (const chunk of paused) received += chunk.length;
    assert.equal(received, data.length);
    for (let i = 0; i < 100 && f.app.storage.usage().usedBytes; i++)
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(f.app.storage.usage().usedBytes, 0);
  } finally {
    paused?.destroy();
    await f.close();
  }
});

test('other requests are answered while a large bulk delete is still running', async () => {
  const f = await fixture();
  try {
    const ids: string[] = [];
    for (let i = 0; i < 200; i++) ids.push(await add(f));
    const forget = f.app.storage.forget;
    let answered: Promise<number> | undefined;
    f.app.storage.forget = function (id) {
      answered ??= f
        .request('/api/session', { headers: f.headers })
        .then(() => left(f).length);
      const until = performance.now() + 3;
      while (performance.now() < until);
      forget.call(this, id);
    };
    const response = await post(f, { ids });
    assert.deepEqual(await response.json(), { failed: [] });
    assert.deepEqual(left(f), []);
    assert.notEqual(await answered, 0);
  } finally {
    await f.close();
  }
});
