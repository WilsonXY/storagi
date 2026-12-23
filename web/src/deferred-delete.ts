export const GRACE_SECONDS = 4;
const REQUEST_IDS = 1600;
export type DeleteState = {
  state: 'confirm' | 'deleted' | 'deleting';
  left: number;
  bulk: boolean;
};
type Done = (removed: string[], error?: unknown) => void;
type Batch = {
  ids: string[];
  left: number;
  bulk: boolean;
  done?: Done;
  timer?: ReturnType<typeof setInterval>;
};
export function deleteQueue({
  remove,
  removeMany,
  render,
  tick = () => render(),
  grace = GRACE_SECONDS * 1000,
}: {
  remove: (id: string) => Promise<unknown>;
  removeMany?: (ids: string[]) => Promise<string[]>;
  render: () => void;
  tick?: (ids: string[], seconds: number) => void;
  grace?: number;
}) {
  const confirming = new Set<string>(),
    batches = new Map<string, Batch>();
  let dead = false;
  const stop = (batch: Batch) => {
    clearInterval(batch.timer);
    batch.timer = undefined;
  };
  function sender(all: string[]) {
    const ids = all.slice(0, REQUEST_IDS),
      together = new Set(removeMany && ids.length > 1 ? ids : []);
    let failed: Promise<string[]> | undefined;
    return async (id: string) => {
      if (!together.has(id)) return remove(id);
      failed ??= removeMany!(ids).catch((error: Error) => {
        throw new Error(error.message);
      });
      if ((await failed).includes(id)) throw undefined;
    };
  }
  async function commit(batch: Batch, send = sender(batch.ids)) {
    if (!batch.timer) return;
    stop(batch);
    batch.left = 0;
    if (!batch.bulk) render();
    if (dead) return;
    const results = await Promise.allSettled(batch.ids.map(send));
    if (dead) return;
    const removed: string[] = [];
    let error: unknown;
    results.forEach((result, i) => {
      if (
        result.status === 'fulfilled' ||
        [404, 410].includes((result.reason as { status?: number })?.status!)
      )
        removed.push(batch.ids[i]);
      else
        error ??=
          typeof result.reason?.message === 'string'
            ? result.reason
            : new Error(
                'The host could not complete that request. Please try again.',
              );
    });
    for (const id of batch.ids) batches.delete(id);
    batch.done?.(removed, error);
    if (!dead) render();
  }
  function undo(batch: Batch) {
    if (!batch.timer) return false;
    stop(batch);
    for (const id of batch.ids) batches.delete(id);
    return true;
  }
  return {
    get(id: string): DeleteState | undefined {
      const batch = batches.get(id);
      return batch
        ? {
            state: batch.timer ? 'deleted' : 'deleting',
            left: batch.left,
            bulk: batch.bulk,
          }
        : confirming.has(id)
          ? { state: 'confirm', left: Math.ceil(grace / 1000), bulk: false }
          : undefined;
    },
    has: (id: string) => batches.has(id),
    confirm(id: string) {
      if (!dead && !batches.has(id)) confirming.add(id);
    },
    cancel(id?: string) {
      if (id === undefined) confirming.clear();
      else confirming.delete(id);
    },
    queue(
      ids: string[],
      { bulk = false, done }: { bulk?: boolean; done?: Done } = {},
    ) {
      ids = [...new Set(ids)].filter((id) => !batches.has(id));
      if (dead || !ids.length) return;
      if (bulk)
        for (const old of new Set(batches.values()))
          if (old.bulk && undo(old)) ids = [...old.ids, ...ids];
      const deadline = Date.now() + grace,
        batch: Batch = { ids, left: Math.ceil(grace / 1000), bulk, done };
      batch.timer = setInterval(() => {
        batch.left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
        tick(batch.ids, batch.left);
        if (Date.now() >= deadline) void commit(batch);
      }, 250);
      for (const id of ids) {
        confirming.delete(id);
        batches.set(id, batch);
      }
      return { ids, undo: () => undo(batch) };
    },
    undo(id: string) {
      const batch = batches.get(id);
      return !!batch && undo(batch);
    },
    flush() {
      const pending = [...new Set(batches.values())].filter((b) => b.timer),
        send = sender(pending.flatMap((b) => b.ids));
      for (const batch of pending) void commit(batch, send);
    },
    destroy() {
      dead = true;
      for (const batch of batches.values()) stop(batch);
      batches.clear();
      confirming.clear();
    },
  };
}
