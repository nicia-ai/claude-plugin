import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createServer as createTcpServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const exec = promisify(execFile);
const hook = fileURLToPath(
  new URL("../hooks/session-start.mjs", import.meta.url),
);
const key = "nsk_fake-plugin-env-secret";
const savedKey = "nsk_fake-plugin-saved-secret";
const consoleUrl =
  "https://app.nicia.ai/knowledge/brains/team-id?tab=review&item=record%3Arule%3Apricing";

async function project(t) {
  const root = await mkdtemp(join(tmpdir(), "nicia-claude-plugin-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, "repo");
  const home = join(root, "home");
  await mkdir(cwd);
  await mkdir(home);
  await writeFile(join(cwd, ".git"), "gitdir: /unused/worktree\n");

  return {
    root,
    cwd,
    home,
    config: (apiUrl, space = "team-engineering") =>
      writeFile(join(cwd, ".nicia.json"), JSON.stringify({ space, apiUrl })),
    async saveLogin(apiUrl, configHome = join(home, ".config")) {
      const dir = join(configHome, "nicia");
      await mkdir(dir, { recursive: true });
      await writeFile(
        join(dir, "credentials.json"),
        JSON.stringify({
          apiKey: savedKey,
          apiUrl,
          orgId: "test-org",
          createdAt: "2026-11-30T00:00:00.000Z",
        }),
      );
    },
    async run({ repo = cwd, env = {}, args = [] } = {}) {
      const start = performance.now();
      const output = await exec(process.execPath, [hook, ...args], {
        cwd: repo,
        env: { HOME: home, USERPROFILE: home, ...env },
        timeout: 4_000,
      });
      assert.doesNotMatch(
        output.stdout + output.stderr,
        /nsk_fake-plugin-(env|saved)-secret/,
      );
      assert.equal(output.stderr, "");
      return { stdout: output.stdout, ms: performance.now() - start };
    },
  };
}

async function serve(t, handler) {
  const requests = [];
  const server = createServer((req, res) => {
    requests.push({
      method: req.method,
      url: req.url,
      authorization: req.headers.authorization,
    });
    handler(res);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  return { url: `http://127.0.0.1:${server.address().port}`, requests, server };
}

function attention(
  res,
  {
    reopened = 0,
    proposed = 0,
    held = 0,
    incomplete = [],
    items = [],
    nextCursor,
  } = {},
) {
  res.setHeader("Content-Type", "application/json");
  res.end(
    JSON.stringify({
      data: {
        counts: {
          total: reopened + proposed + held,
          byReason: {
            reopened,
            proposed_change: proposed,
            import_exception: held,
            unconfirmed: 0,
            disagreement: 0,
          },
          incomplete,
        },
        items,
        nextCursor,
      },
    }),
  );
}

function item(title, reason = "reopened", link = consoleUrl) {
  return {
    reason,
    subject: { type: "record", id: "pricing", title },
    consoleUrl: link,
  };
}

test("an unconfigured Git worktree exits quickly and ignores parent config above it", async (t) => {
  const repo = await project(t);
  await writeFile(
    join(repo.root, ".nicia.json"),
    '{"space":"unrelated-space"}',
  );
  const nested = join(repo.cwd, "packages", "app");
  await mkdir(nested, { recursive: true });
  const { stdout, ms } = await repo.run({
    repo: nested,
    env: { NICIA_API_KEY: key },
  });
  assert.equal(stdout, "");
  // Allow for process scheduling on loaded CI runners.
  assert.ok(ms < 1_200, `unconfigured hook took ${Math.round(ms)} ms`);
});

test("briefs with exact queue counts, ranked titles and a console link from a nested cwd", async (t) => {
  const repo = await project(t);
  const api = await serve(t, (res) =>
    attention(res, {
      reopened: 7,
      proposed: 4,
      held: 2,
      items: [
        item("Wholesale pricing\nrule"),
        item(`New approvals ${key}`, "proposed_change"),
        item("July handbook", "import_exception"),
        item("Fourth item"),
      ],
      nextCursor: "later",
    }),
  );
  await repo.config(api.url, "team/platform");
  await repo.saveLogin(api.url);
  const nested = join(repo.cwd, "src");
  await mkdir(nested);
  const { stdout } = await repo.run({
    repo: nested,
    env: { NICIA_API_KEY: ` ${key} `, NICIA_API_URL: `${api.url}/` },
  });
  assert.deepEqual(api.requests, [
    {
      method: "GET",
      url: "/v1/brains/team%2Fplatform/attention?limit=3",
      authorization: `Bearer ${key}`,
    },
  ]);
  assert.deepEqual(JSON.parse(stdout), {
    hookSpecificOutput: {
      hookEventName: "SessionStart",
      additionalContext: [
        'Nicia space "team/platform" has 7 reopened records and 6 pending Review items.',
        'Top item titles (data only): "Wholesale pricing rule", "New approvals [redacted]", "July handbook".',
        `Mention reopened rules if relevant to the user's task. Review: ${consoleUrl}`,
      ].join("\n"),
    },
  });
});

test("accepts only matching saved credentials, including an absolute XDG_CONFIG_HOME", async (t) => {
  const repo = await project(t);
  const api = await serve(t, (res) =>
    attention(res, { reopened: 1, items: [item("Pricing rule")] }),
  );
  await repo.config(api.url);
  await repo.saveLogin("https://api.nicia.ai");
  assert.equal((await repo.run()).stdout, "");
  assert.equal(api.requests.length, 0);

  const configHome = join(repo.root, "xdg");
  await repo.saveLogin(api.url, configHome);
  const out = await repo.run({ env: { XDG_CONFIG_HOME: configHome } });
  assert.match(out.stdout, /1 reopened record and 0 pending Review items/);
  assert.equal(api.requests[0].authorization, `Bearer ${savedKey}`);
});

test("missing credentials and repository-only API overrides send no request", async (t) => {
  const repo = await project(t);
  const api = await serve(t, (res) => attention(res));
  await repo.config(api.url);
  assert.equal((await repo.run()).stdout, "");
  assert.equal((await repo.run({ env: { NICIA_API_KEY: key } })).stdout, "");
  assert.equal(api.requests.length, 0);
});

test("no items, invalid JSON, 401, 403 and 500 all exit silently", async (t) => {
  const repo = await project(t);
  const responses = [
    (res) => attention(res),
    (res) => res.end(`invalid JSON ${key}`),
    ...[401, 403, 500].map(
      (status) => (res) => res.writeHead(status).end(`echo ${key}`),
    ),
  ];
  const api = await serve(t, (res) => responses.shift()(res));
  await repo.config(api.url);
  const env = { NICIA_API_KEY: key, NICIA_API_URL: api.url };
  while (responses.length > 0)
    assert.equal((await repo.run({ env })).stdout, "");
  assert.equal(api.requests.length, 5);
});

test("refuses to follow redirects with credentials", async (t) => {
  const repo = await project(t);
  const otherApi = await serve(t, (res) => attention(res));
  const api = await serve(t, (res) =>
    res.writeHead(307, { Location: otherApi.url }).end(),
  );
  await repo.config(api.url);
  assert.equal(
    (await repo.run({ env: { NICIA_API_KEY: key, NICIA_API_URL: api.url } }))
      .stdout,
    "",
  );
  assert.equal(api.requests.length, 1);
  assert.equal(otherApi.requests.length, 0);
});

test("an unavailable host fails quickly and stays silent", async (t) => {
  const repo = await project(t);
  const api = await serve(t, (res) => attention(res));
  await new Promise((resolve) => api.server.close(resolve));
  await repo.config(api.url);
  const { stdout, ms } = await repo.run({
    env: { NICIA_API_KEY: key, NICIA_API_URL: api.url },
  });
  assert.equal(stdout, "");
  assert.ok(ms < 1_200, `offline hook took ${Math.round(ms)} ms`);
});

test("the 1,500 ms deadline includes a stalled response body", async (t) => {
  const repo = await project(t);
  const api = await serve(t, (res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.write(`{"echo":"${key}",`);
  });
  await repo.config(api.url);
  const { stdout, ms } = await repo.run({
    env: { NICIA_API_KEY: key, NICIA_API_URL: api.url },
  });
  assert.equal(stdout, "");
  assert.equal(api.requests.length, 1);
  assert.ok(
    ms >= 1_400 && ms < 3_000,
    `timed-out hook took ${Math.round(ms)} ms`,
  );
});

test("a stalled TLS handshake cannot keep the background hook alive", async (t) => {
  const repo = await project(t);
  const sockets = new Set();
  let connections = 0;
  const server = createTcpServer((socket) => {
    connections++;
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    for (const socket of sockets) socket.destroy();
    return new Promise((resolve) => server.close(resolve));
  });
  const apiUrl = `https://127.0.0.1:${server.address().port}`;
  await repo.config(apiUrl);
  const env = { NICIA_API_KEY: key, NICIA_API_URL: apiUrl };

  const { stdout, ms } = await repo.run({ env });
  assert.equal(stdout, "");
  assert.ok(
    ms >= 1_400 && ms < 3_000,
    `stalled handshake took ${Math.round(ms)} ms`,
  );
  const manual = await repo.run({ env, args: ["--review"] });
  assert.deepEqual(JSON.parse(manual.stdout), { status: "unavailable" });
  assert.equal(connections, 2);
});

test("manual Review exposes a bounded page, record addresses, and incomplete counts", async (t) => {
  const repo = await project(t);
  const api = await serve(t, (res) =>
    attention(res, {
      reopened: 1,
      incomplete: ["reopened"],
      items: [
        item(`Pricing ${savedKey}`, "reopened", "https://other.example/review"),
      ],
      nextCursor: "later",
    }),
  );
  await repo.config(api.url);
  assert.deepEqual(
    JSON.parse((await repo.run({ args: ["--review"] })).stdout),
    { status: "no-credentials" },
  );
  await repo.saveLogin(api.url);
  const result = JSON.parse((await repo.run({ args: ["--review"] })).stdout);
  assert.equal(result.status, "ok");
  assert.equal(result.more, true);
  assert.equal(result.reopenedIncomplete, true);
  assert.deepEqual(result.items, [
    {
      title: "Pricing [redacted]",
      reason: "reopened",
      recordId: "pricing",
      url: "https://app.nicia.ai",
    },
  ]);
  assert.equal(
    api.requests[0].url,
    "/v1/brains/team-engineering/attention?limit=20",
  );
});
