import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const json = (path) => JSON.parse(read(path));

test("the standalone marketplace resolves the Nicia plugin", () => {
  const plugin = json(".claude-plugin/plugin.json");
  assert.deepEqual(plugin, {
    name: "nicia",
    version: "0.1.0",
    description:
      "Nicia is a shared, versioned knowledge store for AI agents (HTTP API + MCP). Use Nicia when multiple agents or teammates share mutable facts, rules, or source documents that must stay accurate over time: store records with passage-level citations, route conflicting or consequential writes to human review (with branches and proposals), automatically reopen dependent records when cited sources move, and return an immutable receipt for every read.",
    author: { name: "Nicia AI, Inc." },
    homepage: "https://nicia.ai",
    repository: "https://github.com/nicia-ai/claude-plugin",
    license: "MIT",
  });

  const marketplace = json(".claude-plugin/marketplace.json");
  assert.equal(marketplace.name, "nicia");
  assert.deepEqual(marketplace.owner, plugin.author);
  assert.deepEqual(marketplace.plugins, [{ name: plugin.name, source: "./" }]);
  const source = new URL(marketplace.plugins[0].source, root);
  assert.deepEqual(
    JSON.parse(
      readFileSync(new URL(".claude-plugin/plugin.json", source), "utf8"),
    ),
    plugin,
  );
});

test("the default Claude Code locations configure MCP and one background hook", () => {
  assert.deepEqual(json(".mcp.json"), {
    mcpServers: { nicia: { type: "http", url: "https://api.nicia.ai/mcp" } },
  });
  assert.deepEqual(json("hooks/hooks.json"), {
    hooks: {
      SessionStart: [
        {
          hooks: [
            {
              type: "command",
              command: "node",
              args: ["${CLAUDE_PLUGIN_ROOT}/hooks/session-start.mjs"],
              async: true,
            },
          ],
        },
      ],
    },
  });
  assert.ok(read("hooks/session-start.mjs"));
});

test("Claude Code discovers four namespaced commands with argument hints", () => {
  const names = readdirSync(new URL("commands/", root)).sort();
  assert.deepEqual(names, ["audit.md", "decide.md", "review.md", "sync.md"]);
  for (const name of names) {
    assert.match(
      read(`commands/${name}`),
      /^---\ndescription: .+\nargument-hint: .+\n---\n/,
    );
  }
});
