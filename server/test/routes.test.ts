import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './fixtures.js';
import { findRoute } from '../src/app.js';
import { SCOPES } from '../src/agents.js';

type F = Awaited<ReturnType<typeof fixture>>;
const ID = '00000000-0000-4000-8000-000000000000';
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
// A path for every route in the table, plus one that matches none.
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
  '/api/unknown',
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
