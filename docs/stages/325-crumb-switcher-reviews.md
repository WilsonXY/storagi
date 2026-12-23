# 325: Breadcrumb switcher reviews

- Status: completed
- Started / completed: 2026-12-23 (Asia/Kuala_Lumpur)
- Coordinator thread: as in [stage 324](324-crumb-switcher.md); the coordinator wrote this record from the reviewers' reports and made the fixes
- Agent/task/thread identifiers: five delegated T3 review tasks, each in its own worktree: Claude twice, Gemini three times
- Provider/model/effort (requested, not confirmed from session logs): Claude `claude-opus-5-6` high, Antigravity `gemini-4-neon` high. Codex `gpt-6.2-sol` was unavailable and not replaced
- Workspace/branch and reviewed commits: `t3/mobile-feature-switcher`, `ff7f14a`, `f1995ed`, `1fcf1eb`
- Scope and acceptance criteria: read-only review of stage 324; every valid finding is fixed and accepted by a reviewer

## Findings and responses

| Finding | Severity | Reported by | Response | Accepted by |
| --- | --- | --- | --- | --- |
| The phone menu opened by keyboard over the open dropdown; Escape then closed the hidden dropdown first | Blocking (Gemini), suggestion (Claude) | Both | Fixed in `f1995ed` with `focusout`. Gemini showed that missed a tap that never focused the button, as in Safari; fixed in `1fcf1eb` with one `focusin` listener on the document | Both; Gemini in round 3 |
| Tab or `/` moved to the search field with the dropdown still over it | Suggestion | Both | Fixed by the same listener | Both; Gemini in round 3 |
| Widening past 860 px left the hidden dropdown open, so the next Escape did nothing visible | Blocking (Gemini), nit (Claude) | Both | Fixed: a resize past 860 px closes it | Both |
| Closing on every resize could shut the dropdown when an on-screen keyboard closes | Suggestion | Claude, round 2 | Fixed: only above 860 px | Gemini, round 3 |
| No tests for the cases above | Suggestion | Gemini | Tests added, each seen failing first | Gemini, round 3 |
| No unit test for leaving Transfers through the dropdown | Suggestion | Gemini | Declined: same call as leaving Settings, which is tested, and exercised in Chromium at five widths | Gemini, round 2 |

## Verification

On `1fcf1eb`, on the cloud box: every part of `npm run check` passes (8 comment lint, 97 server, 273 web, 19 CLI, 11 acceptance and 155 deploy tests, type checks, builds), as do the Text browser test and the Chromium run described in stage 324.

## Findings and limitations

No finding is open. The reviewers read the code and ran nothing.

## Handoff

Every review worktree checked was clean at its starting commit and the remote's branches were unchanged; the worktrees and their branches are removed. Next: PR and CI.
