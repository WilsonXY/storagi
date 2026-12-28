# 331: Bulk delete on close, independent reviews

- Status: completed, PASS from both available reviewers
- Started / completed: 2026-12-23 (Asia/Kuala_Lumpur)
- Coordinator thread: as in [stage 330](330-bulk-delete-on-close.md); its implementing thread ran the reviews and writes this record from the reviewers' reports and evidence it checked
- Workspace/branch and reviewed commits: `fix/bulk-delete-on-close`; `f81161a` and `373100d`, both against `814cb86`
- Scope: independent read-only reviews of stage 330 in separate T3 worktrees, authorization in particular

## Reviewers

Models and efforts are as requested and reported by T3 Code; session logs were not checked.

| Commit | Reviewer | Requested | Result |
| --- | --- | --- | --- |
| `f81161a` | Claude | `claude-opus-5-6`, effort high | PASS, 4 suggestions |
| `f81161a` | Antigravity | `gemini-4-neon`, `thought_level: high` | PASS, 3 suggestions |
| any | Codex | `gpt-6.2-sol`, effort high | Unavailable: not offered in T3 Code |
| `373100d` | Claude, fresh session | as above | PASS, 2 suggestions |
| `373100d` | Antigravity, fresh session | as above | PASS, 2 suggestions |

## Authorization

Both reviewers traced `POST /api/files/delete` through the dispatcher and found no bypass by path or method. Requests with no session, a revoked session, an agent token of any scope, a cross-site or wrong origin, or a missing or wrong CSRF token are refused before the handler runs. The session is checked again after the body is read and under each file's lock. The server code did not change between the two commits.

## Findings and responses

| Finding | Severity | Reported by | Response | Accepted by |
| --- | --- | --- | --- | --- |
| Timed bulk deletes past 1,600 files can still be lost; the ADR said otherwise | Suggestion | Claude | ADR corrected in `373100d` | Claude |
| A 404 for the whole request counted as every file being gone | Suggestion | Claude | Fixed in `373100d`; test seen failing first | Both |
| About 1,680 SQLite commits at the body limit | Suggestion | Claude | No change, as the reviewer advised: same total cost as single deletes, owner only | Claude |
| No tests for a partial upload or for signing out partway | Suggestion | Claude | Added in `373100d` | Both |
| Signing out partway answers 200 with failed ids, not 401 | Suggestion | Antigravity | Declined: some files may already be deleted, and the refresh that follows shows sign-in | not sent back |
| The dashboard test service answered the new route with a file listing | Suggestion | Antigravity | Fixed in `373100d` | Antigravity |
| The late-close browser check depended on a fixed wait | Suggestion | Antigravity | Fixed in `373100d` | Antigravity |
| That check's new wait had no limit | Suggestion | Both | Fixed after `373100d`; check passes in Chromium | not sent back |
| A `removeMany` that rejects with something other than an Error would show a poor message | Suggestion | Antigravity | Does not hold: its only caller, `request()`, always rejects with an Error | not sent back |
| This record was missing | Suggestion | Claude | Added | not sent back |

## Repository checks

Each reviewer worktree was clean at its starting commit afterwards and was removed with its branch. Three sibling branches changed on the remote meanwhile; they belong to the parallel threads of the same coordinator.

## Handoff

Push, open the PR and wait for CI. The owner decides on merging.
