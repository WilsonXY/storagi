# One adjustable retention policy for Inbox and Text

The original design fixed retention at 30 days after upload. The owner later asked for an adjustable policy in Settings, and then for that one setting to govern both Inbox files and Text. Storagi has one server-stored **Retention policy** for all devices and both kinds of **Item**, defaulting to 30 days, with choices of 1, 7, 14, 30, 60 or 90 whole days.

## Decision

- Files count from upload completion; Text counts from when it was sent.
- An explicit Settings save re-dates every live item of both kinds from those original timestamps and commits the policy for new items, in one transaction.
- A save that would expire items now must first show the combined permanent-deletion count and get it acknowledged. An insufficient acknowledgement changes neither items nor policy; Cancel or Escape leaves everything unchanged. A growing count needs a fresh confirmation.
- Expired items are never revived. Startup and rollback do not rewrite stored deadlines.
- **Partial uploads** keep their separate 24-hour inactivity rule, and sessions their own lifetime.
- Physical cleanup stays periodic and active downloads can hold quota, so a save does not free space at once.
- There are no per-feature settings and no client-side deletion policy. The single Settings control describes both features, reusing the existing Settings and paste-confirm dialog design.
- Text's conditional refresh must notice changed deadlines, and existing Text cards refresh their expiry without replacing selectable content or focus. The owner's earlier removal of both composer retention sentences stays.

## Consequences

This supersedes the fixed 30-day requirement in the [design record](../design-and-feasibility.md) (§2, Retention and capacity) and the earlier fixed-30-day shared Text decision ([stage 200](../stages/200-shared-shelf-retention.md)), without rewriting their history.

## Evidence

Adjustable file retention, 2026-11-05: [assessment](../stages/170-adjustable-expiry-assessment.md), [reviewed minimal design](../stages/171-adjustable-expiry-proposal-review.md), [implementation](../stages/172-adjustable-expiry-implementation.md). Shared with Text after Text PR #41 merged, 2026-11-07: [integration plan](../stages/232-text-retention-integration-plan.md), [backend](../stages/233-shared-adjustable-text-retention-backend.md), [UI](../stages/234-shared-adjustable-text-retention-ui.md), [review](../stages/235-shared-text-retention-review.md). Contract: [server API: settings and retention](../../server/README.md#settings-and-retention).
