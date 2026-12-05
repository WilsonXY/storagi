# tus for resumable uploads

Multi-GB uploads must survive dropped connections and resume from where they stopped. We use the open tus protocol through the maintained `@tus/server` and `@tus/file-store` packages inside the Storagi process, with `tus-js-client` in the dashboard and CLI, rather than writing a resumable protocol of our own. A small file-store subclass adds Storagi's SQLite metadata, quota **Reservations**, fsync, free-space checks and expiry.

## Considered options

- **Copyparty's Up2k protocol.** Documented as developer notes with past breaking changes, not a supported client SDK; the owner also rejected Copyparty's UI.
- **tusd (separate Go server) with Uppy.** The design record's candidate. The in-process Node server was chosen at implementation so one process owns quota and metadata ([ADR 0003](0003-one-process-sqlite.md)).

## Consequences

- Every upload must declare its length up front; deferred lengths and concatenation are rejected so the whole size can be reserved atomically.
- Resuming after a browser restart needs the same file chosen again; a **Partial upload** expires after 24 hours without a write. That rule is Storagi's own, so the file store deliberately leaves out tus's `expiration` extension, which expires uploads by creation date (`server/src/transfers.ts`).

## Evidence

[Design record §5](../design-and-feasibility.md#5-reuse-research-and-resulting-direction), [stage 01](../stages/01-foundation.md), [stage 02](../stages/02-file-service.md), [server API: uploads](../../server/README.md#uploads-tus).
