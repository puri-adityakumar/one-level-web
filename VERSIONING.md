# One Level release policy

## v0.0.1 · 27 December 2026

First coordinated release of the site and test lab. Best game, Most affordable and Fastest build use the same five play checks. Human comparisons determine the recommendation order. Incomplete receipts stay visible. This is the first versioned ruleset.

## Which number changes?

| Change | Next version from v0.0.1 | Example |
| --- | --- | --- |
| Patch | v0.0.2 | Fix a layout issue, improve wording or correct an implementation to match the documented rules |
| Minor | v0.1.0 | Add a comparison view, a backwards-compatible measurement or a new results format during the preview |
| Stable release | v1.0.0 | The review protocol, publication format and migration process are documented and tested on a representative set of games |
| Breaking change after v1 | v2.0.0 | Drop a supported record format or change eligibility incompatibly |

A new game, rank, corrected receipt or review is a content update. It uses the existing version. During the preview, incompatible changes bump the minor version and include a migration note. A fix that changes a displayed placement includes a correction note with the affected IDs.

## Keep comparisons fair

The footer shows the software version. A record's `rulesVersion` identifies the comparison group used to evaluate that game. Leave it unchanged across compatible releases. Start a new group at the release that materially changes the brief, play checks, ranking procedure or measurement basis. Preserve old rules and placements. Never assign a new rules version to historical reviews automatically. Incompatible attempts stay in the archive and outside the current standings.

## Release checklist

1. Choose the next software version and record changes here. Update the active rules version only for a new group. Test the old and new cases.
2. In each repository run `npm version X.Y.Z --no-git-tag-version --ignore-scripts` to update the package and lockfile, followed by `npm run check`. Verify an empty export and a private rehearsal with ranked, tied and unranked games.
3. Commit each repository separately. Mark each tested commit with the same annotated Git tag, such as `v0.0.1`. Never move a released tag. Follow up with a new version for fixes.
4. Publishing is a separate action. Land a compatible site reader before enabling a new record writer. Keep approvals on the public draft PR.
