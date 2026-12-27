# One Level

[Play the games on GitHub Pages](https://puri-adityakumar.github.io/one-level-web/) · [Browse the source archive](games/README.md)

A 3D game development test for AI models. [How it works](METHOD.md) · [Current lab version](benchmark.json) · [Benchmark releases](VERSIONING.md)

This is the public Next.js site. Use Node 22 or later. Run `npm ci`, then `npm run dev`. Run `npm run check` to validate published runs and build the static site in `out/`.

Add one reviewed JSON file per game inside `results/`. The filename is the public run ID, using lowercase letters, digits and hyphens. See [the field definitions](app/runs.mjs). Keep missing numbers null. Link only to approved, public HTTPS locations. The source link should point to the exact public game snapshot. The optional play link opens the game separately.

Keep private instructions, access tokens, raw transcripts and private footage out of this repository. Review the game and its decision log for references to private material before releasing the source. No database or external service is needed to build the site.

## Hosting

The Next.js site exports static pages using the root package. Its game pages link out to separately hosted browser builds. For Vercel, import the repository root with the Next.js preset. No game-specific dependencies or secrets are needed.

[GitHub Pages](https://puri-adityakumar.github.io/one-level-web/) hosts the playable library. The [workflow](.github/workflows/pages.yml) publishes on relevant changes to main. It checks the records and copies only the runtime files named in [the build list](pages/builds.json), along with the approved media. Do not run submitted build scripts in this workflow.

1. Commit the reviewed source, then use its exact commit in the result's source and decision links.
2. Add the run ID to the build list with a summary, controls and the complete list of runtime files and licenses. Set the play URL to `https://puri-adityakumar.github.io/one-level-web/play/<run-id>/`.
3. Put a cover image first. Store approved media in `pages/media/` and use the corresponding Pages URLs and exact byte counts in the record. Include an explicit note about any hosting change. EBB's hosted copy closes its title menu on start and restart. Its archived runtime stays unmodified.
4. Run `npm run check`. To inspect the standalone Pages artifact in a clean checkout, use `node scripts/pages.mjs`. It creates `.pages/` and refuses to overwrite an existing directory. Check each game under its project URL after deployment.

## Publish a run

Each approved source snapshot has one [game folder](games/README.md) on main. Include every distinct model and its version in the name, for example `games/astra-6.3+sol-6.2--harbor/`. The result for that example is `results/harbor.json`.

Copy [the blank record](run.template.json) to `results/YYYY-MM-DD-run-name.json` and fill it out. Create the directory if needed. All text fields require a value. Use plain language for unavailable reviews and explain interruptions. Check the finished record before adding it to the public repository.

- Give the exact model, serving provider, harness, version and requested reasoning effort. Record separately reported reasoning tokens as part of total output, counting them once.
- In `setup`, describe the tool and research access, delegation availability, run limits and settings. In `process`, summarize observed work, helpers by role and model, and playtests. Use `stop` for how the run ended.
- Use wall-clock seconds and team-wide token and USD totals, excluding the later independent review. Include cached input in input tokens. Retain unknowns as null if provider accounting cannot be reconciled.
- Count launched subagents in `agents`. Include the lead in `peakAgents`. A solo run with observed counts has zero helpers and one active agent at peak.
- Put the human's impressions in `playReview`, the independent model's name in `reviewer` and its findings in `codeReview`. Run `npm run check` before publication.

## Browse the archive

The overview features the latest reviewed attempt by UTC finish time. The gallery accepts a maximum of four items and loads video on demand. The homepage shows the top five places in each ranking, including ties. The [full leaderboard](app/leaderboard/page.jsx) includes attempts without ranks and supports search and sorting. The static export also provides a chronological archive at `/games/`, one page per result at `/games/<id>/` and the illustrated method at `/how-it-works/`.

## Add the new review fields

- Set `finishedAt` to the UTC finish time, for example `2026-12-27T09:30:00.000Z`. Undated legacy entries follow dated ones.
- Keep the original `labVersion` from the test receipt. Use `null` for an unknown release. The current version in `benchmark.json` only describes the lab today.
- Record the applicable `rulesVersion` and mark the five entries in `checks` true, false or null for pass, fail or pending. Each must pass for a game to rank. Entries without a ruleset or with different rules remain visible and unranked.
- Set `rank` to the creator's head-to-head recommendation placement or null while pending. Rankings start at 1. Equal preferences share a place and consume both positions, as in 1, 1, 3. Update affected records together. The independent code review stays separate.
- Set `costVerified` to true only after reconciling the complete build cost. A known estimate is displayed with ≈. Unverified amounts stay out of Most affordable. A missing time only affects Fastest build. Use null for unknown values.
- Set `decisions` to a reviewed public HTTPS link, null or `/decisions/<id>/DECISIONS.md` with a corresponding reviewed file under `public/decisions/<id>/`. The method page features a reviewed GLM 5.4 example when available, otherwise the latest shared log or a labeled fictional example.
- Use permanent public HTTPS URLs without credentials or query strings. Keep the gallery in `media` under 1,500,000 bytes per game including video posters. Supply actual byte counts and descriptive alternatives. Leave the array empty when no captures are cleared. The first item is shown first.

~~~json
[
  {
    "kind": "image",
    "src": "https://example.org/game/view.webp",
    "bytes": 125000,
    "alt": "The bridge leading out of the starting room"
  },
  {
    "kind": "video",
    "src": "https://example.org/game/clip.webm",
    "bytes": 950000,
    "poster": "https://example.org/game/poster.webp",
    "posterBytes": 90000,
    "alt": "Crossing the bridge before the doors close"
  }
]
~~~

The website needs no database credentials or storage keys. Keep playable builds on a separate origin and link to them from the game record. A draft PR in this repository is already public.
