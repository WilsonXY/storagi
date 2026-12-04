# Custom domain deferred

The owner asked about serving Storagi from a subdomain of their own domain. Funnel only serves `*.ts.net` names, and a DNS alias does not change the HTTPS identity the browser checks, so a real custom origin needs a different front door (Cloudflare publishing, a proxy or Worker in front of Funnel), each with unresolved large-file policy, Host/SNI and $0-cost questions. We deferred adoption and kept the working Funnel address.

## Consequences

- `PUBLIC_ORIGIN`, the Google callback and cookies stay on the `*.ts.net` address.
- A redirect-only bookmark on the owner's domain remains a smaller, separately approvable option; it would not change the app's origin.

## Evidence

[Custom-domain feasibility](../custom-domain-feasibility.md), [stage 37](../stages/37-custom-domain-coordination.md), [stage 38](../stages/38-custom-domain-research.md), [stage 43](../stages/43-service-domain-fallback-review.md) (review).
