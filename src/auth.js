const VALID_ROLES = new Set(["teen", "parent", "coach"]);

// Verify that callerId exists in the record table matching role.
// Exact string match only (Map.get), so wrong-case, whitespace, or spoofed roles fail.
function authenticate(callerId, role, store) {
  if (typeof callerId !== "string" || typeof role !== "string") {
    return null;
  }
  if (!VALID_ROLES.has(role)) {
    return null;
  }

  const state = store.getState();
  if (role === "teen") {
    const student = state.studentsById.get(callerId);
    return student ? { callerId, role, record: student } : null;
  }
  if (role === "parent") {
    const parent = state.parentsById.get(callerId);
    return parent ? { callerId, role, record: parent } : null;
  }
  if (role === "coach") {
    const coach = state.coachesById.get(callerId);
    return coach ? { callerId, role, record: coach } : null;
  }
  return null;
}

// Central authorization check.
// Link-mismatch rule: require mutual (bidirectional) confirmation across records;
// any one-sided or missing link is denied (fail-closed least privilege).
function canAccess(callerId, role, studentId, store) {
  const caller = authenticate(callerId, role, store);
  if (!caller || typeof studentId !== "string") {
    return false;
  }

  const student = store.getState().studentsById.get(studentId);
  if (!student) {
    return false;
  }

  if (role === "teen") {
    return callerId === student.student_id;
  }
  if (role === "parent") {
    return (
      caller.record.student_ids.includes(studentId) &&
      student.parent_ids.includes(callerId)
    );
  }
  if (role === "coach") {
    return (
      caller.record.student_ids.includes(studentId) &&
      student.coach_id === callerId
    );
  }
  return false;
}

// Returns all students the authenticated caller may access (empty array if none).
function getAccessibleStudents(callerId, role, store) {
  const caller = authenticate(callerId, role, store);
  if (!caller) return null;

  const results = [];
  for (const student of store.getState().studentsById.values()) {
    if (canAccess(callerId, role, student.student_id, store)) {
      results.push(student);
    }
  }
  return results;
}

module.exports = {
  VALID_ROLES,
  authenticate,
  canAccess,
  getAccessibleStudents,
};

