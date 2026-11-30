---
description: Audit this repository for broken agent instructions and oversized context.
argument-hint: "[optional focus, such as broken scripts]"
---

Run `npx --yes @nicia-ai/cli@0.4.0 audit --json` from the current repository. Use `$ARGUMENTS` to prioritize findings in the summary. The audit reads local files and available Git history. It needs no Nicia sign-in.

Summarize broken paths, missing scripts, and oversized instruction files with file and line references from the report. Treat findings as leads and verify a reference before proposing a fix. If the audit fails, report the error and leave the audit results undetermined.

Offer to repair specific findings or preview moving shared rules into Nicia with `npx --yes @nicia-ai/cli@0.4.0 migrate <paths> --space <space> --dry-run`. Ask which edits or uploads the user wants before applying them.
