# 335: Text refresh check, merge proof

- Status: completed
- Started / completed: 2026-12-28 (Asia/Kuala_Lumpur)
- Coordinator thread: T3 `70371e18-84b4-42ad-b487-9efa0da9f879`
- Agent/task/thread identifiers: one T3 thread did this stage; one delegated T3 review task, two rounds
- Provider/model/effort (requested, not confirmed from session logs): Claude `claude-opus-5-6`; reviewer Codex `gpt-6-luna`, effort high
- Workspace/branch and starting commit: `fix/text-refresh-check`, from `780722c`
- Scope and acceptance criteria: try to prove [PR #84](https://github.com/WilsonXY/storagi/pull/84) unsafe to merge; fix real defects within its intent; test script only

## Decisions

- The single-click check from [stage 328](328-text-refresh-check.md) is unchanged. Nothing found makes it fail falsely.
- Two timing faults elsewhere in the same script, both also on `main`, are fixed because this is a required check and a false failure blocks every PR and deploy.
- Steps that must land inside the app's four-second Undo window are left alone. They failed only on a starved machine and never in CI, and changing them would rework much of the script.

## Changes

- `bf58a1d`: the wait for the painted pond passed a string to Playwright, which evaluates it again on every poll. The page's CSP allows only the first, so the script threw whenever the pond was not painted by then. It now passes a function.
- `a22ae9f`: the page clock is paused while the copy notifications are proved, so they cannot expire part way. `proveToastCenter` advances it 50 ms to draw the notice.

## Verification

On the shared cloud box (4 cores, often starved by its host), Playwright 1.64.1 and its Chromium. Breaks were made in throwaway copies.

| App | Script from `814cb86` | New script |
| --- | --- | --- |
| Refresh clicks 4 to 6 do nothing | Passes, missing the fault | Fails: `0 !== 1` |
| Refresh click 4 does nothing | Stopped earlier by the notification fault | Fails: `0 !== 1` |
| Each click reads again after the first read | Passes, missing the fault | Fails: `2 !== 1` |
| Each click reads twice at once | not run | Fails: `2 !== 1` |
| Unbroken | not run here | Passes, see below |
| Unbroken, with PRs #83 and #85 merged in | not run | Passes, 2 of 2 |

The "click 4" row used a copy whose notifications last 10 seconds.

- The check's own steps, repeated in a loop: exactly one read in 172 of 172 clicks. That covers a send just before, slow reads, a CPU slowed six times, and the clock jump itself starting a periodic read (49 of 49). Without the wait for idle, 8 of 41 clicks counted two.
- The earlier `pauseAt` 100 ms ahead threw in 1 of 250 tries, and in 4 of 13 with the CPU slowed 20 times. 10 seconds ahead never threw (11 tries, slowed 20 times).
- String wait: throws a CSP error if the condition is not true on the first poll. The function form does not.
- Notifications: with a 1.5-second stall added to each proof, the script at `bf58a1d` fails in that section and the one at `a22ae9f` gets through it.
- Whole script at `a22ae9f`, unbroken app: 9 of 9 runs passed, one at a time (73 to 163 s): 5 with no load added by us and 4 with two busy loops.
- CI `check` passed on `bf58a1d` and twice on `a22ae9f`. Of 299 earlier CI runs, 12 failed; three were in this script, all on 2026-11-07 on one layout assertion that passes today, none on timing.

## Findings and limitations

- Before `a22ae9f`, with two browsers at a time and the box losing up to 79% of its CPU to its host, several runs failed in the notification section, with the old and the new script, and one failed on the string wait.
- After it, two runs in the same conditions got past both and failed inside the Undo window: one with the 1.5-second stall added, one with #83 and #85 merged in. Run one at a time, the merged version passed twice.
- A second read started by a page timer after the click would not be seen, because the clock is paused.
- One click proves one click: a Refresh that fails at random is caught only when that click, or a later one the script waits on, is the one dropped.

| Review finding | Severity | Response | Accepted by reviewer |
| --- | --- | --- | --- |
| Round 1 (FAIL): the four-second notification can expire on a starved machine | Should fix | Fixed in `a22ae9f` | Yes, round 2 PASS |
| Round 2: on a running clock the 50 ms step could expire a notice in its last 50 ms | Suggestion | Declined: 50 ms of 4 seconds, and only for the two deletion notices | not sent back |

The reviewer read the code and ran nothing.

## Handoff

The coordinator merges. Reverting the PR restores the old script; the app is unaffected.
