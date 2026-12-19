const express = require("express");
const store = require("./store");
const auth = require("./auth");
const time = require("./time");
const { ok, fail } = require("./response");
const { validateEnvelope, validateAgainstSchema } = require("./validation");
const { getTool, listToolDefs } = require("./tools");

const app = express();

app.use(express.json({ limit: "64kb" }));

// Handle malformed JSON or oversized bodies with the standard JSON error envelope.
app.use((err, _req, res, next) => {
  if (err && err.type === "entity.parse.failed") {
    return res.status(400).json(fail("invalid_request", "Malformed JSON request body."));
  }
  if (err && err.type === "entity.too.large") {
    return res.status(413).json(fail("invalid_request", "Request body is too large."));
  }
  return next(err);
});

app.get("/tools", (_req, res) => {
  return res.status(200).json(ok({ tools: listToolDefs() }));
});

app.post("/reset", (_req, res) => {
  store.reset();
  return res.status(200).json(ok({ reset: true }));
});

app.post("/tools/:name", (req, res) => {
  const tool = getTool(req.params.name);
  if (!tool) {
    return res.status(200).json(fail("not_found", `Unknown tool '${req.params.name}'.`));
  }

  const envelopeError = validateEnvelope(req.body);
  if (envelopeError) {
    return res.status(200).json(fail("invalid_request", envelopeError));
  }

  const { caller_id, role, args } = req.body;
  const caller = auth.authenticate(caller_id, role, store);
  if (!caller) {
    return res.status(200).json(fail("forbidden", "Unauthorized caller or role."));
  }

  const argsError = validateAgainstSchema(args, tool.input_schema);
  if (argsError) {
    return res.status(200).json(fail("invalid_request", argsError));
  }

  try {
    const result = tool.handler({ caller, args, store, time, auth });
    return res.status(200).json(result);
  } catch (err) {
    console.error(`Tool '${tool.name}' failed:`, err.message);
    return res.status(200).json(fail("invalid_request", "Unable to process request."));
  }
});

// Fallback for unknown routes — always return JSON, never HTML.
app.use((_req, res) => {
  return res.status(404).json(fail("not_found", "Endpoint not found."));
});

// Final safety-net error handler so Express never leaks HTML stack traces.
app.use((err, _req, res, _next) => {
  console.error("Unhandled error:", err.message);
  return res.status(500).json(fail("invalid_request", "Internal server error."));
});

module.exports = app;

