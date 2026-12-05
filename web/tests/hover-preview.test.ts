import { afterEach, expect, test, vi } from 'vitest';
import { createHoverPreview, previewKind } from '../src/hover-preview';

// Only the rows and the preview box: no dashboard, listing or request module.
let dispose = () => {};
afterEach(() => {
  dispose();
  vi.useRealTimers();
  document.body.replaceChildren();
});
const tick = async () => {
  for (let i = 0; i < 15; i++) await Promise.resolve();
};
function mount(
  names: string[],
  fetch: (path: string, init?: RequestInit) => Promise<Response>,
) {
  document.body.innerHTML = `<div id="groups">${names
    .map(
      (name) =>
        `<div class="row" data-id="${name}"><div class="name"><strong>${name}</strong></div></div>`,
    )
    .join('')}</div><div id="hover-preview" hidden></div>`;
  const groups = document.querySelector<HTMLElement>('#groups')!,
    box = document.querySelector<HTMLElement>('#hover-preview')!;
  const state = { counting: new Set<string>(), gesturing: false };
  const fetcher = vi.fn(fetch);
  const preview = createHoverPreview(groups, box, {
    fileFor: (id) =>
      names.includes(id)
        ? { name: id, expiresAt: '2099-11-17T00:00:00Z' }
        : undefined,
    counting: (id) => state.counting.has(id),
    gesturing: () => state.gesturing,
    fetch: fetcher,
  });
  dispose = preview.destroy;
  const pointer = (type: string, id: string, pointerType = 'mouse') =>
    document.querySelector(`[data-id="${id}"] .name`)!.dispatchEvent(
      Object.assign(new Event(type, { bubbles: true }), {
        clientX: 100,
        clientY: 300,
        pointerType,
        buttons: pointerType === 'touch' ? 1 : 0,
      }),
    );
  const hover = async (id: string) => {
    pointer('pointermove', id);
    vi.advanceTimersByTime(400);
    await tick();
  };
  const leave = () => groups.dispatchEvent(new Event('pointerleave'));
  return { box, state, fetcher, pointer, hover, leave };
}
const text = () => Promise.resolve(new Response('hello', { status: 206 }));

test('previewKind sorts names into image, video and text by extension, ignoring case', () => {
  for (const name of ['Photo.JPG', 'a.jpeg', 'a.webp', 'a.avif', 'a.ico'])
    expect(previewKind(name), name).toBe('image');
  for (const name of ['Clip.MOV', 'a.m4v', 'a.webm', 'a.mp4'])
    expect(previewKind(name), name).toBe('video');
  for (const name of ['notes.md', 'config.YML', 'a.yaml', 'page.htm', 'a.c'])
    expect(previewKind(name), name).toBe('text');
  for (const name of ['archive.zip', 'README', 'notes.mdx', 'photo.jpg.zip'])
    expect(previewKind(name), name).toBeUndefined();
});

test('the 20 newest text previews are kept and the oldest is read again', async () => {
  vi.useFakeTimers();
  const names = Array.from({ length: 21 }, (_, i) => `f${i}.txt`);
  const { box, fetcher, hover } = mount(names, text);
  for (const name of names) await hover(name);
  expect(fetcher).toHaveBeenCalledTimes(21);
  expect(box.querySelector('pre')?.textContent).toBe('hello');
  await hover('f1.txt');
  expect(fetcher).toHaveBeenCalledTimes(21);
  expect(box.hidden).toBe(false);
  await hover('f0.txt');
  expect(fetcher).toHaveBeenCalledTimes(22);
  expect(fetcher).toHaveBeenLastCalledWith(
    '/api/files/f0.txt/download',
    expect.objectContaining({ headers: { Range: 'bytes=0-4095' } }),
  );
});

test('a text read that fails shows nothing and is tried again only once the mouse comes back', async () => {
  vi.useFakeTimers();
  const answers = [
    () => Promise.resolve(Response.json({}, { status: 401 })),
    () => Promise.reject(new TypeError('Failed to fetch')),
    text,
  ];
  const { box, fetcher, hover, leave } = mount(['notes.md'], () =>
    answers.shift()!(),
  );
  await hover('notes.md');
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(box.hidden).toBe(true);
  // Resting on the same name does not read it again.
  await hover('notes.md');
  expect(fetcher).toHaveBeenCalledTimes(1);
  leave();
  await hover('notes.md');
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(box.hidden).toBe(true);
  leave();
  await hover('notes.md');
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(box.querySelector('pre')?.textContent).toBe('hello');
});

test('after destroy the box is empty and hovering or pressing a name previews nothing', async () => {
  vi.useFakeTimers();
  const { box, fetcher, pointer, hover, leave } = mount(['notes.md'], text);
  await hover('notes.md');
  expect(box.querySelector('pre')?.textContent).toBe('hello');
  leave();
  dispose();
  dispose = () => {};
  expect(box.hidden).toBe(true);
  expect(box.childElementCount).toBe(0);
  await hover('notes.md');
  pointer('pointerdown', 'notes.md', 'touch');
  vi.advanceTimersByTime(500);
  await tick();
  expect(box.hidden).toBe(true);
  expect(box.childElementCount).toBe(0);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test('a long press is dropped when a row gesture starts during it, and a row being deleted never previews', async () => {
  vi.useFakeTimers();
  const { box, state, fetcher, pointer, hover, leave } = mount(
    ['notes.md', 'todo.md'],
    text,
  );
  pointer('pointerdown', 'notes.md', 'touch');
  state.gesturing = true;
  vi.advanceTimersByTime(500);
  expect(box.hidden).toBe(true);
  expect(fetcher).not.toHaveBeenCalled();
  state.gesturing = false;
  pointer('pointerdown', 'notes.md', 'touch');
  vi.advanceTimersByTime(499);
  expect(fetcher).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(fetcher).toHaveBeenCalledTimes(1);
  leave();
  // Counting down: neither the read one nor one never read previews or reads.
  state.counting.add('notes.md');
  state.counting.add('todo.md');
  await hover('notes.md');
  expect(box.hidden).toBe(true);
  leave();
  await hover('todo.md');
  expect(box.hidden).toBe(true);
  pointer('pointerdown', 'todo.md', 'touch');
  vi.advanceTimersByTime(500);
  await Promise.resolve();
  expect(box.hidden).toBe(true);
  expect(fetcher).toHaveBeenCalledTimes(1);
});
