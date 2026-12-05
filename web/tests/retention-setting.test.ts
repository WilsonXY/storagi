import { afterEach, expect, test, vi } from 'vitest';
import shelfHTML from '../src/shelf.html?raw';
import { createRetentionSetting } from '../src/retention-setting';
import { createRequest } from '../src/request';
import { RETENTION_DAYS } from '../../server/src/contract';

// Only the Settings markup and the request module: no dashboard, listing or refresh.
let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});
const tick = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};
const click = (id: string) => document.querySelector<HTMLElement>(id)!.click();
const select = (days: number) => {
  click('#retention-days');
  click(`#retention-options [value="${days}"]`);
};
function mount(
  save?: (body: {
    retentionDays: number;
    confirmDeletes: number;
  }) => Response | Promise<Response>,
) {
  // jsdom has no showModal or close to spy on, so each mount supplies them.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
  document.body.innerHTML = shelfHTML;
  let saved: number | undefined = 60;
  const fetcher = vi.fn(async (_path: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    return save
      ? save(body)
      : Response.json({ retentionDays: body.retentionDays });
  });
  const request = createRequest({
    fetch: fetcher,
    csrf: () => 'test-csrf',
    onLocked: () => {},
    onOffline: () => {},
    keepalive: () => false,
  });
  const onSaved = vi.fn(async (days: number) => {
    saved = days;
  });
  const setting = createRetentionSetting(document.body, request, {
    current: () => saved,
    onSaved,
    visible: () => true,
  });
  // The dashboard's first listing.
  setting.listed(undefined);
  dispose = setting.destroy;
  const saves = () =>
    fetcher.mock.calls.map(([, init]) => JSON.parse(String(init.body)));
  return { saves, onSaved, setting };
}

test('duration menu marks the shared choice and selecting only changes the draft', () => {
  const { saves } = mount();
  const trigger = document.querySelector<HTMLButtonElement>('#retention-days')!;
  expect(trigger.tagName).toBe('BUTTON');
  expect(trigger.getAttribute('aria-haspopup')).toBe('listbox');
  click('#retention-days');
  const menu = document.querySelector<HTMLElement>('#retention-options')!;
  expect(menu.hidden).toBe(false);
  expect(trigger.getAttribute('aria-expanded')).toBe('true');
  const selected = menu.querySelector<HTMLButtonElement>(
    '[aria-selected="true"]',
  )!;
  expect(selected.value).toBe('60');
  expect(document.activeElement).toBe(selected);
  click('#retention-options [value="7"]');
  expect(trigger.value).toBe('7');
  expect(trigger.textContent).toContain('7 days');
  expect(menu.hidden).toBe(true);
  expect(document.activeElement).toBe(trigger);
  expect(saves()).toHaveLength(0);
});

test('conflict shows exact deletion count, Cancel and Escape never acknowledge; selection changes reset confirmation', async () => {
  const { saves, onSaved } = mount(() =>
    Response.json(
      { error: 'Confirmation needed.', deleteCount: 6 },
      { status: 409 },
    ),
  );
  select(7);
  click('#retention-save');
  await tick();
  const dialog =
    document.querySelector<HTMLDialogElement>('#retention-confirm')!;
  expect(dialog.open).toBe(true);
  expect(
    document.querySelector<HTMLButtonElement>('#retention-save')!.disabled,
  ).toBe(false);
  expect(dialog.textContent).toContain('6 items will be permanently deleted');
  expect(document.querySelector('#retention-title')?.textContent).toBe(
    'Change to 7 days?',
  );
  expect(document.activeElement?.id).toBe('retention-cancel');
  click('#retention-cancel');
  expect(dialog.open).toBe(false);
  expect(document.activeElement?.id).toBe('retention-save');
  click('#retention-save');
  await tick();
  dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
  expect(dialog.open).toBe(false);
  click('#retention-save');
  await tick();
  select(14);
  expect(dialog.open).toBe(false);
  click('#retention-save');
  await tick();
  expect(saves()).toEqual([
    { retentionDays: 7, confirmDeletes: 0 },
    { retentionDays: 7, confirmDeletes: 0 },
    { retentionDays: 7, confirmDeletes: 0 },
    { retentionDays: 14, confirmDeletes: 0 },
  ]);
  expect(onSaved).not.toHaveBeenCalled();
  select(60);
  expect(
    document.querySelector<HTMLButtonElement>('#retention-save')!.disabled,
  ).toBe(true);
});

