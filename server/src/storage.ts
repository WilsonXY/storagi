import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { mkdirSync, statfsSync, statSync } from 'node:fs';
import path from 'node:path';
export const DAY = 86400000;
export const RETENTION_DAYS = [1, 7, 14, 30, 60, 90];
export const TEXT_LIMIT = 64 * 1024;
// The expiry rule for every Item, file or text, complete or partial: its deadline is the first moment it is gone.
export function expired(expiresAt: number, now: number): boolean {
  return expiresAt <= now;
}
// The rule's SQL twin: `expiredSQL(deadline)` holds once the deadline has passed and `LIVE` until then. Each one's last `?` is bound to now.
const expiredSQL = (deadline = 'expiresAt') => `${deadline}<=?`,
  LIVE = 'expiresAt>?';
export type TextRow = {
  id: string;
  text: string;
  createdAt: number;
  expiresAt: number;
  source: string | null;
};
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export type FileRow = {
  id: string;
  name: string;
  size: number;
  uploadedAt: number | null;
  expiresAt: number;
  lastActivity: number;
  source: string | null;
};
export class Storage {
  readonly db: Database.Database;
  readonly filesDir: string;
  private downloads = new Map<
    string,
    { size: number; readers: number; retired: boolean }
  >();
  constructor(
    readonly directory: string,
    readonly budgetBytes: number,
    readonly diskReserveBytes: number,
    readonly now: () => number = Date.now,
    readonly freeBytes: () => number = () => {
      const fs = statfsSync(directory);
      return fs.bavail * fs.bsize;
    },
  ) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    this.filesDir = path.join(directory, 'objects');
    mkdirSync(this.filesDir, { recursive: true, mode: 0o700 });
    this.db = new Database(path.join(directory, 'storagi.sqlite'));
    this.db.pragma('locking_mode = EXCLUSIVE');
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = FULL');
    this.db
      .exec(`CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY,name TEXT NOT NULL,size INTEGER NOT NULL CHECK(size>=0),uploadedAt INTEGER,expiresAt INTEGER NOT NULL,lastActivity INTEGER NOT NULL);
   CREATE TABLE IF NOT EXISTS tus (id TEXT PRIMARY KEY,value TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY,csrf TEXT NOT NULL,expiresAt INTEGER NOT NULL,sub TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS secrets (name TEXT PRIMARY KEY,value BLOB NOT NULL);
   CREATE TABLE IF NOT EXISTS profile (sub TEXT PRIMARY KEY,name TEXT,picture TEXT);
   CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY,value INTEGER NOT NULL);
   INSERT OR IGNORE INTO settings VALUES ('retentionDays',30);
   CREATE TABLE IF NOT EXISTS flow_replays (hash TEXT PRIMARY KEY,expiresAt INTEGER NOT NULL);
   CREATE TABLE IF NOT EXISTS texts (id TEXT PRIMARY KEY,text TEXT NOT NULL,createdAt INTEGER NOT NULL,expiresAt INTEGER NOT NULL);
   CREATE TABLE IF NOT EXISTS agent_pairings (hash TEXT PRIMARY KEY,userCode TEXT UNIQUE NOT NULL,name TEXT NOT NULL,scopes TEXT NOT NULL,createdAt INTEGER NOT NULL,expiresAt INTEGER NOT NULL);
   CREATE TABLE IF NOT EXISTS agent_tokens (hash TEXT PRIMARY KEY,id TEXT UNIQUE NOT NULL,name TEXT NOT NULL,scopes TEXT NOT NULL,createdAt INTEGER NOT NULL,expiresAt INTEGER NOT NULL,lastUsedAt INTEGER);
   DROP TABLE IF EXISTS flows;`);
    // Null source means the owner's browser; otherwise the creating agent's name.
    for (const table of ['files', 'texts'])
      if (
        !(this.db.pragma(`table_info(${table})`) as { name: string }[]).some(
          (column) => column.name === 'source',
        )
      )
        this.db.exec(`ALTER TABLE ${table} ADD COLUMN source TEXT`);
  }
  expired(row: { expiresAt: number }): boolean {
    return expired(row.expiresAt, this.now());
  }
  pruneTexts(): void {
    this.db.prepare(`DELETE FROM texts WHERE ${expiredSQL()}`).run(this.now());
  }
  texts(): TextRow[] {
    return this.db
      .prepare(
        `SELECT * FROM texts WHERE ${LIVE} ORDER BY createdAt DESC,rowid DESC`,
      )
      .all(this.now()) as TextRow[];
  }
  textsEtag(): string {
    const rows = this.db
      .prepare(
        `SELECT id,expiresAt FROM texts WHERE ${LIVE} ORDER BY createdAt DESC,rowid DESC`,
      )
      .all(this.now()) as { id: string; expiresAt: number }[];
    // Bodies are immutable; saved retention can also change live deadlines.
    return `W/"${createHash('sha256')
      .update(rows.map((row) => `${row.id}:${row.expiresAt}`).join(','))
      .digest('base64url')}"`;
  }
  textCount(): number {
    return (
      this.db
        .prepare(`SELECT COUNT(*) count FROM texts WHERE ${LIVE}`)
        .get(this.now()) as { count: number }
    ).count;
  }
  addText(text: unknown, source: string | null = null): TextRow {
    if (typeof text !== 'string' || !text.trim())
      throw new HttpError(400, 'Paste some text or a link first');
    // UTF-8 storage cannot round-trip lone UTF-16 surrogates; /u keeps valid pairs intact.
    if (/[\uD800-\uDFFF]/u.test(text))
      throw new HttpError(400, 'Text must contain valid Unicode');
    if (Buffer.byteLength(text, 'utf8') > TEXT_LIMIT)
      throw new HttpError(413, 'Text must be 64 KiB or less');
    return this.db
      .transaction(() => {
        this.pruneTexts();
        const count = this.db
          .prepare('SELECT COUNT(*) count FROM texts')
          .get() as { count: number };
        if (count.count >= 100)
          throw new HttpError(
            409,
            'Your text shelf is full (100 items). Delete one or wait for it to expire.',
          );
        const now = this.now();
        const row = {
          id: crypto.randomUUID(),
          text,
          createdAt: now,
          expiresAt: this.shelfExpiresAt(now),
          source,
        };
        this.db
          .prepare(
            'INSERT INTO texts (id,text,createdAt,expiresAt,source) VALUES (?,?,?,?,?)',
          )
          .run(row.id, row.text, row.createdAt, row.expiresAt, source);
        return row;
      })
      .immediate();
  }
  deleteText(id: string): void {
    const row = this.db.prepare('SELECT * FROM texts WHERE id=?').get(id) as
      TextRow | undefined;
    if (!row) throw new HttpError(404, 'Text was removed or expired');
    if (this.expired(row)) throw new HttpError(410, 'Text expired');
    this.db.prepare('DELETE FROM texts WHERE id=?').run(id);
  }
  pin(id: string): () => void {
    const row = this.get(id);
    if (!row) throw new HttpError(404, 'Not found');
    const active = this.downloads.get(id) ?? {
      size: row.size,
      readers: 0,
      retired: false,
    };
    active.readers++;
    this.downloads.set(id, active);
    return () => {
      if (--active.readers === 0) this.downloads.delete(id);
    };
  }
  get(id: string): FileRow | undefined {
    return this.db.prepare('SELECT * FROM files WHERE id=?').get(id) as
      FileRow | undefined;
  }
  rows(): FileRow[] {
    return this.db.prepare('SELECT * FROM files').all() as FileRow[];
  }
  usage() {
    const row = this.db
      .prepare(
        'SELECT COALESCE(SUM(CASE WHEN uploadedAt IS NOT NULL THEN size ELSE 0 END),0) usedBytes,COALESCE(SUM(CASE WHEN uploadedAt IS NULL THEN size ELSE 0 END),0) reservedBytes FROM files',
      )
      .get() as { usedBytes: number; reservedBytes: number };
    const retired = [...this.downloads.values()]
      .filter((file) => file.retired)
      .reduce((total, file) => total + file.size, 0);
    return {
      ...row,
      usedBytes: row.usedBytes + retired,
      budgetBytes: this.budgetBytes,
    };
  }
  reserve(
    id: string,
    name: string,
    size: number,
    source: string | null = null,
  ): void {
    this.db
      .transaction(() => {
        const usage = this.usage();
        if (!Number.isSafeInteger(size) || size < 0)
          throw new HttpError(400, 'Known nonnegative Upload-Length required');
        if (size > this.budgetBytes - usage.usedBytes - usage.reservedBytes)
          throw new HttpError(507, 'Storage budget is full');
        let remaining = 0;
        for (const row of this.rows().filter((r) => r.uploadedAt === null)) {
          let written = 0;
          try {
            written = statSync(path.join(this.filesDir, row.id)).size;
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
          }
          remaining += Math.max(0, row.size - written);
        }
        if (size + remaining + this.diskReserveBytes > this.freeBytes())
          throw new HttpError(507, 'Insufficient disk headroom');
        const now = this.now();
        this.db
          .prepare(
            'INSERT INTO files (id,name,size,uploadedAt,expiresAt,lastActivity,source) VALUES (?,?,?,NULL,?,?,?)',
          )
          .run(id, name, size, now + DAY, now, source);
      })
      .immediate();
  }
  touch(id: string): void {
    const now = this.now();
    this.db
      .prepare(
        'UPDATE files SET lastActivity=?,expiresAt=? WHERE id=? AND uploadedAt IS NULL',
      )
      .run(now, now + DAY, id);
  }
  complete(id: string, at = this.now()): void {
    this.db
      .prepare(
        'UPDATE files SET uploadedAt=?,expiresAt=?,lastActivity=? WHERE id=? AND uploadedAt IS NULL',
      )
      .run(at, this.shelfExpiresAt(at), at, id);
  }
  private shelfExpiresAt(at: number): number {
    return at + this.retentionDays() * DAY;
  }
  retentionDays(): number {
    return (
      this.db
        .prepare("SELECT value FROM settings WHERE name='retentionDays'")
        .get() as { value: number }
    ).value;
  }
  saveRetention(retentionDays: number, confirmDeletes = 0) {
    if (
      !Number.isSafeInteger(retentionDays) ||
      !RETENTION_DAYS.includes(retentionDays) ||
      !Number.isSafeInteger(confirmDeletes) ||
      confirmDeletes < 0
    )
      throw new HttpError(
        400,
        'Valid retention days and nonnegative whole deletion count required',
      );
    return this.db
      .transaction(() => {
        const now = this.now(),
          duration = retentionDays * DAY;
        const { deleteCount } = this.db
          .prepare(
            `SELECT
              (SELECT COUNT(*) FROM files WHERE uploadedAt IS NOT NULL AND ${LIVE} AND ${expiredSQL('uploadedAt+?')}) +
              (SELECT COUNT(*) FROM texts WHERE ${LIVE} AND ${expiredSQL('createdAt+?')}) deleteCount`,
          )
          .get(now, duration, now, now, duration, now) as {
          deleteCount: number;
        };
        if (deleteCount > confirmDeletes) return { deleteCount };
        this.db
          .prepare(
            `UPDATE files SET expiresAt=uploadedAt+? WHERE uploadedAt IS NOT NULL AND ${LIVE}`,
          )
          .run(duration, now);
        this.db
          .prepare(`UPDATE texts SET expiresAt=createdAt+? WHERE ${LIVE}`)
          .run(duration, now);
        this.db
          .prepare("UPDATE settings SET value=? WHERE name='retentionDays'")
          .run(retentionDays);
        return { retentionDays };
      })
      .immediate();
  }
  forget(id: string): void {
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM tus WHERE id=?').run(id);
      this.db.prepare('DELETE FROM files WHERE id=?').run(id);
    })();
    const active = this.downloads.get(id);
    if (active) active.retired = true;
  }
  close(): void {
    this.db.close();
  }
}
