const fs = require("fs");
const path = require("path");

const META_PATH = path.join(__dirname, "..", "data", "meta.json");
const meta = JSON.parse(fs.readFileSync(META_PATH, "utf8"));

// Fixed UTC+05:30 offset for Asia/Kolkata (India has no DST).
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const NOW_ISO = meta.now;
const NOW_MS = Date.parse(NOW_ISO);

if (!Number.isFinite(NOW_MS)) {
  throw new Error(`Invalid 'now' timestamp in meta.json: ${NOW_ISO}`);
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DMY_DATE_RE = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const ISO_DATETIME_WITH_TZ_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

function isValidCalendarDate(year, month, day) {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function getNowIso() {
  return NOW_ISO;
}

function getNowMs() {
  return NOW_MS;
}

// Convert epoch ms to YYYY-MM-DD in Asia/Kolkata (+05:30).
function toIstDate(ms) {
  const d = new Date(ms + IST_OFFSET_MS);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

function getTodayDate() {
  return toIstDate(NOW_MS);
}

// Format epoch ms as ISO-8601 with explicit +05:30 offset.
function formatIst(ms) {
  const d = new Date(ms + IST_OFFSET_MS);
  const date = `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  const time = `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
  return `${date}T${time}+05:30`;
}

// Strict parser for caller-supplied date-only values (YYYY-MM-DD only).
function parseDateOnly(value) {
  if (typeof value !== "string") return null;
  const match = ISO_DATE_RE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!isValidCalendarDate(year, month, day)) return null;
  return value;
}

// Normalizer for stored dataset dates: accepts YYYY-MM-DD or DD/MM/YYYY (India locale).
function normalizeStoredDate(value) {
  const iso = parseDateOnly(value);
  if (iso) return iso;
  if (typeof value !== "string") return null;
  const match = DMY_DATE_RE.exec(value);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (!isValidCalendarDate(year, month, day)) return null;
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

// Strict parser for ISO-8601 datetimes with explicit timezone offset (Z or ±HH:MM).
function parseStrictDateTime(value) {
  if (typeof value !== "string") return null;
  const match = ISO_DATETIME_WITH_TZ_RE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const tz = match[7];

  if (!isValidCalendarDate(year, month, day)) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;
  if (tz !== "Z") {
    const tzH = Number(tz.slice(1, 3));
    const tzM = Number(tz.slice(4, 6));
    if (tzH > 23 || tzM > 59) return null;
  }

  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  return { ms, isoIst: formatIst(ms) };
}

// Calendar-month comparison relative to meta.json "now" (never uses system clock).
function isOlderThanMonths(isoDate, months) {
  const parsed = parseDateOnly(isoDate);
  if (!parsed) return false;
  const today = getTodayDate();
  const [ty, tm, td] = today.split("-").map(Number);
  const cutoff = new Date(Date.UTC(ty, tm - 1 - months, td));
  const cutoffStr = `${cutoff.getUTCFullYear()}-${pad2(cutoff.getUTCMonth() + 1)}-${pad2(cutoff.getUTCDate())}`;
  return parsed < cutoffStr;
}

module.exports = {
  TIMEZONE: meta.timezone,
  getNowIso,
  getNowMs,
  getTodayDate,
  toIstDate,
  formatIst,
  parseDateOnly,
  normalizeStoredDate,
  parseStrictDateTime,
  isOlderThanMonths,
};

