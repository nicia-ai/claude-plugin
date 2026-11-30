---
description: Sync committed sources to Nicia and report records that reopened.
argument-hint: "[sync | dry-run | install-hook]"
---

Use `$ARGUMENTS` to choose a mode from the current Git repository:

- Default or `sync` — run `npx --yes @nicia-ai/cli@0.4.0 sync --json` for the space and paths in `.nicia.json`.
- `dry-run` — run `npx --yes @nicia-ai/cli@0.4.0 sync --dry-run --json` to preview eligible committed files.
- `install-hook` — confirm the space and watched paths, then run `npx --yes @nicia-ai/cli@0.4.0 hook install --space <space>`. The installer sets up `.nicia.json` and the Git post-commit hook. Edit the `paths` array if the user approved different paths. The Git hook needs `nicia` on `PATH`; if it is missing, offer `npm install -g @nicia-ai/cli@0.4.0`. Ask about setup if `.nicia.json` is missing on a normal sync.

Summarize which committed files were uploaded or previewed. Report newly reopened rules and records by title when the sync result includes them, and point to `/nicia:review` to settle them. If the review check was partial, forbidden, or failed, say so. Reopening applies to records whose declared grounds moved.
