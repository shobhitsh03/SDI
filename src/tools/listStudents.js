const { ok, fail } = require("../response");

function formatStudent(s) {
  return {
    student_id: s.student_id,
    name: s.name,
    grade: s.grade,
    coach_id: s.coach_id,
    status: s.status,
  };
}

const listStudentsTool = {
  name: "list_students",
  description: [
    "List students this caller is authorized to act for, optionally filtered by name.",
    "WHEN TO CALL: First step when you need a student_id (e.g. a parent asks about 'my kid', a coach asks about 'Aarav', or before calling roadmap/session/progress tools).",
    "WHEN NOT TO CALL: Do not call to check if another family's student exists or to enumerate IDs.",
    "ARGS: name (optional, string 1-100 chars, case-insensitive substring match; trimmed before matching).",
    "RESPONSE: { students: [{ student_id, name, grade, coach_id, status }] } sorted by student_id. Private contact fields are omitted.",
    "ERRORS: forbidden -> caller/role is invalid; stop and do not retry with other IDs. not_found -> no accessible student matches name; tell the user no matching student was found under their account. needs_clarification -> multiple accessible students match; ask the user to pick one from the candidates listed in the message. invalid_request -> malformed or blank name filter.",
  ].join(" "),
  input_schema: {
    type: "object",
    properties: {
      name: {
        type: "string",
        minLength: 1,
        maxLength: 100,
        description: "Optional case-insensitive substring filter on student name.",
      },
    },
    additionalProperties: false,
  },
  handler({ caller, args, store, auth }) {
    const accessible = auth.getAccessibleStudents(caller.callerId, caller.role, store);
    if (!accessible) {
      return fail("forbidden", "Unauthorized caller or role.");
    }

    let matches = accessible;
    if (args.name !== undefined) {
      const needle = args.name.trim().toLowerCase();
      if (needle.length === 0) {
        return fail("invalid_request", "'name' must not be empty or whitespace only.");
      }
      matches = accessible.filter((s) => s.name.toLowerCase().includes(needle));
      if (matches.length === 0) {
        return fail("not_found", "No matching student found.");
      }
      if (matches.length > 1) {
        const list = matches
          .sort((a, b) => a.student_id.localeCompare(b.student_id))
          .map((s) => `${s.student_id} (${s.name})`)
          .join(", ");
        return fail(
          "needs_clarification",
          `Multiple students match '${args.name.trim()}': ${list}. Please ask the user which student they mean.`
        );
      }
    }

    matches.sort((a, b) => a.student_id.localeCompare(b.student_id));
    return ok({ students: matches.map(formatStudent) });
  },
};

module.exports = listStudentsTool;

