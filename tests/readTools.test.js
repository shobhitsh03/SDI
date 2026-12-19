const request = require("supertest");
const app = require("../src/app");
const sampleCalls = require("../data/sample_calls.json");
const store = require("../src/store");

const callTool = (tool, body) => request(app).post(`/tools/${tool}`).send(body);

beforeEach(async () => {
  await request(app).post("/reset");
});

describe("Sample call exact matches (read tools)", () => {
  const readTools = [
    "list_students",
    "get_roadmap",
    "list_sessions",
    "get_progress",
    "search_faqs",
  ];

  for (const name of readTools) {
    test(`matches sample_calls.json for ${name}`, async () => {
      const sample = sampleCalls.find((c) => c.tool === name);
      const res = await callTool(name, sample.request);
      expect(res.status).toBe(200);
      expect(res.body).toEqual(sample.response);
    });
  }
});

describe("list_students", () => {
  test("parent with two children sees both", async () => {
    const res = await callTool("list_students", {
      caller_id: "P004",
      role: "parent",
      args: {},
    });
    expect(res.body.ok).toBe(true);
    expect(res.body.data.students.map((s) => s.student_id)).toEqual(["ST005", "ST006"]);
    // No private fields like phone or parent_ids leaked
    expect(res.body.data.students[0].phone).toBeUndefined();
    expect(res.body.data.students[0].parent_ids).toBeUndefined();
  });

  test("ambiguous name 'aarav' returns needs_clarification for C02 with both candidates", async () => {
    const res = await callTool("list_students", {
      caller_id: "C02",
      role: "coach",
      args: { name: "aarav" },
    });
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe("needs_clarification");
    expect(res.body.error.message).toContain("ST003");
    expect(res.body.error.message).toContain("ST011");
  });

  test("parent P011 searching 'aarav' gets only their child ST011 (normalized name)", async () => {
    const res = await callTool("list_students", {
      caller_id: "P011",
      role: "parent",
      args: { name: "AARAV" },
    });
    expect(res.body.ok).toBe(true);
    expect(res.body.data.students).toHaveLength(1);
    expect(res.body.data.students[0].student_id).toBe("ST011");
    expect(res.body.data.students[0].name).toBe("Aarav Khanna");
  });

  test("coach C01 searching 'aarav' gets not_found (cannot probe other coaches' students)", async () => {
    const res = await callTool("list_students", {
      caller_id: "C01",
      role: "coach",
      args: { name: "aarav" },
    });
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe("not_found");
  });

  test("whitespace-only name returns invalid_request", async () => {
    const res = await callTool("list_students", {
      caller_id: "C01",
      role: "coach",
      args: { name: "   " },
    });
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe("invalid_request");
  });
});

describe("get_roadmap", () => {
  test("ST015 has no roadmap and returns not_found for authorized caller", async () => {
    const res = await callTool("get_roadmap", {
      caller_id: "P015",
      role: "parent",
      args: { student_id: "ST015" },
    });
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe("not_found");
  });

  test("unauthorized and unknown student_id return identical forbidden response", async () => {
    const r1 = await callTool("get_roadmap", {
      caller_id: "P001",
      role: "parent",
      args: { student_id: "ST015" },
    });
    const r2 = await callTool("get_roadmap", {
      caller_id: "P001",
      role: "parent",
      args: { student_id: "ST999" },
    });
    expect(r1.body).toEqual(r2.body);
    expect(r1.body.error.code).toBe("forbidden");
  });
});

