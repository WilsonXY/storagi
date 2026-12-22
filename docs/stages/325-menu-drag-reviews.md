# 325: Menu drag, independent reviews

- Status: completed, PASS from both available reviewers
- Started / completed: 2026-12-23 (Asia/Kuala_Lumpur)
- Coordinator thread: as in [stage 324](324-menu-drag.md); it writes this record from the reviewers' reports and evidence it checked
- Workspace/branch and reviewed commits: `t3/mobile-swipe-side-panel`; `8cba471`, `5bcdfb9`, `f521458` and `cf7ee5d`, all against `ff36200`
- Scope: independent read-only reviews of stage 324 in separate T3 worktrees

## Reviewers

Models and efforts are as requested and reported by T3 Code; session logs were not checked.

| Commit | Reviewer | Requested | Result |
| --- | --- | --- | --- |
| `8cba471` | Claude | `claude-opus-5-6`, effort high | FAIL, 3 blocking |
| `8cba471` | Antigravity | `gemini-4-neon`, `thought_level: high` | FAIL, 4 blocking |
| any | Codex | `gpt-6.2-sol`, effort high | Unavailable: not offered in T3 Code |
| `5bcdfb9` | Claude, fresh session | as above | PASS, suggestions |
| `f521458` | Claude, fresh session | as above | PASS, suggestions |
| `f521458` | Antigravity, fresh session | as above | FAIL, 1 blocking |
| `cf7ee5d` | Antigravity, fresh session | as above | PASS, 2 suggestions |

## Findings and responses

| Finding | Severity | Reported by | Response | Accepted by |
| --- | --- | --- | --- | --- |
| Tapping the menu button during a snap back wrote "nullnull" into the menu | Blocking | Both | Fixed in `5bcdfb9`; test seen failing first | Both |
| Selecting text could open the menu | Blocking | Claude; suggestion from Antigravity | Fixed in `5bcdfb9`; test seen failing first | Both |
| A second finger could start a drag | Blocking | Both | Fixed in `5bcdfb9`; test seen failing first | Both |
| Safari may take the touch before `touchmove` is cancelled | Blocking | Antigravity | Fixed in `f521458` with `touch-action` | Both |
| A re-render could remove the touched row mid-drag | Blocking (Antigravity), suggestion (Claude) | Both | Pointer capture in `5bcdfb9`, `touch-action` in `f521458`; checked in Chromium | Both |
| A click after the drag could follow a link or tick a checkbox | Blocking | Antigravity | Does not hold in Chromium: a drag out and back follows nothing | Antigravity |
| Closing the menu by Escape mid-drag leaves a stale position | Blocking | Antigravity | Does not hold: the next open clears it | Antigravity |
| A page already zoomed at load could not pan sideways | Blocking (Antigravity), suggestion (Claude) | Both | Fixed in `cf7ee5d`; test seen failing first | Antigravity |
| Checkbox drags stopped selecting on wide touch screens | Suggestion | Both | Fixed in `5bcdfb9`; test seen failing first | Both |
| Old selected text blocked closing | Suggestion | Claude | Fixed in `f521458`; test seen failing first | Claude |
| The retention list did not open the menu | Suggestion | Claude | Fixed in `cf7ee5d`; seen failing in Chromium first | Antigravity |
| Keep the `touchmove` listener for drags that curve | Suggestion | Claude | Declined: curving drags hold in Chromium without it | not sent back |
| Focus is not placed after a drag close | Suggestion | Claude | Declined: it draws the keyboard focus ring after a swipe | Claude |
| A flick that reverses within 300 ms still counts | Suggestion | Antigravity | Declined: preference | Antigravity |
| The 13 px search field may make iPhones zoom in, which pauses the drag | Suggestion | Claude | Reported to the owner: unconfirmed, and the fix changes the field's look | not sent back |
| The zoom test covers zooming out but not in, and the browser check no longer prints the position it saw | Suggestion | Antigravity | Declined: one handler serves both directions, and the message still names where the drag began | not sent back |

## Repository checks

Each reviewer worktree was clean at its starting commit afterwards and was removed with its branch. One remote branch, `t3/mobile-feature-switcher`, appeared during the reviews; it belongs to PR #80 from another thread.

## Handoff

Push, open the PR and wait for CI. The owner decides on merging.
