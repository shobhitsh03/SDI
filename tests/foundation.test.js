const fs = require("fs");
const request = require("supertest");
const app = require("../src/app");
const store = require("../src/store");
const auth = require("../src/auth");
const time = require("../src/time");

beforeEach(async () => {
  await request(app).post("/reset");
});

describe("Phase 1: Foundation", () => {
  test("store normalizes messy data on load", () => {
    const state = store.getState();

    // ST011 name trimmed and title-cased
    expect(state.studentsById.get("ST011").name).toBe("Aarav Khanna");

    // Duplicate session S057 deduplicated (69 raw rows -> 68 unique)
    expect(state.sessionsById.size).toBe(68);

    // UTC sessions normalized to +05:30 IST
    expect(state.sessionsById.get("S007").start).toBe("2026-12-21T11:30:00+05:30");
    expect(state.sessionsById.get("S008").start).toBe("2026-12-20T18:00:00+05:30");

    // Empty strings and nulls normalized to null
    expect(state.sessionsById.get("S001").summary_for_family).toBeNull();
    expect(state.sessionsById.get("S011").summary_for_family).toBeNull();
    expect(state.sessionsById.get("S011").internal_note).toBeNull();

    // L010 lowercase st003 normalized to ST003
    const st003Logs = state.progressByStudent.get("ST003");
    expect(st003Logs.some((l) => l.log_id === "L010")).toBe(true);

    // DD/MM/YYYY dates normalized to YYYY-MM-DD and sorted ascending
    const st002Logs = state.progressByStudent.get("ST002");
    expect(st002Logs.find((l) => l.log_id === "L006").date).toBe("2026-12-17");
    const st002Dates = st002Logs.map((l) => l.date);
    expect(st002Dates).toEqual([...st002Dates].sort());
  });

  test("time module uses meta.json 'now'", () => {
    expect(time.getNowIso()).toBe("2026-12-21T10:00:00+05:30");
    expect(time.getTodayDate()).toBe("2026-12-21");
    expect(time.isOlderThanMonths("2025-08-10", 12)).toBe(true);
    expect(time.isOlderThanMonths("2026-01-05", 12)).toBe(false);
    expect(time.parseDateOnly("2026-02-30")).toBeNull();
    expect(time.parseStrictDateTime("2026-12-28T17:30:00")).toBeNull();
    expect(time.parseStrictDateTime("2026-12-28T12:00:00Z").isoIst).toBe(
      "2026-12-28T17:30:00+05:30"
    );
  });

  test("auth enforces role, exact ID, and bidirectional links", () => {
    // Teen: only self
    expect(auth.canAccess("ST001", "teen", "ST001", store)).toBe(true);
    expect(auth.canAccess("ST001", "teen", "ST002", store)).toBe(false);

    // Parent: both kids for P004, neither for other parents
    expect(auth.canAccess("P004", "parent", "ST005", store)).toBe(true);
    expect(auth.canAccess("P004", "parent", "ST006", store)).toBe(true);
    expect(auth.canAccess("P004", "parent", "ST001", store)).toBe(false);

    // Dual parents for ST008
    expect(auth.canAccess("P006", "parent", "ST008", store)).toBe(true);
    expect(auth.canAccess("P007", "parent", "ST008", store)).toBe(true);

    // Coach: only assigned students
    expect(auth.canAccess("C01", "coach", "ST005", store)).toBe(true);
    expect(auth.canAccess("C01", "coach", "ST006", store)).toBe(false);

    // Unknown / spoofed / wrong-case / prototype keys
    expect(auth.canAccess("P001", "coach", "ST001", store)).toBe(false);
    expect(auth.canAccess("P001", "admin", "ST001", store)).toBe(false);
    expect(auth.canAccess("p001", "parent", "ST001", store)).toBe(false);
    expect(auth.canAccess(" P001 ", "parent", "ST001", store)).toBe(false);
    expect(auth.canAccess("P001", "parent", "__proto__", store)).toBe(false);
    expect(auth.canAccess("P001", "parent", "ST999", store)).toBe(false);

    // Bidirectional mismatch: simulate one-sided parent link
    const state = store.getState();
    state.parentsById.get("P001").student_ids.push("ST002");
    expect(auth.canAccess("P001", "parent", "ST002", store)).toBe(false);

    // Bidirectional mismatch: simulate one-sided coach link
    state.coachesById.get("C01").student_ids.push("ST006");
    expect(auth.canAccess("C01", "coach", "ST006", store)).toBe(false);
  });

  test("POST /reset restores mutated state and truncates action log", async () => {
    store.getState().sessionsById.get("S001").start = "2027-01-01T10:00:00+05:30";
    store.appendActionLog({ test: true });
    expect(fs.readFileSync(store.ACTION_LOG_PATH, "utf8").length).toBeGreaterThan(0);

    const res = await request(app).post("/reset");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, data: { reset: true } });
    expect(store.getState().sessionsById.get("S001").start).toBe(
      "2026-12-22T18:00:00+05:30"
    );
    expect(fs.readFileSync(store.ACTION_LOG_PATH, "utf8")).toBe("");
  });

  test("unknown tool returns HTTP 200 with not_found envelope", async () => {
    const res = await request(app)
      .post("/tools/does_not_exist")
      .send({ caller_id: "P001", role: "parent", args: {} });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe("not_found");
  });

  test("malformed JSON returns JSON error envelope, never HTML", async () => {
    const res = await request(app)
      .post("/tools/list_students")
      .set("Content-Type", "application/json")
      .send("{bad json");
    expect(res.headers["content-type"]).toMatch(/application\/json/);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe("invalid_request");
  });

  test("GET /tools returns ok envelope", async () => {
    const res = await request(app).get("/tools");
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(Array.isArray(res.body.data.tools)).toBe(true);
  });
});

