import { randomInt } from 'node:crypto';
import { HttpError, DAY, type Storage } from './storage.js';
import { hash, random } from './auth.js';
import {
  SCOPES,
  type ConnectedAgent,
  type PairedAgent,
  type PairingRequest,
  type PairingStart,
} from './contract.js';

// Agent access: the agent gets its `stgi_` token at once; the owner's approval in Settings turns the pairing into a live agent.
export type Agent = { id: string; name: string; scopes: string[] };
const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ',
  PAIRING_LIFETIME = 10 * 60000,
  TOKEN_LIFETIME = 30 * DAY,
  MAX_PAIRINGS = 100,
  MAX_AGENTS = 20;
type Pairing = {
  hash: string;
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
  start(body: unknown): PairingStart {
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
      token = 'stgi_' + random();
    return this.db
      .transaction(() => {
        this.prune();
        // A full table drops its oldest pairings rather than refusing new ones.
        const live = this.db
          .prepare('SELECT COUNT(*) n FROM agent_pairings')
          .get() as { n: number };
        if (live.n >= MAX_PAIRINGS)
          this.db
            .prepare(
              'DELETE FROM agent_pairings WHERE rowid IN (SELECT rowid FROM agent_pairings ORDER BY createdAt,rowid LIMIT ?)',
            )
            .run(live.n - MAX_PAIRINGS + 1);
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
            'INSERT INTO agent_pairings (hash,userCode,name,scopes,createdAt,expiresAt) VALUES (?,?,?,?,?,?)',
          )
          .run(hash(token), userCode, name, scopes.join(' '), now, expiresAt);
        return {
          userCode: userCode.slice(0, 4) + '-' + userCode.slice(4),
          token,
          expiresAt: iso(expiresAt),
          interval: 5,
        };
      })
      .immediate();
  }
  // The agent once approved (for one pairing lifetime), undefined while pending; 404 otherwise.
  poll(body: unknown): PairedAgent | undefined {
    const token = field(body, 'token');
    if (typeof token !== 'string') throw new HttpError(400, 'token required');
    const digest = hash(token),
      now = this.storage.now(),
      agent = this.db
        .prepare(
          'SELECT id,name,scopes,expiresAt FROM agent_tokens WHERE hash=? AND expiresAt>? AND createdAt>?',
        )
        // Only while pairing: afterwards poll must not become an unrecorded "is this token live?" check.
        .get(digest, now, now - PAIRING_LIFETIME) as
        | { id: string; name: string; scopes: string; expiresAt: number }
        | undefined;
    if (agent)
      return {
        ...agent,
        scopes: agent.scopes.split(' '),
        expiresAt: iso(agent.expiresAt),
      };
    if (
      !this.db
        .prepare('SELECT 1 FROM agent_pairings WHERE hash=? AND expiresAt>?')
        .get(digest, now)
    )
      throw new HttpError(404, 'Pairing not found or expired');
  }
  private pending(body: unknown): Pairing {
    const input = field(body, 'userCode');
    if (typeof input !== 'string')
      throw new HttpError(400, 'userCode required');
    const row = this.db
      .prepare(
        'SELECT hash,userCode,name,scopes,expiresAt FROM agent_pairings WHERE userCode=? AND expiresAt>?',
      )
      .get(
        input.toUpperCase().replace(/[^BCDFGHJKLMNPQRSTVWXZ]/g, ''),
        this.storage.now(),
      ) as Pairing | undefined;
    if (!row) throw new HttpError(404, 'No agent is waiting with that code');
    return row;
  }
  lookup(body: unknown): PairingRequest {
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
        const connected = this.db
          .prepare('SELECT COUNT(*) n FROM agent_tokens WHERE expiresAt>?')
          .get(now) as { n: number };
        if (connected.n >= MAX_AGENTS)
          throw new HttpError(
            409,
            `${MAX_AGENTS} agents are already connected; disconnect one first`,
          );
        // The agent exists from approval; its token is the one the agent received at start.
        this.db
          .prepare(
            'INSERT INTO agent_tokens (hash,id,name,scopes,createdAt,expiresAt) VALUES (?,?,?,?,?,?)',
          )
          .run(
            row.hash,
            crypto.randomUUID(),
            row.name,
            row.scopes,
            now,
            now + TOKEN_LIFETIME,
          );
        this.db
          .prepare('DELETE FROM agent_pairings WHERE hash=?')
          .run(row.hash);
        return { name: row.name, scopes: row.scopes.split(' ') };
      })
      .immediate();
  }
  list(): ConnectedAgent[] {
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
