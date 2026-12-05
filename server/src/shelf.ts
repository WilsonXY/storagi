import { open, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Storage } from './storage.js';
import type { Transfers, FileLocks } from './transfers.js';

// Startup recovery and periodic Cleanup of the Shelf. Both ask Storage's one expiry rule;
// `prune` removes the other expired records (sessions, pairings, tokens) at the start of each pass.
export function shelfLifecycle(
  storage: Storage,
  transfers: Transfers,
  locks: FileLocks,
  prune: () => void,
) {
  // Runs once before the server listens, so nothing else holds a file.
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
  // Overlapping calls share one pass. Texts go in one statement; each file is rechecked under its lock,
  // so a write that refreshed its deadline meanwhile survives. A failed file keeps its row for the next pass.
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
