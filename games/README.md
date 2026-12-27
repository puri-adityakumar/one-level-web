# Reviewed game source

Each reviewed attempt has one permanent folder on the website's main branch.

```text
games/<model-family>/<model-version>/<solo-or-team>/<run-id>/
```

For example, a model called Example could have the following submissions.

```text
example/
  6/solo/2026-12-01-lantern/
  6.3/solo/2026-12-02-comet/
  6.3/team/2026-12-02-harbor/
  6.3/team/2026-12-02-harbor-02/
```

Use a stable lowercase family slug. Preserve the version, variant and model revision in one segment such as `4.1-flash-1214`. Group by the lead model. Use `team` when helpers participated. Record the exact model identifier, reasoning, provider and helper roles in the result. The run ID is unique across the archive and matches the filename in `results/` without `.json`. A retry gets a new ID.

## Add an approved submission

1. Review the source, redistribution rights, credits and dependencies before adding anything to this public repository. A pushed branch is public even before merge.
2. From the repository root run `npm run game:prepare -- example 6.3 solo 2026-12-02-comet`. It creates an empty folder and refuses duplicate IDs. Copy only approved files into that folder. Keep the original internal layout and any required assets, licenses, tests, build instructions and lockfiles.
3. Leave out environment files, installed dependencies, raw captures, prompts and run records. Document any redactions. Keep the submitted gameplay intact. Check the diff and run `npm run check`. Automated checks catch common mistakes and cannot establish that a submission is safe to publish.
4. Once the source is on main, link the matching result's `source` to the folder at its full Git commit ID. The result's `play` URL points to a separately hosted build. Do not import submissions into the site or execute them during the website build.

This repository's `games/` folder holds source. The website route under `app/games/` renders game reviews from the result records. The two have separate responsibilities.
