// @vitest-environment node
import { expect, test } from 'vitest';
import { build } from 'vite';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

test('single production entry splits heavy non-boot chunks and emits manifest, boot shell, and CSP-safe fonts', async () => {
  const result = await build({
    configFile: fileURLToPath(new URL('../vite.config.ts', import.meta.url)),
    logLevel: 'silent',
    build: { write: false },
  });
  const outputs = (Array.isArray(result) ? result : [result]).flatMap(
    (bundle) => ('output' in bundle ? bundle.output : []),
  );
  expect(
    outputs.filter((output) => output.fileName.endsWith('.css')),
  ).toHaveLength(1);
  const entries = outputs.filter(
    (output) => output.type === 'chunk' && output.isEntry,
  );
  expect(entries).toHaveLength(1);
  const lazy = outputs.filter(
    (output) => output.type === 'chunk' && !output.isEntry,
  );
  expect(lazy.length).toBeGreaterThanOrEqual(2);
  const entryCode = entries[0].type === 'chunk' ? entries[0].code : '';
  expect(entryCode).not.toContain('ATI0NTQ0NDQy');
  expect(JSON.stringify(outputs)).not.toMatch(/SYNTHETIC PREVIEW|__test/);
  expect(entryCode).not.toContain('tus-js-client');
  expect(entryCode).not.toContain('Upload-Concat');
  expect(
    lazy.some(
      (chunk) => chunk.type === 'chunk' && chunk.code.includes('ATI0NTQ0NDQy'),
    ),
  ).toBe(true);
  expect(
    lazy.some(
      (chunk) => chunk.type === 'chunk' && chunk.code.includes('Upload-Concat'),
    ),
  ).toBe(true);
  const html = outputs
    .filter(
      (output) => output.type === 'asset' && output.fileName === 'index.html',
    )
    .map((output) => (output.type === 'asset' ? String(output.source) : ''))
    .join('\n');
  expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest"');
  expect(html).toContain('id="loading"');
  expect(html).toContain('id="loader"');
  const manifest = JSON.parse(
    await readFile(
      fileURLToPath(new URL('../public/manifest.webmanifest', import.meta.url)),
      'utf8',
    ),
  );
  expect(manifest).toMatchObject({
    name: 'Storagi',
    short_name: 'Storagi',
    start_url: '/',
    display: 'standalone',
    background_color: '#000000',
    theme_color: '#000000',
  });
  expect(manifest.icons).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        src: '/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
      }),
      expect.objectContaining({
        src: '/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
      }),
    ]),
  );
  const fonts = outputs.filter((output) => output.fileName.endsWith('.woff2'));
  expect(fonts).toHaveLength(3);
  for (const name of [
    'LeonSans-var',
    'JetBrainsMono-Regular',
    'JetBrainsMono-Medium',
  ])
    expect(
      fonts.some((font) => font.fileName.startsWith(`assets/${name}-`)),
    ).toBe(true);
  const css = outputs
    .filter(
      (output) => output.type === 'asset' && output.fileName.endsWith('.css'),
    )
    .map((output) => (output.type === 'asset' ? String(output.source) : ''))
    .join('\n');
  expect(css).not.toMatch(/data:.*(?:font|woff)/);
  expect(css).toContain('@font-face');
  for (const font of fonts) expect(css).toContain(`/${font.fileName}`);
}, 20_000);
