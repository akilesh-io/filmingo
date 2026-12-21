const express = require("express");
const cors = require("cors");
const logger = require("morgan");
const { db } = require("./db");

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

app.use((req, res) => {
  res.status(404).json({ error: "Not found" });
});

app.use((err, req, res, next) => {
  res.status(err.status || 500).json({ error: err.message });
});

module.exports = app;
