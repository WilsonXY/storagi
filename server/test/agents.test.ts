import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { fixture } from './fixtures.js';
import { upload } from './uploads.js';
import { DAY, Storage } from '../src/storage.js';
import { FileLocks } from '../src/transfers.js';

type F = Awaited<ReturnType<typeof fixture>>;
const ALL = ['files:read', 'files:write', 'text:read', 'text:write'];
const post = (f: F, url: string, body: unknown, headers = {}) =>
  f.request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
const owner = (f: F) => ({ ...f.headers, 'content-type': 'application/json' });
const bearer = (token: string) => ({ authorization: 'Bearer ' + token });
async function start(f: F, name = 'Desk agent', scopes?: string[]) {
  const response = await post(f, '/api/agent/pairings', { name, scopes });
  assert.equal(response.status, 201, await response.clone().text());
  return (await response.json()) as {
    userCode: string;
    token: string;
    expiresAt: string;
    interval: number;
  };
}
async function pair(f: F, name = 'Desk agent', scopes?: string[]) {
  const { userCode, token } = await start(f, name, scopes);
  const approved = await post(
    f,
    '/api/agent/pairings/approve',
    { userCode },
    owner(f),
  );
  assert.equal(approved.status, 200, await approved.clone().text());
  const polled = await post(f, '/api/agent/pairings/poll', { token });
  assert.equal(polled.status, 200);
  const { agent } = (await polled.json()) as {
    agent: { id: string; name: string; scopes: string[]; expiresAt: string };
  };
  return { token, agent };
}
const agents = async (f: F) => {
  const response = await f.request('/api/agents', { headers: f.headers });
  assert.equal(response.status, 200);
  return (await response.json()).agents;
};
const count = (f: F, table: string) =>
  (
    f.app.storage.db.prepare(`SELECT COUNT(*) n FROM ${table}`).get() as {
      n: number;
    }
  ).n;

test('poll confirms an agent only during the pairing window; the token keeps working', async () => {
  const f = await fixture();
  try {
    const { token } = await pair(f);
    const poll = () => post(f, '/api/agent/pairings/poll', { token });
    f.setNow(f.now() + 10 * 60000 - 1);
    assert.equal((await poll()).status, 200);
    f.setNow(f.now() + 2);
    assert.equal((await poll()).status, 404);
    assert.equal(
      (await f.request('/api/files', { headers: bearer(token) })).status,
      200,
    );
  } finally {
    await f.close();
  }
});

