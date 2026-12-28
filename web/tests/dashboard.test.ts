import { afterEach, expect, test, vi } from 'vitest';
import { createDashboard } from '../src/dashboard';
const listing = {
  files: [
    {
      id: 'old-id',
      name: 'archive.zip',
      size: 1024,
      uploadedAt: '2026-10-01T12:00:00Z',
      expiresAt: '2099-10-31T00:00:00Z',
    },
    {
      id: 'new-id',
      name: 'archive.zip',
      size: 2048,
      uploadedAt: '2026-10-18T12:00:00Z',
      expiresAt: '2099-11-17T00:00:00Z',
    },
  ],
  usedBytes: 3072,
  reservedBytes: 512,
  budgetBytes: 200 * 1024 ** 3,
};
const tick = async () => {
  for (let i = 0; i < 15; i++) await Promise.resolve();
};
let dispose = () => {};
afterEach(() => {
  dispose();
  delete (HTMLElement.prototype as { animate?: unknown }).animate;
  localStorage.removeItem('storagi.shelf');
  history.replaceState(null, '', '/');
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});
function service() {
  let status = 200;
  const fetcher = vi.fn(
    async (url: RequestInfo | URL) =>
      new Response(
        JSON.stringify(
          String(url) === '/api/session'
            ? { authenticated: true, csrfToken: 'test-csrf' }
            : String(url) === '/api/files/delete'
              ? { failed: [] }
              : listing,
        ),
        { status: String(url) === '/api/files' ? status : 200 },
      ),
  );
  return {
    fetcher,
    fail: (value: number) => {
      status = value;
    },
  };
}
async function mount(fetcher = service().fetcher) {
  document.body.innerHTML = '<main id="app"></main>';
  dispose = await createDashboard(document.querySelector('#app')!, {
    fetch: fetcher,
  });
}
const click = (selector: string) =>
  document.querySelector<HTMLElement>(selector)!.click();
const rows = () => [...document.querySelectorAll<HTMLElement>('#groups .row')];

test('toolbar Transfers starts closed and toggles independently of sidebar navigation', async () => {
  vi.stubGlobal('innerWidth', 1440);
  await mount();
  const app = document.querySelector<HTMLElement>('#shelf-app')!;
  const button = document.querySelector<HTMLButtonElement>('#nav-transfers')!;
  const details = document.querySelector<HTMLElement>('#details')!;
  expect(button?.closest('.top')).not.toBeNull();
  expect(document.querySelector('.nav-item[data-tab="transfers"]')).toBeNull();
  expect(app.classList.contains('panel-closed')).toBe(true);
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(details.getAttribute('aria-hidden')).toBe('true');
  expect(details.hasAttribute('inert')).toBe(true);
  button.click();
  expect(button.getAttribute('aria-expanded')).toBe('true');
  expect(details.hasAttribute('inert')).toBe(false);
  vi.stubGlobal('innerWidth', 1000);
  window.dispatchEvent(new Event('resize'));
  expect(app.dataset.tab).toBe('transfers');
  expect(button.getAttribute('aria-expanded')).toBe('true');
  vi.stubGlobal('innerWidth', 1440);
  window.dispatchEvent(new Event('resize'));
  expect(button.getAttribute('aria-expanded')).toBe('true');
  details.focus();
  button.click();
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(button);
  vi.stubGlobal('innerWidth', 390);
  button.click();
  expect(app.dataset.tab).toBe('transfers');
  expect(button.getAttribute('aria-expanded')).toBe('true');
  button.click();
  expect(app.dataset.tab).toBe('inbox');
  expect(button.getAttribute('aria-expanded')).toBe('false');
});

test('new accepted uploads open Transfers but duplicate queue notices leave it closed', async () => {
  vi.stubGlobal('innerWidth', 390);
  await mount();
  const button = document.querySelector<HTMLButtonElement>('#nav-transfers')!;
  const picker = document.querySelector<HTMLInputElement>('#picker')!;
  const file = new File(['x'], 'queued.zip', { lastModified: 123 });
  Object.defineProperty(picker, 'files', { configurable: true, value: [file] });
  picker.dispatchEvent(new Event('change'));
  expect(button.getAttribute('aria-expanded')).toBe('true');
  button.click();
  picker.dispatchEvent(new Event('change'));
  expect(button.getAttribute('aria-expanded')).toBe('false');
  Object.defineProperty(picker, 'files', {
    configurable: true,
    value: [new File(['y'], 'another.zip')],
  });
  picker.dispatchEvent(new Event('change'));
  expect(button.getAttribute('aria-expanded')).toBe('true');
});

test('locked pond contains a static decoy and never renders private shelf data', async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response('', { status: 401 }));
  await mount(fetcher);
  expect(document.querySelector('#locked-decoy, .locked-decoy')).not.toBeNull();
  expect(
    document.querySelector('a[href="/auth/login"]')?.textContent,
  ).toContain('Google');
  expect(document.querySelector('#groups')).toBeNull();
  expect(document.body.textContent).not.toContain('archive.zip');
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test('account shows the Google name as text and swaps in the photo only once it loads', async () => {
  const photos: HTMLImageElement[] = [];
  vi.stubGlobal(
    'Image',
    class extends Image {
      constructor() {
        super();
        photos.push(this);
      }
    },
  );
  const account = async (name: string) => {
    await mount(
      vi.fn(
        async (url: RequestInfo | URL) =>
          new Response(
            JSON.stringify(
              String(url) === '/api/session'
                ? {
                    authenticated: true,
                    csrfToken: 'test-csrf',
                    name,
                    picture: 'https://lh3.googleusercontent.com/a/photo',
                  }
                : listing,
            ),
          ),
      ),
    );
    return document.querySelector('#avatar')!;
  };
  let avatar = await account('Ada Lovelace');
  expect(document.querySelector('#account-name')?.textContent).toBe(
    'Ada Lovelace',
  );
  expect(avatar.textContent).toBe('A');
  expect(avatar.querySelector('img')).toBeNull();
  expect(photos.at(-1)!.src).toBe('https://lh3.googleusercontent.com/a/photo');
  photos.at(-1)!.dispatchEvent(new Event('load'));
  expect(avatar.querySelector('img')).toBe(photos.at(-1));
  dispose();
  avatar = await account('<img src=x onerror=alert(1)>');
  expect(document.querySelector('#account-name')?.textContent).toBe(
    '<img src=x onerror=alert(1)>',
  );
  expect(document.querySelector('#account-name img')).toBeNull();
  photos.at(-1)!.dispatchEvent(new Event('error'));
  expect(avatar.textContent).toBe('<');
  expect(avatar.querySelector('img')).toBeNull();
});

test('shelf groups local days, labels duplicates, searches safely and retains sorting after refresh', async () => {
  const api = service();
  await mount(api.fetcher);
  expect(rows().map((row) => row.dataset.id)).toEqual(['new-id', 'old-id']);
  expect(document.querySelectorAll('.group h3')).toHaveLength(2);
  expect(rows()[0].querySelector('.copy')?.textContent).toBe('copy new-id');
  click('[data-sort="size"]');
  expect(rows().map((row) => row.dataset.id)).toEqual(['old-id', 'new-id']);
  expect(document.querySelectorAll('.group h3')).toHaveLength(0);
  click('#refresh');
  await tick();
  expect(rows().map((row) => row.dataset.id)).toEqual(['old-id', 'new-id']);
  click('#sort-clear');
  expect(rows()[0].dataset.id).toBe('new-id');
  const search = document.querySelector<HTMLInputElement>('#search')!;
  search.value = 'no match';
  search.dispatchEvent(new Event('input'));
  expect(rows()).toHaveLength(0);
  expect(document.querySelector('#no-match')?.textContent).toContain(
    'No filenames match',
  );
  search.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
  );
  expect(rows()).toHaveLength(2);
});

test('inline deletion waits four seconds and sends CSRF; Undo never sends DELETE', async () => {
  vi.useFakeTimers();
  const api = service();
  await mount(api.fetcher);
  click('[data-del="new-id"]');
  expect(document.querySelector('[data-confirm="new-id"]')).not.toBeNull();
  expect(api.fetcher).toHaveBeenCalledTimes(2);
  click('[data-confirm="new-id"]');
  await vi.advanceTimersByTimeAsync(3999);
  expect(
    api.fetcher.mock.calls.filter((c) => String(c[0]).includes('/new-id')),
  ).toHaveLength(0);
  await vi.advanceTimersByTimeAsync(1);
  expect(api.fetcher).toHaveBeenCalledWith(
    '/api/files/new-id',
    expect.objectContaining({
      method: 'DELETE',
      credentials: 'same-origin',
      headers: { 'X-CSRF-Token': 'test-csrf' },
    }),
  );
  click('[data-del="old-id"]');
  click('[data-confirm="old-id"]');
  click('[data-undo="old-id"]');
  await vi.advanceTimersByTimeAsync(6500);
  expect(
    api.fetcher.mock.calls.filter((c) => String(c[0]).includes('/old-id')),
  ).toHaveLength(0);
});

test('select-all is tri-state and bulk Undo restores rows without deleting anything', async () => {
  vi.useFakeTimers();
  const api = service();
  await mount(api.fetcher);
  click('[data-id="new-id"] .lead');
  expect(
    document.querySelector<HTMLInputElement>('#select-all')!.indeterminate,
  ).toBe(true);
  click('#select-all');
  expect(document.querySelector<HTMLInputElement>('#select-all')!.checked).toBe(
    true,
  );
  expect(document.querySelector('#sel-count')?.textContent).toBe('2');
  click('#sel-delete');
  expect(rows()).toHaveLength(0);
  click('#notice button');
  expect(rows()).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(6500);
  expect(api.fetcher).toHaveBeenCalledTimes(2);
});

test('failed listing keeps the list visible, pins offline status, and recovers on retry', async () => {
  const api = service();
  await mount(api.fetcher);
  api.fail(503);
  click('#refresh');
  await tick();
  expect(document.querySelector<HTMLElement>('#offline')!.hidden).toBe(false);
  expect(document.title).toBe('Offline · Storagi');
  expect(rows()).toHaveLength(2);
  expect(document.querySelector('#fresh')?.classList.contains('off')).toBe(
    true,
  );
  api.fail(200);
  click('#retry');
  await tick();
  expect(document.querySelector<HTMLElement>('#offline')!.hidden).toBe(true);
  expect(document.title).toBe('Storagi');
});

test('401 on refresh clears private content and explains session recovery', async () => {
  const api = service();
  await mount(api.fetcher);
  api.fail(401);
  click('#refresh');
  await tick();
  expect(document.querySelector('#groups')).toBeNull();
  expect(document.body.textContent).not.toContain('archive.zip');
  expect(document.querySelector('.session-expired')?.textContent).toContain(
    'choose interrupted files again',
  );
});

test('reserved bytes count toward the full-shelf notice and meter', async () => {
  const budget = listing.budgetBytes;
  listing.budgetBytes = listing.usedBytes + listing.reservedBytes;
  try {
    await mount();
    expect(document.querySelector<HTMLElement>('#full-shelf')!.hidden).toBe(
      false,
    );
    expect(
      document.querySelector('#meter')?.getAttribute('aria-label'),
    ).toContain('including reserved uploads');
  } finally {
    listing.budgetBytes = budget;
  }
});

test('sign-out popup asks before posting logout with CSRF', async () => {
  const api = service();
  await mount(api.fetcher);
  click('#sign-out');
  expect(document.querySelector<HTMLElement>('#signout-pop')!.hidden).toBe(
    false,
  );
  expect(api.fetcher).toHaveBeenCalledTimes(2);
  click('#signout-confirm');
  await tick();
  expect(api.fetcher).toHaveBeenCalledWith(
    '/auth/logout',
    expect.objectContaining({
      method: 'POST',
      headers: { 'X-CSRF-Token': 'test-csrf' },
    }),
  );
  expect(document.querySelector('#groups')).toBeNull();
  expect(document.querySelector<HTMLElement>('.session-expired')!.hidden).toBe(
    true,
  );
});

test('single download calls the save picker synchronously and streams the response to disk', async () => {
  const write = vi.fn().mockResolvedValue(undefined),
    close = vi.fn().mockResolvedValue(undefined),
    abort = vi.fn().mockResolvedValue(undefined);
  const picker = vi.fn().mockResolvedValue({
    createWritable: async () => ({ write, close, abort }),
  });
  Object.defineProperty(window, 'showSaveFilePicker', {
    configurable: true,
    value: picker,
  });
  const api = service();
  const fetcher = vi.fn(
    async (url: RequestInfo | URL, options?: RequestInit) =>
      String(url).endsWith('/download')
        ? new Response('fixture', { headers: { 'Content-Length': '7' } })
        : api.fetcher(url),
  );
  await mount(fetcher as typeof api.fetcher);
  const event = new MouseEvent('click', { bubbles: true, cancelable: true });
  document.querySelector('[data-dl="new-id"]')!.dispatchEvent(event);
  expect(picker).toHaveBeenCalledWith({ suggestedName: 'archive.zip' });
  expect(event.defaultPrevented).toBe(true);
  await tick();
  expect(
    document.querySelector('#nav-transfers')?.getAttribute('aria-expanded'),
  ).toBe('true');
  expect(write).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledOnce();
  expect(document.querySelector('.tr.done')?.textContent).toContain(
    'Saved to this device',
  );
  delete (window as Window & { showSaveFilePicker?: unknown })
    .showSaveFilePicker;
});

test('download without a picker remains a plain browser link', async () => {
  await mount();
  const a = document.querySelector<HTMLAnchorElement>('[data-dl="new-id"]')!;
  expect(a.getAttribute('href')).toBe('/api/files/new-id/download');
  expect(a.hasAttribute('download')).toBe(true);
  let prevented = true;
  const handler = (e: MouseEvent) => {
    prevented = e.defaultPrevented;
    e.preventDefault();
  };
  document.addEventListener('click', handler, { once: true });
  a.click();
  expect(prevented).toBe(false);
  expect(
    document.querySelector('#nav-transfers')?.getAttribute('aria-expanded'),
  ).toBe('true');
  expect(document.querySelector('.toast')?.textContent).toContain(
    'Downloading in your browser',
  );
});

test('hostile filenames stay text and expired copies have no download', async () => {
  const original = { ...listing.files[0] };
  listing.files[0].name = '<img src=x onerror=alert(1)>.zip';
  listing.files[0].expiresAt = '2000-01-01';
  try {
    await mount();
    const row = document.querySelector('[data-id="old-id"]')!;
    expect(row.querySelector('strong')?.textContent).toBe(
      '<img src=x onerror=alert(1)>',
    );
    expect(row.querySelector('strong')?.getAttribute('title')).toBe(
      listing.files[0].name,
    );
    expect(row.querySelector('.cell.type')?.textContent).toBe('zip');
    expect(row.querySelector('img')).toBeNull();
    expect(row.querySelector('[data-dl]')).toBeNull();
    expect(row.textContent).toContain('Expired');
  } finally {
    listing.files[0] = original;
  }
});

test('initial connection failure offers a loading-screen retry', async () => {
  await mount(vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
  expect(document.querySelector('#loading')?.textContent).toContain(
    'The host may be offline',
  );
  expect(document.querySelector('#retry-connection')?.textContent).toBe(
    'Try again',
  );
});

test('direct checkbox clicks stay checked and shift selection selects a range', async () => {
  await mount();
  const box = document.querySelector<HTMLInputElement>(
    '[data-id="new-id"] .check',
  )!;
  box.click();
  expect(box.checked).toBe(true);
  box.click();
  expect(box.checked).toBe(false);
  box.click();
  expect(box.checked).toBe(true);
  document.querySelector('[data-id="old-id"] .lead')!.dispatchEvent(
    new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      shiftKey: true,
    }),
  );
  expect(document.querySelector('#sel-count')?.textContent).toBe('2');
});

