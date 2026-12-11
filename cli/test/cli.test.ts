import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import path from 'node:path';
import { fixture } from '../../server/test/fixtures.js';
import { upload } from '../../server/test/uploads.js';

type F = Awaited<ReturnType<typeof fixture>>;
type Result = { code: number | null; stdout: string; stderr: string };

const repo = path.resolve(import.meta.dirname, '../..');
const tsx = path.join(repo, 'server/node_modules/.bin/tsx');
const entry = path.join(repo, 'cli/src/storagi.ts');
const UUID = /^[a-f0-9-]{36}$/;
const VERSION = JSON.parse(
  await readFile(path.join(repo, 'cli/package.json'), 'utf8'),
).version as string;
const outputs: string[] = [];
const tokens = new Set<string>();

let f: F;
let dir: string;
before(async () => {
  f = await fixture(64 * 1024 ** 2);
  dir = await mkdtemp(path.join(tmpdir(), 'storagi-cli-'));
});
after(async () => {
  await f.close();
  await rm(dir, { recursive: true, force: true });
});

let homes = 0;
async function home() {
  const config = path.join(dir, 'home-' + ++homes);
  await mkdir(config);
  return {
    env: { XDG_CONFIG_HOME: config, APPDATA: config },
    file: path.join(config, 'storagi', 'config.json'),
  };
}

function cli(
  args: string[],
  options: { env?: Record<string, string>; input?: string; cwd?: string } = {},
) {
  const env: Record<string, string | undefined> = {
    ...process.env,
    STORAGI_URL: undefined,
    STORAGI_TOKEN: undefined,
    STORAGI_TEST_POLL_MS: '20',
    ...options.env,
  };
  const child = spawn(tsx, [entry, ...args], {
    cwd: options.cwd ?? dir,
    env: env as NodeJS.ProcessEnv,
  });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', (d: string) => (stdout += d));
  child.stderr.setEncoding('utf8').on('data', (d: string) => (stderr += d));
  child.stdin.end(options.input ?? '');
  const done = new Promise<Result>((resolve) =>
    child.on('close', (code) => {
      outputs.push(stdout, stderr);
      resolve({ code, stdout, stderr });
    }),
  );
  return { done, stderr: () => stderr };
}
const run = (args: string[], options?: Parameters<typeof cli>[1]) =>
  cli(args, options).done;

