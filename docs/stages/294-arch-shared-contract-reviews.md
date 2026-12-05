# 294: Shared contract, independent reviews

- Status: completed, PASS
- Started / completed: 2026-12-05 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `b29321d7-0508-4179-91fb-3ef4ac414560` (writes this record from the reviewers' reports and evidence it checked)
- Workspace/branch: `t3/arch-6-shared-contract`, stacked on `t3/arch-5-shelf-lifecycle`
- Scope: read-only reviews of stage 293 under the owner's reviewer routing; each reviewer ran in its own fresh T3 worktree.

## Reviewers

| Reviewer    | Requested                       | Confirmed from the session log                           | Result                |
| ----------- | ------------------------------- | -------------------------------------------------------- | --------------------- |
| Claude      | `claude-opus-5-5`, effort high  | `claude-opus-5-5`, `effort: high` in both review logs    | PASS, re-check PASS   |
| Codex       | `gpt-6.2-sol`, high             | —                                                        | Unavailable (see 282) |
| Antigravity | `gemini-4-neon`, high           | `gemini-4-neon-high`, brains `ace58a03…`, `861e1425…`    | FAIL, re-check PASS   |
| OpenCode    | `deepseek-v4.1-flash-free`, max | variant `max`, sessions `ses_dbc642a0…`, `ses_dbc58f8c…` | PASS, re-check PASS   |

Every reviewer worktree was still at its starting commit with a clean status afterwards and was removed with its branch. `git ls-remote --heads origin` gained only the coordinator's own pushes. Commit ids are as reviewed; the branch was rebased afterwards as the branches below it changed, without changing this stage's code.

All three found the server's JSON, the preview 404s, scope and retention validation, the Text byte limit, the server's build layout, the web bundle and the CLI tarball unchanged.

## Round 1 (reviewed 59fef5c): Antigravity FAIL, Opus and OpenCode PASS

| #   | Reviewer                         | Finding                                                                        | Verdict                                                                                                             |
| --- | -------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| 1   | Antigravity (blocking), OpenCode | The CLI drift check (mutual assignability) let an added optional field through | Fixed: exact type equality in `cli/test/contract.typecheck.ts`; an added optional field now fails the CLI typecheck |
| 2   | Opus, Antigravity                | The runtime contract test asserted nothing                                     | Fixed: the file is compiled only                                                                                    |
| 3   | Opus                             | Envelope keys (`agent`, `texts`, `agents`) unchecked                           | Fixed: contract types the server `satisfies` and the CLI's copies match                                             |
| 4   | Opus                             | `RETENTION_DAYS` mutable                                                       | Fixed: read-only                                                                                                    |
| 5   | Antigravity, OpenCode            | The mock's agents used a partial shape and their own scope list                | Fixed: `ConnectedAgent` and `SCOPES`                                                                                |
| 6   | Antigravity                      | CLI `text send` read `{id}`                                                    | Fixed: `TextItem`                                                                                                   |
| 7   | OpenCode                         | "64 KiB" written twice beside `TEXT_LIMIT`                                     | Fixed: derived; the wording is unchanged                                                                            |

## Round 2 (reviewed f452454): all PASS

Fixed afterwards: the Agents list and Text list read `AgentListing` and `TextListing`, and the mock's agents `satisfies AgentListing`; stage 293 describes the drift check as built; `cli/README.md` says new responses go through a checked copy.

## Final check

The full `npm run format:check && npm run check` result on the pushed branch tip is in the PR's Verification section.
