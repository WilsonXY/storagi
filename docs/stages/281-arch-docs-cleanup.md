# 281: Architecture follow-up, docs cleanup

- Status: completed
- Started / completed: 2026-12-05 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `b29321d7-0508-4179-91fb-3ef4ac414560`, plan in [stage 280](280-architecture-plan.md) (row 0)
- Agent/task: delegated implementer, Claude Code session `615f4e60-dd31-4609-8f4b-27636be6bf14`
- Provider/model/effort: Claude `claude-opus-5-5`, effort high, from this session's own log under `"$HOME/.claude/projects/"` (assistant turns record `"model":"claude-opus-5-5"` and `"effort":"high"`)
- Workspace/branch and starting commit: `t3/arch-0-docs` from `main` at `21cf8d9`
- Scope and acceptance criteria: docs only, no code. Remove `docs/pr-draft.md`; make `docs/verification.md` describe what runs without frozen counts; merge `docs/api-agreement.md` into `server/README.md`; add `GLOSSARY.md` and `docs/adr/`; mark the design record as history and move its later decisions into ADRs; update the reading order in `AGENTS.md`; tidy the README; note that the WAN transfer check is done. Every touched relative link must resolve.

## Decisions

- **`docs/api-agreement.md` is deleted, not left as a pointer.** The only Markdown link to it was in the design record section that moved into ADR 0004. Older stage records only name it in plain text. A pointer file would be a second place to look for the contract, which the owner wanted in one home.
- **Removed files are recorded once, in `docs/stages/README.md`,** next to the existing note about the removed implementation log, with `git show 21cf8d9:<path>` for each. Old stage records are untouched; none had a broken link as a result.
- **`server/README.md` is the one HTTP contract.** It now has an "HTTP API" section with shared conventions, then Session and sign-in, Files, Uploads (tus), Settings and retention, Text, Agent access API and CLI package. Every fact from `docs/api-agreement.md` is kept once. Session and retention detail moved under their API sections instead of the lifecycle text.
- **Additions verified against `server/src/app.ts`:** `GET /api/files/<uuid>/preview` (never documented before: image/webp or video/mp4, 404/422/503), `HEAD` on download, 416 for bad ranges, 404/410 for files and uploads, logout's 204, the callback's 401/403/429, and the 1 KiB settings body limit.
- **Dropped from the API agreement, kept in Git history:** the stage-1 process notes (package ownership, "coordinator owns root commands", "service agent may adjust internals") and the initial dashboard checklist. They are not part of the HTTP contract; the README's Features list covers the dashboard.
- **Design record §10:** "Subsequent implementation authorization" stays, because it explains this record's own stopping point and isn't a product decision. The two retention decisions (2026-11-05 and 2026-11-07) moved into [ADR 0004](../adr/0004-shared-adjustable-retention.md) and are replaced by a one-line pointer. The historical sections are unchanged apart from a banner.
- **ADRs:** six, each tied to the docs that show the decision was made: 0001 Tailscale Funnel, 0002 tus, 0003 one process with SQLite, 0004 shared adjustable retention, 0005 owner-only Google sign-in, 0006 custom domain deferred. 0002 records that the design record's tusd candidate became the in-process `@tus/server` at stage 02.
- **Glossary:** the requested terms plus Shelf, Item, Transfer, Hover preview, Expiry, Cleanup, Budget, Enrollment, Release and Stage record. Notable choices: Source avoids "origin", which already means the HTTPS address; Pairing avoids "enrollment", which is the owner `sub` setup; Deferred delete avoids "soft delete", because nothing is kept on the server. "Text shelf" stays allowed because the dashboard uses it.
- **`docs/verification.md`** now lists what `npm run check` runs (package tests for server, web and cli; HTTP acceptance; deploy tests; three type checks; three builds), CI's extra steps and two browser checks, and the optional manual scripts in one table. History is a short list linked to stage records.

## Changes

- Removed `docs/pr-draft.md` and `docs/api-agreement.md`.
- `server/README.md`: merged contract, sections per area, links to ADRs.
- `GLOSSARY.md` (new) and `docs/adr/0001`–`0006` (new).
- `docs/design-and-feasibility.md`: history banner; retention sections replaced by a pointer.
- `docs/verification.md`: rewritten without test counts; numbers no longer run into words.
- `AGENTS.md`: reading order README, GLOSSARY, ADRs, stage record rules; design record as background.
- `README.md`: Text bullet split into a short bullet with sub-bullets and moved after the Inbox bullet; links to the glossary, ADRs and server API; `stage101` spacing fixed.
- `docs/wan-transfer-check.md`: one line saying it was done in stage 42.
- `docs/stages/README.md`: note on the two removed files.

Commit: the single `docs:` commit on `t3/arch-0-docs` that adds this record.

## Verification

- `grep -rn "pr-draft\|api-agreement"` across the repository: the only remaining mentions are plain-text names in stage records 07, 122, 160, 271, 274, 276, 277 and 280, plus the new note in `docs/stages/README.md` and the `git show` pointer in ADR 0003. No Markdown link points to either removed file.
- A small Python link checker (kept outside Git) resolved every relative link and `#anchor` (GitHub heading slugs) in `README.md`, `AGENTS.md`, `GLOSSARY.md`, `server/README.md`, `docs/verification.md`, `docs/design-and-feasibility.md`, `docs/wan-transfer-check.md`, `docs/stages/README.md` and `docs/adr/*.md`: 0 failures. Across all tracked Markdown, the only other failures were the checker misreading `t3-thread://` links, and one broken link that was already there before this stage (`docs/stages/39-user-service.md` → `deploy/storagi-user.service`).
- Facts were checked against `server/src/app.ts`, `server/src/storage.ts`, `server/src/agents.ts`, `server/src/auth.ts`, `web/src/deferred-delete.ts`, `web/src/dashboard.ts`, `web/src/shelf.html`, `cli/package.json`, `package.json`, `.github/workflows/check.yml`, `server/test/preview.test.ts` and the script headers in `scripts/`.
- Grepped the changed files for personal home paths and host usernames: none.
- `gitleaks git --pre-commit --staged --redact .` (Gitleaks 8.30.1, the pinned binary): no leaks found.
- `docs/stages/280-architecture-plan.md` is the coordinator's file and was left uncommitted for the coordinator.
- `npm run format:check` was not run: the worktree has no root `node_modules`, and installing was out of bounds on this low-memory host. Prettier does not format Markdown here, so this stage changes nothing it checks.

## Findings and limitations

- The README Features list and `web/README.md` still describe some behaviour in detail; this stage only split the Text bullet.
- `docs/adr/` has no index file; GitHub's folder view lists the ADRs.
- `AGENTS.md` changed. Under the owner's reviewer routing, agent instruction files count as code, so this PR may need the four-reviewer review rather than the single docs reviewer. That is the coordinator's call.

## Handoff

PR 0 of the stack is ready for review. Later stages that change routes, scopes or the shelf lifecycle (rows 4–6 of stage 280) should update `server/README.md` and, if a term or decision changes, `GLOSSARY.md` or a new ADR.
