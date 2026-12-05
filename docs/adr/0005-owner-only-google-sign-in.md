# Owner-only Google sign-in

Storagi is for one person, and its endpoint is public ([ADR 0001](0001-tailscale-funnel-for-access.md)). Sign-in is Google only, with basic identity scopes, and the server accepts exactly one Google account: the **Owner**, bound by Google's permanent account ID (`sub`) set explicitly in configuration through a separate enrollment tool. There is no password login, open registration or first-visitor ownership, and the server checks authorization on every file and Text operation, including direct file URLs.

## Considered options

- **A separate Storagi password.** The initial recommendation; the owner rejected it and accepted Google-only sign-in (Q15 of the design interview).
- **Google's test-user allowlist as the gate.** Not enough: Google's documentation says basic identity scopes can let users outside a Testing app's allowlist authenticate, so Storagi enforces its own owner check.

## Consequences

- Without real OAuth credentials and the owner's `sub`, the service refuses to start; nothing falls back open.
- New sign-ins need Google to be reachable, even over private Tailscale.
- AI agents do not sign in with Google; the owner grants them scoped tokens through **Pairing** ([stage 270](../stages/270-agent-access-plan.md)).

## Evidence

[Design record §2 (Authentication and authorization) and §7](../design-and-feasibility.md#7-google-login-findings), [stage 26](../stages/26-google-owner-setup.md) (real owner enrollment), [stage 31](../stages/31-funnel-rollout.md) (owner login and rejection of another account confirmed), [setup](../setup.md).
