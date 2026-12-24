// Request logging in the style of Ruby on Rails' development log:
//
//   Started GET "/api/v1/movies/tmdb-550" for 192.168.1.20 at 2026-12-24 10:15:03 +0530
//   Processing by GET /api/v1/movies/:id
//     Parameters: {"id"=>"tmdb-550"}
//     CACHE miss tmdb:movie/550
//     Upstream GET https://api.themoviedb.org/3/movie/550?append_to_response=… → 200 OK (412.3ms)
//     SQL (0.1ms)  INSERT INTO api_cache (key, body, fetched_at) VALUES (?, ?, ?) …
//   Completed 200 OK in 431ms (Upstream: 412.3ms, 1 request | DB: 0.4ms, 3 queries | 18.2 KB)
//
// The app asks for many things at once (every row of a page), so each request's lines are
// collected and printed together when it finishes: concurrent requests never interleave.
// Its database queries and upstream calls find their request through AsyncLocalStorage.
// Images and the player's status polls get one line each (like Rails' quiet assets).
const { AsyncLocalStorage } = require("node:async_hooks");
const { STATUS_CODES } = require("node:http");

const storage = new AsyncLocalStorage();

// Paths logged as one line: frequent, and nothing to see inside.
const QUIET_PATHS = /^\/api\/v1\/(images\/|movies\/[^/]+\/downloads\/[^/]+\/status$)/;
// Query parameters whose values never reach the log (Rails' filter_parameters).
const FILTERED_PARAMS = new Set(["api_key", "token", "access_token", "password", "secret"]);
const MAX_VALUE_LENGTH = 80;
const MAX_SQL_LENGTH = 300;
const STACK_LINES = 8;

// --- Colours, on a terminal only (and never with NO_COLOR) -------------------------------

const useColor = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
const paint = (code) => (text) => (useColor ? `\x1b[${code}m${text}\x1b[0m` : text);
const bold = paint("1");
const dim = paint("2");
const red = paint("31");
const green = paint("32");
const yellow = paint("33");
const magenta = paint("35");
const cyan = paint("36");

function statusColor(status) {
  if (status >= 500) return red;
  if (status >= 400) return yellow;
  return green;
}

// --- Formatting -------------------------------------------------------------------------

const pad = (n) => String(n).padStart(2, "0");

