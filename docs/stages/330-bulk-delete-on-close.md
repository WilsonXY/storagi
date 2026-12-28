# 330: One request deletes many files, also when the page closes

- Status: completed; reviews are in [stage 331](331-bulk-delete-on-close-reviews.md)
- Started / last updated: 2026-12-23 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 `12923f32-d591-4729-a5a6-d2413b0ee56d`
- Agent/task/thread identifiers: one implementing T3 thread, started by the coordinator; reviews get their own record
- Provider/model/effort: Claude Code, `claude-opus-5-6`; effort unverified
- Workspace/branch and starting commit: `fix/bulk-delete-on-close` at `814cb86`
- Scope and acceptance criteria: [issue #67](https://github.com/WilsonXY/storagi/issues/67). Closing the page inside the grace must delete every pending file, past Chromium's 256 keepalive requests, with the single delete's protection and [ADR 0010](../adr/0010-deferred-delete-flushes-on-page-close.md)'s behaviour unchanged.

## Decisions

- **`POST /api/files/delete` with `{ids}`**, not `DELETE` with a body, which proxies may drop. The route table gives it owner access, so agent tokens are refused and the CSRF and origin checks apply before the handler runs.
- **The answer lists only the ids that failed.** Missing ids count as deleted, as a 404 already did.
- **At most 1,600 ids per request**, 62 KB, inside both the 64 KiB keepalive allowance and the server's body limit. Files beyond that go out as single `DELETE`s, which have no body, until the 256 requests run out.
- **Bulk deletes whose grace ends use the route too.** The coordinator left this open and preferred the smaller change. It is one default argument, and Chromium showed the same loss without it: closing 0.6 s after the grace, at 150 ms latency, left 265 of 300 files. The same 1,600 limit applies. A lone file still uses its own `DELETE`.
- **No Text bulk route.** Text holds at most 100 items, so one file request plus 100 Text deletes stays well under 256. They can only compete when more than about 1,750 files are pending.

## Changes

- `server/src/app.ts`, `server/src/contract.ts`: the route and its answer type.
- `web/src/deferred-delete.ts`: `deleteQueue` takes an optional `removeMany`; `web/src/dashboard.ts` supplies it. Text does not.
- `scripts/acceptance-bulk-delete-browser.test.ts`: new Chromium check, added to CI.
- ADR 0010, `server/README.md`, `web/README.md` and `docs/verification.md`.

## Verification

- Server tests seen failing first (404), except the authorization one, which passed because unknown routes are refused too. It was seen failing with the route opened to `files:write`, as was the route table test.
- Dashboard and queue tests seen failing first, including 300 pending deletes.
- Real Chromium, 300 files, old dashboard: 21 stayed on the shelf after closing. New dashboard: none after reload, close, or close just after the grace, with one request each time. The committed late-close check closes as soon as the first request arrives; the old queue left 272 there.
- Real Chromium, larger closes: 1,600 and 1,700 files all deleted; 1,900 left 45 (256 requests were sent).
- Real Chromium, throwaway script: a page restored from the back/forward cache showed only the one file made to fail, with the error message, and not offline.
- `npm run format:check` passes. `npm run check` on the cloud box passes: comments 8, server 105, web 288, CLI 19, HTTP acceptance 11, deploy 155, type checks and builds. One earlier run stopped when the connection to the box dropped, and one web test timed out once while the box was busy; both passed when rerun.

## Findings and limitations

- Closing the page with more than about 1,850 deletes pending still loses the rest with no error. ADR 0010 records this.
- A failed bulk delete no longer shows the server's own error text for a failed file, only the dashboard's general message.
- Not tried in Firefox, Safari or on a phone, or against the live service.

## Handoff

Independent reviews, then the PR and CI. The owner decides on merging.
