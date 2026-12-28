import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmod, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from './fixtures.js';
import { upload } from './uploads.js';
import { until } from './waits.js';

const skip =
  !process.env.CI &&
  spawnSync('ffmpeg', ['-version']).status !== 0 &&
  'ffmpeg is not installed, so previews cannot be made';
async function media(dir: string, name: string, args: string[]) {
  const file = path.join(dir, name);
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', ...args, file]);
  return readFile(file);
}

test('previews need a session, a finished upload of an image or video, and GET', async () => {
  const f = await fixture(1000);
  try {
    const text = await upload(f, 'hello', 'notes.txt'),
      image = await upload(f, 'not really', 'photo.png');
    assert.equal((await f.request(`/api/files/${image}/preview`)).status, 401);
    assert.equal(
      (await f.request(`/api/files/${text}/preview`, { headers: f.headers }))
        .status,
      404,
    );
    assert.equal(
      (
        await f.request(`/api/files/${image}/preview`, {
          method: 'HEAD',
          headers: f.headers,
        })
      ).status,
      405,
    );
    const saved = process.env.PATH;
    process.env.PATH = '';
    try {
      assert.equal(
        (await f.request(`/api/files/${image}/preview`, { headers: f.headers }))
          .status,
        503,
      );
    } finally {
      process.env.PATH = saved;
    }
  } finally {
    await f.close();
  }
});

test(
  'images become a small WebP, videos a short MP4, and other content fails cleanly',
  { skip },
  async () => {
    const f = await fixture(1e8);
    try {
      const png = await media(f.dir, 'src.png', [
          '-i',
          'testsrc2=size=1500x1000',
          '-frames:v',
          '1',
        ]),
        mp4 = await media(f.dir, 'src.mp4', [
          '-i',
          'testsrc2=size=640x360',
          '-t',
          '2',
          '-preset',
          'ultrafast',
          '-pix_fmt',
          'yuv420p',
        ]),
        ts = await media(f.dir, 'other.ts', ['-i', 'testsrc2', '-t', '1']);
      const image = await f.request(
        `/api/files/${await upload(f, png, 'Photo.PNG')}/preview`,
        { headers: f.headers },
      );
      assert.equal(image.status, 200);
      assert.equal(image.headers.get('content-type'), 'image/webp');
      assert.equal(image.headers.get('cache-control'), 'no-store');
      assert.equal(image.headers.get('x-content-type-options'), 'nosniff');
      const webp = Buffer.from(await image.arrayBuffer());
      assert.equal(webp.subarray(8, 12).toString(), 'WEBP');
      assert.ok(
        webp.length < png.length / 4,
        `${webp.length} of ${png.length}`,
      );
      const video = await f.request(
        `/api/files/${await upload(f, mp4, 'clip.mp4')}/preview`,
        { headers: f.headers },
      );
      assert.equal(video.status, 200);
      assert.equal(video.headers.get('content-type'), 'video/mp4');
      const small = Buffer.from(await video.arrayBuffer());
      assert.equal(small.subarray(4, 8).toString(), 'ftyp');
      assert.equal(Number(video.headers.get('content-length')), small.length);
      assert.ok(
        small.length < mp4.length / 2,
        `${small.length} of ${mp4.length}`,
      );
      const playlist = `#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\n${path.join(f.dir, 'other.ts')}\n#EXT-X-ENDLIST\n`;
      for (const [data, name] of [
        ['not an image', 'fake.png'],
        [playlist, 'clip.mp4'],
        [ts, 'clip.mov'],
      ] as const) {
        const response = await f.request(
          `/api/files/${await upload(f, data, name)}/preview`,
          { headers: f.headers, signal: AbortSignal.timeout(15000) },
        );
        assert.equal(response.status, 422, name);
        assert.deepEqual(await response.json(), {
          error: 'No preview for this file',
        });
      }
    } finally {
      await f.close();
    }
  },
);

async function heldFfmpeg(f: Awaited<ReturnType<typeof fixture>>) {
  const bin = path.join(f.dir, 'ffmpeg'),
    hold = path.join(f.dir, 'hold'),
    started = path.join(f.dir, 'started'),
    saved = process.env.PATH;
  await writeFile(hold, '');
  await writeFile(started, '');
  await writeFile(
    bin,
    '#!/bin/sh\ncd "${0%/*}"\n[ -e hold ] || exit 0\necho >>started\nexec sleep 60\n',
  );
  await chmod(bin, 0o755);
  process.env.PATH = `${f.dir}:${saved}`;
  return {
    started: async (count: number) =>
      until(
        async () => (await readFile(started, 'utf8')).length === count,
        `${count} held previews start`,
      ),
    release: () => rm(hold),
    restore: () => {
      process.env.PATH = saved;
    },
  };
}
async function previews(f: Awaited<ReturnType<typeof fixture>>) {
  const id = await upload(f, 'x', 'photo.png');
  return (signal?: AbortSignal) =>
    f
      .request(`/api/files/${id}/preview`, { headers: f.headers, signal })
      .then((r) => r.status);
}

test('at most two previews transcode at once, and failed or cancelled ones free their slot', async () => {
  const f = await fixture(1000),
    ffmpeg = await heldFfmpeg(f),
    first = new AbortController(),
    second = new AbortController();
  try {
    const get = await previews(f),
      cancelled = [first, second].map(({ signal }) =>
        get(signal).catch(() => 'aborted'),
      );
    await ffmpeg.started(2);
    assert.equal(await get(), 503);
    await ffmpeg.release();
    first.abort();
    assert.equal(await cancelled[0], 'aborted');
    await until(
      async () => (await get()) === 422,
      'a cancelled preview frees its slot',
    );
    assert.equal(await get(), 422, 'a failed preview frees its slot');
    second.abort();
    await cancelled[1];
  } finally {
    first.abort();
    second.abort();
    ffmpeg.restore();
    await f.close();
  }
});

test('each app has its own preview slots', async () => {
  const busy = await fixture(1000),
    idle = await fixture(1000),
    ffmpeg = await heldFfmpeg(busy),
    abort = new AbortController();
  try {
    const get = await previews(busy),
      other = await previews(idle),
      held = [get(abort.signal), get(abort.signal)].map((r) =>
        r.catch(() => 'aborted'),
      );
    await ffmpeg.started(2);
    await ffmpeg.release();
    assert.equal(await get(), 503);
    assert.equal(await other(), 422);
    abort.abort();
    assert.deepEqual(await Promise.all(held), ['aborted', 'aborted']);
  } finally {
    abort.abort();
    ffmpeg.restore();
    await busy.close();
    await idle.close();
  }
});

test('a preview whose ffmpeg cannot be started does not keep its slot', async () => {
  const f = await fixture(1000),
    saved = process.env.PATH;
  try {
    await symlink('ffmpeg', path.join(f.dir, 'ffmpeg'));
    const get = await previews(f);
    process.env.PATH = f.dir;
    assert.deepEqual([await get(), await get(), await get()], [500, 500, 500]);
  } finally {
    process.env.PATH = saved;
    await f.close();
  }
});