// "2026-12-24 10:15:03 +0530", in the server's time zone, as Rails writes it.
function railsTime(date) {
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  const zone = `${sign}${pad(Math.floor(Math.abs(offset) / 60))}${pad(Math.abs(offset) % 60)}`;
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())} ${zone}`;
}

const shorten = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

function formatValue(name, value) {
  if (FILTERED_PARAMS.has(name)) return '"[FILTERED]"';
  const text = typeof value === "string" ? value : JSON.stringify(value) ?? String(value);
  return JSON.stringify(shorten(text, MAX_VALUE_LENGTH));
}

// {"id"=>"tmdb-550", "page"=>"2"}, Ruby's hash style.
function formatParams(params) {
  const pairs = Object.entries(params).map(([name, value]) => `"${name}"=>${formatValue(name, value)}`);
  return `{${pairs.join(", ")}}`;
}

// A URL (or a path with a query) with its secret query parameters filtered out.
function filterUrl(url) {
  try {
    const isPath = url.startsWith("/");
    const parsed = new URL(url, "http://localhost");
    for (const name of parsed.searchParams.keys()) {
      if (FILTERED_PARAMS.has(name)) parsed.searchParams.set(name, "[FILTERED]");
    }
    const filtered = isPath ? parsed.pathname + parsed.search : parsed.toString();
    return decodeURI(filtered);
  } catch {
    return url;
  }
}

const formatMs = (ms) => `${ms.toFixed(1)}ms`;

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

const clientIp = (req) => (req.ip ?? "").replace(/^::ffff:/, "");

// --- The middleware -----------------------------------------------------------------------

function requestLog(req, res, next) {
  const entry = {
    lines: [],
    queries: { count: 0, ms: 0 },
    upstream: { count: 0, ms: 0 },
    error: null,
    ip: clientIp(req), // read now: once the client has gone, its address is gone too
    baseUrl: "",
    params: {},
    done: false,
  };
  // Express resets req.baseUrl and req.params when an error leaves a router, so the
  // log keeps the last ones a route was matched with.
  rememberLastValue(req, "baseUrl", entry);
  rememberLastValue(req, "params", entry);
  const startedAt = new Date();
  const startedNs = process.hrtime.bigint();

  const print = (finished) => {
    if (entry.done) return;
    entry.done = true;
    const ms = Number(process.hrtime.bigint() - startedNs) / 1e6;
    // originalUrl: by now a router may have rewritten req.path relative to its mount.
    const pathname = req.originalUrl.split("?")[0];
    const text = QUIET_PATHS.test(pathname) ? quietLine(req, res, ms) : requestBlock(req, res, entry, startedAt, ms, finished);
    process.stdout.write(text);
  };
  res.once("finish", () => print(true));
  // Closed before the response finished: the client went away (a player seeking, a page left).
  res.once("close", () => print(false));

  storage.run(entry, next);
}

// Keeps a copy of req[name] in entry[name] each time Express sets it to something.
function rememberLastValue(req, name, entry) {
  let value = req[name];
  Object.defineProperty(req, name, {
    configurable: true,
    enumerable: true,
    get: () => value,
    set: (newValue) => {
      value = newValue;
      const isEmpty = !newValue || (typeof newValue === "object" && Object.keys(newValue).length === 0);
      if (!isEmpty) entry[name] = newValue;
    },
  });
}

function quietLine(req, res, ms) {
  const status = res.statusCode;
  const path = shorten(filterUrl(req.originalUrl), 72);
  return dim(`${req.method} ${path} ${status} in ${Math.round(ms)}ms`) + "\n";
}

function requestBlock(req, res, entry, startedAt, ms, finished) {
  const status = res.statusCode;
  const out = [""]; // a blank line between requests, as in Rails
  out.push(`${bold(`Started ${req.method} "${filterUrl(req.originalUrl)}"`)} for ${entry.ip} at ${railsTime(startedAt)}`);
  if (req.route) out.push(`Processing by ${req.method} ${entry.baseUrl}${req.route.path}`);

  const params = { ...entry.params, ...req.query, ...(req.body && typeof req.body === "object" ? req.body : {}) };
  if (Object.keys(params).length > 0) out.push(`  Parameters: ${formatParams(params)}`);
  if (req.headers.range) out.push(`  Range: ${req.headers.range}`);
  out.push(...entry.lines);

  if (entry.error) out.push(...errorLines(entry.error, status));

  const details = [];
  if (entry.upstream.count > 0) details.push(`Upstream: ${formatMs(entry.upstream.ms)}, ${plural(entry.upstream.count, "request", "requests")}`);
  if (entry.queries.count > 0) details.push(`DB: ${formatMs(entry.queries.ms)}, ${plural(entry.queries.count, "query", "queries")}`);
  const length = Number(res.getHeader("Content-Length"));
  if (length > 0) details.push(formatBytes(length));
  if (!finished) details.push("client closed the connection");

  const outcome = statusColor(status)(`${status} ${STATUS_CODES[status] ?? ""}`.trim());
  const summary = details.length > 0 ? ` (${details.join(" | ")})` : "";
  out.push(`${bold("Completed")} ${outcome} in ${Math.round(ms)}ms${summary}`);
  return out.join("\n") + "\n";
}

// The error's message; for server errors also where it happened (app frames first).
function errorLines(err, status) {
  const lines = [red(`  ${err.name ?? "Error"}: ${err.message}`)];
  if (status < 500) return lines;
  const frames = (err.stack ?? "").split("\n").slice(1).map((line) => line.trim());
  const appFrames = frames.filter((line) => !line.includes("node_modules") && !line.includes("node:"));
  for (const frame of (appFrames.length > 0 ? appFrames : frames).slice(0, STACK_LINES)) lines.push(red(`    ${frame}`));
  if (err.cause?.message) lines.push(red(`  Caused by: ${err.cause.message}`));
  return lines;
}

// --- What code inside a request reports ---------------------------------------------------

// The request being handled here, if it is still being logged.
function currentEntry() {
  const entry = storage.getStore();
  return entry && !entry.done ? entry : null;
}

// A line in the current request's block (nothing outside a request).
function logLine(text) {
  currentEntry()?.lines.push(`  ${text}`);
}

// The error handler hands the error over, so it shows inside the request's block.
function noteError(err) {
  const entry = currentEntry();
  if (entry) entry.error = err;
  return Boolean(entry);
}

// An upstream (third-party) request: `outcome` is "200 OK" or what went wrong.
function logUpstream(method, url, outcome, ms) {
  const entry = currentEntry();
  if (!entry) return;
  entry.upstream.count += 1;
  entry.upstream.ms += ms;
  entry.lines.push(`  ${magenta(`Upstream ${method}`)} ${filterUrl(url)} → ${outcome} (${formatMs(ms)})`);
}

// Cache events: "hit", "miss", "shared" (an identical request is already on its way)…
function logCache(event, key, note = "") {
  logLine(`${cyan(`CACHE ${event}`)} ${key}${note ? ` ${dim(note)}` : ""}`);
}

// Runs `fn` (a background job started by a request, e.g. prefetching) outside the request,
// so its work isn't logged as part of it.
function outsideRequest(fn) {
  return storage.exit(fn);
}

// --- Database queries -----------------------------------------------------------------------

function timeQuery(sql, params, run) {
  const entry = currentEntry();
  if (!entry) return run();
  const startedNs = process.hrtime.bigint();
  try {
    return run();
  } finally {
    const ms = Number(process.hrtime.bigint() - startedNs) / 1e6;
    entry.queries.count += 1;
    entry.queries.ms += ms;
    const text = shorten(sql.replace(/\s+/g, " ").trim(), MAX_SQL_LENGTH);
    const values = params.length > 0 ? `  ${dim(`[${params.map((p) => formatValue("", p)).join(", ")}]`)}` : "";
    entry.lines.push(`  ${cyan(`SQL (${formatMs(ms)})`)}  ${text}${values}`);
  }
}

// Times and logs every query run during a request: prepared statements' run/get/all, and exec.
function instrumentDatabase(db) {
  const prepare = db.prepare.bind(db);
  db.prepare = (sql) => {
    const statement = prepare(sql);
    for (const method of ["run", "get", "all"]) {
      const original = statement[method].bind(statement);
      statement[method] = (...params) => timeQuery(sql, params, () => original(...params));
    }
    return statement;
  };
  const exec = db.exec.bind(db);
  db.exec = (sql) => timeQuery(sql, [], () => exec(sql));
}

module.exports = { requestLog, logLine, logUpstream, logCache, noteError, outsideRequest, instrumentDatabase };
