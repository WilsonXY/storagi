import { defineConfig, type Plugin } from 'vite';
import { stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { json } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import {
  addSamples,
  startSyntheticService,
} from '../../scripts/synthetic-service';

function send(response: ServerResponse, status: number, value: unknown) {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(value));
}

function delayResponse(response: ServerResponse) {
  const end = response.end.bind(response) as (body?: unknown) => ServerResponse;
  response.end = (body?: unknown) => {
    setTimeout(() => end(body), 600);
    return response;
  };
}

async function createPreview(port: number) {
  const start = async () => {
    const service = await startSyntheticService({ attachTo: port });
    await addSamples(service.app.storage);
    return service;
  };
  const initial = () => ({
    offline: false,
    failure: 0,
    resumeAuth: 0,
    uploadRequests: [] as { method: string; path: string; offset?: string }[],
  });
  let controls = initial(),
    running = start();
  const { origin } = await running;

  async function state() {
    const { storage } = (await running).app;
    const sessions = storage.db
      .prepare('SELECT COUNT(*) count FROM sessions')
      .get() as { count: number };
    const partials = await Promise.all(
      storage
        .rows()
        .filter((row) => row.uploadedAt === null)
        .map(async ({ id, size }) => ({
          id,
          size,
          offset: (await stat(path.join(storage.filesDir, id))).size,
        })),
    );
    return {
      authenticated: sessions.count > 0,
      ...storage.usage(),
      partialCount: partials.length,
      partials,
      uploadRequests: controls.uploadRequests,
    };
  }
  async function expireSessions() {
    (await running).app.storage.db.exec('DELETE FROM sessions');
  }
  async function control(
    name: string,
    request: IncomingMessage,
    response: ServerResponse,
  ) {
    const body = (
      Number(request.headers['content-length']) ? await json(request) : {}
    ) as Record<string, never>;
    if (name === 'reset') {
      running = running.then(async (service) => {
        await service.close();
        return start();
      });
      await running;
      controls = initial();
    } else if (name === 'offline') controls.offline = body.offline;
    else if (name === 'failure') controls.failure = body.status;
    else if (name === 'resume-auth') controls.resumeAuth = body.status;
    else if (name === 'expire-session') await expireSessions();
    else if (name === 'quota')
      Object.assign((await running).app.storage, {
        budgetBytes: body.budgetBytes,
      });
    else if (name !== 'state')
      return send(response, 404, { error: 'Unknown test control.' });
    send(response, 200, await state());
  }
  async function handle(
    request: IncomingMessage,
    response: ServerResponse,
    next: () => void,
  ) {
    const url = new URL(origin + (request.url ?? '/')),
      method = request.method ?? 'GET';
    if (request.headers.host !== url.host) {
      response.writeHead(302, { Location: url.href });
      response.end();
      return;
    }
    if (url.pathname.startsWith('/__test/'))
      return control(url.pathname.slice('/__test/'.length), request, response);
    if (!/^\/(api|auth|cli)\//.test(url.pathname)) return next();
    if (controls.offline && url.pathname.startsWith('/api/'))
      return send(response, 503, { error: 'Synthetic host offline.' });
    if (url.pathname.startsWith('/api/uploads')) {
      controls.uploadRequests.push({
        method,
        path: url.pathname,
        offset: request.headers['upload-offset'] as string | undefined,
      });
      if (controls.failure && method !== 'DELETE')
        return send(response, controls.failure, {
          error: 'Synthetic injected upload failure.',
        });
      if (method === 'HEAD' && controls.resumeAuth) {
        if (controls.resumeAuth === 401) await expireSessions();
        else request.headers.origin = 'https://hostile.example';
        controls.resumeAuth = 0;
      }
      if (method === 'PATCH') delayResponse(response);
    }
    (await running).app.server.emit('request', request, response);
  }
  return { handle, close: async () => (await running).close() };
}

const preview: Plugin = {
  name: 'storagi-synthetic-preview',
  apply: 'serve',
  transformIndexHtml: (html) =>
    html.replace(
      '<body>',
      '<body><div class="synthetic-banner">SYNTHETIC PREVIEW · Real service with sample files · No real Google authentication</div>',
    ),
  async configureServer(server) {
    if (server.config.server.host !== '127.0.0.1')
      throw new Error('The demo signs anyone in, so it only runs on loopback.');
    const { handle, close } = await createPreview(server.config.server.port);
    const stop = (_signal: string, number: number) =>
      process.exit(128 + number);
    const signals = ['SIGINT', 'SIGHUP'];
    for (const signal of signals) process.once(signal, stop);
    server.httpServer?.once('close', () => {
      for (const signal of signals) process.off(signal, stop);
      void close();
    });
    server.middlewares.use((request, response, next) => {
      void handle(request, response, next).catch(next);
    });
  },
};

export default defineConfig({
  server: {
    host: '127.0.0.1',
    port: 5174,
    strictPort: true,
    fs: {
      allow: [
        fileURLToPath(new URL('..', import.meta.url)),
        fileURLToPath(new URL('../../server/src/contract.ts', import.meta.url)),
      ],
    },
  },
  plugins: [preview],
});
