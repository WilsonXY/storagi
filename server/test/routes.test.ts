import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './fixtures.js';
import { findRoute } from '../src/app.js';
import { SCOPES } from '../src/contract.js';

type F = Awaited<ReturnType<typeof fixture>>;
const ID = '00000000-0000-4000-8000-000000000000';
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
// Paths that look like a route but must match none.
const NEAR_MISSES = [
  '/api/unknown',
  `/api/files/${ID}/download/x`,
  '/api/files/00000000-0000-A000-8000-000000000000',
  '/api/files/',
  `/api/texts/${ID}/`,
  `/api/texts/${ID}/x`,
  `/api/uploads/${ID}/x`,
  `/api/agents/${ID}/x`,
  '/api/agent/pairings/lookup/x',
  '/apifoo',
  '/auth/other',
];
// A path for every route in the table, plus the near misses.
const PATHS = [
  '/auth/login',
  '/auth/callback',
  '/auth/logout',
  '/cli/storagi.tgz',
  '/api/session',
  '/api/settings',
  '/api/agent/pairings',
  '/api/agent/pairings/poll',
  '/api/agent/pairings/lookup',
  '/api/agent/pairings/approve',
  '/api/agents',
  `/api/agents/${ID}`,
  '/api/files',
  `/api/files/${ID}`,
  `/api/files/${ID}/download`,
  `/api/files/${ID}/preview`,
  '/api/uploads',
  `/api/uploads/${ID}`,
  '/api/texts',
  `/api/texts/${ID}`,
  ...NEAR_MISSES,
];
// Every method on every path, with the route it reaches (undefined: none).
const calls = (f: F) =>
  PATHS.flatMap((path) =>
    METHODS.map((method) => ({
      method,
      path,
      route: findRoute(f.app.routes, method, path)?.route,
    })),
  );
const show = (call: ReturnType<typeof calls>[number]) =>
  `${call.method} ${call.path.replace(ID, '<id>')} ${call.route?.access}${call.route?.crossSite ? ' cross-site' : ''}`;

test('every route names its access, and only sign-in, the CLI package and pairing skip the owner', async () => {
  const f = await fixture();
  try {
    const reached = new Set(calls(f).map((call) => call.route));
    for (const route of f.app.routes) {
      assert.ok(
        ['public', 'anonymous', 'owner', ...SCOPES].includes(route.access),
        `${route.method} ${route.path} has no access rule`,
      );
      assert.ok(reached.has(route), `no test path reaches ${route.path}`);
    }
    for (const call of calls(f))
      if (NEAR_MISSES.includes(call.path))
        assert.equal(call.route, undefined, show(call));
    assert.deepEqual(
      calls(f)
        .filter((call) =>
          ['public', 'anonymous'].includes(call.route?.access ?? ''),
        )
        .map(show),
      [
        'GET /auth/login public cross-site',
        'GET /auth/callback public cross-site',
        ...METHODS.map((method) => `${method} /cli/storagi.tgz public`),
        'POST /api/agent/pairings anonymous',
        'POST /api/agent/pairings/poll anonymous',
      ],
    );
    // Only the Google sign-in navigations may come from another site.
    assert.deepEqual(
      calls(f)
        .filter((call) => call.route?.crossSite)
        .map(show),
      [
        'GET /auth/login public cross-site',
        'GET /auth/callback public cross-site',
      ],
    );
  } finally {
    await f.close();
  }
});

test('agent tokens reach exactly the scoped routes in the server README', async () => {
  const f = await fixture();
  try {
    const reachable = [
      'GET /api/files files:read',
      'GET /api/files/<id>/download files:read',
      'HEAD /api/uploads files:write',
      'POST /api/uploads files:write',
      'PATCH /api/uploads files:write',
      'OPTIONS /api/uploads files:write',
      'HEAD /api/uploads/<id> files:write',
      'POST /api/uploads/<id> files:write',
      'PATCH /api/uploads/<id> files:write',
      'OPTIONS /api/uploads/<id> files:write',
      'GET /api/texts text:read',
      'POST /api/texts text:write',
    ];
    assert.deepEqual(
      calls(f)
        .filter((call) => SCOPES.includes(call.route?.access ?? ''))
        .map(show),
      reachable,
    );
    // A token holding every scope still gets 403 everywhere else.
    const start = await f.request('/api/agent/pairings', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Route table' }),
    });
    const { userCode, token } = await start.json();
    const approved = await f.request('/api/agent/pairings/approve', {
      method: 'POST',
      headers: { ...f.headers, 'content-type': 'application/json' },
      body: JSON.stringify({ userCode }),
    });
    assert.equal(approved.status, 200);
    for (const call of calls(f)) {
      if (call.route?.access === 'public') continue;
      const status = (
        await f.request(call.path, {
          method: call.method,
          headers: { authorization: 'Bearer ' + token },
        })
      ).status;
      if (reachable.includes(show(call)))
        assert.ok(status !== 401 && status !== 403, `${show(call)}: ${status}`);
      else assert.equal(status, 403, show(call));
    }
  } finally {
    await f.close();
  }
});

