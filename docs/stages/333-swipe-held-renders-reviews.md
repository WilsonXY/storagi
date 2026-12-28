# 333: Renders during a swipe, independent reviews

- Status: completed, PASS from both available reviewers
- Started / completed: 2026-12-23 (Asia/Kuala_Lumpur)
- Coordinator thread: as in [stage 332](332-swipe-held-renders.md); its thread writes this record from the reviewers' reports and evidence it checked
- Workspace/branch and reviewed commits: `fix/swipe-held-renders`; `7e66412` and `7b180f8`, both against `814cb86`
- Scope: independent read-only reviews of stage 332 in separate T3 worktrees

## Reviewers

Models and efforts are as requested and reported by T3 Code; session logs were not checked.

| Commit | Reviewer | Requested | Result |
| --- | --- | --- | --- |
| `7e66412` | Claude | `claude-opus-5-6`, effort high | PASS, suggestions |
| `7e66412` | Antigravity | `gemini-4-neon`, `thought_level: high` | FAIL, 2 blocking |
| any | Codex | `gpt-6.2-sol`, effort high | Unavailable: not offered in T3 Code |
| `7b180f8` | Claude, fresh session | as above | PASS, 3 suggestions |
| `7b180f8` | Antigravity, fresh session | as above | PASS, 2 suggestions |

## Findings and responses

| Finding | Severity | Reported by | Response | Accepted by |
| --- | --- | --- | --- | --- |
| Closing the shelf during a drag selection redrew the list after teardown | Blocking (Antigravity), suggestion (Claude) | Both | Fixed in `7b180f8`; test seen failing first | Both |
| A row whose delete finished, or that a refresh removed, could be selected again while another row was still swiping | Blocking | Antigravity | Fixed in `7b180f8`; test seen failing first | Both |
| Confirming a delete on a ticked row mid-swipe left it ticked | Suggestion | Both | Fixed in `7b180f8`; test seen failing first | Both |
| Tests missing for a refresh or teardown during a drag selection and for an Inbox delete finishing mid-swipe | Suggestion | Both | Added in `7b180f8`; a refresh while a swipe is held is checked in Chromium only | Both |
| ADR 0014 still described the old rule | Suggestion | Both | Updated in `7b180f8` | Both |
| Older tests clean up the animation stub twice | Suggestion | Claude | Declined: harmless, and unrelated tests would change | Claude |
| Text focus is lost if the first card's delete finishes while another row is swiped | Existing | Claude | Reported in stage 332, not changed | Claude |
| A drag selection can add back a row that left the shelf | Existing, suggestion | Claude | Reported in stage 332, not changed | not sent back |
| The rule in stage 332 left out rows due to disappear | Suggestion | Claude | Text corrected | not sent back |
| Select all's own box stays half-ticked until the swipe settles when the only ticked row is deleted meanwhile | Suggestion | Antigravity | Declined: at most a third of a second, corrects itself, and `814cb86` did the same | not sent back |
| Stage 332 did not name its commits | Suggestion | Antigravity | Added | not sent back |

## Repository checks

Each reviewer worktree was clean at its starting commit afterwards and was removed with its branch. One remote branch, `fix/server-preview-cap-and-test-timing`, appeared during the reviews; it belongs to another thread.

## Handoff

Push, open the PR and wait for CI. The owner decides on merging.