const ownerPost = (url: string, body: unknown, g: F = f) =>
  g.request(url, {
    method: 'POST',
    headers: { ...g.headers, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

async function codeFrom(child: ReturnType<typeof cli>) {
  for (;;) {
    const match = /enter ([A-Z]{4}-[A-Z]{4})/.exec(child.stderr());
    if (match) return match[1];
    const settled = await Promise.race([
      child.done,
      new Promise((r) => setTimeout(r, 20)),
    ]);
    if (settled) assert.fail('login exited early: ' + JSON.stringify(settled));
  }
}

async function login(
  env: Record<string, string>,
  extra: string[] = [],
  g: F = f,
) {
  const child = cli(['login', '--url', g.config.origin, ...extra], { env });
  const userCode = await codeFrom(child);
  const approved = await ownerPost(
    '/api/agent/pairings/approve',
    { userCode },
    g,
  );
  assert.equal(approved.status, 200);
  const result = await child.done;
  assert.equal(result.code, 0, result.stderr);
  return result;
}
async function tokenAt(file: string) {
  const config = JSON.parse(await readFile(file, 'utf8'));
  tokens.add(config.token);
  return config as { url: string; token: string };
}
const agents = async () =>
  (await (await f.request('/api/agents', { headers: f.headers })).json())
    .agents as { id: string; name: string }[];

test('login pairs end to end and stores a private config', async () => {
  const { env, file } = await home();
  const child = cli(['login', '--url', f.config.origin + '/'], { env });
  const userCode = await codeFrom(child);
  const prompt = child.stderr();
  assert.match(
    prompt,
    new RegExp(
      `Open ${f.config.origin.replace(/\./g, '\\.')} → Settings → Agents → Connect an agent, and enter ${userCode}`,
    ),
  );
  assert.match(prompt, /expires/i);
  await new Promise((r) => setTimeout(r, 100));
  await assert.rejects(stat(file), { code: 'ENOENT' });
  const lookup = await ownerPost('/api/agent/pairings/lookup', { userCode });
  assert.equal(lookup.status, 200);
  assert.equal((await lookup.json()).name, `${hostname()} agent`);
  assert.equal(
    (await ownerPost('/api/agent/pairings/approve', { userCode })).status,
    200,
  );
  const result = await child.done;
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /Connected/);

  const config = await tokenAt(file);
  assert.deepEqual(Object.keys(config).sort(), ['token', 'url']);
  assert.equal(config.url, f.config.origin);
  assert.match(config.token, /^stgi_/);
  if (process.platform !== 'win32') {
    assert.equal((await stat(file)).mode & 0o777, 0o600);
    assert.equal((await stat(path.dirname(file))).mode & 0o777, 0o700);
  }
  assert.deepEqual(await readdir(path.dirname(file)), ['config.json']);

  const status = await run(['status'], { env });
  assert.equal(status.code, 0, status.stderr);
  assert.match(status.stdout, new RegExp('Connected to ' + f.config.origin));
  assert.equal(status.stdout, `Connected to ${f.config.origin}\n`);
  assert.equal(status.stderr, '');
  const json = await run(['status', '--json'], { env });
  assert.deepEqual(JSON.parse(json.stdout), {
    url: f.config.origin,
    connected: true,
    version: VERSION,
    shelfVersion: null,
  });
  assert.equal(json.stderr, '');

  const { env: env2, file: file2 } = await home();
  const named = await login(env2, ['--name', 'Robot', '--json']);
  const body = JSON.parse(named.stdout);
  assert.deepEqual(Object.keys(body).sort(), ['agent', 'url']);
  assert.equal(body.url, f.config.origin);
  assert.match(body.agent.id, UUID);
  assert.equal(body.agent.name, 'Robot');
  assert.deepEqual(body.agent.scopes, [
    'files:read',
    'files:write',
    'text:read',
    'text:write',
  ]);
  await tokenAt(file2);

  const out = await run(['logout'], { env });
  assert.equal(out.code, 0, out.stderr);
  assert.match(out.stderr, /Settings/);
  await assert.rejects(stat(file), { code: 'ENOENT' });
  assert.equal((await run(['status'], { env })).code, 3);
});

test(
  'login replaces a symlinked config instead of writing through it',
  {
    skip: process.platform === 'win32',
  },
  async () => {
    const { env, file } = await home();
    const elsewhere = path.join(dir, 'elsewhere.json');
    await writeFile(elsewhere, '{}');
    // Set it after writing: a umask such as the deploy service's 0077 would mask a create mode.
    await chmod(elsewhere, 0o644);
    await mkdir(path.dirname(file), { recursive: true });
    await symlink(elsewhere, file);
    await login(env);
    assert.equal(await readFile(elsewhere, 'utf8'), '{}');
    assert.equal((await stat(elsewhere)).mode & 0o777, 0o644);
    const info = await lstat(file);
    assert.ok(info.isFile());
    assert.equal(info.mode & 0o777, 0o600);
    await tokenAt(file);
    assert.deepEqual(await readdir(path.dirname(file)), ['config.json']);
  },
);

test('a save failure after approval names the agent to disconnect', async () => {
  const { env, file } = await home();
  await writeFile(path.dirname(file), 'not a folder');
  const child = cli(
    ['login', '--url', f.config.origin, '--name', 'save fails'],
    {
      env,
    },
  );
  const userCode = await codeFrom(child);
  assert.equal(
    (await ownerPost('/api/agent/pairings/approve', { userCode })).status,
    200,
  );
  const result = await child.done;
  assert.equal(result.code, 1);
  assert.match(
    result.stderr,
    /Approved, but the token couldn't be saved.*Disconnect "save fails" in Settings → Agents/,
  );
  assert.ok(!result.stderr.includes('stgi_'));
});

test('login exits 1 when the code expires', async () => {
  const { env, file } = await home();
  const now = f.now();
  const child = cli(['login', '--url', f.config.origin], { env });
  await codeFrom(child);
  f.setNow(now + 11 * 60000);
  try {
    const result = await child.done;
    assert.equal(result.code, 1);
    assert.match(result.stderr, /expired/i);
    await assert.rejects(stat(file), { code: 'ENOENT' });
  } finally {
    f.setNow(now);
  }
});

test('usage errors exit 2 and help exits 0', async () => {
  const { env } = await home();
  for (const args of [
    [],
    ['bogus'],
    ['constructor'],
    ['ls', '--nope'],
    ['ls', 'extra'],
    ['login'],
    ['login', '--url', 'not a url'],
    ['login', '--url', 'http://example.com'],
    ['pull'],
    ['pull', 'not-an-id'],
    ['push'],
    ['text'],
    ['text', 'bogus'],
    ['text', 'send'],
    ['logout', '--force'],
  ]) {
    const result = await run(args, { env });
    assert.equal(result.code, 2, args.join(' ') + ': ' + result.stderr);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /storagi/);
  }
  const help = await run(['--help']);
  assert.equal(help.code, 0);
  for (const command of [
    'login',
    'push',
    'pull',
    'text send',
    'update',
    '--json',
    '--version',
  ])
    assert.ok(help.stdout.includes(command), command);
});

test('commands without a connection exit 3', async () => {
  const { env } = await home();
  for (const args of [['ls'], ['status'], ['text', 'ls'], ['push', entry]]) {
    const result = await run(args, { env });
    assert.equal(result.code, 3, args.join(' ') + ': ' + result.stderr);
    assert.match(result.stderr, /storagi login/);
  }
});

test('push, ls and pull files, refusing to overwrite', async () => {
  const { env, file } = await home();
  await login(env, ['--name', 'Pusher']);
  await tokenAt(file);
  const big = randomBytes(10 * 1024 ** 2 + 123);
  const bigPath = path.join(dir, 'big.bin');
  const smallPath = path.join(dir, 'note one.txt');
  await writeFile(bigPath, big);
  await writeFile(smallPath, 'hello shelf\n');

  const pushed = await run(['push', bigPath, smallPath, '--json'], { env });
  assert.equal(pushed.code, 0, pushed.stderr);
  const { files } = JSON.parse(pushed.stdout);
  assert.equal(files.length, 2);
  assert.deepEqual(
    files.map((x: { name: string; size: number }) => [x.name, x.size]),
    [
      ['big.bin', big.length],
      ['note one.txt', 12],
    ],
  );
  for (const x of files) assert.match(x.id, UUID);
  const human = await run(['push', smallPath], { env });
  assert.equal(human.code, 0, human.stderr);
  const humanId = human.stdout.trim().split(/\s+/)[0];
  assert.match(humanId, UUID);

  const listed = await run(['ls', '--json'], { env });
  assert.equal(listed.code, 0, listed.stderr);
  const all = JSON.parse(listed.stdout).files;
  assert.deepEqual(Object.keys(all[0]).sort(), [
    'expiresAt',
    'id',
    'name',
    'size',
    'source',
    'uploadedAt',
  ]);
  assert.ok(all.every((x: { source: string }) => x.source === 'Pusher'));
  assert.deepEqual(
    all.map((x: { id: string }) => x.id).sort(),
    [files[0].id, files[1].id, humanId].sort(),
  );
  const query = await run(['ls', '--query', 'BIG', '--json'], { env });
  assert.deepEqual(
    JSON.parse(query.stdout).files.map((x: { id: string }) => x.id),
    [files[0].id],
  );
  const table = await run(['ls'], { env });
  assert.equal(table.code, 0);
  const line = table.stdout.split('\n').find((l) => l.includes(files[0].id))!;
  assert.ok(line.includes('big.bin'));
  assert.match(line, /MB/);
  assert.match(line, /\d{4}-\d{2}-\d{2}/);

  const into = path.join(dir, 'pulls');
  await mkdir(into);
  const pulled = await run(['pull', files[0].id, '--json'], { env, cwd: into });
  assert.equal(pulled.code, 0, pulled.stderr);
  assert.deepEqual(JSON.parse(pulled.stdout), {
    id: files[0].id,
    path: path.join(into, 'big.bin'),
    size: big.length,
  });
  const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
  assert.equal(sha(await readFile(path.join(into, 'big.bin'))), sha(big));
  await writeFile(path.join(into, 'note one.txt'), 'mine');
  const refused = await run(['pull', files[1].id], { env, cwd: into });
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /exists/);
  assert.equal(await readFile(path.join(into, 'note one.txt'), 'utf8'), 'mine');
  const forced = await run(['pull', files[1].id, '--force'], {
    env,
    cwd: into,
  });
  assert.equal(forced.code, 0, forced.stderr);
  assert.equal(
    await readFile(path.join(into, 'note one.txt'), 'utf8'),
    'hello shelf\n',
  );
  const named = path.join(dir, 'renamed.txt');
  assert.equal(
    (await run(['pull', files[1].id, '-o', named], { env })).code,
    0,
  );
  assert.equal(await readFile(named, 'utf8'), 'hello shelf\n');
  assert.equal(
    (await run(['pull', files[1].id, '-o', named], { env })).code,
    1,
  );
  const sub = path.join(dir, 'sub');
  await mkdir(sub);
  const toDir = await run(['pull', files[1].id, '-o', sub], { env });
  assert.equal(toDir.code, 0, toDir.stderr);
  assert.equal(
    await readFile(path.join(sub, 'note one.txt'), 'utf8'),
    'hello shelf\n',
  );
  const missing = await run(['pull', '00000000-0000-4000-8000-000000000000'], {
    env,
  });
  assert.equal(missing.code, 1);
});