test('every cookie request that is not GET, HEAD or OPTIONS needs the CSRF token and exact Origin', async () => {
  const f = await fixture();
  try {
    const { cookie, origin } = f.headers,
      csrf = f.headers['x-csrf-token'];
    let checked = 0;
    for (const call of calls(f)) {
      if (['GET', 'HEAD', 'OPTIONS'].includes(call.method)) continue;
      if (['public', 'anonymous'].includes(call.route?.access ?? '')) continue;
      for (const headers of [
        { cookie, origin },
        { cookie, 'x-csrf-token': csrf },
      ] as Record<string, string>[]) {
        const response = await f.request(call.path, {
          method: call.method,
          headers,
        });
        assert.equal(response.status, 403, show(call));
        assert.equal(
          (await response.json()).error,
          'CSRF validation failed',
          show(call),
        );
        checked++;
      }
    }
    assert.ok(checked > 100);
    // The session survived all of that: nothing reached a handler.
    assert.equal(
      (await f.request('/api/session', { headers: { cookie } })).status,
      200,
    );
  } finally {
    await f.close();
  }
});

test('without credentials every route except sign-in, the CLI package and pairing answers 401', async () => {
  const f = await fixture();
  try {
    let checked = 0;
    for (const call of calls(f)) {
      if (['public', 'anonymous'].includes(call.route?.access ?? '')) continue;
      const response = await f.request(call.path, { method: call.method });
      assert.equal(response.status, 401, show(call));
      checked++;
    }
    assert.ok(checked > 100);
  } finally {
    await f.close();
  }
});

test("an agent token missing a route's scope gets 403 there, even holding every other scope", async () => {
  const f = await fixture();
  try {
    const pair = async (scopes: string[]) => {
      const start = await f.request('/api/agent/pairings', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Route table', scopes }),
      });
      const { userCode, token } = await start.json();
      const approved = await f.request('/api/agent/pairings/approve', {
        method: 'POST',
        headers: { ...f.headers, 'content-type': 'application/json' },
        body: JSON.stringify({ userCode }),
      });
      assert.equal(approved.status, 200);
      return token as string;
    };
    for (const scope of SCOPES) {
      const token = await pair(SCOPES.filter((other) => other !== scope));
      const scoped = calls(f).filter((call) => call.route?.access === scope);
      assert.ok(scoped.length > 0, scope);
      for (const call of scoped) {
        const response = await f.request(call.path, {
          method: call.method,
          headers: { authorization: 'Bearer ' + token },
        });
        assert.equal(response.status, 403, show(call));
        if (call.method !== 'HEAD')
          assert.equal(
            (await response.json()).error,
            'Agent tokens cannot use this route',
            show(call),
          );
      }
    }
  } finally {
    await f.close();
  }
});

test('a cross-site request reaches only the Google sign-in routes', async () => {
  const f = await fixture();
  try {
    // Either sign of another site is enough on its own.
    for (const crossSite of [
      { origin: 'https://elsewhere.example' },
      { 'sec-fetch-site': 'cross-site' },
    ] as Record<string, string>[])
      for (const call of calls(f)) {
        if (call.route?.crossSite) continue;
        const response = await f.request(call.path, {
          method: call.method,
          headers: { ...f.headers, ...crossSite },
        });
        const what = `${show(call)} ${Object.keys(crossSite)[0]}`;
        assert.equal(response.status, 403, what);
        if (call.method !== 'HEAD')
          assert.equal(
            (await response.json()).error,
            'Same-origin requests required',
            what,
          );
      }
  } finally {
    await f.close();
  }
});

test('a matched path answers 405 only where the table says so; elsewhere a wrong method is 404', async () => {
  const f = await fixture();
  try {
    const status = async (method: string, path: string) =>
      (await f.request(path, { method, headers: f.headers })).status;
    assert.equal(await status('POST', '/api/session'), 404);
    assert.equal(await status('GET', `/api/agents/${ID}`), 404);
    assert.equal(await status('DELETE', '/api/files'), 404);
    assert.equal(await status('PUT', '/api/texts'), 405);
    assert.equal(await status('PUT', `/api/texts/${ID}`), 405);
    assert.equal(await status('POST', '/cli/storagi.tgz'), 405);
  } finally {
    await f.close();
  }
});

test('a request sending both a session cookie and an agent token gets 400 on every route but sign-in and the CLI package', async () => {
  const f = await fixture();
  try {
    let checked = 0;
    for (const call of calls(f)) {
      if (call.route?.access === 'public') continue;
      const response = await f.request(call.path, {
        method: call.method,
        headers: { ...f.headers, authorization: 'Bearer not-a-token' },
      });
      assert.equal(response.status, 400, show(call));
      checked++;
    }
    assert.ok(checked > 100);
  } finally {
    await f.close();
  }
});
