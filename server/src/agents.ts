import { randomInt } from 'node:crypto';
import { HttpError, DAY, type Storage } from './storage.js';
import { hash, random } from './auth.js';

// Agent access: a device-style pairing the owner approves in Settings, then a hashed `stgi_` bearer token.
export const SCOPES = ['files:read', 'files:write', 'text:read', 'text:write'];
export type Agent = { id: string; name: string; scopes: string[] };
const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ',
  PAIRING_LIFETIME = 10 * 60000,
  TOKEN_LIFETIME = 30 * DAY,
  MAX_PAIRINGS = 5,
  MAX_AGENTS = 20;
type Pairing = {
  userCode: string;
  name: string;
  scopes: string;
  expiresAt: number;
};
const iso = (at: number) => new Date(at).toISOString();
const field = (body: unknown, key: string) =>
  body && typeof body === 'object' && !Array.isArray(body)
    ? (body as Record<string, unknown>)[key]
    : undefined;

export class Agents {
  constructor(readonly storage: Storage) {}
  private get db() {
    return this.storage.db;
  }
  prune(): void {
    const now = this.storage.now();
    this.db.prepare('DELETE FROM agent_pairings WHERE expiresAt<=?').run(now);
    this.db.prepare('DELETE FROM agent_tokens WHERE expiresAt<=?').run(now);
  }
  start(body: unknown) {
    const raw = field(body, 'name'),
      name = typeof raw === 'string' ? raw.trim() : '';
    // Cf/Zl/Zp cover bidi overrides and line separators, which could disguise the name in the confirm box.
    if (
      !name ||
      [...name].length > 60 ||
      /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(name)
    )
      throw new HttpError(
        400,
        'Agent name must be 1 to 60 characters without control characters',
      );
    const requested = field(body, 'scopes') ?? SCOPES;
    if (
      !Array.isArray(requested) ||
      !requested.length ||
      !requested.every((scope) => SCOPES.includes(scope))
    )
      throw new HttpError(
        400,
        'Scopes must be a nonempty list of ' + SCOPES.join(', '),
      );
    const scopes = SCOPES.filter((scope) => requested.includes(scope)),
      deviceSecret = random();
    return this.db
      .transaction(() => {
        this.prune();
        const live = this.db
          .prepare('SELECT COUNT(*) n FROM agent_pairings')
          .get() as { n: number };
        if (live.n >= MAX_PAIRINGS)
          throw new HttpError(
            429,
            'Too many agents are waiting to pair; try again in a few minutes',
          );
        let userCode: string;
        do
          userCode = Array.from(
            { length: 8 },
            () => LETTERS[randomInt(LETTERS.length)],
          ).join('');
        while (
          this.db
            .prepare('SELECT 1 FROM agent_pairings WHERE userCode=?')
            .get(userCode)
        );
        const now = this.storage.now(),
          expiresAt = now + PAIRING_LIFETIME;
        this.db
          .prepare(
            'INSERT INTO agent_pairings (deviceHash,userCode,name,scopes,createdAt,expiresAt) VALUES (?,?,?,?,?,?)',
          )
          .run(
            hash(deviceSecret),
            userCode,
            name,
            scopes.join(' '),
            now,
            expiresAt,
          );
        return {
          userCode: userCode.slice(0, 4) + '-' + userCode.slice(4),
          deviceSecret,
          expiresAt: iso(expiresAt),
          interval: 5,
        };
      })
      .immediate();
  }
  // Undefined while the owner has not approved; the token is issued once, in the same transaction that deletes the pairing.
  poll(body: unknown) {
    const secret = field(body, 'deviceSecret');
    if (typeof secret !== 'string')
      throw new HttpError(400, 'deviceSecret required');
    const digest = hash(secret);
    return this.db
      .transaction(() => {
        const now = this.storage.now(),
          row = this.db
            .prepare(
              'SELECT name,scopes,approvedAt FROM agent_pairings WHERE deviceHash=? AND expiresAt>?',
            )
            .get(digest, now) as
            (Pairing & { approvedAt: number | null }) | undefined;
        if (!row) throw new HttpError(404, 'Pairing not found or expired');
        if (row.approvedAt === null) return;
        const token = 'stgi_' + random(),
          id = crypto.randomUUID(),
          expiresAt = now + TOKEN_LIFETIME;
        this.db
          .prepare(
            'INSERT INTO agent_tokens (hash,id,name,scopes,createdAt,expiresAt) VALUES (?,?,?,?,?,?)',
          )
          .run(hash(token), id, row.name, row.scopes, now, expiresAt);
        this.db
          .prepare('DELETE FROM agent_pairings WHERE deviceHash=?')
          .run(digest);
        return {
          token,
          agent: {
            id,
            name: row.name,
            scopes: row.scopes.split(' '),
            expiresAt: iso(expiresAt),
          },
        };
      })
      .immediate();
  }
  private pending(body: unknown): Pairing {
    const input = field(body, 'userCode');
    if (typeof input !== 'string')
      throw new HttpError(400, 'userCode required');
    const row = this.db
      .prepare(
        'SELECT userCode,name,scopes,expiresAt FROM agent_pairings WHERE userCode=? AND approvedAt IS NULL AND expiresAt>?',
      )
      .get(
        input.toUpperCase().replace(/[^BCDFGHJKLMNPQRSTVWXZ]/g, ''),
        this.storage.now(),
      ) as Pairing | undefined;
    if (!row) throw new HttpError(404, 'No agent is waiting with that code');
    return row;
  }
  lookup(body: unknown) {
    const row = this.pending(body);
    return {
      name: row.name,
      scopes: row.scopes.split(' '),
      expiresAt: iso(row.expiresAt),
    };
  }
  approve(body: unknown) {
    return this.db
      .transaction(() => {
        const row = this.pending(body),
          now = this.storage.now();
        // Approved pairings not yet collected count too, so the cap holds.
        const connected = this.db
          .prepare(
            'SELECT (SELECT COUNT(*) FROM agent_tokens WHERE expiresAt>?)+(SELECT COUNT(*) FROM agent_pairings WHERE approvedAt IS NOT NULL AND expiresAt>?) n',
          )
          .get(now, now) as { n: number };
        if (connected.n >= MAX_AGENTS)
          throw new HttpError(
            409,
            `${MAX_AGENTS} agents are already connected; disconnect one first`,
          );
        this.db
          .prepare('UPDATE agent_pairings SET approvedAt=? WHERE userCode=?')
          .run(now, row.userCode);
        return { name: row.name, scopes: row.scopes.split(' ') };
      })
      .immediate();
  }
  list() {
    const rows = this.db
      .prepare(
        'SELECT id,name,scopes,createdAt,expiresAt,lastUsedAt FROM agent_tokens WHERE expiresAt>? ORDER BY createdAt DESC,rowid DESC',
      )
      .all(this.storage.now()) as {
      id: string;
      name: string;
      scopes: string;
      createdAt: number;
      expiresAt: number;
      lastUsedAt: number | null;
    }[];
    return rows.map((row) => ({
      ...row,
      scopes: row.scopes.split(' '),
      createdAt: iso(row.createdAt),
      expiresAt: iso(row.expiresAt),
      lastUsedAt: row.lastUsedAt === null ? null : iso(row.lastUsedAt),
    }));
  }
  disconnect(id: string): void {
    if (!this.db.prepare('DELETE FROM agent_tokens WHERE id=?').run(id).changes)
      throw new HttpError(404, 'Agent not found');
  }
  // The live agent for an Authorization header value, or undefined.
  verify(authorization: string): Agent | undefined {
    const token = /^Bearer (stgi_[A-Za-z0-9_-]{43})$/i.exec(authorization)?.[1];
    if (!token) return;
    const now = this.storage.now(),
      digest = hash(token),
      row = this.db
        .prepare(
          'SELECT id,name,scopes FROM agent_tokens WHERE hash=? AND expiresAt>?',
        )
        .get(digest, now) as
        { id: string; name: string; scopes: string } | undefined;
    if (!row) return;
    this.db
      .prepare(
        'UPDATE agent_tokens SET lastUsedAt=? WHERE hash=? AND (lastUsedAt IS NULL OR lastUsedAt<?)',
      )
      .run(now, digest, now - 60000);
    return { ...row, scopes: row.scopes.split(' ') };
  }
}
