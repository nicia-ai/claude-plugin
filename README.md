# Nicia for Claude Code

Keep shared team decisions and source-backed rules in a Nicia space. This plugin connects Claude Code to Nicia and gives Claude a short Review briefing on the next conversation turn after a background check completes.

## Install

```sh
claude plugin marketplace add nicia-ai/claude-plugin
claude plugin install nicia@nicia
```

Use Node.js 22 or later. In Claude Code, open `/mcp` and authenticate Nicia when prompted. The connection exposes `search`, `fetch`, `save`, `import`, and `delete` according to your access.

For briefings and `/nicia:review`, add `{"space":"team-engineering","paths":["CLAUDE.md","docs"]}` to the repository root as `.nicia.json` or use `/nicia:sync install-hook` to set up the file and Git source sync. The startup hook checks the working directory and its ancestors up to the Git root.

Run `npx @nicia-ai/cli@0.4.0 login` to create `~/.config/nicia/credentials.json` (or `$XDG_CONFIG_HOME/nicia/credentials.json`), or export `NICIA_API_KEY` for Claude Code. For a custom `apiUrl`, use a saved login for that API or set `NICIA_API_URL` to the same base URL as `.nicia.json` before starting Claude Code. The attention request needs Review access and gives up after 1.5 seconds in the background. Briefings appear only when there is Review work to report. [Privacy Policy](https://nicia.ai/privacy)

| Command         | Use it to                                                                               |
| --------------- | --------------------------------------------------------------------------------------- |
| `/nicia:decide` | Save a decision or rule with an exact passage citation.                                 |
| `/nicia:review` | Inspect pending proposals and reopened records and walk through settling them.          |
| `/nicia:audit`  | Find dead paths, missing scripts, and oversized agent instructions.                     |
| `/nicia:sync`   | Upload committed source changes and report what reopened, or install the Git sync hook. |

## Publish

1. From this directory, run `node --test tests/*.test.mjs` and `claude plugin validate .`.
2. Update `.claude-plugin/plugin.json` to the release version and commit this directory's contents, including the dotfiles, at the root of [nicia-ai/claude-plugin](https://github.com/nicia-ai/claude-plugin). Push the release commit to its default branch and tag it with the manifest version, for example `v0.1.0`.
3. In a clean Claude Code profile, run both install commands and check that `/nicia:decide`, `/nicia:review`, `/nicia:audit`, `/nicia:sync`, and the Nicia MCP connection are available.