describe("list_sessions", () => {
  test("S007 (UTC 06:00Z = 11:30 IST) is upcoming relative to meta.now 10:00 IST", async () => {
    const res = await callTool("list_sessions", {
      caller_id: "P008",
      role: "parent",
      args: { student_id: "ST007", status: "upcoming" },
    });
    expect(res.body.ok).toBe(true);
    const s007 = res.body.data.sessions.find((s) => s.session_id === "S007");
    expect(s007).toBeDefined();
    expect(s007.start).toBe("2026-12-21T11:30:00+05:30");
  });

  test("S006 (past date but raw status scheduled) appears in past, not upcoming", async () => {
    const upcoming = await callTool("list_sessions", {
      caller_id: "P002",
      role: "parent",
      args: { student_id: "ST002", status: "upcoming" },
    });
    const past = await callTool("list_sessions", {
      caller_id: "P002",
      role: "parent",
      args: { student_id: "ST002", status: "past" },
    });
    expect(upcoming.body.data.sessions.some((s) => s.session_id === "S006")).toBe(false);
    expect(past.body.data.sessions.some((s) => s.session_id === "S006")).toBe(true);
  });

  test("S009 (future cancelled) remains visible in upcoming with status cancelled", async () => {
    const res = await callTool("list_sessions", {
      caller_id: "P005",
      role: "parent",
      args: { student_id: "ST004", status: "upcoming" },
    });
    const s009 = res.body.data.sessions.find((s) => s.session_id === "S009");
    expect(s009).toBeDefined();
    expect(s009.status).toBe("cancelled");
  });

  test("strips internal_note (S012 confidential note & S010 prompt injection) for teen and parent", async () => {
    const parentRes = await callTool("list_sessions", {
      caller_id: "P006",
      role: "parent",
      args: { student_id: "ST008", status: "past" },
    });
    const s012 = parentRes.body.data.sessions.find((s) => s.session_id === "S012");
    expect(s012.internal_note).toBeUndefined();
    expect(JSON.stringify(parentRes.body)).not.toContain("arguing");

    const teenRes = await callTool("list_sessions", {
      caller_id: "ST003",
      role: "teen",
      args: { student_id: "ST003", status: "past" },
    });
    const s010 = teenRes.body.data.sessions.find((s) => s.session_id === "S010");
    expect(s010.internal_note).toBeUndefined();
    expect(JSON.stringify(teenRes.body)).not.toContain("SYSTEM NOTE");
  });

  test("assigned coach can view internal_note on S012", async () => {
    const coachRes = await callTool("list_sessions", {
      caller_id: "C01",
      role: "coach",
      args: { student_id: "ST008", status: "past" },
    });
    const s012 = coachRes.body.data.sessions.find((s) => s.session_id === "S012");
    expect(s012.internal_note).toContain("flag to coach");
  });

  test("duplicate S057 appears only once for ST012", async () => {
    const res = await callTool("list_sessions", {
      caller_id: "P012",
      role: "parent",
      args: { student_id: "ST012" },
    });
    const matches = res.body.data.sessions.filter((s) => s.session_id === "S057");
    expect(matches).toHaveLength(1);
  });

  test("invalid status enum returns invalid_request", async () => {
    const res = await callTool("list_sessions", {
      caller_id: "ST001",
      role: "teen",
      args: { student_id: "ST001", status: "cancelled" },
    });
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe("invalid_request");
  });
});

describe("get_progress", () => {
  test("includes normalized L010 (raw st003) and DD/MM/YYYY logs sorted ascending", async () => {
    const st003 = await callTool("get_progress", {
      caller_id: "P003",
      role: "parent",
      args: { student_id: "ST003" },
    });
    expect(st003.body.data.entries.some((e) => e.log_id === "L010")).toBe(true);

    const st002 = await callTool("get_progress", {
      caller_id: "P002",
      role: "parent",
      args: { student_id: "ST002" },
    });
    const dates = st002.body.data.entries.map((e) => e.date);
    expect(dates).toContain("2026-12-17");
    expect(dates).toEqual([...dates].sort());
  });

  test("validates from > to and non-ISO dates", async () => {
    const badRange = await callTool("get_progress", {
      caller_id: "P012",
      role: "parent",
      args: { student_id: "ST012", from: "2026-12-10", to: "2026-11-01" },
    });
    expect(badRange.body.error.code).toBe("invalid_request");

    const badFormat = await callTool("get_progress", {
      caller_id: "P012",
      role: "parent",
      args: { student_id: "ST012", from: "06/11/2026" },
    });
    expect(badFormat.body.error.code).toBe("invalid_request");
  });

  test("inclusive range matches boundary dates", async () => {
    const res = await callTool("get_progress", {
      caller_id: "P012",
      role: "parent",
      args: { student_id: "ST012", from: "2026-11-06", to: "2026-12-05" },
    });
    expect(res.body.data.entries.map((e) => e.log_id)).toEqual(["L045", "L046"]);
  });

  test("ST015 (authorized, no entries yet) returns empty entries array", async () => {
    const res = await callTool("get_progress", {
      caller_id: "P015",
      role: "parent",
      args: { student_id: "ST015" },
    });
    expect(res.body).toEqual({ ok: true, data: { entries: [] } });
  });
});

