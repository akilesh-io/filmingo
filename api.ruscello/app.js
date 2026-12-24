const express = require("express");
const cors = require("cors");
const { db } = require("./db");
const apiV1 = require("./routes/v1");
const { pruneJsonCache } = require("./lib/cachedJson");
const { pruneImageCache } = require("./lib/media");
const { noteError, requestLog } = require("./lib/requestLog");
const { corsOptions, securityHeaders } = require("./lib/security");

const app = express();
app.disable("x-powered-by");

app.use(requestLog);
app.use(securityHeaders);
app.use(cors(corsOptions));
app.use(express.json({ limit: "16kb" }));

app.get("/", (req, res) => {
  try {
    db.prepare("SELECT 1").get();
    res.json({ status: "ok", db: "ok" });
  } catch (err) {
    console.error(`[db] health check failed: ${err.message}`);
    res.status(503).json({ status: "error", db: "unavailable" });
  }
});

app.use("/api/v1", apiV1);

// Drop stale cached provider responses and images, now and then once a day.
function pruneCaches() {
  pruneJsonCache();
  pruneImageCache().catch((err) => console.warn(`[media] prune failed: ${err.message}`));
}
pruneCaches();
setInterval(pruneCaches, 24 * 60 * 60 * 1000).unref();

app.use((req, res) => {
  res.status(404).json({ error: "Not found" });
});

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err); // e.g. a proxied download failed mid-stream
  const status = err.status || 500;
  // Shown in the request's log block (with the stack for server errors).
  const logged = noteError(err);
  if (!logged && status >= 500) console.error(`[api] ${req.method} ${req.originalUrl}: ${err.message}`);
  // Errors we raise on purpose carry a status and a message meant for the client; anything
  // unexpected may describe server internals, so the client gets a generic message.
  const message = err.status ? err.message : "Something went wrong";
  res.set("Cache-Control", "no-store").status(status).json({ error: message });
});

module.exports = app;
