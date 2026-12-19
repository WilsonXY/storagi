// @vitest-environment node
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { freePort } from '../../scripts/synthetic-service';

let server: ViteDevServer;
let base: string;
const jar = new Map<string, string>();
let csrf = '';

async function call(path: string, init: RequestInit = {}) {
  const response = await fetch(new URL(path, base), {
    redirect: 'manual',
    ...init,
    headers: {
      cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; '),
      ...(init.method ? { origin: base, 'x-csrf-token': csrf } : {}),
      ...init.headers,
    },
  });
  for (const line of response.headers.getSetCookie()) {
    const [, name, value] = /^([^=]+)=([^;]*)/.exec(line)!;
    if (value) jar.set(name, value);
    else jar.delete(name);
  }
  return response;
}
const json = async (path: string) => (await call(path)).json();
const control = (name: string, body = {}) =>
  call(`/__test/${name}`, { method: 'POST', body: JSON.stringify(body) });
const send = (path: string, method: string, body: unknown) =>
  call(path, {
    method,
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  });
async function signIn() {
  let path = '/auth/login';
  for (let hops = 0; path !== '/' && hops < 5; hops++) {
    const response = await call(path);
    expect(response.status).toBe(302);
    path = response.headers.get('location')!;
    expect(new URL(path, base).origin).toBe(base);
  }
  const session = await json('/api/session');
  csrf = session.csrfToken;
  return session;
}
const create = (size = 10) =>
  call('/api/uploads', {
    method: 'POST',
    headers: {
      'tus-resumable': '1.0.0',
      'upload-length': String(size),
      'upload-metadata': `filename ${btoa('partial.bin')}`,
    },
  });

const options = (port: number, host?: boolean) => ({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: fileURLToPath(
    new URL('./vite.preview.config.ts', import.meta.url),
  ),
  logLevel: 'silent' as const,
  server: { port, strictPort: true, ...(host ? { host } : {}) },
});

beforeAll(async () => {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  server = await createServer(options(port));
  await server.listen();
});
afterAll(() => server.close());

test('serves the labelled dashboard on loopback and needs a sign-in, which completes locally', async () => {
  expect((server.httpServer!.address() as AddressInfo).address).toBe(
    '127.0.0.1',
  );
  expect(await (await call('/')).text()).toContain('SYNTHETIC PREVIEW');
  expect((await call('/api/session')).status).toBe(401);
  expect(await signIn()).toMatchObject({
    authenticated: true,
    name: 'Synthetic Owner',
    picture: null,
    shelf: { files: expect.any(Array), retentionDays: 30 },
  });
  const moved = await fetch(base.replace('127.0.0.1', 'localhost'), {
    redirect: 'manual',
  });
  expect(moved.headers.get('location')).toBe(`${base}/`);
  const offSite = await fetch(
    `${base.replace('127.0.0.1', 'localhost')}//evil.example/x`,
    { redirect: 'manual' },
  );
  expect(offSite.headers.get('location')).toBe(`${base}//evil.example/x`);
});

test('refuses to listen beyond loopback', async () => {
  await expect(createServer(options(await freePort(), true))).rejects.toThrow(
    'loopback',
  );
});

test('overlapping sign-ins both succeed', async () => {
  const visit = async (path: string, cookie = '') =>
    fetch(new URL(path, base), { redirect: 'manual', headers: { cookie } });
  const logins = [await visit('/auth/login'), await visit('/auth/login')];
  const done = await Promise.all(
    logins.map((login) =>
      visit(
        login.headers.get('location')!,
        login.headers.getSetCookie()[0].split(';')[0],
      ),
    ),
  );
  expect(done.map((response) => response.status)).toEqual([302, 302]);
});

test('runs Inbox, Text, Settings and agents on the real service', async () => {
  const { files } = await json('/api/files');
  expect(files).toHaveLength(5);
  const download = await call(`/api/files/${files[0].id}/download`);
  expect(await download.text()).toContain('Synthetic preview fixture');
  expect((await json('/api/agents')).agents).toHaveLength(2);
  const { texts } = await json('/api/texts');
  expect(texts.length).toBeGreaterThan(0);
  expect(
    (await send('/api/texts', 'POST', { text: 'From the demo' })).status,
  ).toBe(201);
  expect((await json('/api/texts')).texts[0].text).toBe('From the demo');
  const refused = await send('/api/settings', 'PUT', { retentionDays: 1 });
  expect(refused.status).toBe(409);
  const { deleteCount } = await refused.json();
  expect(deleteCount).toBeGreaterThan(0);
  const saved = await send('/api/settings', 'PUT', {
    retentionDays: 1,
    confirmDeletes: deleteCount,
  });
  expect(await saved.json()).toEqual({ retentionDays: 1 });
});

test('test controls change the real service and reset restores the samples', async () => {
  await control('offline', { offline: true });
  expect((await call('/api/files')).status).toBe(503);
  await control('offline', { offline: false });
  await control('quota', { budgetBytes: 1 });
  expect((await create()).status).toBe(507);
  await control('quota', { budgetBytes: 200 * 1024 ** 3 });
  await control('failure', { status: 410 });
  expect((await create()).status).toBe(410);
  await control('failure', { status: 0 });

  const upload = (await create()).headers.get('location')!;
  const head = () =>
    call(upload, { method: 'HEAD', headers: { 'tus-resumable': '1.0.0' } });
  expect(await json('/__test/state')).toMatchObject({
    authenticated: true,
    reservedBytes: 10,
    partialCount: 1,
    partials: [{ size: 10, offset: 0 }],
  });
  await control('resume-auth', { status: 403 });
  expect((await head()).status).toBe(403);
  expect((await head()).status).toBe(200);
  await control('resume-auth', { status: 401 });
  expect((await head()).status).toBe(401);
  expect(await json('/__test/state')).toMatchObject({
    authenticated: false,
    partialCount: 1,
  });
  await signIn();
  expect((await head()).status).toBe(200);
  await control('expire-session');
  expect((await call('/api/files')).status).toBe(401);

  await control('reset');
  expect(await json('/__test/state')).toMatchObject({
    authenticated: false,
    partialCount: 0,
    uploadRequests: [],
  });
  expect((await signIn()).shelf).toMatchObject({ retentionDays: 30 });
  expect((await json('/api/files')).files).toHaveLength(5);
});