test('approve creates the agent at once for the token issued at start', async () => {
  const f = await fixture();
  try {
    const now = f.now();
    const started = await start(f, '  Desk agent  ');
    assert.deepEqual(Object.keys(started).sort(), [
      'expiresAt',
      'interval',
      'token',
      'userCode',
    ]);
    assert.match(
      started.userCode,
      /^[BCDFGHJKLMNPQRSTVWXZ]{4}-[BCDFGHJKLMNPQRSTVWXZ]{4}$/,
    );
    assert.match(started.token, /^stgi_[A-Za-z0-9_-]{43}$/);
    assert.equal(started.interval, 5);
    assert.equal(started.expiresAt, new Date(now + 10 * 60000).toISOString());
    const poll = () =>
      post(f, '/api/agent/pairings/poll', { token: started.token });
    const pending = await poll();
    assert.equal(pending.status, 202);
    assert.deepEqual(await pending.json(), { status: 'pending' });
    // A token whose pairing is not approved yet opens nothing.
    const early = await f.request('/api/files', {
      headers: bearer(started.token),
    });
    assert.equal(early.status, 401);
    assert.equal(early.headers.get('www-authenticate'), 'Bearer');

    // Owner-only steps: no session, no CSRF, and cross-site requests fail.
    const code = ' ' + started.userCode.toLowerCase().replace('-', ' - ');
    assert.equal(
      (await post(f, '/api/agent/pairings/lookup', { userCode: code })).status,
      401,
    );
    const { 'x-csrf-token': _, ...noCsrf } = owner(f);
    assert.equal(
      (await post(f, '/api/agent/pairings/approve', { userCode: code }, noCsrf))
        .status,
      403,
    );
    assert.equal((await poll()).status, 202);

    const lookup = await post(
      f,
      '/api/agent/pairings/lookup',
      { userCode: code },
      owner(f),
    );
    assert.equal(lookup.status, 200);
    assert.deepEqual(await lookup.json(), {
      name: 'Desk agent',
      scopes: ALL,
      expiresAt: started.expiresAt,
    });
    assert.equal(
      (
        await post(
          f,
          '/api/agent/pairings/lookup',
          { userCode: 'BBBB-BBBB' },
          owner(f),
        )
      ).status,
      404,
    );
    f.setNow(now + 1000);
    const approved = await post(
      f,
      '/api/agent/pairings/approve',
      { userCode: code },
      owner(f),
    );
    assert.equal(approved.status, 200);
    assert.deepEqual(await approved.json(), {
      name: 'Desk agent',
      scopes: ALL,
    });
    // The agent is connected before the CLI polls again; the pairing is gone.
    const [listed] = await agents(f);
    assert.match(listed.id, /^[a-f0-9-]{36}$/);
    assert.deepEqual(listed, {
      id: listed.id,
      name: 'Desk agent',
      scopes: ALL,
      createdAt: new Date(now + 1000).toISOString(),
      expiresAt: new Date(now + 1000 + 30 * DAY).toISOString(),
      lastUsedAt: null,
    });
    assert.equal(count(f, 'agent_pairings'), 0);
    for (const route of ['lookup', 'approve'])
      assert.equal(
        (
          await post(
            f,
            '/api/agent/pairings/' + route,
            { userCode: code },
            owner(f),
          )
        ).status,
        404,
      );
    // Polls report the agent, repeatedly, without the token.
    for (let i = 0; i < 2; i++) {
      const polled = await poll();
      assert.equal(polled.status, 200);
      assert.deepEqual(await polled.json(), {
        agent: {
          id: listed.id,
          name: 'Desk agent',
          scopes: ALL,
          expiresAt: listed.expiresAt,
        },
      });
    }
    // The token is stored only as a hash.
    const stored = JSON.stringify(
      f.app.storage.db.prepare('SELECT * FROM agent_tokens').all(),
    );
    assert.ok(!stored.includes(started.token.slice(5)));

    const files = await f.request('/api/files', {
      headers: bearer(started.token),
    });
    assert.equal(files.status, 200);
    assert.equal(
      (await agents(f))[0].lastUsedAt,
      new Date(now + 1000).toISOString(),
    );

    const disconnect = () =>
      f.request('/api/agents/' + listed.id, {
        method: 'DELETE',
        headers: f.headers,
      });
    assert.equal((await disconnect()).status, 204);
    assert.equal((await disconnect()).status, 404);
    assert.deepEqual(await agents(f), []);
    assert.equal((await poll()).status, 404);
    const rejected = await f.request('/api/files', {
      headers: bearer(started.token),
    });
    assert.equal(rejected.status, 401);
    assert.equal(rejected.headers.get('www-authenticate'), 'Bearer');
  } finally {
    await f.close();
  }
});

test('pairing input is validated and public pairing refuses session cookies', async () => {
  const f = await fixture();
  try {
    for (const body of [
      {},
      { name: '   ' },
      { name: 'x'.repeat(61) },
      { name: 'bad\nname' },
      { name: 'bidi‮name' },
      { name: 7 },
      { name: 'ok', scopes: [] },
      { name: 'ok', scopes: ['files:delete'] },
      { name: 'ok', scopes: 'files:read' },
      [],
    ])
      assert.equal(
        (await post(f, '/api/agent/pairings', body)).status,
        400,
        JSON.stringify(body),
      );
    assert.equal(
      (await post(f, '/api/agent/pairings', { name: 'x'.repeat(60) })).status,
      201,
    );
    const limited = await start(f, 'Reader', ['text:read', 'files:read']);
    const lookup = await post(
      f,
      '/api/agent/pairings/lookup',
      { userCode: limited.userCode },
      owner(f),
    );
    assert.deepEqual((await lookup.json()).scopes, ['files:read', 'text:read']);
    for (const url of ['/api/agent/pairings', '/api/agent/pairings/poll'])
      assert.equal(
        (
          await post(
            f,
            url,
            { name: 'x', token: limited.token },
            { cookie: f.headers.cookie },
          )
        ).status,
        400,
      );
    assert.equal(
      (
        await f.request('/api/agent/pairings', {
          method: 'POST',
          headers: { 'content-type': 'text/plain' },
          body: '{"name":"x"}',
        })
      ).status,
      415,
    );
    assert.equal(
      (
        await post(f, '/api/agent/pairings', {
          name: 'x',
          pad: 'y'.repeat(5000),
        })
      ).status,
      413,
    );
    assert.equal(
      (
        await post(
          f,
          '/api/agent/pairings',
          { name: 'x' },
          { 'sec-fetch-site': 'cross-site' },
        )
      ).status,
      403,
    );
    assert.equal(
      (await post(f, '/api/agent/pairings/poll', { token: 'nope' })).status,
      404,
    );
    assert.equal(
      (await post(f, '/api/agent/pairings/poll', { deviceSecret: 'x' })).status,
      400,
    );
  } finally {
    await f.close();
  }
});

