import { open, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Storage } from './storage.js';
import type { Transfers, FileLocks } from './transfers.js';

export function shelfLifecycle(
  storage: Storage,
  transfers: Transfers,
  locks: FileLocks,
  prune: () => void,
) {
  async function recover() {
    storage.pruneTexts();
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
      if (storage.expired(row) || info.size > row.size) {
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
  let cleaning: Promise<void> | undefined;
  function cleanup(): Promise<void> {
    if (cleaning) return cleaning;
    cleaning = (async () => {
      prune();
      storage.pruneTexts();
      let failure: { error: unknown } | undefined;
      for (const row of storage.rows())
        if (storage.expired(row)) {
          try {
            await locks.with(row.id, async () => {
              const current = storage.get(row.id);
              if (current && storage.expired(current))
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
  return { recover, cleanup, running: () => cleaning };
}
