# Major dependency updates are planned tasks, not weekly PRs

Dependabot (`.github/dependabot.yml`) opens weekly PRs for minor and patch npm updates but ignores major versions. A major update can change behaviour this one-person project has to re-verify by hand on the host, so it is planned as its own task. The same rule keeps `@types/node` on the deployed Node major (22). Security updates are not affected by the ignore rule.

## Evidence

The comment audit (stage 297) moved this policy here from a comment in `.github/dependabot.yml`.
