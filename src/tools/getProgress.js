const { ok, fail } = require("../response");

function formatProgressEntry(entry) {
  return {
    log_id: entry.log_id,
    student_id: entry.student_id,
    date: entry.date,
    text: entry.text,
  };
}

const getProgressTool = {
  name: "get_progress",
  description: "Return dated progress log entries for a student within an inclusive date range.",
  input_schema: {
    type: "object",
    required: ["student_id"],
    properties: {
      student_id: {
        type: "string",
        minLength: 1,
        maxLength: 64,
        description: "Exact student ID (e.g. ST012).",
      },
      from: {
        type: "string",
        pattern: "^\\d{4}-\\d{2}-\\d{2}$",
        description: "Optional inclusive start date (YYYY-MM-DD).",
      },
      to: {
        type: "string",
        pattern: "^\\d{4}-\\d{2}-\\d{2}$",
        description: "Optional inclusive end date (YYYY-MM-DD).",
      },
    },
    additionalProperties: false,
  },
  handler({ caller, args, store, time, auth }) {
    if (!auth.canAccess(caller.callerId, caller.role, args.student_id, store)) {
      return fail("forbidden", "You do not have access to this student.");
    }

    const from = args.from !== undefined ? time.parseDateOnly(args.from) : null;
    const to = args.to !== undefined ? time.parseDateOnly(args.to) : null;

    if (args.from !== undefined && !from) {
      return fail("invalid_request", "'from' must be a valid calendar date (YYYY-MM-DD).");
    }
    if (args.to !== undefined && !to) {
      return fail("invalid_request", "'to' must be a valid calendar date (YYYY-MM-DD).");
    }
    if (from && to && from > to) {
      return fail("invalid_request", "'from' date cannot be after 'to' date.");
    }

    const allEntries = store.getState().progressByStudent.get(args.student_id) || [];
    const filtered = allEntries.filter((entry) => {
      if (from && entry.date < from) return false;
      if (to && entry.date > to) return false;
      return true;
    });

    return ok({ entries: filtered.map(formatProgressEntry) });
  },
};

module.exports = getProgressTool;