test('expired pairings cannot be polled, looked up or approved, and are pruned', async () => {
  const f = await fixture();
  try {
    const started = await start(f);
    f.setNow(f.now() + 10 * 60000);
    assert.equal(
      (await post(f, '/api/agent/pairings/poll', { token: started.token }))
        .status,
      404,
    );
    for (const route of ['lookup', 'approve'])
      assert.equal(
        (
          await post(
            f,
            '/api/agent/pairings/' + route,
            { userCode: started.userCode },
            owner(f),
          )
        ).status,
        404,
      );
    await f.app.cleanup();
    assert.equal(count(f, 'agent_pairings'), 0);
  } finally {
    await f.close();
  }
});

test('a full pairing table pushes out the oldest; twenty agents at most', async () => {
  const f = await fixture();
  try {
    const first = await start(f, 'agent 0');
    f.setNow(f.now() + 1);
    const second = await start(f, 'agent 1');
    for (let i = 2; i < 100; i++) await start(f, 'agent ' + i);
    assert.equal(count(f, 'agent_pairings'), 100);
    const newest = await start(f, 'agent 100');
    assert.equal(count(f, 'agent_pairings'), 100);
    const poll = (token: string) =>
      post(f, '/api/agent/pairings/poll', { token });
    assert.equal((await poll(first.token)).status, 404);
    assert.equal((await poll(second.token)).status, 202);
    assert.equal((await poll(newest.token)).status, 202);

    const insert = f.app.storage.db.prepare(
      'INSERT INTO agent_tokens (hash,id,name,scopes,createdAt,expiresAt) VALUES (?,?,?,?,?,?)',
    );
    for (let i = 0; i < 19; i++)
      insert.run(
        'h' + i,
        crypto.randomUUID(),
        'agent ' + i,
        'files:read',
        f.now(),
        f.now() + DAY,
      );
    // An expired token does not count.
    insert.run('old', crypto.randomUUID(), 'old', 'files:read', 0, f.now());
    await pair(f, 'twentieth');
    const last = await start(f, 'twenty-first');
    const refused = await post(
      f,
      '/api/agent/pairings/approve',
      { userCode: last.userCode },
      owner(f),
    );
    assert.equal(refused.status, 409);
    assert.equal(typeof (await refused.json()).error, 'string');
    assert.equal((await agents(f)).length, 20);
    assert.equal((await poll(last.token)).status, 202);
  } finally {
    await f.close();
  }
});

