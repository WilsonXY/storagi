# Startup errors print configuration messages, which never contain configured values

When the server fails to start, `server/src/main.ts` prints the error message verbatim only if it starts with one of `loadConfig`'s prefixes (`Missing `, `Invalid `, `PUBLIC_ORIGIN `, `DATA_DIR `, `OWNER_GOOGLE_SUB `); anything else becomes a generic message. That makes a rule for `server/src/config.ts`: a message with one of those prefixes never includes a configured value, because the values include the Google client secret. The messages `loadConfig` writes name the setting and the problem; the one it does not write, the `Invalid URL` error from parsing `PUBLIC_ORIGIN`, names neither but leaks nothing. The owner gets an actionable message in the journal, and a misconfigured secret never reaches it.

## Evidence

The comment audit (stage 296) moved this invariant here from a comment in `server/src/main.ts`. [ADR 0008](0008-root-deploy-helper-distrusts-its-caller.md) relies on the same messages when the deploy helper runs the config check.
