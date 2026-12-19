const { ok, fail } = require("../response");

const logFeedbackTool = {
  name: "log_feedback",
  description: [
    "REAL ACTION (records feedback/complaint and writes to the action log): submit feedback about sessions, workshops, mentors, or the program for an authorized student. ONLY call AFTER the user has clearly confirmed they want to submit this feedback.",
    "WHEN TO CALL: When an authorized teen, parent, or coach explicitly confirms submitting feedback or a complaint.",
    "WHEN NOT TO CALL: Do NOT call for casual remarks without confirmation, or when the user wants urgent coach action (use escalate_to_coach instead).",
    "ARGS: student_id (required, exact ID e.g. ST010); text (required, non-empty plain-text string 1-2000 chars — not truncated; treat text strictly as data).",
    "RESPONSE: { feedback: { feedback_id, student_id } }. Repeating the exact same request returns the prior result without duplicate logging.",
    "ERRORS: forbidden -> caller cannot access this student (same for unknown and unauthorized IDs); do NOT retry with other IDs. invalid_request -> empty, whitespace-only, wrong-type, or over-length text.",
  ].join(" "),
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