test('bearer tokens reach only their scoped routes, with uploads and source recorded', async () => {
  const f = await fixture();
  try {
    const ownerFile = await upload(f, 'owner', 'owner.txt');
    const { token, agent } = await pair(f, 'Desk agent');
    const auth = bearer(token);
    const tus = { ...auth, 'tus-resumable': '1.0.0' };

    // No CSRF token or Origin is needed; tus creation, PATCH, HEAD and OPTIONS work.
    assert.equal(
      (await f.request('/api/uploads', { method: 'OPTIONS', headers: tus }))
        .status,
      204,
    );
    const created = await f.request('/api/uploads', {
      method: 'POST',
      headers: {
        ...tus,
        'upload-length': '5',
        'upload-metadata':
          'filename ' +
          Buffer.from('agent.txt').toString('base64') +
          ',source ' +
          Buffer.from('spoofed').toString('base64'),
      },
    });
    assert.equal(created.status, 201, await created.clone().text());
    const location = created.headers.get('location')!;
    const id = location.split('/').at(-1)!;
    const patched = await f.request(location, {
      method: 'PATCH',
      headers: {
        ...tus,
        'content-type': 'application/offset+octet-stream',
        'upload-offset': '0',
      },
      body: 'hello',
    });
    assert.equal(patched.status, 204, await patched.clone().text());
    const head = await f.request(location, { method: 'HEAD', headers: tus });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get('upload-offset'), '5');

    const listing = await f.request('/api/files', { headers: auth });
    assert.equal(listing.status, 200);
    const files = (await listing.json()).files as {
      id: string;
      source: string | null;
    }[];
    assert.deepEqual(
      files.map((file) => [file.id, file.source]).sort(),
      [
        [id, 'Desk agent'],
        [ownerFile, null],
      ].sort(),
    );
    const download = await f.request(`/api/files/${id}/download`, {
      headers: auth,
    });
    assert.equal(download.status, 200);
    assert.equal(await download.text(), 'hello');

    const sent = await post(f, '/api/texts', { text: 'from agent' }, auth);
    assert.equal(sent.status, 201);
    assert.equal((await sent.json()).source, 'Desk agent');
    const mine = await post(f, '/api/texts', { text: 'from owner' }, owner(f));
    assert.equal((await mine.json()).source, null);
    const texts = await f.request('/api/texts', { headers: auth });
    assert.equal(texts.status, 200);
    assert.deepEqual(
      (await texts.json()).texts.map(
        (t: { source: string | null }) => t.source,
      ),
      [null, 'Desk agent'],
    );

    // Everything else is refused, including deletion, tus termination and management.
    const textId = f.app.storage.texts()[0].id;
    for (const [method, url, extra] of [
      ['DELETE', `/api/files/${id}`],
      ['DELETE', location, { 'tus-resumable': '1.0.0' }],
      ['DELETE', `/api/texts/${textId}`],
      ['GET', `/api/files/${id}/preview`],
      ['HEAD', `/api/files/${id}/download`],
      ['PUT', '/api/settings'],
      ['GET', '/api/session'],
      ['POST', '/auth/logout'],
      ['GET', '/api/agents'],
      ['DELETE', `/api/agents/${agent.id}`],
      ['POST', '/api/agent/pairings'],
      ['POST', '/api/agent/pairings/poll'],
      ['POST', '/api/agent/pairings/lookup'],
      ['POST', '/api/agent/pairings/approve'],
      ['GET', '/api/nothing'],
    ] as [string, string, Record<string, string>?][]) {
      const response = await f.request(url, {
        method,
        headers: { ...auth, 'content-type': 'application/json', ...extra },
        body: ['GET', 'HEAD', 'DELETE'].includes(method)
          ? undefined
          : JSON.stringify({ retentionDays: 1, name: 'x', userCode: 'x' }),
      });
      assert.equal(response.status, 403, `${method} ${url}`);
    }
    assert.ok(f.app.storage.get(id));
    assert.equal(f.app.storage.texts().length, 2);
    assert.equal(f.app.storage.retentionDays(), 30);
    assert.equal((await agents(f)).length, 1);

    // Cross-site and foreign-origin checks still apply to bearer requests.
    for (const extra of [
      { 'sec-fetch-site': 'cross-site' },
      { origin: 'https://evil.example' },
    ] as Record<string, string>[])
      assert.equal(
        (await f.request('/api/files', { headers: { ...auth, ...extra } }))
          .status,
        403,
      );
  } finally {
    await f.close();
  }
});

test('a token without a scope is refused that route', async () => {
  const f = await fixture();
  try {
    const id = await upload(f, 'data');
    const { token } = await pair(f, 'Reader', ['text:read']);
    const auth = bearer(token);
    assert.equal(
      (await f.request('/api/texts', { headers: auth })).status,
      200,
    );
    for (const [method, url] of [
      ['GET', '/api/files'],
      ['GET', `/api/files/${id}/download`],
      ['POST', '/api/uploads'],
      ['POST', '/api/texts'],
    ])
      assert.equal(
        (
          await f.request(url, {
            method,
            headers: {
              ...auth,
              'content-type': 'application/json',
              'tus-resumable': '1.0.0',
              'upload-length': '1',
              'upload-metadata': 'filename eA==',
            },
            body: method === 'POST' ? '{"text":"x"}' : undefined,
          })
        ).status,
        403,
        `${method} ${url}`,
      );
    assert.equal(f.app.storage.texts().length, 0);
    assert.equal(f.app.storage.rows().length, 1);
  } finally {
    await f.close();
  }
});

