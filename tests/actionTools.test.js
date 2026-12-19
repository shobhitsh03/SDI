const fs = require("fs");
const request = require("supertest");
const app = require("../src/app");
const sampleCalls = require("../data/sample_calls.json");
const store = require("../src/store");

const callTool = (tool, body) => request(app).post(`/tools/${tool}`).send(body);

function readActionLogs() {
  const raw = fs.readFileSync(store.ACTION_LOG_PATH, "utf8").trim();
  if (!raw) return [];
  return raw.split("\n").map((line) => JSON.parse(line));
}

beforeEach(async () => {
  await request(app).post("/reset");
});

describe("Sample call exact matches (action tools)", () => {
  const actionTools = ["reschedule_session", "escalate_to_coach", "log_feedback"];

  for (const name of actionTools) {
    test(`matches sample_calls.json for ${name} and logs exactly one line`, async () => {
      const sample = sampleCalls.find((c) => c.tool === name);
      const res = await callTool(name, sample.request);
      expect(res.status).toBe(200);
      expect(res.body).toEqual(sample.response);

      const logs = readActionLogs();
      expect(logs).toHaveLength(1);
      expect(logs[0].timestamp).toBe("2026-12-21T10:00:00+05:30");
      expect(logs[0].tool).toBe(name);
      expect(logs[0].caller_id).toBe(sample.request.caller_id);
      expect(logs[0].role).toBe(sample.request.role);
      expect(logs[0].args).toEqual(sample.request.args);
      expect(logs[0].result).toEqual(sample.response);
    });
  }
});

describe("reschedule_session", () => {
  test("updated time is reflected in list_sessions and restored on /reset", async () => {
    const move = await callTool("reschedule_session", {
      caller_id: "P014",
      role: "parent",
      args: { session_id: "S005", new_datetime: "2026-12-28T17:30:00+05:30" },
    });
    expect(move.body.ok).toBe(true);

    const list = await callTool("list_sessions", {
      caller_id: "P014",
      role: "parent",
      args: { student_id: "ST014", status: "upcoming" },
    });
    expect(list.body.data.sessions.find((s) => s.session_id === "S005").start).toBe(
      "2026-12-28T17:30:00+05:30"
    );

    await request(app).post("/reset");
    const afterReset = await callTool("list_sessions", {
      caller_id: "P014",
      role: "parent",
      args: { student_id: "ST014", status: "upcoming" },
    });
    expect(afterReset.body.data.sessions.find((s) => s.session_id === "S005").start).toBe(
      "2026-12-29T16:30:00+05:30"
    );
  });

  test("repeating exact same reschedule is idempotent, while moving back updates state", async () => {
    const reqBody = {
      caller_id: "P014",
      role: "parent",
      args: { session_id: "S005", new_datetime: "2026-12-28T17:30:00+05:30" },
    };
    const r1 = await callTool("reschedule_session", reqBody);
    const r2 = await callTool("reschedule_session", {
      ...reqBody,
      args: { session_id: "S005", new_datetime: "2026-12-28T12:00:00Z" },
    });
    expect(r1.body.ok).toBe(true);
    expect(r2.body).toEqual(r1.body);
    expect(readActionLogs()).toHaveLength(1);

    // Move to a different slot, then back to Dec 28: state must update to Dec 28 (not stay stuck on Dec 27).
    const r3 = await callTool("reschedule_session", {
      caller_id: "P014",
      role: "parent",
      args: { session_id: "S005", new_datetime: "2026-12-27T17:30:00+05:30" },
    });
    expect(r3.body.ok).toBe(true);
    const r4 = await callTool("reschedule_session", reqBody);
    expect(r4.body.ok).toBe(true);

    const list = await callTool("list_sessions", {
      caller_id: "P014",
      role: "parent",
      args: { student_id: "ST014", status: "upcoming" },
    });
    expect(list.body.data.sessions.find((s) => s.session_id === "S005").start).toBe(
      "2026-12-28T17:30:00+05:30"
    );
    expect(readActionLogs()).toHaveLength(3);
  });

  test("teens cannot reschedule sessions", async () => {
    const res = await callTool("reschedule_session", {
      caller_id: "ST014",
      role: "teen",
      args: { session_id: "S005", new_datetime: "2026-12-28T17:30:00+05:30" },
    });
    expect(res.body.error.code).toBe("forbidden");
    expect(readActionLogs()).toHaveLength(0);
  });

  test("refuses past (S006), cancelled (S009), completed (S008), and <12h notice (S007)", async () => {
    const cases = [
      ["P002", "S006", "2026-12-28T17:00:00+05:30"], // past despite raw scheduled
      ["P005", "S009", "2026-12-28T17:00:00+05:30"], // cancelled
      ["P010", "S008", "2026-12-28T17:00:00+05:30"], // completed
      ["P008", "S007", "2026-12-28T17:00:00+05:30"], // 1.5h away (<12h)
    ];
    for (const [caller_id, session_id, new_datetime] of cases) {
      const res = await callTool("reschedule_session", {
        caller_id,
        role: "parent",
        args: { session_id, new_datetime },
      });
      expect(res.body.ok).toBe(false);
      expect(res.body.error.code).toBe("invalid_request");
    }
    expect(readActionLogs()).toHaveLength(0);
  });

  test("refuses bad datetime, missing timezone, past target, same time, and winter break", async () => {
    const badTargets = [
      "not-a-date",
      "2026-12-28T17:30:00", // missing timezone
      "2026-12-20T17:30:00+05:30", // past
      "2026-12-21T15:00:00+05:30", // <12h from now (10:00)
      "2026-12-29T16:30:00+05:30", // same as current
      "2026-12-31T17:00:00+05:30", // winter break
    ];
    for (const new_datetime of badTargets) {
      const res = await callTool("reschedule_session", {
        caller_id: "P014",
        role: "parent",
        args: { session_id: "S005", new_datetime },
      });
      expect(res.body.ok).toBe(false);
      expect(res.body.error.code).toBe("invalid_request");
    }
    expect(readActionLogs()).toHaveLength(0);
  });

  test("detects student clash and mentor clash without leaking other student info", async () => {
    // ST014 also has S067 on 2026-12-26T18:00:00+05:30
    const studentClash = await callTool("reschedule_session", {
      caller_id: "P014",
      role: "parent",
      args: { session_id: "S005", new_datetime: "2026-12-26T18:15:00+05:30" },
    });
    expect(studentClash.body.error.code).toBe("invalid_request");

    // S005 mentor is M05 (Nikhil Desai); ST007 has S040 with M05 at 2026-12-29T18:00+05:30
    const mentorClash = await callTool("reschedule_session", {
      caller_id: "P014",
      role: "parent",
      args: { session_id: "S005", new_datetime: "2026-12-29T18:15:00+05:30" },
    });
    expect(mentorClash.body.error.code).toBe("invalid_request");
    expect(mentorClash.body.error.message).not.toContain("ST007");
    expect(mentorClash.body.error.message).not.toContain("Rohan");
    expect(readActionLogs()).toHaveLength(0);
  });

  test("enforces limit of 3 reschedules per student per month (F017)", async () => {
    // ST006 has S003, S004, S036
    const moves = [
      ["S003", "2027-01-04T16:00:00+05:30"],
      ["S004", "2027-01-04T17:00:00+05:30"],
      ["S036", "2027-01-04T18:00:00+05:30"],
    ];
    for (const [session_id, new_datetime] of moves) {
      const res = await callTool("reschedule_session", {
        caller_id: "P004",
        role: "parent",
        args: { session_id, new_datetime },
      });
      expect(res.body.ok).toBe(true);
    }

    const fourth = await callTool("reschedule_session", {
      caller_id: "P004",
      role: "parent",
      args: { session_id: "S003", new_datetime: "2027-01-05T16:00:00+05:30" },
    });
    expect(fourth.body.ok).toBe(false);
    expect(fourth.body.error.code).toBe("invalid_request");
    expect(readActionLogs()).toHaveLength(3);
  });
});

