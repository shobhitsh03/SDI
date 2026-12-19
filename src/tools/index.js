// Central tool registry (Map avoids prototype key collisions like "__proto__").
const listStudentsTool = require("./listStudents");
const getRoadmapTool = require("./getRoadmap");
const listSessionsTool = require("./listSessions");
const getProgressTool = require("./getProgress");
const searchFaqsTool = require("./searchFaqs");
const rescheduleSessionTool = require("./rescheduleSession");
const escalateToCoachTool = require("./escalateToCoach");
const logFeedbackTool = require("./logFeedback");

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

registerTool(listStudentsTool);
registerTool(getRoadmapTool);
registerTool(listSessionsTool);
registerTool(getProgressTool);
registerTool(searchFaqsTool);
registerTool(rescheduleSessionTool);
registerTool(escalateToCoachTool);
registerTool(logFeedbackTool);

module.exports = {
  registerTool,
  getTool,
  listToolDefs,
};