test('pull sanitizes server-provided names', async () => {
  const { env } = await home();
  await login(env);
  const dotdot = await upload(f, Buffer.from('dots'), '..');
  const odd = await upload(f, Buffer.from('odd'), 'a:b*c?.txt');
  const device = await upload(f, Buffer.from('device'), 'CON.txt');
  const dotfile = await upload(f, Buffer.from('dotfile'), '.envrc');
  const dots = await upload(f, Buffer.from('npm'), '..npmrc');
  const c1 = await upload(f, Buffer.from('c1'), 'a\u0085b\u009bc.txt');
  const into = path.join(dir, 'sanitize');
  await mkdir(into);
  for (const [id, name, body] of [
    [dotdot, 'download', 'dots'],
    [odd, 'a_b_c_.txt', 'odd'],
    [device, '_CON.txt', 'device'],
    [dotfile, '_envrc', 'dotfile'],
    [dots, '_npmrc', 'npm'],
    [c1, 'a_b_c.txt', 'c1'],
  ]) {
    const result = await run(['pull', id, '--json'], { env, cwd: into });
    assert.equal(result.code, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).path, path.join(into, name));
    assert.equal(await readFile(path.join(into, name), 'utf8'), body);
  }
  assert.ok((await readdir(into)).every((name) => !name.startsWith('.')));
  if (process.platform !== 'win32') {
    const target = path.join(into, 'esc\x1b[31mred\x9b.txt');
    const printed = await run(['pull', odd, '-o', target], { env });
    assert.equal(printed.code, 0, printed.stderr);
    assert.equal(await readFile(target, 'utf8'), 'odd');
    assert.equal(printed.stdout, path.join(into, 'esc[31mred.txt') + '\n');
  }
});

