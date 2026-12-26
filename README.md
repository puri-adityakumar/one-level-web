# One Level

A 3D game development test for AI models. [How it works](METHOD.md).

This is the public Next.js site. Use Node 22 or later. Run `npm ci`, then `npm run dev`. Run `npm run check` to validate published runs and build the static site in `out/`.

The site starts with an empty archive. Add one reviewed JSON file per game inside `results/`. The filename is the public run ID, using lowercase letters, digits and hyphens. See [the field definitions](app/runs.mjs). Keep missing numbers null. Link only to approved, public HTTPS locations. The source link should point to the exact public game snapshot. The optional play link opens the game separately.

Keep private instructions, access tokens, raw transcripts and private footage out of this repository. Review the game and its decision log for references to private material before releasing the source. No database or external service is needed to build the site.

## Publish a run

Copy [the blank record](run.template.json) to `results/YYYY-MM-DD-run-name.json` and fill it out. Create the directory if needed. All text fields require a value. Use plain language for unavailable reviews and explain interruptions. Check the finished record before adding it to the public repository.

- Give the exact model, serving provider, harness, version and requested reasoning effort. Record separately reported reasoning tokens as part of total output, counting them once.
- In `setup`, describe the tool and research access, delegation availability, run limits and settings. In `process`, summarize observed work, helpers by role and model, and playtests. Use `stop` for how the run ended.
- Use wall-clock seconds and team-wide token and USD totals, excluding the later independent review. Include cached input in input tokens. Retain unknowns as null if provider accounting cannot be reconciled.
- Count launched subagents in `agents`. Include the lead in `peakAgents`. A solo run with observed counts has zero helpers and one active agent at peak.
- Put the human's impressions in `playReview`, the independent model's name in `reviewer` and its findings in `codeReview`. Run `npm run check` before publication.
