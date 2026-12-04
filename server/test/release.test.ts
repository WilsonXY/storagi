import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './fixtures.js';

type F = Awaited<ReturnType<typeof fixture>>;
const tgz = Buffer.from('synthetic package bytes\n');
const release = {
  BUILD_MANIFEST: 'TAG=v1.4.0\nCOMMIT=' + 'a'.repeat(40) + '\n',
  'cli/storagi.tgz': tgz,
};
const post = (f: F, url: string, body: unknown, headers = {}) =>
  f.request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
const version = (r: Response) => r.headers.get('storagi-version');

test('the CLI package is public, streamed with its headers, and nothing else under /cli/ is served', async () => {
  const f = await fixture(100, release);
  try {
    const got = await f.request('/cli/storagi.tgz');
    assert.equal(got.status, 200);
    assert.equal(got.headers.get('content-type'), 'application/gzip');
    assert.equal(got.headers.get('content-length'), String(tgz.length));
    assert.equal(got.headers.get('cache-control'), 'no-cache');
    assert.deepEqual(Buffer.from(await got.arrayBuffer()), tgz);
    assert.equal(version(got), null);
    const head = await f.request('/cli/storagi.tgz', { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get('content-length'), String(tgz.length));
    assert.equal(head.headers.get('content-type'), 'application/gzip');
    assert.equal((await head.arrayBuffer()).byteLength, 0);
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'])
      assert.equal(
        (await f.request('/cli/storagi.tgz', { method })).status,
        405,
        method,
      );
    for (const route of ['/cli/', '/cli/storagi', '/cli/storagi.tgz/x'])
      assert.equal((await f.request(route)).status, 404, route);
    // A session or token is not needed, and neither is ignored by being sent.
    assert.equal(
      (await f.request('/cli/storagi.tgz', { headers: f.headers })).status,
      200,
    );
    // The same cross-site rules as other public routes.
    for (const headers of [
      { 'sec-fetch-site': 'cross-site' },
      { origin: 'https://evil.example' },
    ] as Record<string, string>[])
      assert.equal(
        (await f.request('/cli/storagi.tgz', { headers })).status,
        403,
      );
  } finally {
    await f.close();
  }
});

test('without a packed CLI (development) the package route is 404', async () => {
  const f = await fixture();
  try {
    assert.equal((await f.request('/cli/storagi.tgz')).status, 404);
    assert.equal(
      (await f.request('/cli/storagi.tgz', { method: 'HEAD' })).status,
      404,
    );
  } finally {
    await f.close();
  }
  // A directory in its place is not a package either.
  const g = await fixture(100, { 'cli/storagi.tgz/x': 'not a file' });
  try {
    assert.equal((await g.request('/cli/storagi.tgz')).status, 404);
  } finally {
    await g.close();
  }
});

test('Storagi-Version is on bearer and pairing responses only', async () => {
  const f = await fixture(100, release);
  try {
    const started = await post(f, '/api/agent/pairings', { name: 'Versioned' });
    assert.equal(started.status, 201);
    assert.equal(version(started), '1.4.0');
    const { token, userCode } = await started.json();
    const pending = await post(f, '/api/agent/pairings/poll', { token });
    assert.equal(pending.status, 202);
    assert.equal(version(pending), '1.4.0');
    const approve = await post(
      f,
      '/api/agent/pairings/approve',
      { userCode },
      f.headers,
    );
    assert.equal(approve.status, 200);
    assert.equal(version(approve), null);
    const polled = await post(f, '/api/agent/pairings/poll', { token });
    assert.equal(polled.status, 200);
    assert.equal(version(polled), '1.4.0');
    const bearer = { authorization: 'Bearer ' + token };
    for (const [route, status, headers] of [
      ['/api/files', 200, bearer],
      ['/api/agents', 403, bearer],
      ['/api/files', 401, { authorization: 'Bearer stgi_' + 'A'.repeat(43) }],
    ] as const) {
      const r = await f.request(route, { headers });
      assert.equal(r.status, status, route);
      assert.equal(version(r), '1.4.0', `${route} ${status}`);
    }
    // Owner, unauthenticated and public responses never carry it.
    for (const [route, headers] of [
      ['/api/files', f.headers],
      ['/api/session', f.headers],
      ['/api/files', {}],
      ['/', {}],
      ['/auth/login', {}],
    ] as const) {
      const r = await f.request(route, { headers });
      assert.equal(version(r), null, route);
    }
  } finally {
    await f.close();
  }
});

test('a shelf without a BUILD_MANIFEST has no version', async () => {
  const f = await fixture(100, { 'cli/storagi.tgz': tgz });
  try {
    const started = await post(f, '/api/agent/pairings', { name: 'Dev' });
    assert.equal(started.status, 201);
    assert.equal(version(started), null);
    const r = await f.request('/api/files', {
      headers: { authorization: 'Bearer stgi_' + 'A'.repeat(43) },
    });
    assert.equal(r.status, 401);
    assert.equal(version(r), null);
  } finally {
    await f.close();
  }
});

test('a CRLF BUILD_MANIFEST still gives the bare version', async () => {
  const f = await fixture(100, {
    BUILD_MANIFEST: 'TAG=v1.4.0\r\nCOMMIT=' + 'a'.repeat(40) + '\r\n',
  });
  try {
    const started = await post(f, '/api/agent/pairings', { name: 'Dev' });
    assert.equal(started.status, 201);
    assert.equal(version(started), '1.4.0');
  } finally {
    await f.close();
  }
});
