import shelfHTML from './shelf.html?raw';
import lockedHTML from './locked.html?raw';
import { setupTransfers } from './transfers';
import { createTransferView } from './transfer-view';
import { bytes, clock, daysLeft, shortId, splitName } from './formatting';
import { AutoRefresh, OfflineRetry } from './refresh';
import { Selection } from './selection';
import {
  nextSort,
  groupFiles,
  sortFiles,
  type Sort,
  type SortKey,
} from './sorting';
import { deleteQueue, GRACE_SECONDS } from './deferred-delete';
import {
  motionPref,
  setMotionPref,
  reduced,
  gesturePref,
  setGesturePref,
  previewPref,
  setPreviewPref,
  onMotionChange,
} from './preferences';
import { KoiPond, orbitLoader } from './koi';
import { esc, blocks, blockCount, createToast } from './ui';
import { createTextShelf } from './text-shelf';
import { createAgents } from './agents';
import { menuDrag, rowGestures } from './gestures';
import { createRequest, offline as isOffline } from './request';
import {
  createDirectClient,
  DirectError,
  DirectTransportError,
} from './direct';
import { createRetentionSetting } from './retention-setting';
import { createHoverPreview, previewKind } from './hover-preview';
import type {
  FileListing,
  FilesDeleted,
  SessionInfo,
  ShelfFile,
} from '../../server/src/contract';
type Shelf = Omit<FileListing, 'retentionDays' | 'textCount'> &
  Partial<FileListing>;