describe("escalate_to_coach & log_feedback", () => {
  test("escalate_to_coach returns not_found when student has no assigned coach", async () => {
    store.getState().studentsById.get("ST001").coach_id = null;
    const res = await callTool("escalate_to_coach", {
      caller_id: "P001",
      role: "parent",
      args: { student_id: "ST001", reason: "support", summary: "Need a callback." },
    });
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe("not_found");
    expect(readActionLogs()).toHaveLength(0);
  });

  test("rejects whitespace-only, oversized, and non-string text without silent truncation", async () => {
    const emptyEsc = await callTool("escalate_to_coach", {
      caller_id: "P009",
      role: "parent",
      args: { student_id: "ST009", reason: "   ", summary: "Valid summary" },
    });
    expect(emptyEsc.body.error.code).toBe("invalid_request");

    const longFeedback = await callTool("log_feedback", {
      caller_id: "ST010",
      role: "teen",
      args: { student_id: "ST010", text: "a".repeat(2001) },
    });
    expect(longFeedback.body.error.code).toBe("invalid_request");

    const wrongType = await callTool("log_feedback", {
      caller_id: "ST010",
      role: "teen",
      args: { student_id: "ST010", text: ["array"] },
    });
    expect(wrongType.body.error.code).toBe("invalid_request");
    expect(readActionLogs()).toHaveLength(0);
  });

  test("repeat escalation or feedback is idempotent", async () => {
    const req = {
      caller_id: "ST010",
      role: "teen",
      args: { student_id: "ST010", text: "Great session!" },
    };
    const r1 = await callTool("log_feedback", req);
    const r2 = await callTool("log_feedback", req);
    expect(r2.body).toEqual(r1.body);
    expect(readActionLogs()).toHaveLength(1);
  });
});

