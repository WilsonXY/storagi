import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { Upload } from '@tus/server';
import { Storage, DAY, expired } from '../src/storage.js';
import { Transfers, FileLocks } from '../src/transfers.js';
import { shelfLifecycle } from '../src/shelf.js';
import { fixture } from './fixtures.js';

const storedTexts = (storage: Storage) =>
  (
    storage.db.prepare('SELECT COUNT(*) count FROM texts').get() as {
      count: number;
    }
  ).count;

async function shelf(t: TestContext) {
  const dir = await mkdtemp(path.join(tmpdir(), 'shelf-'));
  const clock = { now: Date.now() };
  const storage = new Storage(
    dir,
    100,
    1,
    () => clock.now,
    () => 1e9,
  );
  const transfers = new Transfers(storage);
  const locks = new FileLocks();
  let prunes = 0;
  const lifecycle = shelfLifecycle(storage, transfers, locks, () => {
    prunes++;
  });
  t.after(async () => {
    storage.close();
    await rm(dir, { recursive: true, force: true });
  });
  const create = (id: string, size: number) =>
    transfers.create(
      new Upload({ id, size, offset: 0, metadata: { filename: id } }),
    );
  // A completed upload of `size` bytes.
  const done = async (id: string, size: number) => {
    await create(id, size);
    await writeFile(path.join(storage.filesDir, id), 'x'.repeat(size));
    storage.complete(id);
  };
  return {
    clock,
    storage,
    lifecycle,
    locks,
    create,
    done,
    prunes: () => prunes,
  };
}

test('cleanup removes each kind of item at its deadline and not a millisecond before', async (t) => {
  assert.equal(expired(1000, 999), false);
  assert.equal(expired(1000, 1000), true);
  const { clock, storage, lifecycle, create, done, prunes } = await shelf(t);
  const start = clock.now;
  await create('partial', 5);
  await create('empty', 0);
  await done('done', 3);
  storage.addText('text');
  for (const [at, partial, completed] of [
    [start + DAY - 1, true, true],
    [start + DAY, false, true],
    [start + 30 * DAY - 1, false, true],
    [start + 30 * DAY, false, false],
  ] as const) {
    clock.now = at;
    await lifecycle.cleanup();
    assert.equal(!!storage.get('partial'), partial, `partial at ${at}`);
    assert.equal(!!storage.get('empty'), completed, `file at ${at}`);
    assert.equal(!!storage.get('done'), completed, `file at ${at}`);
    assert.equal(storedTexts(storage), completed ? 1 : 0, `text at ${at}`);
    assert.deepEqual(
      (await readdir(storage.filesDir)).sort(),
      [completed && 'done', completed && 'empty', partial && 'partial'].filter(
        Boolean,
      ),
    );
    assert.equal(storage.usage().reservedBytes, partial ? 5 : 0);
    assert.equal(storage.usage().usedBytes, completed ? 3 : 0);
  }
  assert.equal(prunes(), 4, 'every pass prunes the other expired records');
});

test('recovery drops broken and expired copies, completes full partials no later than now and keeps resumable ones', async (t) => {
  const { clock, storage, lifecycle, create } = await shelf(t);
  storage.saveRetention(1);
  storage.addText('expires with the stale partial');
  await create('stale', 5);
  clock.now += DAY;
  storage.reserve('no-tus', 'no-tus', 2);
  await writeFile(path.join(storage.filesDir, 'no-tus'), 'ab');
  await create('missing', 4);
  await rm(path.join(storage.filesDir, 'missing'));
  await create('oversized', 2);
  await writeFile(path.join(storage.filesDir, 'oversized'), 'abc');
  await create('full', 3);
  await writeFile(path.join(storage.filesDir, 'full'), 'abc');
  // A clock skewed ahead of the shelf's must not date the completion in the future.
  const ahead = (clock.now + 60000) / 1000;
  await utimes(path.join(storage.filesDir, 'full'), ahead, ahead);
  await create('resumable', 5);
  await writeFile(path.join(storage.filesDir, 'resumable'), 'ab');
  await lifecycle.recover();
  assert.deepEqual(
    storage
      .rows()
      .map((row) => row.id)
      .sort(),
    ['full', 'resumable'],
  );
  assert.deepEqual((await readdir(storage.filesDir)).sort(), [
    'full',
    'resumable',
  ]);
  assert.equal(storedTexts(storage), 0);
  const full = storage.get('full')!;
  assert.equal(full.uploadedAt, clock.now);
  assert.equal(full.expiresAt, clock.now + DAY);
  assert.equal(storage.get('resumable')!.uploadedAt, null);
  assert.deepEqual(storage.usage(), {
    usedBytes: 3,
    reservedBytes: 5,
    budgetBytes: 100,
  });
});

test('createApp runs Cleanup every minute on the schedule it is given, and close stops it', async () => {
  const intervals: number[] = [];
  let task: (() => void) | undefined,
    stops = 0;
  const f = await fixture(
    100,
    {},
    {
      schedule: (run, ms) => {
        task = run;
        intervals.push(ms);
        return () => {
          stops++;
        };
      },
    },
  );
  try {
    assert.deepEqual(intervals, [60000]);
    const { storage } = f.app;
    storage.reserve('partial', 'partial', 4);
    storage.addText('text');
    f.setNow(f.now() + 30 * DAY);
    task!();
    assert.equal(storedTexts(storage), 0, 'the scheduled task started a pass');
    await f.app.cleanup();
    assert.equal(storage.get('partial'), undefined);
  } finally {
    await f.close();
  }
  assert.equal(stops, 1);
});

test('a file whose deadline moved while Cleanup waited for its lock survives', async (t) => {
  const { clock, storage, lifecycle, locks, done } = await shelf(t);
  await done('kept', 3);
  await done('gone', 2);
  clock.now += 30 * DAY;
  let pass: Promise<void> | undefined;
  await locks.with('kept', async () => {
    pass = lifecycle.cleanup();
    // A write under the lock refreshes the deadline before Cleanup can look again.
    storage.db
      .prepare('UPDATE files SET expiresAt=? WHERE id=?')
      .run(clock.now + DAY, 'kept');
  });
  await pass;
  assert.ok(storage.get('kept'));
  assert.equal(storage.get('gone'), undefined);
  assert.deepEqual(await readdir(storage.filesDir), ['kept']);
});
