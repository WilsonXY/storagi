import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { deleteQueue } from '../src/deferred-delete';
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
});
afterEach(() => vi.useRealTimers());
const failure = (status: number) =>
  Object.assign(new Error('gone'), { status });
function setup(remove = vi.fn(async (_id: string) => {})) {
  const render = vi.fn(),
    tick = vi.fn(),
    done = vi.fn();
  const deletes = deleteQueue({ remove, render, tick });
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
      // Deleting is already shown when each DELETE starts, and Undo is gone.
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
  // Showing Deleting is what tears this list down.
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
  expect(render).toHaveBeenCalledOnce(); // only when the batch ends
});

test('after destroy nothing can be confirmed or queued', () => {
  const { deletes } = setup();
  deletes.destroy();
  deletes.confirm('a');
  expect(deletes.get('a')).toBeUndefined();
  expect(deletes.queue(['a'])).toBeUndefined();
});
