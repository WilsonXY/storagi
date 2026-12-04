# 280: Architecture review follow-up, plan

- Status: in progress
- Started: 2026-12-05 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `b29321d7-0508-4179-91fb-3ef4ac414560`
- Provider/model/effort: coordinator Claude `claude-opus-5-5`, effort high (from the T3 orchestrator's inherited settings)
- Workspace/branch and starting commit: `t3/arch-0-docs` from `main` at `21cf8d9`
- Scope: act on the 2026-12-05 architecture review (docs drift plus seven deepening candidates) as a stack of pull requests that each keep behaviour unchanged.

## Decisions

The owner asked for stacked PRs that they will review together later, and asked the coordinator to choose the interface defaults instead of walking through them one question at a time. The owner chose to add a glossary and ADRs, and to keep the HTTP contract in `server/README.md`.

Every PR keeps user-visible behaviour unchanged. Existing tests stay green; tests are rewritten against a new interface only where the old one disappears.

| Order | Branch                       | Work                                                                                                                                                                                                                                                                                                                       |
| ----- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0     | `t3/arch-0-docs`             | Docs: drop `docs/pr-draft.md`; make `docs/verification.md` describe what runs instead of frozen counts; merge `docs/api-agreement.md` into `server/README.md`; add `GLOSSARY.md` and `docs/adr/`; move the "Subsequent decision" sections of the design record into ADRs and mark the record as history; tidy the README. |
| 1     | `t3/arch-1-web-client`       | One web request module that owns CSRF, 401/403 lock, offline, 304 and 404/410 handling, used by the dashboard, Text, Agents, preview, download and the tus hooks.                                                                                                                                                           |
| 2     | `t3/arch-2-deferred-delete`  | Deferred delete owns the per-item Confirm → Deleted/Undo → Deleting state for Inbox and Text; `rowGestures` takes an options object so Text no longer passes selection placeholders.                                                                                                                                       |
| 3     | `t3/arch-3-dashboard-split`  | Retention setting and Hover preview move out of `dashboard.ts` into their own modules.                                                                                                                                                                                                                                     |
| 4     | `t3/arch-4-route-table`      | `server/src/app.ts` routes become one table that states owner or agent scope per route; one dispatcher applies the auth, CSRF and scope checks.                                                                                                                                                                            |
| 5     | `t3/arch-5-shelf-lifecycle`  | One expiry rule and one sweep/recovery module on the server, with the timer passed in.                                                                                                                                                                                                                                     |
| 6     | `t3/arch-6-shared-contract`  | Shared response types and constants (scopes, preview kinds, retention choices) and retiring the hand-written mock server where the real one can serve.                                                                                                                                                                     |

Interface defaults chosen by the coordinator:

1. **Web request module.** Takes `fetch`, the CSRF token getter and two callbacks (`onLocked`, `onOffline`), the way the dashboard already wires `locked()` and `setOffline()`. Failed calls keep throwing errors with `status`, so callers barely change. Callers pass the friendly not-found message and whether 304 is allowed, instead of the module checking paths. `tus-js-client` keeps its own HTTP calls and asks the module for headers and for the "is this offline?" rule. No per-endpoint typed methods yet; the shared contract (PR 6) brings the types. Any status that today means offline in one place and not in another is kept as it is unless the server can never send it there.
2. **Deferred delete.** One queue per list: `queue(ids)`, `undo(id)`, `has(id)`, `flush()`, `destroy()`, with the clock passed in. Inbox and Text supply `remove(ids)` and `render(id, state)`. 404/410 counts as done inside the module.
3. **Dashboard split.** `createRetentionSetting` and `createHoverPreview` each receive only what they read; Hover preview fetches through the web request module.
4. **Route table.** Entries state method, path pattern, who may call (public, owner, or an agent scope) and the body limit. Owner-only stays the default: a route that names no access is rejected. A table test asserts that every cookie-authenticated write requires CSRF and lists exactly which routes agents reach.
5. **Shelf lifecycle.** One expiry predicate shared by listing, download, recovery and cleanup; `sweep()` and `recover()` callable directly from tests; `createApp` takes the interval timer instead of creating it. Making `storage.db` private is left for later unless it falls out naturally.
6. **Shared contract.** Placement must keep the CLI tarball installable and each package's build layout unchanged; the implementer records the choice.

## Process

Each PR gets its own implementation stage by a distinct delegated agent, then the owner's reviewer routing (four reviewers for code, one for docs), recorded by the coordinator in a review stage record. PRs target the branch below them. Nothing is merged, tagged or deployed.

## Handoff

Implementation and review stage records follow from 281.
