import { afterEach, expect, test, vi } from 'vitest';
import { createDashboard } from '../src/dashboard';
import type { FileListing, ShelfFile } from '../../server/src/contract';

const file = (id: string, name: string, size = 2048): ShelfFile => ({
  id,
  name,
  size,
  uploadedAt: '2026-12-17T10:00:00.000Z',
  expiresAt: '2027-01-16T10:00:00.000Z',
  source: null,
});

const sampleShelf = (
  files: ShelfFile[] = [file('f1', 'report.pdf')],
): FileListing => ({
  files,
  textCount: 2,
  retentionDays: 30,
  usedBytes: files.reduce((sum, item) => sum + item.size, 0),
  reservedBytes: 0,
  budgetBytes: 10 * 1024 * 1024,
});

let dispose = () => {};

afterEach(() => {
  dispose();
  dispose = () => {};
  localStorage.clear();
  history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

test('single-RTT boot hydrates Inbox from session.shelf without fetching /api/files', async () => {
  document.body.innerHTML =
    '<main id="root"><section class="loading" id="loading"><div class="loading-inner" id="loader"><p>Opening your shelf…</p></div></section></main>';
  const root = document.querySelector<HTMLElement>('#root')!;
  const shelf = sampleShelf([
    file('f1', 'report.pdf', 4096),
    file('f2', 'photo.png', 8192),
  ]);
  const fetcher = vi.fn(async (url: RequestInfo | URL) => {
    if (String(url) === '/api/session')
      return Response.json({
        authenticated: true,
        csrfToken: 'test-csrf',
        retentionDays: 30,
        name: 'Owner',
        picture: null,
        shelf,
      });
    throw new Error(`Unexpected fetch: ${String(url)}`);
  });
  dispose = await createDashboard(root, { fetch: fetcher });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith(
    '/api/session',
    expect.objectContaining({ credentials: 'same-origin', priority: 'high' }),
  );
  expect(root.querySelectorAll('#groups .row')).toHaveLength(2);
  expect(root.querySelector('#nav-files')?.textContent).toBe('2');
  expect(root.querySelector('#nav-texts')?.textContent).toBe('2');
  expect(root.querySelector<HTMLElement>('#empty')!.hidden).toBe(true);
  expect(root.querySelector('#used')?.textContent).toContain('12');
  expect(root.querySelector('#fresh-text')?.textContent).toContain('Updated');
  expect(root.querySelector('#fresh-text')?.textContent).not.toContain('—');
});

test('single-RTT boot shows empty state immediately when session.shelf has no files', async () => {
  document.body.innerHTML = '<main id="root"></main>';
  const root = document.querySelector<HTMLElement>('#root')!;
  const fetcher = vi.fn(async (url: RequestInfo | URL) => {
    if (String(url) === '/api/session')
      return Response.json({
        authenticated: true,
        csrfToken: 'test-csrf',
        retentionDays: 30,
        shelf: sampleShelf([]),
      });
    throw new Error(`Unexpected fetch: ${String(url)}`);
  });
  dispose = await createDashboard(root, { fetch: fetcher });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(root.querySelector<HTMLElement>('#empty')!.hidden).toBe(false);
  expect(root.querySelector('#nav-files')?.textContent).toBe('0');
  expect(root.querySelector('#nav-texts')?.textContent).toBe('2');
});

test('single-RTT Text boot hydrates shelf from session and fetches only /api/texts', async () => {
  history.replaceState(null, '', '#text');
  document.body.innerHTML = '<main id="root"></main>';
  const root = document.querySelector<HTMLElement>('#root')!;
  const fetcher = vi.fn(async (url: RequestInfo | URL) => {
    if (String(url) === '/api/session')
      return Response.json({
        authenticated: true,
        csrfToken: 'test-csrf',
        retentionDays: 30,
        shelf: sampleShelf([file('f1', 'report.pdf')]),
      });
    if (String(url) === '/api/texts')
      return Response.json({
        texts: [
          {
            id: 't1',
            text: 'hello from phone',
            createdAt: '2026-12-17T10:00:00.000Z',
            expiresAt: '2027-01-16T10:00:00.000Z',
            source: null,
          },
        ],
      });
    throw new Error(`Unexpected fetch: ${String(url)}`);
  });
  dispose = await createDashboard(root, { fetch: fetcher });
  expect(fetcher.mock.calls.map((call) => String(call[0]))).toEqual([
    '/api/session',
    '/api/texts',
  ]);
  expect(root.querySelector('#nav-files')?.textContent).toBe('1');
  expect(root.querySelector('#text-items')?.textContent).toContain(
    'hello from phone',
  );
  expect(root.querySelector('#fresh-text')?.textContent).toContain('Updated');
});

test('fallback boot without session.shelf keeps #empty hidden until /api/files settles', async () => {
  document.body.innerHTML = '<main id="root"></main>';
  const root = document.querySelector<HTMLElement>('#root')!;
  let releaseFiles!: (response: Response) => void;
  const filesPending = new Promise<Response>((resolve) => {
    releaseFiles = resolve;
  });
  const fetcher = vi.fn(async (url: RequestInfo | URL) => {
    if (String(url) === '/api/session')
      return Response.json({
        authenticated: true,
        csrfToken: 'test-csrf',
      });
    if (String(url) === '/api/files') return filesPending;
    throw new Error(`Unexpected fetch: ${String(url)}`);
  });
  const pending = createDashboard(root, { fetch: fetcher });
  await vi.waitFor(() =>
    expect(root.querySelector<HTMLElement>('#empty')).not.toBeNull(),
  );
  expect(root.querySelector<HTMLElement>('#empty')!.hidden).toBe(true);
  releaseFiles(Response.json(sampleShelf([])));
  dispose = await pending;
  expect(root.querySelector<HTMLElement>('#empty')!.hidden).toBe(false);
});

test('reuses pre-rendered #loader shell during session fetch without duplicating elements on retry', async () => {
  document.body.innerHTML =
    '<main id="root"><section class="loading" id="loading"><div class="loading-inner" id="loader"><p>Opening your shelf…</p></div></section></main>';
  const root = document.querySelector<HTMLElement>('#root')!;
  const initialSection = root.querySelector('#loading');
  let failOnce = true;
  let releaseSession!: (response: Response) => void;
  const fetcher = vi.fn(async (url: RequestInfo | URL) => {
    if (String(url) !== '/api/session') throw new Error('unexpected');
    if (failOnce) {
      failOnce = false;
      throw new TypeError('offline');
    }
    return new Promise<Response>((resolve) => {
      releaseSession = resolve;
    });
  });
  dispose = await createDashboard(root, { fetch: fetcher });
  expect(root.querySelector('#loading')).toBe(initialSection);
  expect(root.querySelectorAll('#loader svg')).toHaveLength(1);
  expect(root.querySelector('#retry-connection')).not.toBeNull();
  root.querySelector<HTMLButtonElement>('#retry-connection')!.click();
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  expect(root.querySelector('#loading')).toBe(initialSection);
  expect(root.querySelectorAll('#loader svg')).toHaveLength(1);
  expect(root.querySelector('#retry-connection')).toBeNull();
  expect(root.querySelector('#loader p')?.textContent).toBe(
    'Opening your shelf…',
  );
  releaseSession(
    Response.json({
      authenticated: true,
      csrfToken: 'test-csrf',
      shelf: sampleShelf([]),
    }),
  );
  await vi.waitFor(() =>
    expect(root.querySelector('#shelf-app')).not.toBeNull(),
  );
});
