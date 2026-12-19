function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// Validate the outer POST /tools/:name request body.
// Note: unknown role values are accepted as strings here so auth.js returns "forbidden"
// uniformly for unknown caller, unknown role, and role mismatch.
function validateEnvelope(body) {
  if (!isPlainObject(body)) {
    return "Request body must be a JSON object.";
  }
  if (typeof body.caller_id !== "string" || body.caller_id.length === 0 || body.caller_id.length > 64) {
    return "caller_id must be a non-empty string.";
  }
  if (typeof body.role !== "string" || body.role.length === 0 || body.role.length > 32) {
    return "role must be a non-empty string.";
  }
  if (!isPlainObject(body.args)) {
    return "args must be a JSON object.";
  }
  return null;
}

// Minimal, strict JSON Schema validator shared directly with GET /tools.
function validateAgainstSchema(value, schema, path = "args") {
  if (schema.type === "object") {
    if (!isPlainObject(value)) {
      return `${path} must be an object.`;
    }
    if (Array.isArray(schema.required)) {
      for (const key of schema.required) {
        if (!Object.hasOwn(value, key)) {
          return `Missing required argument '${key}'.`;
        }
      }
    }
    const props = schema.properties || {};
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        if (!Object.hasOwn(props, key)) {
          return `Unknown argument '${key}'.`;
        }
      }
    }
    for (const [key, propSchema] of Object.entries(props)) {
      if (Object.hasOwn(value, key)) {
        const err = validateAgainstSchema(value[key], propSchema, key);
        if (err) return err;
      }
    }
    return null;
  }

  if (schema.type === "string") {
    if (typeof value !== "string") {
      return `'${path}' must be a string.`;
    }
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      return `'${path}' must be at least ${schema.minLength} character(s).`;
    }
    if (schema.maxLength !== undefined && value.length > schema.maxLength) {
      return `'${path}' must be at most ${schema.maxLength} characters.`;
    }
    if (schema.enum && !schema.enum.includes(value)) {
      return `'${path}' must be one of: ${schema.enum.join(", ")}.`;
    }
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) {
      return `'${path}' has an invalid format.`;
    }
    return null;
  }

  return `Unsupported schema type for '${path}'.`;
}

module.exports = {
  isPlainObject,
  validateEnvelope,
  validateAgainstSchema,
};

