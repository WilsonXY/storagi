import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile, realpath, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';
import type http from 'node:http';
import { HttpError } from './storage.js';

const brotli = promisify(brotliCompress);
const gzipAsync = promisify(gzip);
const packageDir = fileURLToPath(
  new URL(
    import.meta.url.includes('/dist/src/') ? '../../' : '../',
    import.meta.url,
  ),
);
export const defaultWebDir = path.resolve(packageDir, '../web/dist');
export const defaultReleaseDir = path.resolve(packageDir, '..');

type Encoding = 'br' | 'gzip' | 'identity';
type CachedAsset = { body: Buffer; etag: string };

const MAX_CACHE = 64;
const assetCache = new Map<string, CachedAsset>();
const ICONS = new Set([
  '/favicon.svg',
  '/favicon.ico',
  '/favicon-16.png',
  '/favicon-32.png',
  '/favicon-48.png',
  '/apple-touch-icon.png',
  '/icon-192.png',
  '/icon-512.png',
]);
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.svg', '.webmanifest']);
const ASSET_PATH = /^\/assets\/[a-zA-Z0-9_.-]+$/;
const HASHED_ASSET = /^\/assets\/[^/]+-[A-Za-z0-9_-]{8,}\.[a-z0-9]+$/;

function cachePolicy(pathname: string): string | null {
  if (pathname === '/' || pathname === '/index.html') return 'no-cache';
  if (pathname === '/manifest.webmanifest' || ICONS.has(pathname))
    return 'public, max-age=86400';
  if (ASSET_PATH.test(pathname))
    return HASHED_ASSET.test(pathname)
      ? 'public, max-age=31536000, immutable'
      : 'no-cache';
  return null;
}

function negotiateEncoding(header: string | undefined): Encoding {
  if (!header) return 'identity';
  const weights = new Map<string, number>();
  for (const part of header.split(',')) {
    const [rawCoding, ...params] = part.trim().toLowerCase().split(';');
    const trimmedCoding = rawCoding.trim();
    const coding = trimmedCoding === 'x-gzip' ? 'gzip' : trimmedCoding;
    if (!coding) continue;
    let q = 1;
    for (const param of params) {
      const trimmed = param.trim();
      const match = /^q\s*=\s*(1(?:\.0{0,3})?|0(?:\.\d{0,3})?)$/.exec(trimmed);
      if (match) q = Number(match[1]);
      else if (/^q\s*=/.test(trimmed)) q = 0;
    }
    weights.set(coding, q);
  }
  const star = weights.get('*') ?? 0;
  const br = weights.has('br') ? weights.get('br')! : star;
  const gzipWeight = weights.has('gzip') ? weights.get('gzip')! : star;
  const identity = weights.has('identity')
    ? weights.get('identity')!
    : weights.has('*')
      ? star
      : 0;
  if ((br <= 0 && gzipWeight <= 0) || (identity > br && identity > gzipWeight))
    return 'identity';
  return br >= gzipWeight ? 'br' : 'gzip';
}

function matchesEtag(header: string | undefined, etag: string): boolean {
  if (!header) return false;
  const trimmed = header.trim();
  if (trimmed === '*') return true;
  return trimmed
    .split(',')
    .some((tag) => tag.trim().replace(/^W\//, '') === etag);
}

async function loadAsset(
  file: string,
  mtimeMs: number,
  size: number,
  encoding: Encoding,
): Promise<CachedAsset> {
  const key = `${file}:${mtimeMs}:${size}:${encoding}`;
  const hit = assetCache.get(key);
  if (hit) {
    assetCache.delete(key);
    assetCache.set(key, hit);
    return hit;
  }
  const raw = await readFile(file);
  const hash = createHash('sha256').update(raw).digest('hex').slice(0, 16);
  const body =
    encoding === 'br'
      ? await brotli(raw, {
          params: { [constants.BROTLI_PARAM_QUALITY]: 6 },
        })
      : encoding === 'gzip'
        ? await gzipAsync(raw)
        : raw;
  const etag = encoding === 'identity' ? `"${hash}"` : `"${hash}-${encoding}"`;
  const entry = { body, etag };
  if (assetCache.size >= MAX_CACHE) {
    const oldest = assetCache.keys().next().value;
    if (oldest !== undefined) assetCache.delete(oldest);
  }
  assetCache.set(key, entry);
  return entry;
}

export async function serveShell(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  webDir: string,
): Promise<void> {
  if (!['GET', 'HEAD'].includes(req.method || ''))
    throw new HttpError(405, 'Method not allowed');
  const policy = cachePolicy(pathname);
  if (!policy) throw new HttpError(404, 'Not found');
  const relative = pathname === '/' ? 'index.html' : pathname.slice(1);
  let file: string, root: string, info;
  try {
    root = await realpath(webDir);
    file = await realpath(path.join(root, relative));
    info = await stat(file);
  } catch {
    throw new HttpError(404, 'Dashboard build is unavailable');
  }
  if (!file.startsWith(root + path.sep) || !info.isFile())
    throw new HttpError(404, 'Not found');
  const ext = path.extname(file);
  const compressible = COMPRESSIBLE.has(ext);
  const encoding = compressible
    ? negotiateEncoding(req.headers['accept-encoding'])
    : 'identity';
  const asset = await loadAsset(file, info.mtimeMs, info.size, encoding);
  res.setHeader('Cache-Control', policy);
  res.setHeader('ETag', asset.etag);
  if (compressible) res.setHeader('Vary', 'Accept-Encoding');
  if (matchesEtag(req.headers['if-none-match'], asset.etag)) {
    res.writeHead(304);
    res.end();
    return;
  }
  res.setHeader('Content-Type', TYPES[ext] || 'application/octet-stream');
  if (encoding !== 'identity') res.setHeader('Content-Encoding', encoding);
  res.setHeader('Content-Length', asset.body.length);
  res.writeHead(200);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(asset.body);
}
