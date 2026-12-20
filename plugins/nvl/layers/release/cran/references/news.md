# Audit and compact NEWS (section 3)

Entries accumulate one PR at a time and are never re-read as a set, so by release a section has usually drifted long and detailed, where a release note wants roughly 15-30 words a bullet.
Release is the only moment the whole section is visible at once.

**Touch only the unreleased section.** A published one is what users already read and pkgdown already put on the site.

## Cut

Apply the bar `/commit` applies per commit to entries that already got past it once: a bullet earns its place only as a breaking change, a notable feature or behaviour change, or a bug fix a user could have hit.
Drop internal refactors, reworded errors, docs, vignette and comment edits, test-only changes and prompt tuning.

Two cuts only visible from the release vantage point:

- **Merge bullets describing one user-visible change** that landed across several PRs.
- **Delete pairs that cancel out**: a bug introduced and fixed inside the cycle never reached a released version. Both bullets go.

## Compress

What survives states the user-visible change and its consequence, and stops.
Cut mechanism, rationale, internals and measurements; the `(#nnn)` reference links the issue and PR that hold them.
Lead with what changed for the user, in a sentence or two; a bullet that needs a paragraph is asking to be a vignette entry.

A real entry, at 52 words:

> `DT` moves from Imports to Suggests. It now backs only the opt-in `dt_display` preview and the `manage_links` / `manage_stacks` reference plugins -- which typical front-ends replace with their own UI -- so a bare core install no longer pulls it in. Install `DT` alongside if you use either (#129).

The move and what a user must now do, at 20 words:

> Moves `DT` from Imports to Suggests. Install it alongside if you use `dt_display` or the `manage_links` / `manage_stacks` plugins (#129).

The recast also leads on a capitalised verb rather than a case-forced token: inside bullets too, recast rather than open a sentence on `foo()`.

For a first release there is no section to audit; `use_news_md()` starts one.

## Shape and sign-off

With many surviving entries, group them under `## Breaking changes`, `## New features` and `## Bug fixes`, breaking changes first; below about ten bullets a flat list reads better.

Show the maintainer the diff of the compacted section and commit it; cutting someone's entry is a judgement about what users need, so the box waits for their sign-off while the flow goes on.
