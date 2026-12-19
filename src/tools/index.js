// Central tool registry (Map avoids prototype key collisions like "__proto__").
const tools = new Map();

function registerTool(def) {
  tools.set(def.name, def);
}

function getTool(name) {
  return tools.get(name) || null;
}

function listToolDefs() {
  return Array.from(tools.values()).map(({ name, description, input_schema }) => ({
    name,
    description,
    input_schema,
  }));
}

module.exports = {
  registerTool,
  getTool,
  listToolDefs,
};

