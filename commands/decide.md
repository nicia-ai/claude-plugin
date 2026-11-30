---
description: Capture a team decision or rule in Nicia with its exact source passage.
argument-hint: "[decision or rule] [source file or link]"
---

Capture the decision or rule in `$ARGUMENTS` or from this conversation. Resolve the target space from the repository's `.nicia.json` or ask the user for it. Use the Nicia MCP `search` tool scoped to that space to find the source and any existing record. If the MCP connection needs authorization, ask the user to connect Nicia in `/mcp`.

Read the source and verify the exact quote. Use `fetch` for Nicia documents and the repository file for a local citation. Cite the document ID or source URL, the verbatim quote, and the section or line range when available. For a synced file, the document ID is its repository-relative path. If the passage is missing from the space, ask the user for a citable source or permission to import the file with MCP `import`.

Use MCP `save` with one record of kind `decision` or `rule`, a short label, and `sources: [{ref, quote, anchor}]` (omit `anchor` if unknown). On the account connection, set the record's `brain` field to the target space's MCP handle for a new record. Use the ID returned by `search` when correcting an existing record. Include `fields.decided_by` for a decision when known. If a new decision reverses an old one, use `links.replaces` with the earlier decision's ID.

Report the saved record and its citation, and say whether it landed or is waiting in Review based on the tool response.
