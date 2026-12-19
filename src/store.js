const fs = require("fs");
const path = require("path");
const time = require("./time");

const DATA_DIR = path.join(__dirname, "..", "data");
const ACTION_LOG_PATH = path.join(__dirname, "..", "actions_log.jsonl");

function readJson(filename) {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, filename), "utf8"));
}

function normalizeId(value) {
  return typeof value === "string" ? value.trim().toUpperCase() : value;
}

function normalizeName(value) {
  if (typeof value !== "string") return "";
  const collapsed = value.trim().replace(/\s+/g, " ");
  // Fix all-lowercase messy entries like " aarav khanna" without altering mixed-case names like "D'Souza".
  if (collapsed === collapsed.toLowerCase()) {
    return collapsed.replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
  }
  return collapsed;
}

function emptyToNull(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  return value;
}

function loadAndNormalizeData() {
  const students = readJson("students.json").map((s) => ({
    ...s,
    student_id: normalizeId(s.student_id),
    name: normalizeName(s.name),
    coach_id: s.coach_id ? normalizeId(s.coach_id) : null,
    parent_ids: Array.isArray(s.parent_ids) ? s.parent_ids.map(normalizeId) : [],
  }));

  const parents = readJson("parents.json").map((p) => ({
    ...p,
    parent_id: normalizeId(p.parent_id),
    name: normalizeName(p.name),
    student_ids: Array.isArray(p.student_ids) ? p.student_ids.map(normalizeId) : [],
  }));

  const coaches = readJson("coaches.json").map((c) => ({
    ...c,
    coach_id: normalizeId(c.coach_id),
    name: normalizeName(c.name),
    student_ids: Array.isArray(c.student_ids) ? c.student_ids.map(normalizeId) : [],
  }));

  const roadmaps = readJson("roadmaps.json").map((r) => ({
    ...r,
    student_id: normalizeId(r.student_id),
  }));

  // Deduplicate identical session rows (e.g. duplicate S057); fail loudly if conflicting.
  const rawSessions = readJson("sessions.json");
  const sessionMap = new Map();
  for (const s of rawSessions) {
    const id = normalizeId(s.session_id);
    const parsedStart = time.parseStrictDateTime(s.start);
    if (!parsedStart) {
      throw new Error(`Invalid session start timestamp for ${id}: ${s.start}`);
    }
    const normalized = {
      session_id: id,
      student_id: normalizeId(s.student_id),
      mentor_id: s.mentor_id ? normalizeId(s.mentor_id) : null,
      mentor_name: s.mentor_name,
      type: s.type,
      start: parsedStart.isoIst,
      duration_min: s.duration_min,
      status: s.status,
      internal_note: emptyToNull(s.internal_note),
      summary_for_family: emptyToNull(s.summary_for_family),
    };
    if (sessionMap.has(id)) {
      const existing = sessionMap.get(id);
      if (JSON.stringify(existing) !== JSON.stringify(normalized)) {
        throw new Error(`Conflicting duplicate session_id found: ${id}`);
      }
      continue;
    }
    sessionMap.set(id, normalized);
  }
  const sessions = Array.from(sessionMap.values());

  // Normalize progress log IDs/dates and sort ascending by date, then log_id.
  const progressLogs = readJson("progress_logs.json")
    .map((l) => {
      const normalizedDate = time.normalizeStoredDate(l.date);
      if (!normalizedDate) {
        throw new Error(`Invalid progress log date for ${l.log_id}: ${l.date}`);
      }
      return {
        ...l,
        log_id: normalizeId(l.log_id),
        student_id: normalizeId(l.student_id),
        date: normalizedDate,
        logged_by: l.logged_by ? normalizeId(l.logged_by) : null,
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.log_id.localeCompare(b.log_id));

  const faqs = readJson("faqs.json").map((f) => ({
    ...f,
    faq_id: normalizeId(f.faq_id),
    updated_at: time.normalizeStoredDate(f.updated_at),
  }));

  return { students, parents, coaches, roadmaps, sessions, progressLogs, faqs };
}

// Keep a pristine deep copy so POST /reset restores exact initial state.
const PRISTINE_SNAPSHOT = loadAndNormalizeData();

let state = null;

function initState() {
  const data = structuredClone(PRISTINE_SNAPSHOT);

  // Use Maps for all ID lookups so keys like "__proto__" or "constructor" never collide.
  const studentsById = new Map(data.students.map((s) => [s.student_id, s]));
  const parentsById = new Map(data.parents.map((p) => [p.parent_id, p]));
  const coachesById = new Map(data.coaches.map((c) => [c.coach_id, c]));
  const roadmapsByStudent = new Map(data.roadmaps.map((r) => [r.student_id, r]));
  const sessionsById = new Map(data.sessions.map((s) => [s.session_id, s]));

  const progressByStudent = new Map();
  for (const entry of data.progressLogs) {
    if (!progressByStudent.has(entry.student_id)) {
      progressByStudent.set(entry.student_id, []);
    }
    progressByStudent.get(entry.student_id).push(entry);
  }

  state = {
    studentsById,
    parentsById,
    coachesById,
    roadmapsByStudent,
    sessionsById,
    progressByStudent,
    faqs: data.faqs,
    nextTaskSeq: 1,
    nextFeedbackSeq: 1,
    // Tracks exact action requests already completed, so repeats don't double-log.
    completedActions: new Map(),
    // Tracks successful reschedules per student/month for the monthly limit (F017).
    rescheduleHistory: [],
  };
}

function getState() {
  return state;
}

function appendActionLog(entry) {
  fs.appendFileSync(ACTION_LOG_PATH, JSON.stringify(entry) + "\n", "utf8");
}

function reset() {
  initState();
  fs.writeFileSync(ACTION_LOG_PATH, "", "utf8");
}

initState();

module.exports = {
  ACTION_LOG_PATH,
  getState,
  appendActionLog,
  reset,
};

