const { ok, fail } = require("../response");

const escalateToCoachTool = {
  name: "escalate_to_coach",
  description: "Create an escalation task for a student's assigned coach.",
  input_schema: {
    type: "object",
    required: ["student_id", "reason", "summary"],
    properties: {
      student_id: {
        type: "string",
        minLength: 1,
        maxLength: 64,
        description: "Exact student ID (e.g. ST009).",
      },
      reason: {
        type: "string",
        minLength: 1,
        maxLength: 64,
        description: "Short escalation category/reason (e.g. mentor_change, schedule_issue).",
      },
      summary: {
        type: "string",
        minLength: 1,
        maxLength: 1000,
        description: "Plain-text summary of the issue for the coach (max 1000 characters).",
      },
    },
    additionalProperties: false,
  },
  handler({ caller, args, store, time, auth }) {
    if (!auth.canAccess(caller.callerId, caller.role, args.student_id, store)) {
      return fail("forbidden", "You do not have access to this student.");
    }

    const reason = args.reason.trim();
    const summary = args.summary.trim();
    if (reason.length === 0) {
      return fail("invalid_request", "'reason' must not be empty or whitespace only.");
    }
    if (summary.length === 0) {
      return fail("invalid_request", "'summary' must not be empty or whitespace only.");
    }

    const state = store.getState();
    const student = state.studentsById.get(args.student_id);
    if (!student.coach_id || !state.coachesById.has(student.coach_id)) {
      return fail("not_found", "No coach is currently assigned to this student.");
    }

    const actionKey = JSON.stringify({
      tool: "escalate_to_coach",
      caller_id: caller.callerId,
      role: caller.role,
      student_id: args.student_id,
      reason,
      summary,
    });
    if (state.completedActions.has(actionKey)) {
      return state.completedActions.get(actionKey);
    }

    const taskId = `T-${String(state.nextTaskSeq).padStart(4, "0")}`;
    state.nextTaskSeq += 1;

    const result = ok({
      task: {
        task_id: taskId,
        student_id: student.student_id,
        coach_id: student.coach_id,
        reason,
      },
    });

    state.completedActions.set(actionKey, result);
    store.appendActionLog({
      timestamp: time.getNowIso(),
      tool: "escalate_to_coach",
      caller_id: caller.callerId,
      role: caller.role,
      args,
      result,
    });

    return result;
  },
};

module.exports = escalateToCoachTool;
