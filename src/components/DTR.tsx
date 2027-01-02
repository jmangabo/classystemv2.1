import React, { useMemo, useRef, useState, useEffect } from "react";
import * as XLSX from "xlsx-js-style";
import {
  Upload,
  Download,
  FileSpreadsheet,
  Printer,
  User,
  CalendarDays,
  Clock,
  Trash2,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Save,
  FileCheck2,
  CalendarCheck,
  ArrowLeft
} from "lucide-react";
import { AttendanceScanLog } from "../types";
import { collection, doc, getDoc, getDocs, query, setDoc, where, writeBatch } from "firebase/firestore";
import { db } from "../firebase";

// ==========================================
// TYPES
// ==========================================

export interface Employee {
  employeeId: string;
  employeeName: string;
  position: string;
  office: string;
  month: number;
  year: number;
}

export interface DTRRecord {
  date: string;
  morningIn: string;
  morningOut: string;
  afternoonIn: string;
  afternoonOut: string;
  remarks: string;
}

// Official (prescribed) office hours used as the undertime/tardiness basis.
// amIn/amOut = official AM arrival (time in) / departure (time out);
// pmIn/pmOut = official PM arrival (time in) / departure (time out). "HH:mm".
export interface OfficialSchedule {
  amIn: string;
  amOut: string;
  pmIn: string;
  pmOut: string;
}

export interface TemplateInfo {
  fileName: string;
  sheetNames: string[];
  selectedSheet: string;
  extractedRecordsCount?: number;
}

interface ImportedStaffRecord {
  employee: Employee;
  records: DTRRecord[];
}

export interface DTRProps {
  scanLogs?: AttendanceScanLog[];
  currentUser?: any;
  students?: any[];
  school?: any;
  onBack?: () => void;
}

// ==========================================
// CONSTANTS & HELPERS
// ==========================================

const MONTHS = [
  "January", "February", "March", "April",
  "May", "June", "July", "August",
  "September", "October", "November", "December"
];

// Roles allowed to upload Excel files and generate/download official DTR reports.
// Teachers do not see the Excel tools — they only edit their own daily time entries.
const ADMIN_ROLE_TOKENS = ["admin", "systemadmin", "administrator", "superadmin", "superuser", "sysadmin"];

const pad = (n: number) => String(n).padStart(2, "0");

const createDate = (year: number, month: number, day: number) =>
  `${year}-${pad(month + 1)}-${pad(day)}`;

const createRecord = (date: string): DTRRecord => ({
  date,
  morningIn: "",
  morningOut: "",
  afternoonIn: "",
  afternoonOut: "",
  remarks: ""
});

// DepEd/Civil Service standard: 8:00 AM – 12:00 NN / 1:00 PM – 5:00 PM (8 hrs/day).
const DEFAULT_OFFICIAL_SCHEDULE: OfficialSchedule = {
  amIn: "08:00",
  amOut: "12:00",
  pmIn: "13:00",
  pmOut: "17:00"
};

// Resolve a schedule "HH:mm" value to minutes from midnight, with a fallback.
function scheduleMinutes(time: string, fallback: number): number {
  const mins = getMinutes(time);
  return mins === null ? fallback : mins;
}

// Required (prescribed) minutes per working day from the configured schedule.
function getRequiredScheduleMinutes(schedule: OfficialSchedule): number {
  const amLen = Math.max(0, scheduleMinutes(schedule.amOut, 720) - scheduleMinutes(schedule.amIn, 480));
  const pmLen = Math.max(0, scheduleMinutes(schedule.pmOut, 1020) - scheduleMinutes(schedule.pmIn, 780));
  return amLen + pmLen;
}

// Format a schedule "HH:mm" value for the official Form 48 (e.g. "13:00" -> "1:00 P.M.",
// "12:00" -> "12:00 NN").
function formatOfficialTime(time: string): string {
  const mins = getMinutes(time);
  if (mins === null) return time || "";
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  let h12 = h24 % 12;
  if (h12 === 0) h12 = 12;
  const label = h24 === 12 && m === 0 ? "NN" : h24 < 12 ? "A.M." : "P.M.";
  return `${h12}:${pad(m)} ${label}`;
}

// Single-line official hours label, e.g. "8:00 A.M. – 12:00 NN / 1:00 P.M. – 5:00 P.M."
function officialScheduleText(schedule: OfficialSchedule): string {
  return `${formatOfficialTime(schedule.amIn)} – ${formatOfficialTime(schedule.amOut)} / ` +
    `${formatOfficialTime(schedule.pmIn)} – ${formatOfficialTime(schedule.pmOut)}`;
}

