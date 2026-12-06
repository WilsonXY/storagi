---
name: delete-comment
description: Audit code comments in Storagi and remove them. Each comment is sorted as Tautology, Stale, Excuse or Decision Record; it is deleted, filed as an issue or moved into an ADR, and the comment ratchet is lowered. Use when the owner says /delete-comment, asks to audit or delete comments, or when `npm run lint:comments` asks for the baseline to be lowered.
argument-hint: '[path or area, default: whole repository]'
---

# Delete comments

Storagi bans code comments (`scripts/check-comments.mjs`, run by `npm run lint:comments` and `npm run check`). The reason a piece of code exists goes in an ADR, a test or the code itself, never in a comment. Comments that predate the ban are counted per file in `scripts/comment-baseline.json`, a ratchet: a file may never gain comments, and the baseline only goes down. It counts, so swapping one comment for another in the same file passes the check; review catches that. This skill removes what is left. It was first run in stages 295-299.

## Scope

Use the argument as the area (a path or folder). With no argument, take every file in `scripts/comment-baseline.json`, then run `npm run lint:comments` to confirm nothing else has comments. `node scripts/check-comments.mjs` names the lines of any file that exceeds its baseline. To list every comment in an area, call `findComments(path, text)` exported by that script.

The scanner is a heuristic tokenizer, cross-checked against TypeScript's own scanner. It refuses JSX files, fails when a shell quote is left open, and can count a `<!--` inside an HTML attribute as a comment; extend it (with a test) rather than working around it.

The only exemptions are comments a tool reads: GitHub Actions version pins (`uses: owner/action@<sha> # vN`, which Dependabot rewrites) and `// @vitest-environment <env>`. Shebangs are not comments.

## Follow the project workflow

Read `AGENTS.md`, `GLOSSARY.md`, `docs/adr/` and `docs/stages/README.md` first. For a large area, plan the stages in a first stage record and give each area to a distinct delegated agent, as stages 295-299 did. Every stage writes its own record with a per-comment ledger. Agents must not commit or touch other areas.

## Classify every comment into exactly one kind

| Kind            | Meaning                                                                                                                          | Action                                          |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Tautology       | Repeats what the code shows (names, types, obvious flow, section banners), or only repeats a README, doc or ADR                  | Delete                                          |
| Stale           | Describes code, behaviour, files or plans that no longer match; check the code and say what changed                              | Delete                                          |
| Excuse          | Lets a hack stand: "workaround", "for now", "TODO", "ponytail:", a fixed sleep or retry, a cast, duplicated logic, a known limit | Delete, and file a GitHub issue to fix the code |
| Decision Record | An important, non-obvious decision a future editor could "fix" the wrong way                                                     | Move it into an ADR, then delete it             |

Hold Decision Records to the ADR bar: the decision is hard to reverse or easy to break silently, it is surprising without context, and it came from a real trade-off. An explanation of how code works is a Tautology, not a Decision Record. If a README, doc or existing ADR already records the decision, say where and do not copy it.

Keep a comment only when deleting it now would be wrong in a way none of the actions handles. For example, a doc points readers at it and the text has not moved yet. Record why in the stage record; it stays under the baseline.

Before deleting comments in a file, `git grep` for tests or scripts that read that file's text.

## Act

1. **Delete.** Remove the comment and any line it leaves empty, and change nothing else. Run `node_modules/.bin/prettier --write` on the changed files that `npm run format` covers. Run `node --check`, `sh -n` or `bash -n` where they apply. Skim the diff: every removed line must be a comment or blank.
2. **Excuses.** File one issue per shortcut with `gh issue create`. Say what the shortcut is, where it is (file and symbol), why it is a problem and a proposed fix, and quote the deleted comment. Link each issue in the stage record.
3. **Decision Records.** Add or extend ADRs in `docs/adr/` using the existing format and the next free number. Group related records into one themed ADR, as ADRs 0014 and 0015 do for platform behaviour, rather than one ADR per comment. Name the governing file and symbol in the ADR so it can be found from the code. When an existing ADR covers the topic, extend it instead.
4. **Lower the ratchet.** Run `npm run lint:comments -- --update`. It only lowers counts and drops files that reach zero, and never raises one. Commit `scripts/comment-baseline.json` with the deletions.

## Verify and finish

Run `npm run format:check` and `npm run check`. Then follow the owner's reviewer routing and the full PR cycle. Report the counts per kind, the lines removed, the issues filed, the ADRs written and the comments kept.
