import { FileStore } from '@tus/file-store';
import { Upload, MemoryLocker } from '@tus/server';
import { createWriteStream } from 'node:fs';
import { open, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Storage, HttpError } from './storage.js';

export const TRANSFER_HIGH_WATER_MARK = 512 * 1024;
export const HEADROOM_CHECK_INTERVAL = 1024 * 1024;

export class Transfers extends FileStore {
  constructor(readonly storage: Storage) {
    super({
      directory: storage.filesDir,
      configstore: {
        async get(id: string) {
          const row = storage.db
            .prepare('SELECT value FROM tus WHERE id=?')
            .get(id) as { value: string } | undefined;
          return row ? JSON.parse(row.value) : undefined;
        },
        async set(id: string, value: unknown) {
          storage.db
            .prepare(
              'INSERT INTO tus VALUES (?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value',
            )
            .run(id, JSON.stringify(value));
        },
        async delete(id: string) {
          storage.db.prepare('DELETE FROM tus WHERE id=?').run(id);
        },
        async list() {
          return storage.rows().map((r) => r.id);
        },
      },
    });
    this.extensions = ['creation', 'creation-with-upload', 'termination'];
  }
  async create(file: Upload): Promise<Upload> {
    const name = file.metadata?.filename;
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      Buffer.byteLength(name) > 255 ||
      /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069/\\]/.test(name)
    )
      throw new HttpError(
        400,
        'A plain filename of at most 255 bytes is required',
      );
    if (file.size === undefined)
      throw new HttpError(400, 'Known Upload-Length required');
    this.storage.reserve(
      file.id,
      name,
      file.size,
      file.metadata?.source ?? null,
    );
    try {
      const created = await super.create(file);
      if (file.size === 0) this.storage.complete(file.id);
      return created;
    } catch (error) {
      await this.remove(file.id);
      throw error;
    }
  }
  async remove(id: string): Promise<void> {
    await rm(path.join(this.directory, id), { force: true });
    this.storage.forget(id);
  }
  checkHeadroom(bytes: number): void {
    if (this.storage.freeBytes() < this.storage.diskReserveBytes + bytes)
      throw new HttpError(507, 'Insufficient disk headroom');
  }
  openWriteStream(id: string, offset: number) {
    return createWriteStream(path.join(this.directory, id), {
      flags: 'r+',
      start: offset,
      highWaterMark: TRANSFER_HIGH_WATER_MARK,
    });
  }
  async write(readable: Readable, id: string, offset: number): Promise<number> {
    let written = 0,
      sinceCheck = HEADROOM_CHECK_INTERVAL;
    const guard = new Transform({
      highWaterMark: TRANSFER_HIGH_WATER_MARK,
      transform: (chunk: Buffer, _encoding, callback) => {
        if (sinceCheck >= HEADROOM_CHECK_INTERVAL) {
          try {
            this.checkHeadroom(chunk.length);
          } catch (error) {
            return callback(error as Error);
          }
          sinceCheck = 0;
        }
        written += chunk.length;
        sinceCheck += chunk.length;
        callback(null, chunk);
      },
    });
    const writable = this.openWriteStream(id, offset);
    try {
      await pipeline(readable, guard, writable);
      return offset + written;
    } finally {
      this.storage.touch(id);
      await this.reconcile(id);
    }
  }
  async reconcile(id: string): Promise<void> {
    const row = this.storage.get(id);
    if (!row) return;
    const filePath = path.join(this.directory, id);
    const info = await stat(filePath);
    if (info.size > row.size)
      throw new Error('Stored file exceeds reserved size');
    if (info.size === row.size && row.uploadedAt === null) {
      const file = await open(filePath, 'r');
      try {
        await file.sync();
      } finally {
        await file.close();
      }
      this.storage.complete(id);
    }
  }
}
export class FileLocks extends MemoryLocker {
  async with<T>(id: string, work: () => Promise<T>): Promise<T> {
    const lock = this.newLock(id);
    await lock.lock(new AbortController().signal, () => {});
    try {
      return await work();
    } finally {
      await lock.unlock();
    }
  }
}
