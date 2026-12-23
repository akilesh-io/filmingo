// Browser-facing protections for every API response.
const config = require("../config");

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

module.exports = { corsOptions, securityHeaders, allowSocketRequest };
