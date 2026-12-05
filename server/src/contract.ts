// The HTTP contract the dashboard (web/) and the CLI (cli/) read: response shapes and shared constants.
// The server owns this file. web/ imports it directly (Vite bundles it); the CLI is packed alone, so it
// keeps copies of the shapes it reads, and cli/test/contract.typecheck.ts fails the typecheck when they drift.
// Keep it free of imports so every package can compile it. server/README.md documents each route.

const scopes = [
  'files:read',
  'files:write',
  'text:read',
  'text:write',
] as const;
export type Scope = (typeof scopes)[number];
export const SCOPES: readonly string[] = scopes;
// The Retention policy choices in days; the dashboard's picker offers exactly these.
export const RETENTION_DAYS: readonly number[] = [1, 7, 14, 30, 60, 90];
// The largest Text, in UTF-8 bytes.
export const TEXT_LIMIT = 64 * 1024;

// Which files get a Hover preview: images and videos through GET /api/files/:id/preview, text from the download.
export function previewKind(name: string) {
  return /\.(png|jpe?g|gif|webp|avif|bmp|ico)$/i.test(name)
    ? 'image'
    : /\.(mp4|m4v|webm|mov)$/i.test(name)
      ? 'video'
      : /\.(txt|md|markdown|log|csv|tsv|json|xml|ya?ml|toml|ini|conf|cfg|sh|py|js|ts|jsx|tsx|css|html?|c|h|cpp|java|go|rs|rb|php|sql)$/i.test(
            name,
          )
        ? 'text'
        : undefined;
}

// Timestamps are ISO 8601 strings. `source` is null for the Owner, otherwise the Agent's name.
export type ShelfFile = {
  id: string;
  name: string;
  size: number;
  uploadedAt: string;
  expiresAt: string;
  source: string | null;
};
// GET /api/files
export type FileListing = {
  files: ShelfFile[];
  textCount: number;
  retentionDays: number;
  usedBytes: number;
  reservedBytes: number;
  budgetBytes: number;
};
// GET /api/texts lists these; POST /api/texts answers with one.
export type TextItem = {
  id: string;
  text: string;
  createdAt: string;
  expiresAt: string;
  source: string | null;
};
// GET /api/texts
export type TextListing = { texts: TextItem[] };
// POST /api/agent/pairings
export type PairingStart = {
  userCode: string;
  token: string;
  expiresAt: string;
  interval: number;
};
export type PairedAgent = {
  id: string;
  name: string;
  scopes: string[];
  expiresAt: string;
};
// POST /api/agent/pairings/poll, once approved (202 `{status: 'pending'}` until then)
export type PairingApproved = { agent: PairedAgent };
// POST /api/agent/pairings/lookup
export type PairingRequest = {
  name: string;
  scopes: string[];
  expiresAt: string;
};
export type ConnectedAgent = {
  id: string;
  name: string;
  scopes: string[];
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
};
// GET /api/agents
export type AgentListing = { agents: ConnectedAgent[] };