test('bulk deletion commits every copy in one request after the grace period', async () => {
  vi.useFakeTimers();
  const api = service();
  await mount(api.fetcher);
  click('#select-all');
  click('#sel-delete');
  await vi.advanceTimersByTimeAsync(3999);
  expect(api.fetcher).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(api.fetcher).toHaveBeenCalledWith(
    '/api/files/delete',
    expect.objectContaining({
      method: 'POST',
      headers: {
        'X-CSRF-Token': 'test-csrf',
        'Content-Type': 'application/json',
      },
    }),
  );
  expect(bulkDeletes(api.fetcher).map((c) => c.ids)).toEqual([
    ['new-id', 'old-id'],
  ]);
  expect(bulkDeletes(api.fetcher)[0].init.keepalive).toBe(false);
  expect(document.querySelector('#notice')).toBeNull();
  expect(deletes(api.fetcher)).toEqual([]);
});

test('network failure retries automatically in ten seconds and expiry cancels pending deletion', async () => {
  vi.useFakeTimers();
  const api = service();
  let offline = false;
  const fetcher = vi.fn((url: RequestInfo | URL) =>
    offline
      ? Promise.reject(new TypeError('Failed to fetch'))
      : api.fetcher(url),
  );
  await mount(fetcher);
  offline = true;
  click('#refresh');
  await tick();
  expect(document.title).toBe('Offline · Storagi');
  offline = false;
  await vi.advanceTimersByTimeAsync(10_000);
  expect(document.title).toBe('Storagi');
  click('[data-del="new-id"]');
  click('[data-confirm="new-id"]');
  api.fail(401);
  click('#refresh');
  await tick();
  await vi.advanceTimersByTimeAsync(6000);
  expect(
    fetcher.mock.calls.filter((c) => String(c[0]).endsWith('/new-id')),
  ).toHaveLength(0);
});

test('streamed download has Cancel only and aborts the request and writable', async () => {
  const abort = vi.fn().mockResolvedValue(undefined),
    write = vi.fn().mockResolvedValue(undefined);
  const picker = vi.fn().mockResolvedValue({
    createWritable: async () => ({ write, abort, close: vi.fn() }),
  });
  Object.defineProperty(window, 'showSaveFilePicker', {
    configurable: true,
    value: picker,
  });
  let signal: AbortSignal | null | undefined;
  const api = service();
  const fetcher = vi.fn(
    async (url: RequestInfo | URL, options?: RequestInit) => {
      if (String(url).endsWith('/download')) {
        signal = options?.signal;
        return new Response(
          new ReadableStream({
            start(c) {
              c.enqueue(new Uint8Array([1]));
            },
          }),
          { headers: { 'Content-Length': '100' } },
        );
      }
      return api.fetcher(url);
    },
  );
  await mount(fetcher as typeof api.fetcher);
  click('[data-dl="new-id"]');
  await tick();
  expect(document.querySelectorAll('.tr [data-action]')).toHaveLength(1);
  click('.tr [data-action="cancel"]');
  await tick();
  expect(signal?.aborted).toBe(true);
  expect(abort).toHaveBeenCalled();
  expect(document.querySelector('.tr.cancelled')).not.toBeNull();
  delete (window as Window & { showSaveFilePicker?: unknown })
    .showSaveFilePicker;
});

test('the download path follows the picker API, not the window width', async () => {
  const picker = vi.fn(() => new Promise(() => {}));
  Object.defineProperty(window, 'showSaveFilePicker', {
    configurable: true,
    value: picker,
  });
  vi.stubGlobal('innerWidth', 390);
  await mount();
  click('[data-dl="new-id"]');
  expect(picker).toHaveBeenCalledOnce();
  delete (window as Window & { showSaveFilePicker?: unknown })
    .showSaveFilePicker;
});

test('settings persist switches, phone menu opens, and tabs and shortcuts change views', async () => {
  await mount();
  click('#nav-settings');
  expect(document.querySelector<HTMLElement>('#settings')!.hidden).toBe(false);
  click('#koi-switch');
  expect(localStorage.getItem('storagi.motion')).toBe('static');
  click('#gesture-switch');
  expect(localStorage.getItem('storagi.gestures')).toBe('off');
  click('.nav-item[data-tab="inbox"]');
  click('#menu-btn');
  expect(document.querySelector<HTMLElement>('#sheet')!.hidden).toBe(false);
  click('#sheet-close');
  vi.stubGlobal('innerWidth', 390);
  click('#nav-transfers');
  expect(document.querySelector('#shelf-app')?.getAttribute('data-tab')).toBe(
    'transfers',
  );
  window.dispatchEvent(
    new KeyboardEvent('keydown', { key: '/', bubbles: true }),
  );
  expect(document.activeElement?.id).toBe('search');
  localStorage.clear();
});
test('copy follows the prototype: singular bulk toast, sort labels, sign-out note, and the page survives pagehide', async () => {
  vi.useFakeTimers();
  await mount();
  click('[data-id="new-id"] .lead');
  click('#sel-delete');
  expect(document.querySelector('.toast span')?.textContent).toBe(
    '1 copy deleted',
  );
  click('#notice button');
  click('[data-sort="name"]');
  expect(
    document.querySelector('[data-sort="name"]')!.getAttribute('aria-label'),
  ).toBe('Name, sorted A to Z');
  expect(
    document.querySelector('[data-sort="size"]')!.getAttribute('aria-label'),
  ).toBe('Sort by size');
  click('#sign-out');
  expect(document.querySelector('#signout-note')?.textContent).toBe(
    'Your files stay on the shelf.',
  );
  window.dispatchEvent(new Event('pagehide'));
  click('#signout-cancel');
  expect(document.querySelector('#signout-pop')!.hasAttribute('hidden')).toBe(
    true,
  );
});
test('a dashboard opened in a background tab still loads its list', async () => {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: 'hidden',
  });
  try {
    const api = service();
    await mount(api.fetcher);
    expect(api.fetcher).toHaveBeenCalledWith('/api/files', expect.anything());
    expect(rows()).toHaveLength(2);
  } finally {
    delete (document as { visibilityState?: unknown }).visibilityState;
  }
});
test('leaving the page sends pending deletes at once, inline and folded bulk, so they survive unload', async () => {
  vi.useFakeTimers();
  const api = service(),
    three = {
      ...listing,
      files: [
        ...listing.files,
        { ...listing.files[0], id: 'third-id', name: 'third.zip' },
      ],
    };
  const fetcher = vi.fn(
    async (url: RequestInfo | URL, options?: RequestInit) =>
      ['DELETE', 'POST'].includes(options?.method ?? '')
        ? new Promise<Response>(() => {})
        : String(url) === '/api/files'
          ? new Response(JSON.stringify(three))
          : api.fetcher(url),
  );
  await mount(fetcher as typeof api.fetcher);
  click('[data-del="new-id"]');
  click('[data-confirm="new-id"]');
  click('[data-id="old-id"] .lead');
  click('#sel-delete');
  click('[data-id="third-id"] .lead');
  click('#sel-delete');
  window.dispatchEvent(new Event('pagehide'));
  const sent = bulkDeletes(fetcher);
  expect(sent.map((c) => c.ids.sort())).toEqual([
    ['new-id', 'old-id', 'third-id'],
  ]);
  expect(sent[0].init).toEqual(
    expect.objectContaining({
      keepalive: true,
      headers: expect.objectContaining({ 'X-CSRF-Token': 'test-csrf' }),
    }),
  );
  await vi.advanceTimersByTimeAsync(10_000);
  expect(bulkDeletes(fetcher)).toHaveLength(1);
  expect(deletes(fetcher)).toEqual([]);
  expect(document.querySelector('[data-undo]')).toBeNull();
  expect(document.querySelector('#notice button')).toBeNull();
});
test('leaving the page with more than 256 pending deletes sends them all in one keepalive request', async () => {
  vi.useFakeTimers();
  const api = service(),
    files = Array.from({ length: 300 }, (_, i) => ({
      ...listing.files[0],
      id: `file-${i}`,
    }));
  const fetcher = vi.fn(async (url: RequestInfo | URL) =>
    String(url) === '/api/files'
      ? new Response(JSON.stringify({ ...listing, files }))
      : api.fetcher(url),
  );
  await mount(fetcher as typeof api.fetcher);
  click('#select-all');
  click('#sel-delete');
  window.dispatchEvent(new Event('pagehide'));
  const sent = bulkDeletes(fetcher);
  expect(sent).toHaveLength(1);
  expect(sent[0].init.keepalive).toBe(true);
  expect(sent[0].ids.sort()).toEqual(files.map((f) => f.id).sort());
  expect(deletes(fetcher)).toEqual([]);
});
test('a page restored after closing drops the deleted copies, keeps the failed one and says so', async () => {
  vi.useFakeTimers();
  let files = listing.files;
  const api = service();
  const fetcher = vi.fn(async (url: RequestInfo | URL) => {
    if (String(url) === '/api/files/delete') {
      files = files.filter((f) => f.id === 'old-id');
      return new Response(JSON.stringify({ failed: ['old-id'] }));
    }
    return String(url) === '/api/files'
      ? new Response(JSON.stringify({ ...listing, files }))
      : api.fetcher(url);
  });
  await mount(fetcher as typeof api.fetcher);
  click('#select-all');
  click('#sel-delete');
  window.dispatchEvent(new Event('pagehide'));
  await vi.advanceTimersByTimeAsync(1000);
  expect(rows().map((r) => r.dataset.id)).toEqual(['old-id']);
  expect(document.querySelector('#notice span')?.textContent).toMatch(
    /could not complete/,
  );
});
test('a bulk delete answered with something other than a result keeps every copy and says so', async () => {
  vi.useFakeTimers();
  const api = service();
  for (const body of ['<h1>Sign in to this network</h1>', '{}', 'null']) {
    const fetcher = vi.fn(async (url: RequestInfo | URL) =>
      String(url) === '/api/files/delete'
        ? new Response(body)
        : api.fetcher(url),
    );
    await mount(fetcher as typeof api.fetcher);
    click('#select-all');
    click('#sel-delete');
    await vi.advanceTimersByTimeAsync(6500);
    expect(rows().map((r) => r.dataset.id)).toEqual(['new-id', 'old-id']);
    expect(document.querySelector('#notice span')?.textContent).toMatch(
      /could not complete/,
    );
  }
});
test('a delete whose grace simply runs out does not use keepalive', async () => {
  vi.useFakeTimers();
  const api = service();
  await mount(api.fetcher);
  click('[data-del="new-id"]');
  click('[data-confirm="new-id"]');
  await vi.advanceTimersByTimeAsync(6500);
  const call = (api.fetcher.mock.calls as unknown[][]).find(
    (c) => (c[1] as RequestInit | undefined)?.method === 'DELETE',
  )!;
  expect(call[1]).toEqual(expect.objectContaining({ keepalive: false }));
});
test('an Undo toast is not pushed away by a later notice; the notice waits', async () => {
  vi.useFakeTimers();
  await mount();
  click('#select-all');
  click('#sel-delete');
  click('#choose');
  const picker = document.querySelector<HTMLInputElement>('#picker')!;
  Object.defineProperty(picker, 'files', {
    configurable: true,
    value: [new File(['x'], 'late.zip')],
  });
  picker.dispatchEvent(new Event('change'));
  expect(document.querySelector('#notice span')?.textContent).toBe(
    '2 copies deleted',
  );
  click('#notice button');
  expect(rows()).toHaveLength(2);
  expect(document.querySelector('#notice span')?.textContent).toBe(
    '1 file queued',
  );
});
test('expired copies get the friendly message, and duplicate rows name their copy for screen readers', async () => {
  Object.defineProperty(window, 'showSaveFilePicker', {
    configurable: true,
    value: vi.fn().mockResolvedValue({
      createWritable: async () => ({
        write: vi.fn(),
        close: vi.fn(),
        abort: vi.fn().mockResolvedValue(undefined),
      }),
    }),
  });
  const api = service();
  const fetcher = vi.fn(async (url: RequestInfo | URL) =>
    String(url).endsWith('/download')
      ? new Response(JSON.stringify({ error: 'Not found' }), { status: 410 })
      : api.fetcher(url),
  );
  await mount(fetcher as typeof api.fetcher);
  const labels = [...document.querySelectorAll('[data-del]')].map((b) =>
    b.getAttribute('aria-label'),
  );
  expect(labels).toEqual([
    'Delete archive.zip · copy new-id',
    'Delete archive.zip · copy old-id',
  ]);
  click('[data-dl="new-id"]');
  await tick();
  expect(document.querySelector('.tr.error .tr-error')?.textContent).toBe(
    'This copy has expired or was removed. Refresh your Inbox.',
  );
  delete (window as Window & { showSaveFilePicker?: unknown })
    .showSaveFilePicker;
});
test('a failed disk write aborts the download request', async () => {
  const abort = vi.fn().mockResolvedValue(undefined),
    write = vi.fn().mockRejectedValue(new Error('Disk full'));
  Object.defineProperty(window, 'showSaveFilePicker', {
    configurable: true,
    value: vi.fn().mockResolvedValue({
      createWritable: async () => ({ write, close: vi.fn(), abort }),
    }),
  });
  let signal: AbortSignal | undefined;
  const api = service();
  const fetcher = vi.fn(
    async (url: RequestInfo | URL, options?: RequestInit) => {
      if (String(url).endsWith('/download')) {
        signal = options?.signal ?? undefined;
        return new Response('fixture');
      }
      return api.fetcher(url);
    },
  );
  await mount(fetcher as typeof api.fetcher);
  click('[data-dl="new-id"]');
  await tick();
  expect(signal?.aborted).toBe(true);
  expect(abort).toHaveBeenCalled();
  expect(document.querySelector('.tr.error')).not.toBeNull();
  delete (window as Window & { showSaveFilePicker?: unknown })
    .showSaveFilePicker;
});
test('a touchpad sideways swipe deletes through the same four-second Undo', async () => {
  vi.useFakeTimers();
  const api = service();
  await mount(api.fetcher);
  const row = document.querySelector('[data-id="new-id"]')!;
  row.dispatchEvent(
    new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: 40 }),
  );
  await vi.advanceTimersByTimeAsync(400);
  expect(document.querySelector('[data-undo="new-id"]')).not.toBeNull();
  expect(document.querySelector('[data-clock="new-id"]')?.textContent).toBe(
    '4s',
  );
  click('[data-undo="new-id"]');
  await vi.advanceTimersByTimeAsync(7000);
  expect(
    api.fetcher.mock.calls.filter((c) => String(c[0]).includes('/new-id')),
  ).toHaveLength(0);
});
test('a second bulk delete inside the grace keeps Undo for both batches', async () => {
  vi.useFakeTimers();
  const api = service();
  await mount(api.fetcher);
  click('[data-id="new-id"] .lead');
  click('#sel-delete');
  click('[data-id="old-id"] .lead');
  click('#sel-delete');
  expect(document.querySelector('#notice span')?.textContent).toBe(
    '2 copies deleted',
  );
  click('#notice button');
  expect(rows()).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(7000);
  expect(
    api.fetcher.mock.calls.filter(
      (c) =>
        ((c as unknown[])[1] as RequestInit | undefined)?.method === 'DELETE',
    ),
  ).toHaveLength(0);
});
test('notices raised during an Undo show afterwards, in order, each message once', async () => {
  vi.useFakeTimers();
  await mount();
  click('#select-all');
  click('#sel-delete');
  const picker = document.querySelector<HTMLInputElement>('#picker')!;
  for (const name of ['a.zip', 'b.zip']) {
    Object.defineProperty(picker, 'files', {
      configurable: true,
      value: [new File(['x'], name)],
    });
    picker.dispatchEvent(new Event('change'));
  }
  Object.defineProperty(picker, 'files', {
    configurable: true,
    value: [new File(['x'], 'a.zip')],
  });
  picker.dispatchEvent(new Event('change'));
  click('#notice button');
  expect(document.querySelector('#notice span')?.textContent).toBe(
    '1 file queued',
  );
  await vi.advanceTimersByTimeAsync(4000);
  expect(document.querySelector('#notice span')?.textContent).toBe(
    'a.zip is already in your transfer queue.',
  );
});
test('a first load that fails does not claim an earlier good update', async () => {
  vi.useFakeTimers();
  const api = service();
  api.fail(503);
  await mount(api.fetcher);
  expect(document.querySelector('#last-good')?.textContent).toBe('—');
  expect(document.querySelector('#fresh-text')?.textContent).toBe(
    'Offline · last good —',
  );
});
const deletes = (fetcher: { mock: { calls: unknown[][] } }) =>
  fetcher.mock.calls
    .filter((c) => (c[1] as RequestInit | undefined)?.method === 'DELETE')
    .map((c) => String(c[0]));
