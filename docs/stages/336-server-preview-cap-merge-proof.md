# 336: Preview slots, enrollment and test timing, merge proof for PR #82

- Status: completed; verdict SAFE to merge once `check` passes on the pushed head
- Started / last updated: 2026-12-28 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 thread `70371e18-84b4-42ad-b487-9efa0da9f879`
- Agent/task/thread identifiers: one T3 thread, started by the coordinator, on local branch `verify/pr-82`
- Provider/model/effort: Claude Code, `claude-opus-5-6`; effort unverified
- Workspace/branch and starting commit: `fix/server-preview-cap-and-test-timing` at `347a3b2`
- Scope and acceptance criteria: try to prove [PR #82](https://github.com/WilsonXY/storagi/pull/82) unsafe to merge, fix real defects within its intent, get an independent review, and hand a head on top of current `main` with a passing `check` to the coordinator. No merging.

## Decisions

- **Two older faults are fixed here.** Both are on `main` too, but this PR is about preview slots, and one of them ends previews until a restart.
- **A preview whose ffmpeg cannot be started answers 500 or 503** depending on the error. The dashboard treats every failure alike and loads the original file.
- **[#60](https://github.com/WilsonXY/storagi/issues/60) stays open.** GitHub linked it as closing because the PR text said "To close" directly before the number. The sentence was reworded, and GitHub now lists only #59, #61 and #62.

## Changes

- `server/src/app.ts`: a preview takes its slot only after `spawn` returns. Before, a `spawn` that threw (out of memory, a broken `ffmpeg` link) kept the slot, so two such failures ended previews until a restart.
- `server/src/app.ts`: a child without `stdout` is allowed. Node returns one when the process is out of file descriptors; reading it threw before the error handler was attached, and the unhandled error stopped the whole server.
- `server/test/preview.test.ts`: a test with an `ffmpeg` link that points to itself, which makes `spawn` throw. It failed first (third request `503` instead of `500`).

## Verification

On the owner's remote 4-core box (Node 22.23.3, ffmpeg 7.1.5), against `814cb86` (`main` when this started; later merges do not touch `server/`) and this branch.

| Check | `main` | Branch |
| --- | --- | --- |
| Two apps, one holding both slots: a preview on the idle app | `503` | `200` |
| Image, video, unconvertible file, cut-off video | `200`, `200`, `422`, `422` | same |
| Client abort, socket reset | ffmpeg stopped within 150 ms, both slots free | same |
| File deleted during conversion | preview `200`, bytes released, then `404` | same |
| ffmpeg missing, five times | `503` each, both slots free | same |
| `spawn` throws twice | previews then stay at `503` | next preview works |
| 4 to 6 file descriptors left | process crashes | `503`, then works again |

- **25 s hammer, 16 clients over two apps**, mixing all of the above: at most two ffmpegs per app (counted at `spawn` and exit), four in total. Afterwards both apps could use both slots, with no ffmpeg or file descriptor left over and the storage total exact. An earlier run on the branch hit its 150 s limit after the hammer, on a busy box; the repeat finished.
- **Enrollment with Google's live discovery document:** every endpoint is HTTPS. With token and key responses from a synthetic signer, the whole flow finished through the `http://127.0.0.1` callback, on the installed openid-client 6.8.8 and on 6.9.1, the version in PR #86. The enrollment and sign-in tests pass on 6.9.1 too.
- **Library source, 6.8.8:** `allowInsecureRequests` only clears `tlsOnly`, which is used for provider addresses. The callback address is never checked for its protocol. Normal sign-in (`server/src/auth.ts`) never made this call.
- **Faults put in on purpose, all caught:** download idle timeout missing, doing nothing, or 60 s; cancelled ffmpeg not stopped; slot not freed on close; limit of one or three; shared limit; slot taken before `spawn`; HTTPS rule lifted; download never releasing its quota; revoked peer not closed; second channel accepted; bytes never reaching the disk in the direct transfer tests.
- **Limits against server timers:** 15 and 20 s stay below the timers that could hide a fault (ffmpeg 20 s, download idle and direct inactivity 30 s, tus lock 30 s). Stage 326 describes the thin margin for a cancelled ffmpeg.

## Review

Antigravity (`gemini-4-neon`, `thought_level: high`, as requested in T3 Code), in its own worktree at `25db482`: PASS, no blocking findings. It ran the server suite (100 of 100) and its own probes of the out-of-descriptors path.

| Finding | Severity | Response |
| --- | --- | --- |
| Attach the child's handlers before stopping an already cancelled preview | Suggestion | Declined: it matters only if killing our own child is refused, which the reviewer agrees does not happen |
| No test for the out-of-descriptors fix | Suggestion | Declined: it needs a process with a very low descriptor limit, which is fragile. Checked by script on both versions |
| About 5 s of margin in the cancelled-preview check | Suggestion | Known, recorded in stage 326; the fault was caught here |

## Findings and limitations

- **Not verified:** a real owner enrollment. It could still show a wrong client registration or secret, or something in Google's consent step. A failure prints an error and changes nothing: enrollment only prints the ID to copy, and existing sign-in does not use this code.
- **Not caught, also on `main`:** removing `direct.close()` from `app.close()` passes the direct transfer tests.
- **Also on `main`:** if a byte wait in `interruption.test.ts` fails, the file did not finish within 280 s, because closing the app waits for the held upload. Such a fault shows as a hung job, not as a pass.
- Not freeing the slot in the `error` handler is not caught when ffmpeg is missing, because Node also sends `close` then.

## Handoff

The coordinator merges. The owner then runs one real enrollment to close #60.
