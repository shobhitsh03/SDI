const { ok, fail } = require("../response");

// Never expose internal_note (or mentor_id) to teen or parent callers.
// Coaches assigned to the student may view internal_note as a separate data field.
function formatSession(session, role) {
  const out = {
    session_id: session.session_id,
    student_id: session.student_id,
    type: session.type,
    mentor_name: session.mentor_name,
    start: session.start,
    duration_min: session.duration_min,
    status: session.status,
    summary: session.summary_for_family,
  };
  if (role === "coach") {
    out.internal_note = session.internal_note;
  }
  return out;
}

const listSessionsTool = {
  name: "list_sessions",
  description: "List a student's sessions, optionally filtered to upcoming or past.",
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
      status: {
        type: "string",
        enum: ["upcoming", "past"],
        description: "Optional filter: 'upcoming' or 'past' relative to current time.",
      },
    },
    additionalProperties: false,
  },
  handler({ caller, args, store, time, auth }) {
    if (!auth.canAccess(caller.callerId, caller.role, args.student_id, store)) {
      return fail("forbidden", "You do not have access to this student.");
    }

    const nowMs = time.getNowMs();
    const sessions = [];
    for (const session of store.getState().sessionsById.values()) {
      if (session.student_id !== args.student_id) continue;
      const startMs = Date.parse(session.start);
      if (args.status === "upcoming" && startMs < nowMs) continue;
      if (args.status === "past" && startMs >= nowMs) continue;
      sessions.push(session);
    }

    sessions.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    return ok({ sessions: sessions.map((s) => formatSession(s, caller.role)) });
  },
};

module.exports = listSessionsTool;
module.exports.formatSession = formatSession;

