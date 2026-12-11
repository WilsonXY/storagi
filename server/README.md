# Storagi service

The server and the home of Storagi's HTTP contract. Node 22.22+; one process owns a dedicated persistent `DATA_DIR` ([ADR 0003](../docs/adr/0003-one-process-sqlite.md)). It uses `openid-client` for Google sign-in, `@tus/server` with `@tus/file-store` for resumable uploads and `better-sqlite3` for metadata. Dependencies are pinned and SQLite runs locally; no database service is required.

```sh
npm ci
npm test
npm run typecheck
npm run build
node --env-file=.env dist/src/main.js
```

Copy `.env.example` to a private environment file and fill every required field. `PUBLIC_ORIGIN` must be an exact HTTPS origin without a trailing slash/path. Set `OWNER_GOOGLE_SUB` explicitly before startup. No default credentials or owner auto-enrollment exist. `DATA_DIR` must be an absolute dedicated private directory disjoint from the built web directory; the service user needs write access to that directory. If the app must create it, its parent must also be writable; precreating `/var/lib/storagi` with private service ownership avoids granting access to `/var/lib`. Never point it at existing personal files. Back up or remove this directory only while the service is stopped.

`npm start` runs `dist/src/main.js`; environment must already be exported (systemd EnvironmentFile or Node's `--env-file`). Bind is fixed to `127.0.0.1`, port 8787 by default. Production requires the HTTPS origin, Secure cookies and the fixed callback URI; plain loopback HTTP is for local tests only. SIGTERM closes the service gracefully. Built `../web/dist` is found relative to the package, regardless of cwd. Only the dashboard shell, the site icons (`/favicon.svg`, `/favicon.ico`, `/favicon-16.png`, `/favicon-32.png`, `/favicon-48.png`, `/apple-touch-icon.png`, `/icon-192.png`, `/icon-512.png`), flat `/assets/*` and `/cli/storagi.tgz` (below) are public; storage files never share that directory. This package does not expose or configure an HTTPS proxy or host services.

## Owner setup

Create a Google OAuth **Web application** client with only basic OpenID identity scope. Register exactly `https://YOUR-HOST/auth/callback` for the app. For the separate local enrollment tool, also register exactly `http://127.0.0.1:8989/callback`. With the client ID/secret provided through the environment, run after building:

```sh
node --env-file=.env dist/src/enroll.js
```

Open the printed authorization URL in a browser **on the same machine** as this command. Choose the owner's Google account. The CLI validates the signed ID token with the same verifier as the application, plus state, nonce and PKCE, and prints the verified `OWNER_GOOGLE_SUB`. Explicitly copy that value into the private environment file. The CLI never writes config, starts the application, creates an app session, or enrolls the first web visitor. It listens on loopback only and times out after ten minutes. Remove the local callback registration afterward if desired. Real registration, account verification and consent remain owner setup; synthetic tests do not prove them.

## Persistence and lifecycle

`storagi.sqlite` holds reservations, tus metadata, temporary text, hashed session tokens, hashed agent tokens (pending and approved), CSRF tokens, a persistent flow encryption key and short-lived successful-login replay hashes; `objects/<uuid>` holds only application uploads. Do not run multiple writers. SQLite exclusive locking rejects a second instance and WAL + FULL synchronous transactions persist quota decisions. Use a local filesystem with SQLite's supported locking semantics. Startup recovers known partial offsets from actual file sizes, reconciles full interrupted writes, removes missing/invalid records and untracked objects, and deletes expired copies. Deletion unlinks the path before removing metadata; failed deletion keeps its reservation. A deleted/expired inode held by a download still counts once in usedBytes until its last descriptor closes; new access is denied immediately and other cleanup continues. Descriptor pins and retired-byte accounting are in memory because a process restart closes every old descriptor. Successful patches fsync data and publish completion before releasing the shared file lock; zero-byte creation completes under that same lock. Restart recovery and error rollback keep quota accounting correct.

The storage budget is 200 GiB. A partial upload reserves its **entire declared size** atomically before it is created. Used/reserved bytes count content once; filesystem/SQLite overhead is protected by the additional default 1 GiB free-space margin. Admission checks budget plus free space for all still-unwritten reservations. Each incoming stream chunk also checks filesystem headroom; external disk consumers can cause an in-progress transfer to fail, leaving a resumable partial and its reservation. When the budget is full, uploads are refused; nothing unexpired is deleted to make room. Filenames are metadata only, limited to 255 UTF-8 bytes without separators, ASCII controls or Unicode bidi embedding/override/isolate controls. Ordinary Unicode names are allowed. UUID paths preserve duplicates.

Unfinished transfers expire after 24 hours without a PATCH write; failed/interrupted writes refresh activity when their stream settles, while HEAD requests do not extend retention. A crash after final write but before completion metadata is recovered using the file mtime, capped at current time. Expired content is denied immediately on the next operation, regardless of whether physical cleanup has run. Cleanup runs at startup and every minute without overlap, and is safe against concurrent upload, delete and cleanup. Upload/HEAD/delete/cleanup share tus's maintained in-process MemoryLocker. A competing HEAD or delete can cancel/drain a half-open PATCH after tus's default three seconds; fsync and completion settle before unlock. Auth and expiry are rechecked after lock acquisition. Cleanup waits for a write to settle and rechecks refreshed inactivity/completion deadlines. Downloads check/open immutable files under this lock, then stream outside it, so paused downloads cannot block parallel ranges, deletion or other expiry cleanup. Linux open-inode semantics preserve an active stream after unlink, with quota charged as described above. Request timeout is 15 minutes per request; clients should use bounded tus chunks. Browser background suspension and WAN throughput remain device/network validation work.

## HTTP API

Same-origin endpoints. Errors are JSON `{error: string}`; timestamps are ISO strings; IDs are UUIDs.

The response shapes the dashboard and the CLI read, and the constants they share (agent scopes, retention choices, the Text size limit and which file names get a Hover preview), are in `src/contract.ts`. It has no imports, so the dashboard compiles and bundles it directly. The CLI is packed on its own and keeps copies of the shapes it reads; `cli/test/contract.typecheck.ts` fails the CLI typecheck when they drift, and `web/tests/retention-setting.test.ts` checks the Settings picker offers exactly the retention choices.

Every request must carry the configured public `Host` (otherwise 400). Apart from sign-in, agent pairing and the CLI package, every `/api` and `/auth` request needs the owner session cookie (otherwise 401) or an agent token ([below](#agent-access-api)), and any of them except the Google sign-in navigations is rejected with 403 when its Fetch Metadata or `Origin` is cross-site. A cookie request that is not `GET`, `HEAD` or `OPTIONS`, including tus `POST`, `PATCH` and `DELETE`, also needs `X-CSRF-Token` and the exact configured `Origin` (otherwise 403). The login-only public shell is allowed; unauthenticated file endpoints never return file data. There is no production test-auth route, default credential or first-visitor owner enrollment ([ADR 0005](../docs/adr/0005-owner-only-google-sign-in.md)).

### Session and sign-in

- `GET /auth/login` starts Google sign-in (302 to Google); an already signed-in browser is redirected home without replacing its session.
- `GET /auth/callback` finishes it, sets the session cookie and redirects home. A failed callback is 401, an account other than the owner is 403, and 429 means the replay ledger below is full.
- `POST /auth/logout` (CSRF) revokes the session and returns 204.
- `GET /api/session` returns 200 `{authenticated: true, csrfToken, retentionDays, name, picture}` or 401. `name` and `picture` (each may be null) come from the owner's last Google login (`profile` scope) and are only sent to an owner session; `picture` is only ever a `https://lh3.googleusercontent.com/` URL.

Sessions are server-side, random, hashed at rest, expire after seven days, and are revoked by CSRF-protected logout. Cookies are host-only Secure/HttpOnly/SameSite=Lax. Changing configured owner rejects old sessions; for emergency all-session revocation stop the service and delete session rows from its SQLite database, then restart. Google tokens are neither stored nor returned. Login flows last ten minutes. An opaque canonical bounded cookie encrypts/authenticates state, nonce, PKCE verifier and expiry using native AES-256-GCM, with origin/owner binding. Its random key is created once in the private data directory's SQLite database and survives restart; no new environment secret is needed. Anonymous login starts do no SQLite writes and cannot evict someone else's pending flow. Signed owner callbacks atomically create a session and consume a hash in the successful-flow replay ledger. The ledger holds at most 1,000 live successes, prunes expired entries, and fails closed with 429 at capacity rather than evicting entries. Invalid/nonowner callbacks add no state; a valid cookie/callback can succeed once, including concurrent callbacks. The synthetic issuer deliberately permits reused codes, so tests verify this replay boundary independently of Google's one-use codes. The obsolete pending-flow table is removed on startup, invalidating legacy pending sign-ins. Do not disclose or copy the encryption key outside the same private backup boundary as the database. Signed ID tokens use explicit openid-client non-repudiation checks. The public shell's Google navigation and callback are allowed cross-site. Proxy Host must preserve the configured public host. Forwarded host/proto cannot select download/upload locations; tus returns relative Locations.

### Files

- `GET /api/files?q=…` returns `{files: [{id, name, size, uploadedAt, expiresAt, source}], usedBytes, reservedBytes, budgetBytes, retentionDays, textCount}`: completed, unexpired Inbox files whose name contains `q` (case-insensitive), newest first. `textCount` lets the dashboard show waiting Text without downloading text bodies. The dashboard tells repeated names apart with a short ID suffix.
- `GET` or `HEAD /api/files/<uuid>/download` returns the file as a protected attachment with byte ranges. Each immutable object has a strong UUID `ETag` and `Last-Modified`; `If-Range` matches return the requested 206 range and mismatches/weak validators return the full 200. An invalid range is 416. Downloads have a 30-second socket idle timeout; disconnect/timeout closes their descriptor and releases retired quota.
- `GET /api/files/<uuid>/preview` returns a small copy of an image (`image/webp`, up to 640 px) or the first three seconds of a video (`video/mp4`, up to 480 px, no audio), re-encoded by the host's `ffmpeg` (needs `libwebp` and `libx264`). Other names and partial uploads are 404; a file ffmpeg cannot convert is 422; more than two conversions at once, or no `ffmpeg`, is 503. The dashboard then falls back to the original file.
- `DELETE /api/files/<uuid>` (CSRF) deletes a completed or partial file and returns 204.

A missing file or upload is 404; an expired one not yet cleaned is 410.

### Uploads (tus)

`/api/uploads` and `/api/uploads/<uuid>` speak standard tus creation, `PATCH`, `HEAD`, `DELETE` (termination) and `OPTIONS` ([ADR 0002](../docs/adr/0002-tus-resumable-uploads.md)). Every request is authenticated: the owner session cookie, or an agent token with `files:write` for everything except `DELETE` (termination), which is owner-only. A known nonnegative safe-integer `Upload-Length` is required; deferred lengths and concatenation are rejected (400) so the whole size can be reserved atomically. The filename is tus metadata (base64-encoded by the client). The creation `Location` is relative to the same origin. tus protocol errors are returned as JSON.

### Settings and retention

Completed files and Text share one retention policy, `retentionDays`, stored in SQLite and defaulting to 30 days ([ADR 0004](../docs/adr/0004-shared-adjustable-retention.md)). Files begin their lifetime when the final bytes complete (including zero-byte and crash-recovered completions); Text begins when sent. Session and file-list responses expose the committed value.

`PUT /api/settings` (CSRF) takes JSON `{retentionDays, confirmDeletes?}`, body up to 1 KiB. `retentionDays` must be one of 1, 7, 14, 30, 60 or 90; `confirmDeletes` defaults to zero and must be a nonnegative safe integer. In one immediate transaction with one sampled time, the server counts all live completed files (`uploadedAt IS NOT NULL AND expiresAt > now`) and live Text (`expiresAt > now`) whose new deadline would be at or before now. File deadlines use `uploadedAt + duration`; Text uses `createdAt + duration`. If that combined `deleteCount` exceeds `confirmDeletes`, it returns 409 `{error, deleteCount}` and changes nothing. Otherwise it re-dates both kinds of live items from their original timestamps, commits the policy for new items, and returns 200 `{retentionDays}`. A growing count needs a fresh confirmation; a smaller count may proceed. Cancel/Escape sends no acknowledgement. Owner devices use last-write-wins.

Only an explicit save rewrites live deadlines; startup and rollback do not, and stored deadlines stay authoritative. Expired copies are never revived. Access stops at the saved expiry, but physical cleanup is periodic and active streams can hold quota, so a save does not promise immediate space recovery. Partial uploads keep their separate 24-hour inactivity rule.

### Text

Text uses the same owner session and same-origin/CSRF checks as files; agent tokens reach `GET` and `POST` (see [Agent access API](#agent-access-api)). No text or link is public; the server does not fetch pasted links.

- `GET /api/texts` returns `{texts: [{id, text, createdAt, expiresAt, source}]}`, newest first. It sends a weak `ETag` that hashes the ordered live IDs and expiry dates, so sends, deletes, expiry and saved deadline changes all invalidate it; a matching `If-None-Match` gets 304 with no body.
- `POST /api/texts` (CSRF) takes an `application/json` object `{text}` and returns the created item with 201.
- `DELETE /api/texts/<uuid>` (CSRF) returns 204.

Other methods are 405. A missing item is 404; an expired item not yet cleaned is 410.

Text is preserved exactly, including newlines and whitespace. Empty/whitespace-only or invalid Unicode text is rejected with 400; text above 64 KiB UTF-8 or a JSON body above 512 KiB returns 413. The larger body cap accommodates JSON escaping. At most 100 live items are kept, separately from the file budget; 409 means delete an item or wait for expiry. Expired items disappear from lists immediately; startup, each new send and the minute cleanup delete expired rows. These are ordinary SQLite deletions, not secure erasure of database/WAL pages or backups.

### Agent access API

AI agents use the shelf with a bearer token that the owner grants through a device-style pairing. Tests are in `test/agents.test.ts`.

Pairing (public; a request carrying the session cookie gets 400, one carrying a bearer token gets 403; JSON bodies up to 4 KiB, otherwise 413/415):

- `POST /api/agent/pairings` `{name, scopes?}` returns 201 `{userCode, token, expiresAt, interval: 5}`. `name` is trimmed, 1 to 60 characters, with no control, format (including bidi) or line separator characters, because the owner approves a pairing by reading the name and such characters could disguise it in the confirm box. `scopes` is an array drawn from `files:read files:write text:read text:write` and defaults to all four; responses list scopes in that order. `userCode` is shown as `XXXX-XXXX` from `BCDFGHJKLMNPQRSTVWXZ`. `token` is the agent's bearer token (`stgi_` + 43 base64url characters), returned only here and stored only as a SHA-256 hash; it gets 401 until the owner approves. A pairing lives ten minutes. At most 100 unexpired pairings are kept: a new start deletes the oldest to make room.
- `POST /api/agent/pairings/poll` `{token}` returns 200 `{agent: {id, name, scopes, expiresAt}}` while a live agent created in the last 10 minutes has that token (repeatable during that time, so poll can't later serve as an unrecorded token check), 202 `{status: "pending"}` while a live pairing has it, and 404 otherwise (unknown, expired, pushed out or disconnected).

Owner session (cookie, plus CSRF and exact Origin for mutations):

- `POST /api/agent/pairings/lookup` `{userCode}` returns 200 `{name, scopes, expiresAt}`; `POST /api/agent/pairings/approve` `{userCode}` returns 200 `{name, scopes}`. Codes are normalised by uppercasing and dropping any character outside that alphabet. Unknown, expired or already approved codes return 404. Approve, in one immediate transaction, returns 409 when 20 live agents are connected; otherwise it creates the agent from the pairing's hash, name and scopes (30 days from approval) and deletes the pairing, so `GET /api/agents` lists it at once.
- `GET /api/agents` returns `{agents: [{id, name, scopes, createdAt, expiresAt, lastUsedAt}]}`, newest first (`lastUsedAt` may be null), live tokens only. `DELETE /api/agents/<uuid>` disconnects (deletes the token) with 204, or 404.

Bearer (`Authorization: Bearer stgi_<43 base64url>`): tokens live 30 days and are stored only as SHA-256 hashes. Any `Authorization` header makes a request a bearer request. Sending it together with the session cookie is 400. A malformed, unknown, expired or disconnected token is 401 with `WWW-Authenticate: Bearer`. Bearer requests need no CSRF token, but the Host, Origin and cross-site checks still apply. Allowed: `GET /api/files` and `GET /api/files/<uuid>/download` (`files:read`); tus `POST`, `PATCH`, `HEAD` and `OPTIONS` on `/api/uploads` (`files:write`); `GET /api/texts` (`text:read`); `POST /api/texts` (`text:write`). A missing scope or any other route is 403, including every delete, tus termination, previews, download `HEAD`, settings, session, logout, and agent and pairing management. The token is re-checked after body reads and on every tus and file lock, so a disconnect stops the next PATCH. `lastUsedAt` is written only when it is null or more than 60 seconds old.

Files and Text created with a token record the agent's name (a copy) in their `source` column; owner items have null. The server sets tus `source` metadata itself and drops any client-supplied value. `GET /api/files` entries and Text entries include `source`. Startup adds the `source` columns to an older database with `ALTER TABLE` when missing. The minute cleanup deletes expired pairings and tokens.

The design and its reasoning are in [stage 270](../docs/stages/270-agent-access-plan.md).

### CLI package

`GET` and `HEAD` `/cli/storagi.tgz` need no session or token and return the release's `cli/storagi.tgz` (written by `scripts/deploy.sh`) as `application/gzip` with `Content-Length` and `Cache-Control: no-cache`; 404 when the file is missing (as in development) or isn't a regular file, and 405 for other methods. The Host, Origin and cross-site checks still apply. Nothing else under `/cli/` is served.

The shelf's version is `TAG` from the release's `BUILD_MANIFEST` without its `v`, read at startup; without a manifest there is none. When there is one, every response to a bearer request (including 401 and 403) and the pairing start and poll responses carry `Storagi-Version: <version>`; no other response does. The CLI uses it to warn about a mismatch. The design is in [stage 276](../docs/stages/276-cli-self-update-plan.md).

## Test injection

`createApp(config, {oidc, now, freeBytes, webDir, releaseDir, schedule})` returns `{server, storage, auth, cleanup, close, routes}`. `schedule(task, ms)` runs Cleanup every minute and returns its stop; production uses an unreferenced `setInterval`. Startup recovery and Cleanup live in `src/shelf.ts` (`shelfLifecycle(storage, transfers, locks, prune)` returns `{recover, cleanup, running}`, the last being the Cleanup pass in progress, if any), and every listing, download, deletion, recovery and Cleanup asks one expiry rule, `expired` in `src/storage.ts` (an Item is gone from its deadline on), or its SQL twin there. `test/shelf.test.ts` drives recovery and Cleanup directly with the injected clock. `routes` is the route table in `src/app.ts`: each entry states its method, path, who may call it (public, anonymous pairing, owner or an agent scope) and its body limit, and one dispatcher applies the Host, cross-site, credential, scope and CSRF checks above before any handler runs. `test/routes.test.ts` checks that every route names its access, which routes agents reach, and that every cookie write needs CSRF. Tests use a local synthetic issuer transport with actual generated RSA signatures/JWKS and the real OIDC verifier. They manually carry Secure cookies to isolated HTTP loopback listeners. The factory accepts a synthetic HTTP Config object only in tests; production always calls `loadConfig(process.env)`, which requires HTTPS. There is no test-auth route, environment flag, default login, or production fallback. Web tests may mock these endpoints in a test-only harness; label screenshots from it as mocked. Test artifacts use `os.tmpdir()` (respects `TMPDIR`) and are removed. Tests exercise security, concurrent reservations, protocol validation, duplicate filenames, zero-byte files, ranged/download byte integrity, retention, real socket interruption and restart. The response adapter retains guarded Node delivery for bodyless replies on already-destroyed sockets (the reproduced broken-PATCH regression), and normalizes tus protocol errors to JSON. Tiny fixtures do not prove multi-GB performance, power-loss filesystem durability, real Google registration, Android behavior or remote exposure.
