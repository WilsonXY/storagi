const scopes = [
  'files:read',
  'files:write',
  'text:read',
  'text:write',
] as const;
export type Scope = (typeof scopes)[number];
export const SCOPES: readonly string[] = scopes;
export const RETENTION_DAYS: readonly number[] = [1, 7, 14, 30, 60, 90];
export const TEXT_LIMIT = 64 * 1024;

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

export type ShelfFile = {
  id: string;
  name: string;
  size: number;
  uploadedAt: string;
  expiresAt: string;
  source: string | null;
};
export type FileListing = {
  files: ShelfFile[];
  textCount: number;
  retentionDays: number;
  usedBytes: number;
  reservedBytes: number;
  budgetBytes: number;
};
export type FilesDeleted = { failed: string[] };
export type SessionInfo = {
  authenticated: true;
  csrfToken: string;
  retentionDays: number;
  name: string | null;
  picture: string | null;
  shelf: FileListing;
};
export type TextItem = {
  id: string;
  text: string;
  createdAt: string;
  expiresAt: string;
  source: string | null;
};
export type TextListing = { texts: TextItem[] };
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
export type PairingApproved = { agent: PairedAgent };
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
export type AgentListing = { agents: ConnectedAgent[] };
