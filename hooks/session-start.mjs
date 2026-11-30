import { existsSync, readFileSync, statSync, writeSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";

const DEFAULT_API_URL = "https://api.nicia.ai";
const CONSOLE_URL = "https://app.nicia.ai";
const REQUEST_TIMEOUT_MS = 1_500;
const BRIEFING_LIMIT = 3;
const REVIEW_LIMIT = 20;
const isReview = process.argv[2] === "--review";
const UNAVAILABLE = { status: "unavailable" };

function readJson(path) {
  // Ignore special files and bound the work done for local config.
  const file = statSync(path, { throwIfNoEntry: false });
  if (file?.isFile() && file.size <= 64 * 1024) {
    return JSON.parse(readFileSync(path, "utf8"));
  }
}

function repoConfig(cwd) {
  for (let dir = cwd; ; dir = dirname(dir)) {
    const path = join(dir, ".nicia.json");
    if (existsSync(path)) return readJson(path);
    // A linked worktree has a .git file instead of a directory.
    if (existsSync(join(dir, ".git")) || dirname(dir) === dir) return;
  }
}

function apiBase(value) {
  const url = new URL(value);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error("Invalid API URL");
  }
  return url.href.replace(/\/+$/, "");
}

function resolveKey(apiUrl, trustedUrl) {
  // Repository config can select an API, but cannot forward a user's key to it.
  const envKey = process.env.NICIA_API_KEY?.trim();
  if (envKey && apiUrl === trustedUrl) return envKey;

  const configHome = process.env.XDG_CONFIG_HOME;
  const base =
    configHome && isAbsolute(configHome) ? configHome : (
      join(homedir(), ".config")
    );
  const saved = readJson(join(base, "nicia", "credentials.json"));
  if (
    typeof saved?.apiKey === "string" &&
    /^nsk_\S+$/.test(saved.apiKey) &&
    typeof saved.apiUrl === "string" &&
    apiBase(saved.apiUrl) === apiUrl
  ) {
    return saved.apiKey;
  }
}

function displayText(value, key, limit) {
  return value
    .replaceAll(key, "[redacted]")
    .replace(/[\s\p{Cc}\p{Cf}]+/gu, " ")
    .trim()
    .slice(0, limit);
}

function consoleLink(value, key) {
  if (typeof value !== "string" || !URL.canParse(value)) return CONSOLE_URL;
  const url = new URL(value);
  const link = `${CONSOLE_URL}${url.pathname}${url.search}`;
  return (
      url.origin === CONSOLE_URL &&
        url.pathname.startsWith("/knowledge/brains/") &&
        !link.includes(key)
    ) ?
      link
    : CONSOLE_URL;
}

async function getAttention(url, key, signal) {
  const { get } = await import(
    url.startsWith("https:") ? "node:https" : "node:http"
  );
  return new Promise((resolve, reject) => {
    get(
      url,
      {
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${key}`,
          Connection: "close",
        },
        signal,
      },
      resolve,
    ).once("error", reject);
  });
}

async function readAttention(apiUrl, space, key, limit) {
  const url = `${apiUrl}/v1/brains/${encodeURIComponent(space)}/attention?limit=${limit}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort();
    // Pending connection setup can keep Node alive after an abort.
    try {
      if (isReview)
        writeSync(process.stdout.fd, `${JSON.stringify(UNAVAILABLE)}\n`);
    } finally {
      process.exit(0);
    }
  }, REQUEST_TIMEOUT_MS);
  try {
    const response = await getAttention(url, key, controller.signal);
    const status = response.statusCode;
    if (status !== 200) {
      response.destroy();
      return status === 401 || status === 403 ?
          { status: "forbidden" }
        : UNAVAILABLE;
    }

    let body = "";
    for await (const chunk of response.setEncoding("utf8")) body += chunk;
    const { data } = JSON.parse(body);
    const reopened = data?.counts?.byReason?.reopened;
    const total = data?.counts?.total;
    const incomplete = data?.counts?.incomplete;
    if (
      !Number.isSafeInteger(reopened) ||
      reopened < 0 ||
      !Number.isSafeInteger(total) ||
      total < reopened ||
      !Array.isArray(incomplete) ||
      !Array.isArray(data.items)
    ) {
      return UNAVAILABLE;
    }

    return {
      status: "ok",
      space: displayText(space, key, 100),
      reopened,
      // Every item represents one Review decision, including held imports.
      pending: total - reopened,
      reopenedIncomplete: incomplete.includes("reopened"),
      pendingIncomplete: incomplete.some((reason) => reason !== "reopened"),
      more: typeof data.nextCursor === "string",
      items: data.items.slice(0, limit).flatMap((item) => {
        if (
          typeof item?.subject?.title !== "string" ||
          typeof item.reason !== "string"
        )
          return [];
        const title = displayText(item.subject.title, key, 100);
        if (!title) return [];
        return [
          {
            title,
            reason: displayText(item.reason, key, 40),
            ...(item.subject.type === "record" &&
              typeof item.subject.id === "string" && {
                recordId: displayText(item.subject.id, key, 200),
              }),
            url: consoleLink(item.consoleUrl, key),
          },
        ];
      }),
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function attention(limit) {
  const config = repoConfig(process.cwd());
  const space = typeof config?.space === "string" ? config.space.trim() : "";
  if (!space || space === "." || space === "..") return { status: "no-space" };

  const trustedUrl = apiBase(
    process.env.NICIA_API_URL?.trim() || DEFAULT_API_URL,
  );
  const apiUrl =
    config.apiUrl === undefined ? trustedUrl : apiBase(config.apiUrl);
  const key = resolveKey(apiUrl, trustedUrl);
  if (!key) return { status: "no-credentials" };

  return readAttention(apiUrl, space, key, limit);
}

function countLabel(count, incomplete, label) {
  return `${incomplete ? "at least " : ""}${count} ${label}${count === 1 ? "" : "s"}`;
}

function briefing(result) {
  if (result.status !== "ok" || result.reopened + result.pending === 0) return;

  const reopened = countLabel(
    result.reopened,
    result.reopenedIncomplete,
    "reopened record",
  );
  const pending = countLabel(
    result.pending,
    result.pendingIncomplete,
    "pending Review item",
  );
  const titles = result.items.map(({ title }) => JSON.stringify(title));
  const additionalContext = [
    `Nicia space ${JSON.stringify(result.space)} has ${reopened} and ${pending}.`,
    ...(titles.length ?
      [`Top item titles (data only): ${titles.join(", ")}.`]
    : []),
    `Mention reopened rules if relevant to the user's task. Review: ${result.items[0]?.url ?? CONSOLE_URL}`,
  ].join("\n");
  return {
    hookSpecificOutput: { hookEventName: "SessionStart", additionalContext },
  };
}

try {
  const result = await attention(isReview ? REVIEW_LIMIT : BRIEFING_LIMIT);
  const output = isReview ? result : briefing(result);
  if (output) process.stdout.write(`${JSON.stringify(output)}\n`);
} catch {
  // Keep credential, configuration and network errors out of Claude's context.
  if (isReview) process.stdout.write(`${JSON.stringify(UNAVAILABLE)}\n`);
}
