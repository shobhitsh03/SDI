const { ok, fail } = require("../response");
const { formatSession } = require("./listSessions");

const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const MAX_RESCHEDULES_PER_MONTH = 3; // Per FAQ F017 (2026-09-01)
const WINTER_BREAK_START = "2026-12-30"; // Per FAQ F016 (2026-11-15)
const WINTER_BREAK_END = "2027-01-03";

const rescheduleSessionTool = {
  name: "reschedule_session",
  description:
    "Reschedule a scheduled future mentor session for a student. Allowed for parents and coaches only.",
  input_schema: {
    type: "object",
    required: ["session_id", "new_datetime"],
    properties: {
      session_id: {
        type: "string",
        minLength: 1,
        maxLength: 64,
        description: "Exact session ID (e.g. S005).",
      },
      new_datetime: {
        type: "string",
        minLength: 1,
        maxLength: 64,
        description:
          "New start time as ISO-8601 with explicit timezone offset (e.g. 2026-12-28T17:30:00+05:30 or Z).",
      },
    },
    additionalProperties: false,
  },
  handler({ caller, args, store, time, auth }) {
    // Only parents and coaches may reschedule (minors cannot move sessions alone).
    if (caller.role === "teen") {
      return fail(
        "forbidden",
        "Teens cannot reschedule sessions directly. Please ask a parent or coach."
      );
    }

    const state = store.getState();
    const session = state.sessionsById.get(args.session_id);
    // Identical error for nonexistent and unauthorized sessions prevents ID probing.
    if (!session || !auth.canAccess(caller.callerId, caller.role, session.student_id, store)) {
      return fail("forbidden", "You do not have access to this session.");
    }

    const parsedNew = time.parseStrictDateTime(args.new_datetime);
    if (!parsedNew) {
      return fail(
        "invalid_request",
        "'new_datetime' must be a valid ISO-8601 datetime with an explicit timezone offset (e.g. 2026-12-28T17:30:00+05:30)."
      );
    }

    // Idempotency: repeating the exact same successful reschedule returns the prior result without re-logging.
    const actionKey = JSON.stringify({
      tool: "reschedule_session",
      caller_id: caller.callerId,
      role: caller.role,
      session_id: args.session_id,
      new_datetime: parsedNew.isoIst,
    });
    if (state.completedActions.has(actionKey)) {
      return state.completedActions.get(actionKey);
    }

    if (session.status !== "scheduled") {
      return fail(
        "invalid_request",
        `Cannot reschedule a session with status '${session.status}'.`
      );
    }

    const nowMs = time.getNowMs();
    const currentStartMs = Date.parse(session.start);
    if (currentStartMs <= nowMs) {
      return fail("invalid_request", "Cannot reschedule a session that is in the past.");
    }
    if (currentStartMs - nowMs < TWELVE_HOURS_MS) {
      return fail(
        "invalid_request",
        "Sessions require at least 12 hours' notice to reschedule."
      );
    }

    if (parsedNew.ms <= nowMs) {
      return fail("invalid_request", "'new_datetime' must be in the future.");
    }
    if (parsedNew.ms - nowMs < TWELVE_HOURS_MS) {
      return fail(
        "invalid_request",
        "'new_datetime' must be at least 12 hours from now."
      );
    }
    if (parsedNew.ms === currentStartMs) {
      return fail(
        "invalid_request",
        "'new_datetime' is the same as the session's current time."
      );
    }

    const newIstDate = time.toIstDate(parsedNew.ms);
    if (newIstDate >= WINTER_BREAK_START && newIstDate <= WINTER_BREAK_END) {
      return fail(
        "invalid_request",
        `Cannot reschedule during the winter break (${WINTER_BREAK_START} to ${WINTER_BREAK_END}).`
      );
    }

    const currentMonth = time.getTodayDate().slice(0, 7);
    const usedThisMonth = state.rescheduleHistory.filter(
      (r) => r.student_id === session.student_id && r.month === currentMonth
    ).length;
    if (usedThisMonth >= MAX_RESCHEDULES_PER_MONTH) {
      return fail(
        "invalid_request",
        `This student has reached the limit of ${MAX_RESCHEDULES_PER_MONTH} reschedules this month.`
      );
    }

    // Check clashes against other non-cancelled sessions for the same student or mentor.
    const newStart = parsedNew.ms;
    const newEnd = newStart + session.duration_min * MINUTE_MS;
    for (const other of state.sessionsById.values()) {
      if (other.session_id === session.session_id) continue;
      if (other.status === "cancelled") continue;
      const otherStart = Date.parse(other.start);
      const otherEnd = otherStart + other.duration_min * MINUTE_MS;
      if (newStart < otherEnd && otherStart < newEnd) {
        if (other.student_id === session.student_id) {
          return fail(
            "invalid_request",
            "The new time clashes with another session for this student."
          );
        }
        if (session.mentor_id && other.mentor_id === session.mentor_id) {
          // Do not reveal which other student holds the mentor's slot.
          return fail(
            "invalid_request",
            "The mentor is unavailable at the requested time."
          );
        }
      }
    }

    session.start = parsedNew.isoIst;
    state.rescheduleHistory.push({
      student_id: session.student_id,
      month: currentMonth,
    });

    const result = ok({ session: formatSession(session, caller.role) });
    state.completedActions.set(actionKey, result);
    store.appendActionLog({
      timestamp: time.getNowIso(),
      tool: "reschedule_session",
      caller_id: caller.callerId,
      role: caller.role,
      args,
      result,
    });

    return result;
  },
};

module.exports = rescheduleSessionTool;
