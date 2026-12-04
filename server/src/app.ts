import http from 'node:http';
import { Server as TusServer } from '@tus/server';
import { NodeRequest } from 'srvx/node';
import path from 'node:path';
import {
  readdir,
  readFile,
  stat,
  open,
  mkdir,
  realpath,
} from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { spawn } from 'node:child_process';
import { Transfers, FileLocks } from './transfers.js';
import { serveShell, defaultWebDir, defaultReleaseDir } from './static.js';
import { timingSafeEqual } from 'node:crypto';
import type * as oidc from 'openid-client';
import type { Config } from './config.js';
import { Storage, HttpError, type TextRow } from './storage.js';
import { Auth, googleConfig, type Session } from './auth.js';
import { Agents, type Agent } from './agents.js';
export type AppOptions = {
  oidc?: oidc.Configuration;
  now?: () => number;
  freeBytes?: () => number;
  webDir?: string;
  releaseDir?: string;
};
const SESSION = '__Host-storagi-session',
  FLOW = '__Host-storagi-flow',
  PAIRING = ['/api/agent/pairings', '/api/agent/pairings/poll'];
function cookies(header: string | undefined) {
  return Object.fromEntries(
    (header || '').split(';').map((c) => {
      const i = c.indexOf('=');
      return [c.slice(0, i).trim(), c.slice(i + 1)];
    }),
  );
}
function cookie(name: string, value: string, maxAge: number) {
  return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}