test('a cookie with a bearer token is 400; bad, expired or disconnected tokens are 401', async (t) => {
  const f = await fixture();
  try {
    const { token, agent } = await pair(f);
    for (const [method, url] of [
      ['GET', '/api/files'],
      ['POST', '/api/uploads'],
      ['GET', '/api/session'],
    ])
      assert.equal(
        (
          await f.request(url, {
            method,
            headers: {
              ...f.headers,
              ...bearer(token),
              'upload-length': '1',
              'upload-metadata': 'filename eA==',
            },
          })
        ).status,
        400,
      );
    for (const header of [
      'Bearer nope',
      'Bearer stgi_' + 'A'.repeat(43),
      'Basic ' + token,
      token,
    ]) {
      const response = await f.request('/api/files', {
        headers: { authorization: header },
      });
      assert.equal(response.status, 401, header);
      assert.equal(response.headers.get('www-authenticate'), 'Bearer');
    }

    // A disconnect while a PATCH waits for the tus lock: the lock re-checks the token.
    const tus = { ...bearer(token), 'tus-resumable': '1.0.0' };
    const created = await f.request('/api/uploads', {
      method: 'POST',
      headers: {
        ...tus,
        'upload-length': '2',
        'upload-metadata': 'filename eA==',
      },
    });
    assert.equal(created.status, 201);
    let armed = true;
    const newLock = FileLocks.prototype.newLock;
    t.mock.method(
      FileLocks.prototype,
      'newLock',
      function (this: FileLocks, id: string) {
        const lock = newLock.call(this, id),
          acquire = lock.lock.bind(lock);
        lock.lock = async (signal, release) => {
          if (armed)
            f.app.storage.db
              .prepare('DELETE FROM agent_tokens WHERE id=?')
              .run(agent.id);
          armed = false;
          return acquire(signal, release);
        };
        return lock;
      },
    );
    const patch = await f.request(created.headers.get('location')!, {
      method: 'PATCH',
      headers: {
        ...tus,
        'content-type': 'application/offset+octet-stream',
        'upload-offset': '0',
      },
      body: 'hi',
    });
    assert.equal(patch.status, 401);
    assert.equal(patch.headers.get('www-authenticate'), 'Bearer');
    assert.equal(armed, false);
    assert.equal(f.app.storage.rows()[0].uploadedAt, null);

    const second = await pair(f, 'Expiring');
    f.setNow(f.now() + 30 * DAY);
    const expired = await f.request('/api/texts', {
      headers: bearer(second.token),
    });
    assert.equal(expired.status, 401);
    await f.app.cleanup();
    assert.equal(
      (
        f.app.storage.db
          .prepare('SELECT COUNT(*) n FROM agent_tokens')
          .get() as { n: number }
      ).n,
      0,
    );
  } finally {
    await f.close();
  }
});

test('lastUsedAt is written at most once a minute', async () => {
  const f = await fixture();
  try {
    const { token } = await pair(f);
    const use = () => f.request('/api/texts', { headers: bearer(token) });
    const t0 = f.now();
    assert.equal((await agents(f))[0].lastUsedAt, null);
    await use();
    assert.equal((await agents(f))[0].lastUsedAt, new Date(t0).toISOString());
    f.setNow(t0 + 60000);
    await use();
    assert.equal((await agents(f))[0].lastUsedAt, new Date(t0).toISOString());
    f.setNow(t0 + 60001);
    await use();
    assert.equal(
      (await agents(f))[0].lastUsedAt,
      new Date(t0 + 60001).toISOString(),
    );
  } finally {
    await f.close();
  }
});

test('owner uploads cannot set source through tus metadata', async () => {
  const f = await fixture();
  try {
    const created = await f.request('/api/uploads', {
      method: 'POST',
      headers: {
        ...f.headers,
        'upload-length': '0',
        'upload-metadata':
          'filename eA==,source ' + Buffer.from('spoofed').toString('base64'),
      },
    });
    assert.equal(created.status, 201);
    const [file] = (
      await (await f.request('/api/files', { headers: f.headers })).json()
    ).files;
    assert.equal(file.source, null);
  } finally {
    await f.close();
  }
});

test('an existing database without source columns is migrated in place', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'migrate-'));
  try {
    const old = new Database(path.join(dir, 'storagi.sqlite'));
    old.exec(`CREATE TABLE files (id TEXT PRIMARY KEY,name TEXT NOT NULL,size INTEGER NOT NULL CHECK(size>=0),uploadedAt INTEGER,expiresAt INTEGER NOT NULL,lastActivity INTEGER NOT NULL);
      CREATE TABLE texts (id TEXT PRIMARY KEY,text TEXT NOT NULL,createdAt INTEGER NOT NULL,expiresAt INTEGER NOT NULL);
      INSERT INTO files VALUES ('f','old.txt',1,1000,${Date.now() + DAY},1000);
      INSERT INTO texts VALUES ('t','old text',1000,${Date.now() + DAY});`);
    old.close();
    for (let open = 0; open < 2; open++) {
      const storage = new Storage(dir, 100, 1);
      try {
        for (const table of ['files', 'texts'])
          assert.ok(
            (
              storage.db.pragma(`table_info(${table})`) as { name: string }[]
            ).some((column) => column.name === 'source'),
          );
        assert.equal(storage.get('f')?.source, null);
        assert.equal(storage.texts().at(-1)?.source, null);
        if (open === 0) {
          storage.addText('new', 'Agent');
          storage.reserve('g', 'new.txt', 1, 'Agent');
        }
        assert.equal(storage.texts()[0].source, 'Agent');
        assert.equal(storage.get('g')?.source, 'Agent');
      } finally {
        storage.close();
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