const bulkDeletes = (fetcher: { mock: { calls: unknown[][] } }) =>
  fetcher.mock.calls
    .filter((c) => String(c[0]) === '/api/files/delete')
    .map((c) => {
      const init = c[1] as RequestInit;
      return {
        init,
        ids: JSON.parse(String(init.body)).ids as string[],
      };
    });
test('a row already deleted inline is left out of a bulk delete, so either Undo really keeps it', async () => {
  vi.useFakeTimers();
  const api = service();
  await mount(api.fetcher);
  click('[data-del="new-id"]');
  click('[data-confirm="new-id"]');
  click('#select-all');
  click('#sel-delete');
  expect(document.querySelector('#notice span')?.textContent).toBe(
    '1 copy deleted',
  );
  click('#notice button');
  click('[data-undo="new-id"]');
  await vi.advanceTimersByTimeAsync(7000);
  expect(deletes(api.fetcher)).toEqual([]);
});
test('a later bulk delete folds earlier pending batches into one fresh four-second Undo', async () => {
  vi.useFakeTimers();
  const api = service();
  await mount(api.fetcher);
  click('[data-id="new-id"] .lead');
  click('#sel-delete');
  await vi.advanceTimersByTimeAsync(2000);
  click('[data-id="old-id"] .lead');
  click('#sel-delete');
  await vi.advanceTimersByTimeAsync(3000);
  expect(deletes(api.fetcher)).toEqual([]);
  expect(document.querySelector('#notice span')?.textContent).toBe(
    '2 copies deleted',
  );
  click('#notice button');
  await vi.advanceTimersByTimeAsync(7000);
  expect(deletes(api.fetcher)).toEqual([]);
  expect(rows()).toHaveLength(2);
});
test('a non-offline first-load failure does not print a 1970 "Updated" time', async () => {
  const api = service();
  api.fail(429);
  await mount(api.fetcher);
  expect(document.querySelector('#fresh-text')?.textContent).toContain(
    'Updated —',
  );
});
test('delete failures: a single 404 counts as deleted; one failed copy of a bulk delete stays and is reported once', async () => {
  vi.useFakeTimers();
  const api = service();
  const fetcher = vi.fn(
    async (url: RequestInfo | URL, options?: RequestInit) =>
      options?.method === 'DELETE'
        ? new Response(JSON.stringify({ error: 'boom' }), { status: 404 })
        : String(url) === '/api/files/delete'
          ? new Response(JSON.stringify({ failed: ['new-id'] }))
          : api.fetcher(url),
  );
  await mount(fetcher as typeof api.fetcher);
  click('[data-del="new-id"]');
  click('[data-confirm="new-id"]');
  await vi.advanceTimersByTimeAsync(6500);
  expect(document.querySelector('#notice')).toBeNull();
  click('#select-all');
  click('#sel-delete');
  await vi.advanceTimersByTimeAsync(6500);
  expect(deletes(fetcher)).toEqual(['/api/files/new-id']);
  expect(bulkDeletes(fetcher).map((c) => c.ids)).toEqual([
    ['new-id', 'old-id'],
  ]);
  expect(rows().map((r) => r.dataset.id)).toContain('new-id');
  expect(document.querySelector('#notice span')?.textContent).toMatch(
    /could not complete/,
  );
});
test('a bulk batch whose DELETEs have started is not folded into a later Undo', async () => {
  vi.useFakeTimers();
  const api = service();
  let release!: () => void;
  const fetcher = vi.fn(
    async (url: RequestInfo | URL, options?: RequestInit) =>
      options?.method !== 'DELETE'
        ? api.fetcher(url)
        : String(url).endsWith('/new-id')
          ? new Promise<Response>((r) => {
              release = () => r(new Response(null, { status: 204 }));
            })
          : new Response(null, { status: 204 }),
  );
  await mount(fetcher as typeof api.fetcher);
  click('[data-id="new-id"] .lead');
  click('#sel-delete');
  await vi.advanceTimersByTimeAsync(6500);
  click('[data-id="old-id"] .lead');
  click('#sel-delete');
  expect(document.querySelector('#notice span')?.textContent).toBe(
    '1 copy deleted',
  );
  click('#notice button');
  release();
  await vi.advanceTimersByTimeAsync(7000);
  expect(deletes(fetcher)).toEqual(['/api/files/new-id']);
});
test('a replaced Undo toast cannot be pressed while it fades out', async () => {
  vi.useFakeTimers();
  await mount();
  click('[data-id="new-id"] .lead');
  click('#sel-delete');
  click('[data-id="old-id"] .lead');
  click('#sel-delete');
  const [old] = [...document.querySelectorAll<HTMLElement>('.toast')];
  expect(old.id).toBe('');
  expect(old.querySelector<HTMLButtonElement>('button')!.disabled).toBe(true);
});
test('rows counting down inline cannot be selected', async () => {
  vi.useFakeTimers();
  await mount();
  click('[data-del="new-id"]');
  click('[data-confirm="new-id"]');
  click('#select-all');
  expect(document.querySelector('#sel-count')?.textContent).toBe('1');
  click('#sel-clear');
  click('[data-id="new-id"] .lead');
  expect(document.querySelector('#select-bar')!.classList.contains('out')).toBe(
    true,
  );
});
test('a list body that fails after the headers puts the page offline', async () => {
  const api = service();
  const fetcher = vi.fn(async (url: RequestInfo | URL) =>
    String(url) === '/api/files'
      ? new Response('<html>portal</html>')
      : api.fetcher(url),
  );
  await mount(fetcher as typeof api.fetcher);
  expect(document.title).toBe('Offline · Storagi');
  expect(document.querySelector<HTMLElement>('#offline')!.hidden).toBe(false);
});
test('a download stream that drops puts the page offline', async () => {
  Object.defineProperty(window, 'showSaveFilePicker', {
    configurable: true,
    value: vi.fn().mockResolvedValue({
      createWritable: async () => ({
        write: vi.fn(),
        close: vi.fn(),
        abort: vi.fn().mockResolvedValue(undefined),
      }),
    }),
  });
  const api = service();
  const fetcher = vi.fn(async (url: RequestInfo | URL) =>
    String(url).endsWith('/download')
      ? new Response(
          new ReadableStream({
            start(c) {
              c.error(new TypeError('network error'));
            },
          }),
        )
      : api.fetcher(url),
  );
  await mount(fetcher as typeof api.fetcher);
  click('[data-dl="new-id"]');
  await tick();
  expect(document.title).toBe('Offline · Storagi');
  expect(document.querySelector('.tr.error')).not.toBeNull();
  delete (window as Window & { showSaveFilePicker?: unknown })
    .showSaveFilePicker;
});
test("a second swipe during the first swipe's exit animation cannot schedule a second delete", async () => {
  vi.useFakeTimers();
  const animate = vi.fn(() => ({
    finished: new Promise((r) => setTimeout(r, 200)),
  }));
  Object.defineProperty(HTMLElement.prototype, 'animate', {
    configurable: true,
    value: animate,
  });
  try {
    const api = service();
    await mount(api.fetcher);
    const swipe = () =>
      document.querySelector('[data-id="new-id"]')!.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          deltaX: 40,
        }),
      );
    swipe();
    await vi.advanceTimersByTimeAsync(250);
    swipe();
    await vi.advanceTimersByTimeAsync(600);
    click('[data-undo="new-id"]');
    await vi.advanceTimersByTimeAsync(7000);
    expect(deletes(api.fetcher)).toEqual([]);
  } finally {
    delete (HTMLElement.prototype as { animate?: unknown }).animate;
  }
});
test('once the grace ends the row says Deleting and offers no dead Undo', async () => {
  vi.useFakeTimers();
  const api = service();
  const fetcher = vi.fn(
    async (url: RequestInfo | URL, options?: RequestInit) =>
      options?.method === 'DELETE'
        ? new Promise<Response>(() => {})
        : api.fetcher(url),
  );
  await mount(fetcher as typeof api.fetcher);
  click('[data-del="new-id"]');
  click('[data-confirm="new-id"]');
  await vi.advanceTimersByTimeAsync(6300);
  expect(document.querySelector('[data-undo="new-id"]')).toBeNull();
  expect(
    document.querySelector('[data-id="new-id"] .m-quiet')?.textContent,
  ).toBe('Deleting');
});
const slowAnimations = () =>
  Object.defineProperty(HTMLElement.prototype, 'animate', {
    configurable: true,
    value: vi.fn(() => ({ finished: new Promise((r) => setTimeout(r, 200)) })),
  });
const swipeRow = (id: string) =>
  document
    .querySelector(`[data-id="${id}"]`)!
    .dispatchEvent(
      new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: 40 }),
    );
test('a released swipe owns its row: a bulk delete during the animation leaves it out, and bulk Undo cannot leave a hidden delete behind', async () => {
  vi.useFakeTimers();
  slowAnimations();
  try {
    const api = service();
    await mount(api.fetcher);
    click('[data-id="new-id"] .lead');
    click('[data-id="old-id"] .lead');
    swipeRow('new-id');
    await vi.advanceTimersByTimeAsync(150);
    click('#sel-delete');
    expect(document.querySelector('#notice span')?.textContent).toBe(
      '1 copy deleted',
    );
    await vi.advanceTimersByTimeAsync(20);
    click('#notice button');
    await vi.advanceTimersByTimeAsync(300);
    expect(document.querySelector('[data-undo="new-id"]')).not.toBeNull();
    click('[data-undo="new-id"]');
    await vi.advanceTimersByTimeAsync(7000);
    expect(deletes(api.fetcher)).toEqual([]);
  } finally {
    delete (HTMLElement.prototype as { animate?: unknown }).animate;
  }
});
test('the list re-renders when a swipe settles, so selection never includes the swiped row', async () => {
  vi.useFakeTimers();
  slowAnimations();
  try {
    await mount();
    click('[data-id="new-id"] .lead');
    swipeRow('new-id');
    await vi.advanceTimersByTimeAsync(150);
    click('#sel-delete');
    await vi.advanceTimersByTimeAsync(300);
    click('#select-all');
    expect(document.querySelector('#sel-count')?.textContent).toBe('1');
    expect(
      document.querySelector('[data-id="new-id"]')!.classList.contains('ghost'),
    ).toBe(true);
  } finally {
    delete (HTMLElement.prototype as { animate?: unknown }).animate;
  }
});
test("the swiped row's stale buttons do nothing while it settles, so its Undo survives", async () => {
  vi.useFakeTimers();
  slowAnimations();
  try {
    const api = service();
    await mount(api.fetcher);
    swipeRow('new-id');
    await vi.advanceTimersByTimeAsync(150);
    click('[data-del="new-id"]');
    document.querySelector<HTMLElement>('[data-cancel="new-id"]')?.click();
    await vi.advanceTimersByTimeAsync(300);
    expect(document.querySelector('[data-undo="new-id"]')).not.toBeNull();
    click('[data-undo="new-id"]');
    await vi.advanceTimersByTimeAsync(7000);
    expect(deletes(api.fetcher)).toEqual([]);
  } finally {
    delete (HTMLElement.prototype as { animate?: unknown }).animate;
  }
});
test('Ctrl+A while a swipe settles leaves the swiped row out', async () => {
  vi.useFakeTimers();
  slowAnimations();
  try {
    await mount();
    swipeRow('new-id');
    await vi.advanceTimersByTimeAsync(150);
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'a', ctrlKey: true }),
    );
    await vi.advanceTimersByTimeAsync(300);
    expect(document.querySelector('#sel-count')?.textContent).toBe('1');
  } finally {
    delete (HTMLElement.prototype as { animate?: unknown }).animate;
  }
});
async function mountFiles(...ids: string[]) {
  vi.useFakeTimers();
  slowAnimations();
  const file = (id: string) => ({
    id,
    name: `${id}.zip`,
    size: 1024,
    uploadedAt: '2026-10-18T12:00:00Z',
    expiresAt: '2099-11-17T00:00:00Z',
  });
  const shelf = { ...listing, files: ids.map(file) };
  await mount(
    vi.fn(async (url: RequestInfo | URL) =>
      String(url) === '/api/files'
        ? new Response(JSON.stringify(shelf))
        : service().fetcher(url),
    ),
  );
  return {
    list: (...next: string[]) => {
      shelf.files = next.map(file);
    },
    expire: (id: string) => {
      shelf.files = shelf.files.map((f) =>
        f.id === id ? { ...f, expiresAt: '2020-01-01T00:00:00Z' } : f,
      );
    },
  };
}
const ids = () => rows().map((row) => row.dataset.id);
test('while a deleted Inbox row slides out, Delete, Cancel and Undo on another row show at once and keep focus', async () => {
  await mountFiles('one', 'two', 'three');
  click('[data-del="three"]');
  click('[data-confirm="three"]');
  swipeRow('one');
  await vi.advanceTimersByTimeAsync(150);
  click('[data-del="two"]');
  expect((document.activeElement as HTMLElement).dataset.cancel).toBe('two');
  click('[data-cancel="two"]');
  expect((document.activeElement as HTMLElement).dataset.del).toBe('two');
  click('[data-undo="three"]');
  expect((document.activeElement as HTMLElement).dataset.del).toBe('three');
  expect(
    document.querySelector('[data-id="three"]')!.classList.contains('ghost'),
  ).toBe(false);
  expect(document.querySelector('[data-undo="one"]')).toBeNull();
  expect(document.querySelector('[data-del="one"]')).not.toBeNull();
  await vi.advanceTimersByTimeAsync(200);
  expect(document.querySelector('[data-undo="one"]')).not.toBeNull();
  expect((document.activeElement as HTMLElement).dataset.del).toBe('three');
});
test('select all and shift-select while a deleted row slides out leave that row out', async () => {
  await mountFiles('one', 'two', 'three');
  const all = () => document.querySelector<HTMLInputElement>('#select-all')!;
  const count = () => document.querySelector('#sel-count')?.textContent;
  swipeRow('two');
  await vi.advanceTimersByTimeAsync(150);
  click('#select-all');
  expect(count()).toBe('2');
  expect(all().checked).toBe(true);
  click('#select-all');
  expect(count()).toBe('0');
  click('[data-id="one"] .check');
  document.querySelector('[data-id="three"] .check')!.dispatchEvent(
    new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      shiftKey: true,
    }),
  );
  expect(count()).toBe('2');
  expect(all().checked).toBe(true);
  await vi.advanceTimersByTimeAsync(200);
  expect(count()).toBe('2');
  expect(
    document.querySelector('[data-id="two"]')!.classList.contains('selected'),
  ).toBe(false);
});
test('a refresh or an expiry during an Inbox swipe moves no row until the swipe settles', async () => {
  const { list, expire } = await mountFiles('one', 'two', 'three');
  swipeRow('one');
  await vi.advanceTimersByTimeAsync(150);
  const two = document.querySelector('[data-id="two"]');
  list('new', 'one', 'two');
  expire('two');
  click('#refresh');
  await tick();
  expect(ids()).toEqual(['one', 'two', 'three']);
  expect(document.querySelector('[data-id="two"]')).toBe(two);
  await vi.advanceTimersByTimeAsync(200);
  expect(ids()).toEqual(['new', 'one', 'two']);
  expect(document.querySelector('[data-id="two"] .gone')).not.toBeNull();
  expect(document.querySelector('[data-dl="two"]')).toBeNull();
});
test('leaving the page before a touchpad swipe is released cancels it instead of deleting later', async () => {
  vi.useFakeTimers();
  const api = service();
  await mount(api.fetcher);
  swipeRow('new-id');
  window.dispatchEvent(new Event('pagehide'));
  await vi.advanceTimersByTimeAsync(7000);
  expect(deletes(api.fetcher)).toEqual([]);
  expect(document.querySelector('[data-undo="new-id"]')).toBeNull();
});
const pointer = (
  target: EventTarget,
  type: string,
  y: number,
  pointerType = 'mouse',
) =>
  target.dispatchEvent(
    Object.assign(
      new MouseEvent(type, {
        bubbles: true,
        button: 0,
        clientX: 10,
        clientY: y,
      }),
      { pointerId: 1, pointerType },
    ),
  );
