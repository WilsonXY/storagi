import http from 'node:http';
import { Server as TusServer } from '@tus/server';
import { NodeRequest } from 'srvx/node';
import path from 'node:path';
import { readFile, open, mkdir, realpath } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { spawn } from 'node:child_process';
import { Transfers, FileLocks, TRANSFER_HIGH_WATER_MARK } from './transfers.js';
import { serveShell, defaultWebDir, defaultReleaseDir } from './static.js';
import { timingSafeEqual } from 'node:crypto';
import type * as oidc from 'openid-client';
import type { Config } from './config.js';
import { Storage, HttpError, type TextRow } from './storage.js';
import { Auth, googleConfig, type Session } from './auth.js';
import { Agents, type Agent } from './agents.js';
import {
  SCOPES,
  previewKind,
  type AgentListing,
  type FileListing,
  type FilesDeleted,
  type PairingApproved,
  type Scope,
  type SessionInfo,
  type TextItem,
  type TextListing,
} from './contract.js';
import { shelfLifecycle } from './shelf.js';
import { DirectTransfers } from './direct.js';
export type AppOptions = {
  oidc?: oidc.Configuration;
  now?: () => number;
  freeBytes?: () => number;
  webDir?: string;
  releaseDir?: string;
  schedule?: (task: () => void, ms: number) => () => void;
};
function every(task: () => void, ms: number) {
  const timer = setInterval(task, ms);
  timer.unref();
  return () => clearInterval(timer);
}
const SESSION = '__Host-storagi-session',
  FLOW = '__Host-storagi-flow';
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
function textJSON(row: TextRow): TextItem {
  return {
    ...row,
    createdAt: new Date(row.createdAt).toISOString(),
    expiresAt: new Date(row.expiresAt).toISOString(),
  };
}
function readJSON(
  req: http.IncomingMessage,
  limit: number,
  what: string,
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
function preview(
  slots: { used: number },
  fd: number,
  kind: 'image' | 'video',
  res: http.ServerResponse,
) {
  return new Promise<Buffer>((resolve, reject) => {
    if (slots.used >= 2) throw new HttpError(503, 'Too many previews');
    let released = false;
    const release = () => {
      if (!released) slots.used--;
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
    slots.used++;
    const chunks: Buffer[] = [],
      cap = 8 * 1024 * 1024,
      stop = () => child.kill('SIGKILL');
    let size = 0;
    res.once('close', stop);
    if (res.destroyed) stop();
    child.stdout?.on('data', (chunk: Buffer) => {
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
type Access = 'public' | 'anonymous' | 'owner' | Scope;
type Call = {
  req: http.IncomingMessage;
  res: http.ServerResponse;
  url: URL;
  method: string;
  match: string[];
  c: Record<string, string>;
  session: Session | undefined;
  limit: number;
  recheck: () => Agent | null;
};
export type Route = {
  method: string[] | '*';
  path: string | RegExp;
  access: Access;
  crossSite?: true;
  limit?: number;
  handle: (call: Call) => unknown;
};
export function findRoute(routes: Route[], method: string, pathname: string) {
  for (const route of routes) {
    const match =
      typeof route.path === 'string'
        ? route.path === pathname
          ? [pathname]
          : null
        : route.path.exec(pathname);
    if (match && (route.method === '*' || route.method.includes(method)))
      return { route, match };
  }
}
const ID = '([a-f0-9-]{36})';
const DELETES_AT_ONCE = 6;
function equal(a: string, b: string) {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export async function createApp(config: Config, options: AppOptions = {}) {
  const webDir = options.webDir ?? defaultWebDir,
    releaseDir = options.releaseDir ?? defaultReleaseDir;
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
    locks = new FileLocks(),
    previewSlots = { used: 0 },
    direct = new DirectTransfers(config.origin, storage, transfers, locks);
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
    if (storage.expired(row)) throw new HttpError(410, 'File expired');
  }
  function listFiles(q = ''): FileListing {
    const query = q.toLocaleLowerCase();
    const files = storage
      .rows()
      .filter(
        (r) =>
          r.uploadedAt !== null &&
          !storage.expired(r) &&
          r.name.toLocaleLowerCase().includes(query),
      )
      .sort((a, b) => b.uploadedAt! - a.uploadedAt! || b.id.localeCompare(a.id))
      .map((r) => ({
        id: r.id,
        name: r.name,
        size: r.size,
        uploadedAt: new Date(r.uploadedAt!).toISOString(),
        expiresAt: new Date(r.expiresAt).toISOString(),
        source: r.source,
      }));
    return {
      files,
      textCount: storage.textCount(),
      retentionDays: storage.retentionDays(),
      ...storage.usage(),
    };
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
  const shelf = shelfLifecycle(storage, transfers, locks, () => {
    auth.prune();
    agents.prune();
  });
  try {
    await shelf.recover();
  } catch (error) {
    storage.close();
    throw error;
  }
  const cleanup = shelf.cleanup;
  const stopCleanup = (options.schedule ?? every)(() => {
    void cleanup().catch(() => {
      console.error('Storage cleanup failed; reserved capacity retained');
    });
  }, 60000);
  const notAllowed = () => {
    throw new HttpError(405, 'Method not allowed');
  };
  async function cliPackage({ res, method }: Call) {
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
  }
  async function upload({ req, res, method, match }: Call) {
    const id = match[1];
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
      throw new HttpError(400, 'Known nonnegative Upload-Length required');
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
  }
  async function stored({ req, res, method, match, recheck }: Call) {
    const id = match[1],
      suffix = match[2];
    const send = await locks.with(id, async () => {
      recheck();
      checkFile(id);
      if (method === 'DELETE' && !suffix) {
        await transfers.remove(id);
        res.writeHead(204);
        res.end();
        return;
      }
      if (method === 'GET' && suffix === '/preview') {
        const row = storage.get(id)!,
          kind = previewKind(row.name);
        if (row.uploadedAt === null || (kind !== 'image' && kind !== 'video'))
          throw new HttpError(404, 'Not found');
        const file = await open(path.join(storage.filesDir, id), 'r'),
          release = storage.pin(id);
        return async () => {
          let body;
          try {
            body = await preview(previewSlots, file.fd, kind, res);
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
      if (['GET', 'HEAD'].includes(method) && suffix === '/download') {
        const row = storage.get(id)!;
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
          res.setHeader('Content-Range', `bytes ${start}-${end}/${row.size}`);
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
        const file = await open(path.join(storage.filesDir, id), 'r'),
          release = storage.pin(id);
        return async () => {
          try {
            res.setTimeout(30000, () => res.destroy());
            res.writeHead(status);
            await pipeline(
              file.createReadStream({
                start,
                end,
                autoClose: false,
                highWaterMark: TRANSFER_HIGH_WATER_MARK,
              }),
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
  }
  async function deleteFiles({ req, res, limit, recheck }: Call) {
    const body = await readJSON(req, limit, 'file delete'),
      ids = (body as { ids?: unknown } | null)?.ids;
    if (
      !Array.isArray(ids) ||
      !ids.every((id) => typeof id === 'string' && FILE_ID.test(id))
    )
      throw new HttpError(400, 'Send an object containing file ids');
    recheck();
    const waiting = new Set<string>(ids).values(),
      failed: string[] = [];
    await Promise.all(
      Array.from({ length: DELETES_AT_ONCE }, async () => {
        for (const id of waiting)
          try {
            await locks.with(id, async () => {
              recheck();
              if (storage.get(id)) await transfers.remove(id);
            });
          } catch {
            failed.push(id);
          }
      }),
    );
    json(res, 200, { failed } satisfies FilesDeleted);
  }
  const FILE_ID = new RegExp(`^${ID}$`),
    UPLOAD = new RegExp(`^/api/uploads(?:/${ID})?$`),
    TEXT = new RegExp(`^/api/texts/${ID}$`);
  const routes: Route[] = [
    {
      method: ['GET'],
      path: '/auth/login',
      access: 'public',
      crossSite: true,
      handle: async ({ res, c }) => {
        if (auth.session(c[SESSION] || '')) {
          res.writeHead(302, { Location: '/' });
          res.end();
          return;
        }
        const flow = await auth.begin();
        res.setHeader('Set-Cookie', cookie(FLOW, flow.token, 600));
        res.writeHead(302, { Location: flow.url });
        res.end();
      },
    },
    {
      method: ['GET'],
      path: '/auth/callback',
      access: 'public',
      crossSite: true,
      handle: async ({ res, url, c }) => {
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
      },
    },
    {
      method: ['GET', 'HEAD'],
      path: '/cli/storagi.tgz',
      access: 'public',
      handle: cliPackage,
    },
    {
      method: '*',
      path: '/cli/storagi.tgz',
      access: 'public',
      handle: notAllowed,
    },
    {
      method: ['POST'],
      path: '/api/agent/pairings',
      access: 'anonymous',
      limit: 4096,
      handle: async ({ req, res, limit }) =>
        json(res, 201, agents.start(await readJSON(req, limit, 'pairing'))),
    },
    {
      method: ['POST'],
      path: '/api/agent/pairings/poll',
      access: 'anonymous',
      limit: 4096,
      handle: async ({ req, res, limit }) => {
        const agent = agents.poll(await readJSON(req, limit, 'pairing'));
        if (agent) json(res, 200, { agent } satisfies PairingApproved);
        else json(res, 202, { status: 'pending' });
      },
    },
    {
      method: ['GET'],
      path: '/api/session',
      access: 'owner',
      handle: ({ res, session }) => {
        const shelfListing = listFiles('');
        json(res, 200, {
          authenticated: true,
          csrfToken: session!.csrf,
          retentionDays: shelfListing.retentionDays,
          ...auth.profile(),
          shelf: shelfListing,
        } satisfies SessionInfo);
      },
    },
    {
      method: ['POST'],
      path: '/auth/logout',
      access: 'owner',
      handle: ({ res, c }) => {
        auth.revoke(c[SESSION]);
        res.setHeader('Set-Cookie', cookie(SESSION, '', 0));
        res.writeHead(204);
        res.end();
      },
    },
    {
      method: ['PUT'],
      path: '/api/settings',
      access: 'owner',
      limit: 1024,
      handle: async ({ req, res, limit, recheck }) => {
        let text = '';
        for await (const chunk of req) {
          text += chunk.toString();
          if (Buffer.byteLength(text) > limit)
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
        recheck();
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
      },
    },
    {
      method: ['POST'],
      path: /^\/api\/agent\/pairings\/(lookup|approve)$/,
      access: 'owner',
      limit: 4096,
      handle: async ({ req, res, match, limit, recheck }) => {
        const body = await readJSON(req, limit, 'pairing');
        recheck();
        json(
          res,
          200,
          match[1] === 'lookup' ? agents.lookup(body) : agents.approve(body),
        );
      },
    },
    {
      method: ['GET'],
      path: '/api/agents',
      access: 'owner',
      handle: ({ res }) =>
        json(res, 200, { agents: agents.list() } satisfies AgentListing),
    },
    {
      method: ['DELETE'],
      path: new RegExp(`^/api/agents/${ID}$`),
      access: 'owner',
      handle: ({ res, match }) => {
        agents.disconnect(match[1]);
        res.writeHead(204);
        res.end();
      },
    },
    {
      method: ['POST'],
      path: '/api/direct/offer',
      access: 'owner',
      limit: 64 * 1024,
      handle: async ({ req, res, c, limit, recheck }) => {
        const body = await readJSON(req, limit, 'direct offer');
        if (
          !body ||
          typeof body !== 'object' ||
          Array.isArray(body) ||
          typeof (body as { sdp?: unknown }).sdp !== 'string' ||
          !(body as { sdp: string }).sdp.trim()
        )
          throw new HttpError(400, 'Valid SDP offer required');
        recheck();
        const sessionToken = c[SESSION] || '';
        const sdp = await direct.accept((body as { sdp: string }).sdp, () =>
          Boolean(auth.session(sessionToken)),
        );
        json(res, 200, { sdp });
      },
    },
    {
      method: ['GET'],
      path: '/api/files',
      access: 'files:read',
      handle: ({ res, url }) =>
        json(res, 200, listFiles(url.searchParams.get('q') || '')),
    },
    {
      method: ['POST'],
      path: '/api/files/delete',
      access: 'owner',
      limit: 64 * 1024,
      handle: deleteFiles,
    },
    {
      method: ['GET'],
      path: '/api/texts',
      access: 'text:read',
      handle: ({ req, res }) => {
        const etag = storage.textsEtag();
        res.setHeader('ETag', etag);
        if (req.headers['if-none-match'] === etag) {
          res.writeHead(304);
          res.end();
        } else
          json(res, 200, {
            texts: storage.texts().map(textJSON),
          } satisfies TextListing);
      },
    },
    {
      method: ['POST'],
      path: '/api/texts',
      access: 'text:write',
      limit: 512 * 1024,
      handle: async ({ req, res, limit, recheck }) => {
        const body = await readJSON(req, limit, 'text');
        if (!body || typeof body !== 'object' || Array.isArray(body))
          throw new HttpError(400, 'Send an object containing text');
        const agent = recheck();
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
      },
    },
    { method: '*', path: '/api/texts', access: 'owner', handle: notAllowed },
    {
      method: ['DELETE'],
      path: TEXT,
      access: 'owner',
      handle: ({ res, match }) => {
        storage.deleteText(match[1]);
        res.writeHead(204);
        res.end();
      },
    },
    { method: '*', path: TEXT, access: 'owner', handle: notAllowed },
    {
      method: ['POST', 'PATCH', 'HEAD', 'OPTIONS'],
      path: UPLOAD,
      access: 'files:write',
      handle: upload,
    },
    { method: '*', path: UPLOAD, access: 'owner', handle: upload },
    {
      method: ['GET'],
      path: new RegExp(`^/api/files/${ID}(/download)$`),
      access: 'files:read',
      handle: stored,
    },
    {
      method: '*',
      path: new RegExp(`^/api/files/${ID}(/download|/preview)?$`),
      access: 'owner',
      handle: stored,
    },
  ];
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
      c = cookies(req.headers.cookie),
      authorization = req.headers.authorization;
    if (req.headers.host !== new URL(config.origin).host)
      throw new HttpError(400, 'Invalid host');
    const found = findRoute(routes, method, url.pathname),
      route = found?.route;
    const crossSite =
      (req.headers.origin && req.headers.origin !== config.origin) ||
      req.headers['sec-fetch-site'] === 'cross-site';
    let session: Session | undefined;
    if (route?.access === 'public') {
      if (crossSite && !route.crossSite)
        throw new HttpError(403, 'Same-origin requests required');
    } else if (
      route ||
      url.pathname.startsWith('/api') ||
      url.pathname.startsWith('/auth')
    ) {
      if (
        version &&
        (authorization !== undefined || route?.access === 'anonymous')
      )
        res.setHeader('Storagi-Version', version);
      if (crossSite) throw new HttpError(403, 'Same-origin requests required');
      if (authorization !== undefined && c[SESSION] !== undefined)
        throw new HttpError(
          400,
          'Send a session cookie or an agent token, not both',
        );
      if (route?.access === 'anonymous') {
        if (c[SESSION] !== undefined)
          throw new HttpError(400, 'Agent pairing does not use a session');
        if (authorization !== undefined)
          throw new HttpError(403, 'Agent tokens cannot use this route');
      } else if (authorization !== undefined) {
        const agent = principal(undefined, authorization)!,
          scope = route?.access ?? '';
        if (!SCOPES.includes(scope) || !agent.scopes.includes(scope))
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
      if (!route) throw new HttpError(404, 'Not found');
    } else {
      await serveShell(req, res, url.pathname, webDir);
      return;
    }
    await route.handle({
      req,
      res,
      url,
      method,
      match: found!.match,
      c,
      session,
      limit: route.limit ?? 0,
      recheck: () => principal(req.headers.cookie, authorization),
    });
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
    stopCleanup();
    await direct.close();
    if (server.listening)
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    try {
      await shelf.running();
    } finally {
      storage.close();
    }
  }
  return { server, storage, auth, close, cleanup, routes };
}