// Parse diverse time inputs: Excel fractional day numbers (e.g. 0.3333), "07:30 AM", "13:45", etc.
function parseTimeInput(val: any): string {
  if (val === null || val === undefined || val === "") return "";
  if (typeof val === "number") {
    let fraction = val;
    if (fraction > 1) {
      fraction = fraction - Math.floor(fraction);
    }
    const totalMinutes = Math.round(fraction * 24 * 60);
    const h = Math.floor(totalMinutes / 60) % 24;
    const m = totalMinutes % 60;
    return `${pad(h)}:${pad(m)}`;
  }
  const str = String(val).trim();
  const match12 = str.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)/i);
  if (match12) {
    let h = parseInt(match12[1], 10);
    const m = parseInt(match12[2], 10);
    const ampm = match12[3].toUpperCase();
    if (ampm === "PM" && h < 12) h += 12;
    if (ampm === "AM" && h === 12) h = 0;
    return `${pad(h)}:${pad(m)}`;
  }
  const match24 = str.match(/(\d{1,2}):(\d{2})/);
  if (match24) {
    const h = parseInt(match24[1], 10);
    const m = parseInt(match24[2], 10);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${pad(h)}:${pad(m)}`;
    }
  }
  return str;
}

// Convert "HH:mm" to minutes from midnight
function getMinutes(time: string): number | null {
  if (!time) return null;
  const parsed = parseTimeInput(time);
  if (!parsed.includes(":")) return null;
  const [h, m] = parsed.split(":").map(Number);
  if (
    !Number.isInteger(h) ||
    !Number.isInteger(m) ||
    h < 0 || h > 23 ||
    m < 0 || m > 59
  ) return null;
  return h * 60 + m;
}

function calculateHours(timeIn: string, timeOut: string): number {
  const start = getMinutes(timeIn);
  const end = getMinutes(timeOut);
  if (start === null || end === null || end <= start) {
    return 0;
  }
  return (end - start) / 60;
}

function calculateDailyHours(record: DTRRecord): number {
  return (
    calculateHours(record.morningIn, record.morningOut) +
    calculateHours(record.afternoonIn, record.afternoonOut)
  );
}

// Calculate undertime strictly against the SAVED Configure Schedule.
// Each AM/PM segment is checked independently. If EITHER the Time In or
// Time Out is blank, the entire configured segment is counted as undertime,
// even when the other punch is present. When both punches exist, only late
// arrival and early departure are counted. Extra time in another segment
// cannot cancel a missing punch or undertime in this segment.
function calculateDailyUndertime(
  record: DTRRecord,
  schedule: OfficialSchedule = DEFAULT_OFFICIAL_SCHEDULE
): { hours: number; minutes: number; totalMinutes: number } {
  const amIn = getMinutes(record.morningIn);
  const amOut = getMinutes(record.morningOut);
  const pmIn = getMinutes(record.afternoonIn);
  const pmOut = getMinutes(record.afternoonOut);

  const amStart = scheduleMinutes(schedule.amIn, 480);
  const amEnd = scheduleMinutes(schedule.amOut, 720);
  const pmStart = scheduleMinutes(schedule.pmIn, 780);
  const pmEnd = scheduleMinutes(schedule.pmOut, 1020);

  const amRequired = Math.max(0, amEnd - amStart);
  const pmRequired = Math.max(0, pmEnd - pmStart);

  // Any missing AM punch (arrival OR departure) means the full AM segment
  // is unverified and is counted as undertime.
  const amUndertime =
    amIn === null || amOut === null
      ? amRequired
      : Math.max(0, amIn - amStart) + Math.max(0, amEnd - amOut);

  // Any missing PM punch (arrival OR departure) means the full PM segment
  // is unverified and is counted as undertime.
  const pmUndertime =
    pmIn === null || pmOut === null
      ? pmRequired
      : Math.max(0, pmIn - pmStart) + Math.max(0, pmEnd - pmOut);

  const totalMinutes = amUndertime + pmUndertime;
  return {
    hours: Math.floor(totalMinutes / 60),
    minutes: totalMinutes % 60,
    totalMinutes
  };
}

function formatHours(hours: number): string {
  const minutes = Math.round(hours * 60);
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

// Format 24-hr "HH:mm" to 12-hr display for printing or reports (e.g. "07:30" -> "7:30")
function formatDisplayTime(time: string): string {
  if (!time) return "";
  const parsed = parseTimeInput(time);
  if (!parsed.includes(":")) return time;
  const [hStr, mStr] = parsed.split(":");
  let h = parseInt(hStr, 10);
  if (h > 12) h -= 12;
  if (h === 0) h = 12;
  return `${h}:${mStr}`;
}


// ==========================================
// SHARED OFFICIAL CS FORM NO. 48 SLIP STYLES
// Used both by the isolated print window (handlePrintDTR) and the on-screen
// print preview modal, so what you preview is exactly what prints. The layout
// mirrors the exported Excel workbook (createOfficialDepEdCSCForm48):
// header block, Day / A.M. / P.M. / Undertime table, TOTAL row, certification
// statement and the two-column signature block.
// ==========================================

const PRINT_SLIP_CSS = `
.print-slip {
  display: flex; flex-direction: column; width: 100%; height: 100%;
  margin: 0; padding: 0;
  font-family: Arial, Helvetica, sans-serif; color: #000;
  font-size: 6.5pt; line-height: 1.15;
}
.print-slip .print-slip-copy { display: none !important; }
.print-slip .ps-header { flex: 0 0 auto; }
.print-slip .ps-form-no { margin: 0; text-align: center; font-size: 6.8pt; line-height: 1.15; }
.print-slip .ps-title { margin: 0.5mm 0 0; text-align: center; font-size: 11pt; font-weight: 700; letter-spacing: 1.2px; line-height: 1.15; }
.print-slip .ps-ornament { margin: 0.4mm 0 1.2mm; text-align: center; font-size: 6.2pt; line-height: 1.1; }
.print-slip .ps-name-row { text-align: center; }
.print-slip .ps-name-line {
  display: block; width: 88%; margin: 0 auto; padding: 0 1.5mm 0.5mm;
  border-bottom: 0.6pt solid #000;
  font-size: 8.2pt; font-weight: 700; text-transform: uppercase; line-height: 1.15;
}
.print-slip .ps-caption { margin: 0.4mm 0 0; text-align: center; font-size: 5.8pt; font-style: italic; line-height: 1.1; }
.print-slip .ps-period { margin: 1.4mm 0 0.8mm; text-align: center; font-size: 7.2pt; font-weight: 700; line-height: 1.15; }
.print-slip .ps-hours-note { margin: 0.25mm 0; font-size: 5.6pt; line-height: 1.22; text-align: left; }
.print-slip .ps-table-wrap {
  flex: 1 1 auto; display: flex; flex-direction: column;
  min-height: 0; margin: 1.5mm 0 1.5mm;
}
.print-slip table {
  display: table !important; width: 100% !important; max-width: 100%; height: 100%;
  margin: 0; border-collapse: collapse !important;
  border-spacing: 0 !important; table-layout: fixed !important;
  font-size: 6.4pt; line-height: 1.05;
}
.print-slip table col { display: table-column; }
.print-slip table thead { display: table-header-group; }
.print-slip table tbody { display: table-row-group; }
.print-slip table tr { display: table-row; }
.print-slip table th, .print-slip table td { box-sizing: border-box; }
.print-slip th, .print-slip td {
  border: 0.5pt solid #000; padding: 0.25mm 0.3mm;
  text-align: center; vertical-align: middle; overflow: hidden; white-space: nowrap;
}
.print-slip thead th { font-weight: 700; font-size: 5.8pt; letter-spacing: -0.1px; }
.print-slip thead tr { height: 5.4mm; }
.print-slip tbody tr { height: auto; }
.print-slip tbody tr.ps-total-row { height: 5.6mm; }
.print-slip .ps-day-cell {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  line-height: 1.02; white-space: nowrap;
}
.print-slip .ps-day-num { font-weight: 700; font-size: 7pt; line-height: 1.02; }
.print-slip .ps-day-sub { font-weight: 400; font-size: 4.8pt; line-height: 1; white-space: nowrap; color: #222; }
.print-slip .ps-holiday { font-style: italic; font-size: 5.8pt; white-space: normal; line-height: 1.05; }
.print-slip .ps-total-label { font-weight: 700; font-size: 6.6pt; }
.print-slip .ps-footer { flex: 0 0 auto; }
.print-slip .ps-certify { margin: 0.5mm 0 0; font-size: 5.8pt; line-height: 1.3; text-align: left; white-space: normal; }
.print-slip .ps-certify-next { margin-top: 0; }
.print-slip .ps-sign-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 3mm; margin-top: 7.5mm; align-items: end; }
.print-slip .ps-sign-col { text-align: center; }
.print-slip .ps-sign-verified {
  margin: 0 0 1.2mm; min-height: 4.6mm; font-size: 5.2pt; font-style: italic; line-height: 1.15;
  display: flex; align-items: flex-end; justify-content: center; white-space: normal;
}
.print-slip .ps-sign-line {
  display: block; width: 92%; min-height: 3.6mm; margin: 0 auto;
  padding: 0 1mm 0.5mm; border-bottom: 0.6pt solid #000;
  font-size: 6.4pt; font-weight: 700; text-transform: uppercase; line-height: 1.12;
  white-space: normal; word-break: break-word;
}
.print-slip .ps-sign-caption { margin: 0.7mm 0 0; font-size: 5.5pt; line-height: 1.1; }
`;

// ==========================================
// NON-WORKING DAYS: WEEKENDS & PHILIPPINE HOLIDAYS
// Default official workday = 8 hours: 8:00 AM - 12:00 NN / 1:00 PM - 5:00 PM,
// configurable per school through the Official Office Hours panel.
// Time entries are DISABLED (no office hours) on Saturdays, Sundays and holidays.
// ==========================================

// Fixed-date Philippine public holidays (month is 0-based)
const FIXED_HOLIDAYS: Array<{ month: number; day: number; name: string }> = [
  { month: 0, day: 1, name: "New Year's Day" },
  { month: 3, day: 9, name: "Araw ng Kagitingan" },
  { month: 4, day: 1, name: "Labor Day" },
  { month: 5, day: 12, name: "Independence Day" },
  { month: 10, day: 1, name: "All Saints' Day" },
  { month: 10, day: 30, name: "Bonifacio Day" },
  { month: 11, day: 25, name: "Christmas Day" },
  { month: 11, day: 30, name: "Rizal Day" },
  { month: 11, day: 31, name: "Last Day of the Year" }
];

// Gregorian computus -> Easter Sunday; drives Maundy Thursday & Good Friday
function getEasterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31) - 1;
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month, day);
}

// Admin-defined school calendar entries: Regular Holidays and Special /
// customized non-working days (e.g., foundation day, INSET, parent-teacher day).
export interface CustomHoliday {
  date: string; // YYYY-MM-DD
  name: string;
  kind: "regular" | "special";
}

export interface SchoolCalendarEntry {
  id: string;
  schoolYear: string;
  year: number;
  monthIndex: number; // 0..11
  monthName: string;
  term: number;
  days: number;
  openingDate: number;
  closingDate: number;
  localHolidays: number[];
}

export interface MonthCalendarSummary {
  schoolYear: string;
  terms: number[];
  schoolDays: number;
  openingDate: number;
  closingDate: number;
  localHolidays: number[];
  hasPartialCoverage: boolean;
  entryCount: number;
}

export interface MonthStatusConfig {
  type: string;
  customLabel?: string;
  scope: "all" | "outside_calendar";
}

interface MonthStatusOption {
  value: string;
  label: string;
  defaultRemark: string;
  isNonWorking: boolean;
  defaultScope: "all" | "outside_calendar";
  description: string;
}

const MONTH_STATUS_OPTIONS: MonthStatusOption[] = [
  { value: "auto", label: "Auto (Use School Calendar)", defaultRemark: "", isNonWorking: false, defaultScope: "all", description: "Follow School Calendar Days stored in the database" },
  { value: "regular", label: "Regular School Month", defaultRemark: "", isNonWorking: false, defaultScope: "all", description: "Standard working school days (weekends and holidays excluded)" },
  { value: "summer_vacation", label: "Summer Vacation", defaultRemark: "Summer Vacation", isNonWorking: true, defaultScope: "all", description: "Summer break period" },
  { value: "vacation", label: "Vacation", defaultRemark: "Vacation", isNonWorking: true, defaultScope: "all", description: "General vacation period" },
  { value: "christmas_break", label: "Christmas Break", defaultRemark: "Christmas Break", isNonWorking: true, defaultScope: "outside_calendar", description: "December holiday break" },
  { value: "semestral_break", label: "Semestral / Mid-Year Break", defaultRemark: "Semestral / Mid-Year Break", isNonWorking: true, defaultScope: "outside_calendar", description: "Mid-year or term break" },
  { value: "end_of_sy", label: "End of School Year", defaultRemark: "End of School Year", isNonWorking: true, defaultScope: "outside_calendar", description: "Days after closing of classes" },
  { value: "pvp", label: "Proportional Vacation Pay (PVP)", defaultRemark: "Proportional Vacation Pay", isNonWorking: true, defaultScope: "all", description: "DepEd proportional vacation pay period" },
  { value: "no_classes", label: "No Classes / School Break", defaultRemark: "No Classes / Break", isNonWorking: true, defaultScope: "all", description: "Non-class or suspended break days" },
  { value: "brigada", label: "Brigada Eskwela / Opening Prep", defaultRemark: "Brigada Eskwela / Opening Prep", isNonWorking: false, defaultScope: "outside_calendar", description: "Pre-opening preparation days (time entries editable)" },
  { value: "inset", label: "INSET / LAC Workshop", defaultRemark: "INSET / LAC", isNonWorking: false, defaultScope: "outside_calendar", description: "In-service training days (time entries editable)" },
  { value: "custom_non_working", label: "Custom Vacation / Break…", defaultRemark: "Vacation / Break", isNonWorking: true, defaultScope: "all", description: "Custom non-working label" },
  { value: "custom_working", label: "Custom Working Label…", defaultRemark: "", isNonWorking: false, defaultScope: "all", description: "Custom working month label (time entries editable)" }
];

const NON_WORKING_STATUS_LABELS = new Set(
  MONTH_STATUS_OPTIONS.filter(opt => opt.isNonWorking && opt.defaultRemark).map(opt => opt.defaultRemark)
);

const monthPeriodKey = (year: number, monthIndex: number) => `${year}-${pad(monthIndex + 1)}`;

function getMonthCalendarSummary(
  entries: SchoolCalendarEntry[],
  activeSchoolYear: string,
  year: number,
  monthIndex: number
): MonthCalendarSummary | null {
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const matchesAll = entries.filter(e => e.year === year && e.monthIndex === monthIndex);
  const matchesActiveSY = activeSchoolYear
    ? matchesAll.filter(e => e.schoolYear === activeSchoolYear)
    : [];
  const chosen = matchesActiveSY.length > 0 ? matchesActiveSY : matchesAll;
  if (chosen.length === 0) return null;

  const openingDate = Math.max(1, Math.min(...chosen.map(e => e.openingDate || 1)));
  const closingDate = Math.min(daysInMonth, Math.max(...chosen.map(e => e.closingDate || daysInMonth)));
  const schoolDays = chosen.reduce((sum, e) => sum + (Number.isFinite(e.days) ? e.days : 0), 0);
  const localHolidays = Array.from(new Set(chosen.flatMap(e => e.localHolidays || []))).sort((a, b) => a - b);
  const terms = Array.from(new Set(chosen.map(e => e.term).filter(Boolean))).sort((a, b) => a - b);
  const schoolYear = chosen[0].schoolYear || activeSchoolYear;

  return {
    schoolYear,
    terms,
    schoolDays,
    openingDate,
    closingDate,
    localHolidays,
    hasPartialCoverage: openingDate > 1 || closingDate < daysInMonth,
    entryCount: chosen.length
  };
}

function getHolidayName(
  year: number,
  month: number,
  day: number,
  extras: CustomHoliday[] = []
): { name: string; kind: "regular" | "special" } | null {
  const fixed = FIXED_HOLIDAYS.find(h => h.month === month && h.day === day);
  if (fixed) return { name: fixed.name, kind: "regular" };

  const easter = getEasterSunday(year);
  const maundy = new Date(easter);
  maundy.setDate(easter.getDate() - 3);
  const goodFriday = new Date(easter);
  goodFriday.setDate(easter.getDate() - 2);
  if (month === maundy.getMonth() && day === maundy.getDate()) {
    return { name: "Maundy Thursday", kind: "regular" };
  }
  if (month === goodFriday.getMonth() && day === goodFriday.getDate()) {
    return { name: "Good Friday", kind: "regular" };
  }

  const key = `${year}-${pad(month + 1)}-${pad(day)}`;
  const custom = extras.find(item => item.date === key);
  if (custom) return { name: custom.name, kind: custom.kind };
  return null;
}

interface DayStatus {
  dayOfWeek: number;
  isWeekend: boolean;
  holidayName: string | null;
  holidayKind: "regular" | "special" | null;
  isNonWorking: boolean;
  isOutsideCoverage?: boolean;
  label: string;
}

function getDayStatus(
  dateStr: string,
  extras: CustomHoliday[] = [],
  options?: {
    calendar?: MonthCalendarSummary | null;
    monthStatus?: MonthStatusConfig | null;
    useCalendarCoverage?: boolean;
  }
): DayStatus {
  const d = new Date(dateStr + "T12:00:00");
  const day = d.getDate();
  const dayOfWeek = d.getDay();
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
  const holiday = getHolidayName(d.getFullYear(), d.getMonth(), day, extras);
  const holidayName = holiday?.name ?? null;
  const holidayKind = holiday?.kind ?? null;

  const calendar = options?.calendar || null;
  const monthStatus = options?.monthStatus || null;
  const useCalendarCoverage = options?.useCalendarCoverage !== false;

  const isOutsideCoverage = Boolean(
    calendar &&
    useCalendarCoverage &&
    (day < calendar.openingDate || day > calendar.closingDate)
  );

  const statusOption = monthStatus && monthStatus.type && monthStatus.type !== "auto"
    ? MONTH_STATUS_OPTIONS.find(opt => opt.value === monthStatus.type) || null
    : null;
  const customLabel = (monthStatus?.customLabel || "").trim();
  const statusLabel = statusOption
    ? (statusOption.value.startsWith("custom_") ? (customLabel || statusOption.defaultRemark) : statusOption.defaultRemark)
    : "";

  if (holidayName) {
    return {
      dayOfWeek,
      isWeekend,
      holidayName,
      holidayKind,
      isNonWorking: true,
      isOutsideCoverage,
      label: holidayName
    };
  }
  if (isWeekend) {
    return {
      dayOfWeek,
      isWeekend,
      holidayName: null,
      holidayKind: null,
      isNonWorking: true,
      isOutsideCoverage,
      label: dayOfWeek === 6 ? "Saturday" : "Sunday"
    };
  }

  if (statusOption && statusOption.isNonWorking) {
    const scope = monthStatus?.scope || statusOption.defaultScope;
    const appliesToAll = scope === "all" || !calendar;
    if (appliesToAll || isOutsideCoverage) {
      return {
        dayOfWeek,
        isWeekend: false,
        holidayName: null,
        holidayKind: null,
        isNonWorking: true,
        isOutsideCoverage,
        label: statusLabel || "Vacation / Break"
      };
    }
  }

  if (isOutsideCoverage && calendar) {
    const defaultOutsideLabel = day < calendar.openingDate
      ? "Before School Opening"
      : "No Classes / Break";
    return {
      dayOfWeek,
      isWeekend: false,
      holidayName: null,
      holidayKind: null,
      isNonWorking: true,
      isOutsideCoverage: true,
      label: statusLabel || defaultOutsideLabel
    };
  }

  return {
    dayOfWeek,
    isWeekend: false,
    holidayName: null,
    holidayKind: null,
    isNonWorking: false,
    isOutsideCoverage: false,
    label: statusLabel || ""
  };
}

// ==========================================
// FIRESTORE PERSISTENCE
// ==========================================

const staffKey = (staff: ImportedStaffRecord) =>
  `${staff.employee.employeeId}|${staff.employee.employeeName}`;

const monthlyKey = (emp: Employee, year: number, month: number) =>
  `${(emp.employeeId || "NO_ID").trim()}|${emp.employeeName.trim().toUpperCase()}|${year}-${pad(month + 1)}`;

const getSchoolId = (school: any, currentUser: any) => String(
  currentUser?.schoolId ||
  currentUser?.school_id ||
  currentUser?.school?.schoolId ||
  currentUser?.school?.school_id ||
  school?.schoolId ||
  school?.school_id ||
  school?.id ||
  currentUser?.school?.id ||
  ""
).trim();

const safeDocId = (value: string) => encodeURIComponent(value).replace(/%/g, "_");
const staffDocId = (schoolId: string, staff: ImportedStaffRecord) =>
  `${safeDocId(schoolId)}__${safeDocId(staff.employee.employeeId || staff.employee.employeeName)}`;
const monthlyDocId = (schoolId: string, emp: Employee) =>
  `${safeDocId(schoolId)}__${safeDocId(monthlyKey(emp, emp.year, emp.month))}`;

const normalizePersonName = (value: any): string =>
  String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

const normalizePersonId = (value: any): string =>
  String(value || "").trim().toUpperCase().replace(/\s+/g, "");

function matchStaffByIdentity(
  staff: ImportedStaffRecord[],
  currentUser: any,
  fallbackName: string
): ImportedStaffRecord | undefined {
  // A DTR ID is an employee/biometric identifier, not the Firebase Auth UID.
  const currentIds = [
    currentUser?.dtrId,
    currentUser?.DTR_ID,
    currentUser?.employeeId,
    currentUser?.employeeID,
    currentUser?.employeeNo,
    currentUser?.biometricId,
    currentUser?.acNo
  ]
    .map(normalizePersonId)
    .filter(Boolean);

  const byId = staff.find(item => {
    const empId = normalizePersonId(item.employee.employeeId);
    return Boolean(empId) && currentIds.includes(empId);
  });
  if (byId) return byId;

  const me = normalizePersonName(fallbackName);
  if (me) {
    return staff.find(item => normalizePersonName(item.employee.employeeName) === me);
  }
  return undefined;
}

// ==========================================
// OFFICIAL DEPED CS FORM 48 BUILDER
// ==========================================

// Helper to write an XLSX workbook with strict OOXML A4 Portrait print setup
// (paperSize=9, orientation=portrait, fitToWidth=1, fitToHeight=1, margins,
// centering, optional gridline hiding and Print_Area).
function writeWorkbookWithA4PortraitPrintSetup(
  wb: XLSX.WorkBook,
  fileName: string,
  options?: {
    centerHorizontally?: boolean;
    centerVertically?: boolean;
    hideGridlines?: boolean;
    printAreaRef?: string;
    sheetName?: string;
  }
) {
  const raw = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  const cfbApi = (XLSX as unknown as { CFB?: typeof XLSX.CFB }).CFB;

  let outBytes: Uint8Array | null = null;
  if (cfbApi) {
    const cfb = cfbApi.read(new Uint8Array(raw), { type: "array" });
    const targetSheetIndex = options?.sheetName
      ? Math.max(0, wb.SheetNames.indexOf(options.sheetName))
      : 0;
    const sheetPathSuffix = `xl/worksheets/sheet${targetSheetIndex + 1}.xml`;
    const sheetIdx = cfb.FullPaths.findIndex(p => p.endsWith(sheetPathSuffix));

    if (sheetIdx >= 0 && cfb.FileIndex[sheetIdx]?.content) {
      const decoder = new TextDecoder();
      const encoder = new TextEncoder();
      let xml = decoder.decode(cfb.FileIndex[sheetIdx].content as Uint8Array);

      // 1. Enable fitToPage inside <sheetPr> (required by Excel/LibreOffice for fitToWidth/fitToHeight)
      if (/<sheetPr\b[^>]*\/>/.test(xml)) {
        xml = xml.replace(/<sheetPr([^>]*)\/>/, `<sheetPr$1><pageSetUpPr fitToPage="1"/></sheetPr>`);
      } else if (/<sheetPr\b[^>]*>/.test(xml)) {
        if (/<pageSetUpPr\b[^>]*\/>/.test(xml)) {
          xml = xml.replace(/<pageSetUpPr[^>]*\/>/, `<pageSetUpPr fitToPage="1"/>`);
        } else {
          xml = xml.replace(/<sheetPr([^>]*)>/, `<sheetPr$1><pageSetUpPr fitToPage="1"/>`);
        }
      } else {
        xml = xml.replace(/<dimension /, `<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension `);
      }

      // 2. Optionally hide worksheet gridlines so the form opens cleanly like Print Preview
      if (options?.hideGridlines) {
        if (/<sheetView\b[^>]*\/>/.test(xml)) {
          xml = xml.replace(/<sheetView([^>]*)\/>/, (m, attrs) =>
            /showGridLines=/.test(attrs) ? m : `<sheetView${attrs} showGridLines="0"/>`
          );
        } else if (/<sheetView\b[^>]*>/.test(xml)) {
          xml = xml.replace(/<sheetView([^>]*)>/, (m, attrs) =>
            /showGridLines=/.test(attrs) ? m : `<sheetView${attrs} showGridLines="0">`
          );
        }
      }

      // 3. Emit <printOptions>, <pageMargins>, and <pageSetup> in strict OOXML CT_Worksheet order
      const hCenter = options?.centerHorizontally === false ? "0" : "1";
      const vCenter = options?.centerVertically === false ? "0" : "1";
      const printOptsXml = `<printOptions horizontalCentered="${hCenter}" verticalCentered="${vCenter}"/>`;
      const marginsXml = `<pageMargins left="0.25" right="0.25" top="0.25" bottom="0.25" header="0" footer="0"/>`;
      const pageSetupXml = `<pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="1"/>`;

      xml = xml.replace(/<printOptions[^>]*\/>/g, "");
      xml = xml.replace(/<pageSetup[^>]*\/>/g, "");
      if (/<pageMargins[^>]*\/>/.test(xml)) {
        xml = xml.replace(/<pageMargins[^>]*\/>/, `${printOptsXml}${marginsXml}${pageSetupXml}`);
      } else if (/<ignoredErrors\b/.test(xml)) {
        xml = xml.replace(/<ignoredErrors\b/, `${printOptsXml}${marginsXml}${pageSetupXml}<ignoredErrors`);
      } else {
        xml = xml.replace(/<\/worksheet>/, `${printOptsXml}${marginsXml}${pageSetupXml}</worksheet>`);
      }

      const bytes = encoder.encode(xml);
      cfb.FileIndex[sheetIdx].content = bytes;
      cfb.FileIndex[sheetIdx].size = bytes.length;
    }

    // 4. Optional Print_Area in workbook.xml so Excel prints the exact A4 two-column range
    if (options?.printAreaRef) {
      const wbIdx = cfb.FullPaths.findIndex(p => p.endsWith("xl/workbook.xml"));
      if (wbIdx >= 0 && cfb.FileIndex[wbIdx]?.content) {
        const decoder = new TextDecoder();
        const encoder = new TextEncoder();
        let wbXml = decoder.decode(cfb.FileIndex[wbIdx].content as Uint8Array);
        const safeRef = options.printAreaRef
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;");
        const defEntry = `<definedName name="_xlnm.Print_Area" localSheetId="${targetSheetIndex}">${safeRef}</definedName>`;
        if (/<definedNames\b/.test(wbXml)) {
          const existingPattern = new RegExp(
            `<definedName[^>]*name="_xlnm\\.Print_Area"[^>]*localSheetId="${targetSheetIndex}"[^>]*>[\\s\\S]*?<\\/definedName>`
          );
          if (existingPattern.test(wbXml)) {
            wbXml = wbXml.replace(existingPattern, defEntry);
          } else {
            wbXml = wbXml.replace(/<\/definedNames>/, `${defEntry}</definedNames>`);
          }
        } else if (/<calcPr\b/.test(wbXml)) {
          wbXml = wbXml.replace(/<calcPr\b/, `<definedNames>${defEntry}</definedNames><calcPr`);
        } else {
          wbXml = wbXml.replace(/<\/workbook>/, `<definedNames>${defEntry}</definedNames></workbook>`);
        }
        const bytes = encoder.encode(wbXml);
        cfb.FileIndex[wbIdx].content = bytes;
        cfb.FileIndex[wbIdx].size = bytes.length;
      }
    }

    const written = cfbApi.write(cfb, { type: "array", fileType: "zip", compression: true }) as ArrayBuffer | Uint8Array;
    outBytes = written instanceof Uint8Array ? written : new Uint8Array(written);
  } else {
    outBytes = new Uint8Array(raw);
  }

  const blob = new Blob([outBytes.buffer.slice(outBytes.byteOffset, outBytes.byteOffset + outBytes.byteLength) as ArrayBuffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function createOfficialDepEdCSCForm48(
  employee: Employee,
  records: DTRRecord[],
  totals: { total: number; daysPresent: number; formatted: string; totalUndertimeMinutes: number },
  extras: CustomHoliday[] = [],
  schedule: OfficialSchedule = DEFAULT_OFFICIAL_SCHEDULE,
  schoolHeadName: string = "",
  schoolHeadTitle: string = "In Charge / School Head",
  statusResolver?: (dateStr: string) => DayStatus,
  options?: { isBlankTemplate?: boolean }
): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const ws: XLSX.WorkSheet = {};

  const isBlankTemplate = Boolean(options?.isBlankTemplate);
  const dayCount = Math.max(records.length, 1);
  const periodText = `${MONTHS[employee.month] || ""} 1\u2013${dayCount}, ${employee.year}`;
  const totalUndertimeHours = Math.floor(totals.totalUndertimeMinutes / 60);
  const totalUndertimeMins = totals.totalUndertimeMinutes % 60;

  const fontRegular = { name: "Arial", sz: 9.5 };
  const fontBold = { name: "Arial", sz: 9.5, bold: true };
  const fontTitle = { name: "Arial", sz: 14.5, bold: true };
  const fontHeader = { name: "Arial", sz: 9.5, bold: true };
  const thinBlack = { style: "thin", color: { rgb: "000000" } };
  const borderThin = {
    top: thinBlack,
    bottom: thinBlack,
    left: thinBlack,
    right: thinBlack
  };
  const borderBottomOnly = {
    bottom: thinBlack
  };
  const borderCutRight = {
    right: { style: "dashed", color: { rgb: "94A3B8" } }
  };

  const setC = (addr: string, val: any, style?: any) => {
    ws[addr] = {
      t: typeof val === "number" ? "n" : "s",
      v: val,
      s: style || {}
    };
  };

  const setMergedBottomBorder = (baseCol: number, row1Based: number, startOffset: number, endOffset: number) => {
    for (let c = startOffset; c <= endOffset; c++) {
      const addr = `${XLSX.utils.encode_col(baseCol + c)}${row1Based}`;
      if (!ws[addr]) {
        setC(addr, "", { border: borderBottomOnly });
      } else {
        ws[addr].s = { ...(ws[addr].s || {}), border: { ...(ws[addr].s?.border || {}), ...borderBottomOnly } };
      }
    }
  };

  // Dynamic row indices (1-based) so 28-, 29-, 30-, and 31-day months all match
  // the Print Preview modal and evenly fill the full A4 Portrait sheet height.
  const rowTableHeader1 = 11;
  const rowTableHeader2 = 12;
  const rowFirstDay = 13;
  const rowLastDay = rowFirstDay + dayCount - 1;
  const rowTotal = rowLastDay + 1;
  const rowSpacerAfterTable = rowTotal + 1;
  const rowCertify1 = rowSpacerAfterTable + 1;
  const rowCertify2 = rowCertify1 + 1;
  const rowSignGapTop = rowCertify2 + 1;
  const rowVerified = rowSignGapTop + 1;
  const rowSignInkSpace = rowVerified + 1;
  const rowSignName = rowSignInkSpace + 1;
  const rowSignCaption = rowSignName + 1;
  const lastRow = rowSignCaption;

  const merges: XLSX.Range[] = [];
  // Two equal slips: Slip 1 = cols 0..6 (A..G), center cut spacer = cols 7 (H, dashed right border) & 8 (I), Slip 2 = cols 9..15 (J..P)
  const slipOffsets = [0, 9];

  // Draw dashed vertical cut line straight down the center of the A4 Portrait sheet
  for (let r = 1; r <= lastRow; r++) {
    setC(`H${r}`, "", { border: borderCutRight });
  }

  slipOffsets.forEach(baseCol => {
    const colLetter = (c: number) => XLSX.utils.encode_col(baseCol + c);

    // Header block (mirrors .ps-header in Print Preview modal)
    setC(`${colLetter(0)}1`, "Civil Service Form No. 48", {
      font: { name: "Arial", sz: 9.5 },
      alignment: { horizontal: "center", vertical: "center" }
    });
    setC(`${colLetter(0)}2`, "DAILY TIME RECORD", {
      font: fontTitle,
      alignment: { horizontal: "center", vertical: "center" }
    });
    setC(`${colLetter(0)}3`, "-----o0o-----", {
      font: { name: "Arial", sz: 9 },
      alignment: { horizontal: "center", vertical: "center" }
    });

    setC(`${colLetter(0)}4`, employee.employeeName.trim().toUpperCase(), {
      font: { name: "Arial", sz: 11.5, bold: true },
      alignment: { horizontal: "center", vertical: "bottom" }
    });
    setMergedBottomBorder(baseCol, 4, 0, 6);

    setC(`${colLetter(0)}5`, "(Name)", {
      font: { name: "Arial", sz: 8.5, italic: true },
      alignment: { horizontal: "center", vertical: "top" }
    });

    setC(`${colLetter(0)}6`, `For the month of ${periodText}`, {
      font: { name: "Arial", sz: 10, bold: true },
      alignment: { horizontal: "center", vertical: "center" }
    });

    setC(`${colLetter(0)}7`, "Official hours for arrival and departure:", {
      font: { name: "Arial", sz: 8.5 },
      alignment: { horizontal: "left", vertical: "center" }
    });
    setC(`${colLetter(0)}8`, `Regular days: ${officialScheduleText(schedule)}`, {
      font: { name: "Arial", sz: 8.5 },
      alignment: { horizontal: "left", vertical: "center" }
    });
    setC(`${colLetter(0)}9`, "Saturdays, Sundays and Holidays: No office hours.", {
      font: { name: "Arial", sz: 8.5 },
      alignment: { horizontal: "left", vertical: "center" }
    });

    // Table header rows (mirrors thead in renderPrintSlip)
    setC(`${colLetter(0)}${rowTableHeader1}`, "Day", {
      font: fontHeader,
      alignment: { horizontal: "center", vertical: "center" },
      border: borderThin
    });
    setC(`${colLetter(1)}${rowTableHeader1}`, "A. M.", {
      font: fontHeader,
      alignment: { horizontal: "center", vertical: "center" },
      border: borderThin
    });
    setC(`${colLetter(2)}${rowTableHeader1}`, "", { border: borderThin });
    setC(`${colLetter(3)}${rowTableHeader1}`, "P. M.", {
      font: fontHeader,
      alignment: { horizontal: "center", vertical: "center" },
      border: borderThin
    });
    setC(`${colLetter(4)}${rowTableHeader1}`, "", { border: borderThin });
    setC(`${colLetter(5)}${rowTableHeader1}`, "UNDERTIME", {
      font: fontHeader,
      alignment: { horizontal: "center", vertical: "center" },
      border: borderThin
    });
    setC(`${colLetter(6)}${rowTableHeader1}`, "", { border: borderThin });

    setC(`${colLetter(0)}${rowTableHeader2}`, "", { border: borderThin });
    setC(`${colLetter(1)}${rowTableHeader2}`, "Arrival", {
      font: fontBold,
      alignment: { horizontal: "center", vertical: "center" },
      border: borderThin
    });
    setC(`${colLetter(2)}${rowTableHeader2}`, "Departure", {
      font: fontBold,
      alignment: { horizontal: "center", vertical: "center" },
      border: borderThin
    });
    setC(`${colLetter(3)}${rowTableHeader2}`, "Arrival", {
      font: fontBold,
      alignment: { horizontal: "center", vertical: "center" },
      border: borderThin
    });
    setC(`${colLetter(4)}${rowTableHeader2}`, "Departure", {
      font: fontBold,
      alignment: { horizontal: "center", vertical: "center" },
      border: borderThin
    });
    setC(`${colLetter(5)}${rowTableHeader2}`, "Hours", {
      font: fontBold,
      alignment: { horizontal: "center", vertical: "center" },
      border: borderThin
    });
    setC(`${colLetter(6)}${rowTableHeader2}`, "Minutes", {
      font: fontBold,
      alignment: { horizontal: "center", vertical: "center" },
      border: borderThin
    });

    // Day rows (dynamic 28/29/30/31 days matching Print Preview)
    for (let i = 0; i < dayCount; i++) {
      const dayNum = i + 1;
      const rowIdx = rowFirstDay + i;
      const rec = records[i];

      if (rec && !isBlankTemplate) {
        const undertime = calculateDailyUndertime(rec, schedule);
        const status = statusResolver ? statusResolver(rec.date) : getDayStatus(rec.date, extras);
        const hasTimes = !!(rec.morningIn || rec.morningOut || rec.afternoonIn || rec.afternoonOut);
        const weekday = new Date(rec.date + "T12:00:00").toLocaleDateString("en-US", { weekday: "short" });

        // Stacked day number + weekday on working days (mirrors .ps-day-cell)
        if (!status.isNonWorking) {
          setC(`${colLetter(0)}${rowIdx}`, `${dayNum}\n${weekday}`, {
            font: { name: "Arial", sz: 8.2, bold: true },
            alignment: { horizontal: "center", vertical: "center", wrapText: true },
            border: borderThin
          });
        } else {
          setC(`${colLetter(0)}${rowIdx}`, dayNum, {
            font: { name: "Arial", sz: 9.5, bold: true },
            alignment: { horizontal: "center", vertical: "center" },
            border: borderThin
          });
        }

        if (status.isNonWorking && !hasTimes) {
          const nonWorkingLabel = rec.remarks || status.label || weekday;
          setC(`${colLetter(1)}${rowIdx}`, nonWorkingLabel, {
            font: { name: "Arial", sz: 8.8, italic: true },
            alignment: { horizontal: "center", vertical: "center", wrapText: true },
            border: borderThin
          });
          setC(`${colLetter(2)}${rowIdx}`, "", { border: borderThin });
          setC(`${colLetter(3)}${rowIdx}`, "", { border: borderThin });
          setC(`${colLetter(4)}${rowIdx}`, "", { border: borderThin });
          setC(`${colLetter(5)}${rowIdx}`, "", { border: borderThin });
          setC(`${colLetter(6)}${rowIdx}`, "", { border: borderThin });
          // Merge AM/PM area (cols 1..4) leaving Hours/Minutes separate, matching Print Preview
          merges.push({
            s: { r: rowIdx - 1, c: baseCol + 1 },
            e: { r: rowIdx - 1, c: baseCol + 4 }
          });
        } else {
          setC(`${colLetter(1)}${rowIdx}`, formatDisplayTime(rec.morningIn), { font: fontRegular, alignment: { horizontal: "center", vertical: "center" }, border: borderThin });
          setC(`${colLetter(2)}${rowIdx}`, formatDisplayTime(rec.morningOut), { font: fontRegular, alignment: { horizontal: "center", vertical: "center" }, border: borderThin });
          setC(`${colLetter(3)}${rowIdx}`, formatDisplayTime(rec.afternoonIn), { font: fontRegular, alignment: { horizontal: "center", vertical: "center" }, border: borderThin });
          setC(`${colLetter(4)}${rowIdx}`, formatDisplayTime(rec.afternoonOut), { font: fontRegular, alignment: { horizontal: "center", vertical: "center" }, border: borderThin });
          setC(`${colLetter(5)}${rowIdx}`, undertime.hours > 0 ? undertime.hours : "", { font: fontRegular, alignment: { horizontal: "center", vertical: "center" }, border: borderThin });
          setC(`${colLetter(6)}${rowIdx}`, undertime.minutes > 0 ? undertime.minutes : "", { font: fontRegular, alignment: { horizontal: "center", vertical: "center" }, border: borderThin });
        }
      } else {
        setC(`${colLetter(0)}${rowIdx}`, dayNum, {
          font: { name: "Arial", sz: 9.5, bold: true },
          alignment: { horizontal: "center", vertical: "center" },
          border: borderThin
        });
        for (let c = 1; c <= 6; c++) {
          setC(`${colLetter(c)}${rowIdx}`, "", { border: borderThin });
        }
      }
    }

    // TOTAL row (mirrors .ps-total-row with colSpan=5 label)
    setC(`${colLetter(0)}${rowTotal}`, "TOTAL", {
      font: fontHeader,
      alignment: { horizontal: "center", vertical: "center" },
      border: borderThin
    });
    for (let c = 1; c <= 4; c++) {
      setC(`${colLetter(c)}${rowTotal}`, "", { border: borderThin });
    }
    setC(`${colLetter(5)}${rowTotal}`, totalUndertimeHours > 0 ? totalUndertimeHours : 0, {
      font: fontHeader,
      alignment: { horizontal: "center", vertical: "center" },
      border: borderThin
    });
    setC(`${colLetter(6)}${rowTotal}`, totalUndertimeMins > 0 ? totalUndertimeMins : 0, {
      font: fontHeader,
      alignment: { horizontal: "center", vertical: "center" },
      border: borderThin
    });

    // Certification text (mirrors .ps-certify)
    setC(`${colLetter(0)}${rowCertify1}`, "I certify on my honor that the above is a true and correct report of the hours of work", {
      font: { name: "Arial", sz: 8.5 },
      alignment: { horizontal: "left", vertical: "center", wrapText: true }
    });
    setC(`${colLetter(0)}${rowCertify2}`, "performed, record of which was made daily at the time of arrival and departure from office.", {
      font: { name: "Arial", sz: 8.5 },
      alignment: { horizontal: "left", vertical: "center", wrapText: true }
    });

    // Two-column side-by-side signature block (mirrors .ps-sign-grid)
    // Left (cols 0..2): Employee signature | Right (cols 3..6): Verified / School Head signature
    setC(`${colLetter(3)}${rowVerified}`, "Verified as to the prescribed office hours:", {
      font: { name: "Arial", sz: 8, italic: true },
      alignment: { horizontal: "center", vertical: "bottom", wrapText: true }
    });

    setC(`${colLetter(0)}${rowSignName}`, employee.employeeName.trim().toUpperCase(), {
      font: { name: "Arial", sz: 9.5, bold: true },
      alignment: { horizontal: "center", vertical: "bottom", wrapText: true }
    });
    setMergedBottomBorder(baseCol, rowSignName, 0, 2);

    setC(`${colLetter(3)}${rowSignName}`, schoolHeadName.trim().toUpperCase(), {
      font: { name: "Arial", sz: 9.5, bold: true },
      alignment: { horizontal: "center", vertical: "bottom", wrapText: true }
    });
    setMergedBottomBorder(baseCol, rowSignName, 3, 6);

    setC(`${colLetter(0)}${rowSignCaption}`, "Signature of Employee", {
      font: { name: "Arial", sz: 8.5 },
      alignment: { horizontal: "center", vertical: "top" }
    });
    setC(`${colLetter(3)}${rowSignCaption}`, schoolHeadTitle.trim() || "In Charge / School Head", {
      font: { name: "Arial", sz: 8.5 },
      alignment: { horizontal: "center", vertical: "top" }
    });

    // Slip merges (0-indexed)
    merges.push(
      { s: { r: 0, c: baseCol + 0 }, e: { r: 0, c: baseCol + 6 } },
      { s: { r: 1, c: baseCol + 0 }, e: { r: 1, c: baseCol + 6 } },
      { s: { r: 2, c: baseCol + 0 }, e: { r: 2, c: baseCol + 6 } },
      { s: { r: 3, c: baseCol + 0 }, e: { r: 3, c: baseCol + 6 } },
      { s: { r: 4, c: baseCol + 0 }, e: { r: 4, c: baseCol + 6 } },
      { s: { r: 5, c: baseCol + 0 }, e: { r: 5, c: baseCol + 6 } },
      { s: { r: 6, c: baseCol + 0 }, e: { r: 6, c: baseCol + 6 } },
      { s: { r: 7, c: baseCol + 0 }, e: { r: 7, c: baseCol + 6 } },
      { s: { r: 8, c: baseCol + 0 }, e: { r: 8, c: baseCol + 6 } },
      // Table header merges
      { s: { r: rowTableHeader1 - 1, c: baseCol + 0 }, e: { r: rowTableHeader2 - 1, c: baseCol + 0 } },
      { s: { r: rowTableHeader1 - 1, c: baseCol + 1 }, e: { r: rowTableHeader1 - 1, c: baseCol + 2 } },
      { s: { r: rowTableHeader1 - 1, c: baseCol + 3 }, e: { r: rowTableHeader1 - 1, c: baseCol + 4 } },
      { s: { r: rowTableHeader1 - 1, c: baseCol + 5 }, e: { r: rowTableHeader1 - 1, c: baseCol + 6 } },
      // TOTAL label merge (cols 0..4)
      { s: { r: rowTotal - 1, c: baseCol + 0 }, e: { r: rowTotal - 1, c: baseCol + 4 } },
      // Certification merges
      { s: { r: rowCertify1 - 1, c: baseCol + 0 }, e: { r: rowCertify1 - 1, c: baseCol + 6 } },
      { s: { r: rowCertify2 - 1, c: baseCol + 0 }, e: { r: rowCertify2 - 1, c: baseCol + 6 } },
      // Two-column signature merges
      { s: { r: rowVerified - 1, c: baseCol + 3 }, e: { r: rowVerified - 1, c: baseCol + 6 } },
      { s: { r: rowSignName - 1, c: baseCol + 0 }, e: { r: rowSignName - 1, c: baseCol + 2 } },
      { s: { r: rowSignName - 1, c: baseCol + 3 }, e: { r: rowSignName - 1, c: baseCol + 6 } },
      { s: { r: rowSignCaption - 1, c: baseCol + 0 }, e: { r: rowSignCaption - 1, c: baseCol + 2 } },
      { s: { r: rowSignCaption - 1, c: baseCol + 3 }, e: { r: rowSignCaption - 1, c: baseCol + 6 } }
    );
  });

  ws["!merges"] = merges;

  // Proportional column widths scaled to match the 30 px (22.5 pt) row height and
  // preserve the exact A4 Portrait printable aspect ratio (0.25in margins, 0.5in center gap).
  // Center spacer H+I = 4.35 + 4.35 = 8.7 wch (~0.5in / 12.7mm total gap after fit-to-page scaling)
  // Total = 63.1 + 4.35 + 4.35 + 63.1 = 134.9 wch (exact 1:1 with ~1037pt sheet height on A4 Portrait)
  ws["!cols"] = [
    { wch: 7.6 }, { wch: 9.15 }, { wch: 9.15 }, { wch: 9.15 }, { wch: 9.15 }, { wch: 9.45 }, { wch: 9.45 },
    { wch: 4.35 },
    { wch: 4.35 },
    { wch: 7.6 }, { wch: 9.15 }, { wch: 9.15 }, { wch: 9.15 }, { wch: 9.15 }, { wch: 9.45 }, { wch: 9.45 }
  ];

  // Explicit row heights: 30 px = 22.5 pt per day row for 31 days (taller for 28–30 day months
  // so every month fills the full A4 Portrait sheet cleanly top-to-bottom).
  const targetBodyHeightPt = 31 * 22.5; // 697.5 pt
  const dayRowPt = Math.max(22.5, Math.round((targetBodyHeightPt / dayCount) * 100) / 100);
  const rowHeights: { hpt: number }[] = [];
  rowHeights[0] = { hpt: 15 }; // Civil Service Form No. 48
  rowHeights[1] = { hpt: 24 }; // DAILY TIME RECORD
  rowHeights[2] = { hpt: 13 }; // -----o0o-----
  rowHeights[3] = { hpt: 21 }; // Name
  rowHeights[4] = { hpt: 13 }; // (Name)
  rowHeights[5] = { hpt: 18 }; // For the month of...
  rowHeights[6] = { hpt: 13 }; // Official hours...
  rowHeights[7] = { hpt: 13 }; // Regular days...
  rowHeights[8] = { hpt: 13 }; // Saturdays, Sundays...
  rowHeights[9] = { hpt: 6 }; // Spacer
  rowHeights[rowTableHeader1 - 1] = { hpt: 19 };
  rowHeights[rowTableHeader2 - 1] = { hpt: 19 };
  for (let i = 0; i < dayCount; i++) {
    rowHeights[rowFirstDay - 1 + i] = { hpt: dayRowPt };
  }
  rowHeights[rowTotal - 1] = { hpt: 22.5 }; // TOTAL row matches 30 px day rows
  rowHeights[rowSpacerAfterTable - 1] = { hpt: 8 };
  rowHeights[rowCertify1 - 1] = { hpt: 14 };
  rowHeights[rowCertify2 - 1] = { hpt: 14 };
  rowHeights[rowSignGapTop - 1] = { hpt: 20 };
  rowHeights[rowVerified - 1] = { hpt: 20 };
  rowHeights[rowSignInkSpace - 1] = { hpt: 20 };
  rowHeights[rowSignName - 1] = { hpt: 18 };
  rowHeights[rowSignCaption - 1] = { hpt: 16 };
  ws["!rows"] = rowHeights;

  // 0.25in (6.35mm) margins on all four outer sides
  ws["!margins"] = { left: 0.25, right: 0.25, top: 0.25, bottom: 0.25, header: 0, footer: 0 };
  ws["!ref"] = `A1:P${lastRow}`;
  XLSX.utils.book_append_sheet(wb, ws, "CS Form 48");
  return wb;
}

// ==========================================
// SMART FILLER FOR UPLOADED TEMPLATE
// ==========================================

function fillUploadedExcelTemplate(
  templateBuffer: ArrayBuffer,
  sheetName: string,
  employee: Employee,
  records: DTRRecord[],
  totals: { total: number; daysPresent: number; formatted: string; totalUndertimeMinutes: number },
  extras: CustomHoliday[] = [],
  schedule: OfficialSchedule = DEFAULT_OFFICIAL_SCHEDULE,
  schoolHeadName: string = "",
  schoolHeadTitle: string = "In Charge / School Head",
  statusResolver?: (dateStr: string) => DayStatus
): XLSX.WorkBook {
  const wb = XLSX.read(templateBuffer, { type: "array", cellStyles: true });
  const ws = wb.Sheets[sheetName] || wb.Sheets[wb.SheetNames[0]];

  if (!ws) {
    throw new Error("Worksheet not found in uploaded file.");
  }

  const range = XLSX.utils.decode_range(ws["!ref"] || "A1:Z60");
  const periodText = `${MONTHS[employee.month]} 1-${records.length}, ${employee.year}`;
  const totalUndertimeHours = Math.floor(totals.totalUndertimeMinutes / 60);
  const totalUndertimeMins = totals.totalUndertimeMinutes % 60;

  const setCellVal = (addr: string, val: any) => {
    const existing = ws[addr];
    ws[addr] = {
      ...(existing || {}),
      t: typeof val === "number" ? "n" : "s",
      v: val
    };
  };
  const nonWorkingMerges: XLSX.Range[] = [];

  for (let r = range.s.r; r <= Math.min(range.e.r, 20); r++) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = ws[addr];
      if (!cell || typeof cell.v !== "string") continue;
      const text = cell.v.trim();

      if (/^(name|employee\s*name|name\s*of\s*employee)[\s:_-]*$/i.test(text) || /\(name\)/i.test(text)) {
        if (/\(name\)/i.test(text) && r > 0) {
          const aboveAddr = XLSX.utils.encode_cell({ r: r - 1, c });
          setCellVal(aboveAddr, employee.employeeName.toUpperCase());
        } else {
          const nextAddr = XLSX.utils.encode_cell({ r, c: c + 1 });
          setCellVal(nextAddr, employee.employeeName.toUpperCase());
        }
      }

      if (/for\s*the\s*month\s*of|period\s*covered|month\s*:/i.test(text)) {
        const nextAddr = XLSX.utils.encode_cell({ r, c: c + 1 });
        const nextCell = ws[nextAddr];
        if (!nextCell || String(nextCell.v || "").trim() === "") {
          setCellVal(nextAddr, periodText);
        } else {
          setCellVal(addr, `${text} ${periodText}`);
        }
      }

      if (/^(employee\s*id|id\s*no|ac-no)[\s:_-]*$/i.test(text)) {
        const nextAddr = XLSX.utils.encode_cell({ r, c: c + 1 });
        setCellVal(nextAddr, employee.employeeId);
      }
    }
  }

  const readDayNumberText = (val: any) => String(val ?? "").trim().split(/\r?\n/)[0]?.trim() || "";
  const dayColumns: number[] = [];
  for (let c = range.s.c; c <= range.e.c; c++) {
    let matchCount = 0;
    for (let r = range.s.r; r <= range.e.r; r++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      const dayText = cell ? readDayNumberText(cell.v) : "";
      if (dayText === "1" || dayText === "2") {
        matchCount++;
      }
    }
    if (matchCount >= 1) {
      dayColumns.push(c);
    }
  }

  if (dayColumns.length > 0) {
    dayColumns.forEach(dayCol => {
      for (let dayNum = 1; dayNum <= records.length; dayNum++) {
        const rec = records[dayNum - 1];
        if (!rec) continue;

        for (let r = range.s.r; r <= range.e.r; r++) {
          const cell = ws[XLSX.utils.encode_cell({ r, c: dayCol })];
          if (cell && (cell.v === dayNum || readDayNumberText(cell.v) === String(dayNum))) {
            const undertime = calculateDailyUndertime(rec, schedule);
            const status = statusResolver ? statusResolver(rec.date) : getDayStatus(rec.date, extras);
            const hasTimes = !!(rec.morningIn || rec.morningOut || rec.afternoonIn || rec.afternoonOut);

            if (status.isNonWorking && !hasTimes) {
              const nonWorkingLabel = rec.remarks || status.label;
              setCellVal(XLSX.utils.encode_cell({ r, c: dayCol + 1 }), nonWorkingLabel);
              setCellVal(XLSX.utils.encode_cell({ r, c: dayCol + 2 }), "");
              setCellVal(XLSX.utils.encode_cell({ r, c: dayCol + 3 }), "");
              setCellVal(XLSX.utils.encode_cell({ r, c: dayCol + 4 }), "");
              setCellVal(XLSX.utils.encode_cell({ r, c: dayCol + 5 }), "");
              setCellVal(XLSX.utils.encode_cell({ r, c: dayCol + 6 }), "");
              nonWorkingMerges.push({
                s: { r, c: dayCol + 1 },
                e: { r, c: dayCol + 6 }
              });
            } else {
              setCellVal(XLSX.utils.encode_cell({ r, c: dayCol + 1 }), formatDisplayTime(rec.morningIn));
              setCellVal(XLSX.utils.encode_cell({ r, c: dayCol + 2 }), formatDisplayTime(rec.morningOut));
              setCellVal(XLSX.utils.encode_cell({ r, c: dayCol + 3 }), formatDisplayTime(rec.afternoonIn));
              setCellVal(XLSX.utils.encode_cell({ r, c: dayCol + 4 }), formatDisplayTime(rec.afternoonOut));
            }

            setCellVal(XLSX.utils.encode_cell({ r, c: dayCol + 5 }), undertime.hours > 0 ? undertime.hours : "");
            setCellVal(XLSX.utils.encode_cell({ r, c: dayCol + 6 }), undertime.minutes > 0 ? undertime.minutes : "");
            break;
          }
        }
      }
    });
  } else {
    let headerRow = -1;
    let dayCol = 0;
    for (let r = range.s.r; r <= Math.min(range.e.r, 25); r++) {
      for (let c = range.s.c; c <= range.e.c; c++) {
        const cell = ws[XLSX.utils.encode_cell({ r, c })];
        if (cell && /^(day|date|days)$/i.test(String(cell.v).trim())) {
          headerRow = r;
          dayCol = c;
          break;
        }
      }
      if (headerRow !== -1) break;
    }

    const startRow = headerRow !== -1 ? headerRow + 1 : 10;
    const startCol = headerRow !== -1 ? dayCol : 0;

    records.forEach((rec, idx) => {
      const r = startRow + idx;
      const undertime = calculateDailyUndertime(rec, schedule);
      const status = statusResolver ? statusResolver(rec.date) : getDayStatus(rec.date, extras);
      const hasTimes = !!(rec.morningIn || rec.morningOut || rec.afternoonIn || rec.afternoonOut);

      setCellVal(XLSX.utils.encode_cell({ r, c: startCol }), idx + 1);
      if (status.isNonWorking && !hasTimes) {
        setCellVal(XLSX.utils.encode_cell({ r, c: startCol + 1 }), rec.remarks || status.label);
        for (let offset = 2; offset <= 6; offset++) {
          setCellVal(XLSX.utils.encode_cell({ r, c: startCol + offset }), "");
        }
        nonWorkingMerges.push({ s: { r, c: startCol + 1 }, e: { r, c: startCol + 6 } });
      } else {
        setCellVal(XLSX.utils.encode_cell({ r, c: startCol + 1 }), formatDisplayTime(rec.morningIn));
        setCellVal(XLSX.utils.encode_cell({ r, c: startCol + 2 }), formatDisplayTime(rec.morningOut));
        setCellVal(XLSX.utils.encode_cell({ r, c: startCol + 3 }), formatDisplayTime(rec.afternoonIn));
        setCellVal(XLSX.utils.encode_cell({ r, c: startCol + 4 }), formatDisplayTime(rec.afternoonOut));
        setCellVal(XLSX.utils.encode_cell({ r, c: startCol + 5 }), undertime.hours > 0 ? undertime.hours : "");
        setCellVal(XLSX.utils.encode_cell({ r, c: startCol + 6 }), undertime.minutes > 0 ? undertime.minutes : "");
      }
      if (rec.remarks) {
        setCellVal(XLSX.utils.encode_cell({ r, c: startCol + 7 }), rec.remarks);
      }
    });
  }

  // Populate the school-head signature area in uploaded templates. The name is
  // written immediately above the matching designation/signature label.
  if (schoolHeadName.trim()) {
    for (let r = range.s.r; r <= range.e.r; r++) {
      for (let c = range.s.c; c <= range.e.c; c++) {
        const cell = ws[XLSX.utils.encode_cell({ r, c })];
        const label = String(cell?.v ?? "").trim();
        if (/^(in\s*charge\s*\/?\s*school\s*head|school\s*head|head\s*of\s*school|school\s*principal)$/i.test(label)) {
          if (r > range.s.r) {
            setCellVal(XLSX.utils.encode_cell({ r: r - 1, c }), schoolHeadName.trim());
          }
          if (schoolHeadTitle.trim()) setCellVal(XLSX.utils.encode_cell({ r, c }), schoolHeadTitle.trim());
        }
      }
    }
  }

  for (let r = range.s.r; r <= range.e.r; r++) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = ws[addr];
      if (cell && /^(total|total\s*hours|total\s*undertime)$/i.test(String(cell.v).trim())) {
        const nextAddr1 = XLSX.utils.encode_cell({ r, c: c + 5 });
        const nextAddr2 = XLSX.utils.encode_cell({ r, c: c + 6 });
        if (ws[nextAddr1]) setCellVal(nextAddr1, totalUndertimeHours);
        if (ws[nextAddr2]) setCellVal(nextAddr2, totalUndertimeMins);
      }
    }
  }

  if (nonWorkingMerges.length) {
    const existingMerges = ws["!merges"] || [];
    // Remove merges that overlap a non-working attendance row before adding
    // the full-width holiday/weekend merge, avoiding invalid overlapping ranges.
    const overlaps = (a: XLSX.Range, b: XLSX.Range) =>
      a.s.r <= b.e.r && a.e.r >= b.s.r && a.s.c <= b.e.c && a.e.c >= b.s.c;
    ws["!merges"] = existingMerges.filter((existing: XLSX.Range) =>
      !nonWorkingMerges.some(added => overlaps(existing, added))
    ).concat(nonWorkingMerges);
  }

  return wb;
}

// ==========================================
// PARSE THE BIOMETRIC "STANDARD REPORT" WORKBOOK
// ==========================================

function parseStandardReportPeriod(worksheet: XLSX.WorkSheet, fallbackMonth: number, fallbackYear: number) {
  const candidates = ["C3", "B3", "C2", "B2", "C1"];
  for (const address of candidates) {
    const raw = String(worksheet[address]?.v ?? worksheet[address]?.w ?? "");
    const match = raw.match(/(20\d{2})-(\d{1,2})-\d{1,2}\s*~\s*(20\d{2})-(\d{1,2})-\d{1,2}/);
    if (match) {
      return { year: Number(match[1]), month: Number(match[2]) - 1 };
    }
  }
  return { year: fallbackYear, month: fallbackMonth };
}

function parsePunchesFromStandardReportCell(value: any): Pick<DTRRecord, "morningIn" | "morningOut" | "afternoonIn" | "afternoonOut"> {
  const raw = String(value ?? "").trim();
  const punches = (raw.match(/\d{1,2}:\d{2}(?::\d{2})?/g) || [])
    .map(parseTimeInput)
    .filter(Boolean)
    .filter((time, index, list) => index === 0 || time !== list[index - 1]);

  const result = {
    morningIn: "",
    morningOut: "",
    afternoonIn: "",
    afternoonOut: ""
  };

  if (!punches.length) return result;

  if (punches.length >= 4) {
    result.morningIn = punches[0];
    result.morningOut = punches[1];
    result.afternoonIn = punches[2];
    result.afternoonOut = punches[punches.length - 1];
  } else if (punches.length === 3) {
    result.morningIn = punches[0];
    result.morningOut = punches[1];
    result.afternoonIn = punches[2];
  } else if (punches.length === 2) {
    const firstMinutes = getMinutes(punches[0]);
    const secondMinutes = getMinutes(punches[1]);
    if (firstMinutes !== null && secondMinutes !== null && firstMinutes >= 12 * 60) {
      result.afternoonIn = punches[0];
      result.afternoonOut = punches[1];
    } else if (secondMinutes !== null && secondMinutes >= 12 * 60) {
      result.morningIn = punches[0];
      result.afternoonOut = punches[1];
    } else {
      result.morningIn = punches[0];
      result.morningOut = punches[1];
    }
  } else {
    const onlyMinutes = getMinutes(punches[0]);
    if (onlyMinutes !== null && onlyMinutes >= 12 * 60) {
      result.afternoonIn = punches[0];
    } else {
      result.morningIn = punches[0];
    }
  }

  return result;
}

function extractStandardReportEmployees(
  worksheet: XLSX.WorkSheet,
  schoolName: string,
  fallbackMonth: number,
  fallbackYear: number
): ImportedStaffRecord[] {
  const jsonRows = XLSX.utils.sheet_to_json<any[]>(worksheet, { header: 1, defval: "" });
  const period = parseStandardReportPeriod(worksheet, fallbackMonth, fallbackYear);

  let dayHeaderRow = -1;
  const dayColumns: Array<{ day: number; column: number }> = [];
  for (let r = 0; r < Math.min(jsonRows.length, 12); r++) {
    const found: Array<{ day: number; column: number }> = [];
    (jsonRows[r] || []).forEach((value: any, column: number) => {
      const day = Number(value);
      if (Number.isInteger(day) && day >= 1 && day <= 31) found.push({ day, column });
    });
    const sequential = found.filter((item, index) =>
      index === 0 || item.day === found[index - 1].day + 1
    );
    if (sequential.length >= 20) {
      dayHeaderRow = r;
      dayColumns.push(...sequential);
      break;
    }
  }

  if (dayHeaderRow < 0 || !dayColumns.length) {
    throw new Error('The "Att.log report" worksheet does not contain a recognizable day-number header.');
  }

  const ID_LABEL_RE = /^(ID|ID\s*No\.?|Employee\s*ID|Emp(?:loyee)?\.?\s*ID|LRN|AC-?No\.?)\s*:?/i;

  const readLabelValue = (row: any[], label: RegExp): string => {
    const labelIndex = row.findIndex((value: any) => label.test(String(value ?? "").trim()));
    if (labelIndex < 0) return "";
    const inline = String(row[labelIndex] ?? "").split(/:\s*/)[1];
    if (inline && inline.trim()) return inline.trim();
    for (let c = labelIndex + 1; c < Math.min(row.length, labelIndex + 5); c++) {
      const value = String(row[c] ?? "").trim();
      if (value) return value;
    }
    return "";
  };

  const imported: ImportedStaffRecord[] = [];
  for (let r = dayHeaderRow + 1; r < jsonRows.length - 1; r++) {
    const metaRow = jsonRows[r] || [];
    const hasIdLabel = metaRow.some(cell => ID_LABEL_RE.test(String(cell ?? "").trim()));
    const hasNameLabel = metaRow.some(cell => /^Name\s*:?/i.test(String(cell ?? "").trim()));
    if (!hasIdLabel && !hasNameLabel) continue;

    const employeeId = readLabelValue(metaRow, ID_LABEL_RE);
    const employeeName = readLabelValue(metaRow, /^Name\s*:?/i);
    const department = readLabelValue(metaRow, /^(Dept\.?|Department)\s*:?/i);
    if (!employeeName) continue;

    const punchRow = jsonRows[r + 1] || [];
    const daysInMonth = new Date(period.year, period.month + 1, 0).getDate();
    const records = Array.from({ length: daysInMonth }, (_, index) =>
      createRecord(createDate(period.year, period.month, index + 1))
    );

    dayColumns.forEach(({ day, column }) => {
      if (day < 1 || day > daysInMonth) return;
      const rawValue = punchRow[column];
      const rawText = String(rawValue ?? "").trim();
      const punches = parsePunchesFromStandardReportCell(rawValue);
      const hasPunch = Boolean(
        punches.morningIn || punches.morningOut ||
        punches.afternoonIn || punches.afternoonOut
      );

      records[day - 1] = {
        ...records[day - 1],
        ...punches,
        remarks: hasPunch
          ? ""
          : rawText && !/^(?:-|—|null)$/i.test(rawText)
            ? rawText
            : ""
      };
    });

    imported.push({
      employee: {
        employeeId,
        employeeName,
        position: department || "TEACHER / EMPLOYEE",
        office: schoolName || "DEPARTMENT OF EDUCATION",
        month: period.month,
        year: period.year
      },
      records
    });
    r += 1;
  }

  return imported;
}

// ==========================================
// PARSE ATTENDANCE FROM UPLOADED SHEET
// ==========================================

function extractRecordsFromUploadedSheet(
  worksheet: XLSX.WorkSheet,
  currentMonth: number,
  currentYear: number
): { records: DTRRecord[]; employee?: Partial<Employee> } {
  const jsonRows = XLSX.utils.sheet_to_json<any[]>(worksheet, { header: 1, defval: "" });
  const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
  const parsedRecords: DTRRecord[] = Array.from({ length: daysInMonth }, (_, index) =>
    createRecord(createDate(currentYear, currentMonth, index + 1))
  );

  const employeeInfo: Partial<Employee> = {};

  for (let r = 0; r < Math.min(jsonRows.length, 20); r++) {
    const row = jsonRows[r] || [];
    for (let c = 0; c < row.length; c++) {
      const val = String(row[c] || "").trim();
      if (/^(name|employee\s*name)[\s:_-]*$/i.test(val)) {
        const nextVal = String(row[c + 1] || row[c + 2] || "").trim();
        if (nextVal) employeeInfo.employeeName = nextVal;
      }
      if (/^(id|id\s*no\.?|employee\s*id|emp(?:loyee)?\.?\s*id|lrn|ac-?no\.?)\s*:?/i.test(val)) {
        const inline = val.split(/:\s*/)[1];
        const nextVal = String(row[c + 1] || row[c + 2] || "").trim();
        const resolved = (inline && inline.trim()) || nextVal;
        if (resolved) employeeInfo.employeeId = resolved;
      }
      if (/^(office|department)[\s:_-]*$/i.test(val)) {
        const nextVal = String(row[c + 1] || "").trim();
        if (nextVal) employeeInfo.office = nextVal;
      }
      if (/^(position|title)[\s:_-]*$/i.test(val)) {
        const nextVal = String(row[c + 1] || "").trim();
        if (nextVal) employeeInfo.position = nextVal;
      }
    }
  }

  for (let r = 0; r < jsonRows.length; r++) {
    const row = jsonRows[r] || [];
    if (!row || row.length < 2) continue;

    for (let c = 0; c < Math.min(row.length, 4); c++) {
      const rawVal = row[c];
      let dayNum = -1;

      if (typeof rawVal === "number" && rawVal >= 1 && rawVal <= 31) {
        dayNum = Math.floor(rawVal);
      } else if (typeof rawVal === "string") {
        const trimmed = rawVal.trim();
        if (/^\d{1,2}$/.test(trimmed)) {
          const n = parseInt(trimmed, 10);
          if (n >= 1 && n <= 31) dayNum = n;
        } else if (trimmed.includes("-") || trimmed.includes("/")) {
          const d = new Date(trimmed);
          if (!isNaN(d.getTime())) {
            dayNum = d.getDate();
          }
        }
      }

      if (dayNum >= 1 && dayNum <= daysInMonth) {
        const amIn = parseTimeInput(row[c + 1]);
        const amOut = parseTimeInput(row[c + 2]);
        const pmIn = parseTimeInput(row[c + 3]);
        const pmOut = parseTimeInput(row[c + 4]);
        const rem = String(row[c + 7] || row[c + 6] || "").trim();

        if (amIn || amOut || pmIn || pmOut) {
          parsedRecords[dayNum - 1] = {
            date: createDate(currentYear, currentMonth, dayNum),
            morningIn: amIn,
            morningOut: amOut,
            afternoonIn: pmIn,
            afternoonOut: pmOut,
            remarks: rem
          };
        }
        break;
      }
    }
  }

  return { records: parsedRecords, employee: employeeInfo };
}

// ==========================================
// MAIN COMPONENT
// ==========================================

export default function DTR({ scanLogs = [], currentUser, students = [], school, onBack }: DTRProps) {
  const today = new Date();

  const [employee, setEmployee] = useState<Employee>(() => ({
    employeeId: currentUser?.dtrId || currentUser?.employeeId || currentUser?.employeeNo || "",
    employeeName: currentUser?.displayName || currentUser?.name || "",
    position: currentUser?.role ? String(currentUser.role).replace("_", " ").toUpperCase() : "TEACHER / EMPLOYEE",
    office: school?.name || "DEPARTMENT OF EDUCATION",
    month: today.getMonth(),
    year: today.getFullYear()
  }));

  const [records, setRecords] = useState<DTRRecord[]>(() => {
    const days = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
    return Array.from({ length: days }, (_, index) =>
      createRecord(createDate(today.getFullYear(), today.getMonth(), index + 1))
    );
  });

  const [template, setTemplate] = useState<ArrayBuffer | null>(null);
  const [templateInfo, setTemplateInfo] = useState<TemplateInfo | null>(null);
  const [selectedSheet, setSelectedSheet] = useState("");
  const [isStandardAttendanceReport, setIsStandardAttendanceReport] = useState(false);
  const [importedStaff, setImportedStaff] = useState<ImportedStaffRecord[]>([]);
  const [selectedImportedStaff, setSelectedImportedStaff] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [showUpload, setShowUpload] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [isSavingDtr, setIsSavingDtr] = useState(false);
  const [isSavingSchedule, setIsSavingSchedule] = useState(false);
  const [showPrintPreview, setShowPrintPreview] = useState(false);
  const previewViewportRef = useRef<HTMLDivElement | null>(null);
  const [previewScale, setPreviewScale] = useState(1);

  useEffect(() => {
    if (!showPrintPreview) return;
    const A4_PX_W = 210 * (96 / 25.4);
    const A4_PX_H = 297 * (96 / 25.4);
    const computeScale = () => {
      const el = previewViewportRef.current;
      if (!el) return;
      const availW = Math.max(160, el.clientWidth - 28);
      const availH = Math.max(160, el.clientHeight - 28);
      const next = Math.min(1, availW / A4_PX_W, availH / A4_PX_H);
      setPreviewScale(Number(next.toFixed(4)));
    };
    computeScale();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(computeScale) : null;
    if (ro && previewViewportRef.current) ro.observe(previewViewportRef.current);
    window.addEventListener("resize", computeScale);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener("resize", computeScale);
    };
  }, [showPrintPreview]);
  const [activeDtrTab, setActiveDtrTab] = useState<"records" | "import" | "settings">("records");
  const [biometricYears, setBiometricYears] = useState<Array<{ year: number; employeeCount: number; monthCount: number }>>([]);
  const [yearToDelete, setYearToDelete] = useState<number | null>(null);
  const [isDeletingYear, setIsDeletingYear] = useState(false);

  const [customHolidays, setCustomHolidays] = useState<CustomHoliday[]>([]);
  const [schoolCalendarEntries, setSchoolCalendarEntries] = useState<SchoolCalendarEntry[]>([]);
  const [activeSchoolYear, setActiveSchoolYear] = useState<string>("");
  const [schoolMonthStatuses, setSchoolMonthStatuses] = useState<Record<string, MonthStatusConfig>>({});
  const [recordMonthStatusOverride, setRecordMonthStatusOverride] = useState<MonthStatusConfig | null>(null);
  const [useCalendarCoverage, setUseCalendarCoverage] = useState<boolean>(true);
  const [isSavingMonthStatuses, setIsSavingMonthStatuses] = useState(false);
  const [firestoreReady, setFirestoreReady] = useState(false);
  // Editable official office hours; the saved Firestore schedule is the undertime basis.
  // Defaults to 8:00 AM–12:00 NN / 1:00 PM–5:00 PM when no saved schedule exists.
  const [officialSchedule, setOfficialSchedule] = useState<OfficialSchedule>(DEFAULT_OFFICIAL_SCHEDULE);
  // Schedule currently persisted in Firestore; undertime always uses this saved value,
  // never an unsaved edit in the settings panel.
  const [savedOfficialSchedule, setSavedOfficialSchedule] = useState<OfficialSchedule>(DEFAULT_OFFICIAL_SCHEDULE);
  const schoolId = getSchoolId(school, currentUser);
  // Accept the common school-record field names used by different school profiles.
  // The resolved value is shared by Excel generation and the print preview.
  const resolvedSchoolHeadName = String(
    school?.headName ||
    school?.schoolHeadName ||
    school?.schoolHeadFullName ||
    school?.schoolHead ||
    school?.principalName ||
    school?.schoolPrincipal ||
    school?.headOfSchool ||
    currentUser?.schoolHeadName ||
    currentUser?.schoolHead ||
    ""
  ).trim();
  const resolvedSchoolHeadTitle = String(
    school?.headTitle || school?.schoolHeadTitle || school?.principalTitle || "In Charge / School Head"
  ).trim();

  // Role detection lives here (not in a later block) so the save handlers below
  // can gate writes on admin status. Multiple providers spell the admin flag
  // differently, so check the common field names and custom claims.
  const normalizedRole = String(currentUser?.role || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const normalizedUserType = String(currentUser?.userType || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const adminClaims = currentUser?.claims || currentUser?.token?.claims || {};
  const isSystemAdmin = Boolean(
    currentUser?.isAdmin ||
    currentUser?.isSystemAdmin ||
    currentUser?.admin === true ||
    currentUser?.userType === "admin" ||
    normalizedUserType === "admin" ||
    ADMIN_ROLE_TOKENS.includes(normalizedRole) ||
    ADMIN_ROLE_TOKENS.includes(normalizedUserType) ||
    adminClaims?.isAdmin === true ||
    adminClaims?.admin === true
  );

  // Last values actually stored in Firestore. Used to mark the Save button dirty
  // and to avoid rewriting values that were only loaded from the database.
  const lastSavedScheduleRef = useRef(JSON.stringify(DEFAULT_OFFICIAL_SCHEDULE));
  const lastSavedHolidaysRef = useRef("");
  const lastSavedMonthStatusesRef = useRef("{}");

  const updateScheduleField = (field: keyof OfficialSchedule, value: string) => {
    setOfficialSchedule((prev: OfficialSchedule) => ({ ...prev, [field]: value }));
  };

  // Explicit Save: persist the official office hours (undertime basis) for this
  // school to dtrSchoolSettings. Admin-only, mirroring the admin-only panel.
  const handleSaveOfficialSchedule = async () => {
    if (!isSystemAdmin) {
      setError("Only the System Admin can save the official office hours. Confirm this account's admin role in the user profile, or sign in as the administrator.");
      return;
    }
    if (!db) {
      setError("Firestore is not ready yet. Wait for the database connection, then save again.");
      return;
    }
    if (!schoolId) {
      setError("The school ID is missing. Official hours cannot be saved to Firestore. Check the signed-in user's school assignment.");
      return;
    }

    // Fill any blank/unparsable time field with the default so the document
    // never stores an empty or invalid "HH:mm" value.
    const normalizeTime = (value: string, fallback: string) =>
      typeof value === "string" && getMinutes(value) !== null ? value : fallback;
    const normalizedSchedule: OfficialSchedule = {
      amIn: normalizeTime(officialSchedule.amIn, DEFAULT_OFFICIAL_SCHEDULE.amIn),
      amOut: normalizeTime(officialSchedule.amOut, DEFAULT_OFFICIAL_SCHEDULE.amOut),
      pmIn: normalizeTime(officialSchedule.pmIn, DEFAULT_OFFICIAL_SCHEDULE.pmIn),
      pmOut: normalizeTime(officialSchedule.pmOut, DEFAULT_OFFICIAL_SCHEDULE.pmOut)
    };

    const invalid =
      (getMinutes(normalizedSchedule.amOut) ?? 0) <= (getMinutes(normalizedSchedule.amIn) ?? 0) ||
      (getMinutes(normalizedSchedule.pmOut) ?? 0) <= (getMinutes(normalizedSchedule.pmIn) ?? 0);
    if (invalid) {
      setError("Correct the schedule before saving: each Time Out must be later than its Time In.");
      return;
    }

    const docRef = doc(db, "dtrSchoolSettings", safeDocId(schoolId));
    setIsSavingSchedule(true);
    setError("");
    setMessage("");
    try {
      await setDoc(docRef, {
        schoolId,
        officialHours: normalizedSchedule,
        updatedAt: new Date().toISOString(),
        updatedBy: currentUser?.uid || ""
      }, { merge: true });

      // Read the document back so a rejected/blocked write surfaces here instead
      // of appearing as a successful save on screen.
      const verify = await getDoc(docRef);
      const saved = verify.exists() ? (verify.data() as any)?.officialHours : null;
      if (!saved || typeof saved !== "object") {
        throw new Error(`Write reported success but ${docRef.path} has no officialHours field. Check the Firestore console and security rules.`);
      }

      lastSavedScheduleRef.current = JSON.stringify(normalizedSchedule);
      setOfficialSchedule(normalizedSchedule);
      setSavedOfficialSchedule(normalizedSchedule);
      setMessage(`Official office hours saved to Firestore (${docRef.path}): ${officialScheduleText(normalizedSchedule)}.`);
    } catch (err: any) {
      console.error("Unable to save school official hours:", {
        code: err?.code,
        message: err?.message,
        schoolId,
        doc: docRef.path,
        uid: currentUser?.uid
      });
      setError(`The official hours could not be saved to Firestore (${err?.code || "unknown"}): ${err?.message || "Check the dtrSchoolSettings Firestore security rules and the signed-in user's admin role."}`);
    } finally {
      setIsSavingSchedule(false);
    }
  };

  // Build the year list from the actual Firestore biometric/DTR records.
  const refreshBiometricYears = async () => {
    if (!db || !schoolId) {
      setBiometricYears([]);
      return;
    }
    const [staffSnapshot, monthlySnapshot] = await Promise.all([
      getDocs(query(collection(db, "dtrImportedStaff"), where("schoolId", "==", schoolId))),
      getDocs(query(collection(db, "dtrMonthlyRecords"), where("schoolId", "==", schoolId)))
    ]);

    const yearMap = new Map<number, { year: number; employeeIds: Set<string>; months: Set<string> }>();
    staffSnapshot.docs.forEach(snapshot => {
      const data: any = snapshot.data();
      const year = Number(data.employee?.year ?? data.year);
      if (!Number.isInteger(year) || year < 1900) return;
      if (!yearMap.has(year)) yearMap.set(year, { year, employeeIds: new Set(), months: new Set() });
      const item = yearMap.get(year)!;
      item.employeeIds.add(String(data.employeeId || data.employee?.employeeId || snapshot.id));
    });
    monthlySnapshot.docs.forEach(snapshot => {
      const data: any = snapshot.data();
      const year = Number(data.year);
      if (!Number.isInteger(year) || year < 1900) return;
      if (!yearMap.has(year)) yearMap.set(year, { year, employeeIds: new Set(), months: new Set() });
      const item = yearMap.get(year)!;
      item.employeeIds.add(String(data.employeeId || snapshot.id));
      item.months.add(`${year}-${pad(Number(data.month) + 1)}`);
    });
    setBiometricYears(
      Array.from(yearMap.values())
        .map(item => ({ year: item.year, employeeCount: item.employeeIds.size, monthCount: item.months.size }))
        .sort((a, b) => b.year - a.year)
    );
  };

  const deleteBiometricYear = async (year: number) => {
    if (!isSystemAdmin) {
      setError("Only the System Admin can delete biometric records.");
      return;
    }
    if (!db || !schoolId) {
      setError("School ID is required before deleting biometric records.");
      return;
    }

    setIsDeletingYear(true);
    setError("");
    setMessage("");
    try {
      const [staffSnapshot, monthlySnapshot] = await Promise.all([
        getDocs(query(collection(db, "dtrImportedStaff"), where("schoolId", "==", schoolId))),
        getDocs(query(collection(db, "dtrMonthlyRecords"), where("schoolId", "==", schoolId)))
      ]);

      // Imported staff documents store their year inside employee.year.
      const staffToDelete = staffSnapshot.docs.filter(snapshot => {
        const data: any = snapshot.data();
        return Number(data.employee?.year ?? data.year) === year;
      });
      const monthlyToDelete = monthlySnapshot.docs.filter(snapshot =>
        Number(snapshot.data().year) === year
      );

      const refs = [...staffToDelete, ...monthlyToDelete].map(snapshot => snapshot.ref);
      // Firestore batches are limited to 500 writes.
      for (let offset = 0; offset < refs.length; offset += 450) {
        const batch = writeBatch(db);
        refs.slice(offset, offset + 450).forEach(ref => batch.delete(ref));
        await batch.commit();
      }

      setImportedStaff(prev => prev.filter(item => Number(item.employee?.year) !== year));
      if (Number(employee.year) === year) {
        setSelectedImportedStaff("");
        setRecords(Array.from(
          { length: new Date(employee.year, employee.month + 1, 0).getDate() },
          (_, index) => createRecord(createDate(employee.year, employee.month, index + 1))
        ));
      }
      await refreshBiometricYears();
      setYearToDelete(null);
      setMessage(`Deleted all ${year} biometric attendance data for this school (${staffToDelete.length} imported staff record(s), ${monthlyToDelete.length} monthly record(s)).`);
    } catch (err: any) {
      console.error("Unable to delete biometric yea:", err);
      setError(`Unable to delete ${year} biometric data (${err?.code || "unknown"}): ${err?.message || "Check Firestore permissions."}`);
    } finally {
      setIsDeletingYear(false);
    }
  };
  const [holidayForm, setHolidayForm] = useState<{ date: string; name: string; kind: "regular" | "special" }>({
    date: "",
    name: "",
    kind: "regular"
  });

  useEffect(() => {
    if (!currentUser?.uid || !schoolId) return;
    refreshBiometricYears().catch(err => {
      console.error("Unable to load biometric year list:", err);
      setError(err?.message || "Unable to load uploaded biometric years.");
    });
  }, [schoolId, currentUser?.uid]);

  useEffect(() => {
    const profileDtrId = String(currentUser?.dtrId || currentUser?.employeeId || currentUser?.employeeNo || "").trim();
    setEmployee(prev => {
      const nextName = prev.employeeName || currentUser?.displayName || "";
      const nextId = prev.employeeId || profileDtrId;
      if (nextName === prev.employeeName && nextId === prev.employeeId) return prev;
      return { ...prev, employeeName: nextName, employeeId: nextId };
    });
  }, [currentUser?.displayName, currentUser?.dtrId, currentUser?.employeeId, currentUser?.employeeNo]);

  useEffect(() => {
    let cancelled = false;
    const loadDtrData = async () => {
      if (!db || !schoolId) {
        setError("The school ID is missing. DTR records cannot be loaded.");
        return;
      }
      if (!currentUser?.uid) return;
      try {
        const rosterQuery = query(collection(db, "dtrImportedStaff"), where("schoolId", "==", schoolId));
        const [rosterSnapshot, holidaySnapshot] = await Promise.all([
          getDocs(rosterQuery),
          getDoc(doc(db, "dtrSchoolCalendars", safeDocId(schoolId)))
        ]);
        if (cancelled) return;
        const roster = rosterSnapshot.docs.map(item => item.data() as ImportedStaffRecord);
        setImportedStaff(roster);
        let mine = matchStaffByIdentity(roster, currentUser, currentUser?.displayName || currentUser?.name || "");
        let fallbackMonthlyData: any = null;

        // If no match in dtrImportedStaff, also check dtrMonthlyRecords by saved profile DTR ID.
        const savedProfileDtrId = normalizePersonId(
          currentUser?.dtrId || currentUser?.DTR_ID || currentUser?.employeeId || currentUser?.employeeNo
        );
        if (!mine && savedProfileDtrId) {
          const monthlyListSnap = await getDocs(query(
            collection(db, "dtrMonthlyRecords"),
            where("schoolId", "==", schoolId)
          ));
          if (cancelled) return;
          const matchedMonthly = monthlyListSnap.docs.find(snapshot => {
            const data: any = snapshot.data();
            return normalizePersonId(data.employeeId) === savedProfileDtrId;
          });
          if (matchedMonthly) {
            const mData: any = matchedMonthly.data();
            fallbackMonthlyData = mData;
            mine = {
              employee: {
                employeeId: String(mData.employeeId || currentUser?.dtrId || ""),
                employeeName: String(mData.employeeName || currentUser?.displayName || ""),
                position: String(mData.position || "TEACHER / EMPLOYEE"),
                office: String(mData.office || school?.name || "DEPARTMENT OF EDUCATION"),
                month: Number(mData.month ?? employee.month),
                year: Number(mData.year ?? employee.year)
              },
              records: Array.isArray(mData.records) ? (mData.records as DTRRecord[]) : []
            };
          }
        }

        // Do not load roster[0] as a fallback: it may belong to another teacher.
        if (mine) {
          let latestRecords = mine.records || [];
          let mData: any = fallbackMonthlyData;
          if (!mData) {
            const monthlySnapshot = await getDoc(doc(db, "dtrMonthlyRecords", monthlyDocId(schoolId, mine.employee)));
            if (cancelled) return;
            if (monthlySnapshot.exists()) mData = monthlySnapshot.data();
          }
          if (mData && Array.isArray(mData.records)) {
            latestRecords = mData.records as DTRRecord[];
          }
          if (mData) {
            setRecordMonthStatusOverride(mData?.monthStatus && typeof mData.monthStatus === "object" ? mData.monthStatus : null);
            setUseCalendarCoverage(typeof mData?.useCalendarCoverage === "boolean" ? mData.useCalendarCoverage : true);
          } else {
            setRecordMonthStatusOverride(null);
            setUseCalendarCoverage(true);
          }
          setSelectedImportedStaff(staffKey(mine));
          setEmployee(prev => ({ ...prev, ...mine!.employee }));
          setRecords(latestRecords);
          setMessage(`Loaded DTR for ${mine.employee.employeeName} (ID: ${mine.employee.employeeId}).`);
        } else {
          setSelectedImportedStaff("");
          const rawProfileDtrId = String(currentUser?.dtrId || "").trim();
          if (rawProfileDtrId) {
            setEmployee(prev => ({ ...prev, employeeId: rawProfileDtrId }));
          }
          setMessage(roster.length
            ? rawProfileDtrId
              ? `No uploaded DTR record matched your saved DTR ID (${rawProfileDtrId}). Verify your DTR ID in My Profile or press Enter to search again.`
              : `Loaded ${roster.length} imported teacher record(s). Save your DTR ID in My Profile or enter it here and press Enter.`
            : "No imported teacher records are currently available for this school.");
        }
        const holidayData = holidaySnapshot.exists() ? holidaySnapshot.data() : null;
        if (Array.isArray(holidayData?.holidays)) {
          setCustomHolidays(holidayData.holidays);
          lastSavedHolidaysRef.current = JSON.stringify(holidayData.holidays);
        }
        if (holidayData?.monthStatuses && typeof holidayData.monthStatuses === "object") {
          setSchoolMonthStatuses(holidayData.monthStatuses);
          lastSavedMonthStatusesRef.current = JSON.stringify(holidayData.monthStatuses);
        }
        setFirestoreReady(true);
      } catch (err: any) {
        console.error("Unable to load DTR data:", err);
        if (!cancelled) setError(err?.message || "Unable to load DTR records from the database. Check Firestore permissions.");
      }
    };
    loadDtrData();
    return () => { cancelled = true; };
  }, [schoolId, currentUser?.uid, currentUser?.dtrId]);

  // Load full School Calendar entries (days, openingDate, closingDate, term, localHolidays)
  // from the exact school_calendar source used by AdminSchoolCalendarView.
  useEffect(() => {
    let cancelled = false;
    const loadSchoolCalendar = async () => {
      if (!db || !schoolId || !currentUser?.uid) return;
      try {
        const [settingsSnapshot, calendarSnapshot] = await Promise.all([
          getDoc(doc(db, "settings", "general")),
          getDocs(collection(db, "school_calendar"))
        ]);
        if (cancelled) return;

        const settings = settingsSnapshot.exists() ? settingsSnapshot.data() : {};
        const now = new Date();
        const currentSchoolYearStart = now.getMonth() >= 5 ? now.getFullYear() : now.getFullYear() - 1;
        const currentSchoolYear = `${currentSchoolYearStart}-${currentSchoolYearStart + 1}`;
        const resolvedActiveSY = String(settings.activeSchoolYear || currentSchoolYear).trim();
        setActiveSchoolYear(resolvedActiveSY);

        const parsedEntries: SchoolCalendarEntry[] = [];
        calendarSnapshot.docs.forEach(calendarDoc => {
          const data: any = calendarDoc.data();
          const year = Number(data.year);
          const monthIndex = MONTHS.findIndex(
            monthName => monthName.toLowerCase() === String(data.month || "").trim().toLowerCase()
          );
          if (!Number.isInteger(year) || year < 1900 || monthIndex < 0) return;

          const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
          const openingDate = Math.max(1, Math.min(daysInMonth, parseInt(String(data.openingDate ?? 1), 10) || 1));
          const closingDate = Math.max(openingDate, Math.min(daysInMonth, parseInt(String(data.closingDate ?? daysInMonth), 10) || daysInMonth));
          const localHolidays: number[] = Array.isArray(data.localHolidays)
            ? Array.from(new Set<number>(
                data.localHolidays
                  .map((rawDay: any) => Number(rawDay))
                  .filter((day: number) => Number.isInteger(day) && day >= 1 && day <= daysInMonth)
              )).sort((a, b) => a - b)
            : [];
          const storedDays = Number(data.days);

          parsedEntries.push({
            id: calendarDoc.id,
            schoolYear: String(data.schoolYear || "").trim(),
            year,
            monthIndex,
            monthName: MONTHS[monthIndex],
            term: parseInt(String(data.term ?? 1), 10) || 1,
            days: Number.isFinite(storedDays) && storedDays >= 0 ? storedDays : 0,
            openingDate,
            closingDate,
            localHolidays
          });
        });

        setSchoolCalendarEntries(parsedEntries);
      } catch (calendarError: any) {
        console.error("Unable to load the School Calendar database entries for DTR:", calendarError);
        if (!cancelled) {
          setSchoolCalendarEntries([]);
          setError(calendarError?.message || "Unable to load School Calendar entries from the database.");
        }
      }
    };

    loadSchoolCalendar();
    return () => { cancelled = true; };
  }, [schoolId, currentUser?.uid]);

  // Load the school's configured official hours (undertime basis) from Firestore.
  // Depends on currentUser?.uid so the read retries after authentication resolves
  // on refresh: an early pre-auth read can be denied, and without a retry the
  // screen stays on the default schedule even though a saved document exists.
  useEffect(() => {
    let cancelled = false;
    const loadOfficialSchedule = async () => {
      if (!db || !schoolId) {
        lastSavedScheduleRef.current = JSON.stringify(DEFAULT_OFFICIAL_SCHEDULE);
        return;
      }
      try {
        const snapshot = await getDoc(doc(db, "dtrSchoolSettings", safeDocId(schoolId)));
        if (cancelled) return;
        const data = snapshot.exists() ? snapshot.data() : null;
        const officialHours = data?.officialHours;
        const loaded: OfficialSchedule = {
          amIn: typeof officialHours?.amIn === "string" && officialHours.amIn ? officialHours.amIn : DEFAULT_OFFICIAL_SCHEDULE.amIn,
          amOut: typeof officialHours?.amOut === "string" && officialHours.amOut ? officialHours.amOut : DEFAULT_OFFICIAL_SCHEDULE.amOut,
          pmIn: typeof officialHours?.pmIn === "string" && officialHours.pmIn ? officialHours.pmIn : DEFAULT_OFFICIAL_SCHEDULE.pmIn,
          pmOut: typeof officialHours?.pmOut === "string" && officialHours.pmOut ? officialHours.pmOut : DEFAULT_OFFICIAL_SCHEDULE.pmOut
        };
        if (cancelled) return;
        setOfficialSchedule(loaded);
        setSavedOfficialSchedule(loaded);
        // Mark the loaded value as already saved so the Save button stays
        // disabled until the admin actually changes a time.
        lastSavedScheduleRef.current = JSON.stringify(loaded);
      } catch (scheduleError: any) {
        console.error("Unable to load the school official hours:", {
          code: scheduleError?.code,
          message: scheduleError?.message,
          schoolId
        });
        // Pre-auth attempts on refresh may be denied; stay quiet until a user
        // is signed in, then surface the real code/message instead of silently
        // falling back to the default 8-hour schedule.
        if (!cancelled && currentUser?.uid) {
          setError(`Official hours could not be loaded from Firestore (${scheduleError?.code || "unknown"}): ${scheduleError?.message || "Check the dtrSchoolSettings read rules and this user's access."} Showing the default schedule until it loads.`);
        }
      }
    };
    loadOfficialSchedule();
    return () => { cancelled = true; };
  }, [schoolId, currentUser?.uid, db]);

  // Derive holidays from the active school year (plus fallback to any matching year/month entry).
  const schoolCalendarHolidays = useMemo<CustomHoliday[]>(() => {
    const items: CustomHoliday[] = [];
    const seenPeriods = new Set<string>();
    schoolCalendarEntries.forEach(entry => {
      if (entry.schoolYear && activeSchoolYear && entry.schoolYear !== activeSchoolYear) {
        // Include non-active school year entries only if no active SY entry exists for that period
        const hasActive = schoolCalendarEntries.some(
          other => other.schoolYear === activeSchoolYear && other.year === entry.year && other.monthIndex === entry.monthIndex
        );
        if (hasActive) return;
      }
      seenPeriods.add(`${entry.year}-${entry.monthIndex}`);
      entry.localHolidays.forEach(day => {
        items.push({
          date: createDate(entry.year, entry.monthIndex, day),
          name: "HOLIDAY",
          kind: "special"
        });
      });
    });
    return Array.from(new Map(items.map(item => [item.date, item])).values())
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [schoolCalendarEntries, activeSchoolYear]);

  const effectiveHolidays = useMemo(() => {
    const merged = [...schoolCalendarHolidays, ...customHolidays];
    return Array.from(new Map(merged.map(item => [`${item.date}|${item.name}`, item])).values())
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [schoolCalendarHolidays, customHolidays]);

  const currentMonthKey = monthPeriodKey(employee.year, employee.month);

  const activeMonthCalendar = useMemo(
    () => getMonthCalendarSummary(schoolCalendarEntries, activeSchoolYear, employee.year, employee.month),
    [schoolCalendarEntries, activeSchoolYear, employee.year, employee.month]
  );

  // Per-month summaries for the currently selected year (used by Month dropdown & Admin table)
  const yearMonthCalendarMap = useMemo(() => {
    const map: Record<number, MonthCalendarSummary | null> = {};
    for (let m = 0; m < 12; m++) {
      map[m] = getMonthCalendarSummary(schoolCalendarEntries, activeSchoolYear, employee.year, m);
    }
    return map;
  }, [schoolCalendarEntries, activeSchoolYear, employee.year]);

  const effectiveMonthStatus: MonthStatusConfig = useMemo(() => {
    if (recordMonthStatusOverride && recordMonthStatusOverride.type && recordMonthStatusOverride.type !== "auto") {
      return recordMonthStatusOverride;
    }
    const schoolWide = schoolMonthStatuses[currentMonthKey];
    if (schoolWide && schoolWide.type && schoolWide.type !== "auto") {
      return schoolWide;
    }
    return { type: "auto", scope: "all" };
  }, [recordMonthStatusOverride, schoolMonthStatuses, currentMonthKey]);

  const effectiveMonthStatusOption = useMemo(
    () => MONTH_STATUS_OPTIONS.find(opt => opt.value === effectiveMonthStatus.type) || MONTH_STATUS_OPTIONS[0],
    [effectiveMonthStatus.type]
  );

  const effectiveMonthStatusLabel = useMemo(() => {
    if (effectiveMonthStatus.type === "auto") return "";
    if (effectiveMonthStatus.type.startsWith("custom_")) {
      return (effectiveMonthStatus.customLabel || "").trim() || effectiveMonthStatusOption.defaultRemark;
    }
    return effectiveMonthStatusOption.defaultRemark;
  }, [effectiveMonthStatus, effectiveMonthStatusOption]);

  const matchingScanLogsCount = useMemo(() => {
    const targetMonthStr = pad(employee.month + 1);
    const targetYearStr = String(employee.year);
    return scanLogs.filter(log => {
      if (!log.scanDate) return false;
      const [y, m] = log.scanDate.split("-");
      if (y !== targetYearStr || m !== targetMonthStr) return false;
      if (!employee.employeeName.trim()) return true;
      const empLower = employee.employeeName.toLowerCase();
      const nameMatch = log.studentName?.toLowerCase().includes(empLower);
      const idMatch = employee.employeeId && (log.studentId === employee.employeeId || log.lrn === employee.employeeId);
      return nameMatch || idMatch;
    }).length;
  }, [scanLogs, employee.month, employee.year, employee.employeeName, employee.employeeId]);

  const updateEmployee = (field: keyof Employee, value: string | number) => {
    // Changing the DTR ID invalidates the previously selected record until the
    // newly typed ID is successfully found in Firestore.
    if (field === "employeeId" && normalizePersonId(value) !== normalizePersonId(employee.employeeId)) {
      setSelectedImportedStaff("");
    }
    setEmployee(prev => ({
      ...prev,
      [field]: value
    }));
  };

  const changePeriod = async (month: number, year: number) => {
    if (!Number.isInteger(year) || year < 1900 || year > 2200) {
      setError("Please enter a valid year.");
      return;
    }
    setError("");
    const targetEmployee = { ...employee, month, year };
    const days = new Date(year, month + 1, 0).getDate();
    let nextRecords = Array.from({ length: days }, (_, index) => createRecord(createDate(year, month, index + 1)));
    let nextMonthStatus: MonthStatusConfig | null = null;
    let nextUseCoverage = true;
    if (db && schoolId) {
      try {
        const snapshot = await getDoc(doc(db, "dtrMonthlyRecords", monthlyDocId(schoolId, targetEmployee)));
        if (snapshot.exists()) {
          const data: any = snapshot.data();
          if (Array.isArray(data.records)) nextRecords = data.records;
          if (data.monthStatus && typeof data.monthStatus === "object") nextMonthStatus = data.monthStatus;
          if (typeof data.useCalendarCoverage === "boolean") nextUseCoverage = data.useCalendarCoverage;
        }
      } catch (err) {
        console.error(err);
        setError("Unable to load this month's DTR records.");
      }
    }
    setEmployee(prev => ({ ...prev, month, year }));
    setRecords(nextRecords);
    setRecordMonthStatusOverride(nextMonthStatus);
    setUseCalendarCoverage(nextUseCoverage);
  };

  const updateRecord = (index: number, field: keyof DTRRecord, value: string) => {
    setRecords(prev =>
      prev.map((record, i) =>
        i === index ? { ...record, [field]: value } : record
      )
    );
  };

  const clearRecord = (index: number) => {
    setRecords(prev =>
      prev.map((record, i) =>
        i === index ? createRecord(record.date) : record
      )
    );
  };

  // ========================================
  // AUTO-FILL FROM SYSTEM DAILY SCAN LOGS
  // ========================================

  const handleFillFromDailyAttendanceLogs = () => {
    if (!scanLogs.length) {
      setError("No attendance scan logs found in the system yet.");
      return;
    }

    const targetMonthStr = pad(employee.month + 1);
    const targetYearStr = String(employee.year);

    let monthLogs = scanLogs.filter(log => {
      if (!log.scanDate) return false;
      const [y, m] = log.scanDate.split("-");
      return y === targetYearStr && m === targetMonthStr;
    });

    if (employee.employeeName.trim() || employee.employeeId.trim()) {
      const empLower = employee.employeeName.toLowerCase();
      const empIdNorm = normalizePersonId(employee.employeeId);
      const filtered = monthLogs.filter(log => {
        const nameMatch = empLower && log.studentName?.toLowerCase().includes(empLower);
        const idMatch = empIdNorm && (
          normalizePersonId(log.employeeId) === empIdNorm ||
          normalizePersonId(log.studentId) === empIdNorm ||
          normalizePersonId(log.lrn) === empIdNorm
        );
        return Boolean(nameMatch || idMatch);
      });
      if (filtered.length > 0) {
        monthLogs = filtered;
      }
    }

    if (monthLogs.length === 0) {
      setError(`No attendance logs found matching "${employee.employeeName || "selected period"}" for ${MONTHS[employee.month]} ${employee.year}.`);
      return;
    }

    const logsByDate = new Map<string, AttendanceScanLog[]>();
    monthLogs.forEach(log => {
      const list = logsByDate.get(log.scanDate) || [];
      list.push(log);
      logsByDate.set(log.scanDate, list);
    });

    let daysPopulated = 0;

    setRecords(prev =>
      prev.map(record => {
        if (statusFor(record.date).isNonWorking) return record;

        const dayLogs = logsByDate.get(record.date);
        if (!dayLogs || dayLogs.length === 0) {
          return record;
        }

        dayLogs.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

        let amIn = "";
        let amOut = "";
        let pmIn = "";
        let pmOut = "";

        dayLogs.forEach(log => {
          const parsed = parseTimeInput(log.scanTime);
          if (log.dtrSlot === "AM_IN") {
            amIn = parsed;
            return;
          }
          if (log.dtrSlot === "AM_OUT") {
            amOut = parsed;
            return;
          }
          if (log.dtrSlot === "PM_IN") {
            pmIn = parsed;
            return;
          }
          if (log.dtrSlot === "PM_OUT") {
            pmOut = parsed;
            return;
          }

          const lunchMidMins = Math.round(
            (scheduleMinutes(savedOfficialSchedule.amOut, 720) +
              scheduleMinutes(savedOfficialSchedule.pmIn, 780)) / 2
          );
          const timeMins = getMinutes(log.scanTime) ?? 480;
          if (timeMins < lunchMidMins) {
            if (log.scanType === "IN" && !amIn) {
              amIn = parsed;
            } else if (log.scanType === "OUT") {
              amOut = parsed;
            }
          } else {
            if (log.scanType === "IN" && !pmIn) {
              pmIn = parsed;
            } else if (log.scanType === "OUT") {
              pmOut = parsed;
            }
          }
        });

        const hasExplicitSlot = dayLogs.some(log => Boolean(log.dtrSlot));
        if (!hasExplicitSlot && dayLogs.length === 2 && !amOut && !pmIn) {
          const first = dayLogs[0];
          const last = dayLogs[1];
          const firstMins = getMinutes(first.scanTime) ?? 480;
          const lastMins = getMinutes(last.scanTime) ?? 1020;
          const lunchMidMins = Math.round(
            (scheduleMinutes(savedOfficialSchedule.amOut, 720) +
              scheduleMinutes(savedOfficialSchedule.pmIn, 780)) / 2
          );

          if (firstMins < lunchMidMins && lastMins >= lunchMidMins) {
            amIn = parseTimeInput(first.scanTime);
            amOut = officialSchedule.amOut;
            pmIn = officialSchedule.pmIn;
            pmOut = parseTimeInput(last.scanTime);
          }
        }

        daysPopulated++;
        return {
          ...record,
          morningIn: amIn || record.morningIn,
          morningOut: amOut || record.morningOut,
          afternoonIn: pmIn || record.afternoonIn,
          afternoonOut: pmOut || record.afternoonOut,
          remarks: record.remarks || "Present (QR Scan)"
        };
      })
    );

    setMessage(`Successfully filled Daily Attendance Records from ${monthLogs.length} scan logs across ${daysPopulated} day(s)!`);
    setError("");
  };

  // ========================================
  // AUTO-FILL STANDARD WORKING HOURS
  // ========================================

  const handleAutoFillOfficialWorkingHours = async () => {
    if (!isSystemAdmin) {
      setError("Only the System Admin can run Auto-Fill Official Working Hours.");
      return;
    }
    if (!db || !schoolId) {
      setError("The school ID is missing. Auto-Fill cannot be saved to Firestore.");
      return;
    }
    if (!employee.employeeId.trim() || !employee.employeeName.trim()) {
      setError("Select or load a teacher's DTR record before running Auto-Fill.");
      return;
    }

    setIsSavingDtr(true);
    setError("");
    setMessage("");
    try {
      let workingDays = 0;
      let disabledDays = 0;
      const updatedRecords = printRows.map(record => {
        const status = statusFor(record.date);
        if (status.isNonWorking) {
          disabledDays++;
          return {
            ...record,
            morningIn: "",
            morningOut: "",
            afternoonIn: "",
            afternoonOut: "",
            remarks: status.label
          };
        }
        workingDays++;
        const staleNonWorkingRemarks =
          record.remarks === "Saturday" || record.remarks === "Sunday" ||
          record.remarks === "Before School Opening" || record.remarks === "No Classes / Break" ||
          NON_WORKING_STATUS_LABELS.has(record.remarks) ||
          FIXED_HOLIDAYS.some(h => record.remarks === h.name) ||
          effectiveHolidays.some(h => record.remarks === h.name);
        return {
          ...record,
          morningIn: officialSchedule.amIn,
          morningOut: officialSchedule.amOut,
          afternoonIn: officialSchedule.pmIn,
          afternoonOut: officialSchedule.pmOut,
          remarks: staleNonWorkingRemarks ? "" : record.remarks
        };
      });

      // Update the screen and persist the generated attendance in the same action.
      setRecords(updatedRecords);
      const payload = {
        schoolId,
        employeeId: employee.employeeId.trim(),
        employeeName: employee.employeeName.trim(),
        position: employee.position || "",
        office: employee.office || "",
        year: employee.year,
        month: employee.month,
        records: updatedRecords,
        monthStatus: recordMonthStatusOverride || null,
        useCalendarCoverage,
        updatedAt: new Date().toISOString(),
        updatedBy: currentUser?.uid || "",
        autoFilled8HourSchedule: true
      };
      await setDoc(
        doc(db, "dtrMonthlyRecords", monthlyDocId(schoolId, employee)),
        payload,
        { merge: true }
      );

      setMessage(
        `Auto-filled and saved to Firestore: ${workingDays} working day(s) set to the official schedule ` +
        `(${officialScheduleText(officialSchedule)}). ` +
        `${disabledDays} Saturday/Sunday/holiday(s) were left blank with merged attendance cells.`
      );
    } catch (err: any) {
      console.error("DTR Auto-Fill Firestore save failed:", err);
      setError(`Auto-Fill was applied on screen but could not be saved to Firestore (${err?.code || "unknown"}): ${err?.message || "Check Firestore permissions."}`);
    } finally {
      setIsSavingDtr(false);
    }
  };

  const handleClearAllTimes = () => {
    setRecords(prev =>
      prev.map(record => createRecord(record.date))
    );
    setMessage("Cleared all attendance times from the table.");
  };



  // ========================================
  // UPLOAD EXCEL TEMPLATE / ATTENDANCE FILE
  // ========================================

  const handleUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setMessage("");
    setError("");

    const extension = file.name.substring(file.name.lastIndexOf(".")).toLowerCase();
    if (![".xls", ".xlsx"].includes(extension)) {
      setError("Only .xls and .xlsx Excel files are supported.");
      event.target.value = "";
      return;
    }

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: "array", cellStyles: true });

      if (!workbook.SheetNames.length) {
        throw new Error("No worksheets found in the file.");
      }

      const attendanceLogSheetName = workbook.SheetNames.find(
        name => name.trim().toLowerCase() === "att.log report"
      );
      if (attendanceLogSheetName) {
        const attendanceSheet = workbook.Sheets[attendanceLogSheetName];
        const staff = extractStandardReportEmployees(
          attendanceSheet,
          school?.name || employee.office,
          employee.month,
          employee.year
        );

        if (!staff.length) {
          throw new Error('The "Att.log report" worksheet was found, but no employee attendance rows could be read.');
        }

        const matchedStaff = matchStaffByIdentity(
          staff,
          currentUser,
          currentUser?.displayName || currentUser?.name || employee.employeeName
        );
        const initialStaff = matchedStaff || staff[0];
        const selectedId = `${initialStaff.employee.employeeId}|${initialStaff.employee.employeeName}`;

        if (!db || !schoolId) throw new Error("School ID is required before importing attendance into the database.");
        await Promise.all(staff.map(async item => {
          const payload = {
            ...item,
            schoolId,
            employeeId: item.employee.employeeId || "",
            employeeName: item.employee.employeeName || "",
            importedAt: new Date().toISOString(),
            importedBy: currentUser?.uid || ""
          };
          await setDoc(doc(db, "dtrImportedStaff", staffDocId(schoolId, item)), payload, { merge: true });
          await setDoc(doc(db, "dtrMonthlyRecords", monthlyDocId(schoolId, item.employee)), {
            schoolId, employeeId: item.employee.employeeId, employeeName: item.employee.employeeName,
            year: item.employee.year, month: item.employee.month, records: item.records, updatedAt: new Date().toISOString()
          }, { merge: true });
        }));
        await refreshBiometricYears();

        setTemplate(null);
        setIsStandardAttendanceReport(true);
        setImportedStaff(prev => {
          const merged = [...staff];
          prev.forEach(existing => { if (!merged.some(item => staffKey(item) === staffKey(existing))) merged.push(existing); });
          return merged;
        });
        setSelectedImportedStaff(selectedId);
        setRecords(initialStaff.records);
        setEmployee(initialStaff.employee);
        setTemplateInfo({
          fileName: file.name,
          sheetNames: workbook.SheetNames,
          selectedSheet: attendanceLogSheetName,
          extractedRecordsCount: initialStaff.records.filter(record =>
            record.morningIn || record.morningOut || record.afternoonIn || record.afternoonOut
          ).length
        });
        setSelectedSheet(attendanceLogSheetName);
        setMessage(
          `Loaded ${staff.length} employees from "${attendanceLogSheetName}". ` +
          `${matchedStaff ? "Your record was matched by ID/name and populated automatically." : "Select your name from the imported staff list to load your DTR."}`
        );
        setShowUpload(false);
        event.target.value = "";
        return;
      }

      const firstSheet = workbook.SheetNames[0];
      const activeWorksheet = workbook.Sheets[firstSheet];
      const extracted = extractRecordsFromUploadedSheet(activeWorksheet, employee.month, employee.year);
      const extractedCount = extracted.records.filter(record =>
        record.morningIn || record.morningOut || record.afternoonIn || record.afternoonOut
      ).length;

      setIsStandardAttendanceReport(false);
      if (extractedCount > 0) {
        setRecords(extracted.records);
        if (extracted.employee?.employeeName) {
          setEmployee(prev => ({
            ...prev,
            employeeName: extracted.employee?.employeeName || prev.employeeName,
            employeeId: extracted.employee?.employeeId || prev.employeeId,
            office: extracted.employee?.office || prev.office,
            position: extracted.employee?.position || prev.position
          }));
        }
      }

      setTemplate(buffer);
      setTemplateInfo({
        fileName: file.name,
        sheetNames: workbook.SheetNames,
        selectedSheet: firstSheet,
        extractedRecordsCount: extractedCount
      });
      setSelectedSheet(firstSheet);

      setMessage(
        extractedCount > 0
          ? `Successfully loaded "${file.name}" and auto-filled ${extractedCount} daily attendance records from the sheet!`
          : `Excel template "${file.name}" loaded successfully! Ready to generate your DTR report.`
      );
      setShowUpload(false);
    } catch (err: any) {
      console.error(err);
      setError(err?.message || "Unable to read the uploaded Excel file.");
    }

    event.target.value = "";
  };

  const handleImportedStaffChange = async (value: string) => {
    const staffRecord = importedStaff.find(item => staffKey(item) === value);
    if (!staffRecord) return;
    let nextRecords = staffRecord.records || [];
    let nextMonthStatus: MonthStatusConfig | null = null;
    let nextUseCoverage = true;
    if (db && schoolId) {
      try {
        const saved = await getDoc(doc(db, "dtrMonthlyRecords", monthlyDocId(schoolId, staffRecord.employee)));
        if (saved.exists()) {
          const data: any = saved.data();
          if (Array.isArray(data.records)) nextRecords = data.records;
          if (data.monthStatus && typeof data.monthStatus === "object") nextMonthStatus = data.monthStatus;
          if (typeof data.useCalendarCoverage === "boolean") nextUseCoverage = data.useCalendarCoverage;
        }
      } catch (err) { console.error(err); setError("Unable to retrieve this employee's saved monthly DTR."); return; }
    }
    setSelectedImportedStaff(value);
    setEmployee(staffRecord.employee);
    setRecords(nextRecords);
    setRecordMonthStatusOverride(nextMonthStatus);
    setUseCalendarCoverage(nextUseCoverage);
    setTemplateInfo(prev => prev ? {
      ...prev,
      extractedRecordsCount: nextRecords.filter(record =>
        record.morningIn || record.morningOut || record.afternoonIn || record.afternoonOut
      ).length
    } : prev);
    setMessage(`Loaded attendance records for ${staffRecord.employee.employeeName}.`);
    setError("");
  };

  const handleLookupByDtrId = async (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();

    const typedDtrId = employee.employeeId.trim();
    if (!typedDtrId) {
      setError("Enter your DTR ID number, then press Enter to search the Firestore records.");
      return;
    }
    if (!db || !schoolId) {
      setError("Your school ID is not available. Please ask the administrator to verify your school assignment before searching DTR records.");
      return;
    }

    const normalizedQuery = normalizePersonId(typedDtrId);
    setError("");
    setMessage("Searching the school's imported DTR records...");

    try {
      // Query Firestore every time, so this works on a different device/browser.
      const rosterSnapshot = await getDocs(query(
        collection(db, "dtrImportedStaff"),
        where("schoolId", "==", schoolId)
      ));
      const roster: ImportedStaffRecord[] = rosterSnapshot.docs
        .map(snapshot => {
          const data: any = snapshot.data();
          const employeeData = data.employee || data;
          if (!employeeData?.employeeId || !employeeData?.employeeName) return null;
          return {
            employee: {
              employeeId: String(employeeData.employeeId),
              employeeName: String(employeeData.employeeName),
              position: String(employeeData.position || "TEACHER / EMPLOYEE"),
              office: String(employeeData.office || school?.name || "DEPARTMENT OF EDUCATION"),
              month: Number(employeeData.month ?? employee.month),
              year: Number(employeeData.year ?? employee.year)
            },
            records: Array.isArray(data.records) ? data.records : []
          } as ImportedStaffRecord;
        })
        .filter((item): item is ImportedStaffRecord => Boolean(item));

      let match = roster.find(item => normalizePersonId(item.employee.employeeId) === normalizedQuery);
      let matchedEmployee: Employee | null = match ? match.employee : null;
      let nextRecords: DTRRecord[] = match?.records || [];

      if (!match) {
        // Backward-compatible search for monthly DTR documents from older imports.
        const monthlySnapshot = await getDocs(query(
          collection(db, "dtrMonthlyRecords"),
          where("schoolId", "==", schoolId)
        ));
        const monthlyDoc = monthlySnapshot.docs.find(snapshot => {
          const data: any = snapshot.data();
          return normalizePersonId(data.employeeId) === normalizedQuery;
        });
        if (monthlyDoc) {
          const data: any = monthlyDoc.data();
          matchedEmployee = {
            employeeId: String(data.employeeId || typedDtrId),
            employeeName: String(data.employeeName || ""),
            position: String(data.position || "TEACHER / EMPLOYEE"),
            office: String(data.office || school?.name || "DEPARTMENT OF EDUCATION"),
            month: Number(data.month ?? employee.month),
            year: Number(data.year ?? employee.year)
          };
          nextRecords = Array.isArray(data.records) ? data.records : [];
          match = { employee: matchedEmployee, records: nextRecords };
        }
      }

      if (!match || !matchedEmployee) {
        setImportedStaff(roster);
        setMessage("");
        setError(`DTR ID "${typedDtrId}" was not found in this school's Firestore records. Check the number or ask the System Admin to re-import the biometric attendance using the correct school assignment.`);
        return;
      }

      // Prefer the latest saved monthly DTR over the original imported copy.
      const savedMonth = await getDoc(doc(db, "dtrMonthlyRecords", monthlyDocId(schoolId, matchedEmployee)));
      let nextMonthStatus: MonthStatusConfig | null = null;
      let nextUseCoverage = true;
      if (savedMonth.exists()) {
        const data: any = savedMonth.data();
        if (Array.isArray(data.records)) nextRecords = data.records as DTRRecord[];
        if (data.monthStatus && typeof data.monthStatus === "object") nextMonthStatus = data.monthStatus;
        if (typeof data.useCalendarCoverage === "boolean") nextUseCoverage = data.useCalendarCoverage;
      }

      const matchKey = staffKey(match);
      setImportedStaff(prev => {
        const merged = [...roster];
        if (!merged.some(item => staffKey(item) === matchKey)) merged.push(match!);
        return merged;
      });
      setSelectedImportedStaff(matchKey);
      setEmployee(prev => ({ ...prev, ...matchedEmployee! }));
      setRecords(nextRecords);
      setRecordMonthStatusOverride(nextMonthStatus);
      setUseCalendarCoverage(nextUseCoverage);
      setMessage(`DTR ID verified. Loaded ${nextRecords.length} daily record(s) for ${matchedEmployee.employeeName}.`);
      setError("");
    } catch (err: any) {
      console.error("DTR ID Firestore lookup failed:", {
        code: err?.code,
        message: err?.message,
        schoolId,
        dtrId: typedDtrId,
        uid: currentUser?.uid
      });
      setMessage("");
      setError(`DTR ID search failed (${err?.code || "unknown"}): ${err?.message || "Check Firestore permissions and the teacher's school assignment."}`);
    }
  };

  // ========================================
  // TOTALS COMPUTATION
  // ========================================

  const statusFor = (dateStr: string) =>
    getDayStatus(dateStr, effectiveHolidays, {
      calendar: activeMonthCalendar,
      monthStatus: effectiveMonthStatus,
      useCalendarCoverage
    });

  const handleMonthStatusChange = (nextType: string) => {
    if (nextType === "auto") {
      setRecordMonthStatusOverride(null);
      return;
    }
    const opt = MONTH_STATUS_OPTIONS.find(o => o.value === nextType);
    setRecordMonthStatusOverride(prev => ({
      type: nextType,
      scope: opt?.defaultScope || "all",
      customLabel: nextType.startsWith("custom_") ? (prev?.customLabel || "") : ""
    }));
  };

  const handleSchoolMonthStatusChange = (year: number, monthIndex: number, nextType: string) => {
    const key = monthPeriodKey(year, monthIndex);
    setSchoolMonthStatuses(prev => {
      const next = { ...prev };
      if (nextType === "auto") {
        delete next[key];
      } else {
        const opt = MONTH_STATUS_OPTIONS.find(o => o.value === nextType);
        next[key] = {
          type: nextType,
          scope: opt?.defaultScope || "all",
          customLabel: nextType.startsWith("custom_") ? (prev[key]?.customLabel || "") : ""
        };
      }
      return next;
    });
  };

  const handleSaveSchoolMonthStatuses = async () => {
    if (!isSystemAdmin || !db || !schoolId) return;
    setIsSavingMonthStatuses(true);
    setError("");
    setMessage("");
    try {
      await setDoc(doc(db, "dtrSchoolCalendars", safeDocId(schoolId)), {
        schoolId,
        monthStatuses: schoolMonthStatuses,
        updatedAt: new Date().toISOString()
      }, { merge: true });
      lastSavedMonthStatusesRef.current = JSON.stringify(schoolMonthStatuses);
      setMessage(`Saved school-wide month classifications (vacation/break labels) for ${employee.year}.`);
    } catch (err: any) {
      console.error("Unable to save month classifications:", err);
      setError(`Unable to save month settings to Firestore (${err?.code || "unknown"}): ${err?.message || "Check dtrSchoolCalendars rules."}`);
    } finally {
      setIsSavingMonthStatuses(false);
    }
  };

  const schoolMonthStatusesDirty = JSON.stringify(schoolMonthStatuses) !== lastSavedMonthStatusesRef.current;

  // Persist DTR-specific school holidays. Admin-only: the holiday editor panel
  // itself is admin-only, and teacher accounts are denied these writes.
  useEffect(() => {
    if (!isSystemAdmin || !firestoreReady || !db || !schoolId) return;
    const serialized = JSON.stringify(customHolidays);
    if (serialized === lastSavedHolidaysRef.current) return;
    setDoc(doc(db, "dtrSchoolCalendars", safeDocId(schoolId)), {
      schoolId, holidays: customHolidays, updatedAt: new Date().toISOString()
    }, { merge: true }).then(() => {
      lastSavedHolidaysRef.current = serialized;
    }).catch(err => {
      console.error("Unable to save school holidays:", err);
      setError(`Unable to save school holidays to Firestore (${err?.code || "unknown"}): ${err?.message || "Check the dtrSchoolCalendars Firestore security rules and the signed-in user's admin role."}`);
    });
  }, [customHolidays, firestoreReady, schoolId, isSystemAdmin]);

  // Official office hours are persisted on demand through
  // handleSaveOfficialSchedule (the panel's Save button), not automatically
  // on every change. Teachers only read these values; writes stay admin-only.

  const addCustomHoliday = () => {
    const date = holidayForm.date;
    const name = holidayForm.name.trim();
    if (!date || !name) {
      setError("Enter both the holiday date and name before saving it to the school calendar.");
      return;
    }
    setCustomHolidays(prev =>
      [
        ...prev.filter(h => h.date !== date),
        { date, name, kind: holidayForm.kind }
      ].sort((a, b) => a.date.localeCompare(b.date))
    );
    setHolidayForm({ date: "", name: "", kind: "regular" });
    setMessage(
      `${name} saved as a ${holidayForm.kind === "regular" ? "Regular Holiday" : "Special / customized non-working day"}. Time entries are disabled on that date.`
    );
    setError("");
  };

  const removeCustomHoliday = (date: string) => {
    setCustomHolidays(prev => prev.filter(h => h.date !== date));
    setMessage("Holiday removed from the school calendar.");
  };

  const printRows = useMemo(() => {
    const days = new Date(employee.year, employee.month + 1, 0).getDate();
    const byDate = new Map(records.map(record => [record.date, record]));
    return Array.from({ length: days }, (_, index) => {
      const date = createDate(employee.year, employee.month, index + 1);
      return byDate.get(date) ?? createRecord(date);
    });
  }, [records, employee.year, employee.month]);

  const totals = useMemo(() => {
    const total = printRows.reduce(
      (sum, record) => sum + calculateDailyHours(record),
      0
    );

    const daysPresent = printRows.filter(
      record => calculateDailyHours(record) > 0 || (record.morningIn && record.afternoonOut)
    ).length;

    const workingDaysInMonth = printRows.filter(record => !statusFor(record.date).isNonWorking).length;

    const totalUndertimeMinutes = printRows.reduce(
      (sum, record) => {
        // Count a fully blank day as a full scheduled-day undertime only on
        // regular working days. Weekends, holidays, outside-calendar days and vacation/break days are excluded.
        if (statusFor(record.date).isNonWorking) return sum;
        return sum + calculateDailyUndertime(record, savedOfficialSchedule).totalMinutes;
      },
      0
    );

    return {
      total,
      daysPresent,
      workingDaysInMonth,
      formatted: formatHours(total),
      totalUndertimeMinutes
    };
  }, [printRows, savedOfficialSchedule, effectiveHolidays, activeMonthCalendar, effectiveMonthStatus, useCalendarCoverage]);

  // ========================================
  // EXPLICIT FIRESTORE SAVE
  // Teachers save changes only when they click Update.
  // ========================================
  const handleUpdateDtr = async () => {
    if (!db || !schoolId) {
      setError("The school ID is missing. DTR cannot be saved to Firestore.");
      return;
    }
    if (!selectedImportedStaff) {
      setError("Please enter your DTR ID and press Enter to load your own record before updating.");
      return;
    }
    if (!employee.employeeId.trim() || !employee.employeeName.trim()) {
      setError("Employee name and DTR ID are required before saving.");
      return;
    }

    setIsSavingDtr(true);
    setError("");
    setMessage("");
    try {
      const payload = {
        schoolId,
        employeeId: employee.employeeId.trim(),
        employeeName: employee.employeeName.trim(),
        position: employee.position || "",
        office: employee.office || "",
        year: employee.year,
        month: employee.month,
        records: printRows,
        monthStatus: recordMonthStatusOverride || null,
        useCalendarCoverage,
        updatedAt: new Date().toISOString(),
        updatedBy: currentUser?.uid || ""
      };

      await setDoc(
        doc(db, "dtrMonthlyRecords", monthlyDocId(schoolId, employee)),
        payload,
        { merge: true }
      );

      setMessage(`DTR for ${employee.employeeName} (${MONTHS[employee.month]} ${employee.year}) was successfully updated in Firestore.`);
    } catch (err: any) {
      console.error("DTR Firestore update failed:", {
        code: err?.code,
        message: err?.message,
        schoolId,
        uid: currentUser?.uid,
        employeeId: employee.employeeId,
        year: employee.year,
        month: employee.month
      });
      setError(`Firestore update failed (${err?.code || "unknown"}): ${err?.message || "Check the DTR Firestore security rules and the signed-in user's schoolId."}`);
    } finally {
      setIsSavingDtr(false);
    }
  };

  // ========================================
  // GENERATE DTR REPORT USING UPLOADED FILE
  // ========================================

  const generateReport = () => {
    if (!employee.employeeName.trim()) {
      setError("Please enter the Employee Name before generating the report.");
      return;
    }

    try {
      let finalWorkbook: XLSX.WorkBook;

      if (template) {
        finalWorkbook = fillUploadedExcelTemplate(
          template,
          selectedSheet || templateInfo?.selectedSheet || "Sheet1",
          employee,
          records,
          totals,
          effectiveHolidays,
          savedOfficialSchedule,
          resolvedSchoolHeadName,
          resolvedSchoolHeadTitle,
          statusFor
        );
      } else {
        finalWorkbook = createOfficialDepEdCSCForm48(
          employee,
          records,
          totals,
          effectiveHolidays,
          savedOfficialSchedule,
          resolvedSchoolHeadName,
          resolvedSchoolHeadTitle,
          statusFor
        );
      }

      const fileName = `DTR_${employee.employeeName.replace(/\s+/g, "_")}_${employee.year}_${pad(employee.month + 1)}.xlsx`;
      if (template) {
        const targetSheet = selectedSheet || templateInfo?.selectedSheet || finalWorkbook.SheetNames[0];
        writeWorkbookWithA4PortraitPrintSetup(finalWorkbook, fileName, {
          sheetName: targetSheet,
          centerHorizontally: true,
          centerVertically: true
        });
      } else {
        const sheetRef = finalWorkbook.Sheets["CS Form 48"]?.["!ref"] || "A1:P50";
        const [startCell, endCell] = sheetRef.split(":");
        writeWorkbookWithA4PortraitPrintSetup(finalWorkbook, fileName, {
          sheetName: "CS Form 48",
          hideGridlines: true,
          centerHorizontally: true,
          centerVertically: true,
          printAreaRef: `'CS Form 48'!$${startCell.replace(/(\d+)/, "$$$1")}:$${(endCell || startCell).replace(/(\d+)/, "$$$1")}`
        });
      }

      setMessage(`DTR Excel report "${fileName}" generated in A4 Portrait two-column layout and downloaded!`);
      setError("");
    } catch (err: any) {
      console.error(err);
      setError(err?.message || "Failed to generate the DTR report. Please check template file format.");
    }
  };

  const downloadBlankCSCForm48Template = () => {
    try {
      const blankRecords = Array.from({ length: 31 }, (_, i) =>
        createRecord(createDate(employee.year, employee.month, i + 1))
      );
      const blankWb = createOfficialDepEdCSCForm48(
        { ...employee, employeeName: "JUAN DELA CRUZ" },
        blankRecords,
        { total: 0, daysPresent: 0, formatted: "00:00", totalUndertimeMinutes: 0 },
        [],
        savedOfficialSchedule,
        "",
        "In Charge / School Head",
        undefined,
        { isBlankTemplate: true }
      );
      const sheetRef = blankWb.Sheets["CS Form 48"]?.["!ref"] || "A1:P52";
      const [startCell, endCell] = sheetRef.split(":");
      writeWorkbookWithA4PortraitPrintSetup(blankWb, "DepEd_CS_Form_48_Template.xlsx", {
        sheetName: "CS Form 48",
        hideGridlines: true,
        centerHorizontally: true,
        centerVertically: true,
        printAreaRef: `'CS Form 48'!$${startCell.replace(/(\d+)/, "$$$1")}:$${(endCell || startCell).replace(/(\d+)/, "$$$1")}`
      });
      setMessage("Downloaded blank DepEd CS Form 48 template in A4 Portrait two-column layout!");
    } catch (err: any) {
      console.error(err);
      setError("Failed to download CS Form 48 template.");
    }
  };

  // ========================================
  // PRINT FORM FUNCTION (Daily Time Record / CS Form No. 48)
  // ========================================
  const handlePrintDTR = () => {
    if (!employee.employeeName.trim()) {
      setError("Please enter the Employee Name before printing the Daily Time Record.");
      return;
    }

    const previewNode = document.getElementById("dtr-print-preview");
    const printNode = previewNode || document.getElementById("dtr-print-content");
    const slips = printNode ? Array.from(printNode.querySelectorAll<HTMLElement>(".print-slip")) : [];
    if (slips.length !== 2) {
      setShowPrintPreview(true);
      setMessage("Print preview opened. Review the two side-by-side copies, then choose Print / Save PDF.");
      return;
    }

    const safeName = employee.employeeName.trim().replace(/[^\w-]+/g, "_");
    // Preserve outer .print-slip wrapper so every PRINT_SLIP_CSS selector matches identically to the modal preview.
    const copies = slips.map(slip => `<div class="print-copy">${slip.outerHTML}</div>`).join("");
    const printCss = `
      @page { size: A4 portrait; margin: 0.25in; }
      * { box-sizing: border-box; }
      html, body { margin: 0 !important; padding: 0 !important; width: 100%; height: 100%; background: #fff; color: #000; }
      body { font-family: Arial, Helvetica, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .print-sheet {
        display: grid; grid-template-columns: 1fr 1fr; align-items: stretch;
        width: 197.3mm; height: 284.3mm; max-width: 197.3mm; max-height: 284.3mm;
        margin: 0 auto; background: #fff;
        break-inside: avoid; page-break-inside: avoid;
      }
      .print-copy {
        box-sizing: border-box; width: 100%; height: 284.3mm;
        margin: 0; padding: 0; background: #fff; overflow: hidden;
        break-inside: avoid; page-break-inside: avoid;
      }
      .print-copy:first-child {
        padding-right: 0.25in;
        border-right: 0.5pt dashed #94a3b8;
      }
      .print-copy:last-child {
        padding-left: 0.25in;
      }
      ${PRINT_SLIP_CSS}
      .print-slip tr { break-inside: avoid; page-break-inside: avoid; }
      @media screen {
        body { background: #e5e7eb; padding: 8mm 0 !important; height: auto; }
        .print-sheet { padding: 0.25in; width: 210mm; height: 297mm; max-width: 210mm; max-height: 297mm; box-shadow: 0 1px 8px rgba(15,23,42,.2); }
      }
      @media print {
        html, body { width: 197.3mm; height: 284.3mm; margin: 0 !important; padding: 0 !important; background: #fff !important; overflow: hidden; }
        .print-sheet { width: 197.3mm; height: 284.3mm; max-width: 197.3mm; max-height: 284.3mm; margin: 0 auto; padding: 0; box-shadow: none; break-after: avoid; page-break-after: avoid; }
        .print-copy { height: 284.3mm; overflow: hidden; box-shadow: none; }
      }
    `;
    const htmlDoc = `<!doctype html><html><head><meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>DTR_${safeName}_${employee.year}_${pad(employee.month + 1)}</title>
      <style>${printCss}</style></head><body><main class="print-sheet">${copies}</main></body></html>`;

    // Print via hidden iframe so the printed page matches the modal preview 1:1 without popup blockers.
    const existingFrame = document.getElementById("dtr-print-iframe");
    if (existingFrame && existingFrame.parentNode) {
      existingFrame.parentNode.removeChild(existingFrame);
    }

    const iframe = document.createElement("iframe");
    iframe.id = "dtr-print-iframe";
    iframe.setAttribute("aria-hidden", "true");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.style.visibility = "hidden";
    document.body.appendChild(iframe);

    const frameDoc = iframe.contentDocument || iframe.contentWindow?.document;
    const frameWin = iframe.contentWindow;
    if (!frameDoc || !frameWin) {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      setError("Unable to prepare the print layout in this browser. Try using Generate Report instead.");
      return;
    }

    frameDoc.open();
    frameDoc.write(htmlDoc);
    frameDoc.close();
    setError("");
    setMessage("DTR prepared in A4 Portrait (210 × 297 mm) with two full-height side-by-side copies.");

    let printed = false;
    const doPrint = () => {
      if (printed) return;
      printed = true;
      if ("onafterprint" in frameWin) {
        frameWin.onafterprint = () => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        };
      }
      try {
        frameWin.focus();
        frameWin.print();
      } catch (printErr) {
        console.error("DTR iframe print failed:", printErr);
        setError("Unable to open the print dialog in this browser.");
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }
    };

    iframe.onload = () => window.setTimeout(doPrint, 250);
    window.setTimeout(doPrint, 800);
  };

  // Detect recorded AM/PM clock-outs earlier than the saved official schedule.
  // This is derived from saved Firestore hours, so unsaved schedule edits never
  // change the warning or the undertime basis.
  const earlyClockOutAlerts = records.flatMap(record => {
    const alerts: Array<{ date: string; period: string; actual: string; expected: string }> = [];
    const amActual = getMinutes(record.morningOut);
    const amExpected = getMinutes(savedOfficialSchedule.amOut);
    if (amActual !== null && amExpected !== null && amActual < amExpected) {
      alerts.push({ date: record.date, period: "AM", actual: record.morningOut, expected: savedOfficialSchedule.amOut });
    }
    const pmActual = getMinutes(record.afternoonOut);
    const pmExpected = getMinutes(savedOfficialSchedule.pmOut);
    if (pmActual !== null && pmExpected !== null && pmActual < pmExpected) {
      alerts.push({ date: record.date, period: "PM", actual: record.afternoonOut, expected: savedOfficialSchedule.pmOut });
    }
    return alerts;
  });

  const requiredScheduleMinutes = getRequiredScheduleMinutes(savedOfficialSchedule);
  const requiredScheduleLabel =
    `${Math.floor(requiredScheduleMinutes / 60)} hr` +
    (requiredScheduleMinutes % 60 ? ` ${requiredScheduleMinutes % 60} min` : "");
  const scheduleSegmentInvalid =
    (getMinutes(officialSchedule.amOut) ?? 0) <= (getMinutes(officialSchedule.amIn) ?? 0) ||
    (getMinutes(officialSchedule.pmOut) ?? 0) <= (getMinutes(officialSchedule.pmIn) ?? 0);
  // True when the on-screen hours differ from the last values stored in Firestore.
  const scheduleDirty = JSON.stringify(officialSchedule) !== lastSavedScheduleRef.current;

  // One Civil Service Form No. 48 slip. The A4 portrait sheet carries
  // two identical copies side-by-side, both filled from Daily Attendance Records.
  // Layout mirrors the exported CS Form 48 workbook: centered header block,
  // Day / A.M. / P.M. / Undertime table, TOTAL row, certification, signatures.
  const renderPrintSlip = (copyNo: number) => (
    <div className="print-slip">
      {/* Internal copy label — hidden in the printed PDF (shared slip CSS) */}
      <p className="print-slip-copy">Copy {copyNo} of 2</p>

      <div className="ps-header">
        <p className="ps-form-no">Civil Service Form No. 48</p>
        <p className="ps-title">DAILY TIME RECORD</p>
        <p className="ps-ornament">-----o0o-----</p>

        <div className="ps-name-row">
          <span className="ps-name-line">
            {employee.employeeName?.trim() || "________________________________"}
          </span>
          <p className="ps-caption">(Name)</p>
        </div>

        <p className="ps-period">
          For the month of {MONTHS[employee.month] || ""} 1–{printRows.length}, {employee.year}
        </p>

        <p className="ps-hours-note">Official hours for arrival and departure:</p>
        <p className="ps-hours-note">
          Regular days: {officialScheduleText(officialSchedule)}
        </p>
        <p className="ps-hours-note">Saturdays, Sundays and Holidays: No office hours.</p>
      </div>

      <div className="ps-table-wrap">
        <table>
          <colgroup>
            <col style={{ width: "12%" }} />
            <col style={{ width: "14.5%" }} />
            <col style={{ width: "14.5%" }} />
            <col style={{ width: "14.5%" }} />
            <col style={{ width: "14.5%" }} />
            <col style={{ width: "15%" }} />
            <col style={{ width: "15%" }} />
          </colgroup>
          <thead>
            <tr>
              <th rowSpan={2}>Day</th>
              <th colSpan={2}>A. M.</th>
              <th colSpan={2}>P. M.</th>
              <th colSpan={2}>UNDERTIME</th>
            </tr>
            <tr>
              <th>Arrival</th>
              <th>Departure</th>
              <th>Arrival</th>
              <th>Departure</th>
              <th>Hours</th>
              <th>Minutes</th>
            </tr>
          </thead>
          <tbody>
            {printRows.map((record, index) => {
              const status = statusFor(record.date);
              const undertime = calculateDailyUndertime(record, savedOfficialSchedule);
              const hasTimes = Boolean(
                record.morningIn || record.morningOut || record.afternoonIn || record.afternoonOut
              );
              const weekday = new Date(record.date + "T12:00:00")
                .toLocaleDateString("en-US", { weekday: "short" });
              return (
                <tr key={record.date}>
                  <td>
                    <div className="ps-day-cell">
                      <span className="ps-day-num">{index + 1}</span>
                      {!status.isNonWorking && <span className="ps-day-sub">{weekday}</span>}
                    </div>
                  </td>
                  {status.isNonWorking && !hasTimes ? (
                    <>
                      <td colSpan={4} className="ps-holiday">
                        {record.remarks || status.label || weekday}
                      </td>
                      <td />
                      <td />
                    </>
                  ) : (
                    <>
                      <td>{formatDisplayTime(record.morningIn)}</td>
                      <td>{formatDisplayTime(record.morningOut)}</td>
                      <td>{formatDisplayTime(record.afternoonIn)}</td>
                      <td>{formatDisplayTime(record.afternoonOut)}</td>
                      <td>{undertime.hours > 0 ? undertime.hours : ""}</td>
                      <td>{undertime.minutes > 0 ? undertime.minutes : ""}</td>
                    </>
                  )}
                </tr>
              );
            })}
            <tr className="ps-total-row">
              <td colSpan={5} className="ps-total-label">TOTAL</td>
              <td className="ps-total-label">{Math.floor(totals.totalUndertimeMinutes / 60)}</td>
              <td className="ps-total-label">{totals.totalUndertimeMinutes % 60}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="ps-footer">
        <p className="ps-certify">
          I certify on my honor that the above is a true and correct report of the hours of work
        </p>
        <p className="ps-certify ps-certify-next">
          performed, record of which was made daily at the time of arrival and departure from office.
        </p>

        <div className="ps-sign-grid">
          <div className="ps-sign-col">
            <p className="ps-sign-verified" style={{ visibility: "hidden" }}>
              Verified as to the prescribed office hours:
            </p>
            <span className="ps-sign-line">
              {employee.employeeName?.trim() || "____________________________"}
            </span>
            <p className="ps-sign-caption">Signature of Employee</p>
          </div>
          <div className="ps-sign-col">
            <p className="ps-sign-verified">Verified as to the prescribed office hours:</p>
            <span className="ps-sign-line">
              {resolvedSchoolHeadName || "____________________________"}
            </span>
            <p className="ps-sign-caption">{resolvedSchoolHeadTitle}</p>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen w-full bg-slate-50 text-slate-800 dark:bg-slate-950 dark:text-slate-100">
      {/* Unified Page Header */}
      <header className="sticky top-0 z-30 w-full shrink-0 border-b border-slate-200/90 bg-white/95 px-5 py-4 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/95 sm:px-8 lg:px-10 print:hidden">
        <div className="mx-auto flex max-w-[1600px] flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                title="Back to Sections"
                aria-label="Back to Sections"
              >
                <ArrowLeft size={16} />
              </button>
            )}
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
              <Clock size={18} />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-indigo-600 dark:text-indigo-400">
                Attendance &amp; Records
              </p>
              <h1 className="truncate text-lg font-semibold leading-tight tracking-tight text-slate-900 dark:text-white sm:text-xl">
                Daily Time Record
              </h1>
              <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                CS Form No. 48{school?.name ? ` · ${school.name}` : ""}
              </p>
            </div>
          </div>

          <div className="flex w-full shrink-0 flex-wrap items-center justify-end gap-2 sm:w-auto">
            {isSystemAdmin && (
              <>
                <button
                  type="button"
                  onClick={downloadBlankCSCForm48Template}
                  className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  title="Download clean official DepEd Form 48 Excel template (System Admin)"
                >
                  <FileCheck2 size={14} />
                  <span>Form 48 Template</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowPrintPreview(true)}
                  className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  title="Preview two side-by-side CS Form 48 slips before printing"
                >
                  <Printer size={14} />
                  <span>Print Preview</span>
                </button>
                <button
                  type="button"
                  onClick={generateReport}
                  className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700"
                  title="Generate and download filled DTR report (System Admin)"
                >
                  <Download size={14} />
                  <span>Generate Report</span>
                </button>
              </>
            )}

            {!isSystemAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => setShowPrintPreview(true)}
                  className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  title="Preview two side-by-side CS Form 48 slips before printing"
                >
                  <Printer size={14} />
                  <span>Print Preview</span>
                </button>
                <button
                  type="button"
                  onClick={generateReport}
                  disabled={!selectedImportedStaff || !employee.employeeName.trim()}
                  className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  title="Generate and download your own filled DTR report"
                >
                  <Download size={14} />
                  <span>Generate Report</span>
                </button>
                <button
                  type="button"
                  onClick={handleUpdateDtr}
                  disabled={isSavingDtr || !selectedImportedStaff || !employee.employeeName.trim() || !employee.employeeId.trim()}
                  className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                  title="Save your current DTR attendance entries to Firestore"
                >
                  <CheckCircle2 size={14} className={isSavingDtr ? "animate-pulse" : ""} />
                  <span>{isSavingDtr ? "Updating…" : "Update"}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <div className="mx-auto w-full min-w-0 max-w-[1600px] space-y-5 px-5 py-6 sm:px-8 lg:px-10 lg:py-8 print:hidden">
        {/* ADMIN WORKSPACE SEGMENTED TABS */}
        {isSystemAdmin && (
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200/90 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between">
            <nav
              aria-label="DTR Workspace Sections"
              className="flex shrink-0 items-center gap-1 overflow-x-auto rounded-lg border border-slate-200/80 bg-slate-100/90 p-1 dark:border-slate-700/80 dark:bg-slate-800/80"
            >
              <button
                type="button"
                onClick={() => setActiveDtrTab("records")}
                className={`inline-flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
                  activeDtrTab === "records"
                    ? "border border-slate-200/80 bg-white text-indigo-700 shadow-xs dark:border-slate-700 dark:bg-slate-900 dark:text-indigo-400"
                    : "border border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                }`}
              >
                <Clock size={14} />
                DTR Form 48
              </button>

              <button
                type="button"
                onClick={() => setActiveDtrTab("import")}
                className={`inline-flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
                  activeDtrTab === "import"
                    ? "border border-slate-200/80 bg-white text-indigo-700 shadow-xs dark:border-slate-700 dark:bg-slate-900 dark:text-indigo-400"
                    : "border border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                }`}
              >
                <FileSpreadsheet size={14} />
                Import &amp; Biometrics
              </button>

              <button
                type="button"
                onClick={() => setActiveDtrTab("settings")}
                className={`inline-flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
                  activeDtrTab === "settings"
                    ? "border border-slate-200/80 bg-white text-indigo-700 shadow-xs dark:border-slate-700 dark:bg-slate-900 dark:text-indigo-400"
                    : "border border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                }`}
              >
                <CalendarCheck size={14} />
                Calendar &amp; Hours
                {(scheduleDirty || schoolMonthStatusesDirty) && (
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-label="Unsaved changes" />
                )}
              </button>
            </nav>

            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="tabular-nums">
                {importedStaff.length} teacher{importedStaff.length === 1 ? "" : "s"} stored
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {biometricYears.length} biometric year{biometricYears.length === 1 ? "" : "s"}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-slate-700 dark:text-slate-200 tabular-nums">
                {officialScheduleText(savedOfficialSchedule)}
              </span>
            </div>
          </div>
        )}

        {/* NOTIFICATIONS */}
        {message && (
          <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
            <CheckCircle2 size={16} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span className="flex-1 font-medium">{message}</span>
            <button
              type="button"
              className="cursor-pointer rounded-md p-1 text-emerald-700 transition-colors hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-900/40"
              onClick={() => setMessage("")}
              aria-label="Dismiss message"
            >
              ×
            </button>
          </div>
        )}

        {earlyClockOutAlerts.length > 0 && (
          <div role="alert" className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50/80 px-4 py-3.5 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
            <AlertCircle size={16} className="mt-0.5 shrink-0 text-rose-600 dark:text-rose-400" />
            <div className="flex-1">
              <p className="font-semibold">Early clock-out detected ({earlyClockOutAlerts.length})</p>
              <p className="mt-0.5 text-rose-800/90 dark:text-rose-300">The recorded Time Out is earlier than the official schedule saved in the database:</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 tabular-nums">
                {earlyClockOutAlerts.slice(0, 8).map((alert, i) => (
                  <li key={`${alert.date}-${alert.period}-${i}`}>
                    {new Date(`${alert.date}T12:00:00`).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" })} — {alert.period} Time Out {formatDisplayTime(alert.actual)} (official: {formatDisplayTime(alert.expected)})
                  </li>
                ))}
              </ul>
              {earlyClockOutAlerts.length > 8 && <p className="mt-1.5 font-medium">And {earlyClockOutAlerts.length - 8} more early clock-out record(s).</p>}
            </div>
          </div>
        )}

        {error && (
          <div className="flex items-center gap-3 rounded-xl border border-rose-200 bg-rose-50/80 px-4 py-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
            <AlertCircle size={16} className="shrink-0 text-rose-600 dark:text-rose-400" />
            <span className="flex-1 font-medium">{error}</span>
            <button
              type="button"
              className="cursor-pointer rounded-md p-1 text-rose-700 transition-colors hover:bg-rose-100 dark:text-rose-300 dark:hover:bg-rose-900/40"
              onClick={() => setError("")}
              aria-label="Dismiss error"
            >
              ×
            </button>
          </div>
        )}

        {/* ================================================================
            TAB 2: IMPORT & BIOMETRICS (SYSTEM ADMIN ONLY)
            ================================================================ */}
        {isSystemAdmin && activeDtrTab === "import" && (
          <div className="space-y-5">
            {/* UPLOAD TEMPLATE / ATTENDANCE FILE */}
            <section className="rounded-xl border border-slate-200/90 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 sm:p-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                    <FileSpreadsheet className="shrink-0 text-indigo-600 dark:text-indigo-400" size={18} />
                    Excel DTR Template &amp; Standard Report
                  </h2>
                  <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    Upload the DepEd CS Form 48 template or Biometric Standard Report to auto-fill and generate reports.
                  </p>
                  {importedStaff.length > 0 && (
                    <p className="pt-0.5 text-xs font-medium text-emerald-700 tabular-nums dark:text-emerald-400">
                      {importedStaff.length} teacher{importedStaff.length === 1 ? "" : "s"} stored in Firestore — teachers can search their records using their DTR ID.
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowUpload(!showUpload)}
                    className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-indigo-200 bg-indigo-50/70 px-3.5 py-2 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 dark:border-indigo-800/70 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-950/70"
                  >
                    <Upload size={14} />
                    <span>{templateInfo ? "Replace Uploaded File" : "Upload Excel File"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={generateReport}
                    className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700"
                  >
                    <Download size={14} />
                    <span>Generate Filled Report</span>
                  </button>
                </div>
              </div>

              {showUpload && (
                <div className="mt-5 rounded-xl border border-dashed border-indigo-300 bg-indigo-50/40 p-6 text-center dark:border-indigo-800 dark:bg-indigo-950/20 sm:p-8">
                  <Upload size={28} className="mx-auto mb-3 text-indigo-600 dark:text-indigo-400" />
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Upload DTR Excel Template or Standard Report
                  </h3>
                  <p className="mx-auto mt-1 mb-4 max-w-md text-xs text-slate-500 dark:text-slate-400">
                    Select your .xls or .xlsx template. Both blank forms and pre-filled biometric logs are supported.
                  </p>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700">
                    <Upload size={14} />
                    Browse File
                    <input
                      type="file"
                      accept=".xls,.xlsx"
                      onChange={handleUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              )}

              {templateInfo && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200/80 bg-emerald-50/60 p-3.5 dark:border-emerald-800/60 dark:bg-emerald-950/25">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white">
                      <FileSpreadsheet size={18} />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-emerald-950 dark:text-emerald-200">
                        {templateInfo.fileName}
                      </p>
                      <p className="text-[11px] text-emerald-700 tabular-nums dark:text-emerald-400">
                        {templateInfo.sheetNames.length} sheet(s) detected
                        {templateInfo.extractedRecordsCount ? ` · ${templateInfo.extractedRecordsCount} records parsed from file` : " · Ready for generation"}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {isStandardAttendanceReport ? (
                      <span className="text-xs font-medium text-emerald-800 dark:text-emerald-300">
                        Source worksheet: Att.log report
                      </span>
                    ) : (
                      <>
                        <span className="text-xs text-slate-600 dark:text-slate-400">Worksheet:</span>
                        <select
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          value={selectedSheet}
                          onChange={e => setSelectedSheet(e.target.value)}
                        >
                          {templateInfo.sheetNames.map(sheet => (
                            <option key={sheet} value={sheet}>
                              {sheet}
                            </option>
                          ))}
                        </select>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setTemplate(null);
                        setTemplateInfo(null);
                        setSelectedSheet("");
                        setIsStandardAttendanceReport(false);
                        setMessage("Removed the uploaded file binding. Stored teachers remain available in the selector.");
                      }}
                      className="cursor-pointer rounded-lg p-1.5 text-rose-600 transition-colors hover:bg-rose-100 dark:text-rose-400 dark:hover:bg-rose-950/40"
                      title="Remove template"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              )}
            </section>

            {/* UPLOADED BIOMETRIC DATA BY YEAR */}
            <section className="overflow-hidden rounded-xl border border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-col gap-3 border-b border-slate-200/80 px-5 py-4 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                <div>
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                    <CalendarDays className="shrink-0 text-indigo-600 dark:text-indigo-400" size={18} />
                    Uploaded Biometric Records by Year
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    View the years with biometric attendance data stored in this school&apos;s Firestore database.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowUpload(true)}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700"
                >
                  <Upload size={14} /> Add Biometric
                </button>
              </div>

              {biometricYears.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200/90 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                        <th className="px-5 py-3">Year</th>
                        <th className="px-4 py-3 text-right">Employees</th>
                        <th className="px-4 py-3 text-right">Months with Records</th>
                        <th className="px-5 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700 dark:divide-slate-800 dark:text-slate-300">
                      {biometricYears.map(item => (
                        <tr key={item.year} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="px-5 py-3 font-semibold text-slate-900 tabular-nums dark:text-white">{item.year}</td>
                          <td className="px-4 py-3 text-right tabular-nums">{item.employeeCount}</td>
                          <td className="px-4 py-3 text-right tabular-nums">{item.monthCount || "—"}</td>
                          <td className="px-5 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => setYearToDelete(item.year)}
                              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-medium text-rose-600 transition-colors hover:bg-rose-50 dark:border-rose-900/60 dark:bg-slate-900 dark:text-rose-400 dark:hover:bg-rose-950/30"
                            >
                              <Trash2 size={13} /> Delete {item.year}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="p-6">
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-4 py-10 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800/30 dark:text-slate-400">
                    No uploaded biometric year records were found in Firestore for this school.
                  </div>
                </div>
              )}

              {yearToDelete !== null && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]">
                  <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
                    <div className="mb-3 flex items-center gap-2.5 text-rose-600 dark:text-rose-400">
                      <AlertCircle size={20} />
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Delete entire biometric year?</h3>
                    </div>
                    <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      This will permanently delete all imported biometric staff records and monthly DTR records for <strong className="font-semibold text-slate-900 dark:text-white">{yearToDelete}</strong> from this school&apos;s Firestore database. This action cannot be undone.
                    </p>
                    <div className="mt-6 flex justify-end gap-2">
                      <button
                        type="button"
                        disabled={isDeletingYear}
                        onClick={() => setYearToDelete(null)}
                        className="cursor-pointer rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isDeletingYear}
                        onClick={() => deleteBiometricYear(yearToDelete)}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-rose-700 disabled:opacity-50"
                      >
                        <Trash2 size={13} />
                        {isDeletingYear ? "Deleting..." : `Delete ${yearToDelete} Data`}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </section>
          </div>
        )}

        {/* ================================================================
            TAB 3: CALENDAR & OFFICIAL HOURS (SYSTEM ADMIN ONLY)
            ================================================================ */}
        {isSystemAdmin && activeDtrTab === "settings" && (
          <div className="space-y-5">
            {/* OFFICIAL OFFICE HOURS (UNDERTIME BASIS) */}
            <section className="rounded-xl border border-slate-200/90 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 sm:p-6">
              <div className="mb-4 space-y-1">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                  <Clock className="shrink-0 text-indigo-600 dark:text-indigo-400" size={18} />
                  Official Office Hours (Undertime Basis)
                </h2>
                <p className="max-w-4xl text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  These prescribed hours are the basis for late-arrival and early-departure undertime. Arrival after an official <strong className="font-semibold text-slate-700 dark:text-slate-200">Time In (Start)</strong> and departure before an official <strong className="font-semibold text-slate-700 dark:text-slate-200">Time Out (End)</strong> are counted as undertime. If either punch is blank in an AM or PM segment, the entire segment is counted as undertime. Click <strong className="font-semibold text-slate-700 dark:text-slate-200">Save Official Hours</strong> to apply changes to the table, print preview, and Excel report.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  AM Time In — Start
                  <input
                    type="time"
                    value={officialSchedule.amIn}
                    onChange={e => updateScheduleField("amIn", e.target.value)}
                    title="Official morning arrival (time in)"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 tabular-nums outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  AM Time Out — End
                  <input
                    type="time"
                    value={officialSchedule.amOut}
                    onChange={e => updateScheduleField("amOut", e.target.value)}
                    title="Official morning departure (time out)"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 tabular-nums outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  PM Time In — Start
                  <input
                    type="time"
                    value={officialSchedule.pmIn}
                    onChange={e => updateScheduleField("pmIn", e.target.value)}
                    title="Official afternoon arrival (time in)"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 tabular-nums outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  PM Time Out — End
                  <input
                    type="time"
                    value={officialSchedule.pmOut}
                    onChange={e => updateScheduleField("pmOut", e.target.value)}
                    title="Official afternoon departure (time out)"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 tabular-nums outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </label>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 pt-4 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Required service per working day: <span className="font-semibold text-slate-900 tabular-nums dark:text-white">{requiredScheduleLabel}</span>
                  <span className="mx-2" aria-hidden="true">·</span>
                  Official schedule: <span className="font-semibold text-indigo-600 tabular-nums dark:text-indigo-400">{officialScheduleText(officialSchedule)}</span>
                  {scheduleDirty && (
                    <span className="ml-2 font-semibold text-amber-600 dark:text-amber-400">
                      · Unsaved changes
                    </span>
                  )}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setOfficialSchedule(DEFAULT_OFFICIAL_SCHEDULE)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    title="Restore the standard DepEd schedule: 8:00 AM–12:00 NN / 1:00 PM–5:00 PM"
                  >
                    <RefreshCw size={13} />
                    <span>Reset to Standard (8 hrs)</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveOfficialSchedule}
                    disabled={!scheduleDirty || isSavingSchedule || scheduleSegmentInvalid}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                    title="Save the official office hours to Firestore (dtrSchoolSettings)"
                  >
                    <Save size={13} />
                    <span>{isSavingSchedule ? "Saving…" : "Save Official Hours"}</span>
                  </button>
                </div>
              </div>

              {scheduleSegmentInvalid && (
                <p className="mt-3 text-xs font-medium text-amber-700 dark:text-amber-400">
                  Warning: each Time Out should be later than its Time In. Undertime may be computed incorrectly until this is corrected.
                </p>
              )}
            </section>

            {/* SCHOOL CALENDAR & HOLIDAYS */}
            <section className="rounded-xl border border-slate-200/90 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 sm:p-6">
              <div className="mb-4 space-y-1">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                  <CalendarCheck className="shrink-0 text-indigo-600 dark:text-indigo-400" size={18} />
                  School Calendar &amp; Holidays
                </h2>
                <p className="max-w-4xl text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  Holidays and non-working events are automatically loaded from the school calendar database. Saturdays, Sundays, and built-in Philippine holidays are also disabled. Add any DTR-specific holiday below; all entries disable time inputs and appear on the printed DTR.
                </p>
              </div>

              <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Date
                  <input
                    type="date"
                    value={holidayForm.date}
                    onChange={e => setHolidayForm(prev => ({ ...prev, date: e.target.value }))}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 tabular-nums outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Holiday Name
                  <input
                    value={holidayForm.name}
                    onChange={e => setHolidayForm(prev => ({ ...prev, name: e.target.value }))}
                    placeholder="e.g. Foundation Day / INSET Day"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Holiday Type
                  <select
                    value={holidayForm.kind}
                    onChange={e => setHolidayForm(prev => ({ ...prev, kind: e.target.value as "regular" | "special" }))}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="regular">Regular Holiday</option>
                    <option value="special">Special / Custom Non-Working</option>
                  </select>
                </label>
                <button
                  type="button"
                  onClick={addCustomHoliday}
                  className="inline-flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700"
                >
                  <CalendarCheck size={14} />
                  Add to Calendar
                </button>
              </div>

              {effectiveHolidays.length > 0 ? (
                <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200/90 dark:border-slate-800">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200/90 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                        <th className="px-4 py-3">Date</th>
                        <th className="px-4 py-3">Holiday</th>
                        <th className="px-4 py-3">Type</th>
                        <th className="px-4 py-3">Source</th>
                        <th className="w-12 px-4 py-3" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700 dark:divide-slate-800 dark:text-slate-300">
                      {effectiveHolidays.map((h, i) => (
                        <tr key={`${h.date}-${h.name}-${i}`} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="px-4 py-2.5 font-medium text-slate-900 tabular-nums whitespace-nowrap dark:text-white">{h.date}</td>
                          <td className="px-4 py-2.5">{h.name}</td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <span className={`font-medium ${
                              h.kind === "regular"
                                ? "text-rose-600 dark:text-rose-400"
                                : "text-sky-600 dark:text-sky-400"
                            }`}>
                              {h.kind === "regular" ? "Regular Holiday" : "Special Non-Working"}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap dark:text-slate-400">
                            {schoolCalendarHolidays.some(source => source.date === h.date && source.name === h.name)
                              ? "School Calendar DB"
                              : "DTR entry"}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            {!schoolCalendarHolidays.some(source => source.date === h.date && source.name === h.name) && (
                              <button
                                type="button"
                                onClick={() => removeCustomHoliday(h.date)}
                                className="cursor-pointer rounded-lg p-1.5 text-rose-600 transition-colors hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30"
                                title="Remove DTR holiday"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="mt-4 text-xs italic text-slate-500 dark:text-slate-400">
                  No calendar holidays were found for this school. Built-in Philippine Regular Holidays, Lenten dates, and weekends are still applied automatically.
                </p>
              )}

              {/* SCHOOL-WIDE MONTH CLASSIFICATIONS */}
              <div className="mt-6 border-t border-slate-200/80 pt-5 dark:border-slate-800">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Month Classifications for {employee.year}
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Assign vacation, summer break, Christmas break, or other labels per month for all teachers. School calendar days are loaded from the database.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleSaveSchoolMonthStatuses}
                    disabled={!schoolMonthStatusesDirty || isSavingMonthStatuses}
                    className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Save size={13} />
                    <span>{isSavingMonthStatuses ? "Saving…" : "Save Month Settings"}</span>
                  </button>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-200/90 dark:border-slate-800">
                  <table className="w-full min-w-[660px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200/90 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                        <th className="px-4 py-3">Month</th>
                        <th className="px-4 py-3">DB School Days</th>
                        <th className="px-4 py-3">Coverage</th>
                        <th className="px-4 py-3">Month Status / Vacation</th>
                        <th className="px-4 py-3">Applies To</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700 dark:divide-slate-800 dark:text-slate-300">
                      {MONTHS.map((mName, mIdx) => {
                        const summary = yearMonthCalendarMap[mIdx];
                        const key = monthPeriodKey(employee.year, mIdx);
                        const cfg = schoolMonthStatuses[key];
                        const selectedType = cfg?.type || "auto";
                        const opt = MONTH_STATUS_OPTIONS.find(o => o.value === selectedType);
                        return (
                          <tr key={key} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                            <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white">{mName}</td>
                            <td className="px-4 py-2.5 whitespace-nowrap">
                              {summary ? (
                                <span className="font-medium text-indigo-600 tabular-nums dark:text-indigo-400">
                                  {summary.schoolDays} day{summary.schoolDays === 1 ? "" : "s"}
                                  {summary.terms.length > 0 && <span className="ml-1.5 text-slate-400">· T{summary.terms.join("&")}</span>}
                                </span>
                              ) : (
                                <span className="text-amber-600 dark:text-amber-400">
                                  No calendar entry
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-slate-500 tabular-nums whitespace-nowrap dark:text-slate-400">
                              {summary ? `${summary.openingDate} – ${summary.closingDate}` : "—"}
                            </td>
                            <td className="px-4 py-2.5">
                              <div className="flex flex-col gap-1.5">
                                <select
                                  value={selectedType}
                                  onChange={e => handleSchoolMonthStatusChange(employee.year, mIdx, e.target.value)}
                                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                >
                                  {MONTH_STATUS_OPTIONS.map(option => (
                                    <option key={option.value} value={option.value}>{option.label}</option>
                                  ))}
                                </select>
                                {selectedType.startsWith("custom_") && (
                                  <input
                                    type="text"
                                    value={cfg?.customLabel || ""}
                                    onChange={e => setSchoolMonthStatuses(prev => ({
                                      ...prev,
                                      [key]: { ...(prev[key] || { type: selectedType, scope: "all" }), customLabel: e.target.value }
                                    }))}
                                    placeholder="Enter custom label…"
                                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                                  />
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-2.5">
                              {opt && opt.isNonWorking && summary ? (
                                <select
                                  value={cfg?.scope || opt.defaultScope}
                                  onChange={e => setSchoolMonthStatuses(prev => ({
                                    ...prev,
                                    [key]: {
                                      ...(prev[key] || { type: selectedType, scope: opt.defaultScope }),
                                      scope: e.target.value as "all" | "outside_calendar"
                                    }
                                  }))}
                                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                                >
                                  <option value="all">Whole Month</option>
                                  <option value="outside_calendar">Outside Class Days Only</option>
                                </select>
                              ) : (
                                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {selectedType === "auto" ? (summary ? "School calendar" : "Default") : "Whole month"}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          </div>
        )}

        {/* ================================================================
            TAB 1: DTR FORM 48 (DEFAULT FOR ADMIN & TEACHERS)
            ================================================================ */}
        {(!isSystemAdmin || activeDtrTab === "records") && (
          <div className="space-y-5">
            {/* TEACHER NOTICE */}
            {!isSystemAdmin && (
              <section className="flex items-start gap-3 rounded-xl border border-indigo-200/80 bg-indigo-50/50 px-4 py-3.5 text-xs text-indigo-950 dark:border-indigo-900/60 dark:bg-indigo-950/25 dark:text-indigo-200 print:hidden">
                <User size={16} className="mt-0.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
                <div>
                  <p className="font-semibold">Teacher access</p>
                  <p className="mt-0.5 leading-relaxed text-indigo-900/80 dark:text-indigo-300/90">
                    Verify and edit your daily morning and afternoon time entries below, then click <strong className="font-semibold">Update</strong> to save your changes. Use <strong className="font-semibold">Generate Report</strong> for Excel or <strong className="font-semibold">Print Preview</strong> for two side-by-side copies on A4.
                  </p>
                </div>
              </section>
            )}

            {/* EMPLOYEE INFORMATION */}
            <section className="rounded-xl border border-slate-200/90 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 sm:p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                  <User size={17} className="shrink-0 text-indigo-600 dark:text-indigo-400" />
                  Employee Information &amp; Reporting Period
                </h2>

                <div className="flex flex-wrap items-center gap-2.5">
                  {isSystemAdmin && importedStaff.length > 0 && (
                    <div className="flex items-center gap-2">
                      <span className="whitespace-nowrap text-xs font-medium text-slate-500 dark:text-slate-400">
                        Stored Teachers ({importedStaff.length})
                      </span>
                      <select
                        value={selectedImportedStaff}
                        onChange={e => handleImportedStaffChange(e.target.value)}
                        className="max-w-[260px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      >
                        {importedStaff.map((item, i) => {
                          const value = `${item.employee.employeeId}|${item.employee.employeeName}`;
                          return (
                            <option key={`${value}-${i}`} value={value}>
                              {item.employee.employeeName} ({item.employee.employeeId || "No ID"})
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  )}

                  {(students.length > 0 || scanLogs.length > 0) && (
                    <div className="flex items-center gap-2">
                      <span className="whitespace-nowrap text-xs font-medium text-slate-500 dark:text-slate-400">Quick Select</span>
                      <select
                        onChange={(e) => {
                          const selectedVal = e.target.value;
                          if (!selectedVal) return;
                          if (selectedVal === "CURRENT_USER" && currentUser) {
                            updateEmployee("employeeName", currentUser.displayName || currentUser.name || "");
                            updateEmployee("employeeId", currentUser.dtrId || currentUser.employeeId || currentUser.employeeNo || "");
                            return;
                          }
                          const foundStudent = students.find(s => s.id === selectedVal || s.lrn === selectedVal);
                          if (foundStudent) {
                            updateEmployee("employeeName", foundStudent.name);
                            updateEmployee("employeeId", foundStudent.lrn || foundStudent.id);
                            updateEmployee("position", "LEARNER / STUDENT");
                            return;
                          }
                          const foundLog = scanLogs.find(l => l.studentId === selectedVal || l.lrn === selectedVal || l.studentName === selectedVal);
                          if (foundLog) {
                            updateEmployee("employeeName", foundLog.studentName);
                            updateEmployee("employeeId", foundLog.lrn || foundLog.studentId);
                          }
                        }}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      >
                        <option value="">Select person…</option>
                        {currentUser?.displayName && (
                          <option value="CURRENT_USER">Current User ({currentUser.displayName})</option>
                        )}
                        {students.map((s, i) => (
                          <option key={`stu-${s.id}-${i}`} value={s.id}>
                            {s.name} ({s.lrn || "No LRN"})
                          </option>
                        ))}
                        {Array.from(new Set(scanLogs.map(l => l.studentName))).filter(Boolean).map((name, i) => (
                          <option key={`scan-${name}-${i}`} value={name}>
                            Scan Log: {name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Employee Name
                  <input
                    value={employee.employeeName}
                    onChange={e => updateEmployee("employeeName", e.target.value)}
                    placeholder="e.g. JUAN DELA CRUZ"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </label>

                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  DTR ID
                  <input
                    value={employee.employeeId}
                    onChange={e => updateEmployee("employeeId", e.target.value)}
                    onKeyDown={handleLookupByDtrId}
                    placeholder="e.g. 1029384"
                    title="Enter your DTR ID and press Enter to search Firestore attendance records"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs font-semibold text-slate-800 tabular-nums outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                  <span className="mt-1 block text-[11px] font-normal text-slate-400 dark:text-slate-500">
                    Press Enter to search saved records by DTR ID.
                  </span>
                </label>

                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Position / Designation
                  <input
                    value={employee.position}
                    onChange={e => updateEmployee("position", e.target.value)}
                    placeholder="e.g. Teacher I / Master Teacher"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </label>

                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Office / School Station
                  <input
                    value={employee.office}
                    onChange={e => updateEmployee("office", e.target.value)}
                    placeholder="e.g. Central Elementary School"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </label>

                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Month
                  <select
                    value={employee.month}
                    onChange={e => changePeriod(Number(e.target.value), employee.year)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    {MONTHS.some((_, idx) => Boolean(yearMonthCalendarMap[idx])) ? (
                      <>
                        <optgroup label={`School Calendar Months${activeSchoolYear ? ` (SY ${activeSchoolYear})` : ""}`}>
                          {MONTHS.map((month, index) => {
                            const cal = yearMonthCalendarMap[index];
                            if (!cal) return null;
                            const sCfg = schoolMonthStatuses[monthPeriodKey(employee.year, index)];
                            const sOpt = sCfg?.type && sCfg.type !== "auto" ? MONTH_STATUS_OPTIONS.find(o => o.value === sCfg.type) : null;
                            const tag = sOpt ? ` · ${sOpt.value.startsWith("custom_") ? (sCfg?.customLabel || sOpt.defaultRemark) : sOpt.defaultRemark}` : "";
                            return (
                              <option key={month} value={index}>
                                {month} — {cal.schoolDays} school day{cal.schoolDays === 1 ? "" : "s"}{tag}
                              </option>
                            );
                          })}
                        </optgroup>
                        <optgroup label="Vacation / Break / Other Months">
                          {MONTHS.map((month, index) => {
                            const cal = yearMonthCalendarMap[index];
                            if (cal) return null;
                            const sCfg = schoolMonthStatuses[monthPeriodKey(employee.year, index)];
                            const sOpt = sCfg?.type && sCfg.type !== "auto" ? MONTH_STATUS_OPTIONS.find(o => o.value === sCfg.type) : null;
                            const tag = sOpt
                              ? (sOpt.value.startsWith("custom_") ? (sCfg?.customLabel || sOpt.defaultRemark) : sOpt.defaultRemark)
                              : "Vacation / No Calendar";
                            return (
                              <option key={month} value={index}>
                                {month} — {tag}
                              </option>
                            );
                          })}
                        </optgroup>
                      </>
                    ) : (
                      MONTHS.map((month, index) => (
                        <option key={month} value={index}>
                          {month}
                        </option>
                      ))
                    )}
                  </select>
                </label>

                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Year
                  <input
                    type="number"
                    value={employee.year}
                    onChange={e => changePeriod(employee.month, Number(e.target.value))}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 tabular-nums outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </label>

                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Month Type / Vacation
                  <select
                    value={effectiveMonthStatus.type}
                    onChange={e => handleMonthStatusChange(e.target.value)}
                    title="Classify this month (e.g. Summer Vacation, Christmas Break, Semestral Break) or follow the database School Calendar"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    {MONTH_STATUS_OPTIONS.map(opt => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                {effectiveMonthStatus.type.startsWith("custom_") ? (
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Custom Label
                    <input
                      type="text"
                      value={effectiveMonthStatus.customLabel || ""}
                      onChange={e => setRecordMonthStatusOverride({
                        type: effectiveMonthStatus.type,
                        scope: effectiveMonthStatus.scope,
                        customLabel: e.target.value
                      })}
                      placeholder="e.g. Foundation Break / Leave"
                      className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </label>
                ) : effectiveMonthStatusOption.isNonWorking && activeMonthCalendar ? (
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Apply Break To
                    <select
                      value={effectiveMonthStatus.scope}
                      onChange={e => setRecordMonthStatusOverride({
                        type: effectiveMonthStatus.type,
                        customLabel: effectiveMonthStatus.customLabel,
                        scope: e.target.value as "all" | "outside_calendar"
                      })}
                      className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <option value="outside_calendar">Outside class days only</option>
                      <option value="all">Whole month (weekdays)</option>
                    </select>
                  </label>
                ) : null}
              </div>

              {/* DATABASE SCHOOL CALENDAR STATUS STRIP */}
              {activeMonthCalendar ? (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200/90 bg-slate-50/70 px-4 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-800/40">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600 dark:text-slate-300">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-indigo-700 dark:text-indigo-400">
                      <CalendarCheck size={14} />
                      School Calendar DB
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">SY <strong className="font-semibold text-slate-900 dark:text-white">{activeMonthCalendar.schoolYear}</strong></span>
                    {activeMonthCalendar.terms.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">Term <strong className="font-semibold text-slate-900 dark:text-white">{activeMonthCalendar.terms.join(" & ")}</strong></span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">School Days: <strong className="font-semibold text-indigo-600 dark:text-indigo-400">{activeMonthCalendar.schoolDays}</strong></span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{MONTHS[employee.month]} {activeMonthCalendar.openingDate}–{activeMonthCalendar.closingDate}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{activeMonthCalendar.localHolidays.length} special holiday{activeMonthCalendar.localHolidays.length === 1 ? "" : "s"}</span>
                    {effectiveMonthStatusLabel && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-amber-700 dark:text-amber-400">
                          {effectiveMonthStatusLabel}
                        </span>
                      </>
                    )}
                  </div>
                  {activeMonthCalendar.hasPartialCoverage && (
                    <label className="inline-flex cursor-pointer select-none items-center gap-2 font-medium text-slate-700 dark:text-slate-200">
                      <input
                        type="checkbox"
                        checked={useCalendarCoverage}
                        onChange={e => setUseCalendarCoverage(e.target.checked)}
                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>Lock days outside {MONTHS[employee.month]} {activeMonthCalendar.openingDate}–{activeMonthCalendar.closingDate}</span>
                    </label>
                  )}
                </div>
              ) : (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200/80 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/25 dark:text-amber-200">
                  <div className="flex items-center gap-2">
                    <CalendarDays size={14} className="shrink-0 text-amber-600 dark:text-amber-400" />
                    <span>
                      <strong className="font-semibold">No School Calendar Entry</strong> for {MONTHS[employee.month]} {employee.year}
                      {activeSchoolYear ? ` (SY ${activeSchoolYear})` : ""}.{" "}
                      {effectiveMonthStatusLabel
                        ? <>Marked as <strong className="font-semibold">{effectiveMonthStatusLabel}</strong>.</>
                        : "Choose a vacation or break label above if classes are not in session."}
                    </span>
                  </div>
                  {effectiveMonthStatus.type === "auto" && (
                    <button
                      type="button"
                      onClick={() => handleMonthStatusChange("summer_vacation")}
                      className="cursor-pointer whitespace-nowrap rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-amber-800 transition-colors hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-300 dark:hover:bg-amber-950/40"
                    >
                      Mark as Summer Vacation
                    </button>
                  )}
                </div>
              )}
            </section>

            {/* SUMMARY STATS */}
            <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Days Present</p>
                <h3 className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums dark:text-white">{totals.daysPresent}</h3>
                <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                  {activeMonthCalendar
                    ? `Out of ${activeMonthCalendar.schoolDays} school day${activeMonthCalendar.schoolDays === 1 ? "" : "s"} (${records.length} cal.)`
                    : effectiveMonthStatusOption.isNonWorking && effectiveMonthStatus.scope === "all"
                      ? `${effectiveMonthStatusLabel || "Vacation / Break"}`
                      : `Out of ${totals.workingDaysInMonth} working days`}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Hours</p>
                <h3 className="mt-1.5 text-2xl font-semibold tracking-tight text-indigo-600 tabular-nums dark:text-indigo-400">{totals.formatted}</h3>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">Calculated working time</p>
              </div>

              <div className="rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Undertime</p>
                <h3 className={`mt-1.5 text-2xl font-semibold tracking-tight tabular-nums ${totals.totalUndertimeMinutes > 0 ? "text-amber-600 dark:text-amber-400" : "text-slate-900 dark:text-white"}`}>
                  {Math.floor(totals.totalUndertimeMinutes / 60)}h {totals.totalUndertimeMinutes % 60}m
                </h3>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">Late / early departures</p>
              </div>

              <div className="rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Reporting Period</p>
                <h3 className="mt-1.5 truncate text-xl font-semibold tracking-tight text-slate-900 tabular-nums dark:text-white">
                  {MONTHS[employee.month]} {employee.year}
                </h3>
                <p className="mt-0.5 truncate text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                  {effectiveMonthStatusLabel
                    ? effectiveMonthStatusLabel
                    : activeMonthCalendar
                      ? `SY ${activeMonthCalendar.schoolYear}${activeMonthCalendar.terms.length ? ` · T${activeMonthCalendar.terms.join("&")}` : ""} · ${activeMonthCalendar.schoolDays} days`
                      : "Form 48 Calendar"}
                </p>
              </div>
            </section>

            {/* ATTENDANCE TABLE */}
            <section className="overflow-hidden rounded-xl border border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-col gap-3 border-b border-slate-200/80 px-5 py-4 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                <div>
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                    <CalendarDays size={17} className="shrink-0 text-indigo-600 dark:text-indigo-400" />
                    Daily Attendance Records
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Schedule:{" "}
                    <span className="font-medium text-slate-700 tabular-nums dark:text-slate-200">
                      AM {formatOfficialTime(savedOfficialSchedule.amIn)}–{formatOfficialTime(savedOfficialSchedule.amOut)} · PM {formatOfficialTime(savedOfficialSchedule.pmIn)}–{formatOfficialTime(savedOfficialSchedule.pmOut)}
                    </span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 print:hidden">
                  {isSystemAdmin && (
                    <button
                      type="button"
                      onClick={handleAutoFillOfficialWorkingHours}
                      disabled={isSavingDtr}
                      className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800/70 dark:bg-emerald-950/35 dark:text-emerald-300 dark:hover:bg-emerald-950/60"
                      title="System Admin only: fill the configured official hours on working days and save the generated DTR to Firestore"
                    >
                      <CalendarCheck size={13} />
                      <span>{isSavingDtr ? "Saving…" : "Auto-Fill Official Hours"}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleClearAllTimes}
                    className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-50 dark:border-slate-700 dark:bg-slate-900 dark:text-rose-400 dark:hover:bg-rose-950/30"
                    title="Clear all time inputs"
                  >
                    <Trash2 size={13} />
                    <span>Clear Times</span>
                  </button>
                </div>
              </div>

              <div className="bg-slate-50/60 p-4 dark:bg-slate-950/40 sm:p-6">
                <div className="dtr-view-paper overflow-x-auto">
                  <div className="dtr-view-heading">
                    <div className="dtr-form-caption">Civil Service Form No. 48</div>
                    <div className="dtr-form-title">DAILY TIME RECORD</div>
                    <div className="dtr-form-ornament">-----o0o-----</div>
                    <div className="dtr-employee-name">{employee.employeeName?.trim() || '________________________________'}</div>
                    <div className="dtr-form-note">(Name)</div>
                    <div className="dtr-employee-position">{employee.position?.trim() || '________________________________'}</div>
                    <div className="dtr-form-note">(Position / Designation)</div>
                    <div className="dtr-period">For the month of {MONTHS[employee.month] || ''} {employee.year}</div>
                    <div className="dtr-office-hours">Official hours for arrival and departure — Regular days: {officialScheduleText(savedOfficialSchedule)}</div>
                    <div className="dtr-office-hours">Saturdays, Sundays and Holidays: No office hours.</div>
                  </div>
                  <table className="dtr-view-table">
                    <colgroup>
                      <col style={{ width: '9%' }} /><col style={{ width: '13%' }} /><col style={{ width: '13%' }} />
                      <col style={{ width: '13%' }} /><col style={{ width: '13%' }} /><col style={{ width: '19.5%' }} /><col style={{ width: '19.5%' }} />
                    </colgroup>
                    <thead>
                      <tr>
                        <th rowSpan={2}>Day</th>
                        <th colSpan={2}>A. M.</th>
                        <th colSpan={2}>P. M.</th>
                        <th colSpan={2}>UNDERTIME</th>
                      </tr>
                      <tr>
                        <th>Arrival</th><th>Departure</th><th>Arrival</th><th>Departure</th><th>Hours</th><th>Minutes</th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-slate-100">
                      {records.map((record, index) => {
                        const status = statusFor(record.date);
                        const amClockedOutEarly = !status.isNonWorking && !!record.morningOut &&
                          (getMinutes(record.morningOut) ?? Infinity) < (getMinutes(savedOfficialSchedule.amOut) ?? -Infinity);
                        const pmClockedOutEarly = !status.isNonWorking && !!record.afternoonOut &&
                          (getMinutes(record.afternoonOut) ?? Infinity) < (getMinutes(savedOfficialSchedule.pmOut) ?? -Infinity);
                        const undertime = calculateDailyUndertime(record, savedOfficialSchedule);

                        return (
                          <tr
                            key={record.date}
                            className={`transition-colors ${status.isNonWorking ? "bg-slate-100/80" : "hover:bg-slate-50/50"}`}
                          >
                            <td className="dtr-view-day">
                              <div className="dtr-day-number">{index + 1}</div>
                              <div className="dtr-day-name">{status.isNonWorking ? status.label : new Date(record.date + "T12:00:00").toLocaleDateString("en-US", { weekday: "short" })}</div>
                              <button type="button" onClick={() => clearRecord(index)} disabled={status.isNonWorking} className="dtr-clear-day print:hidden" title="Clear day">×</button>
                            </td>

                            {status.isNonWorking ? (
                              <td colSpan={4} className="dtr-view-holiday">
                                {status.holidayKind === "special" ? "" : status.holidayKind === "regular" ? "Holiday: " : ""}
                                {record.remarks || status.label}
                              </td>
                            ) : (
                              <>
                                <td className="dtr-view-cell">
                                  <input type="time" value={record.morningIn} onChange={e => updateRecord(index, "morningIn", e.target.value)} />
                                </td>
                                <td className={`dtr-view-cell ${amClockedOutEarly ? "bg-red-50" : ""}`}>
                                  <input type="time" value={record.morningOut} onChange={e => updateRecord(index, "morningOut", e.target.value)}
                                    className={amClockedOutEarly ? "!border-red-500 !bg-red-50 !text-red-700 !font-bold ring-1 ring-red-300" : ""}
                                    title={amClockedOutEarly ? `Early AM clock-out. Official time: ${formatDisplayTime(savedOfficialSchedule.amOut)}` : "AM Time Out"} />
                                  {amClockedOutEarly && <span className="block text-[9px] font-bold text-red-600">EARLY OUT</span>}
                                </td>
                                <td className="dtr-view-cell">
                                  <input type="time" value={record.afternoonIn} onChange={e => updateRecord(index, "afternoonIn", e.target.value)} />
                                </td>
                                <td className={`dtr-view-cell ${pmClockedOutEarly ? "bg-red-50" : ""}`}>
                                  <input type="time" value={record.afternoonOut} onChange={e => updateRecord(index, "afternoonOut", e.target.value)}
                                    className={pmClockedOutEarly ? "!border-red-500 !bg-red-50 !text-red-700 !font-bold ring-1 ring-red-300" : ""}
                                    title={pmClockedOutEarly ? `Early PM clock-out. Official time: ${formatDisplayTime(savedOfficialSchedule.pmOut)}` : "PM Time Out"} />
                                  {pmClockedOutEarly && <span className="block text-[9px] font-bold text-red-600">EARLY OUT</span>}
                                </td>
                              </>
                            )}

                            <td className={`dtr-view-cell dtr-view-value ${!status.isNonWorking && undertime.totalMinutes > 0 ? "!text-red-700 !font-bold bg-red-50" : ""}`}>{status.isNonWorking || undertime.totalMinutes === 0 ? "" : undertime.hours}</td>
                            <td className={`dtr-view-cell dtr-view-value ${!status.isNonWorking && undertime.totalMinutes > 0 ? "!text-red-700 !font-bold bg-red-50" : ""}`}>{status.isNonWorking || undertime.totalMinutes === 0 ? "" : undertime.minutes}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>

            {/* ON-SCREEN SIGNATURE FOOTER */}
            <section className="rounded-xl border border-slate-200/90 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 print:hidden">
              <p className="mx-auto mb-8 max-w-2xl text-center text-xs italic leading-relaxed text-slate-600 dark:text-slate-400">
                I certify on my honor that the above is a true and correct report of the hours of work performed,
                record of which was made daily at the time of arrival and departure from office.
              </p>

              <div className="grid grid-cols-1 gap-8 pt-2 text-center md:grid-cols-2">
                <div>
                  <div className="mx-auto max-w-xs border-b border-slate-900 pb-1 text-xs font-semibold uppercase text-slate-900 dark:border-slate-400 dark:text-white">
                    {employee.employeeName || "______________________________"}
                  </div>
                  <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                    Employee Signature
                  </p>
                </div>

                <div>
                  <div className="mx-auto max-w-xs border-b border-slate-900 pb-1 text-xs font-semibold uppercase text-slate-900 dark:border-slate-400 dark:text-white">
                    {resolvedSchoolHeadName || "______________________________"}
                  </div>
                  <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                    {resolvedSchoolHeadTitle || "In Charge / School Head"}
                  </p>
                </div>
              </div>
            </section>
          </div>
        )}
      </div>

      {/* PRINT PREVIEW MODAL */}
      {showPrintPreview && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-[2px] md:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Daily Time Record print preview"
          onMouseDown={event => {
            if (event.target === event.currentTarget) setShowPrintPreview(false);
          }}
        >
          <div className="flex h-[94vh] w-full max-w-[960px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-200/80 shadow-2xl dark:border-slate-800 dark:bg-slate-950">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200/80 bg-white px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Daily Time Record — Print Preview</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  A4 Portrait (210 × 297 mm) · Two full-height columns side-by-side · {Math.round(previewScale * 100)}% zoom
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrintDTR}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700"
                >
                  <Printer size={14} /> Print / Save PDF
                </button>
                <button
                  type="button"
                  onClick={() => setShowPrintPreview(false)}
                  className="cursor-pointer rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Close
                </button>
              </div>
            </div>
            <div
              ref={previewViewportRef}
              className="flex flex-1 items-center justify-center overflow-auto p-3.5"
            >
              <div
                style={{
                  width: `${Math.round(210 * (96 / 25.4) * previewScale)}px`,
                  height: `${Math.round(297 * (96 / 25.4) * previewScale)}px`,
                  flexShrink: 0,
                  position: "relative"
                }}
              >
                <section
                  id="dtr-print-preview"
                  className="dtr-print-form bg-white text-black shadow-lg ring-1 ring-slate-300"
                  style={{
                    transform: `scale(${previewScale})`,
                    transformOrigin: "top left"
                  }}
                >
                  <div className="print-slips">
                    {[1, 2].map(copyNo => (
                      <div key={copyNo} className="print-slip-host">
                        <div className="preview-copy-label">COPY {copyNo} OF 2</div>
                        {renderPrintSlip(copyNo)}
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* OFF-SCREEN PRINT SOURCE: always mounted (even when the preview modal
          is closed) so the Print button can read both slips and build the
          isolated print window. handlePrintDTR copies this innerHTML. */}
      <div id="dtr-print-content" aria-hidden="true" style={{ display: "none" }}>
        <div className="print-slips">
          {[1, 2].map(copyNo => (
            <div key={copyNo} className="print-slip-host">
              {renderPrintSlip(copyNo)}
            </div>
          ))}
        </div>
      </div>

      {/* DTR VIEW + PRINT PREVIEW STYLES */}
      <style>{`
        .dtr-view-paper { background:#fff; border:1px solid #e2e8f0; border-radius:10px; padding:20px; color:#000; }
        .dtr-view-heading { max-width:760px; margin:0 auto 14px; text-align:center; font-family:Arial,Helvetica,sans-serif; color:#000; }
        .dtr-form-caption { font-size:12px; line-height:1.3; }
        .dtr-form-title { margin-top:3px; font-size:17px; font-weight:800; letter-spacing:1.3px; }
        .dtr-form-ornament { font-size:11px; margin:2px 0 6px; }
        .dtr-employee-name,.dtr-employee-position { width:58%; margin:5px auto 0; border-bottom:1px solid #111; padding:2px 4px; font-size:12px; font-weight:700; text-transform:uppercase; }
        .dtr-employee-position { font-weight:500; }
        .dtr-form-note { font-size:10px; font-style:italic; margin-top:2px; }
        .dtr-period { font-size:13px; font-weight:700; margin:9px 0 5px; }
        .dtr-office-hours { font-size:10px; line-height:1.45; text-align:left; }
        .dtr-view-table { width:100%; border-collapse:collapse; table-layout:fixed; font-family:Arial,Helvetica,sans-serif; font-size:11px; color:#000; }
        .dtr-view-table th,.dtr-view-table td { border:1px solid #111; padding:5px 3px; text-align:center; vertical-align:middle; }
        .dtr-view-table thead th { background:#fff; font-size:10px; font-weight:700; }
        .dtr-view-table tbody tr { height:34px; }
        .dtr-view-day { position:relative; font-weight:700; }
        .dtr-day-number { font-size:12px; line-height:1.1; }
        .dtr-day-name { font-size:9px; font-weight:400; line-height:1.1; }
        .dtr-view-cell input { width:100%; min-width:0; border:0 !important; border-radius:0 !important; padding:5px 1px !important; background:transparent !important; color:#000 !important; font:inherit; text-align:center; box-shadow:none !important; }
        .dtr-view-cell input:disabled { opacity:1; color:#777 !important; -webkit-text-fill-color:#777; }
        .dtr-view-value { font-size:11px; }
        .dtr-view-holiday { border:1px solid #111; text-align:center; font-size:10px; font-style:italic; padding:5px 3px; }
        .dtr-clear-day { position:absolute; right:1px; top:1px; color:#9ca3af; font-size:12px; line-height:1; }
        .dtr-view-table tbody tr:has(input:disabled) { background:#fff; }
        @media (max-width:700px) { .dtr-view-paper { padding:10px; min-width:760px; } }

        #dtr-print-preview {
          display:block; box-sizing:border-box; width:210mm; min-width:210mm; max-width:210mm;
          height:297mm; min-height:297mm; max-height:297mm;
          margin:0; padding:0.25in; background:#fff; overflow:hidden;
        }
        #dtr-print-preview .print-slips {
          display:grid; grid-template-columns:1fr 1fr; align-items:stretch;
          width:197.3mm; height:284.3mm; margin:0 auto;
        }
        #dtr-print-preview .print-slip-host {
          box-sizing:border-box; width:100%; height:284.3mm;
          padding:0; margin:0; background:#fff; overflow:hidden;
        }
        #dtr-print-preview .print-slip-host:first-child {
          padding-right:0.25in;
          border-right:0.5pt dashed #94a3b8;
        }
        #dtr-print-preview .print-slip-host:last-child {
          padding-left:0.25in;
        }
        #dtr-print-preview .preview-copy-label { display:none; }
        ${PRINT_SLIP_CSS.replace(/\.print-slip(?!-)/g, "#dtr-print-preview .print-slip")}
        #dtr-print-preview .print-slip tr { break-inside: avoid; page-break-inside: avoid; }
      `}</style>
    </div>
  );
}