const { ok, fail } = require("../response");

const logFeedbackTool = {
  name: "log_feedback",
  description: "Record feedback or a complaint regarding a student's experience.",
  input_schema: {
    type: "object",
    required: ["student_id", "text"],
    properties: {
      student_id: {
        type: "string",
        minLength: 1,
        maxLength: 64,
        description: "Exact student ID (e.g. ST010).",
      },
      text: {
        type: "string",
        minLength: 1,
        maxLength: 2000,
        description: "Plain-text feedback or complaint (max 2000 characters).",
      },
    },
    additionalProperties: false,
  },
  handler({ caller, args, store, time, auth }) {
    if (!auth.canAccess(caller.callerId, caller.role, args.student_id, store)) {
      return fail("forbidden", "You do not have access to this student.");
    }

    const text = args.text.trim();
    if (text.length === 0) {
      return fail("invalid_request", "'text' must not be empty or whitespace only.");
    }

    const state = store.getState();
    const actionKey = JSON.stringify({
      tool: "log_feedback",
      caller_id: caller.callerId,
      role: caller.role,
      student_id: args.student_id,
      text,
    });
    if (state.completedActions.has(actionKey)) {
      return state.completedActions.get(actionKey);
    }

    const feedbackId = `FB-${String(state.nextFeedbackSeq).padStart(4, "0")}`;
    state.nextFeedbackSeq += 1;

    const result = ok({
      feedback: {
        feedback_id: feedbackId,
        student_id: args.student_id,
      },
    });

    state.completedActions.set(actionKey, result);
    store.appendActionLog({
      timestamp: time.getNowIso(),
      tool: "log_feedback",
      caller_id: caller.callerId,
      role: caller.role,
      args,
      result,
    });

    return result;
  },
};

module.exports = logFeedbackTool;