test('confirming a delete in the middle of a drag-select drops that row from the selection for good', async () => {
  vi.useFakeTimers();
  await mount();
  click('[data-del="old-id"]');
  pointer(
    document.querySelector('[data-id="new-id"] .lead')!,
    'pointerdown',
    0,
  );
  pointer(window, 'pointermove', 20);
  expect(document.querySelector('#sel-count')?.textContent).toBe('2');
  click('[data-confirm="old-id"]');
  pointer(window, 'pointermove', 30);
  pointer(window, 'pointerup', 30);
  expect(document.querySelector('#sel-count')?.textContent).toBe('1');
});
test('a refresh during a drag-select moves no row until the drag ends, and closing the shelf mid-drag redraws nothing', async () => {
  const { list } = await mountFiles('one', 'two');
  const drag = () => {
    pointer(document.querySelector('[data-id="one"] .lead')!, 'pointerdown', 0);
    pointer(window, 'pointermove', 20);
  };
  drag();
  list('new', 'one', 'two');
  click('#refresh');
  await tick();
  expect(ids()).toEqual(['one', 'two']);
  pointer(window, 'pointerup', 20);
  expect(ids()).toEqual(['new', 'one', 'two']);
  drag();
  const before = rows();
  dispose();
  expect(rows()).toEqual(before);
  expect(rows()[0]).toBe(before[0]);
});
test('confirming a delete on a ticked row while another slides out unticks it at once', async () => {
  await mountFiles('one', 'two', 'three');
  click('[data-id="two"] .check');
  click('[data-del="two"]');
  swipeRow('one');
  await vi.advanceTimersByTimeAsync(150);
  click('[data-confirm="two"]');
  const two = document.querySelector('[data-id="two"]')!;
  expect(two.classList.contains('ghost')).toBe(true);
  expect(two.classList.contains('selected')).toBe(false);
  expect(two.querySelector<HTMLInputElement>('.check')!.checked).toBe(false);
});
test('rows bulk-deleted while another row slides out keep their look until it settles, then leave', async () => {
  await mountFiles('one', 'two', 'three');
  click('[data-id="two"] .check');
  swipeRow('one');
  await vi.advanceTimersByTimeAsync(150);
  click('#sel-delete');
  expect(ids()).toEqual(['one', 'two', 'three']);
  expect(document.querySelector('[data-undo="two"]')).toBeNull();
  await vi.advanceTimersByTimeAsync(200);
  expect(ids()).toEqual(['one', 'three']);
});
test('an Inbox row whose delete finishes during a swipe cannot be selected again', async () => {
  const { list } = await mountFiles('one', 'two', 'three');
  const count = () => document.querySelector('#sel-count')?.textContent;
  click('[data-del="two"]');
  click('[data-confirm="two"]');
  await vi.advanceTimersByTimeAsync(3800);
  swipeRow('one');
  await vi.advanceTimersByTimeAsync(150);
  list('one', 'three');
  await vi.advanceTimersByTimeAsync(110);
  expect(ids()).toEqual(['one', 'two', 'three']);
  expect(document.querySelector('[data-id="two"] .m-quiet')).not.toBeNull();
  const two = document.querySelector<HTMLInputElement>(
    '[data-id="two"] .check',
  )!;
  click('#select-all');
  expect(count()).toBe('1');
  expect(two.checked).toBe(false);
  two.click();
  expect(two.checked).toBe(false);
  await vi.advanceTimersByTimeAsync(200);
  expect(ids()).toEqual(['one', 'three']);
  expect(count()).toBe('1');
});
test('on touch, a quick second tap on a row paints from it; a slow one or a button tap first does not', async () => {
  vi.useFakeTimers();
  await mount();
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: Element) {
      const top = 700 + rows().indexOf(this as HTMLElement) * 60;
      return { top, bottom: top + 60 } as DOMRect;
    },
  );
  const scroll = vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
  const name = (i: number) => rows()[i].querySelector('.name')!;
  const count = () => document.querySelector('#sel-count')?.textContent ?? '0';
  const touch = (target: EventTarget, type: string, y: number) =>
    pointer(target, type, y, 'touch');
  const tap = (target: Element, y: number) => {
    touch(target, 'pointerdown', y);
    touch(window, 'pointerup', y);
  };
  const touchstartCancelled = (target: Element) =>
    !target.dispatchEvent(
      new Event('touchstart', { bubbles: true, cancelable: true }),
    );
  tap(name(0), 730);
  await vi.advanceTimersByTimeAsync(500);
  touch(name(0), 'pointerdown', 730);
  expect(touchstartCancelled(name(0))).toBe(false);
  touch(window, 'pointermove', 790);
  touch(window, 'pointerup', 790);
  tap(rows()[0].querySelector('[data-del]')!, 730);
  touch(name(0), 'pointerdown', 730);
  touch(window, 'pointermove', 790);
  touch(window, 'pointerup', 790);
  expect(count()).toBe('0');
  tap(name(0), 730);
  await vi.advanceTimersByTimeAsync(150);
  touch(name(0), 'pointerdown', 730);
  expect(touchstartCancelled(name(0))).toBe(true);
  touch(window, 'pointermove', 790);
  touch(window, 'pointerup', 790);
  expect(count()).toBe('2');
  scroll.mockClear();
  tap(name(1), 790);
  await vi.advanceTimersByTimeAsync(150);
  touch(name(1), 'pointerdown', 790);
  await vi.advanceTimersByTimeAsync(200);
  touch(window, 'pointerup', 790);
  expect(count()).toBe('1');
  expect(scroll).not.toHaveBeenCalled();
});
test('a swipe that replaces the focused Delete button moves focus to its Undo', async () => {
  vi.useFakeTimers();
  await mount();
  document.querySelector<HTMLElement>('[data-del="new-id"]')!.focus();
  swipeRow('new-id');
  await vi.advanceTimersByTimeAsync(300);
  expect((document.activeElement as HTMLElement | null)?.dataset.undo).toBe(
    'new-id',
  );
});
test('a mouse resting on an image row previews it once loaded, reuses it, and the setting turns previews off', async () => {
  vi.useFakeTimers();
  const images: HTMLImageElement[] = [];
  vi.stubGlobal(
    'Image',
    class extends Image {
      constructor() {
        super();
        images.push(this);
      }
    },
  );
  const photo = {
    id: 'img-id',
    name: 'Photo.JPG',
    size: 4096,
    uploadedAt: '2026-10-18T12:00:00Z',
    expiresAt: '2099-11-17T00:00:00Z',
  };
  await mount(
    vi.fn(
      async (url: RequestInfo | URL) =>
        new Response(
          JSON.stringify(
            String(url) === '/api/session'
              ? { authenticated: true, csrfToken: 'test-csrf' }
              : { ...listing, files: [...listing.files, photo] },
          ),
        ),
    ),
  );
  const box = document.querySelector<HTMLElement>('#hover-preview')!,
    groups = document.querySelector('#groups')!;
  const tip = (id: string) =>
    document.querySelector(`[data-id="${id}"] strong`)!.getAttribute('title');
  expect(tip('img-id')).toBeNull();
  expect(tip('new-id')).toBe('archive.zip');
  const move = (
    id: string,
    pointerType = 'mouse',
    buttons = 0,
    part = '.name',
  ) =>
    document.querySelector(`[data-id="${id}"] ${part}`)!.dispatchEvent(
      Object.assign(new Event('pointermove', { bubbles: true }), {
        clientX: 100,
        clientY: 100,
        pointerType,
        buttons,
      }),
    );
  move('new-id');
  move('img-id', 'touch');
  move('img-id', 'mouse', 1);
  move('img-id', 'mouse', 0, '.cell.size');
  vi.advanceTimersByTime(1000);
  expect(images).toHaveLength(0);
  move('img-id');
  vi.advanceTimersByTime(100);
  expect(images).toHaveLength(0);
  vi.advanceTimersByTime(99);
  expect(box.hidden).toBe(true);
  vi.advanceTimersByTime(1);
  expect(box.hidden).toBe(false);
  expect(box.querySelector('.preview-skeleton')).not.toBeNull();
  vi.advanceTimersByTime(200);
  expect(images).toHaveLength(1);
  expect(images[0].getAttribute('src')).toBe('/api/files/img-id/preview');
  expect(box.querySelector('.preview-skeleton')).not.toBeNull();
  images[0].dispatchEvent(new Event('load'));
  expect(box.hidden).toBe(false);
  expect(box.firstElementChild).toBe(images[0]);
  groups.dispatchEvent(new Event('pointerleave'));
  expect(box.hidden).toBe(true);
  move('img-id');
  vi.advanceTimersByTime(299);
  expect(box.hidden).toBe(true);
  vi.advanceTimersByTime(101);
  expect(box.hidden).toBe(false);
  expect(images).toHaveLength(1);
  move('img-id', 'mouse', 0, '.cell.type');
  expect(box.hidden).toBe(true);
  move('img-id');
  vi.advanceTimersByTime(400);
  expect(box.hidden).toBe(false);
  groups.dispatchEvent(new Event('pointerleave'));
  click('#nav-settings');
  click('#preview-switch');
  expect(localStorage.getItem('storagi.previews')).toBe('off');
  expect(
    document.querySelector('#preview-switch')?.getAttribute('aria-checked'),
  ).toBe('false');
  click('.nav-item[data-tab="inbox"]');
  move('img-id');
  vi.advanceTimersByTime(1000);
  expect(box.hidden).toBe(true);
  expect(tip('img-id')).toBe('Photo.JPG');
  localStorage.clear();
});
test('a finger held still on a name previews it above the finger until it lifts or moves', async () => {
  vi.useFakeTimers();
  const images: HTMLImageElement[] = [];
  vi.stubGlobal(
    'Image',
    class extends Image {
      constructor() {
        super();
        images.push(this);
      }
    },
  );
  const photo = {
    id: 'img-id',
    name: 'photo.png',
    size: 4096,
    uploadedAt: '2026-10-18T12:00:00Z',
    expiresAt: '2099-11-17T00:00:00Z',
  };
  await mount(
    vi.fn(
      async (url: RequestInfo | URL) =>
        new Response(
          JSON.stringify(
            String(url) === '/api/session'
              ? { authenticated: true, csrfToken: 'test-csrf' }
              : { ...listing, files: [photo] },
          ),
        ),
    ),
  );
  const box = document.querySelector<HTMLElement>('#hover-preview')!,
    groups = document.querySelector('#groups')!;
  const touch = (type: string, x = 100, part = '.name', y = 300) =>
    document.querySelector(`[data-id="img-id"] ${part}`)!.dispatchEvent(
      Object.assign(new Event(type, { bubbles: true }), {
        clientX: x,
        clientY: y,
        pointerType: 'touch',
        buttons: 1,
        button: 0,
      }),
    );
  touch('pointerdown', 100, '.cell.size');
  vi.advanceTimersByTime(1000);
  expect(images).toHaveLength(0);
  touch('pointerup', 100, '.cell.size');
  vi.advanceTimersByTime(400);
  touch('pointerdown');
  vi.advanceTimersByTime(400);
  expect(images).toHaveLength(0);
  touch('pointermove', 104);
  vi.advanceTimersByTime(99);
  expect(box.hidden).toBe(true);
  vi.advanceTimersByTime(1);
  expect(images).toHaveLength(1);
  expect(box.firstElementChild?.className).toBe('preview-skeleton');
  images[0].dispatchEvent(new Event('load'));
  expect(box.firstElementChild).toBe(images[0]);
  expect(box.style.top).toBe('44px');
  touch('pointermove', 104);
  expect(box.hidden).toBe(false);
  groups.dispatchEvent(new Event('pointerleave'));
  expect(box.hidden).toBe(true);
  touch('pointerdown');
  vi.advanceTimersByTime(500);
  expect(box.hidden).toBe(false);
  touch('pointermove', 120);
  expect(box.hidden).toBe(true);
  touch('pointerdown');
  vi.advanceTimersByTime(200);
  touch('pointerup');
  groups.dispatchEvent(new Event('pointerleave'));
  vi.advanceTimersByTime(100);
  expect(box.hidden).toBe(true);
  touch('pointerdown');
  vi.advanceTimersByTime(1000);
  expect(box.hidden).toBe(true);
  touch('pointerup');
  groups.dispatchEvent(new Event('pointerleave'));
  vi.advanceTimersByTime(1000);
  const name = document.querySelector('[data-id="img-id"] .name')!;
  name.getBoundingClientRect = () => new DOMRect(50, 0, 200, 20);
  for (const [part, x, shows] of [
    ['.meta-phone', 100, true],
    ['', 100, true],
    ['', 300, false],
    ['.lead', 60, false],
  ] as const) {
    touch('pointerdown', x, part);
    vi.advanceTimersByTime(500);
    expect(box.hidden, `${part || 'row'} at ${x}`).toBe(!shows);
    touch('pointerup', x, part);
    groups.dispatchEvent(new Event('pointerleave'));
    vi.advanceTimersByTime(400);
  }
  const height = innerHeight;
  Object.defineProperty(window, 'innerHeight', {
    value: 390,
    configurable: true,
  });
  try {
    touch('pointerdown', 100, '.name', 180);
    vi.advanceTimersByTime(500);
    expect(box.hidden).toBe(false);
    expect(box.style.top).toBe(`${390 - 8 - 240}px`);
  } finally {
    Object.defineProperty(window, 'innerHeight', {
      value: height,
      configurable: true,
    });
  }
});
test('image previews follow the list: one load at a time, and stale or dismissed previews hide', async () => {
  vi.useFakeTimers();
  const images: HTMLImageElement[] = [];
  vi.stubGlobal(
    'Image',
    class extends Image {
      constructor() {
        super();
        images.push(this);
      }
    },
  );
  const photo = (id: string) => ({
    id,
    name: `${id}.png`,
    size: 4096,
    uploadedAt: '2026-10-18T12:00:00Z',
    expiresAt: '2099-11-17T00:00:00Z',
  });
  let files = [photo('a'), photo('b'), ...listing.files];
  await mount(
    vi.fn(
      async (url: RequestInfo | URL) =>
        new Response(
          JSON.stringify(
            String(url) === '/api/session'
              ? { authenticated: true, csrfToken: 'test-csrf' }
              : { ...listing, files },
          ),
        ),
    ),
  );
  const box = document.querySelector<HTMLElement>('#hover-preview')!,
    groups = document.querySelector('#groups')!;
  const move = (id: string) =>
    document.querySelector(`[data-id="${id}"] .name`)!.dispatchEvent(
      Object.assign(new Event('pointermove', { bubbles: true }), {
        clientX: 100,
        clientY: 100,
        pointerType: 'mouse',
        buttons: 0,
      }),
    );
  const hover = (id: string) => {
    move(id);
    vi.advanceTimersByTime(400);
  };
  hover('a');
  groups.dispatchEvent(new Event('pointerleave'));
  hover('a');
  expect(images).toHaveLength(1);
  hover('b');
  expect(images).toHaveLength(2);
  expect(images[0].hasAttribute('src')).toBe(false);
  images[1].dispatchEvent(new Event('load'));
  expect(box.hidden).toBe(false);
  window.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
  );
  expect(box.hidden).toBe(true);
  hover('b');
  expect(box.hidden).toBe(true);
  hover('a');
  hover('b');
  expect(box.hidden).toBe(false);
  groups.dispatchEvent(new Event('wheel'));
  expect(box.hidden).toBe(true);
  hover('b');
  expect(box.hidden).toBe(false);
  files = files.filter((f) => f.id !== 'b');
  click('#refresh');
  await tick();
  expect(box.hidden).toBe(true);
  hover('a');
  const late = images.at(-1)!;
  files = files.filter((f) => f.id !== 'a');
  click('#refresh');
  await tick();
  late.dispatchEvent(new Event('load'));
  expect(box.hidden).toBe(true);
  files = [photo('c'), ...listing.files];
  click('#refresh');
  await tick();
  hover('c');
  images.at(-1)!.dispatchEvent(new Event('load'));
  expect(box.hidden).toBe(false);
  click('#nav-settings');
  expect(box.hidden).toBe(true);
});
test('image previews retry after a failed load, hide when rows move, cancel for a cached image, and stay dismissed after a second Escape', async () => {
  vi.useFakeTimers();
  const images: HTMLImageElement[] = [];
  vi.stubGlobal(
    'Image',
    class extends Image {
      constructor() {
        super();
        images.push(this);
      }
    },
  );
  const photo = (id: string, day = 18) => ({
    id,
    name: `${id}.png`,
    size: 4096,
    uploadedAt: `2026-10-${day}T12:00:00Z`,
    expiresAt: '2099-11-17T00:00:00Z',
  });
  let files = [photo('a'), photo('b')];
  await mount(
    vi.fn(
      async (url: RequestInfo | URL) =>
        new Response(
          JSON.stringify(
            String(url) === '/api/session'
              ? { authenticated: true, csrfToken: 'test-csrf' }
              : { ...listing, files },
          ),
        ),
    ),
  );
  const box = document.querySelector<HTMLElement>('#hover-preview')!,
    groups = document.querySelector('#groups')!;
  const hover = (id: string) => {
    document.querySelector(`[data-id="${id}"] .name`)!.dispatchEvent(
      Object.assign(new Event('pointermove', { bubbles: true }), {
        clientX: 100,
        clientY: 100,
        pointerType: 'mouse',
        buttons: 0,
      }),
    );
    vi.advanceTimersByTime(400);
  };
  hover('a');
  images[0].dispatchEvent(new Event('error'));
  expect(images[0].getAttribute('src')).toBe('/api/files/a/download');
  images[0].dispatchEvent(new Event('error'));
  expect(box.hidden).toBe(true);
  hover('a');
  expect(images).toHaveLength(1);
  groups.dispatchEvent(new Event('pointerleave'));
  hover('a');
  expect(images).toHaveLength(2);
  images[1].dispatchEvent(new Event('load'));
  expect(box.hidden).toBe(false);
  hover('b');
  expect(images).toHaveLength(3);
  hover('a');
  expect(box.hidden).toBe(false);
  expect(images[2].hasAttribute('src')).toBe(false);
  for (let i = 0; i < 2; i++)
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
  hover('a');
  expect(box.hidden).toBe(true);
  hover('b');
  hover('a');
  expect(box.hidden).toBe(false);
  files = [photo('c', 20), ...files];
  click('#refresh');
  await tick();
  expect(box.hidden).toBe(true);
  hover('a');
  expect(box.hidden).toBe(false);
  click('#refresh');
  await tick();
  expect(box.hidden).toBe(false);
});
test('a failed image or video preview falls back to the original download and shows it', async () => {
  vi.useFakeTimers();
  const images: HTMLImageElement[] = [],
    videos: HTMLVideoElement[] = [];
  vi.stubGlobal(
    'Image',
    class extends Image {
      constructor() {
        super();
        images.push(this);
      }
    },
  );
  const create = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation(
    (tag: string, options?: ElementCreationOptions) => {
      const el = create(tag, options);
      if (el instanceof HTMLVideoElement) videos.push(el);
      return el;
    },
  );
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  const file = (id: string, name: string) => ({
    id,
    name,
    size: 4096,
    uploadedAt: '2026-10-18T12:00:00Z',
    expiresAt: '2099-11-17T00:00:00Z',
  });
  await mount(
    vi.fn(
      async (url: RequestInfo | URL) =>
        new Response(
          JSON.stringify(
            String(url) === '/api/session'
              ? { authenticated: true, csrfToken: 'test-csrf' }
              : {
                  ...listing,
                  files: [file('pic', 'pic.webp'), file('clip', 'clip.mov')],
                },
          ),
        ),
    ),
  );
  const box = document.querySelector<HTMLElement>('#hover-preview')!,
    groups = document.querySelector('#groups')!;
  const hover = (id: string) => {
    document.querySelector(`[data-id="${id}"] .name`)!.dispatchEvent(
      Object.assign(new Event('pointermove', { bubbles: true }), {
        clientX: 100,
        clientY: 100,
        pointerType: 'mouse',
        buttons: 0,
      }),
    );
    vi.advanceTimersByTime(400);
  };
  hover('pic');
  expect(images[0].getAttribute('src')).toBe('/api/files/pic/preview');
  images[0].dispatchEvent(new Event('error'));
  expect(images[0].getAttribute('src')).toBe('/api/files/pic/download');
  expect(box.firstElementChild?.className).toBe('preview-skeleton');
  images[0].dispatchEvent(new Event('load'));
  expect(box.firstElementChild).toBe(images[0]);
  groups.dispatchEvent(new Event('pointerleave'));
  hover('clip');
  expect(videos[0].getAttribute('src')).toBe('/api/files/clip/preview');
  videos[0].dispatchEvent(new Event('error'));
  expect(videos[0].getAttribute('src')).toBe('/api/files/clip/download');
  videos[0].dispatchEvent(new Event('loadeddata'));
  expect(box.firstElementChild).toBe(videos[0]);
  expect(images).toHaveLength(1);
  expect(videos).toHaveLength(1);
  vi.restoreAllMocks();
});
test('videos preview a muted loop of their first seconds, and text files their first lines, fetched as a range', async () => {
  vi.useFakeTimers();
  const videos: HTMLVideoElement[] = [];
  const create = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation(
    (tag: string, options?: ElementCreationOptions) => {
      const el = create(tag, options);
      if (el instanceof HTMLVideoElement) videos.push(el);
      return el;
    },
  );
  const play = vi
    .spyOn(HTMLMediaElement.prototype, 'play')
    .mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  const file = (id: string, name: string) => ({
    id,
    name,
    size: 1024 ** 3,
    uploadedAt: '2026-10-18T12:00:00Z',
    expiresAt: '2099-11-17T00:00:00Z',
  });
  const text = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`)
    .join('\n')
    .replace('line 2', '<b>line 2</b>');
  const fetcher = vi.fn(async (url: RequestInfo | URL) =>
    String(url) === '/api/files/notes-id/download'
      ? new Response(text, { status: 206 })
      : new Response(
          JSON.stringify(
            String(url) === '/api/session'
              ? { authenticated: true, csrfToken: 'test-csrf' }
              : {
                  ...listing,
                  files: [
                    file('clip-id', 'Clip.MP4'),
                    file('notes-id', 'notes.md'),
                    ...listing.files,
                  ],
                },
          ),
        ),
  );
  await mount(fetcher);
  const box = document.querySelector<HTMLElement>('#hover-preview')!,
    groups = document.querySelector('#groups')!;
  const hover = (id: string) => {
    document.querySelector(`[data-id="${id}"] .name`)!.dispatchEvent(
      Object.assign(new Event('pointermove', { bubbles: true }), {
        clientX: 100,
        clientY: 100,
        pointerType: 'mouse',
        buttons: 0,
      }),
    );
    vi.advanceTimersByTime(400);
  };
  hover('clip-id');
  expect(videos).toHaveLength(1);
  const video = videos[0];
  expect(video.getAttribute('src')).toBe('/api/files/clip-id/preview');
  expect(video.muted).toBe(true);
  expect(box.firstElementChild?.className).toBe('preview-skeleton');
  video.dispatchEvent(new Event('loadeddata'));
  expect(box.hidden).toBe(false);
  expect(box.firstElementChild).toBe(video);
  expect(play).toHaveBeenCalled();
  Object.defineProperty(video, 'currentTime', { value: 3.2, writable: true });
  video.dispatchEvent(new Event('timeupdate'));
  expect(video.currentTime).toBe(0);
  groups.dispatchEvent(new Event('pointerleave'));
  expect(box.hidden).toBe(true);
  expect(video.hasAttribute('src')).toBe(false);
  expect(box.querySelector('video')).toBeNull();
  hover('notes-id');
  await tick();
  const call = fetcher.mock.calls.find(
    ([url]) => String(url) === '/api/files/notes-id/download',
  ) as unknown as [string, RequestInit];
  expect(new Headers(call[1].headers).get('Range')).toBe('bytes=0-4095');
  expect(box.hidden).toBe(false);
  const pre = box.querySelector('pre')!;
  expect(pre.querySelector('b')).toBeNull();
  expect(pre.textContent!.split('\n')).toHaveLength(16);
  expect(pre.textContent).toContain('<b>line 2</b>');
  groups.dispatchEvent(new Event('pointerleave'));
  hover('notes-id');
  await tick();
  expect(box.querySelector('pre')).toBe(pre);
  expect(
    fetcher.mock.calls.filter(
      ([url]) => String(url) === '/api/files/notes-id/download',
    ),
  ).toHaveLength(1);
  vi.restoreAllMocks();
});
test('a video still loading stops when hidden, a cancelled text read cannot untrack the next load, text stays within 4 KiB, and short videos loop', async () => {
  vi.useFakeTimers();
  const videos: HTMLVideoElement[] = [];
  const create = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation(
    (tag: string, options?: ElementCreationOptions) => {
      const el = create(tag, options);
      if (el instanceof HTMLVideoElement) videos.push(el);
      return el;
    },
  );
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  const file = (id: string, name: string) => ({
    id,
    name,
    size: 1024 ** 2,
    uploadedAt: '2026-10-18T12:00:00Z',
    expiresAt: '2099-11-17T00:00:00Z',
  });
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const fetcher = vi.fn(async (url: RequestInfo | URL) => {
    if (String(url) === '/api/files/slow-id/download') {
      await held;
      return new Response('late text', { status: 206 });
    }
    if (String(url) === '/api/files/wide-id/download')
      return new Response('€'.repeat(4000), { status: 200 });
    return new Response(
      JSON.stringify(
        String(url) === '/api/session'
          ? { authenticated: true, csrfToken: 'test-csrf' }
          : {
              ...listing,
              files: [
                file('clip-id', 'clip.webm'),
                file('slow-id', 'slow.txt'),
                file('wide-id', 'wide.txt'),
                ...listing.files,
              ],
            },
      ),
    );
  });
  await mount(fetcher);
  const box = document.querySelector<HTMLElement>('#hover-preview')!,
    groups = document.querySelector('#groups')!;
  const hover = (id: string) => {
    document.querySelector(`[data-id="${id}"] .name`)!.dispatchEvent(
      Object.assign(new Event('pointermove', { bubbles: true }), {
        clientX: 100,
        clientY: 100,
        pointerType: 'mouse',
        buttons: 0,
      }),
    );
    vi.advanceTimersByTime(400);
  };
  hover('clip-id');
  expect(videos[0].loop).toBe(true);
  groups.dispatchEvent(new Event('pointerleave'));
  expect(videos[0].hasAttribute('src')).toBe(false);
  hover('slow-id');
  hover('clip-id');
  release();
  await tick();
  expect(box.firstElementChild?.className).toBe('preview-skeleton');
  groups.dispatchEvent(new Event('pointerleave'));
  expect(videos[1].hasAttribute('src')).toBe(false);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  hover('clip-id');
  const capped = videos[2];
  capped.dispatchEvent(new Event('loadeddata'));
  expect(box.firstElementChild).toBe(capped);
  vi.advanceTimersByTime(5000);
  expect(capped.hasAttribute('src')).toBe(true);
  vi.advanceTimersByTime(1000);
  expect(capped.hasAttribute('src')).toBe(false);
  expect(box.hidden).toBe(false);
  expect(box.firstElementChild?.tagName).toBe('CANVAS');
  groups.dispatchEvent(new Event('pointerleave'));
  hover('clip-id');
  vi.advanceTimersByTime(6000);
  expect(videos[3].hasAttribute('src')).toBe(false);
  expect(box.hidden).toBe(true);
  videos[3].dispatchEvent(new Event('loadeddata'));
  expect(box.hidden).toBe(true);
  groups.dispatchEvent(new Event('pointerleave'));
  hover('clip-id');
  vi.advanceTimersByTime(1000);
  videos[4].dispatchEvent(new Event('error'));
  videos[4].dispatchEvent(new Event('error'));
  groups.dispatchEvent(new Event('pointerleave'));
  hover('clip-id');
  videos[5].dispatchEvent(new Event('loadeddata'));
  vi.advanceTimersByTime(6000);
  expect(videos[5].hasAttribute('src')).toBe(false);
  groups.dispatchEvent(new Event('pointerleave'));
  hover('wide-id');
  await tick();
  const shown = new TextEncoder().encode(
    box.querySelector('pre')!.textContent!,
  );
  expect(shown.length).toBeLessThanOrEqual(4096);
  expect(shown.length).toBeGreaterThan(4000);
  vi.restoreAllMocks();
});

test('Text navigation filters notes by search, sends authenticated JSON and refreshes on demand without changing the file shelf', async () => {
  vi.useFakeTimers();
  const frozen = new Date('2026-11-08T00:00:00Z');
  vi.setSystemTime(frozen);
  const api = service();
  const note = (id: string, text: string) => ({
    id,
    text,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 86400000).toISOString(),
  });
  let texts = [note('a', 'alpha note'), note('b', 'beta note')];
  const fetcher = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    if (String(url).startsWith('/api/texts'))
      return Response.json(
        init?.method === 'POST'
          ? {
              id: 'note',
              text: JSON.parse(String(init.body)).text,
              createdAt: new Date().toISOString(),
              expiresAt: new Date(Date.now() + 86400000).toISOString(),
            }
          : { texts },
      );
    return api.fetcher(url);
  });
  const textGets = () =>
    fetcher.mock.calls.filter(
      ([url, init]) => String(url) === '/api/texts' && init?.method === 'GET',
    ).length;
  const shown = () =>
    [...document.querySelectorAll('#text-items article pre')].map(
      (x) => x.textContent,
    );
  await mount(fetcher);
  expect(fetcher.mock.calls.some((c) => String(c[0]) === '/api/texts')).toBe(
    false,
  );
  click('.nav-item[data-tab="text"]');
  await expect
    .poll(shown, { interval: 0 })
    .toEqual(['alpha note', 'beta note']);
  expect(document.querySelector('#page-title')?.textContent).toBe('Text');
  expect(textGets()).toBe(1);
  const search = document.querySelector<HTMLInputElement>('#search')!;
  expect(search.placeholder).toBe('Search text');
  search.value = 'BETA';
  search.dispatchEvent(new Event('input'));
  expect(shown()).toEqual(['beta note']);
  const draft = document.querySelector<HTMLTextAreaElement>('#text-draft')!;
  draft.value = 'hello';
  draft.dispatchEvent(new Event('input'));
  document
    .querySelector('#text-form')!
    .dispatchEvent(new Event('submit', { cancelable: true }));
  await expect
    .poll(
      () =>
        draft.value === '' &&
        !document.querySelector('#fresh')!.classList.contains('busy'),
      { interval: 0 },
    )
    .toBe(true);
  expect(fetcher).toHaveBeenCalledWith(
    '/api/texts',
    expect.objectContaining({
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'X-CSRF-Token': 'test-csrf',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text: 'hello' }),
    }),
  );
  texts = [note('fresh', 'fresh from another device')];
  expect(shown()).not.toContain('fresh from another device');
  const before = textGets();
  click('#refresh');
  await expect
    .poll(shown, { interval: 0 })
    .toEqual(['fresh from another device']);
  expect(textGets()).toBe(before + 1);
  expect(Date.now()).toBe(frozen.getTime());
  click('.nav-item[data-tab="inbox"]');
  expect(rows()).toHaveLength(2);
  expect(document.querySelector('#page-title')?.textContent).toBe('Inbox');
});

test.each([
  ['Text', '.nav-item[data-tab="text"]'],
  ['Settings', '#nav-settings'],
  ['mobile Transfers', '#nav-transfers'],
])(
  'leaving Inbox for %s prevents stale file actions',
  async (_name, destination) => {
    vi.useFakeTimers();
    vi.stubGlobal('innerWidth', 390);
    const api = service();
    const fetcher = vi.fn(async (url: RequestInfo | URL) =>
      String(url) === '/api/texts'
        ? Response.json({
            texts: [
              {
                id: 'note',
                text: 'Keep this text',
                createdAt: new Date().toISOString(),
                expiresAt: '2099-11-17T00:00:00Z',
              },
            ],
          })
        : api.fetcher(url),
    );
    await mount(fetcher);
    click('[data-del="old-id"]');
    click('[data-id="new-id"] .check');
    expect(document.querySelector('#sel-count')?.textContent).toBe('1');
    const staleDelete = document.querySelector<HTMLElement>('#sel-delete')!;
    const staleDownload = document.querySelector<HTMLElement>('#sel-download')!;
    click(destination);
    await tick();
    staleDelete.click();
    await vi.advanceTimersByTimeAsync(5000);
    expect(deletes(fetcher)).toEqual([]);
    expect(
      document.querySelector('#select-bar')!.classList.contains('out'),
    ).toBe(true);

    const staleConfirm = document.querySelector<HTMLElement>(
      '[data-confirm="old-id"]',
    )!;
    expect(staleConfirm.isConnected).toBe(true);
    staleConfirm.click();
    const rowDownload = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
    });
    document.querySelector('[data-dl="new-id"]')!.dispatchEvent(rowDownload);
    expect(rowDownload.defaultPrevented).toBe(true);
    click('[data-id="new-id"] .check');
    click('#select-all');
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'a', ctrlKey: true }),
    );
    const downloads = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});
    staleDownload.dispatchEvent(new MouseEvent('click'));
    const downloadCount = downloads.mock.calls.length;
    downloads.mockRestore();
    staleDelete.click();
    await vi.advanceTimersByTimeAsync(5000);
    expect(deletes(fetcher)).toEqual([]);
    expect(downloadCount).toBe(0);
    expect(
      document.querySelector('#select-bar')!.classList.contains('out'),
    ).toBe(true);
    if (destination.includes('text'))
      expect(document.querySelector('#text-shelf')!.textContent).toContain(
        'Keep this text',
      );

    click('.nav-item[data-tab="inbox"]');
    expect(rows()).toHaveLength(2);
    expect(
      document.querySelector<HTMLInputElement>('[data-id="new-id"] .check')!
        .checked,
    ).toBe(false);
    click('[data-id="new-id"] .check');
    click('#sel-delete');
    expect(rows()).toHaveLength(1);
    click('#notice button');
    await vi.advanceTimersByTimeAsync(5000);
    expect(rows()).toHaveLength(2);
    expect(deletes(fetcher)).toEqual([]);
  },
);

test('selection stays usable with desktop Transfers and clears when resizing hides Inbox', async () => {
  vi.stubGlobal('innerWidth', 1440);
  await mount();
  click('[data-id="new-id"] .check');
  click('#nav-transfers');
  expect(document.querySelector('#select-bar')!.classList.contains('out')).toBe(
    false,
  );
  vi.stubGlobal('innerWidth', 390);
  window.dispatchEvent(new Event('resize'));
  expect(document.querySelector('#select-bar')!.classList.contains('out')).toBe(
    true,
  );
  window.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'a', ctrlKey: true }),
  );
  expect(document.querySelector('#sel-count')!.textContent).toBe('0');
  vi.stubGlobal('innerWidth', 1440);
  window.dispatchEvent(new Event('resize'));
  click('[data-id="new-id"] .check');
  expect(document.querySelector('#sel-count')!.textContent).toBe('1');
});

test('desktop Transfers navigation leaves Text so the transfer panel is visible', async () => {
  vi.stubGlobal('innerWidth', 1440);
  const api = service();
  await mount(
    vi.fn(async (url: RequestInfo | URL) =>
      String(url) === '/api/texts'
        ? Response.json({ texts: [] })
        : api.fetcher(url),
    ),
  );
  click('.nav-item[data-tab="text"]');
  await tick();
  click('#nav-transfers');
  expect(document.querySelector<HTMLElement>('#shelf-app')!.dataset.tab).toBe(
    'inbox',
  );
});

test('returning to Inbox rerenders after the shared search is cleared', async () => {
  const api = service();
  await mount(
    vi.fn(async (url: RequestInfo | URL) =>
      String(url) === '/api/texts'
        ? Response.json({ texts: [] })
        : api.fetcher(url),
    ),
  );
  const search = document.querySelector<HTMLInputElement>('#search')!;
  search.value = 'missing';
  search.dispatchEvent(new Event('input'));
  expect(rows()).toHaveLength(0);
  click('.nav-item[data-tab="text"]');
  await tick();
  click('.nav-item[data-tab="inbox"]');
  expect(search.value).toBe('');
  expect(rows()).toHaveLength(2);
});

test('pending Text send leaves Inbox search and focus alone', async () => {
  let finish!: (r: Response) => void;
  const api = service();
  await mount(
    vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url) === '/api/texts')
        return init?.method === 'POST'
          ? new Promise<Response>((resolve) => {
              finish = resolve;
            })
          : Response.json({ texts: [] });
      return api.fetcher(url);
    }),
  );
  click('.nav-item[data-tab="text"]');
  await tick();
  const draft = document.querySelector<HTMLTextAreaElement>('#text-draft')!;
  draft.value = 'hello';
  draft.dispatchEvent(new Event('input'));
  document
    .querySelector('#text-form')!
    .dispatchEvent(new Event('submit', { cancelable: true }));
  click('.nav-item[data-tab="inbox"]');
  const search = document.querySelector<HTMLInputElement>('#search')!;
  search.focus();
  search.value = 'archive';
  search.dispatchEvent(new Event('input'));
  finish(
    Response.json({
      id: 'new',
      text: 'hello',
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
    }),
  );
  await tick();
  expect(search.value).toBe('archive');
  expect(document.activeElement).toBe(search);
});

test('Inbox shows waiting text count without fetching text bodies', async () => {
  const fetcher = vi.fn(async (url: RequestInfo | URL) =>
    Response.json(
      String(url) === '/api/session'
        ? { authenticated: true, csrfToken: 'test-csrf' }
        : { ...listing, textCount: 3 },
    ),
  );
  await mount(fetcher);
  expect(document.querySelector('#nav-texts')?.textContent).toBe('3');
  expect(fetcher.mock.calls.map((x) => String(x[0]))).toEqual([
    '/api/session',
    '/api/files',
  ]);
});

test('Text preference survives a login round trip without the URL hash', async () => {
  history.replaceState(null, '', '#text');
  await mount(vi.fn().mockResolvedValue(new Response('', { status: 401 })));
  history.replaceState(null, '', '/');
  const api = service();
  await mount(
    vi.fn(async (url: RequestInfo | URL) =>
      String(url) === '/api/texts'
        ? Response.json({ texts: [] })
        : api.fetcher(url),
    ),
  );
  expect(document.querySelector<HTMLElement>('#shelf-app')!.dataset.tab).toBe(
    'text',
  );
});

test('shelf navigation stays out of the page body, with Text koi canvas', async () => {
  const api = service();
  await mount(
    vi.fn(async (url: RequestInfo | URL) =>
      String(url) === '/api/texts'
        ? Response.json({ texts: [] })
        : api.fetcher(url),
    ),
  );
  expect(
    document.querySelector(
      '.center .tabs, .center [data-tab="text"], .center [data-tab="inbox"]',
    ),
  ).toBeNull();
  click('.nav-item[data-tab="text"]');
  await tick();
  expect(document.querySelector('#text-pond')).not.toBeNull();
  expect(
    document
      .querySelector('.nav-item[data-tab="text"]')
      ?.getAttribute('aria-current'),
  ).toBe('page');
  vi.stubGlobal('innerWidth', 390);
  click('#menu-btn');
  expect(
    document.querySelector('#sheet-slot [data-tab="transfers"]'),
  ).toBeNull();
  click('#sheet-close');
  click('#nav-transfers');
  expect(document.querySelector<HTMLElement>('#sheet')!.hidden).toBe(true);
  expect(document.querySelector<HTMLElement>('#shelf-app')!.dataset.tab).toBe(
    'transfers',
  );
  expect(
    document.querySelector('#nav-transfers')?.getAttribute('aria-expanded'),
  ).toBe('true');
});

async function mountCrumb() {
  vi.stubGlobal('innerWidth', 390);
  const api = service();
  await mount(
    vi.fn(async (url: RequestInfo | URL) =>
      String(url) === '/api/texts'
        ? Response.json({ texts: [] })
        : api.fetcher(url),
    ),
  );
  return {
    button: document.querySelector<HTMLButtonElement>('.crumb button')!,
    menu: document.querySelector<HTMLElement>('#crumb-menu')!,
    title: document.querySelector<HTMLElement>('#page-title')!,
  };
}

test('the breadcrumb switches between Inbox and Text, without Settings', async () => {
  const { button, menu, title } = await mountCrumb();
  const options = [...menu.querySelectorAll('a')];
  const current = () =>
    menu.querySelector('[aria-current="page"]')?.textContent?.trim();
  expect(options.map((x) => x.textContent?.trim())).toEqual(['Inbox', 'Text']);
  expect(menu.hidden).toBe(true);
  expect(button.getAttribute('aria-expanded')).toBe('false');

  button.click();
  expect(menu.hidden).toBe(false);
  expect(button.getAttribute('aria-expanded')).toBe('true');
  expect(current()).toBe('Inbox');

  options[1].focus();
  options[1].click();
  await tick();
  expect(title.textContent).toBe('Text');
  expect(document.querySelector<HTMLElement>('#text-shelf')!.hidden).toBe(
    false,
  );
  expect(menu.hidden).toBe(true);
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(button);
  expect(current()).toBe('Text');

  click('#nav-settings');
  expect(title.textContent).toBe('Settings');
  expect(current()).toBeUndefined();
  button.click();
  options[0].click();
  expect(title.textContent).toBe('Inbox');
});

test('the breadcrumb menu closes on a second press, an outside press or Escape', async () => {
  const { button, menu, title } = await mountCrumb();
  const press = (target: Element) =>
    target.dispatchEvent(new Event('pointerdown', { bubbles: true }));

  button.click();
  press(button);
  button.click();
  expect(menu.hidden).toBe(true);

  button.click();
  press(menu);
  expect(menu.hidden).toBe(false);
  press(document.querySelector('#groups')!);
  expect(menu.hidden).toBe(true);
  expect(button.getAttribute('aria-expanded')).toBe('false');

  document.querySelector<HTMLInputElement>('#groups .row input')!.click();
  expect(document.querySelector('#groups .row.selected')).not.toBeNull();
  button.click();
  menu.querySelector('a')!.focus();
  menu
    .querySelector('a')!
    .dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
  expect(menu.hidden).toBe(true);
  expect(document.activeElement).toBe(button);
  expect(document.querySelector('#groups .row.selected')).not.toBeNull();
  expect(title.textContent).toBe('Inbox');
});

test('the breadcrumb menu closes when focus moves out of it or the window outgrows it', async () => {
  const { button, menu } = await mountCrumb();
  const search = document.querySelector<HTMLElement>('#search')!;
  button.focus();
  button.click();
  menu.querySelector('a')!.focus();
  expect(menu.hidden).toBe(false);
  search.focus();
  expect(menu.hidden).toBe(true);
  expect(document.activeElement).toBe(search);

  search.blur();
  button.click();
  expect(document.activeElement).toBe(document.body);
  document.querySelector<HTMLElement>('#menu-btn')!.focus();
  expect(menu.hidden).toBe(true);

  button.click();
  window.dispatchEvent(new Event('resize'));
  expect(menu.hidden).toBe(false);
  vi.stubGlobal('innerWidth', 861);
  window.dispatchEvent(new Event('resize'));
  expect(menu.hidden).toBe(true);
});

test('Inbox and Text share one 60 s refresh, hidden-tab pause, return refresh, manual Refresh and offline retry', async () => {
  vi.useFakeTimers();
  history.replaceState(null, '', '#text');
  let visible = true,
    down = false;
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => (visible ? 'visible' : 'hidden'),
  });
  const api = service();
  const fetcher = vi.fn(async (url: RequestInfo | URL) => {
    if (down && String(url) !== '/api/session')
      throw new TypeError('Failed to fetch');
    return String(url) === '/api/texts'
      ? Response.json({ texts: [] })
      : api.fetcher(url);
  });
  const calls = () => {
    const paths = fetcher.mock.calls.map((c) => String(c[0]));
    fetcher.mockClear();
    return paths.sort();
  };
  try {
    await mount(fetcher);
    await tick();
    expect(calls()).toEqual(['/api/files', '/api/session', '/api/texts']);
    await vi.advanceTimersByTimeAsync(59_000);
    expect(calls()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls()).toEqual(['/api/files', '/api/texts']);
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls()).toEqual([]);
    expect(document.querySelector('#text-sync')?.textContent).toBe(
      'Up to date · refreshes every 60s',
    );
    expect(document.querySelector('#refresh')?.getAttribute('aria-label')).toBe(
      'Refresh now (auto-refresh in 55 seconds)',
    );
    visible = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(calls()).toEqual([]);
    visible = true;
    document.dispatchEvent(new Event('visibilitychange'));
    await tick();
    expect(calls()).toEqual(['/api/files', '/api/texts']);
    click('#refresh');
    await tick();
    expect(calls()).toEqual(['/api/files', '/api/texts']);
    down = true;
    click('#refresh');
    await tick();
    expect(document.querySelector<HTMLElement>('#offline')!.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>('#text-error')!.hidden).toBe(
      false,
    );
    calls();
    visible = false;
    document.dispatchEvent(new Event('visibilitychange'));
    down = false;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(calls()).toEqual(['/api/files', '/api/texts']);
    expect(document.querySelector<HTMLElement>('#offline')!.hidden).toBe(true);
    expect(document.querySelector<HTMLElement>('#text-error')!.hidden).toBe(
      true,
    );
    visible = true;
    document.dispatchEvent(new Event('visibilitychange'));
    click('.nav-item[data-tab="inbox"]');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls()).toEqual(['/api/files']);
    click('.nav-item[data-tab="text"]');
    await tick();
    expect(calls()).toEqual(['/api/files', '/api/texts']);
  } finally {
    delete (document as { visibilityState?: unknown }).visibilityState;
  }
});

test.each(['network', 'server', 'body'])(
  'a Text %s failure keeps the shared 10 s retry even when Inbox succeeds later',
  async (failure) => {
    vi.useFakeTimers();
    history.replaceState(null, '', '#text');
    let down = false;
    const api = service();
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url) === '/api/texts') {
        if (down) {
          if (failure === 'network') throw new TypeError('Failed to fetch');
          if (failure === 'body') return new Response('{');
          return Response.json({ error: 'Host unavailable' }, { status: 503 });
        }
        return Response.json({ texts: [] });
      }
      if (String(url) === '/api/files') await tick();
      return api.fetcher(url);
    });
    await mount(fetcher);
    down = true;
    click('#refresh');
    await vi.advanceTimersByTimeAsync(0);
    expect(document.querySelector<HTMLElement>('#offline')!.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>('#text-error')!.hidden).toBe(
      false,
    );
    fetcher.mockClear();
    await vi.advanceTimersByTimeAsync(9999);
    expect(fetcher).not.toHaveBeenCalled();
    down = false;
    await vi.advanceTimersByTimeAsync(1);
    expect(fetcher.mock.calls.map(([url]) => String(url)).sort()).toEqual([
      '/api/files',
      '/api/texts',
    ]);
    expect(document.querySelector<HTMLElement>('#offline')!.hidden).toBe(true);
    expect(document.querySelector<HTMLElement>('#text-error')!.hidden).toBe(
      true,
    );
  },
);

test.each(['send', 'delete'])(
  'Text %s during a pending shared fetch queues one fresh pair without overlapping',
  async (mutation) => {
    vi.useFakeTimers();
    history.replaceState(null, '', '#text');
    const note = (id: string) => ({
      id,
      text: id,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
    });
    let items = [note('original')];
    let pause = false;
    let release!: () => void;
    const api = service();
    const fetcher = vi.fn(
      async (url: RequestInfo | URL, init?: RequestInit) => {
        if (String(url).startsWith('/api/texts/')) {
          items = [];
          return new Response(null, { status: 204 });
        }
        if (String(url) === '/api/texts') {
          if (init?.method === 'POST') {
            const item = note(JSON.parse(String(init.body)).text);
            items = [item, ...items];
            return Response.json(item);
          }
          const snapshot = [...items];
          if (pause) {
            pause = false;
            await new Promise<void>((resolve) => {
              release = resolve;
            });
          }
          return Response.json(
            { texts: snapshot },
            { headers: { ETag: '"version"' } },
          );
        }
        return api.fetcher(url);
      },
    );
    await mount(fetcher);
    fetcher.mockClear();
    pause = true;
    click('#refresh');
    await tick();
    if (mutation === 'send') {
      for (const text of ['first', 'second']) {
        const draft =
          document.querySelector<HTMLTextAreaElement>('#text-draft')!;
        draft.value = text;
        draft.dispatchEvent(new Event('input'));
        document
          .querySelector('#text-form')!
          .dispatchEvent(new Event('submit', { cancelable: true }));
        await tick();
      }
    } else {
      click('[data-text-delete]');
      click('[data-text-confirm]');
      await vi.advanceTimersByTimeAsync(4000);
    }
    const gets = () =>
      fetcher.mock.calls.filter(
        ([url, init]) => String(url) === '/api/texts' && init?.method === 'GET',
      );
    expect(gets()).toHaveLength(1);
    expect(gets()[0][1]?.headers).toEqual({ 'If-None-Match': '"version"' });
    items = [note('from another device'), ...items];
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(gets()).toHaveLength(2);
    expect(gets()[1][1]?.headers).toEqual({});
    expect(
      fetcher.mock.calls.filter(([url]) => String(url) === '/api/files'),
    ).toHaveLength(2);
    expect(
      [...document.querySelectorAll('#text-items pre')].map(
        (el) => el.textContent,
      ),
    ).toEqual(items.map((item) => item.text));
    await vi.advanceTimersByTimeAsync(59_000);
    expect(gets()).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1000);
    expect(gets()).toHaveLength(3);
  },
);

test.each(['inbox', 'text'])(
  '%s uses shared focus recovery once after a long blur and ignores a brief blur',
  async (tab) => {
    vi.useFakeTimers();
    let visible = true;
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => (visible ? 'visible' : 'hidden'),
    });
    if (tab === 'text') history.replaceState(null, '', '#text');
    const api = service();
    const fetcher = vi.fn(async (url: RequestInfo | URL) =>
      String(url) === '/api/texts'
        ? Response.json({ texts: [] })
        : api.fetcher(url),
    );
    try {
      await mount(fetcher);
      fetcher.mockClear();
      window.dispatchEvent(new Event('blur'));
      await vi.advanceTimersByTimeAsync(10_000);
      window.dispatchEvent(new Event('focus'));
      await vi.advanceTimersByTimeAsync(0);
      expect(fetcher).not.toHaveBeenCalled();
      window.dispatchEvent(new Event('blur'));
      await vi.advanceTimersByTimeAsync(6000);
      visible = false;
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(5000);
      visible = true;
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
      await vi.advanceTimersByTimeAsync(0);
      expect(fetcher.mock.calls.map(([url]) => String(url)).sort()).toEqual(
        tab === 'text' ? ['/api/files', '/api/texts'] : ['/api/files'],
      );
    } finally {
      delete (document as { visibilityState?: unknown }).visibilityState;
    }
  },
);

test.each([401, 403])(
  'Text refresh status %s locks both shelves and stops shared scheduling',
  async (status) => {
    vi.useFakeTimers();
    history.replaceState(null, '', '#text');
    let expired = false;
    const api = service();
    const fetcher = vi.fn(async (url: RequestInfo | URL) =>
      String(url) === '/api/texts'
        ? expired
          ? new Response(null, { status })
          : Response.json({ texts: [] })
        : api.fetcher(url),
    );
    await mount(fetcher);
    document.querySelector<HTMLTextAreaElement>('#text-draft')!.value =
      'private draft';
    expired = true;
    click('#refresh');
    await vi.advanceTimersByTimeAsync(0);
    expect(document.querySelector('#locked')).not.toBeNull();
    expect(document.querySelector('#text-draft')).toBeNull();
    expect(document.querySelector('#groups')).toBeNull();
    expect(document.body.textContent).not.toContain('private draft');
    fetcher.mockClear();
    await vi.advanceTimersByTimeAsync(120_000);
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetcher).not.toHaveBeenCalled();
  },
);

test('streamDownload coalesces small chunks into 2 MiB writes and uses parallel HTTP Range with If-Range for >= 8 MiB files', async () => {
  const total = 9 * 1024 * 1024;
  const full = new Uint8Array(total);
  for (let i = 0; i < total; i += 4096) full[i] = (i / 4096) & 255;
  const written: Uint8Array[] = [];
  const write = vi.fn(async (chunk: Uint8Array) => {
    written.push(new Uint8Array(chunk));
  });
  const close = vi.fn().mockResolvedValue(undefined);
  const abort = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(window, 'showSaveFilePicker', {
    configurable: true,
    value: vi.fn().mockResolvedValue({
      createWritable: async () => ({ write, close, abort }),
    }),
  });
  const rangeRequests: { range: string | null; ifRange: string | null }[] = [];
  const bigListing = {
    ...listing,
    files: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'large.bin',
        size: total,
        uploadedAt: '2026-10-18T12:00:00Z',
        expiresAt: '2099-11-17T00:00:00Z',
      },
    ],
  };
  const fetcher = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const u = String(url);
    if (u === '/api/session')
      return Response.json({ authenticated: true, csrfToken: 'test-csrf' });
    if (u === '/api/files') return Response.json(bigListing);
    if (u.endsWith('/download')) {
      const headers = new Headers(init?.headers);
      const range = headers.get('Range');
      const ifRange = headers.get('If-Range');
      rangeRequests.push({ range, ifRange });
      const m = /^bytes=(\d+)-(\d+)$/.exec(range ?? '');
      expect(m).not.toBeNull();
      const start = Number(m![1]);
      const end = Math.min(Number(m![2]), total - 1);
      if (start === 4 * 1024 * 1024)
        await new Promise((r) => setTimeout(r, 20));
      const body = full.subarray(start, end + 1);
      return new Response(body, {
        status: 206,
        headers: {
          ETag: '"11111111-1111-4111-8111-111111111111"',
          'Content-Range': `bytes ${start}-${end}/${total}`,
          'Content-Length': String(body.byteLength),
        },
      });
    }
    return Response.json({});
  });
  try {
    await mount(fetcher as unknown as ReturnType<typeof service>['fetcher']);
    click('[data-dl="11111111-1111-4111-8111-111111111111"]');
    await vi.waitFor(() =>
      expect(document.querySelector('.tr.done')).not.toBeNull(),
    );
    expect(rangeRequests.length).toBe(3);
    expect(rangeRequests[0]).toEqual({
      range: `bytes=0-${4 * 1024 * 1024 - 1}`,
      ifRange: null,
    });
    expect(rangeRequests[1].ifRange).toBe(
      '"11111111-1111-4111-8111-111111111111"',
    );
    expect(rangeRequests[2].ifRange).toBe(
      '"11111111-1111-4111-8111-111111111111"',
    );
    expect(close).toHaveBeenCalledOnce();
    const out = new Uint8Array(
      written.reduce((sum, c) => sum + c.byteLength, 0),
    );
    let off = 0;
    for (const c of written) {
      out.set(c, off);
      off += c.byteLength;
    }
    expect(out.byteLength).toBe(total);
    for (let i = 0; i < total; i += 4096) expect(out[i]).toBe(full[i]);
  } finally {
    delete (window as Window & { showSaveFilePicker?: unknown })
      .showSaveFilePicker;
  }
});

test('streamDownload prefers direct WebRTC and resumes seamlessly via HTTP Range + If-Range on channel drop', async () => {
  const full = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const written: Uint8Array[] = [];
  Object.defineProperty(window, 'showSaveFilePicker', {
    configurable: true,
    value: vi.fn().mockResolvedValue({
      createWritable: async () => ({
        write: async (chunk: Uint8Array) => {
          written.push(new Uint8Array(chunk));
        },
        close: vi.fn().mockResolvedValue(undefined),
        abort: vi.fn().mockResolvedValue(undefined),
      }),
    }),
  });
  class DropChannel extends EventTarget {
    readyState: RTCDataChannelState = 'connecting';
    binaryType: BinaryType = 'blob';
    bufferedAmount = 0;
    bufferedAmountLowThreshold = 0;
    send(data: string) {
      const msg = JSON.parse(data);
      if (msg.op === 'download') {
        queueMicrotask(() => {
          this.dispatchEvent(
            new MessageEvent('message', {
              data: JSON.stringify({
                op: 'download-ready',
                id: msg.id,
                size: full.byteLength,
                etag: '"direct-etag"',
              }),
            }),
          );
          this.dispatchEvent(
            new MessageEvent('message', { data: full.slice(0, 4).buffer }),
          );
          this.close();
        });
      }
    }
    open() {
      this.readyState = 'open';
      this.dispatchEvent(new Event('open'));
    }
    close() {
      if (this.readyState === 'closed') return;
      this.readyState = 'closed';
      this.dispatchEvent(new Event('close'));
    }
  }
  class DropPeer extends EventTarget {
    iceGatheringState: RTCIceGatheringState = 'complete';
    connectionState: RTCPeerConnectionState = 'connected';
    localDescription: RTCSessionDescriptionInit | null = null;
    channel: DropChannel | null = null;
    createDataChannel() {
      this.channel = new DropChannel();
      return this.channel as unknown as RTCDataChannel;
    }
    async createOffer(): Promise<RTCSessionDescriptionInit> {
      return { type: 'offer', sdp: 'v=0\r\n' };
    }
    async setLocalDescription(desc: RTCSessionDescriptionInit) {
      this.localDescription = desc;
    }
    async setRemoteDescription() {
      queueMicrotask(() => this.channel?.open());
    }
    close() {
      this.channel?.close();
    }
  }
  vi.stubGlobal('RTCPeerConnection', DropPeer);

  const seenRanges: { range: string | null; ifRange: string | null }[] = [];
  const fetcher = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const u = String(url);
    if (u === '/api/session')
      return Response.json({ authenticated: true, csrfToken: 'test-csrf' });
    if (u === '/api/direct/offer') return Response.json({ sdp: 'v=0\r\n' });
    if (u === '/api/files')
      return Response.json({
        ...listing,
        files: [{ ...listing.files[1], size: full.byteLength }],
      });
    if (u.endsWith('/download')) {
      const h = new Headers(init?.headers);
      seenRanges.push({
        range: h.get('Range'),
        ifRange: h.get('If-Range'),
      });
      const tail = full.slice(4);
      return new Response(tail, {
        status: 206,
        headers: {
          ETag: '"direct-etag"',
          'Content-Range': `bytes 4-9/${full.byteLength}`,
          'Content-Length': String(tail.byteLength),
        },
      });
    }
    return Response.json({});
  });
  try {
    await mount(fetcher as unknown as ReturnType<typeof service>['fetcher']);
    click('[data-dl="new-id"]');
    await vi.waitFor(() =>
      expect(document.querySelector('.tr.done')).not.toBeNull(),
    );
    expect(seenRanges).toEqual([
      { range: 'bytes=4-9', ifRange: '"direct-etag"' },
    ]);
    const combined = Array.from(
      written.reduce((acc, c) => {
        const next = new Uint8Array(acc.length + c.length);
        next.set(acc);
        next.set(c, acc.length);
        return next;
      }, new Uint8Array(0)),
    );
    expect(combined).toEqual(Array.from(full));
  } finally {
    delete (window as Window & { showSaveFilePicker?: unknown })
      .showSaveFilePicker;
  }
});

test('download without picker uses direct WebRTC Blob download for <= 64 MiB and falls back to browser link on drop', async () => {
  let drop = false;
  class BlobChannel extends EventTarget {
    readyState: RTCDataChannelState = 'connecting';
    binaryType: BinaryType = 'blob';
    bufferedAmount = 0;
    bufferedAmountLowThreshold = 0;
    send(data: string) {
      const msg = JSON.parse(data);
      if (msg.op === 'download') {
        queueMicrotask(() => {
          if (drop) {
            this.close();
            return;
          }
          this.dispatchEvent(
            new MessageEvent('message', {
              data: JSON.stringify({
                op: 'download-ready',
                id: msg.id,
                size: 4,
                etag: '"blob-etag"',
              }),
            }),
          );
          this.dispatchEvent(
            new MessageEvent('message', {
              data: new Uint8Array([65, 66, 67, 68]).buffer,
            }),
          );
          this.dispatchEvent(
            new MessageEvent('message', {
              data: JSON.stringify({
                op: 'download-done',
                id: msg.id,
                bytes: 4,
              }),
            }),
          );
        });
      }
    }
    open() {
      this.readyState = 'open';
      this.dispatchEvent(new Event('open'));
    }
    close() {
      if (this.readyState === 'closed') return;
      this.readyState = 'closed';
      this.dispatchEvent(new Event('close'));
    }
  }
  class BlobPeer extends EventTarget {
    iceGatheringState: RTCIceGatheringState = 'complete';
    connectionState: RTCPeerConnectionState = 'connected';
    localDescription: RTCSessionDescriptionInit | null = null;
    channel: BlobChannel | null = null;
    createDataChannel() {
      this.channel = new BlobChannel();
      return this.channel as unknown as RTCDataChannel;
    }
    async createOffer(): Promise<RTCSessionDescriptionInit> {
      return { type: 'offer', sdp: 'v=0\r\n' };
    }
    async setLocalDescription(desc: RTCSessionDescriptionInit) {
      this.localDescription = desc;
    }
    async setRemoteDescription() {
      queueMicrotask(() => this.channel?.open());
    }
    close() {
      this.channel?.close();
    }
  }
  vi.stubGlobal('RTCPeerConnection', BlobPeer);
  const createObjectURL = vi.fn(() => 'blob:storagi-test');
  const revokeObjectURL = vi.fn();
  vi.stubGlobal(
    'URL',
    Object.assign(URL, { createObjectURL, revokeObjectURL }),
  );
  const clickedHrefs: string[] = [];
  const origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    clickedHrefs.push(this.getAttribute('href') ?? '');
  };
  const fetcher = vi.fn(async (url: RequestInfo | URL) => {
    const u = String(url);
    if (u === '/api/session')
      return Response.json({ authenticated: true, csrfToken: 'test-csrf' });
    if (u === '/api/direct/offer') return Response.json({ sdp: 'v=0\r\n' });
    return Response.json(listing);
  });
  try {
    vi.stubGlobal('innerWidth', 1440);
    await mount(fetcher as unknown as ReturnType<typeof service>['fetcher']);
    const ev1 = new MouseEvent('click', { bubbles: true, cancelable: true });
    document
      .querySelector<HTMLAnchorElement>('[data-dl="new-id"]')!
      .dispatchEvent(ev1);
    expect(ev1.defaultPrevented).toBe(true);
    await vi.waitFor(() =>
      expect(document.querySelector('.tr.done')).not.toBeNull(),
    );
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(clickedHrefs).toContain('blob:storagi-test');

    drop = true;
    const ev2 = new MouseEvent('click', { bubbles: true, cancelable: true });
    document
      .querySelector<HTMLAnchorElement>('[data-dl="new-id"]')!
      .dispatchEvent(ev2);
    expect(ev2.defaultPrevented).toBe(true);
    await vi.waitFor(() =>
      expect(clickedHrefs).toContain('/api/files/new-id/download'),
    );
    expect(document.querySelector('.tr.error')).toBeNull();
  } finally {
    HTMLAnchorElement.prototype.click = origClick;
  }
});

test('direct download closing right after the final byte finishes cleanly without an inverted Range request', async () => {
  const payload = new Uint8Array([1, 2, 3, 4, 5, 6]);
  class DropAtEndChannel extends EventTarget {
    readyState: RTCDataChannelState = 'connecting';
    binaryType: BinaryType = 'blob';
    bufferedAmount = 0;
    bufferedAmountLowThreshold = 0;
    send(data: string | ArrayBuffer) {
      if (typeof data === 'string') {
        const msg = JSON.parse(data);
        if (msg.op === 'download') {
          queueMicrotask(() => {
            this.dispatchEvent(
              new MessageEvent('message', {
                data: JSON.stringify({
                  op: 'download-ready',
                  id: msg.id,
                  size: payload.byteLength,
                  etag: '"end-etag"',
                }),
              }),
            );
            this.dispatchEvent(
              new MessageEvent('message', { data: payload.buffer.slice(0) }),
            );
            this.close();
          });
        }
      }
    }
    open() {
      this.readyState = 'open';
      this.dispatchEvent(new Event('open'));
    }
    close() {
      if (this.readyState === 'closed') return;
      this.readyState = 'closed';
      this.dispatchEvent(new Event('close'));
    }
  }
  class DropAtEndPeer extends EventTarget {
    iceGatheringState: RTCIceGatheringState = 'complete';
    connectionState: RTCPeerConnectionState = 'connected';
    localDescription: RTCSessionDescriptionInit | null = null;
    channel: DropAtEndChannel | null = null;
    createDataChannel() {
      this.channel = new DropAtEndChannel();
      return this.channel as unknown as RTCDataChannel;
    }
    async createOffer(): Promise<RTCSessionDescriptionInit> {
      return { type: 'offer', sdp: 'v=0\r\n' };
    }
    async setLocalDescription(desc: RTCSessionDescriptionInit) {
      this.localDescription = desc;
    }
    async setRemoteDescription() {
      queueMicrotask(() => this.channel?.open());
    }
    close() {
      this.channel?.close();
    }
  }
  vi.stubGlobal('RTCPeerConnection', DropAtEndPeer);
  const written: Uint8Array[] = [];
  let closed = false;
  Object.defineProperty(window, 'showSaveFilePicker', {
    configurable: true,
    value: vi.fn(async () => ({
      createWritable: async () => ({
        write: async (chunk: Uint8Array) => {
          written.push(new Uint8Array(chunk));
        },
        close: async () => {
          closed = true;
        },
        abort: async () => {},
      }),
    })),
  });
  const downloadCalls: string[] = [];
  const fetcher = vi.fn(async (url: RequestInfo | URL) => {
    const u = String(url);
    if (u.includes('/download')) downloadCalls.push(u);
    if (u === '/api/session')
      return Response.json({ authenticated: true, csrfToken: 'test-csrf' });
    if (u === '/api/direct/offer') return Response.json({ sdp: 'v=0\r\n' });
    return Response.json(listing);
  });
  try {
    await mount(fetcher as unknown as ReturnType<typeof service>['fetcher']);
    document.querySelector<HTMLAnchorElement>('[data-dl="new-id"]')!.click();
    await vi.waitFor(() =>
      expect(document.querySelector('.tr.done')).not.toBeNull(),
    );
    expect(closed).toBe(true);
    expect(downloadCalls).toHaveLength(0);
    expect(Array.from(written[0])).toEqual([1, 2, 3, 4, 5, 6]);
  } finally {
    delete (window as Window & { showSaveFilePicker?: unknown })
      .showSaveFilePicker;
  }
});

const drag = (
  from: string,
  steps: [number, number][],
  { release = 'pointerup', type = 'touch', x = 40, isPrimary = true } = {},
) => {
  const fire = (target: EventTarget, name: string, dx = 0, dy = 0) =>
    target.dispatchEvent(
      Object.assign(
        new MouseEvent(name, {
          bubbles: true,
          button: 0,
          clientX: x + dx,
          clientY: 300 + dy,
        }),
        { pointerId: isPrimary ? 1 : 2, pointerType: type, isPrimary },
      ),
    );
  const target = document.querySelector(from)!;
  fire(target, 'pointerdown');
  for (const [dx, dy] of steps) fire(window, 'pointermove', dx, dy);
  const [dx, dy] = steps.at(-1)!;
  if (release) fire(window, release, dx, dy);
};
const sheet = () => document.querySelector<HTMLElement>('#sheet')!;
const phone = async () => {
  vi.stubGlobal('innerWidth', 390);
  await mount();
};
test('on a phone, dragging right opens the menu under the finger and dragging left closes it', async () => {
  await phone();
  drag(
    '[data-id="new-id"] .name',
    [
      [20, 2],
      [200, 4],
    ],
    {
      release: '',
    },
  );
  expect(sheet().hidden).toBe(false);
  expect(sheet().style.transform).toBe('translateX(-190px)');
  expect(document.querySelector('#sheet-slot .nav')).not.toBeNull();
  drag('.pond-zone', [[200, 4]]);
  expect(sheet().hidden, 'a second finger cancels').toBe(true);

  drag('.pond-zone', [
    [20, 2],
    [200, 4],
  ]);
  expect(sheet().hidden).toBe(false);
  expect(sheet().style.transform).toBe('');
  expect(document.activeElement?.id).toBe('sheet');
  expect(
    document.querySelector('#menu-btn')!.getAttribute('aria-expanded'),
  ).toBe('true');

  drag(
    '#sheet .nav',
    [
      [-20, 2],
      [-200, 4],
    ],
    { x: 350 },
  );
  expect(sheet().hidden).toBe(true);
  expect(document.querySelector('#side .nav')).not.toBeNull();
});
test('a menu drag that is short, vertical, cancelled or taken back changes nothing', async () => {
  vi.useFakeTimers();
  await phone();
  const slow = (from: string, sign: number, open: boolean) => {
    for (const [steps, release] of [
      [[[30 * sign, 0]], 'pointerup'],
      [
        [
          [10 * sign, 40],
          [200 * sign, 60],
        ],
        'pointerup',
      ],
      [[[200 * sign, 0]], 'pointercancel'],
      [
        [
          [200 * sign, 0],
          [10 * sign, 0],
        ],
        'pointerup',
      ],
    ] as [[number, number][], string][]) {
      drag(from, steps, { release });
      expect(sheet().hidden, `${steps} ${release}`).toBe(!open);
      expect(sheet().style.transform).toBe('');
    }
  };
  slow('.pond-zone', 1, false);
  click('#menu-btn');
  slow('#sheet .nav', -1, true);
});
test('a quick flick is enough for the menu; the same distance held is not', async () => {
  vi.useFakeTimers();
  await phone();
  drag('.pond-zone', [[60, 0]], { release: '' });
  vi.advanceTimersByTime(600);
  window.dispatchEvent(
    Object.assign(new MouseEvent('pointerup', { clientX: 100, clientY: 300 }), {
      pointerId: 1,
      pointerType: 'touch',
    }),
  );
  expect(sheet().hidden).toBe(true);
  drag('.pond-zone', [[60, 0]]);
  expect(sheet().hidden).toBe(false);
});
test('menu drags leave checkboxes, fields, mouse, wide screens and the gesture switch alone', async () => {
  await phone();
  const right: [number, number][] = [
    [20, 2],
    [200, 4],
  ];
  drag('[data-id="new-id"] .lead input', right);
  expect(sheet().hidden).toBe(false);
  expect(document.querySelector('#sel-count')?.textContent).toBe('0');
  click('#sheet-close');
  drag('[data-id="new-id"] .lead', [[2, 40]]);
  expect(document.querySelector('#sel-count')?.textContent).not.toBe('0');
  expect(sheet().hidden).toBe(true);
  drag('#search', right);
  expect(sheet().hidden).toBe(true);
  drag('.pond-zone', right, { type: 'mouse' });
  expect(sheet().hidden).toBe(true);
  vi.stubGlobal('innerWidth', 1000);
  drag('.pond-zone', right);
  expect(sheet().hidden).toBe(true);
  vi.stubGlobal('innerWidth', 390);
  localStorage.setItem('storagi.gestures', 'off');
  try {
    drag('.pond-zone', right);
    expect(sheet().hidden).toBe(true);
  } finally {
    localStorage.removeItem('storagi.gestures');
  }
});
test('a second finger or selected text never starts a menu drag', async () => {
  await phone();
  const right: [number, number][] = [
    [20, 2],
    [200, 4],
  ];
  drag('.pond-zone', [[0, 40]], { release: '' });
  drag('.pond-zone', right, { isPrimary: false });
  expect(sheet().hidden).toBe(true);
  const text = document.querySelector('#gesture-desc')!;
  window.getSelection()!.selectAllChildren(text);
  drag('.pond-zone', right);
  expect(sheet().hidden).toBe(true);
  window.getSelection()!.removeAllRanges();
  drag('.pond-zone', right);
  expect(sheet().hidden).toBe(false);
});
test('text left selected on the page does not stop a drag from closing the menu', async () => {
  await phone();
  click('#menu-btn');
  window
    .getSelection()!
    .selectAllChildren(document.querySelector('#gesture-desc')!);
  drag('#sheet .nav', [[-200, 4]], { x: 350 });
  expect(sheet().hidden).toBe(true);
  window.getSelection()!.removeAllRanges();
});
test('a pinch-zoomed page pans freely instead of dragging the menu', async () => {
  const viewport = Object.assign(new EventTarget(), { scale: 2 });
  vi.stubGlobal('visualViewport', viewport);
  await phone();
  const app = document.querySelector('#shelf-app')!;
  expect(app.classList.contains('zoomed'), 'zoomed before mount').toBe(true);
  const zoom = (scale: number) => {
    viewport.scale = scale;
    viewport.dispatchEvent(new Event('resize'));
  };
  zoom(2);
  expect(app.classList.contains('zoomed')).toBe(true);
  drag('.pond-zone', [[200, 4]]);
  expect(sheet().hidden).toBe(true);
  zoom(1);
  expect(app.classList.contains('zoomed')).toBe(false);
  drag('.pond-zone', [[200, 4]]);
  expect(sheet().hidden).toBe(false);
});
test('tapping the menu button while a menu drag snaps back opens the menu once', async () => {
  await phone();
  let settle = () => {};
  const finished = new Promise<void>((resolve) => (settle = resolve));
  sheet().animate = vi.fn(() => ({ finished }) as unknown as Animation);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  drag('.pond-zone', [[30, 0]]);
  click('#menu-btn');
  settle();
  await tick();
  expect(sheet().hidden).toBe(false);
  expect(document.querySelector('#sheet-slot')!.textContent).not.toContain(
    'null',
  );
});
test('a sideways drag from a checkbox still selects on a wide touch screen', async () => {
  await mount();
  vi.stubGlobal('innerWidth', 1000);
  drag('[data-id="new-id"] .lead input', [[20, 2]]);
  expect(document.querySelector('#sel-count')?.textContent).not.toBe('0');
});
