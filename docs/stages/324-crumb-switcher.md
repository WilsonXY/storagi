# 324: Switch Inbox and Text from the breadcrumb

- Status: completed
- Started / last updated / completed: 2026-12-23 (Asia/Kuala_Lumpur)
- Coordinator thread: the T3 thread that owns branch `t3/mobile-feature-switcher`
- Agent/task/thread identifiers: the coordinator implemented this single stage itself; independent reviewers are in [stage 325](325-crumb-switcher-reviews.md)
- Provider/model/effort: Claude Code, `claude-opus-5-6` (from its environment); effort unverified
- Workspace/branch and starting commit: `t3/mobile-feature-switcher` at `ff36200`
- Scope and acceptance criteria: the owner asked that, on mobile, the page title in the header opens a dropdown for switching to another feature (Text today), without Settings, like the repository name in GitHub's header.

## Decisions

- **Where it shows.** At 860 px and narrower, where the sidebar is hidden. Wider screens keep the plain title.
- **Inbox and Text only.** The title still opens the menu in Settings and Transfers, as a way back; nothing is marked current there.
- **A button that shows and hides two links**, not an ARIA menu, so Tab and Enter work with no arrow-key code. The links use the existing `data-tab` handling. The heading stays a heading: the button beside it covers it with a transparent area, so the whole title is the target.
- **Header gaps are smaller at 640 px and narrower**, to make room for the arrow. Without this, Transfers scrolled sideways at 390 px.

## Changes

- `web/src/shelf.html`, `web/src/style.css`, `web/src/dashboard.ts`: the button, the menu, and closing it on a choice, an outside press, Escape, focus landing elsewhere, or a window too wide for it. Escape closes only the menu, so selected files stay selected.
- `web/tests/dashboard.test.ts`, `scripts/acceptance-text-browser.test.ts`: tests. `README.md`: one sentence.

## Verification

Run through `remote-run.sh` on the cloud box:

- The three new dashboard tests failed before their change and pass after it.
- `npm run check`: exit 0.
- Chromium on the local demo at 320, 360, 390, 728 and 860 px: the title opens the menu; choosing, pressing outside, Escape and the keyboard work; no page errors. At 861 and 1440 px the button is absent.
- Header width compared with the old layout at 320, 360 and 390 px: never wider.
- After merging `main` at `40d39ed` ([menu drag](324-menu-drag.md), one conflict in `web/src/dashboard.ts`, both sides kept), on the cloud box: comments 8, web 282, server 97, CLI 19, HTTP acceptance 11, deploy 155, type checks and builds pass. The Text browser test failed once and then passed five times: its wait for the pond at line 335, older than either branch, is a string that the page's security policy refuses to evaluate again when the pond is not painted at the first look. In Chromium with touch input at 390 px, dragging the phone menu open from the title, an option or the page closes the breadcrumb menu, and a short drag leaves the title working.

## Findings and limitations

- The search field covered the menu's first option. jsdom cannot see that, so the browser test that CI runs now taps both options; it failed without the fix.
- Already there before this change: the header is wider than the screen at 320 px, and in Transfers at 360 px.
- Not tried on a physical phone or in Safari or Firefox.

## Handoff

Independent review, then PR and CI. The owner decides on merging.
