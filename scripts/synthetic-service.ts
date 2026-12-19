import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import {
  mkdir,
  mkdtemp,
  readFile,
  truncate,
  writeFile,
} from 'node:fs/promises';
import { createServer, type AddressInfo } from 'node:net';
import { homedir } from 'node:os';
import path from 'node:path';
import { Agents } from '../server/src/agents.js';
import { createApp } from '../server/src/app.js';
import { DAY, type Storage } from '../server/src/storage.js';
import { identity } from '../server/test/helpers.js';

const GiB = 1024 ** 3,
  MiB = 1024 ** 2;

export async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address() as AddressInfo;
  probe.close();
  await once(probe, 'close');
  return port;
}

export async function startSyntheticService({
  attachTo,
  budgetBytes = 200 * GiB,
  diskReserveBytes = GiB,
  now,
  freeBytes,
}: {
  attachTo?: number;
  budgetBytes?: number;
  diskReserveBytes?: number;
  now?: () => number;
  freeBytes?: () => number;
} = {}) {
  const port = attachTo ?? (await freePort());
  const origin = `http://127.0.0.1:${port}`;
  const parent = path.join(homedir(), '.cache/storagi/tmp');
  await mkdir(parent, { recursive: true });
  const dataDir = await mkdtemp(path.join(parent, 'synthetic-service-'));
  const erase = () => rmSync(dataDir, { recursive: true, force: true });
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
  const stop = (signal: NodeJS.Signals) => {
    erase();
    process.kill(process.pid, signal);
  };
  process.once('exit', erase);
  for (const signal of signals) process.once(signal, stop);
  const google = await identity();
  google.set({ name: 'Synthetic Owner', picture: null });
  const app = await createApp(
    {
      origin,
      port,
      dataDir,
      clientId: 'synthetic-client',
      clientSecret: 'synthetic-secret',
      ownerSub: '123',
      budgetBytes,
      diskReserveBytes,
    },
    { oidc: google.config, now, freeBytes },
  );
  if (!attachTo) {
    app.server.listen(port, '127.0.0.1');
    await once(app.server, 'listening');
  }
  const begin = app.auth.begin.bind(app.auth);
  app.auth.begin = async () => {
    const flow = await begin();
    const asked = new URL(flow.url).searchParams;
    const url = new URL('/auth/callback', origin);
    url.searchParams.set('code', `nonce:${asked.get('nonce')}`);
    url.searchParams.set('state', asked.get('state')!);
    return { ...flow, url: url.href };
  };
  async function signIn() {
    const flow = await app.auth.begin();
    const { token, csrf } = await app.auth.callback(
      flow.token,
      new URL(flow.url),
    );
    const cookie = {
      name: '__Host-storagi-session',
      value: token,
      domain: '127.0.0.1',
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'Lax' as const,
    };
    return { token, csrf, cookie };
  }
  async function close() {
    try {
      await app.close();
    } finally {
      erase();
      process.off('exit', erase);
      for (const signal of signals) process.off(signal, stop);
    }
  }
  return { app, origin, signIn, close };
}

export async function addSamples(storage: Storage) {
  const agents = new Agents(storage);
  for (const name of ['build box', 'laptop Claude']) {
    const { token, userCode } = agents.start({ name });
    agents.approve({ userCode });
    if (name === 'laptop Claude') agents.verify(`Bearer ${token}`);
  }
  const icon = await readFile(
    new URL('../web/public/icon-512.png', import.meta.url),
  );
  const note = (name: string) => `Synthetic preview fixture: ${name}\n`;
  const samples: [string, string | Buffer, number?, string?][] = [
    ['handoff-notes.txt', note('handoff-notes.txt')],
    ['project-assets.zip', note('project-assets.zip'), 82 * MiB],
    ['app-icon.png', icon, icon.length, 'laptop Claude'],
    ['project-assets.zip', note('project-assets.zip'), 78 * MiB],
    ['weekend-selects.zip', note('weekend-selects.zip'), 120 * MiB],
  ];
  for (const [age, sample] of samples.entries()) {
    const [name, content, size = content.length, source] = sample;
    const id = randomUUID(),
      file = path.join(storage.filesDir, id);
    storage.reserve(id, name, size, source);
    await writeFile(file, content);
    await truncate(file, size);
    storage.complete(id, storage.now() - age * DAY);
  }
  storage.addText('Synthetic note: pick up the printed handoff at noon.');
  storage.addText('https://example.com/synthetic-link', 'laptop Claude');
}
