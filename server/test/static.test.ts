import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { mkdir, writeFile, symlink } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from './fixtures.js';
import { upload } from './uploads.js';

function rawRequest(
  origin: string,
  route: string,
  options: { method?: string; headers?: Record<string, string> } = {},
): Promise<{
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      origin + route,
      {
        method: options.method ?? 'GET',
        headers: { connection: 'close', ...options.headers },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          }),
        );
        res.on('error', reject);
      },
    );
    req.on('error', reject);
    req.end();
  });
}
test('built dashboard is a public login shell, traversal and storage paths stay private', async () => {
  const f = await fixture();
  try {
    await mkdir(path.join(f.dir, 'no-web', 'assets'), { recursive: true });
    await writeFile(
      path.join(f.dir, 'no-web', 'index.html'),
      '<!doctype html><title>Storagi shell</title>',
    );
    await writeFile(
      path.join(f.dir, 'no-web', 'favicon.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    );
    await writeFile(
      path.join(f.dir, 'no-web', 'assets', 'main.js'),
      'console.log("synthetic")',
    );
    const shell = await f.request('/', {
      headers: {
        'sec-fetch-site': 'cross-site',
        'sec-fetch-mode': 'navigate',
        'sec-fetch-dest': 'document',
      },
    });
    assert.equal(shell.status, 200);
    assert.match(await shell.text(), /Storagi shell/);
    assert.equal(
      (await f.request('/assets/main.js')).headers.get('content-type'),
      'text/javascript; charset=utf-8',
    );
    const favicon = await f.request('/favicon.svg');
    assert.equal(favicon.status, 200);
    assert.equal(favicon.headers.get('content-type'), 'image/svg+xml');
    for (const route of [
      '/storagi.sqlite',
      '/objects/known-id',
      '/.env',
      '/assets/%2e%2e%2f%2e%2e%2fstoragi.sqlite',
      '//evil.example/api/files',
    ])
      assert.notEqual((await f.request(route)).status, 200);
  } finally {
    await f.close();
  }
});

test('a storage symlink into public assets is rejected before any database is written', async () => {
  const { mkdtemp, symlink, rm, access } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { createApp } = await import('../src/app.js');
  const { identity } = await import('./helpers.js');
  const dir = await mkdtemp(path.join(tmpdir(), 'paths-'));
  const webDir = path.join(dir, 'web'),
    dataDir = path.join(dir, 'private');
  try {
    await mkdir(path.join(webDir, 'assets'), { recursive: true });
    await symlink(path.join(webDir, 'assets'), dataDir);
    const id = await identity();
    await assert.rejects(
      createApp(
        {
          origin: 'https://shelf.example',
          clientId: 'synthetic',
          clientSecret: 'synthetic',
          ownerSub: '123',
          dataDir,
          budgetBytes: 100,
          diskReserveBytes: 1,
          port: 8787,
        },
        { oidc: id.config, webDir },
      ),
      /separate/,
    );
    await assert.rejects(access(path.join(webDir, 'assets', 'storagi.sqlite')));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('serves only exact brand icon paths with cacheable GET and HEAD responses', async () => {
  const f = await fixture();
  try {
    const root = path.join(f.dir, 'no-web');
    await mkdir(root, { recursive: true });
    const icons = [
      'favicon.svg',
      'favicon.ico',
      'favicon-16.png',
      'favicon-32.png',
      'favicon-48.png',
      'apple-touch-icon.png',
      'icon-192.png',
      'icon-512.png',
    ];
    for (const name of [...icons, 'other.png', 'favicon-64.png', 'secret.ico'])
      await writeFile(path.join(root, name), 'synthetic icon');
    for (const name of icons) {
      const response = await f.request('/' + name);
      assert.equal(response.status, 200);
      assert.equal(
        response.headers.get('content-type'),
        name.endsWith('.svg')
          ? 'image/svg+xml'
          : name.endsWith('.ico')
            ? 'image/x-icon'
            : 'image/png',
      );
      assert.equal(await response.text(), 'synthetic icon');
      assert.equal(
        response.headers.get('cache-control'),
        'public, max-age=86400',
      );
      const head = await f.request('/' + name, { method: 'HEAD' });
      assert.equal(head.status, 200);
      assert.equal(head.headers.get('cache-control'), 'public, max-age=86400');
      assert.equal(await head.text(), '');
    }
    for (const route of [
      '/other.png',
      '/favicon-64.png',
      '/secret.ico',
      '/icons/favicon.ico',
      '/favicon.ico/extra',
    ])
      assert.equal((await f.request(route)).status, 404);
  } finally {
    await f.close();
  }
});

test('static caching policies, manifest, ETag/304, compression and no-store boundaries', async () => {
  const f = await fixture();
  try {
    const root = path.join(f.dir, 'no-web');
    await mkdir(path.join(root, 'assets'), { recursive: true });
    const sampleJs =
      'export const message = "' + 'storagi-boot-test-'.repeat(40) + '";\n';
    const sampleCss = 'body { background: #000; color: #fff; }\n'.repeat(20);
    const sampleHtml =
      '<!doctype html><title>Storagi</title><main id="root"></main>' +
      ' '.repeat(200);
    const sampleManifest = JSON.stringify({
      name: 'Storagi',
      display: 'standalone',
      background_color: '#000000',
    });
    const sampleSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="30"/></svg>';
    const binaryFont = Buffer.from('wOF2-synthetic-font-bytes-0123456789');
    const binaryPng = Buffer.from('\x89PNG\r\n\x1a\nsynthetic-png-bytes');
    const binaryIco = Buffer.from('\x00\x00\x01\x00synthetic-ico-bytes');

    await writeFile(path.join(root, 'index.html'), sampleHtml);
    await writeFile(path.join(root, 'manifest.webmanifest'), sampleManifest);
    await writeFile(path.join(root, 'favicon.svg'), sampleSvg);
    await writeFile(path.join(root, 'icon-192.png'), binaryPng);
    await writeFile(path.join(root, 'favicon.ico'), binaryIco);
    await writeFile(path.join(root, 'assets', 'main.js'), sampleJs);
    await writeFile(path.join(root, 'assets', 'main.css'), sampleCss);
    await writeFile(path.join(root, 'assets', 'font.woff2'), binaryFont);
    await writeFile(path.join(root, 'assets', 'image.png'), binaryPng);
    await writeFile(path.join(root, 'assets', 'index-AbCd1234.js'), sampleJs);
    await writeFile(path.join(root, 'assets', 'style-aB3_cD4e.css'), sampleCss);
    await writeFile(
      path.join(root, 'assets', 'inter-latin-400-C38fXH4l.woff2'),
      binaryFont,
    );

    const manifest = await rawRequest(
      f.config.origin,
      '/manifest.webmanifest',
      {
        headers: { 'accept-encoding': 'br, gzip' },
      },
    );
    assert.equal(manifest.status, 200);
    assert.equal(
      manifest.headers['content-type'],
      'application/manifest+json; charset=utf-8',
    );
    assert.equal(manifest.headers['cache-control'], 'public, max-age=86400');
    assert.equal(manifest.headers['content-encoding'], 'br');
    assert.equal(manifest.headers['vary'], 'Accept-Encoding');
    assert.equal(
      Number(manifest.headers['content-length']),
      manifest.body.length,
    );
    assert.equal(
      brotliDecompressSync(manifest.body).toString('utf8'),
      sampleManifest,
    );

    for (const method of ['GET', 'HEAD']) {
      for (const route of [
        '/',
        '/index.html',
        '/assets/main.js',
        '/assets/main.css',
        '/assets/font.woff2',
        '/assets/image.png',
      ]) {
        const res = await rawRequest(f.config.origin, route, { method });
        assert.equal(res.status, 200, `${method} ${route}`);
        assert.equal(
          res.headers['cache-control'],
          'no-cache',
          `${method} ${route}`,
        );
        assert.match(String(res.headers['etag']), /^"[0-9a-f]{16}"$/);
      }
      for (const route of [
        '/assets/index-AbCd1234.js',
        '/assets/style-aB3_cD4e.css',
        '/assets/inter-latin-400-C38fXH4l.woff2',
      ]) {
        const res = await rawRequest(f.config.origin, route, { method });
        assert.equal(res.status, 200, `${method} ${route}`);
        assert.equal(
          res.headers['cache-control'],
          'public, max-age=31536000, immutable',
          `${method} ${route}`,
        );
        assert.match(String(res.headers['etag']), /^"[0-9a-f]{16}"$/);
      }
    }

    const br = await rawRequest(f.config.origin, '/assets/index-AbCd1234.js', {
      headers: { 'accept-encoding': 'gzip, deflate, br' },
    });
    assert.equal(br.status, 200);
    assert.equal(br.headers['content-encoding'], 'br');
    assert.equal(br.headers['vary'], 'Accept-Encoding');
    assert.equal(Number(br.headers['content-length']), br.body.length);
    assert.match(String(br.headers['etag']), /^"[0-9a-f]{16}-br"$/);
    assert.equal(brotliDecompressSync(br.body).toString('utf8'), sampleJs);

    const brHead = await rawRequest(
      f.config.origin,
      '/assets/index-AbCd1234.js',
      {
        method: 'HEAD',
        headers: { 'accept-encoding': 'gzip, deflate, br' },
      },
    );
    assert.equal(brHead.status, 200);
    assert.equal(brHead.body.length, 0);
    assert.equal(
      brHead.headers['content-encoding'],
      br.headers['content-encoding'],
    );
    assert.equal(
      brHead.headers['content-length'],
      br.headers['content-length'],
    );
    assert.equal(brHead.headers['etag'], br.headers['etag']);
    assert.equal(brHead.headers['cache-control'], br.headers['cache-control']);
    assert.equal(brHead.headers['vary'], br.headers['vary']);
    assert.equal(brHead.headers['content-type'], br.headers['content-type']);

    const gz = await rawRequest(f.config.origin, '/assets/index-AbCd1234.js', {
      headers: { 'accept-encoding': 'gzip, deflate' },
    });
    assert.equal(gz.status, 200);
    assert.equal(gz.headers['content-encoding'], 'gzip');
    assert.equal(gz.headers['vary'], 'Accept-Encoding');
    assert.equal(Number(gz.headers['content-length']), gz.body.length);
    assert.match(String(gz.headers['etag']), /^"[0-9a-f]{16}-gzip"$/);
    assert.equal(gunzipSync(gz.body).toString('utf8'), sampleJs);
    assert.notEqual(gz.headers['etag'], br.headers['etag']);

    const brDisabled = await rawRequest(
      f.config.origin,
      '/assets/index-AbCd1234.js',
      { headers: { 'accept-encoding': 'br;q=0, gzip;q=0.8' } },
    );
    assert.equal(brDisabled.headers['content-encoding'], 'gzip');

    const gzipPreferred = await rawRequest(
      f.config.origin,
      '/assets/index-AbCd1234.js',
      { headers: { 'accept-encoding': 'br;q=0.5, gzip;q=1.0' } },
    );
    assert.equal(gzipPreferred.headers['content-encoding'], 'gzip');

    const identityPreferred = await rawRequest(
      f.config.origin,
      '/assets/index-AbCd1234.js',
      { headers: { 'accept-encoding': 'identity;q=1, gzip;q=0.5' } },
    );
    assert.equal(identityPreferred.headers['content-encoding'], undefined);
    assert.equal(identityPreferred.headers['vary'], 'Accept-Encoding');

    const starPreferred = await rawRequest(
      f.config.origin,
      '/assets/index-AbCd1234.js',
      { headers: { 'accept-encoding': 'br;q=0.5, gzip;q=0.5, *;q=1' } },
    );
    assert.equal(starPreferred.headers['content-encoding'], undefined);
    assert.equal(starPreferred.headers['vary'], 'Accept-Encoding');

    const xGzip = await rawRequest(
      f.config.origin,
      '/assets/index-AbCd1234.js',
      { headers: { 'accept-encoding': 'x-gzip' } },
    );
    assert.equal(xGzip.headers['content-encoding'], 'gzip');

    const trailingDot = await rawRequest(
      f.config.origin,
      '/assets/index-AbCd1234.js',
      { headers: { 'accept-encoding': 'br;q=1., gzip;q=0.5' } },
    );
    assert.equal(trailingDot.headers['content-encoding'], 'br');

    const allDisabled = await rawRequest(
      f.config.origin,
      '/assets/index-AbCd1234.js',
      { headers: { 'accept-encoding': 'br;q=0, gzip;q=0' } },
    );
    assert.equal(allDisabled.headers['content-encoding'], undefined);
    assert.equal(allDisabled.headers['vary'], 'Accept-Encoding');
    assert.equal(allDisabled.body.toString('utf8'), sampleJs);

    const identityRes = await rawRequest(f.config.origin, '/');
    assert.equal(identityRes.headers['content-encoding'], undefined);
    assert.equal(identityRes.headers['vary'], 'Accept-Encoding');
    assert.equal(identityRes.body.toString('utf8'), sampleHtml);

    for (const [route, expected] of [
      ['/assets/inter-latin-400-C38fXH4l.woff2', binaryFont],
      ['/icon-192.png', binaryPng],
      ['/favicon.ico', binaryIco],
    ] as const) {
      const res = await rawRequest(f.config.origin, route, {
        headers: { 'accept-encoding': 'br, gzip' },
      });
      assert.equal(res.status, 200, route);
      assert.equal(res.headers['content-encoding'], undefined, route);
      assert.equal(res.headers['vary'], undefined, route);
      assert.equal(Number(res.headers['content-length']), expected.length);
      assert.deepEqual(res.body, expected);
      const notMod = await rawRequest(f.config.origin, route, {
        headers: {
          'accept-encoding': 'br, gzip',
          'if-none-match': String(res.headers['etag']),
        },
      });
      assert.equal(notMod.status, 304, route);
      assert.equal(notMod.body.length, 0);
      assert.equal(notMod.headers['content-length'], undefined);
      assert.equal(notMod.headers['vary'], undefined);
      assert.equal(notMod.headers['etag'], res.headers['etag']);
      assert.equal(
        notMod.headers['cache-control'],
        res.headers['cache-control'],
      );
    }

    const brEtag = String(br.headers['etag']);
    for (const method of ['GET', 'HEAD']) {
      for (const inm of [
        brEtag,
        `W/${brEtag}`,
        `"other", W/${brEtag}, "third"`,
        '*',
      ]) {
        const res = await rawRequest(
          f.config.origin,
          '/assets/index-AbCd1234.js',
          {
            method,
            headers: {
              'accept-encoding': 'br, gzip',
              'if-none-match': inm,
            },
          },
        );
        assert.equal(res.status, 304, `${method} ${inm}`);
        assert.equal(res.body.length, 0);
        assert.equal(res.headers['content-length'], undefined);
        assert.equal(res.headers['etag'], brEtag);
        assert.equal(
          res.headers['cache-control'],
          'public, max-age=31536000, immutable',
        );
        assert.equal(res.headers['vary'], 'Accept-Encoding');
      }
    }

    const wrongEncodingEtag = await rawRequest(
      f.config.origin,
      '/assets/index-AbCd1234.js',
      {
        headers: {
          'accept-encoding': 'gzip',
          'if-none-match': brEtag,
        },
      },
    );
    assert.equal(wrongEncodingEtag.status, 200);
    assert.equal(wrongEncodingEtag.headers['content-encoding'], 'gzip');

    const updatedHtml = '<!doctype html><title>Updated Storagi</title>';
    await writeFile(path.join(root, 'index.html'), updatedHtml);
    const refreshed = await rawRequest(f.config.origin, '/', {
      headers: { 'if-none-match': String(identityRes.headers['etag']) },
    });
    assert.equal(refreshed.status, 200);
    assert.notEqual(refreshed.headers['etag'], identityRes.headers['etag']);
    assert.equal(refreshed.body.toString('utf8'), updatedHtml);

    await symlink(
      path.join(f.dir, 'data', 'storagi.sqlite'),
      path.join(root, 'favicon-16.png'),
    );
    await mkdir(path.join(root, 'favicon-32.png'));
    for (const method of ['GET', 'HEAD']) {
      for (const route of [
        '/favicon-16.png',
        '/favicon-32.png',
        '/favicon-48.png',
        '/other.png',
        '/favicon.ico/extra',
        '/assets/%2e%2e%2f%2e%2e%2fstoragi.sqlite',
      ]) {
        const res = await rawRequest(f.config.origin, route, {
          method,
          headers: { 'accept-encoding': 'br, gzip' },
        });
        assert.equal(res.status, 404, `${method} ${route}`);
        assert.equal(res.headers['cache-control'], 'no-store', route);
        assert.equal(res.headers['content-encoding'], undefined, route);
      }
    }
    for (const route of ['/favicon.ico', '/manifest.webmanifest']) {
      const badMethod = await rawRequest(f.config.origin, route, {
        method: 'POST',
        headers: { 'accept-encoding': 'br, gzip' },
      });
      assert.equal(badMethod.status, 405, route);
      assert.equal(badMethod.headers['cache-control'], 'no-store', route);
      assert.equal(badMethod.headers['content-encoding'], undefined, route);
    }
    for (const [headers, status] of [
      [{}, 401],
      [f.headers, 200],
    ] as const) {
      for (const route of ['/api/session', '/api/files']) {
        const res = await rawRequest(f.config.origin, route, {
          headers: { ...headers, 'accept-encoding': 'br, gzip' },
        });
        assert.equal(res.status, status, route);
        assert.equal(res.headers['cache-control'], 'no-store', route);
        assert.equal(res.headers['content-encoding'], undefined, route);
      }
    }
    const id = await upload(f, 'private bytes');
    for (const method of ['GET', 'HEAD'])
      for (const [headers, status] of [
        [{}, 401],
        [f.headers, 200],
        [{ ...f.headers, range: 'bytes=1-4' }, 206],
      ] as const) {
        const res = await rawRequest(
          f.config.origin,
          '/api/files/' + id + '/download',
          {
            method,
            headers: { ...headers, 'accept-encoding': 'br, gzip' },
          },
        );
        assert.equal(res.status, status);
        assert.equal(res.headers['cache-control'], 'no-store');
        assert.equal(res.headers['content-encoding'], undefined);
      }
  } finally {
    await f.close();
  }
});
