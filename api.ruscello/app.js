const express = require("express");
const cors = require("cors");
const logger = require("morgan");
const { db } = require("./db");
const apiV1 = require("./routes/v1");
const { pruneJsonCache } = require("./lib/cachedJson");
const { pruneImageCache } = require("./lib/media");

const app = express();

app.use(logger("dev"));
app.use(cors());
app.use(express.json());

app.get("/", (req, res) => {
  try {
    db.prepare("SELECT 1").get();
    res.json({ status: "ok", db: "ok" });
  } catch (err) {
    res.status(503).json({ status: "error", db: err.message });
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
  if (status >= 500) console.error(`[api] ${req.method} ${req.originalUrl}: ${err.message}`);
  res.set("Cache-Control", "no-store").status(status).json({ error: err.message });
});

module.exports = app;
