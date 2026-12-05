# Storagi agent instructions

Follow the owner's global profile at `$HOME/.codex/AGENTS.md`.

Before working, read [README.md](README.md), [GLOSSARY.md](GLOSSARY.md), the decisions in [docs/adr](docs/adr/) and the [stage record rules](docs/stages/README.md). The [design record](docs/design-and-feasibility.md) is background: the original October 2026 design, kept as history.

## Project workflow

- Use distinct delegated agents for meaningful stages.
- Follow the stage record rules and template, including coordination, reviews and failures. The coordinator writes read-only review records. Delegate prompts must name the stage record, scope and acceptance checks.

- Write no code comments; `npm run lint:comments` enforces it. Put the reason for a non-obvious decision in an ADR, a test or the code itself. Use `/delete-comment` to remove the remaining ones.

## Boundaries

- Work within this repository; preserve sibling projects, unrelated host services, private files, network mappings and power settings.
- Bind development servers to loopback. Deployment or exposure, including Funnel, requires explicit owner approval.
- Keep Google owner authorization fail-closed. Record missing real OAuth setup instead of inventing credentials or weakening authentication.
- Public files, PR text and proof must use repository-relative paths, quoted `$HOME` paths or portable examples. Never publish personal home paths, host usernames, credentials or private contents; keep literal local evidence outside Git.