type Writable = {
  write: (chunk: Uint8Array) => Promise<void>;
  close: () => Promise<void>;
  abort: () => Promise<void>;
};
type SavePicker = (options: {
  suggestedName: string;
}) => Promise<{ createWritable: () => Promise<Writable> }>;
let previous = () => {};
export async function createDashboard(
  root: HTMLElement,
  dependencies = { fetch: globalThis.fetch.bind(globalThis) },
) {
  previous();
  let initialTab = 'inbox';
  try {
    if (location.hash === '#text')
      localStorage.setItem('storagi.shelf', 'text');
    if (localStorage.getItem('storagi.shelf') === 'text') initialTab = 'text';
  } catch {}
  if (location.hash === '#text') initialTab = 'text';
  let active = false,
    disposed = false,
    offline = false;
  let events = new AbortController();
  const cleanups: (() => void)[] = [];
  const $ = <T extends HTMLElement = HTMLElement>(s: string) =>
    root.querySelector<T>(s)!;
  const { toast, destroy: closeToast } = createToast();
  const clear = () => {
    events.abort();
    events = new AbortController();
    while (cleanups.length) cleanups.pop()!();
    closeToast();
    document.body.classList.remove('selecting', 'painting');
    document.title = 'Storagi';
  };
  const destroy = () => {
    disposed = true;
    active = false;
    clear();
  };
  previous = destroy;
  const listen = (
    target: EventTarget,
    name: string,
    fn: (event: any) => void,
  ) => target.addEventListener(name, fn, { signal: events.signal });
  const drawing = typeof ResizeObserver !== 'undefined';
  function pond(
    canvas: string,
    options: ConstructorParameters<typeof KoiPond>[1],
  ) {
    if (!drawing) return;
    const p = new KoiPond($(canvas), options);
    cleanups.push(() => p.destroy());
    return p;
  }
  function mark(canvas: string, still = false, onError?: () => void) {
    if (!drawing) return;
    const { signal } = events;
    void import('./koi-mark')
      .then(({ KoiMark }) => {
        if (disposed || signal.aborted) return;
        const el = root.querySelector<HTMLCanvasElement>(canvas);
        if (!el) return;
        const m = new KoiMark(el, { radius: 40, static: still });
        cleanups.push(() => m.destroy());
      })
      .catch(() => {
        if (!disposed && !signal.aborted) onError?.();
      });
  }
  function locked(expired = false) {
    active = false;
    clear();
    root.innerHTML = lockedHTML;
    $('.session-expired').hidden = !expired;
    pond('#locked-pond', {
      count: innerWidth < 640 ? 4 : 6,
      size: innerWidth < 640 ? [110, 180] : [150, 240],
      opacity: 0.85,
      flee: 160,
      avoid: () => [relative($('#locked-card'), $('#locked-pond'), 0.55)],
      splashTarget: $('#locked'),
      canSplash: (e) => !(e.target as Element).closest('#locked-card'),
    });
    mark('#locked-mark', true);
  }
  function relative(el: HTMLElement, canvas: HTMLElement, dim: number) {
    const a = el.getBoundingClientRect(),
      b = canvas.getBoundingClientRect();
    return {
      x: a.left - b.left,
      y: a.top - b.top,
      w: a.width,
      h: a.height,
      dim,
    };
  }
  const loader = orbitLoader(56);
  const existingLoader = root.querySelector<HTMLElement>('#loader');
  if (existingLoader) {
    const status =
      existingLoader.querySelector('p') ?? document.createElement('p');
    status.textContent = 'Opening your shelf…';
    existingLoader.replaceChildren(loader, status);
  } else {
    root.innerHTML =
      '<section class="loading" id="loading"><div class="loading-inner" id="loader"><p>Opening your shelf…</p></div></section>';
    $('#loader').prepend(loader);
  }
  cleanups.push(() => loader.destroy());
  let session: Partial<Omit<SessionInfo, 'authenticated' | 'csrfToken'>> & {
    authenticated: boolean;
    csrfToken: string;
  };
  try {
    const response = await dependencies.fetch('/api/session', {
      credentials: 'same-origin',
      priority: 'high',
    } as RequestInit);
    if (disposed) return destroy;
    if (response.status === 401 || response.status === 403) {
      locked();
      return destroy;
    }
    if (!response.ok)
      throw new Error(
        'The host may be offline or your session could not be checked.',
      );
    session = await response.json();
    if (!session.authenticated || !session.csrfToken) {
      locked();
      return destroy;
    }
  } catch (error) {
    if (disposed) return destroy;
    $('#loader p').textContent =
      `The host may be offline or your session could not be checked. ${(error as Error).message}`;
    $('#loader').insertAdjacentHTML(
      'beforeend',
      '<button class="btn btn-primary" id="retry-connection">Try again</button>',
    );
    listen(
      $('#retry-connection'),
      'click',
      () => void createDashboard(root, dependencies),
    );
    return destroy;
  }
  clear();
  root.innerHTML = shelfHTML;
  active = true;
  $('#shelf-app').hidden = false;
  const avatar = $('#avatar');
  if (session.name) {
    $('#account-name').textContent = session.name;
    avatar.textContent = [...session.name][0];
  }
  if (session.picture) {
    const photo = new Image();
    photo.alt = '';
    photo.onload = () => avatar.replaceChildren(photo);
    photo.src = session.picture;
  }
  const app = $('#shelf-app'),
    sel = new Selection();
  const isTextView = () =>
    app.dataset.view !== 'settings' && app.dataset.tab === 'text';
  const isInboxView = () =>
    app.dataset.view === 'shelf' &&
    (app.dataset.tab === 'inbox' ||
      (app.dataset.tab === 'transfers' && innerWidth >= 1180));
  let shelf: Shelf = {
      files: [],
      usedBytes: 0,
      reservedBytes: 0,
      budgetBytes: 0,
    },
    sort: Sort = null,
    emptyMark = false,
    listed = false,
    bootingText = false;
  const renderRows = () => {
    if (!active) return;
    renderInbox();
    renderSelection();
  };
  const deletes = deleteQueue({
    remove: (id) =>
      request(`/api/files/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    removeMany: async (ids) => {
      const response = await request('/api/files/delete', {
        method: 'POST',
        body: { ids },
      });
      const answer = (await response
        .json()
        .catch(() => null)) as FilesDeleted | null;
      if (!Array.isArray(answer?.failed))
        throw new Error(
          'The host could not complete that request. Please try again.',
        );
      return answer.failed;
    },
    render: renderRows,
    tick: (ids, seconds) => {
      for (const id of ids) {
        const c = Array.from(
          root.querySelectorAll<HTMLElement>('[data-clock]'),
        ).find((el) => el.dataset.clock === id);
        if (c) c.textContent = `${seconds}s`;
      }
    },
  });
  const hidden = (id: string) => !!deletes.get(id)?.bulk;
  const counting = deletes.has;
  const selectable = () => {
    const live = new Set(shelf.files.map((f) => f.id));
    return [...root.querySelectorAll<HTMLElement>('#groups .row')]
      .map((row) => row.dataset.id!)
      .filter((id) => live.has(id) && !counting(id));
  };
  const downloads = new Set<() => void>();
  cleanups.push(() => {
    deletes.destroy();
    for (const cancel of downloads) cancel();
  });
  let leaving = false;
  listen(window, 'pagehide', () => {
    gestures.cancel();
    leaving = true;
    deletes.flush();
    texts.flush();
    direct.destroy();
    leaving = false;
    closeToast();
  });
  const transfers = createTransferView(root);
  cleanups.push(transfers.destroy);
  const mainPond = pond('#pond', {
    count: innerWidth < 640 ? 2 : 4,
    size: innerWidth < 640 ? [80, 130] : [110, 190],
    font: 11,
    flee: 130,
    avoid: () => [
      relative($('#composer'), $('#pond'), 0.32),
      relative($('.lede'), $('#pond'), 0.1),
      relative($('.search'), $('#pond'), 0.1),
    ],
    splashTarget: $('#pond-zone'),
    canSplash: (e) =>
      !(e.target as Element).closest('#composer, button, a, input'),
  });
  const textPond = pond('#text-pond', {
    count: innerWidth < 640 ? 2 : 3,
    size: innerWidth < 640 ? [80, 130] : [110, 190],
    font: 11,
    opacity: 0.9,
    speed: 0.8,
    ripples: false,
    flee: 130,
    avoid: () => [
      relative($('#text-draft'), $('#text-pond'), 0),
      relative($('#text-form'), $('#text-pond'), 0.32),
      relative($('#text-items'), $('#text-pond'), 0.08),
      relative($('#text-empty'), $('#text-pond'), 0.08),
      relative($('#text-error'), $('#text-pond'), 0.08),
    ],
    pointerTarget: $('#text-shelf'),
    splashTarget: $('#text-shelf'),
    canSplash: (e) =>
      !(e.target as Element).closest('form,article,button,a,textarea'),
  });
  const stillPond = () => {
    for (const [p, visible] of [
      [
        mainPond,
        app.dataset.view !== 'settings' &&
          (app.dataset.tab === 'inbox' ||
            (innerWidth >= 1180 && app.dataset.tab === 'transfers')),
      ],
      [textPond, app.dataset.view !== 'settings' && app.dataset.tab === 'text'],
    ] as const) {
      if (!p) continue;
      p.still = offline || reduced() || !visible;
      if (p.still) {
        p.stop();
        if (visible) p.paintStill();
      } else p.start();
    }
  };
  cleanups.push(onMotionChange(stillPond));
  listen(window, 'resize', stillPond);
  listen(window, 'scroll', () => {
    if (
      textPond?.still &&
      app.dataset.tab === 'text' &&
      app.dataset.view !== 'settings'
    )
      textPond.paintStill();
  });
  const auto = new AutoRefresh(async () => {
    const results = await Promise.allSettled([
      inbox(),
      isTextView() && texts.refresh(),
    ]);
    const failures = results.filter((result) => result.status === 'rejected');
    if (failures.length) {
      if (
        failures.some(
          ({ reason }) =>
            reason?.name !== 'AbortError' && isOffline(reason?.status),
        )
      )
        setOffline(true);
      throw failures[0].reason;
    }
    setOffline(false);
  });
  function applyShelf(result: Shelf) {
    const known = new Set(shelf.files.map((f) => f.id));
    const hadFiles = shelf.files.length > 0;
    const previousDays = shelf.retentionDays;
    listed = true;
    shelf = result;
    retention.listed(previousDays);
    texts.setCount(result.textCount);
    for (const id of sel.ids)
      if (!shelf.files.some((f) => f.id === id)) sel.ids.delete(id);
    renderInbox();
    renderSelection();
    renderUsage();
    if (hadFiles)
      for (const row of root.querySelectorAll<HTMLElement>('#groups .row'))
        if (!known.has(row.dataset.id!)) row.classList.add('arrived');
  }
  async function inbox() {
    const result: Shelf = await (
      await request('/api/files', { listing: true })
    )
      .json()
      .catch((error) => {
        setOffline(true);
        throw error;
      });
    if (!active) return;
    applyShelf(result);
  }
  const retry = new OfflineRetry(async () => {
    await auto.now();
    if (auto.error) throw auto.error;
  });
  cleanups.push(() => {
    auto.destroy();
    retry.destroy();
  });
  function setOffline(on: boolean) {
    if (!active) return;
    offline = on;
    app.classList.toggle('is-offline', on);
    $('#offline').hidden = !on;
    document.title = on ? 'Offline · Storagi' : 'Storagi';
    stillPond();
    if (on && !retry.active) retry.start();
    else if (!on) retry.stop();
    renderFresh();
  }
  const request = createRequest({
    fetch: dependencies.fetch,
    csrf: () => session.csrfToken,
    onLocked: () => locked(true),
    onOffline: setOffline,
    keepalive: () => leaving,
  });
  const direct = createDirectClient(request);
  cleanups.push(direct.destroy);
  const texts = createTextShelf(root, request, toast, () =>
    bootingText ? Promise.resolve() : auto.now(),
  );
  cleanups.push(texts.destroy);
  const agents = createAgents(root, request);
  cleanups.push(agents.destroy);
  function renderFresh() {
    if (!active) return;
    const lastGood = auto.last ? clock(auto.last) : '—';
    $('#fresh').classList.toggle('busy', auto.busy);
    $('#fresh').classList.toggle('off', offline && !auto.busy);
    $('#fresh-text').innerHTML = auto.busy
      ? '<span class="fresh-long">Refreshing</span>…'
      : offline
        ? `Offline<span class="fresh-long"> · last good ${lastGood}</span>`
        : `<span class="fresh-long">Updated </span>${lastGood}<span class="fresh-long"> · next in ${auto.remaining}s</span>`;
    $('#last-good').textContent = lastGood;
    $('#retry-in').textContent = retry.busy
      ? 'retrying…'
      : `retrying in ${retry.remaining}s`;
    $('#refresh').setAttribute(
      'aria-label',
      `Refresh now (auto-refresh in ${auto.remaining} seconds)`,
    );
  }
  listen(auto, 'change', renderFresh);
  listen(retry, 'change', renderFresh);
  const visible = () =>
    sortFiles(
      shelf.files.filter(
        (f) =>
          !hidden(f.id) &&
          f.name
            .toLocaleLowerCase()
            .includes(
              $<HTMLInputElement>('#search').value.trim().toLocaleLowerCase(),
            ),
      ),
      sort,
    );
  function renderInbox() {
    if (active) gestures.render();
  }
  function updateRow(el: HTMLElement) {
    const id = el.dataset.id!,
      state = deletes.get(id),
      acts = el.querySelector<HTMLElement>('.acts')!;
    if (state?.bulk || acts.dataset.state === (state?.state ?? '')) return;
    const f = shelf.files.find((f) => f.id === id);
    if (!f) return;
    const fresh = document.createElement('div');
    fresh.innerHTML = row(
      f,
      shelf.files.some((x) => x !== f && x.name === f.name),
    );
    el.classList.toggle('ghost', counting(id));
    acts.replaceWith(fresh.querySelector('.acts')!);
    syncRow(el);
  }
  function drawInbox() {
    const before = preview.snapshot();
    const files = visible(),
      all = shelf.files.filter((f) => !hidden(f.id));
    const focus = (document.activeElement as HTMLElement)?.dataset.key;
    const names = new Map<string, number>();
    for (const f of shelf.files)
      names.set(f.name, (names.get(f.name) ?? 0) + 1);
    $('#groups').innerHTML = [...groupFiles(files, sort)]
      .map(
        ([day, list]) =>
          `<div class="group${sort ? ' flat' : ''}">${day ? `<h3>${esc(day)}</h3>` : ''}${list.map((f) => row(f, (names.get(f.name) ?? 0) > 1)).join('')}</div>`,
      )
      .join('');
    if (focus) {
      const keyed = Array.from(
        root.querySelectorAll<HTMLElement>('[data-key]'),
      );
      (
        keyed.find((el) => el.dataset.key === focus) ??
        keyed.find((el) => el.dataset.key === focus.replace(/^[dx]-/, 'u-'))
      )?.focus();
    }
    for (const b of root.querySelectorAll<HTMLElement>('.sort')) {
      const on = sort?.key === b.dataset.sort;
      b.classList.toggle('on', on);
      b.querySelector('.dir')!.textContent = on
        ? sort!.dir > 0
          ? '↑'
          : '↓'
        : '';
      const key = b.dataset.sort as SortKey,
        label = sortWords[key][0];
      b.setAttribute(
        'aria-label',
        on
          ? `${label}, sorted ${sortWords[key][sort!.dir > 0 ? 1 : 2]}`
          : `Sort by ${label.toLowerCase()}`,
      );
    }
    $('#sort-clear').hidden = !sort;
    $('.list-head').hidden = !all.length;
    $('#empty').hidden = !listed || !!all.length || offline;
    $('#no-match').hidden = !all.length || !!files.length;
    $('#no-match').textContent =
      `No filenames match “${$<HTMLInputElement>('#search').value}”. Press Esc to clear the search.`;
    $('#nav-files').textContent = String(all.length);
    if (listed && !all.length && !offline && !emptyMark) {
      emptyMark = true;
      mark('#koi-mark', false, () => {
        emptyMark = false;
      });
    }
    preview.rendered(before);
    syncRows();
  }
  function row(f: ShelfFile, duplicate: boolean) {
    const id = esc(f.id),
      n = esc(duplicate ? `${f.name} · copy ${shortId(f.id)}` : f.name),
      expired = +new Date(f.expiresAt) <= Date.now(),
      left = daysLeft(f),
      state = deletes.get(f.id),
      [base, type] = splitName(f.name);
    const exp = expired ? 'Expired' : `${left} d left`,
      cls = expired ? 'gone' : left <= 3 ? 'soon' : '';
    const actions =
      state?.state === 'confirm'
        ? `<div class="morph"><span class="m-ask">Delete copy?</span><button data-cancel="${id}" data-key="k-${id}">Cancel</button><button class="m-confirm" data-confirm="${id}">Delete</button></div>`
        : state?.state === 'deleting'
          ? '<div class="morph"><span class="m-quiet"><i class="spin"></i>Deleting</span></div>'
          : state?.state === 'deleted'
            ? `<div class="morph"><span class="m-ok">✓ Deleted</span><button data-undo="${id}" data-key="u-${id}">Undo</button><span class="m-clock" data-clock="${id}">${state.left}s</span></div>`
            : `${expired ? '' : `<a class="icon-btn" href="/api/files/${encodeURIComponent(f.id)}/download" download data-dl="${id}" data-key="d-${id}" draggable="false" aria-label="Download ${n}" title="Download">${downIcon}</a>`}<button class="icon-btn" data-del="${id}" data-key="x-${id}" aria-label="Delete ${n}" title="Delete this copy">${trashIcon}</button>`;
    return `<div class="row${counting(f.id) ? ' ghost' : ''}" data-id="${id}"><label class="lead"><input type="checkbox" class="check" data-key="c-${id}" aria-label="Select ${n}"></label><div class="name"><strong${expired || previewPref() === 'off' || !previewKind(f.name) ? ` title="${esc(f.name)}"` : ''}>${esc(base)}</strong>${duplicate ? `<span class="copy">copy ${esc(shortId(f.id))}</span>` : ''}</div><span class="cell type">${esc(type)}</span><span class="cell size">${bytes(f.size)}</span><span class="cell ${cls}">${exp}</span><span class="meta-phone">${type ? `<span>${esc(type)}</span>` : ''}<span class="size">${bytes(f.size)}</span><span class="${cls}">${exp}</span></span><div class="acts${state ? ' engaged' : ''}" data-state="${state?.state ?? ''}">${actions}</div></div>`;
  }
  function focusKey(key: string) {
    Array.from(root.querySelectorAll<HTMLElement>('[data-key]'))
      .find((el) => el.dataset.key === key)
      ?.focus();
  }
  function syncRow(row: HTMLElement) {
    const on = sel.ids.has(row.dataset.id!);
    row.classList.toggle('selected', on);
    row.querySelector<HTMLInputElement>('.check')!.checked = on;
  }
  function syncRows() {
    root.querySelectorAll<HTMLElement>('#groups .row').forEach(syncRow);
    const state = sel.allState(selectable()),
      all = $<HTMLInputElement>('#select-all');
    all.checked = state === 'all';
    all.indeterminate = state === 'some';
    $('#inbox').classList.toggle('selecting', !!sel.ids.size);
  }
  function renderSelection() {
    const files = shelf.files.filter((f) => sel.ids.has(f.id));
    $('#select-bar').classList.toggle('out', !files.length);
    document.body.classList.toggle('selecting', !!files.length);
    const count = $('#sel-count');
    if (count.textContent !== String(files.length)) {
      count.textContent = String(files.length);
      count.classList.remove('bump');
      void count.offsetWidth;
      count.classList.add('bump');
    }
    $('#sel-size').textContent = bytes(files.reduce((n, f) => n + f.size, 0));
    $<HTMLButtonElement>('#sel-download').disabled = files.every(
      (f) => +new Date(f.expiresAt) <= Date.now(),
    );
  }
  function renderUsage() {
    $('#used').textContent = bytes(shelf.usedBytes);
    $('#budget').textContent = bytes(shelf.budgetBytes, 0);
    const meter = $('#meter'),
      n = blockCount(meter),
      ratio = (v: number) =>
        shelf.budgetBytes > 0
          ? Math.min(n, Math.round((v / shelf.budgetBytes) * n))
          : 0;
    const used = ratio(shelf.usedBytes),
      held = Math.min(n - used, ratio(shelf.reservedBytes));
    blocks(meter, [
      [used, 'u'],
      [held, 'r'],
      [n - used - held, 'f'],
    ]);
    meter.setAttribute(
      'aria-label',
      `${bytes(shelf.usedBytes + shelf.reservedBytes)} of ${bytes(shelf.budgetBytes)}, including reserved uploads`,
    );
    $('#reserved').textContent =
      `${bytes(Math.max(0, shelf.budgetBytes - shelf.usedBytes - shelf.reservedBytes))} free${shelf.reservedBytes ? `\n${bytes(shelf.reservedBytes, 0)} reserved for uploads` : ''}`;
    $('#full-shelf').hidden =
      shelf.usedBytes + shelf.reservedBytes < shelf.budgetBytes;
  }
  function deleteFiles(ids: string[], bulk = false) {
    if (!isInboxView()) return;
    const batch = deletes.queue(ids, {
      bulk,
      done: (removed, error) => {
        shelf.files = shelf.files.filter((f) => !removed.includes(f.id));
        if (!active) return;
        if (error) toast((error as Error).message);
        void auto.now();
      },
    });
    if (!batch) {
      if (bulk) sel.clear();
      return;
    }
    for (const id of batch.ids) sel.ids.delete(id);
    renderRows();
    if (!bulk) return;
    const n = batch.ids.length;
    toast(`${n} ${n === 1 ? 'copy' : 'copies'} deleted`, {
      action: 'Undo',
      onAction: () => {
        if (batch.undo()) renderRows();
      },
      ms: GRACE_SECONDS * 1000,
      clockFrom: GRACE_SECONDS,
    });
  }
  const gestures = rowGestures({
    groups: $('#groups'),
    selection: sel,
    order: selectable,
    engaged: (id) => !!deletes.get(id),
    remove: (id) => deleteFiles([id]),
    draw: drawInbox,
    update: updateRow,
    signal: events.signal,
  });
  cleanups.push(gestures.destroy);
  listen(sel, 'change', () => {
    if (!isInboxView()) sel.ids.clear();
    for (const id of sel.ids) if (counting(id)) sel.ids.delete(id);
    syncRows();
    renderSelection();
  });
  listen($('#groups'), 'click', (e: MouseEvent) => {
    if (!isInboxView()) {
      e.preventDefault();
      return;
    }
    const t = e.target as HTMLElement,
      row = t.closest<HTMLElement>('.row');
    if (!row) return;
    const id = row.dataset.id!,
      f = shelf.files.find((f) => f.id === id);
    if (!f) {
      e.preventDefault();
      return;
    }
    if (t.closest('.lead')) {
      if (counting(id) || !t.matches('.check')) e.preventDefault();
      if (!counting(id)) sel.toggle(id, selectable(), e.shiftKey);
      return;
    }
    const b = t.closest<HTMLElement>(
      '[data-dl],[data-del],[data-cancel],[data-confirm],[data-undo]',
    );
    if (!b) return;
    if (counting(id) && !b.hasAttribute('data-undo')) {
      e.preventDefault();
      return;
    }
    if (b.hasAttribute('data-dl')) {
      download(e, f);
      return;
    }
    e.preventDefault();
    if (b.hasAttribute('data-del')) {
      deletes.confirm(id);
      renderInbox();
      focusKey(`k-${id}`);
    } else if (b.hasAttribute('data-cancel')) {
      deletes.cancel(id);
      renderInbox();
      focusKey(`x-${id}`);
    } else if (b.hasAttribute('data-confirm')) {
      deleteFiles([id]);
      focusKey(`u-${id}`);
    } else {
      if (deletes.undo(id)) renderRows();
      focusKey(`x-${id}`);
    }
  });
  const preview = createHoverPreview($('#groups'), $('#hover-preview'), {
    fileFor: (id) => shelf.files.find((f) => f.id === id),
    counting,
    gesturing: () => gestures.busy(),
    fetch: dependencies.fetch,
  });
  cleanups.push(preview.destroy);
  listen($('.list-head'), 'click', (e: MouseEvent) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-sort]');
    if (b) {
      sort = nextSort(sort, b.dataset.sort as SortKey);
      renderInbox();
    }
  });
  listen($('#sort-clear'), 'click', () => {
    sort = null;
    renderInbox();
    $('.sort').focus();
  });
  listen($('#select-all'), 'click', () => {
    const ids = selectable();
    sel.set(sel.allState(ids) === 'all' ? [] : ids);
  });
  listen($('#search'), 'input', () =>
    app.dataset.tab === 'text'
      ? texts.search($<HTMLInputElement>('#search').value)
      : renderInbox(),
  );
  listen($('#refresh'), 'click', () => void auto.now());
  listen($('#retry'), 'click', () => void retry.now());
  listen($('#sel-clear'), 'click', () => sel.clear());
  listen($('#sel-delete'), 'click', () => {
    deleteFiles([...sel.ids], true);
    sel.clear();
  });
  listen($('#sel-download'), 'click', () => {
    if (!isInboxView()) return;
    for (const f of shelf.files.filter(
      (f) => sel.ids.has(f.id) && +new Date(f.expiresAt) > Date.now(),
    ))
      browserDownload(f);
    sel.clear();
    toast('Downloading in your browser. Allow multiple downloads if asked.');
  });
  function browserDownload(f: ShelfFile) {
    openTransfers();
    const a = document.createElement('a');
    a.href = `/api/files/${encodeURIComponent(f.id)}/download`;
    a.download = f.name;
    document.body.append(a);
    a.click();
    a.remove();
  }
  function bufferedWriter(writable: Writable, threshold = 2 * 1024 * 1024) {
    let chunks: Uint8Array[] = [];
    let buffered = 0;
    async function flush() {
      if (!buffered) return;
      const batch = chunks;
      const total = buffered;
      chunks = [];
      buffered = 0;
      if (batch.length === 1) {
        await writable.write(batch[0]);
        return;
      }
      const merged = new Uint8Array(total);
      let offset = 0;
      for (const chunk of batch) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
      }
      await writable.write(merged);
    }
    async function write(chunk: Uint8Array) {
      if (!chunk.byteLength) return;
      chunks.push(chunk);
      buffered += chunk.byteLength;
      if (buffered >= threshold) await flush();
    }
    return { write, flush };
  }
  function download(event: MouseEvent, f: ShelfFile) {
    const picker = (window as Window & { showSaveFilePicker?: SavePicker })
      .showSaveFilePicker;
    if (!picker) {
      if (direct.supported() && f.size > 0 && f.size <= 64 * 1024 * 1024) {
        event.preventDefault();
        void blobDirectDownload(f);
        return;
      }
      openTransfers();
      toast('Downloading in your browser');
      return;
    }
    event.preventDefault();
    const handle = picker({ suggestedName: f.name });
    void streamDownload(handle, f);
  }
  async function blobDirectDownload(f: ShelfFile) {
    const controller = new AbortController();
    const t = transfers.add(f.name, f.size, 'down');
    const cancel = () => {
      controller.abort();
      t.state = 'cancelled';
      transfers.render(t);
    };
    t.action = cancel;
    transfers.render(t);
    openTransfers();
    downloads.add(cancel);
    const chunks: Uint8Array[] = [];
    try {
      await direct.download(f.id, 0, {
        signal: controller.signal,
        onReady(info) {
          t.size = info.size;
          t.state = 'downloading';
          t.metrics.progress(0, t.size);
          transfers.render(t);
        },
        onChunk(chunk) {
          if (controller.signal.aborted)
            throw new DOMException('Cancelled', 'AbortError');
          chunks.push(chunk);
          t.sent += chunk.byteLength;
          t.metrics.progress(t.sent, t.size);
          transfers.render(t);
        },
      });
      if (controller.signal.aborted || !active) return;
      const url = URL.createObjectURL(new Blob(chunks as BlobPart[]));
      const a = document.createElement('a');
      a.href = url;
      a.download = f.name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      t.state = 'done';
      t.sent = t.size;
      transfers.render(t);
    } catch (error) {
      const cancelled =
        controller.signal.aborted || (error as Error).name === 'AbortError';
      if (cancelled || !active) return;
      if (error instanceof DirectError) {
        if (error.status === 401 || error.status === 403) {
          locked(true);
          return;
        }
        if (error.status === 404 || error.status === 410) {
          t.state = 'error';
          t.message =
            'This copy has expired or was removed. Refresh your Inbox.';
          transfers.render(t);
          toast(t.message);
          return;
        }
      }
      transfers.remove(t);
      browserDownload(f);
      toast('Downloading in your browser');
    } finally {
      downloads.delete(cancel);
    }
  }
  async function streamDownload(handle: ReturnType<SavePicker>, f: ShelfFile) {
    const controller = new AbortController();
    const GONE = 'This copy has expired or was removed. Refresh your Inbox.';
    const RANGE_CHUNK = 4 * 1024 * 1024;
    const RANGE_MIN_SIZE = 8 * 1024 * 1024;
    const RANGE_CONCURRENCY = 4;
    let writable: Writable | undefined,
      t: ReturnType<typeof transfers.add> | undefined;
    const cancel = () => {
      controller.abort();
      void writable?.abort().catch(() => {});
      if (t) {
        t.state = 'cancelled';
        transfers.render(t);
      }
    };
    downloads.add(cancel);
    try {
      const file = await handle;
      if (!active) return;
      t = transfers.add(f.name, f.size, 'down');
      t.action = cancel;
      transfers.render(t);
      openTransfers();
      writable = await file.createWritable();
      if (controller.signal.aborted || !active) {
        await writable.abort();
        return;
      }
      const writer = bufferedWriter(writable, 2 * 1024 * 1024);
      const transfer = t;
      let received = 0;
      let etag = '';
      let total = f.size;
      let completed = false;

      const pipeBody = async (response: Response) => {
        if (!response.body) {
          const buf = new Uint8Array(await response.arrayBuffer());
          if (controller.signal.aborted)
            throw new DOMException('Cancelled', 'AbortError');
          if (buf.byteLength) {
            await writer.write(buf);
            received += buf.byteLength;
            transfer.sent = received;
            transfer.metrics.progress(transfer.sent, transfer.size);
            transfers.render(transfer);
          }
          return;
        }
        const reader = response.body.getReader();
        while (true) {
          const { done, value } = await reader.read().catch((error) => {
            if (!controller.signal.aborted) setOffline(true);
            throw error;
          });
          if (done) break;
          if (controller.signal.aborted)
            throw new DOMException('Cancelled', 'AbortError');
          await writer.write(value);
          received += value.byteLength;
          transfer.sent = received;
          transfer.metrics.progress(transfer.sent, transfer.size);
          transfers.render(transfer);
        }
      };

      if (direct.supported()) {
        try {
          await direct.download(f.id, 0, {
            signal: controller.signal,
            onReady(info) {
              total = info.size;
              etag = info.etag;
              transfer.size = total;
              transfer.state = 'downloading';
              transfer.metrics.progress(0, transfer.size);
              transfers.render(transfer);
            },
            async onChunk(chunk) {
              if (controller.signal.aborted)
                throw new DOMException('Cancelled', 'AbortError');
              await writer.write(chunk);
              received += chunk.byteLength;
              transfer.sent = received;
              transfer.metrics.progress(transfer.sent, transfer.size);
              transfers.render(transfer);
            },
          });
          completed = true;
        } catch (error) {
          if (
            controller.signal.aborted ||
            (error as Error).name === 'AbortError'
          )
            throw error;
          if (error instanceof DirectError) {
            if (error.status === 401 || error.status === 403) {
              locked(true);
              throw new Error('Your session expired. Sign in again.');
            }
            if (error.status === 404 || error.status === 410)
              throw new Error(GONE);
          } else if (error instanceof DirectTransportError) {
            if (error.etag) etag = error.etag;
            if (error.size) total = error.size;
          } else {
            throw error;
          }
        }
      }

      if (!completed && received > 0 && total > 0 && received >= total) {
        if (received > total)
          throw new Error('Download exceeded expected size.');
        completed = true;
      }

      if (!completed) {
        const downloadUrl = `/api/files/${encodeURIComponent(f.id)}/download`;
        if (received === 0 && f.size < RANGE_MIN_SIZE) {
          const response = await request(downloadUrl, {
            signal: controller.signal,
            gone: GONE,
          });
          if (!response.body)
            throw new Error('This browser could not stream the download.');
          transfer.size =
            Number(response.headers.get('Content-Length')) || f.size;
          transfer.state = 'downloading';
          transfer.metrics.progress(0, transfer.size);
          transfers.render(transfer);
          await pipeBody(response);
        } else {
          const firstEnd =
            total > 0
              ? Math.min(total - 1, received + RANGE_CHUNK - 1)
              : received + RANGE_CHUNK - 1;
          const first = await request(downloadUrl, {
            headers: {
              Range: `bytes=${received}-${firstEnd}`,
              ...(etag ? { 'If-Range': etag } : {}),
            },
            signal: controller.signal,
            gone: GONE,
          });
          if (first.status === 200) {
            if (received > 0)
              throw new Error(
                'This copy changed during download. Please retry.',
              );
            if (!first.body)
              throw new Error('This browser could not stream the download.');
            transfer.size =
              Number(first.headers.get('Content-Length')) || f.size;
            transfer.state = 'downloading';
            transfer.metrics.progress(0, transfer.size);
            transfers.render(transfer);
            await pipeBody(first);
          } else if (first.status === 206) {
            const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(
              first.headers.get('Content-Range') ?? '',
            );
            if (!match)
              throw new Error('The host returned an invalid download range.');
            const start = Number(match[1]);
            const end = Number(match[2]);
            const parsedTotal = Number(match[3]);
            if (start !== received || end < start || end >= parsedTotal)
              throw new Error(
                'The host returned an unexpected download range.',
              );
            etag = first.headers.get('ETag') ?? etag;
            total = parsedTotal;
            transfer.size = total;
            transfer.state = 'downloading';
            transfer.metrics.progress(transfer.sent, transfer.size);
            transfers.render(transfer);
            await pipeBody(first);
            if (received !== end + 1)
              throw new Error('Download range was truncated.');
            const nextOffset = end + 1;
            if (nextOffset < total) {
              const rangeAbort = new AbortController();
              const onCancel = () => rangeAbort.abort();
              controller.signal.addEventListener('abort', onCancel, {
                once: true,
              });
              const batchSize =
                etag && !etag.startsWith('W/') ? RANGE_CONCURRENCY : 1;
              try {
                for (
                  let cursor = nextOffset;
                  cursor < total;
                  cursor += batchSize * RANGE_CHUNK
                ) {
                  if (rangeAbort.signal.aborted)
                    throw new DOMException('Cancelled', 'AbortError');
                  const ranges: [number, number][] = [];
                  for (let i = 0; i < batchSize; i++) {
                    const chunkStart = cursor + i * RANGE_CHUNK;
                    if (chunkStart >= total) break;
                    ranges.push([
                      chunkStart,
                      Math.min(total - 1, chunkStart + RANGE_CHUNK - 1),
                    ]);
                  }
                  const buffers = await Promise.all(
                    ranges.map(async ([chunkStart, chunkEnd]) => {
                      const expectedLen = chunkEnd - chunkStart + 1;
                      const res = await request(downloadUrl, {
                        headers: {
                          Range: `bytes=${chunkStart}-${chunkEnd}`,
                          ...(etag ? { 'If-Range': etag } : {}),
                        },
                        signal: rangeAbort.signal,
                        gone: GONE,
                      });
                      if (res.status !== 206) {
                        rangeAbort.abort();
                        throw new Error(
                          'This copy changed during download. Please retry.',
                        );
                      }
                      if (
                        res.headers.get('Content-Range') !==
                        `bytes ${chunkStart}-${chunkEnd}/${total}`
                      ) {
                        rangeAbort.abort();
                        throw new Error(
                          'The host returned an unexpected download range.',
                        );
                      }
                      const buf = new Uint8Array(await res.arrayBuffer());
                      if (buf.byteLength !== expectedLen) {
                        rangeAbort.abort();
                        throw new Error('Download range was truncated.');
                      }
                      return buf;
                    }),
                  );
                  for (const buf of buffers) {
                    if (controller.signal.aborted)
                      throw new DOMException('Cancelled', 'AbortError');
                    await writer.write(buf);
                    received += buf.byteLength;
                    transfer.sent = received;
                    transfer.metrics.progress(transfer.sent, transfer.size);
                    transfers.render(transfer);
                  }
                }
              } finally {
                controller.signal.removeEventListener('abort', onCancel);
              }
            }
          } else {
            throw new Error(
              'The host could not complete that download. Please try again.',
            );
          }
        }
      }
      if (controller.signal.aborted) return;
      await writer.flush();
      await writable.close();
      t.state = 'done';
      t.sent = t.size;
      transfers.render(t);
    } catch (error) {
      const cancelled = controller.signal.aborted;
      controller.abort();
      await writable?.abort().catch(() => {});
      if (t && !cancelled && active) {
        t.state = 'error';
        t.message = (error as Error).message;
        transfers.render(t);
        toast(t.message);
      } else if ((error as Error).name !== 'AbortError' && active)
        toast((error as Error).message);
    } finally {
      downloads.delete(cancel);
    }
  }
  function view(name: string) {
    preview.hide();
    if (name !== 'settings') retention.leave();
    if (
      name === 'settings' &&
      app.dataset.view !== 'settings' &&
      !retention.saving()
    ) {
      retention.reset();
      void auto.now();
    }
    if (name === 'settings' && app.dataset.view !== 'settings') agents.reset();
    app.dataset.view = name;
    if (!isInboxView()) sel.clear();
    const settings = name === 'settings';
    texts.activate(!settings && app.dataset.tab === 'text');
    $('#settings').hidden = !settings;
    $('#nav-settings').classList.toggle('is-active', settings);
    for (const item of root.querySelectorAll<HTMLElement>('a[data-tab]')) {
      const selected =
        !settings &&
        (app.dataset.tab === 'text'
          ? item.dataset.tab === 'text'
          : item.dataset.tab === 'inbox' &&
            (innerWidth >= 1180 || app.dataset.tab !== 'transfers'));
      item.classList.toggle('is-active', selected);
      if (selected) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    }
    $('#page-title').textContent = settings
      ? 'Settings'
      : app.dataset.tab === 'text'
        ? 'Text'
        : app.dataset.tab === 'transfers' && innerWidth < 1180
          ? 'Transfers'
          : 'Inbox';
    panel(!app.classList.contains('panel-closed'));
    renderFresh();
    stillPond();
    if (settings && !settingsPond)
      settingsPond = pond('#set-pond', {
        count: 3,
        size: [110, 170],
        font: 10,
        flee: 90,
        pointerTarget: $('#set-pond'),
        splashTarget: $('#set-pond'),
      });
  }
  let settingsPond: KoiPond | undefined;
  const retention = createRetentionSetting(root, request, {
    current: () => shelf.retentionDays,
    onSaved: (days) => {
      shelf.retentionDays = days;
      return auto.now();
    },
    visible: () => app.dataset.view === 'settings',
  });
  cleanups.push(retention.destroy);
  function panel(open: boolean) {
    app.classList.toggle('panel-closed', !open);
    const visible =
      app.dataset.view !== 'settings' &&
      (innerWidth >= 1180
        ? open && app.dataset.tab !== 'text'
        : open && app.dataset.tab === 'transfers');
    $('#nav-transfers').classList.toggle('is-active', visible);
    $('#nav-transfers').setAttribute('aria-expanded', String(visible));
    const details = $('#details');
    if (!visible && details.contains(document.activeElement))
      $('#nav-transfers').focus();
    details.toggleAttribute('inert', !visible);
    details.setAttribute('aria-hidden', String(!visible));
  }
  function tab(name: string) {
    const changed = app.dataset.tab !== name;
    app.dataset.tab = name;
    try {
      if (name === 'text') localStorage.setItem('storagi.shelf', 'text');
      else localStorage.removeItem('storagi.shelf');
    } catch {}
    history.replaceState(
      null,
      '',
      name === 'text' ? '#text' : location.pathname + location.search,
    );
    $('#text-shelf').hidden = name !== 'text';
    const search = $<HTMLInputElement>('#search');
    if (changed) search.value = '';
    search.placeholder = name === 'text' ? 'Search text' : 'Search filenames';
    search.setAttribute('aria-label', search.placeholder);
    search.title = `${search.placeholder} ( / )`;
    if (name === 'text') texts.search(search.value);
    else renderInbox();
    view('shelf');
  }
  function openTransfers() {
    if (innerWidth >= 1180) {
      if (app.dataset.tab === 'text') tab('inbox');
      view('shelf');
      panel(true);
    } else {
      tab('transfers');
      panel(true);
    }
  }
  function closeSheet() {
    if ($('#sheet').hidden) return;
    $('#side').append($('#sheet-slot .nav'), $('#sheet-slot .side-foot'));
    $('#sheet').hidden = true;
    $('#sheet').style.transform = '';
    $('#menu-btn').setAttribute('aria-expanded', 'false');
  }
  function crumbMenu(open: boolean) {
    const menu = $('#crumb-menu');
    if (!open && menu.contains(document.activeElement)) $('#crumb-btn').focus();
    menu.hidden = !open;
    $('#crumb-btn').setAttribute('aria-expanded', String(open));
  }
  listen($('#crumb-btn'), 'click', () => crumbMenu($('#crumb-menu').hidden));
  listen(document, 'focusin', (e: FocusEvent) => {
    if (!(e.target as Element).closest('.crumb')) crumbMenu(false);
  });
  function showSheet() {
    if (!$('#sheet').hidden) return;
    $('#sheet-slot').append($('#side .nav'), $('#side .side-foot'));
    $('#sheet').hidden = false;
    $('#menu-btn').setAttribute('aria-expanded', 'true');
  }
  listen($('#menu-btn'), 'click', () => {
    showSheet();
    $('#sheet').style.transform = '';
    $('#sheet-close').focus();
  });
  listen($('#sheet-close'), 'click', () => {
    closeSheet();
    $('#menu-btn').focus();
  });
  menuDrag({
    app,
    sheet: $('#sheet'),
    busy: () => gestures.busy(),
    show: showSheet,
    hide: closeSheet,
    opened: () => $('#sheet').focus(),
    signal: events.signal,
  });
  listen(root, 'click', (e: MouseEvent) => {
    const b = (e.target as Element).closest<HTMLElement>(
      'a[data-tab],button[data-tab],a[data-view],button[data-view],.brand',
    );
    if (!b) return;
    e.preventDefault();
    const fromSheet = !$('#sheet').hidden;
    closeSheet();
    crumbMenu(false);
    if (b.dataset.view) view(b.dataset.view);
    else if (b.id === 'nav-transfers') {
      if (b.getAttribute('aria-expanded') === 'true') {
        panel(false);
        if (app.dataset.tab === 'transfers') tab('inbox');
      } else openTransfers();
    } else if (b.dataset.tab === 'transfers') {
      openTransfers();
    } else {
      tab(b.dataset.tab ?? 'inbox');
      if (b.classList.contains('brand'))
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    if (fromSheet) $('#page-title').focus();
  });
  function switches() {
    $('#koi-switch').setAttribute(
      'aria-checked',
      String(motionPref() === 'swim'),
    );
    $('#gesture-switch').setAttribute(
      'aria-checked',
      String(gesturePref() === 'on'),
    );
    $('#preview-switch').setAttribute(
      'aria-checked',
      String(previewPref() === 'on'),
    );
    app.classList.toggle('gestures', gesturePref() === 'on');
  }
  listen($('#koi-switch'), 'click', () => {
    setMotionPref(reduced() ? 'swim' : 'static');
    switches();
  });
  listen($('#preview-switch'), 'click', () => {
    setPreviewPref(previewPref() === 'on' ? 'off' : 'on');
    switches();
    renderInbox();
  });
  listen($('#gesture-switch'), 'click', () => {
    setGesturePref(gesturePref() === 'on' ? 'off' : 'on');
    switches();
  });
  switches();
  const closeSignout = () => {
    $('#signout-pop').hidden = true;
    $('#sign-out').setAttribute('aria-expanded', 'false');
  };
  listen($('#sign-out'), 'click', () => {
    if (!$('#signout-pop').hidden) return closeSignout();
    const count = (dir: string) =>
        transfers.open().filter((t) => t.dir === dir).length,
      up = count('up'),
      down = count('down');
    const parts = [
      up && `${up} upload${up > 1 ? 's' : ''}`,
      down && `${down} download${down > 1 ? 's' : ''}`,
    ].filter(Boolean);
    $('#signout-note').textContent = parts.length
      ? `${parts.join(' and ')} will stop.`
      : 'Your files stay on the shelf.';
    $('#signout-pop').hidden = false;
    $('#sign-out').setAttribute('aria-expanded', 'true');
    $('#signout-cancel').focus();
  });
  listen($('#signout-cancel'), 'click', () => {
    closeSignout();
    $('#sign-out').focus();
  });
  listen($('#signout-confirm'), 'click', async () => {
    try {
      await request('/auth/logout', { method: 'POST' });
      if (active) locked();
    } catch (error) {
      if (active) {
        closeSignout();
        toast((error as Error).message);
      }
    }
  });
  listen(document, 'pointerdown', (e: PointerEvent) => {
    if (!(e.target as Element).closest('#signout-pop,#sign-out'))
      closeSignout();
    if (!(e.target as Element).closest('.crumb')) crumbMenu(false);
  });
  listen(window, 'keydown', (e: KeyboardEvent) => {
    if (!active || root.querySelector('dialog[open]')) return;
    if (retention.takesKey(e)) return;
    const typing =
      e.target instanceof Element &&
      (e.target.matches('input,textarea,select,[contenteditable]') ||
        retention.owns(e.target));
    if (e.key === '/' && !typing) {
      e.preventDefault();
      $('#search').focus();
    } else if (
      e.key.toLowerCase() === 'u' &&
      !typing &&
      !e.ctrlKey &&
      !e.metaKey
    )
      $('#picker').click();
    else if (e.key === 'Escape' && !$('#crumb-menu').hidden) crumbMenu(false);
    else if (e.key === 'Escape') {
      preview.dismiss();
      if (e.target === $('#search') && $<HTMLInputElement>('#search').value)
        $<HTMLInputElement>('#search').value = '';
      else {
        closeSheet();
        closeSignout();
        sel.clear();
        deletes.cancel();
      }
      if (app.dataset.tab === 'text')
        texts.search($<HTMLInputElement>('#search').value);
      else renderInbox();
    } else if (
      isInboxView() &&
      (e.ctrlKey || e.metaKey) &&
      e.key.toLowerCase() === 'a' &&
      !typing
    ) {
      e.preventDefault();
      sel.set(selectable());
    }
  });
  cleanups.push(
    setupTransfers(root, session.csrfToken, {
      refresh: () => auto.now(),
      retentionDays: () => shelf.retentionDays ?? session.retentionDays ?? 30,
      notice: (message) => toast(message),
      expired: () => locked(true),
      offline: () => setOffline(true),
      view: transfers,
      direct,
      fetch: dependencies.fetch,
      queued: (n) => {
        openTransfers();
        toast(`${n} ${n === 1 ? 'file' : 'files'} queued`, {
          action: 'View',
          onAction: openTransfers,
        });
      },
    }),
  );
  bootingText = Boolean(session.shelf && initialTab === 'text');
  tab(initialTab);
  bootingText = false;
  panel(false);
  let wide = innerWidth >= 1180;
  listen(window, 'resize', () => {
    if (innerWidth > 860) crumbMenu(false);
    if (wide === innerWidth >= 1180) return;
    wide = innerWidth >= 1180;
    if ($('#nav-transfers').getAttribute('aria-expanded') === 'true')
      openTransfers();
    else view(app.dataset.view ?? 'shelf');
  });
  if (session.shelf) {
    applyShelf(session.shelf);
    auto.seed();
    if (initialTab === 'text') {
      try {
        await texts.refresh();
        if (active) {
          setOffline(false);
          auto.seed();
        }
      } catch (error) {
        const reason = error as { name?: string; status?: number };
        if (reason?.name !== 'AbortError' && isOffline(reason?.status))
          setOffline(true);
      }
    }
  } else {
    await auto.now();
  }
  return destroy;
}
const sortWords: Record<SortKey, [string, string, string]> = {
  name: ['Name', 'A to Z', 'Z to A'],
  type: ['Type', 'A to Z', 'Z to A'],
  size: ['Size', 'smallest first', 'largest first'],
  expires: ['Expires', 'soonest first', 'latest first'],
};
const downIcon =
  '<svg class="i" viewBox="0 0 16 16"><path d="M8 2.5v8M4.5 7 8 10.5 11.5 7M3 13.5h10"/></svg>';
const trashIcon =
  '<svg class="i" viewBox="0 0 16 16"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/></svg>';
