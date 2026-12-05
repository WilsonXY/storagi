import { expect, test, vi } from 'vitest';
import {
  createRequest,
  needsCsrf,
  offline,
  sessionExpired,
} from '../src/request';

function setup(response: () => Response | Promise<Response>, leaving = false) {
  const fetch = vi.fn(async (_path: string, _init: RequestInit) => response());
  const onLocked = vi.fn();
  const onOffline = vi.fn();
  const request = createRequest({
    fetch,
    csrf: () => 'token',
    onLocked,
    onOffline,
    keepalive: () => leaving,
  });
  return { request, fetch, onLocked, onOffline };
}
const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error('expected a failure');
    },
    (error: Error & { status?: number; body?: unknown }) => error,
  );

test('reads send no CSRF token; writes send it, with JSON for a body', async () => {
  const { request, fetch } = setup(() => new Response(null, { status: 204 }));
  await request('/api/texts', { headers: { 'If-None-Match': 'v1' } });
  expect(fetch).toHaveBeenLastCalledWith('/api/texts', {
    method: 'GET',
    credentials: 'same-origin',
    headers: { 'If-None-Match': 'v1' },
    keepalive: false,
  });
  await request('/api/settings', { method: 'PUT', body: { retentionDays: 7 } });
  expect(fetch).toHaveBeenLastCalledWith('/api/settings', {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'X-CSRF-Token': 'token', 'Content-Type': 'application/json' },
    body: '{"retentionDays":7}',
    keepalive: false,
  });
  await request('/api/files/one', { method: 'DELETE' });
  expect(fetch.mock.calls.at(-1)![1]!.headers).toEqual({
    'X-CSRF-Token': 'token',
  });
  // A caller's headers never replace the token or the JSON type.
  const signal = new AbortController().signal;
  await request('/api/texts', {
    method: 'POST',
    body: {},
    signal,
    headers: { 'X-CSRF-Token': 'evil', 'Content-Type': 'text/plain' },
  });
  expect(fetch.mock.calls.at(-1)![1]).toMatchObject({
    headers: { 'X-CSRF-Token': 'token', 'Content-Type': 'application/json' },
    signal,
  });
  // The same rule the server uses, so tus HEAD requests go without it.
  expect(['GET', 'head', 'OPTIONS'].map(needsCsrf)).toEqual([
    false,
    false,
    false,
  ]);
  expect(['POST', 'patch', 'PUT', 'DELETE'].map(needsCsrf)).toEqual([
    true,
    true,
    true,
    true,
  ]);
});

test('requests sent while the page closes use keepalive', async () => {
  const { request, fetch } = setup(
    () => new Response(null, { status: 204 }),
    true,
  );
  await request('/api/files/one', { method: 'DELETE' });
  expect(fetch.mock.calls[0][1]).toMatchObject({ keepalive: true });
});

test('401 and 403 lock the page with the session-expired message', async () => {
  for (const status of [401, 403]) {
    const { request, onLocked, onOffline } = setup(() =>
      Response.json({ error: 'Authentication required' }, { status }),
    );
    expect((await failure(request('/api/files'))).message).toBe(
      'Your session expired. Sign in again.',
    );
    expect(onLocked).toHaveBeenCalledOnce();
    expect(onOffline).not.toHaveBeenCalled();
  }
  expect([401, 403, 400, 404].map(sessionExpired)).toEqual([
    true,
    true,
    false,
    false,
  ]);
});

test('no answer and server failures are offline; a full shelf (507) is not', async () => {
  let { request, onOffline } = setup(() => {
    throw new TypeError('Failed to fetch');
  });
  await failure(request('/api/files'));
  expect(onOffline).toHaveBeenCalledWith(true);
  ({ request, onOffline } = setup(() => {
    throw new DOMException('Cancelled', 'AbortError');
  }));
  await failure(request('/api/files'));
  expect(onOffline).not.toHaveBeenCalled();
  ({ request, onOffline } = setup(() =>
    Response.json({ error: 'Boom' }, { status: 503 }),
  ));
  const error = await failure(request('/api/files'));
  expect(error).toMatchObject({
    message: 'Boom',
    status: 503,
    body: { error: 'Boom' },
  });
  expect(onOffline).toHaveBeenCalledWith(true);
  ({ request, onOffline } = setup(
    () => new Response('not json', { status: 507 }),
  ));
  expect(await failure(request('/api/files'))).toMatchObject({
    message: 'The host could not complete that request. Please try again.',
    status: 507,
  });
  expect(onOffline).not.toHaveBeenCalled();
  // A JSON null body (from a proxy, say) still gives the status.
  ({ request } = setup(() => Response.json(null, { status: 502 })));
  expect(await failure(request('/api/files'))).toMatchObject({
    message: 'The host could not complete that request. Please try again.',
    status: 502,
  });
  expect([0, undefined, 500, 503, 507, 413, 404].map(offline)).toEqual([
    true,
    true,
    true,
    true,
    false,
    false,
    false,
  ]);
});

test('success reports recovery, except for a listing the shared refresh reports itself', async () => {
  let { request, onOffline } = setup(() => Response.json({}));
  await request('/api/agents');
  expect(onOffline).toHaveBeenCalledWith(false);
  ({ request, onOffline } = setup(() => Response.json({})));
  await request('/api/files', { listing: true });
  expect(onOffline).not.toHaveBeenCalled();
});

test('304 passes through only when the caller asked for it', async () => {
  const notModified = () => new Response(null, { status: 304 });
  let { request, onOffline } = setup(notModified);
  expect(
    (await request('/api/texts', { notModified: true, listing: true })).status,
  ).toBe(304);
  expect(onOffline).not.toHaveBeenCalled();
  ({ request, onOffline } = setup(notModified));
  await request('/api/texts', { notModified: true });
  expect(onOffline).toHaveBeenCalledWith(false);
  ({ request } = setup(notModified));
  expect(await failure(request('/api/texts'))).toMatchObject({ status: 304 });
});

test('404 and 410 show the caller’s message, otherwise the server’s', async () => {
  for (const status of [404, 410]) {
    const { request } = setup(() =>
      Response.json({ error: 'File expired' }, { status }),
    );
    expect(
      await failure(request('/api/files/one/download', { gone: 'Gone.' })),
    ).toMatchObject({ message: 'Gone.', status });
    expect(await failure(request('/api/agents/one'))).toMatchObject({
      message: 'File expired',
      status,
    });
  }
});
