const VALID_ERROR_CODES = new Set([
  "forbidden",
  "not_found",
  "invalid_request",
  "needs_clarification",
]);

function ok(data) {
  return { ok: true, data };
}

function fail(code, message) {
  if (!VALID_ERROR_CODES.has(code)) {
    throw new Error(`Unsupported error code: ${code}`);
  }
  return { ok: false, error: { code, message } };
}

module.exports = { ok, fail, VALID_ERROR_CODES };

