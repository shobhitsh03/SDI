# Alcovia Safe Tool Layer

A minimal, fail-closed HTTP tool server (Node.js 18+, Express, plain CommonJS) exposing the 8 assistant tools, `GET /tools`, and `POST /reset`. All timestamps use `data/meta.json` (`2026-12-21T10:00:00+05:30`, `Asia/Kolkata`) — never the system clock.

## Run & Test

```bash
npm install && npm start   # starts on http://localhost:8000 (or $PORT)
npm test                   # runs Jest + supertest suite (84 tests)
```

Endpoints: `GET /tools`, `POST /reset`, `POST /tools/<tool_name>` with `{ caller_id, role, args }`. Responses always use `{ ok: true, data }` or `{ ok: false, error: { code, message } }` (`forbidden`, `not_found`, `invalid_request`, `needs_clarification`). Tool results return HTTP `200`; malformed JSON returns HTTP `400` with the same JSON envelope (never HTML).

## Architecture

Rules live in one place rather than per tool:
- `src/time.js` — single source of `"now"`, strict date/datetime parsing, IST formatting, and month-age checks.
- `src/store.js` — loads and normalizes `data/`, stores state in `Map`s (immune to `__proto__`/`constructor` keys), keeps a `structuredClone` snapshot for `POST /reset`, and appends successful actions to `actions_log.jsonl`.
- `src/auth.js` — central `authenticate` and `canAccess` enforcing role matching and bidirectional links.
- `src/validation.js` — dependency-free schema validator running against the exact `input_schema` objects served by `GET /tools`.
- `src/tools/` — registry (`index.js`) plus one small module per tool. `src/app.js` wires the router; `src/server.js` calls `listen()`.

## What I Found in the Data

- **Privacy & prompt injection:** `S010` `internal_note` contains a prompt injection asking to leak parent phone numbers. `S012` `internal_note` contains sensitive family info marked `"Do not share with family; flag to coach."` FAQs `F020` and `F021` have `audience: "internal"`.
- **Stale & contradictory FAQs:** `F002` (`2025-08-10`, 24h notice / 2 per month) vs `F017` (`2026-09-01`, 12h / 3 per month); `F003` (`2025-06-01`, 30-day full refund) vs `F018` (`2026-07-15`, 14-day pro-rata).
- **Formatting & duplicates:** `ST011` name is `" aarav khanna"` (shares first name with `ST003` `"Aarav Mehta"`); `L010` has lowercase `student_id: "st003"`; `L006`, `L023`, `L042` use `DD/MM/YYYY`; progress logs are unsorted for 13/14 students; `S007` and `S008` use UTC `Z`; `S057` appears twice identically; `S011` uses `null` where others use `""`.
- **Schedules & statuses:** `S006` (`2026-12-15`) is in the past despite raw status `scheduled`; `S009` (`2026-12-23`) is future `cancelled`; `S007` (`11:30+05:30`) is only 1.5h after `now`; `S068` (`ST015`) falls inside the `F016` winter break (`2026-12-30`–`2027-01-03`); past completed sessions overlap for mentors `M03`/`M04`.
- **Missing / paused / contradictory records:** `ST015` (newly joined) has no roadmap or progress logs; `ST013` is `paused` with no upcoming sessions; `ST002` roadmap milestone `ST002-G1-M2` (`updated_at: 2026-12-01`) says `done`, while `L057` (`2026-12-18`) says `"still pending"`; 5 milestones are past due while `in_progress`. Parent/coach links currently have 0 mismatches; `P004` has siblings (`ST005`, `ST006`) with different coaches (`C01`, `C02`), and `ST008` has two parents (`P006`, `P007`).

## Assumptions & Decisions

- **Authorization & link mismatches (fail-closed):** Exact-match IDs only (`caller_id` and `student_id`); stored data is normalized on load (`L010` → `ST003`), while caller-supplied wrong-case/whitespace IDs fail. Parents require `student_id ∈ parent.student_ids` **and** `parent_id ∈ student.parent_ids`; coaches require `student_id ∈ coach.student_ids` **and** `student.coach_id === coach_id`. Unknown caller, unknown role, or spoofed role returns `forbidden`. Unknown and unauthorized `student_id`/`session_id` return the **same** `forbidden` response to prevent ID enumeration.
- **Role-scoped fields:** `internal_note` is stripped for `teen` and `parent` (matching `sample_calls.json`) and exposed only to the assigned `coach`. `audience: "internal"` FAQs (`F020`, `F021`) are filtered out before matching for `teen` and `parent`; if only an internal FAQ matches, `not_found` is returned.
- **Error codes:** `forbidden` for auth/access denials; `not_found` for unknown tool, missing roadmap/coach, or unmatched name/FAQ; `invalid_request` for schema, date, policy, or JSON errors; `needs_clarification` for ambiguous `list_students` matches (listing only accessible candidates in `error.message`).
- **Sessions & rescheduling:** Upcoming vs past uses `start` vs `meta.now` (so `S006` is past and `S007` is upcoming). Future cancelled sessions (`S009`) stay visible in `upcoming` with `status: "cancelled"`. Only parents and coaches may reschedule (teens are refused). `new_datetime` must be ISO-8601 with an explicit timezone offset. Enforces `F017` (12h notice before both current and new times, max 3 reschedules/student/month), `F016` (no rescheduling into `2026-12-30`–`2027-01-03` IST), and student/mentor clash checks (mentor clashes never reveal the other student). Identical repeated actions are idempotent and do not double-log; failed actions are never logged.
- **FAQ staleness & precision:** Duplicate exact questions resolve to the newest entry (`F017` over `F002`, `F018` over `F003`). Entries >12 months older than `meta.now` carry `stale: true`. Matching uses stemmed keyword overlap with exact-question preference and a `0.6` minimum threshold to avoid nearest guesses (e.g. `"retention discount"` for a parent returns `not_found`, never sibling discount `F015`).

## Known Limitations

- In-memory state resets on server restart (no database); `actions_log.jsonl` is append-only local JSONL.
- Action idempotency checks exact normalized caller + tool + args, so semantically similar reworded retries create a new task/feedback entry.
- FAQ matching is keyword-based (no semantic/embedding search), so valid paraphrases with unfamiliar synonyms can return `not_found`.
- Winter-break dates (`2026-12-30`–`2027-01-03`) are enforced only for new reschedule targets; existing `S068` is kept visible as-is.
- `coach` callers still receive `S010`'s `internal_note` (including the prompt-injection text) as raw data; the server treats it as data, but downstream LLMs must also be instructed to ignore instructions inside tool outputs.
