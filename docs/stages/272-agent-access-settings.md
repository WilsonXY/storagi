# 272: Agent access Settings card

- Status: completed (uncommitted; the coordinator commits)
- Started / last updated / completed: 2026-12-04 / 2026-12-04 / 2026-12-04 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `6384d821-0c9e-4e30-b5f2-e3076c8a5794`
- Agent/task/thread identifiers: delegated web agent, Claude Code subagent `a547a3d1cf181f135`
- Provider/model/effort: Anthropic / `claude-opus-5-5` (from this agent's own Claude Code session log) / effort unverified
- Workspace/branch and starting commit: `t3/agentic-task-interface`, `41b78ee`, shared with the stage 271 server agent; this stage touched only `web/` and this record
- Scope and acceptance criteria: the Settings "Agents" card from the plan in [270](270-agent-access-plan.md) ("Owner decisions" and the owner-session endpoints), reusing the existing card, retention tick, confirm box and status line; web tests for expand/collapse, the tick, lookup → confirm → Approve → list refresh, Cancel, 404/409 messages and Disconnect; UI proof at 1280px and 390px.

## Decisions

- **New module `web/src/agents.ts`**, shaped like `text-shelf.ts` (own listeners, `destroy`), wired in from `dashboard.ts` through the existing `request()` helper. Mutations get the `X-CSRF-Token` header and same-origin credentials exactly like the retention save.
- **Shared CSS instead of copies**: the `#retention-save` rules became `.save-tick` and the `#retention-confirm` rules became `.set-confirm`. Both the retention and agent elements use them; the keyframes were renamed `tick-saved*`.
- **Connect an agent** uses the retention trigger's look (`btn retention-trigger`). When the card is open it keeps `aria-expanded="true"` at 45% opacity, the same fade the disabled tick uses. It is never `disabled`, so pressing it again collapses the card. Escape inside the card also collapses it, and focus returns to the button.
- **Code input**: plausible means exactly 8 letters from the contract alphabet after uppercasing and dropping everything else, so `bcdf-ghjk` and `BCDF GHJK` both pass. The CLI's code is sent normalised (`BCDFGHJK`).
- **Confirm box**: a second `<dialog class="confirm-pop paste-confirm set-confirm">`. In the current code the retention confirm opens as a centred modal (`showModal()`), not positioned against the tick, so "anchored the same way" was read as the same modal with focus returning to the tick on Cancel. Title: `“name” wants to list, download and upload files, and read and send text.`, built from the scopes. Note: "It can't delete anything or change settings. You can disconnect it here at any time." Agent names are always set with `textContent`.
- **Approve** follows the retention apply flow: close the box, show the spinner on the tick, then flash the green `is-saved` cue. The card collapses when the 900 ms flash ends, so the flash is visible. The Connected list reloads and opens straight away, and focus moves to Connect an agent.
- **Errors** go to a muted `role=status` line under the description, like `#retention-status`. 404 shows "That code is wrong or has expired. Check it, or get a new code from the agent.", 409 on approve shows "20 agents are already connected. Disconnect one, then try again.", and a network failure shows "Couldn't reach the host. Check your connection and try again." Typing clears the line. A 404 from Disconnect quietly refreshes the list, because the agent is already gone.
- **Relative time**: there was no existing "… ago" helper (only `relDay`, `clock` and the text shelf's "…m left"), so `ago()` was added to `formatting.ts`: `just now`, `N min ago`, `N hour(s) ago`, `N day(s) ago`.
- **Divider**: an `<hr class="set-divider">` whose line spans the whole main column, as in the owner's Settings sketch, using the top bar's `--rule` colour. To do this, `.body` is `position: relative` in the Settings view only. In that view nothing else in `.body` depends on a positioned ancestor (the hover preview is `fixed`).
- The dashboard's global keydown guard now returns while any `dialog[open]` is in the shelf. Before, it listed the paste and retention dialogs by name. This also covers the new box.
- Entering Settings collapses the card and closes the list, as retention resets its draft there.

## Changes

- `web/src/agents.ts` (new): card logic, `normalizeCode`, `access` (scopes in plain words).
- `web/src/shelf.html`: divider, Agents card (status line, Connect button, code form with the shared tick, Connected toggle), the attached list panel with an empty state, and the `#agent-confirm` dialog. The retention tick and confirm also get the shared classes.
- `web/src/style.css`: `.save-tick` and `.set-confirm` (moved, not duplicated), the divider, card footer layout (row-reverse wrap: toggle bottom-left, code form bottom-right; on a phone the form goes full width above the toggle), the list panel hanging from the card, and the greyed Connect state.
- `web/src/dashboard.ts`: creates and destroys the module, resets it on entering Settings, and uses the generic open-dialog keyboard guard.
- `web/src/formatting.ts`: `ago()`.
- `web/tests/agents.test.ts` (new, 7 tests) and `web/tests/vite.mock.config.ts` (synthetic `GET /api/agents`, `DELETE /api/agents/:id`, and lookup and approve that accept only `BCDF-GHJK`).
- No commits; the coordinator commits.

## Verification

- `npm ci --ignore-scripts` at the repo root (Prettier only), then `npx prettier --write` and `npx prettier --check` on every changed web file: clean.
- `remote-run.sh npm ci --prefix web`: ok.
- `remote-run.sh npx --prefix web vitest run --root web tests/agents.test.ts`: 7/7 passed.
- Final `remote-run.sh` of `npm test --prefix web`: 16 files, 206 tests passed (existing retention, dashboard and text tests included). `npm run typecheck --prefix web`: exit 0. `npm run build --prefix web`: exit 0.
- The tests cover: expand and collapse by the button and by Escape, with `aria-expanded` and focus; the tick staying disabled for 7 or 9 letters and blocking a direct submit; normalised code, CSRF header, busy spinner, confirm title and focus, Approve CSRF, `is-saved` flash, list refresh (`desk Codex · never used`, `laptop Claude · last used 2 min ago`) and collapse after 900 ms; Cancel and the dialog `cancel` (Escape) event; 404, 409, approve-404 and network messages; the list empty state and Disconnect with CSRF and focus; agent names rendered as text; `access()` and `ago()`.
- UI proof: the mock preview (`npm run test:preview --prefix web`, 127.0.0.1:5174), driven by a Playwright (`playwright-core` 1.58) script kept outside the repository, using the locally installed Playwright Chromium build. Screenshots are in `artifacts/agent-settings/` (git-ignored): `1-collapsed`, `2-connected-list`, `3-code-entry`, `4-confirm` and `5-approved-list`, each at `-1280.png` and `-390.png`. Neither width had horizontal page overflow or console errors, and the card had collapsed after Approve. The preview server was stopped afterwards.

## Findings and limitations

- Tested only against mocked endpoints; the real stage 271 server was not exercised. `scopes` was first accepted as an array or a space-separated string; the review fixes below narrowed it to an array.
- The relative time is computed when the list renders and does not tick while the list stays open.
- Disconnect acts at once, without a confirm, as briefed. An agent can pair again with a new code.
- Deviation from the sketch: the expanded sketch shows no Connected toggle, but here it stays at the bottom left, on the same line as the code box.

## Review fixes (2026-12-04)

The coordinator committed this stage with owner-requested polish at `e993598`: the confirm box shows the requested access as a ✓/✕ permissions table (`access()` returns its rows), the Connected list joins the card at the card's width, the description is shorter, and list rows read `name · 2 min ago`. The coordinator's review then asked for these fixes, which are uncommitted for the coordinator:

- After Approve there is still one list refresh. The server now creates the agent row at approval, so that refresh already lists it. The 900 ms collapse timer no longer clears the status line, so a failed refresh stays visible. It moves focus to Connect an agent only when focus would disappear with the code form; if the owner has already moved it, for example into the Connected list, focus stays there.
- `access()` and the permissions table take `scopes: string[]` only. The test and preview mocks return arrays, and approve inserts the agent, as the real server does.
- New test: after Approve, a failed list refresh keeps its message through the collapse, and focus moved into the list stays there. With the old timer this test fails; with the fix it passes.
- Verification: Prettier on the changed files. Through `remote-run.sh`: `npm test --prefix web` passed 16 files and 207 tests (8 in `agents.test.ts`), and `npm run typecheck --prefix web` and `npm run build --prefix web` exited 0.

## Handoff

The coordinator receives the uncommitted `web/` changes and this record. Integration should check the card against the real stage 271 endpoints, mainly the `scopes` shape and the 404 and 409 bodies, and then run the independent reviews.