test('text send and ls, including stdin', async () => {
  const { env } = await home();
  await login(env, ['--name', 'Texter']);
  const sent = await run(['text', 'send', 'hello', 'there', '--json'], {
    env,
  });
  assert.equal(sent.code, 0, sent.stderr);
  const item = JSON.parse(sent.stdout);
  assert.deepEqual(Object.keys(item).sort(), [
    'createdAt',
    'expiresAt',
    'id',
    'source',
    'text',
  ]);
  assert.equal(item.text, 'hello there');
  assert.equal(item.source, 'Texter');
  const piped = await run(['text', 'send', '-'], {
    env,
    input: 'line one\nline two\n',
  });
  assert.equal(piped.code, 0, piped.stderr);
  assert.match(piped.stdout.trim(), UUID);

  const listed = await run(['text', 'ls', '--json'], { env });
  assert.equal(listed.code, 0, listed.stderr);
  const texts = JSON.parse(listed.stdout).texts as { text: string }[];
  assert.deepEqual(
    texts.slice(0, 2).map((t) => t.text),
    ['line one\nline two\n', 'hello there'],
  );
  const human = await run(['text', 'ls'], { env });
  assert.equal(human.code, 0);
  assert.ok(human.stdout.includes('line one\nline two'));
  assert.ok(human.stdout.includes(item.id));
});

