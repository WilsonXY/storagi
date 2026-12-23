import assert from 'node:assert/strict';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { fixture } from './fixtures.js';

const LIMIT_MS = 15000;

export async function until(
  check: () => boolean | Promise<boolean>,
  message: string,
) {
  const end = Date.now() + LIMIT_MS;
  while (!(await promptly(check(), message, end - Date.now()))) {
    assert.ok(Date.now() < end, message);
    await delay(10);
  }
}

export const untilWritten = (
  f: Awaited<ReturnType<typeof fixture>>,
  id: string,
  bytes: number,
) =>
  until(
    async () =>
      (await stat(path.join(f.app.storage.filesDir, id))).size === bytes,
    `${bytes} bytes reach the disk`,
  );

export async function promptly<T>(
  work: T | Promise<T>,
  message: string,
  limit = LIMIT_MS,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), limit);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