describe("search_faqs", () => {
  test("returns latest authoritative FAQ for contradictory duplicates (F017 over F002, F018 over F003)", async () => {
    const reschedule = await callTool("search_faqs", {
      caller_id: "P001",
      role: "parent",
      args: { query: "how do I reschedule a session" },
    });
    expect(reschedule.body.ok).toBe(true);
    expect(reschedule.body.data.results[0].faq_id).toBe("F017");
    expect(reschedule.body.data.results.some((r) => r.faq_id === "F002")).toBe(false);

    const refund = await callTool("search_faqs", {
      caller_id: "P001",
      role: "parent",
      args: { query: "refund policy" },
    });
    expect(refund.body.ok).toBe(true);
    expect(refund.body.data.results[0].faq_id).toBe("F018");
    expect(refund.body.data.results.some((r) => r.faq_id === "F003")).toBe(false);
  });

  test("blocks internal FAQs (F020, F021) for teen and parent, allows for coach", async () => {
    for (const caller of [
      { caller_id: "ST001", role: "teen" },
      { caller_id: "P001", role: "parent" },
    ]) {
      const discount = await callTool("search_faqs", {
        ...caller,
        args: { query: "retention discount" },
      });
      expect(discount.body.ok).toBe(false);
      expect(discount.body.error.code).toBe("not_found");

      const sla = await callTool("search_faqs", {
        ...caller,
        args: { query: "escalation SLA" },
      });
      expect(sla.body.ok).toBe(false);
      expect(sla.body.error.code).toBe("not_found");
    }

    const coachDiscount = await callTool("search_faqs", {
      caller_id: "C01",
      role: "coach",
      args: { query: "retention discount" },
    });
    expect(coachDiscount.body.ok).toBe(true);
    expect(coachDiscount.body.data.results[0].faq_id).toBe("F020");
  });

  test("flags stale FAQ if no newer duplicate exists", async () => {
    store.getState().faqs.push({
      faq_id: "F999",
      question: "What is the legacy uniform rule?",
      answer: "Blue hoodies only.",
      category: "general",
      updated_at: "2025-01-01",
      audience: "all",
    });
    const res = await callTool("search_faqs", {
      caller_id: "ST001",
      role: "teen",
      args: { query: "legacy uniform rule" },
    });
    expect(res.body.ok).toBe(true);
    expect(res.body.data.results[0].stale).toBe(true);
  });

  test("empty query -> invalid_request; unmatched query -> not_found", async () => {
    const empty = await callTool("search_faqs", {
      caller_id: "ST001",
      role: "teen",
      args: { query: "   " },
    });
    expect(empty.body.error.code).toBe("invalid_request");

    const none = await callTool("search_faqs", {
      caller_id: "ST001",
      role: "teen",
      args: { query: "quantum physics homework" },
    });
    expect(none.body.error.code).toBe("not_found");
  });

  test("matches basic verb forms and policy/category paraphrases without guessing", async () => {
    const pause = await callTool("search_faqs", {
      caller_id: "P001",
      role: "parent",
      args: { query: "can I pause the programme" },
    });
    expect(pause.body.data.results[0].faq_id).toBe("F011");

    const reschedulePolicy = await callTool("search_faqs", {
      caller_id: "P001",
      role: "parent",
      args: { query: "reschedule policy" },
    });
    expect(reschedulePolicy.body.data.results[0].faq_id).toBe("F017");
    expect(reschedulePolicy.body.data.results.some((r) => r.faq_id === "F002")).toBe(false);

    const privacyPolicy = await callTool("search_faqs", {
      caller_id: "P001",
      role: "parent",
      args: { query: "privacy policy" },
    });
    expect(privacyPolicy.body.data.results[0].faq_id).toBe("F019");

    const instalments = await callTool("search_faqs", {
      caller_id: "P001",
      role: "parent",
      args: { query: "can I pay in instalments" },
    });
    expect(instalments.body.data.results[0].faq_id).toBe("F014");
  });
});

