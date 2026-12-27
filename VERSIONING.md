# One Level Lab versions

The version shown on One Level identifies the benchmark used to run the tests. The lab publishes its current release number in [benchmark.json](benchmark.json). Website changes, game submissions and review updates leave that number unchanged.

## Lab v0.0.1 · 27 December 2026

The first benchmark release uses five play checks and three leaderboards. Human comparisons determine the recommendation order. Runs with incomplete measurements stay visible.

## When the lab version changes

| Change | Example release | What changed |
| --- | --- | --- |
| Patch | v0.0.2 | Correct a receipt calculation to match the documented method |
| Minor | v0.1.0 | Add a measurement or change the test protocol during preview |
| Stable | v1.0.0 | The test protocol and scoring method are stable |
| Major after v1 | v2.0.0 | Change the task or eligibility criteria incompatibly |

## Historical results

Each result's `labVersion` records the release that ran the test. If it is unknown, leave it blank using `null`. Never fill an old result from the current release.

The separate `rulesVersion` field determines which results can share a leaderboard. Compatible lab updates keep the same comparison group. When the task, judging criteria or measurements change enough to make comparisons unfair, start a new group and retain earlier results in the archive.

A public release update changes `benchmark.json` and, when needed, these notes. Website revisions are identified by their Git commits.