test('STORAGI_URL and STORAGI_TOKEN override the config file', async () => {
  const { env, file } = await home();
  await login(env);
  const { url, token } = await tokenAt(file);
  const { env: empty } = await home();
  const listed = await run(['ls', '--json'], {
    env: { ...empty, STORAGI_URL: url, STORAGI_TOKEN: token },
  });
  assert.equal(listed.code, 0, listed.stderr);
  assert.ok(Array.isArray(JSON.parse(listed.stdout).files));
  await writeFile(
    file,
    JSON.stringify({ url, token: 'stgi_' + 'A'.repeat(43) }),
  );
  assert.equal((await run(['ls'], { env })).code, 3);
  assert.equal(
    (await run(['ls'], { env: { ...env, STORAGI_TOKEN: token } })).code,
    0,
  );
});

test('a disconnected agent exits 3', async () => {
  const { env, file } = await home();
  await login(env, ['--name', 'Doomed']);
  await tokenAt(file);
  assert.equal((await run(['ls'], { env })).code, 0);
  const agent = (await agents()).find((a) => a.name === 'Doomed')!;
  const removed = await f.request('/api/agents/' + agent.id, {
    method: 'DELETE',
    headers: f.headers,
  });
  assert.equal(removed.status, 204);
  for (const args of [
    ['ls'],
    ['status'],
    ['text', 'ls'],
    ['text', 'send', 'x'],
    ['push', entry],
    ['pull', '00000000-0000-4000-8000-000000000000'],
  ]) {
    const result = await run(args, { env });
    assert.equal(result.code, 3, args.join(' ') + ': ' + result.stderr);
    assert.match(result.stderr, /storagi login/);
  }
});

test('--version prints the CLI version', async () => {
  assert.notEqual(VERSION, '1.4.0');
  const plain = await run(['--version']);
  assert.equal(plain.code, 0, plain.stderr);
  assert.equal(plain.stdout, VERSION + '\n');
  const json = await run(['--version', '--json']);
  assert.equal(json.code, 0, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout), { version: VERSION });
});

test('a shelf with another version warns once on stderr, leaving stdout and exit codes alone', async () => {
  const warning = `storagi: this shelf has storagi 1.4.0 (you have ${VERSION}). Run: storagi update\n`;
  const g = await fixture(64 * 1024 ** 2, { BUILD_MANIFEST: 'TAG=v1.4.0\n' });
  try {
    const { env, file } = await home();
    const loggedIn = await login(env, ['--json'], g);
    assert.equal(loggedIn.stderr.split(warning).length, 2, loggedIn.stderr);
    assert.ok(JSON.parse(loggedIn.stdout).agent);
    await tokenAt(file);
    const listed = await run(['ls', '--json'], { env });
    assert.equal(listed.code, 0, listed.stderr);
    assert.deepEqual(JSON.parse(listed.stdout), { files: [] });
    assert.equal(listed.stderr, warning);
    const small = path.join(dir, 'versioned.txt');
    await writeFile(small, 'v\n');
    const pushed = await run(['push', small, '--json'], { env });
    assert.equal(pushed.code, 0, pushed.stderr);
    assert.equal(JSON.parse(pushed.stdout).files.length, 1);
    assert.equal(pushed.stderr, warning);
    const status = await run(['status'], { env });
    assert.equal(status.code, 0, status.stderr);
    assert.equal(
      status.stdout,
      `Connected to ${g.config.origin} (shelf 1.4.0, this CLI ${VERSION})\n`,
    );
    const json = await run(['status', '--json'], { env });
    assert.deepEqual(JSON.parse(json.stdout), {
      url: g.config.origin,
      connected: true,
      version: VERSION,
      shelfVersion: '1.4.0',
    });
    assert.equal(json.stderr, warning);
    const rejected = await run(['ls'], {
      env: { ...env, STORAGI_TOKEN: 'stgi_' + 'A'.repeat(43) },
    });
    assert.equal(rejected.code, 3);
    assert.equal(rejected.stderr.split(warning).length, 2, rejected.stderr);
  } finally {
    await g.close();
  }
});

test('a shelf with the same version does not warn', async () => {
  const g = await fixture(100, { BUILD_MANIFEST: `TAG=v${VERSION}\n` });
  try {
    const { env } = await home();
    const loggedIn = await login(env, [], g);
    assert.doesNotMatch(loggedIn.stderr, /update/);
    for (const args of [['ls'], ['status']]) {
      const result = await run(args, { env });
      assert.equal(result.code, 0, result.stderr);
      assert.equal(result.stderr, '');
    }
    assert.equal(
      (await run(['status'], { env })).stdout,
      `Connected to ${g.config.origin}\n`,
    );
  } finally {
    await g.close();
  }
});

