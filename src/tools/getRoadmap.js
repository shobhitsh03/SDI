const { ok, fail } = require("../response");

const getRoadmapTool = {
  name: "get_roadmap",
  description: "Return a student's goals and milestones with statuses and due dates.",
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