test('a larger count requires a fresh click and confirming sends the displayed duration and count', async () => {
  const { saves, onSaved } = mount(({ confirmDeletes }) => {
    if (confirmDeletes < 8)
      return Response.json(
        { error: 'Confirmation needed.', deleteCount: confirmDeletes ? 8 : 6 },
        { status: 409 },
      );
    return Response.json({ retentionDays: 7 });
  });
  const acknowledgements = () => saves().map((body) => body.confirmDeletes);
  select(7);
  click('#retention-save');
  await tick();
  click('#retention-apply');
  await tick();
  expect(acknowledgements()).toEqual([0, 6]);
  expect(
    document.querySelector('#retention-save')!.classList.contains('is-saved'),
  ).toBe(false);
  expect(
    document.querySelector<HTMLDialogElement>('#retention-confirm')!.open,
  ).toBe(true);
  expect(document.querySelector('#retention-note')?.textContent).toContain(
    '8 items',
  );
  expect(document.activeElement?.id).toBe('retention-cancel');
  click('#retention-apply');
  await vi.waitFor(() =>
    expect(
      document.querySelector('#retention-save')!.getAttribute('aria-busy'),
    ).toBe('false'),
  );
  expect(acknowledgements()).toEqual([0, 6, 8]);
  expect(onSaved).toHaveBeenCalledExactlyOnceWith(7);
  expect(
    document.querySelector('#retention-save')!.classList.contains('is-saved'),
  ).toBe(true);
  expect(
    document.querySelector<HTMLDialogElement>('#retention-confirm')!.open,
  ).toBe(false);
});

test('the open menu takes every key and Escape closes it; the picker owns its own keys', () => {
  const { setting } = mount();
  const menu = document.querySelector<HTMLElement>('#retention-options')!;
  const trigger = document.querySelector<HTMLElement>('#retention-days')!;
  const key = (k: string) =>
    new KeyboardEvent('keydown', { key: k, cancelable: true });
  expect(setting.takesKey(key('/'))).toBe(false);
  expect(setting.owns(trigger)).toBe(true);
  expect(setting.owns(document.querySelector('#search')!)).toBe(false);
  click('#retention-days');
  const slash = key('/');
  expect(setting.takesKey(slash)).toBe(true);
  expect(slash.defaultPrevented).toBe(false);
  expect(menu.hidden).toBe(false);
  const escape = key('Escape');
  expect(setting.takesKey(escape)).toBe(true);
  expect(escape.defaultPrevented).toBe(true);
  expect(menu.hidden).toBe(true);
  expect(document.activeElement).toBe(trigger);
});

test('after destroy a save that lands later is ignored', async () => {
  let land = (_: Response) => {};
  const { saves, onSaved, setting } = mount(
    () => new Promise<Response>((resolve) => (land = resolve)),
  );
  select(30);
  click('#retention-save');
  await tick();
  expect(saves()).toEqual([{ retentionDays: 30, confirmDeletes: 0 }]);
  setting.destroy();
  dispose = () => {};
  land(Response.json({ retentionDays: 30 }));
  await tick();
  expect(onSaved).not.toHaveBeenCalled();
});

test('after destroy the picker no longer answers clicks or keys', () => {
  const { setting } = mount();
  const trigger = document.querySelector<HTMLButtonElement>('#retention-days')!;
  expect(trigger.disabled).toBe(false);
  setting.destroy();
  dispose = () => {};
  click('#retention-days');
  trigger.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
  );
  expect(
    document.querySelector<HTMLElement>('#retention-options')!.hidden,
  ).toBe(true);
});

test('the picker offers exactly the shared retention choices', () => {
  document.body.innerHTML = shelfHTML;
  expect(
    [
      ...document.querySelectorAll<HTMLButtonElement>(
        '#retention-options [role="option"]',
      ),
    ].map((option) => Number(option.value)),
  ).toEqual(RETENTION_DAYS);
});
