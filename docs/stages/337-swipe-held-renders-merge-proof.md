# 337: Renders during a swipe, merge proof

- Status: completed; independent review PASS
- Started / last updated: 2026-12-28 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `70371e18-84b4-42ad-b487-9efa0da9f879`, which merges
- Agent/task/thread identifiers: one T3 thread owned the stage; the reviewer is listed under Findings
- Provider/model/effort: Claude Code, `claude-opus-5-6` (from the session's own environment); effort unverified
- Workspace/branch and starting commit: `fix/swipe-held-renders` at `33f4e1f`, compared with `main` at `814cb86`
- Scope and acceptance criteria: try to prove [PR #83](https://github.com/WilsonXY/storagi/pull/83) unsafe to merge; fix real defects within its intent; no merge.

## Decisions

- The worst realistic failure is deleting or selecting a file the owner did not choose, so the random checks centre on which `DELETE` requests are sent and what Select all takes.
- The three existing problems in [stage 332](332-swipe-held-renders.md) stay as they are: each behaves the same on `main` and on the branch.

## Changes

- `web/src/dashboard.ts`, `updateRow`: checks a row's delete state, and whether it is being bulk-deleted, before looking its file up. The old order searched the whole file list for every row on each update during a gesture. Behaviour is unchanged.
- Two tests for rules no test covered: rows bulk-deleted while another row slides out, and a restored Text row during the next swipe. The Text `swipe` test helper now sizes the card it swipes.

## Verification

Chromium runs used the real service with a synthetic owner, a paused page clock and a slide held open until released, so machine load could not change results.

- **Original problem.** With one row sliding out, Delete, Cancel and Undo were pressed on other rows, at 390 px with touch and 1440 px with a mouse. On `main`, the Inbox confirm buttons never appeared, and in both lists Undo looked ignored and focus ended on the page body. On the branch all four combinations show the buttons at once and keep focus.
- **Same on both:** Select all then Delete with a filter, a sort, a swipe and a newly arrived file took only the rows on screen; signing out or leaving the page while a swipe was held deleted nothing; leaving after release deleted the swiped file; a hover preview stayed up and closed when the rows changed.
- **Random sequences** in Chromium with a virtual clock (swipes, drag selection, deletes, Undo, bulk delete, refreshes, failed requests, expiry, search, sort, page hide, sign-out). The checks: no `DELETE` the owner did not ask for, none lost, Select all equals the rows on screen, no row moves during a gesture, and the settled list equals a full redraw. Branch: 58 sequences, one mismatch, which `main` shows too and which is an error in the check (it does not know that a bulk batch stays pending until all its requests finish). `main`: 8 of 28 failed, all in Select all; one is that same error, the rest are rows on screen missed, or rows no longer selectable still ticked, during a gesture. Earlier versions of the check had other errors of its own and were corrected.
- **1,000 rows:** an update during a gesture took 145 ms (median, loaded machine) before the change above and 0.4 to 2.8 ms after. Select all, ticking a row and drag selection showed no clear difference from `main`.
- **The tests can fail:** five of the PR's new tests fail on the old code. Twelve deliberate breaks were tried one at a time; ten were caught, and the two new tests catch the others.
- `format:check` and every part of `check`, run separately: comments, web 294, server 97, CLI 19, acceptance 11, deploy 155, type checks and builds pass. A first web run on an overloaded machine had two 20-second timeouts, in the shared refresh test and the font build test; both passed in the later full run.

## Findings and limitations

Independent read-only review of `6155cad` by Antigravity, `gemini-4-neon`, `thought_level: high` (as requested; session logs not checked), in its own worktree: PASS, nothing blocking. It ran the two dashboard test files, type check, format and comment checks, and did not repeat the browser runs or timings.

| Finding | Severity | Response |
| --- | --- | --- |
| Bulk-deleted rows still searched the file list on each update during a gesture | Suggestion | Fixed in the commit after `6155cad`; the random sequences and both test files were run again on it |
| This record named no reviewer | Suggestion | Added |
| The three existing problems of stage 332 | Existing | Confirmed the same on `main`; not changed |
| Select all's own box can stay stale until the swipe settles | Existing | Already answered in [stage 333](333-swipe-held-renders-reviews.md); clicking it acts on the real state |

- All three existing problems in stage 332 were reproduced on `main` and are no worse on the branch. The drag selection one reported "3 copies deleted" for two files and deleted nothing else.
- Not tried on a physical phone or in Safari.

## Handoff

The coordinator merges, and may ask for a re-check on a newer `main`.
