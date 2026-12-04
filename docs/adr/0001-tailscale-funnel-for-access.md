# Tailscale Funnel for access from anywhere

The **Owner** needs the shelf from any browser, including on networks where a Tailscale client is not connected, with $0 of extra hosting cost and multi-GB ZIP/MP4 transfers. We serve Storagi over HTTPS through Tailscale Funnel, with private Tailscale access as the accepted fallback if Funnel hits a blocker. Since stage 108 it runs on its own Tailscale node, so other apps' Serve changes on the host cannot replace its mapping.

## Considered options

- **Cloudflare Tunnel (with Access).** Works for authentication, but its public-hostname routes have a 100 MB request-body limit on free plans and service rules about serving video and other large files; chunking does not settle the second point. Not rejected as unsafe, only as a poor fit for this workload. Re-examined in stages 101-102 for throughput, with the same result.
- **Paid public relay (VPS, Pangolin).** Needs a public server and domain; the owner declined recurring cost.
- **Direct home HTTPS.** The host has public IPv6, but inbound reachability, router rules and IPv4 were never established.

## Consequences

- The endpoint is public. Funnel's URL does not authenticate anyone, so Storagi's own owner-only sign-in guards every request ([ADR 0005](0005-owner-only-google-sign-in.md)).
- Funnel allows only `*.ts.net` names, so a custom domain needs a different front door ([ADR 0006](0006-custom-domain-deferred.md)).
- Funnel bandwidth is limited and not configurable; WAN throughput is still unmeasured ([verification](../verification.md)).

## Evidence

[Design record §2 and §6](../design-and-feasibility.md#6-access-alternatives-considered), [stage 31](../stages/31-funnel-rollout.md) (activation), [stage 101](../stages/101-tunnel-investigation.md) and [stage 102](../stages/102-tunnel-limits-research.md) (Cloudflare re-check), [stage 108](../stages/108-dedicated-tailscale-node.md) and [Tailscale node guide](../tailscale-node.md).
