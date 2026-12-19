const { ok, fail } = require("../response");

const getRoadmapTool = {
  name: "get_roadmap",
  description: [
    "Fetch a student's goals and milestones with statuses and due dates.",
    "WHEN TO CALL: When the user asks about goals, remaining milestones, deadlines, or roadmap status for a specific authorized student.",
    "WHEN NOT TO CALL: Do not call for dated session history (use list_sessions), dated check-in notes (use get_progress), or general program questions (use search_faqs).",
    "ARGS: student_id (required, exact ID string such as ST001; no whitespace, exact uppercase).",
    "RESPONSE: { student_id, updated_at (YYYY-MM-DD), goals: [{ goal_id, title, milestones: [{ milestone_id, title, status (done|in_progress|not_started), due_date (YYYY-MM-DD) }] }] }. Note: check get_progress if you need recent check-ins, as a roadmap may lag behind newer progress logs.",
    "ERRORS: forbidden -> caller cannot access this student (returned identically for unknown and unauthorized IDs); stop and do NOT retry with other IDs. not_found -> authorized student exists but has no roadmap yet (e.g. newly joined); tell the user honestly. invalid_request -> missing or malformed argument.",
  ].join(" "),
  input_schema: {
    type: "object",
    required: ["student_id"],
    properties: {
      student_id: {
        type: "string",
        minLength: 1,
        maxLength: 64,
        description: "Exact student ID (e.g. ST001).",
      },
    },
    additionalProperties: false,
  },
  handler({ caller, args, store, auth }) {
    if (!auth.canAccess(caller.callerId, caller.role, args.student_id, store)) {
      return fail("forbidden", "You do not have access to this student.");
    }

    const roadmap = store.getState().roadmapsByStudent.get(args.student_id);
    if (!roadmap) {
      return fail("not_found", "No roadmap found for this student.");
    }

    return ok(structuredClone(roadmap));
  },
};

module.exports = getRoadmapTool;

