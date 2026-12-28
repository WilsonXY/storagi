import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { deleteQueue } from '../src/deferred-delete';
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
});
afterEach(() => vi.useRealTimers());
const failure = (status: number) =>
  Object.assign(new Error('gone'), { status });
function setup(
  remove = vi.fn(async (_id: string) => {}),
  removeMany?: (ids: string[]) => Promise<string[]>,
) {
  const render = vi.fn(),
    tick = vi.fn(),
    done = vi.fn();
  const deletes = deleteQueue({ remove, removeMany, render, tick });
  return { deletes, remove, render, tick, done };
}

test('the delete waits out the four-second grace, counting down, then shows Deleting', async () => {
  let finish!: () => void;
  const { deletes, remove, render, tick, done } = setup(
    vi.fn(() => new Promise<void>((r) => (finish = r))),
  );
  deletes.queue(['a'], { done });
  expect(deletes.get('a')).toEqual({ state: 'deleted', left: 4, bulk: false });
  await vi.advanceTimersByTimeAsync(3999);
  expect(remove).not.toHaveBeenCalled();
  expect(tick).toHaveBeenLastCalledWith(['a'], 1);
  expect(deletes.get('a')?.left).toBe(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(tick).toHaveBeenLastCalledWith(['a'], 0);
  expect(remove).toHaveBeenCalledExactlyOnceWith('a');
  expect(deletes.get('a')?.state).toBe('deleting');
  expect(render).toHaveBeenCalledOnce();
  finish();
  await vi.advanceTimersByTimeAsync(0);
  expect(done).toHaveBeenCalledExactlyOnceWith(['a'], undefined);
  expect(deletes.get('a')).toBeUndefined();
  expect(render).toHaveBeenCalledTimes(2);
});

test('Undo during the grace cancels the delete; after the grace it does nothing', async () => {
  const { deletes, remove, done } = setup();
  deletes.queue(['a'], { done });
  await vi.advanceTimersByTimeAsync(2000);
  expect(deletes.undo('a')).toBe(true);
  expect(deletes.undo('a')).toBe(false);
  expect(deletes.get('a')).toBeUndefined();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(remove).not.toHaveBeenCalled();
  expect(done).not.toHaveBeenCalled();
  const batch = deletes.queue(['a'])!;
  await vi.advanceTimersByTimeAsync(4000);
  expect(batch.undo()).toBe(false);
  expect(remove).toHaveBeenCalledOnce();
});

test('flush sends every delete still in its grace at once, ending the grace', async () => {
  const seen: unknown[] = [];
  const { deletes, remove, tick, render } = setup(
    vi.fn((id: string) => {
      seen.push([id, deletes.get(id)?.state, render.mock.calls.length]);
      return new Promise<void>(() => {});
    }),
  );
  deletes.queue(['a']);
  deletes.queue(['b', 'c'], { bulk: true });
  deletes.flush();
  expect(remove.mock.calls).toEqual([['a'], ['b'], ['c']]);
  expect(seen).toEqual([
    ['a', 'deleting', 1],
    ['b', 'deleting', 1],
    ['c', 'deleting', 1],
  ]);
  expect(deletes.undo('a')).toBe(false);
  deletes.flush();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(remove).toHaveBeenCalledTimes(3);
  expect(tick).not.toHaveBeenCalled();
});

test('flush asks removeMany once for every pending batch and gives each its own result', async () => {
  const remove = vi.fn(async (_id: string) => {}),
    removeMany = vi.fn(async (_ids: string[]) => ['b']);
  const deletes = deleteQueue({ remove, removeMany, render: vi.fn() });
  const single = vi.fn(),
    bulk = vi.fn();
  deletes.queue(['a'], { done: single });
  deletes.queue(['b', 'c'], { bulk: true, done: bulk });
  deletes.flush();
  deletes.flush();
  await vi.advanceTimersByTimeAsync(0);
  expect(removeMany).toHaveBeenCalledExactlyOnceWith(['a', 'b', 'c']);
  expect(remove).not.toHaveBeenCalled();
  expect(single).toHaveBeenCalledExactlyOnceWith(['a'], undefined);
  expect(bulk).toHaveBeenCalledExactlyOnceWith(['c'], expect.any(Error));
});

test('flush leaves out items whose delete is already under way', async () => {
  const removeMany = vi.fn(() => new Promise<string[]>(() => {}));
  const { deletes } = setup(undefined, removeMany);
  deletes.queue(['a', 'b'], { bulk: true });
  await vi.advanceTimersByTimeAsync(4000);
  deletes.queue(['c', 'd'], { bulk: true });
  deletes.flush();
  expect(removeMany.mock.calls).toEqual([[['a', 'b']], [['c', 'd']]]);
});

test('a flush whose one request fails restores every item', async () => {
  const lost = new Error('Failed to fetch');
  const { deletes, done } = setup(undefined, async () => {
    throw lost;
  });
  deletes.queue(['a', 'b'], { done });
  deletes.flush();
  await vi.advanceTimersByTimeAsync(0);
  expect(done).toHaveBeenCalledExactlyOnceWith([], lost);
  expect(deletes.has('a')).toBe(false);
});

test('a 404 for the whole request is a failure, not proof that every item is gone', async () => {
  const { deletes, done } = setup(undefined, async () => {
    throw failure(404);
  });
  deletes.queue(['a', 'b'], { done });
  deletes.flush();
  await vi.advanceTimersByTimeAsync(0);
  expect(done).toHaveBeenCalledExactlyOnceWith([], expect.any(Error));
});

test('flush keeps its one request within the 64 KiB keepalive limit and deletes the rest one by one', () => {
  const sent: string[][] = [];
  const { deletes, remove } = setup(undefined, async (ids) => {
    sent.push(ids);
    return [];
  });
  const ids = Array.from({ length: 1605 }, () => crypto.randomUUID());
  deletes.queue(ids, { bulk: true });
  deletes.flush();
  expect(sent).toEqual([ids.slice(0, 1600)]);
  expect(JSON.stringify({ ids: sent[0] }).length).toBeLessThan(64 * 1024);
  expect(remove.mock.calls.map(([id]) => id)).toEqual(ids.slice(1600));
});

test('a bulk batch whose grace runs out is one request too, but a lone item is deleted on its own', async () => {
  const removeMany = vi.fn(async (_ids: string[]) => ['b']);
  const { deletes, remove, done } = setup(undefined, removeMany);
  deletes.queue(['a', 'b'], { bulk: true, done });
  deletes.queue(['c']);
  await vi.advanceTimersByTimeAsync(4000);
  expect(removeMany).toHaveBeenCalledExactlyOnceWith(['a', 'b']);
  expect(remove.mock.calls).toEqual([['c']]);
  expect(done).toHaveBeenCalledExactlyOnceWith(['a'], expect.any(Error));
  deletes.queue(['d']);
  deletes.flush();
  expect(removeMany).toHaveBeenCalledOnce();
  expect(remove.mock.calls).toEqual([['c'], ['d']]);
});

test('a 404 or 410 means the item is already gone, so it counts as deleted', async () => {
  const { deletes, done } = setup(
    vi.fn(async (id: string) => {
      if (id !== 'c') throw failure(id === 'a' ? 404 : 410);
    }),
  );
  deletes.queue(['a', 'b', 'c'], { done });
  await vi.advanceTimersByTimeAsync(4000);
  expect(done).toHaveBeenCalledExactlyOnceWith(['a', 'b', 'c'], undefined);
});

test('any other failure restores that item, still deletes the rest and reports the first error', async () => {
  const offline = failure(500),
    { deletes, done } = setup(
      vi.fn(async (id: string) => {
        if (id === 'a') throw offline;
        if (id === 'b') throw new Error('later');
      }),
    );
  deletes.queue(['a', 'b', 'c'], { done });
  await vi.advanceTimersByTimeAsync(4000);
  expect(done).toHaveBeenCalledExactlyOnceWith(['c'], offline);
  expect(deletes.has('a')).toBe(false);
  expect(deletes.queue(['a'])?.ids).toEqual(['a']);
});

test('an item is never deleted twice: counting down or deleting, it cannot be queued again', async () => {
  const finish: (() => void)[] = [];
  const { deletes, remove } = setup(
    vi.fn(() => new Promise<void>((r) => finish.push(r))),
  );
  expect(deletes.queue(['d', 'd'])?.ids).toEqual(['d']);
  expect(deletes.queue(['a'])?.ids).toEqual(['a']);
  expect(deletes.queue(['a'])).toBeUndefined();
  expect(deletes.queue(['a', 'b'], { bulk: true })?.ids).toEqual(['b']);
  await vi.advanceTimersByTimeAsync(4000);
  expect(deletes.queue(['a'])).toBeUndefined();
  expect(deletes.undo('a')).toBe(false);
  deletes.flush();
  finish.forEach((f) => f());
  await vi.advanceTimersByTimeAsync(10_000);
  expect(remove.mock.calls).toEqual([['d'], ['a'], ['b']]);
});

test('a bulk delete takes in earlier bulk batches still in their grace, with one fresh grace and one Undo', async () => {
  let finish!: () => void;
  const { deletes, remove } = setup(
    vi.fn((id: string) =>
      id === 'started'
        ? new Promise<void>((r) => (finish = r))
        : Promise.resolve(),
    ),
  );
  deletes.queue(['started'], { bulk: true });
  await vi.advanceTimersByTimeAsync(4000);
  const first = deletes.queue(['a'], { bulk: true })!;
  deletes.queue(['inline']);
  await vi.advanceTimersByTimeAsync(2000);
  const second = deletes.queue(['b'], { bulk: true })!;
  expect(second.ids).toEqual(['a', 'b']);
  expect(deletes.get('a')).toEqual({ state: 'deleted', left: 4, bulk: true });
  expect(first.undo()).toBe(false);
  await vi.advanceTimersByTimeAsync(3000);
  expect(remove.mock.calls.map(([id]) => id)).toEqual(['started', 'inline']);
  expect(second.undo()).toBe(true);
  finish();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(remove.mock.calls.map(([id]) => id)).toEqual(['started', 'inline']);
});

test('confirmation is a state of its own that queueing or cancelling ends', () => {
  const { deletes, render } = setup();
  deletes.confirm('a');
  deletes.confirm('b');
  expect(deletes.get('a')?.state).toBe('confirm');
  expect(deletes.has('a')).toBe(false);
  deletes.cancel('a');
  expect(deletes.get('a')).toBeUndefined();
  deletes.queue(['b']);
  expect(deletes.get('b')?.state).toBe('deleted');
  deletes.confirm('b');
  expect(deletes.get('b')?.state).toBe('deleted');
  deletes.confirm('c');
  deletes.confirm('d');
  deletes.cancel();
  expect(deletes.get('c')).toBeUndefined();
  expect(deletes.get('d')).toBeUndefined();
  expect(render).not.toHaveBeenCalled();
});

test('destroy cancels the grace and silences deletes already sent', async () => {
  let finish!: () => void;
  const { deletes, remove, render, done } = setup(
    vi.fn((id: string) =>
      id === 'sent'
        ? new Promise<void>((r) => (finish = r))
        : Promise.resolve(),
    ),
  );
  deletes.queue(['sent'], { done });
  await vi.advanceTimersByTimeAsync(4000);
  deletes.queue(['waiting'], { done });
  deletes.destroy();
  finish();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(remove.mock.calls).toEqual([['sent']]);
  expect(done).not.toHaveBeenCalled();
  expect(render).toHaveBeenCalledOnce();
  expect(deletes.queue(['again'])).toBeUndefined();
});

test('a DELETE that throws at once, or rejects with nothing, still counts as a failure', async () => {
  const { deletes, done } = setup(
    vi.fn((id: string) => {
      if (id === 'a') throw new Error('sync');
      return Promise.reject(id === 'b' ? undefined : 'not an Error');
    }),
  );
  deletes.queue(['a'], { done });
  await vi.advanceTimersByTimeAsync(4000);
  expect(done).toHaveBeenLastCalledWith([], new Error('sync'));
  deletes.queue(['b'], { done });
  await vi.advanceTimersByTimeAsync(4000);
  expect(done.mock.lastCall![0]).toEqual([]);
  expect(done.mock.lastCall![1]).toBeInstanceOf(Error);
  deletes.queue(['c'], { done });
  await vi.advanceTimersByTimeAsync(4000);
  expect(done.mock.lastCall![1]).toBeInstanceOf(Error);
  expect(done.mock.lastCall![1].message).toMatch(/try again/);
});

test('a list torn down by its own render or done sends no DELETE and renders no more', async () => {
  const remove = vi.fn(async (_id: string) => {});
  const deletes = deleteQueue({
    remove,
    render: () => {
      if (deletes.get('a')?.state === 'deleting') deletes.destroy();
    },
  });
  deletes.queue(['a']);
  await vi.advanceTimersByTimeAsync(4000);
  expect(remove).not.toHaveBeenCalled();
  const render = vi.fn();
  const other = deleteQueue({ remove, render });
  let atDone = -1;
  other.queue(['b'], {
    done: () => {
      atDone = render.mock.calls.length;
      other.destroy();
    },
  });
  await vi.advanceTimersByTimeAsync(4000);
  expect(remove.mock.calls).toEqual([['b']]);
  expect(atDone).toBeGreaterThan(0);
  expect(render).toHaveBeenCalledTimes(atDone);
});

test('a bulk batch ending its grace does not re-render its hidden rows', async () => {
  const { deletes, render } = setup();
  deletes.queue(['a', 'b'], { bulk: true });
  await vi.advanceTimersByTimeAsync(4000);
  expect(render).toHaveBeenCalledOnce();
});

test('after destroy nothing can be confirmed or queued', () => {
  const { deletes } = setup();
  deletes.destroy();
  deletes.confirm('a');
  expect(deletes.get('a')).toBeUndefined();
  expect(deletes.queue(['a'])).toBeUndefined();
});
