# Reviewed game source

[Play the collection](https://puri-adityakumar.github.io/one-level-web/) · [Hosting instructions](../README.md#hosting)

Each reviewed run has one folder directly under `games/`. Read the name from left to right. The lead model comes first, followed by each distinct helper model, then the run ID after `--`.

These examples illustrate the naming convention.

```text
games/
  astra-6--lantern/
  astra-6.3--lantern-02/
  astra-6.3+sol-6.2--harbor/
  deepseek-v4.1-flash-1214--comet/
  glm-5.4--summit/
```

Keep the exact model number, including the decimal point and any variant or revision. Join different models with `+`. For an Astra 6.3 lead with three Sol 6.2 helpers, include `sol-6.2` once. Record the helper count, roles and reasoning settings in the result. If every agent uses the same model, its name appears once.

The run ID matches the filename in `results/` without `.json`. Use lowercase words or numbers separated by single hyphens. Every attempt needs a unique ID, even when the model or game title repeats.

## Add an approved submission

1. Review the source, redistribution rights, credits and dependencies before adding anything to this public repository. A pushed branch is public even before merge.
2. From the root run `npm run game:prepare -- astra-6.3+sol-6.2 harbor` to create `games/astra-6.3+sol-6.2--harbor/`. For one model, use `npm run game:prepare -- astra-6.3 lantern`.
3. Copy only approved files into the empty folder. Preserve the internal layout, assets, licenses, tests, build instructions and lockfiles. Exclude environment files, installed dependencies, raw captures, prompts and run logs. Document any redactions and keep the submitted gameplay intact.
4. Check the diff and run `npm run check`. The checks catch common mistakes. Review the contents before pushing.
5. Once the source lands on main, set the matching result's `source` to the folder permalink at its full Git commit ID. The `play` URL points to a separately hosted build.

The website renders reviews from the result records. Its build never installs or runs submissions.