function json(res: http.ServerResponse, status: number, value: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}
function textJSON(row: TextRow) {
  return {
    ...row,
    createdAt: new Date(row.createdAt).toISOString(),
    expiresAt: new Date(row.expiresAt).toISOString(),
  };
}
// JSON escaping uses up to six bytes per text byte; the default allows the full text limit even then.
function readJSON(
  req: http.IncomingMessage,
  limit = 512 * 1024,
  what = 'text',
): Promise<unknown> {
  const What = what[0].toUpperCase() + what.slice(1);
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? ''))
    throw new HttpError(415, `Send ${what} as application/json`);
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let length = 0;
    const clear = () => {
      req.off('data', data);
      req.off('end', end);
      req.off('error', fail);
      req.off('aborted', aborted);
    };
    const fail = (error: Error) => {
      clear();
      req.resume();
      reject(error);
    };
    const aborted = () =>
      fail(new HttpError(400, `${What} request interrupted`));
    const data = (chunk: Buffer) => {
      length += chunk.length;
      if (length > limit)
        return fail(new HttpError(413, `${What} request is too large`));
      chunks.push(chunk);
    };
    const end = () => {
      clear();
      try {
        resolve(
          JSON.parse(
            new TextDecoder('utf-8', { fatal: true }).decode(
              Buffer.concat(chunks),
            ),
          ),
        );
      } catch {
        reject(new HttpError(400, `Invalid ${what} JSON`));
      }
    };
    req.on('data', data);
    req.once('end', end);
    req.once('error', fail);
    req.once('aborted', aborted);
  });
}
// Hover previews: ffmpeg re-encodes the stored file (passed as fd 3, so a file deleted meanwhile still reads) into a small copy.
// Only local file input and these demuxers are allowed, so a stored playlist cannot make ffmpeg read anything else.
const previewArgs = {
  image: [
    '-frames:v',
    '1',
    '-vf',
    "scale='min(640,iw)':'min(640,ih)':force_original_aspect_ratio=decrease",
    '-c:v',
    'libwebp',
    '-quality',
    '60',
    '-f',
    'webp',
  ],
  video: [
    '-t',
    '3',
    '-an',
    '-vf',
    "scale='min(480,iw)':'min(480,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-crf',
    '30',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    'frag_keyframe+empty_moov',
    '-f',
    'mp4',
  ],
};
// ponytail: one global cap; two leaves room for a cancelled hover whose ffmpeg is still being killed.
let transcoding = 0;
function preview(
  fd: number,
  kind: 'image' | 'video',
  res: http.ServerResponse,
) {
  return new Promise<Buffer>((resolve, reject) => {
    if (transcoding >= 2) throw new HttpError(503, 'Too many previews');
    transcoding++;
    let released = false;
    const release = () => {
      if (!released) transcoding--;
      released = true;
    };
    const child = spawn(
      'ffmpeg',
      [
        ...['-v', 'error', '-nostdin', '-protocol_whitelist', 'file'],
        '-format_whitelist',
        'png_pipe,jpeg_pipe,webp_pipe,gif,bmp_pipe,ico,mov,mp4,m4a,3gp,3g2,mj2,matroska,webm',
        ...['-i', '/proc/self/fd/3', ...previewArgs[kind], '-'],
      ],
      {
        stdio: ['ignore', 'pipe', 'ignore', fd],
        timeout: 20000,
        killSignal: 'SIGKILL',
      },
    );
    const chunks: Buffer[] = [],
      cap = 8 * 1024 * 1024,
      stop = () => child.kill('SIGKILL');
    let size = 0;
    res.once('close', stop);
    if (res.destroyed) stop();
    child.stdout!.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
      if ((size += chunk.length) > cap) stop();
    });
    child.once('error', () => {
      release();
      reject(new HttpError(503, 'Previews unavailable'));
    });
    child.once('close', (code) => {
      release();
      res.off('close', stop);
      if (code === 0 && size > 0 && size <= cap) resolve(Buffer.concat(chunks));
      else reject(new HttpError(422, 'No preview for this file'));
    });
  });
}
// The scope an agent token needs for a route; undefined means agents may never use it.
function agentScope(method: string, pathname: string) {
  if (method === 'GET' && pathname === '/api/files') return 'files:read';
  if (
    method === 'GET' &&
    /^\/api\/files\/[a-f0-9-]{36}\/download$/.test(pathname)
  )
    return 'files:read';
  if (
    ['POST', 'PATCH', 'HEAD', 'OPTIONS'].includes(method) &&
    /^\/api\/uploads(?:\/[a-f0-9-]{36})?$/.test(pathname)
  )
    return 'files:write';
  if (pathname === '/api/texts')
    return method === 'GET'
      ? 'text:read'
      : method === 'POST'
        ? 'text:write'
        : undefined;
}
function equal(a: string, b: string) {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export async function createApp(config: Config, options: AppOptions = {}) {
  const webDir = options.webDir ?? defaultWebDir,
    releaseDir = options.releaseDir ?? defaultReleaseDir;
  // The release tag without its v; a development checkout has no BUILD_MANIFEST and no version.
  const version =
    /^TAG=v([^\r\n]+)$/m.exec(
      await readFile(path.join(releaseDir, 'BUILD_MANIFEST'), 'utf8').catch(
        (error) => {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
          return '';
        },
      ),
    )?.[1] ?? null;
  await mkdir(config.dataDir, { recursive: true, mode: 0o700 });
  const dataPath = await realpath(config.dataDir);
  const webPath = await realpath(webDir).catch((error) => {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return path.resolve(webDir);
  });
  if (
    dataPath === webPath ||
    dataPath.startsWith(webPath + path.sep) ||
    webPath.startsWith(dataPath + path.sep)
  )
    throw new Error('DATA_DIR and public web directory must be separate');
  const storage = new Storage(
    config.dataDir,
    config.budgetBytes,
    config.diskReserveBytes,
    options.now,
    options.freeBytes,
  );
  let auth: Auth;
  try {
    auth = new Auth(
      storage,
      config.origin,
      config.ownerSub,
      options.oidc ??
        (await googleConfig(config.clientId, config.clientSecret)),
    );
  } catch (error) {
    storage.close();
    throw error;
  }
  const agents = new Agents(storage),
    transfers = new Transfers(storage),
    locks = new FileLocks();
  // Re-checks credentials after a wait: the agent for a bearer token, null for the owner's session.
  function principal(
    cookie: string | null | undefined,
    authorization: string | null | undefined,
  ): Agent | null {
    if (authorization != null) {
      const agent = agents.verify(authorization);
      if (!agent) throw new HttpError(401, 'Agent token is invalid or expired');
      return agent;
    }
    if (!auth.session(cookies(cookie ?? '')[SESSION] || ''))
      throw new HttpError(401, 'Authentication required');
    return null;
  }
  function checkFile(id: string) {
    const row = storage.get(id);
    if (!row) throw new HttpError(404, 'Not found');
    if (row.expiresAt <= storage.now())
      throw new HttpError(410, 'File expired');
  }

  const tus = new TusServer({
    path: '/api/uploads',
    datastore: transfers,
    relativeLocation: true,
    allowedOrigins: [],
    maxSize: config.budgetBytes,
    namingFunction: () => crypto.randomUUID(),
    locker: (req) => ({
      newLock: (id) => {
        const lock = locks.newLock(id);
        return {
          async lock(signal, release) {
            await lock.lock(signal, release);
            try {
              principal(
                req.headers.get('cookie'),
                req.headers.get('authorization'),
              );
              if (req.method !== 'POST') checkFile(id);
            } catch (error) {
              await lock.unlock();
              throw error;
            }
          },
          unlock: () => lock.unlock(),
        };
      },
    }),
    // Only the server sets `source`: the agent's name, or nothing for the owner.
    onUploadCreate: async (req, upload) => {
      const { source: _client, ...metadata } = upload.metadata ?? {};
      const agent = principal(
        req.headers.get('cookie'),
        req.headers.get('authorization'),
      );
      return {
        metadata: agent ? { ...metadata, source: agent.name } : metadata,
      };
    },
    onResponseError: (_req, error) => ({
      status_code:
        error instanceof HttpError
          ? error.status
          : 'status_code' in error
            ? error.status_code
            : 500,
      body: JSON.stringify({
        error:
          error instanceof HttpError ? error.message : 'Upload request failed',
      }),
    }),
  });
  async function recover() {
    for (const row of storage.rows()) {
      if (!storage.db.prepare('SELECT 1 FROM tus WHERE id=?').get(row.id)) {
        await transfers.remove(row.id);
        continue;
      }
      let info;
      try {
        info = await stat(path.join(storage.filesDir, row.id));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        storage.forget(row.id);
        continue;
      }
      if (row.expiresAt <= storage.now() || info.size > row.size) {
        await transfers.remove(row.id);
        continue;
      }
      if (row.uploadedAt === null && info.size === row.size) {
        const file = await open(path.join(storage.filesDir, row.id), 'r');
        try {
          await file.sync();
        } finally {
          await file.close();
        }
        storage.complete(row.id, Math.min(info.mtimeMs, storage.now()));
      }
    }
    for (const id of await readdir(storage.filesDir))
      if (!storage.get(id)) await transfers.remove(id);
  }
  try {
    await recover();
  } catch (error) {
    storage.close();
    throw error;
  }
  let cleaning: Promise<void> | undefined;
  function cleanup(): Promise<void> {
    if (cleaning) return cleaning;
    cleaning = (async () => {
      auth.prune();
      agents.prune();
      storage.pruneTexts();
      let failure: { error: unknown } | undefined;
      for (const row of storage.rows())
        if (row.expiresAt <= storage.now()) {
          try {
            await locks.with(row.id, async () => {
              const current = storage.get(row.id);
              if (current && current.expiresAt <= storage.now())
                await transfers.remove(row.id);
            });
          } catch (error) {
            failure ??= { error };
          }
        }
      if (failure) throw failure.error;
    })().finally(() => {
      cleaning = undefined;
    });
    return cleaning;
  }
  const timer = setInterval(() => {
    void cleanup().catch(() => {
      console.error('Storage cleanup failed; reserved capacity retained');
    });
  }, 60000);
  timer.unref();
  async function handle(req: http.IncomingMessage, res: http.ServerResponse) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data: https://lh3.googleusercontent.com; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    );
    const url = new URL(req.url || '/', config.origin),
      method = req.method || 'GET',
      c = cookies(req.headers.cookie);
    if (req.headers.host !== new URL(config.origin).host)
      throw new HttpError(400, 'Invalid host');
    if (url.pathname === '/auth/login' && method === 'GET') {
      if (auth.session(c[SESSION] || '')) {
        res.writeHead(302, { Location: '/' });
        res.end();
        return;
      }
      const flow = await auth.begin();
      res.setHeader('Set-Cookie', cookie(FLOW, flow.token, 600));
      res.writeHead(302, { Location: flow.url });
      res.end();
      return;
    }
    if (url.pathname === '/auth/callback' && method === 'GET') {
      try {
        const result = await auth.callback(c[FLOW] || '', url);
        if (c[SESSION]) auth.revoke(c[SESSION]);
        res.setHeader('Set-Cookie', [
          cookie(FLOW, '', 0),
          cookie(SESSION, result.token, 7 * 86400),
        ]);
        res.writeHead(302, { Location: '/' });
        res.end();
      } catch (error) {
        res.setHeader('Set-Cookie', cookie(FLOW, '', 0));
        throw new HttpError(
          error instanceof HttpError ? error.status : 401,
          'Login failed; try again',
        );
      }
      return;
    }
    const crossSite =
      (req.headers.origin && req.headers.origin !== config.origin) ||
      req.headers['sec-fetch-site'] === 'cross-site';
    // The shelf's own CLI package, public: `npm install -g <origin>/cli/storagi.tgz`.
    if (url.pathname === '/cli/storagi.tgz') {
      if (crossSite) throw new HttpError(403, 'Same-origin requests required');
      if (!['GET', 'HEAD'].includes(method))
        throw new HttpError(405, 'Method not allowed');
      const file = await open(
        path.join(releaseDir, 'cli', 'storagi.tgz'),
        'r',
      ).catch((error) => {
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== 'ENOENT' && code !== 'ENOTDIR') throw error;
        throw new HttpError(404, 'Not found');
      });
      try {
        const info = await file.stat();
        if (!info.isFile()) throw new HttpError(404, 'Not found');
        res.writeHead(200, {
          'Content-Type': 'application/gzip',
          'Content-Length': info.size,
          'Cache-Control': 'no-cache',
        });
        if (method === 'HEAD') res.end();
        else await pipeline(file.createReadStream({ autoClose: false }), res);
      } finally {
        await file.close();
      }
      return;
    }
    if (url.pathname.startsWith('/api') || url.pathname.startsWith('/auth')) {
      const authorization = req.headers.authorization;
      // Lets an agent's CLI notice that the shelf serves a different version of it.
      if (
        version &&
        (authorization !== undefined ||
          (method === 'POST' && PAIRING.includes(url.pathname)))
      )
        res.setHeader('Storagi-Version', version);
      if (crossSite) throw new HttpError(403, 'Same-origin requests required');
      if (authorization !== undefined && c[SESSION] !== undefined)
        throw new HttpError(
          400,
          'Send a session cookie or an agent token, not both',
        );
      if (method === 'POST' && PAIRING.includes(url.pathname)) {
        if (c[SESSION] !== undefined)
          throw new HttpError(400, 'Agent pairing does not use a session');
        if (authorization !== undefined)
          throw new HttpError(403, 'Agent tokens cannot use this route');
        const body = await readJSON(req, 4096, 'pairing');
        if (url.pathname === '/api/agent/pairings')
          json(res, 201, agents.start(body));
        else {
          const agent = agents.poll(body);
          if (agent) json(res, 200, { agent });
          else json(res, 202, { status: 'pending' });
        }
        return;
      }
      let session: Session | undefined;
      if (authorization !== undefined) {
        // Bearer requests need no CSRF token (browsers never attach one) but only reach scoped routes.
        const agent = principal(undefined, authorization)!,
          scope = agentScope(method, url.pathname);
        if (!scope || !agent.scopes.includes(scope))
          throw new HttpError(403, 'Agent tokens cannot use this route');
      } else {
        session = auth.session(c[SESSION] || '');
        if (!session) throw new HttpError(401, 'Authentication required');
        if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
          const csrf = req.headers['x-csrf-token'];
          if (
            typeof csrf !== 'string' ||
            !equal(csrf, session.csrf) ||
            req.headers.origin !== config.origin
          )
            throw new HttpError(403, 'CSRF validation failed');
        }
      }
      if (url.pathname === '/api/session' && method === 'GET') {
        json(res, 200, {
          authenticated: true,
          csrfToken: session!.csrf,
          retentionDays: storage.retentionDays(),
          ...auth.profile(),
        });
        return;
      }
      if (url.pathname === '/auth/logout' && method === 'POST') {
        auth.revoke(c[SESSION]);
        res.setHeader('Set-Cookie', cookie(SESSION, '', 0));
        res.writeHead(204);
        res.end();
        return;
      }
      if (url.pathname === '/api/settings' && method === 'PUT') {
        let text = '';
        for await (const chunk of req) {
          text += chunk.toString();
          if (Buffer.byteLength(text) > 1024)
            throw new HttpError(413, 'Settings body is too large');
        }
        let body;
        try {
          body = JSON.parse(text);
        } catch {
          throw new HttpError(400, 'Invalid settings JSON');
        }
        if (!body || typeof body !== 'object' || Array.isArray(body))
          throw new HttpError(400, 'Settings object required');
        if (!auth.session(c[SESSION] || ''))
          throw new HttpError(401, 'Authentication required');
        const result = storage.saveRetention(
          body.retentionDays,
          body.confirmDeletes,
        );
        if ('deleteCount' in result)
          json(res, 409, {
            error: 'Confirm permanent deletion before saving',
            deleteCount: result.deleteCount,
          });
        else json(res, 200, result);
        return;
      }
      if (
        method === 'POST' &&
        ['/api/agent/pairings/lookup', '/api/agent/pairings/approve'].includes(
          url.pathname,
        )
      ) {
        const body = await readJSON(req, 4096, 'pairing');
        if (!auth.session(c[SESSION] || ''))
          throw new HttpError(401, 'Authentication required');
        json(
          res,
          200,
          url.pathname.endsWith('/lookup')
            ? agents.lookup(body)
            : agents.approve(body),
        );
        return;
      }
      if (url.pathname === '/api/agents' && method === 'GET') {
        json(res, 200, { agents: agents.list() });
        return;
      }
      const agentMatch = /^\/api\/agents\/([a-f0-9-]{36})$/.exec(url.pathname);
      if (agentMatch && method === 'DELETE') {
        agents.disconnect(agentMatch[1]);
        res.writeHead(204);
        res.end();
        return;
      }
      if (url.pathname === '/api/files' && method === 'GET') {
        const q = (url.searchParams.get('q') || '').toLocaleLowerCase();
        const files = storage
          .rows()
          .filter(
            (r) =>
              r.uploadedAt !== null &&
              r.expiresAt > storage.now() &&
              r.name.toLocaleLowerCase().includes(q),
          )
          .sort(
            (a, b) => b.uploadedAt! - a.uploadedAt! || b.id.localeCompare(a.id),
          )
          .map((r) => ({
            id: r.id,
            name: r.name,
            size: r.size,
            uploadedAt: new Date(r.uploadedAt!).toISOString(),
            expiresAt: new Date(r.expiresAt).toISOString(),
            source: r.source,
          }));
        json(res, 200, {
          files,
          textCount: storage.textCount(),
          retentionDays: storage.retentionDays(),
          ...storage.usage(),
        });
        return;
      }
      if (url.pathname === '/api/texts') {
        if (method === 'GET') {
          const etag = storage.textsEtag();
          res.setHeader('ETag', etag);
          if (req.headers['if-none-match'] === etag) {
            res.writeHead(304);
            res.end();
          } else json(res, 200, { texts: storage.texts().map(textJSON) });
        } else if (method === 'POST') {
          const body = await readJSON(req);
          if (!body || typeof body !== 'object' || Array.isArray(body))
            throw new HttpError(400, 'Send an object containing text');
          const agent = principal(req.headers.cookie, authorization);
          json(
            res,
            201,
            textJSON(
              storage.addText(
                (body as { text?: unknown }).text,
                agent?.name ?? null,
              ),
            ),
          );
        } else throw new HttpError(405, 'Method not allowed');
        return;
      }
      const textMatch = /^\/api\/texts\/([a-f0-9-]{36})$/.exec(url.pathname);
      if (textMatch) {
        if (method !== 'DELETE') throw new HttpError(405, 'Method not allowed');
        storage.deleteText(textMatch[1]);
        res.writeHead(204);
        res.end();
        return;
      }
      const uploadMatch = /^\/api\/uploads(?:\/([a-f0-9-]{36}))?$/.exec(
        url.pathname,
      );
      const fileMatch =
        /^\/api\/files\/([a-f0-9-]{36})(\/download|\/preview)?$/.exec(
          url.pathname,
        );
      if (uploadMatch || fileMatch) {
        const id = uploadMatch?.[1] ?? fileMatch?.[1];
        if (uploadMatch) {
          if (id) checkFile(id);
          if (
            !['POST', 'PATCH', 'HEAD', 'DELETE', 'OPTIONS'].includes(method) ||
            (method === 'POST' && id) ||
            (!id && !['POST', 'OPTIONS'].includes(method))
          )
            throw new HttpError(405, 'Method not allowed');
          if (
            req.headers['upload-defer-length'] !== undefined ||
            req.headers['upload-concat'] !== undefined
          )
            throw new HttpError(
              400,
              'Deferred lengths and concatenation are not supported',
            );
          if (
            method === 'POST' &&
            (!/^\d+$/.test(String(req.headers['upload-length'] ?? '')) ||
              !Number.isSafeInteger(Number(req.headers['upload-length'])))
          )
            throw new HttpError(
              400,
              'Known nonnegative Upload-Length required',
            );
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          const response = await tus.handleWeb(new NodeRequest({ req, res }));
          if (response.status >= 400) {
            let message = 'Upload request failed';
            try {
              const body = JSON.parse(await response.text());
              if (typeof body.error === 'string') message = body.error;
            } catch {}
            throw new HttpError(response.status, message);
          }
          if (res.destroyed) {
            await response.body?.cancel();
            return;
          }
          const body = Buffer.from(await response.arrayBuffer());
          res.writeHead(response.status, Object.fromEntries(response.headers));
          res.end(body);
          return;
        }
        const send = await locks.with(id!, async () => {
          principal(req.headers.cookie, authorization);
          checkFile(id!);
          if (method === 'DELETE' && !fileMatch![2]) {
            await transfers.remove(id!);
            res.writeHead(204);
            res.end();
            return;
          }
          if (method === 'GET' && fileMatch![2] === '/preview') {
            const row = storage.get(id!)!,
              kind = /\.(png|jpe?g|gif|webp|avif|bmp|ico)$/i.test(row.name)
                ? 'image'
                : /\.(mp4|m4v|webm|mov)$/i.test(row.name)
                  ? 'video'
                  : undefined;
            if (row.uploadedAt === null || !kind)
              throw new HttpError(404, 'Not found');
            const file = await open(path.join(storage.filesDir, id!), 'r'),
              release = storage.pin(id!);
            return async () => {
              let body;
              try {
                body = await preview(file.fd, kind, res);
              } finally {
                await file.close();
                release();
              }
              res.writeHead(200, {
                'Content-Type': kind === 'image' ? 'image/webp' : 'video/mp4',
                'Content-Length': body.length,
              });
              res.end(body);
            };
          }
          if (
            ['GET', 'HEAD'].includes(method) &&
            fileMatch![2] === '/download'
          ) {
            const row = storage.get(id!)!;
            if (row.uploadedAt === null) throw new HttpError(404, 'Not found');
            const etag = `"${row.id}"`,
              modified = new Date(row.uploadedAt!).toUTCString();
            res.setHeader('ETag', etag);
            res.setHeader('Last-Modified', modified);
            let start = 0,
              end = row.size - 1,
              status = 200;
            const ifRange = req.headers['if-range'];
            if (
              req.headers.range &&
              (!ifRange || ifRange === etag || ifRange === modified)
            ) {
              const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
              if (!range || (!range[1] && !range[2])) {
                res.setHeader('Content-Range', `bytes */${row.size}`);
                throw new HttpError(416, 'Invalid range');
              }
              start = range[1]
                ? Number(range[1])
                : Math.max(0, row.size - Number(range[2]));
              end = range[1]
                ? range[2]
                  ? Math.min(Number(range[2]), row.size - 1)
                  : row.size - 1
                : row.size - 1;
              if (
                !Number.isSafeInteger(start) ||
                !Number.isSafeInteger(end) ||
                start > end ||
                start >= row.size
              ) {
                res.setHeader('Content-Range', `bytes */${row.size}`);
                throw new HttpError(416, 'Invalid range');
              }
              status = 206;
              res.setHeader(
                'Content-Range',
                `bytes ${start}-${end}/${row.size}`,
              );
            }
            res.setHeader('Content-Type', 'application/octet-stream');
            res.setHeader('Accept-Ranges', 'bytes');
            res.setHeader('Content-Length', Math.max(0, end - start + 1));
            res.setHeader(
              'Content-Disposition',
              `attachment; filename="download"; filename*=UTF-8''${encodeURIComponent(row.name).replace(/['()*]/g, (ch) => '%' + ch.charCodeAt(0).toString(16))}`,
            );
            if (method === 'HEAD' || row.size === 0) {
              res.writeHead(status);
              res.end();
              return;
            }
            const file = await open(path.join(storage.filesDir, id!), 'r'),
              release = storage.pin(id!);
            // Linux retains the immutable inode after unlink; the pin keeps its quota charged.
            return async () => {
              try {
                res.setTimeout(30000, () => res.destroy());
                res.writeHead(status);
                await pipeline(
                  file.createReadStream({ start, end, autoClose: false }),
                  res,
                );
              } finally {
                await file.close();
                release();
              }
            };
          }
          throw new HttpError(405, 'Method not allowed');
        });
        if (send) await send();
        return;
      }
      throw new HttpError(404, 'Not found');
    }
    await serveShell(req, res, url.pathname, webDir);
  }
  const server = http.createServer((req, res) => {
    void handle(req, res).catch((error) => {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (error?.status === 401 && req.headers.authorization !== undefined)
        res.setHeader('WWW-Authenticate', 'Bearer');
      json(res, error instanceof HttpError ? error.status : 500, {
        error: error instanceof HttpError ? error.message : 'Request failed',
      });
    });
  });
  server.requestTimeout = 15 * 60000;
  async function close() {
    clearInterval(timer);
    if (server.listening)
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    try {
      await cleaning;
    } finally {
      storage.close();
    }
  }
  return { server, storage, auth, close, cleanup };
}
