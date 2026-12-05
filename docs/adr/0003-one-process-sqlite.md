# One process with SQLite as the single writer

Storagi runs as one Node process that owns its data directory: files on disk and a local SQLite database (`better-sqlite3`) for metadata, sessions, agent tokens, Text and quota **Reservations**. There is no separate database service. SQLite exclusive locking rejects a second instance, and WAL with full synchronous transactions makes each quota decision durable.

The host is one modest home machine with a $0 budget, and quota admission, upload completion, deletion and expiry must agree exactly. A single writer lets them share one transaction log and an in-process lock instead of a distributed one.

## Consequences

- Never run two instances against the same data directory, and keep it on a local filesystem with SQLite's locking semantics.
- Locks, open-download pins and retired-byte accounting live in memory; a restart closes every descriptor, and startup recovery reconciles the rest.
- Scaling out means revisiting this decision, not adding replicas.

## Evidence

The initial implementation agreement (`git show 21cf8d9:docs/api-agreement.md`), [stage 02](../stages/02-file-service.md), [server: persistence and lifecycle](../../server/README.md#persistence-and-lifecycle).
