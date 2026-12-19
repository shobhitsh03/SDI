const request = require("supertest");
const app = require("../src/app");
const { getTool } = require("../src/tools");

describe("GET /tools catalog", () => {
  test("exposes all 8 tools with model-facing descriptions and shared schemas", async () => {
    const res = await request(app).get("/tools");
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);

    const tools = res.body.data.tools;
    const expectedNames = [
      "list_students",
      "get_roadmap",
      "list_sessions",
      "get_progress",
      "search_faqs",
      "reschedule_session",
      "escalate_to_coach",
      "log_feedback",
    ];
    expect(tools.map((t) => t.name)).toEqual(expectedNames);

    for (const tool of tools) {
      expect(typeof tool.description).toBe("string");
      expect(tool.description).toMatch(/WHEN TO CALL:/);
      expect(tool.description).toMatch(/WHEN NOT TO CALL:/);
      expect(tool.description).toMatch(/RESPONSE:/);
      expect(tool.description).toMatch(/ERRORS:/);
      // Schema returned by GET /tools equals the exact validation schema in the registry.
      expect(tool.input_schema).toEqual(getTool(tool.name).input_schema);
      expect(tool.input_schema.additionalProperties).toBe(false);
    }

    for (const actionName of ["reschedule_session", "escalate_to_coach", "log_feedback"]) {
      const actionTool = tools.find((t) => t.name === actionName);
      expect(actionTool.description).toMatch(/REAL ACTION/);
      expect(actionTool.description).toMatch(/confirm/i);
    }

    // list_students specifically instructs model to ask the user on needs_clarification
    const listStudents = tools.find((t) => t.name === "list_students");
    expect(listStudents.description).toMatch(/needs_clarification/);
  });
});

