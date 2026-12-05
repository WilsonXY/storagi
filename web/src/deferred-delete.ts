export const GRACE_SECONDS = 4;
export type DeleteState = {
  state: 'confirm' | 'deleted' | 'deleting';
  left: number; // whole seconds of grace left
  bulk: boolean;
};
type Done = (removed: string[], error?: unknown) => void;
type Batch = {
  ids: string[];
  left: number;
  bulk: boolean;
  done?: Done;
  timer?: ReturnType<typeof setInterval>; // set only while the grace runs
};
// One list's deletes: Confirm → Deleted (Undo, countdown) → Deleting. The real DELETEs wait until the grace ends, or until flush() (the page is closing).
// Calls made by the list (confirm, cancel, queue, undo) leave rendering to it; changes the queue makes by itself (ticks, Deleting, the end of a batch) call render or tick.
export function deleteQueue({
  remove,
  render,
  tick = () => render(),
  grace = GRACE_SECONDS * 1000,
}: {
  remove: (id: string) => Promise<unknown>; // one DELETE; a 404 or 410 means it is already gone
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
  async function commit(batch: Batch) {
    if (!batch.timer) return;
    stop(batch);
    batch.left = 0;
    // A bulk batch's rows are already hidden; re-rendering would only drop focus from another row.
    if (!batch.bulk) render();
    if (dead) return;
    // All at once: only requests started before unload are sent.
    const results = await Promise.allSettled(
      batch.ids.map(async (id) => remove(id)),
    );
    if (dead) return;
    const removed: string[] = [];
    let error: unknown;
    results.forEach((result, i) => {
      if (
        result.status === 'fulfilled' ||
        [404, 410].includes((result.reason as { status?: number })?.status!)
      )
        removed.push(batch.ids[i]);
      // Whatever was thrown, a failure is reported as an Error with a message the list can show.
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
    // Counting down or being deleted: never deleted a second time.
    has: (id: string) => batches.has(id),
    confirm(id: string) {
      if (!dead && !batches.has(id)) confirming.add(id);
    },
    // Without an id, closes every confirmation.
    cancel(id?: string) {
      if (id === undefined) confirming.clear();
      else confirming.delete(id);
    },
    // Ids already counting down keep their own Undo. A bulk batch takes in earlier bulk batches still in their grace, with one fresh grace.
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
      for (const batch of new Set(batches.values())) void commit(batch);
    },
    destroy() {
      dead = true;
      for (const batch of batches.values()) stop(batch);
      batches.clear();
      confirming.clear();
    },
  };
}
