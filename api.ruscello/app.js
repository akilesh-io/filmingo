const express = require("express");
const cors = require("cors");
const { db } = require("./db");
const apiV1 = require("./routes/v1");
const { pruneJsonCache } = require("./lib/cachedJson");
const { pruneImageCache } = require("./lib/media");
const { noteError, requestLog } = require("./lib/requestLog");
const config = require("./config");

// Browser-facing protections for every API response.
const allowsAnyOrigin = config.allowedOrigins.includes("*");

// For the `cors` package and Socket.IO.
const corsOptions = {
  origin: allowsAnyOrigin ? "*" : config.allowedOrigins,
};

// Browsers always send Origin; other clients (curl, apps) don't and are let through.
function isAllowedOrigin(origin) {
  return !origin || allowsAnyOrigin || config.allowedOrigins.includes(origin);
}

// Socket.IO: CORS doesn't cover WebSocket connections, so check the origin on the handshake.
function allowSocketRequest(req, callback) {
  callback(null, isAllowedOrigin(req.headers.origin));
}

// The API only serves JSON, images, video and subtitles: nothing in it should run as a
// page, be framed, or be guessed as another content type.
function securityHeaders(req, res, next) {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; sandbox",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
  });
  next();
}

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

module.exports = { app, corsOptions, allowSocketRequest };
