import { afterEach, expect, test, vi } from 'vitest';
import { createDashboard } from '../src/dashboard';
import { access, normalizeCode } from '../src/agents';
import { ago } from '../src/formatting';

let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.useRealTimers();
  localStorage.clear();
});
const tick = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};
const $ = <T extends HTMLElement = HTMLElement>(s: string) =>
  document.querySelector<T>(s)!;
const click = (s: string) => $(s).click();
const type = (value: string) => {
  const input = $<HTMLInputElement>('#agent-code');
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
};
const escape = (target: Element) =>
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
  );
type Handler = (init?: RequestInit) => Response | Promise<Response>;
async function mount(handlers: Record<string, Handler> = {}) {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
  let agents = [
    {
      id: 'a1',
      name: 'laptop Claude',
      scopes: ['files:read', 'files:write', 'text:read', 'text:write'],
      createdAt: new Date(Date.now() - 86400000).toISOString(),
      expiresAt: new Date(Date.now() + 29 * 86400000).toISOString(),
      lastUsedAt: new Date(Date.now() - 2 * 60000).toISOString() as
        string | null,
    },
  ];
  const fetcher = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url}`;
    if (handlers[key]) return handlers[key](init);
    if (url === '/api/session')
      return Response.json({ authenticated: true, csrfToken: 'test-csrf' });
    if (url === '/api/texts') return Response.json({ texts: [] });
    if (key === 'GET /api/agents') return Response.json({ agents });
    if (key === 'POST /api/agent/pairings/lookup')
      return Response.json({
        name: 'desk Codex',
        scopes: ['files:read', 'files:write', 'text:read', 'text:write'],
        expiresAt: new Date(Date.now() + 600000).toISOString(),
      });
    if (key === 'POST /api/agent/pairings/approve') {
      agents = [
        {
          ...agents[0],
          id: 'a2',
          name: 'desk Codex',
          lastUsedAt: null,
        },
        ...agents,
      ];
      return Response.json({ name: 'desk Codex', scopes: agents[0].scopes });
    }
    if (key.startsWith('DELETE /api/agents/')) {
      agents = agents.filter((a) => !key.endsWith(`/${a.id}`));
      return new Response(null, { status: 204 });
    }
    return Response.json({
      files: [],
      usedBytes: 0,
      reservedBytes: 0,
      budgetBytes: 1000,
      retentionDays: 30,
    });
  });
  document.body.innerHTML = '<main id="app"></main>';
  dispose = await createDashboard(document.querySelector('#app')!, {
    fetch: fetcher,
  });
  click('#nav-settings');
  await tick();
  return fetcher;
}
const calls = (fetcher: ReturnType<typeof vi.fn>, key: string) =>
  fetcher.mock.calls.filter(
    ([url, init]) => `${(init as RequestInit)?.method ?? 'GET'} ${url}` === key,
  );

test('connect grows the card in place; the greyed button or Escape collapses it', async () => {
  await mount();
  const connect = $<HTMLButtonElement>('#agent-connect'),
    form = $('#agent-pair');
  expect(form.hidden).toBe(true);
  expect(connect.getAttribute('aria-expanded')).toBe('false');
  click('#agent-connect');
  expect(form.hidden).toBe(false);
  expect(connect.getAttribute('aria-expanded')).toBe('true');
  expect(connect.disabled).toBe(false);
  expect(document.activeElement?.id).toBe('agent-code');
  type('bcdf');
  click('#agent-connect');
  expect(form.hidden).toBe(true);
  expect(connect.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(connect);
  click('#agent-connect');
  expect($<HTMLInputElement>('#agent-code').value).toBe('');
  escape($('#agent-code'));
  expect(form.hidden).toBe(true);
  expect(document.activeElement).toBe(connect);
});

test('the tick stays faded until the input holds a plausible code', async () => {
  const fetcher = await mount();
  click('#agent-connect');
  const save = $<HTMLButtonElement>('#agent-lookup');
  expect(save.classList.contains('save-tick')).toBe(true);
  expect(save.disabled).toBe(true);
  type('bcdf-ghj');
  expect(save.disabled).toBe(true);
  type('bcdf ghjk');
  expect(save.disabled).toBe(false);
  type('bcdf-ghjkl');
  expect(save.disabled).toBe(true);
  $('#agent-pair').dispatchEvent(
    new Event('submit', { bubbles: true, cancelable: true }),
  );
  await tick();
  expect(calls(fetcher, 'POST /api/agent/pairings/lookup')).toHaveLength(0);
  expect(normalizeCode('bcdf-ghjk')).toBe('BCDFGHJK');
});

test('lookup opens the confirm box; Approve flashes, collapses and refreshes the open list', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  let release!: () => void;
  const fetcher = await mount({
    'POST /api/agent/pairings/lookup': async () => {
      await new Promise<void>((resolve) => (release = resolve));
      return Response.json({
        name: 'desk Codex',
        scopes: ['files:read', 'files:write', 'text:read', 'text:write'],
        expiresAt: new Date().toISOString(),
      });
    },
  });
  click('#agent-connect');
  type('bcdf-ghjk');
  click('#agent-lookup');
  await tick();
  const save = $<HTMLButtonElement>('#agent-lookup');
  expect(save.getAttribute('aria-busy')).toBe('true');
  expect(save.disabled).toBe(true);
  expect(save.querySelector('.spin')!.hasAttribute('hidden')).toBe(false);
  release();
  await tick();
  const [, init] = calls(fetcher, 'POST /api/agent/pairings/lookup')[0];
  expect(JSON.parse(String(init!.body))).toEqual({ userCode: 'BCDFGHJK' });
  expect((init!.headers as Record<string, string>)['X-CSRF-Token']).toBe(
    'test-csrf',
  );
  const dialog = $<HTMLDialogElement>('#agent-confirm');
  expect(dialog.open).toBe(true);
  expect(dialog.classList.contains('confirm-pop')).toBe(true);
  expect($('#agent-confirm-title').textContent).toBe(
    '“desk Codex” wants access',
  );
  expect(
    [
      ...document.querySelectorAll(
        '#agent-confirm-perms dt, #agent-confirm-perms dd',
      ),
    ].map((el) => el.textContent),
  ).toEqual([
    'Files',
    'List, download, upload',
    'Text',
    'Read, send',
    'Never',
    'Delete, change settings',
  ]);
  expect($('#agent-confirm-note').textContent).toContain('disconnect');
  expect(document.activeElement?.id).toBe('agent-cancel');
  click('#agent-approve');
  await tick();
  expect(dialog.open).toBe(false);
  const [, approve] = calls(fetcher, 'POST /api/agent/pairings/approve')[0];
  expect(JSON.parse(String(approve!.body))).toEqual({ userCode: 'BCDFGHJK' });
  expect((approve!.headers as Record<string, string>)['X-CSRF-Token']).toBe(
    'test-csrf',
  );
  expect(save.classList.contains('is-saved')).toBe(true);
  expect($('#agents-panel').hidden).toBe(false);
  expect($('#agents-toggle').getAttribute('aria-expanded')).toBe('true');
  const rows = [...document.querySelectorAll('#agents-list li')].map(
    (li) => li.firstElementChild!.textContent,
  );
  expect(rows).toEqual([
    'desk Codex · never used',
    'laptop Claude · 2 min ago',
  ]);
  vi.advanceTimersByTime(900);
  expect(save.classList.contains('is-saved')).toBe(false);
  expect($('#agent-pair').hidden).toBe(true);
  expect(document.activeElement?.id).toBe('agent-connect');
});

test('the collapse after Approve keeps a later status and leaves moved focus alone', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  let listing: Handler = () => {
    throw new TypeError('Failed to fetch');
  };
  await mount({ 'GET /api/agents': (init) => listing(init) });
  const approve = async () => {
    click('#agent-connect');
    type('BCDF-GHJK');
    click('#agent-lookup');
    await tick();
    click('#agent-approve');
    await tick();
  };
  await approve();
  const status = $('#agents-status');
  expect(status.textContent).toBe(
    "Couldn't reach the host. Check your connection and try again.",
  );
  vi.advanceTimersByTime(900);
  expect($('#agent-pair').hidden).toBe(true);
  expect(status.textContent).toBe(
    "Couldn't reach the host. Check your connection and try again.",
  );
  listing = () =>
    Response.json({
      agents: [{ id: 'a9', name: 'desk Codex', lastUsedAt: null }],
    });
  await approve();
  expect(status.textContent).toBe('');
  const off = $<HTMLButtonElement>('#agents-list [data-agent="a9"]');
  off.focus();
  vi.advanceTimersByTime(900);
  expect($('#agent-pair').hidden).toBe(true);
  expect(document.activeElement).toBe(off);
  // A second code typed during the flash is not collapsed away.
  await approve();
  type('CDFG-HJKL');
  vi.advanceTimersByTime(900);
  expect($('#agent-pair').hidden).toBe(false);
  expect($<HTMLInputElement>('#agent-code').value).toBe('CDFG-HJKL');
});

test('Cancel and Escape close the confirm box without approving', async () => {
  const fetcher = await mount();
  click('#agent-connect');
  type('BCDFGHJK');
  click('#agent-lookup');
  await tick();
  const dialog = $<HTMLDialogElement>('#agent-confirm');
  expect(dialog.open).toBe(true);
  click('#agent-cancel');
  expect(dialog.open).toBe(false);
  expect(document.activeElement?.id).toBe('agent-lookup');
  expect($('#agent-pair').hidden).toBe(false);
  click('#agent-lookup');
  await tick();
  const cancel = new Event('cancel', { cancelable: true });
  dialog.dispatchEvent(cancel);
  expect(cancel.defaultPrevented).toBe(true);
  expect(dialog.open).toBe(false);
  click('#agent-approve');
  await tick();
  expect(calls(fetcher, 'POST /api/agent/pairings/approve')).toHaveLength(0);
});

test('an unknown code, too many agents and a network failure show in the status line', async () => {
  let approveStatus = 409;
  let lookup: Handler = () => Response.json({ error: 'nope' }, { status: 404 });
  await mount({
    'POST /api/agent/pairings/lookup': (init) => lookup(init),
    'POST /api/agent/pairings/approve': () =>
      Response.json({ error: 'full' }, { status: approveStatus }),
  });
  const status = $('#agents-status');
  expect(status.getAttribute('role')).toBe('status');
  click('#agent-connect');
  type('BCDF-GHJK');
  click('#agent-lookup');
  await tick();
  expect(status.textContent).toBe(
    'That code is wrong or has expired. Check it, or get a new code from the agent.',
  );
  expect($<HTMLDialogElement>('#agent-confirm').open).toBe(false);
  type('BCDF-GHJL');
  expect(status.textContent).toBe('');
  lookup = () =>
    Response.json({ name: 'x', scopes: ['files:read'], expiresAt: '' });
  click('#agent-lookup');
  await tick();
  click('#agent-approve');
  await tick();
  expect(status.textContent).toBe(
    '20 agents are already connected. Disconnect one, then try again.',
  );
  expect($('#agent-pair').hidden).toBe(false);
  expect($('#agent-lookup').classList.contains('is-saved')).toBe(false);
  approveStatus = 404;
  click('#agent-lookup');
  await tick();
  click('#agent-approve');
  await tick();
  expect(status.textContent).toMatch(/^That code is wrong or has expired/);
  lookup = () => {
    throw new TypeError('Failed to fetch');
  };
  click('#agent-lookup');
  await tick();
  expect(status.textContent).toBe(
    "Couldn't reach the host. Check your connection and try again.",
  );
});

test('the Connected list shows an empty state and Disconnect removes an agent', async () => {
  const fetcher = await mount();
  const toggle = $('#agents-toggle');
  expect($('#agents-panel').hidden).toBe(true);
  click('#agents-toggle');
  await tick();
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect($('#agents-card').classList.contains('has-panel')).toBe(true);
  expect($('#agents-empty').hidden).toBe(true);
  const off = $<HTMLButtonElement>('#agents-list [data-agent="a1"]');
  expect(off.getAttribute('aria-label')).toBe('Disconnect laptop Claude');
  off.click();
  await tick();
  const [, init] = calls(fetcher, 'DELETE /api/agents/a1')[0];
  expect((init!.headers as Record<string, string>)['X-CSRF-Token']).toBe(
    'test-csrf',
  );
  expect(document.querySelectorAll('#agents-list li')).toHaveLength(0);
  expect($('#agents-empty').hidden).toBe(false);
  expect(document.activeElement).toBe(toggle);
  click('#agents-toggle');
  expect($('#agents-panel').hidden).toBe(true);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
});

test('agent names stay text and access reads in plain words', async () => {
  await mount({
    'GET /api/agents': () =>
      Response.json({
        agents: [{ id: 'x', name: '<img src=x onerror=alert(1)>' }],
      }),
  });
  click('#agents-toggle');
  await tick();
  expect(document.querySelector('#agents-list img')).toBeNull();
  const rows = (scopes: string[]) =>
    access(scopes).map(({ label, what }) => `${label}: ${what}`);
  expect(rows(['files:read'])).toEqual([
    'Files: List, download',
    'Never: Delete, change settings',
  ]);
  expect(rows(['text:write'])).toEqual([
    'Text: Send',
    'Never: Delete, change settings',
  ]);
  expect(rows(['files:write', 'text:read'])).toEqual([
    'Files: Upload',
    'Text: Read',
    'Never: Delete, change settings',
  ]);
  expect(ago(0, 30_000)).toBe('just now');
  expect(ago(0, 3 * 3600_000)).toBe('3 hours ago');
  expect(ago(0, 86400_000)).toBe('1 day ago');
});
