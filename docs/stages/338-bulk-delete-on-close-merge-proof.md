# 338: One request deletes many files, merge proof for PR #85

- Status: completed; independent review PASS
- Started / last updated: 2026-12-28 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `70371e18-84b4-42ad-b487-9efa0da9f879`, which merges
- Agent/task/thread identifiers: one T3 thread owned the stage; the reviewer is listed under Findings
- Provider/model/effort: Claude Code, `claude-opus-5-6` (from the session's own environment); effort unverified
- Workspace/branch and starting commit: `fix/bulk-delete-on-close` at `f847342`, compared with `main` at `3cd9beb`; later merged with `main` at `b6fc1f0`
- Scope and acceptance criteria: try to prove [PR #85](https://github.com/WilsonXY/storagi/pull/85) unsafe to merge; fix real defects within its intent; independent review; no merge.

## Decisions

- **The server deletes six listed files at a time.** All at once, one at a time, and six were tried on real files. All at once stopped the server from answering anything else; six is what a browser's own connection limit allowed before this PR, and one file with a busy lock does not hold up the rest.
- **The request sent when the grace ends stays without `keepalive`.** A page closed right after it was sent lost nothing with or without it.

## Changes

- `server/src/app.ts`, `deleteFiles`: six workers share the list instead of starting every delete together.
- `web/src/dashboard.ts`, `removeMany`: an answer without a list of failed ids is a failure with the dashboard's usual message. The files were kept before too, but the message was a raw JavaScript error.
- Tests: other requests are answered during a large bulk delete (failed first), a malformed answer keeps every copy (failed first), and a flush leaves out deletes already under way (no test covered it).
- `server/README.md`: the limit of six.

## Verification

Real Chromium against the real service with synthetic files, on the owner's shared remote 4-core box.

| 300 files, page closed | `main`: files left | Branch: files left |
| --- | --- | --- |
| During the grace | 30 | 0 |
| Just after it, 150 ms latency | 284 | 0 |

Server under load, while another process kept asking for the session:

| Deletes | All at once (before) | Six (now) | One at a time |
| --- | --- | --- | --- |
| 1,600 files of 64 KiB: longest wait for another request | 0.8 to 4.3 s | 0.3 s | 0.1 s |
| 600 files, 5 ms added to each database write: longest wait | 20.7 s | 0.2 s | 0.1 s |
| 600 files, 5 ms added: total time | 21 s | 10 s | 13 s |

Memory rose by at most 32 MB. The box was shared, so total times vary between runs.

- **Undo:** 4,000 random sequences of deletes, Undo, page close and timers against the queue, with failed answers mixed in: no undone id was ever sent and no pending one was lost. In Chromium, Undo from 3.7 to 3.95 s followed by a page close kept all files; from 4.0 s the files were gone and Undo no longer brought rows back. Undo of a bulk batch with a single delete pending, and the reverse, kept exactly the undone files.
- **The whole request fails:** 401, 403 and a really revoked session show sign-in; 404, 413, 500, 502, 507, a page of HTML, an empty object and no connection bring every row back with a message. Offline shows until the refresh that follows succeeds. A lost answer to a delete that worked shows the true, empty list.
- **Partly failed:** exactly the failed rows stay, with the general message; also in two tabs deleting the same files, and after a restore from the back/forward cache.
- **With #83:** a filter with Select all, and a refresh with new and removed files during a held swipe followed by Select all and closing, took only the rows on screen. A swipe released just before a bulk delete and a close was deleted once.
- **Limits:** 1,600 files with 100 pending Text deletes: the file request was accepted and all files went.
- **Busy locks:** with one or eight listed files being uploaded, the uploads were stopped and everything was deleted, within 3 and 8 s.
- **The tests can fail:** against `main`'s code eleven dashboard and queue tests and eight server tests fail. Fifteen deliberate breaks were tried, among them Undo after sending, agent access, no session re-check, no id check and ignored failures. Fourteen were caught; the new flush test catches the last.
- **The new CI step** passed ten of ten runs, six quiet and four with two busy loops beside it. It takes about 9 s in CI and 13 to 30 s on the shared box.
- **On top of `main` at `b6fc1f0`:** format, comments, secret history, server 109, web 302, CLI 19, HTTP acceptance 11, deploy 155, type checks, builds and the three Chromium checks pass. One earlier web run on a busy box failed `failed logout (network)` in `session-resume.test.ts`, which this PR does not touch; it passed alone and in the full run.

## Findings and limitations

Independent read-only review of `396936a` by Antigravity, `gemini-4-neon`, `thought_level: high` (as requested; session logs not checked), in its own worktree: PASS, nothing blocking. It ran the focused server and web tests, both type checks, format and comment checks, and did not run the browser checks.

| Finding | Severity | Response |
| --- | --- | --- |
| After a sign-out partway, the workers still lock and check each remaining file; a listed upload in progress would be stopped although it is not deleted | Suggestion | Declined: the single `DELETE` locks before checking too, the dashboard never lists unfinished uploads, and nothing is deleted |
| Looking up each id in the list of failed ids is quadratic | Suggestion | Declined: at most 1,600 ids, and only when all of them fail |
| The sign-out test depends on the order in which two locks are taken | Suggestion | Declined: it is stable now, and a change to that order would fail the test visibly |

- A page whose main thread is stuck when it closes sends nothing, because the browser stops it before `pagehide` runs. This is the same on `main`.
- Closing with many separate Text deletes pending can lose some: each one redraws the list before it is sent, and Chromium stops the page. 14 to 17 of 100 were sent. The Text code is unchanged by this PR.
- Closing the page while a large request is still leaving over a slow connection could lose it. Chromium's throttling did not reproduce this, so it is not verified either way.
- More than about 1,850 pending files on close are still not all sent ([ADR 0010](../adr/0010-deferred-delete-flushes-on-page-close.md)).
- Not tried in Firefox, Safari or on a phone, or against the live service.

## Handoff

The coordinator merges, and may ask for a re-check on a newer `main`. Undo by reverting the merge commit; nothing stored changes format. Files already deleted stay deleted.