test(
  'update installs the package from the shelf with npm, passing its exit status through',
  {
    skip: process.platform === 'win32',
  },
  async () => {
    const bin = path.join(dir, 'fake-bin');
    await mkdir(bin, { recursive: true });
    await writeFile(
      path.join(bin, 'npm'),
      '#!/usr/bin/env node\n' +
        'console.log(JSON.stringify(process.argv.slice(2)));\n' +
        'console.error("npm says hi");\n' +
        'process.exitCode = Number(process.env.FAKE_NPM_EXIT || 0);\n',
      { mode: 0o755 },
    );
    const PATH = bin + path.delimiter + process.env.PATH;
    const { env } = await home();
    const shelf = 'https://shelf.example';
    const update = (extra: Record<string, string>, args = ['update']) =>
      run(args, { env: { ...env, PATH, ...extra } });
    let result = await update({ STORAGI_URL: shelf + '/some/path?x=1' });
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), [
      'install',
      '-g',
      '--allow-remote=all',
      shelf + '/cli/storagi.tgz',
    ]);
    assert.match(result.stderr, /npm says hi/);
    result = await update({ STORAGI_URL: shelf, FAKE_NPM_EXIT: '7' });
    assert.equal(result.code, 7);
    const { env: saved, file } = await home();
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify({ url: shelf }));
    result = await run(['update'], {
      env: { ...saved, PATH },
    });
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout)[3], shelf + '/cli/storagi.tgz');
    result = await update({});
    assert.equal(result.code, 3);
    assert.match(result.stderr, /storagi login/);
    for (const [extra, args] of [
      [{ STORAGI_URL: 'http://example.com' }, ['update']],
      [{ STORAGI_URL: shelf }, ['update', '--json']],
      [{ STORAGI_URL: shelf }, ['update', 'now']],
    ] as const) {
      result = await update(extra, [...args]);
      assert.equal(result.code, 2, args.join(' ') + ': ' + result.stderr);
      assert.equal(result.stdout, '');
    }
  },
);

test('no output ever contains a token or device secret', () => {
  assert.ok(tokens.size >= 4);
  const all = outputs.join('\n');
  for (const token of tokens) assert.ok(!all.includes(token));
  assert.doesNotMatch(all, /stgi_/);
  assert.doesNotMatch(all, /[A-Za-z0-9_-]{43}/);
});

test('every runtime dependency is bundled into the package', async () => {
  const pkg = JSON.parse(
    await readFile(new URL('../package.json', import.meta.url), 'utf8'),
  );
  assert.deepEqual(
    Object.keys(pkg.dependencies).sort(),
    [...pkg.bundleDependencies].sort(),
  );
});

test('pull handles 0-byte files against the real server', async () => {
  const { env } = await home();
  await login(env, ['--name', 'Zero']);
  const emptyPath = path.join(dir, 'empty.bin');
  await writeFile(emptyPath, Buffer.alloc(0));
  const pushed = await run(['push', emptyPath, '--json'], { env });
  assert.equal(pushed.code, 0, pushed.stderr);
  const { id } = JSON.parse(pushed.stdout).files[0];
  const outPath = path.join(dir, 'empty-pulled.bin');
  const pulled = await run(['pull', id, '-o', outPath, '--json'], { env });
  assert.equal(pulled.code, 0, pulled.stderr);
  assert.deepEqual(JSON.parse(pulled.stdout), {
    id,
    path: outPath,
    size: 0,
  });
  assert.equal((await readFile(outPath)).length, 0);
});

test('push uses 32 MiB chunks and pull uses parallel Range + If-Range with ordered writes and mismatch cleanup', async () => {
  const fileId = '33333333-3333-4333-8333-333333333333';
  const payload = randomBytes(10 * 1024 * 1024 + 321);
  let patchCount = 0;
  let uploadedBytes = 0;
  let mode: 'range' | 'full200' | 'mismatch' = 'range';
  let inFlight = 0;
  let maxInFlight = 0;
  const rangeHeaders: { range?: string; ifRange?: string }[] = [];

  const server = createServer(async (req, res) => {
    const url = req.url ?? '';
    if (url === '/api/uploads' && req.method === 'POST') {
      uploadedBytes = 0;
      patchCount = 0;
      res.writeHead(201, {
        'Tus-Resumable': '1.0.0',
        Location: `/api/uploads/${fileId}`,
      });
      res.end();
      return;
    }
    if (url === `/api/uploads/${fileId}` && req.method === 'PATCH') {
      patchCount++;
      for await (const chunk of req) uploadedBytes += (chunk as Buffer).length;
      res.writeHead(204, {
        'Tus-Resumable': '1.0.0',
        'Upload-Offset': String(uploadedBytes),
      });
      res.end();
      return;
    }
    if (url === `/api/files/${fileId}/download` && req.method === 'GET') {
      const range = req.headers.range;
      const rawIfRange = req.headers['if-range'];
      const ifRange = typeof rawIfRange === 'string' ? rawIfRange : undefined;
      rangeHeaders.push({ range, ifRange });
      const etag = `"${fileId}"`;
      if (mode === 'full200') {
        res.writeHead(200, {
          ETag: etag,
          'Content-Length': String(payload.length),
          'Content-Disposition': `attachment; filename="download"; filename*=UTF-8''big.bin`,
        });
        res.end(payload);
        return;
      }
      const m = /^bytes=(\d+)-(\d+)$/.exec(range ?? '');
      if (!m) {
        res.writeHead(200, {
          ETag: etag,
          'Content-Length': String(payload.length),
        });
        res.end(payload);
        return;
      }
      const start = Number(m[1]);
      const end = Math.min(Number(m[2]), payload.length - 1);
      if (mode === 'mismatch' && start > 0) {
        res.writeHead(200, {
          ETag: '"changed-etag"',
          'Content-Length': String(payload.length),
        });
        res.end(payload);
        return;
      }
      inFlight++;
      if (inFlight > maxInFlight) maxInFlight = inFlight;
      if (start === 4 * 1024 * 1024)
        await new Promise((r) => setTimeout(r, 80));
      const slice = payload.subarray(start, end + 1);
      res.writeHead(206, {
        ETag: etag,
        'Content-Range': `bytes ${start}-${end}/${payload.length}`,
        'Content-Length': String(slice.length),
        'Content-Disposition': `attachment; filename="download"; filename*=UTF-8''big.bin`,
      });
      res.end(slice, () => {
        inFlight--;
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const { env: baseEnv } = await home();
  const env = {
    ...baseEnv,
    STORAGI_URL: origin,
    STORAGI_TOKEN: 'stgi_testtoken',
  };
  try {
    const nineMeg = path.join(dir, 'nine-meg.bin');
    await writeFile(nineMeg, randomBytes(9 * 1024 * 1024));
    const pushed = await run(['push', nineMeg, '--json'], { env });
    assert.equal(pushed.code, 0, pushed.stderr);
    assert.equal(patchCount, 1);

    const outParallel = path.join(dir, 'parallel.bin');
    const pulled = await run(['pull', fileId, '-o', outParallel, '--json'], {
      env,
    });
    assert.equal(pulled.code, 0, pulled.stderr);
    assert.equal(
      createHash('sha256')
        .update(await readFile(outParallel))
        .digest('hex'),
      createHash('sha256').update(payload).digest('hex'),
    );
    assert.equal(rangeHeaders.length, 3);
    assert.equal(rangeHeaders[0].range, `bytes=0-${4 * 1024 * 1024 - 1}`);
    assert.equal(rangeHeaders[1].ifRange, `"${fileId}"`);
    assert.equal(rangeHeaders[2].ifRange, `"${fileId}"`);
    assert.ok(
      maxInFlight >= 2,
      `expected concurrent ranges, got ${maxInFlight}`,
    );

    mode = 'full200';
    const out200 = path.join(dir, 'full200.bin');
    const pulled200 = await run(['pull', fileId, '-o', out200], { env });
    assert.equal(pulled200.code, 0, pulled200.stderr);
    assert.equal(
      createHash('sha256')
        .update(await readFile(out200))
        .digest('hex'),
      createHash('sha256').update(payload).digest('hex'),
    );

    mode = 'mismatch';
    const outBad = path.join(dir, 'mismatch.bin');
    const bad = await run(['pull', fileId, '-o', outBad], { env });
    assert.equal(bad.code, 1);
    await assert.rejects(stat(outBad), { code: 'ENOENT' });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
