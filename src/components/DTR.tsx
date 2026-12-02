import React, { useMemo, useState, useEffect } from "react";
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
  Sparkles,
  RefreshCw,
  FileCheck2,
  CalendarCheck
} from "lucide-react";
import { AttendanceScanLog } from "../types";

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

export interface TemplateInfo {
  fileName: string;
  sheetNames: string[];
  selectedSheet: string;
  extractedRecordsCount?: number;
}

export interface DTRProps {
  scanLogs?: AttendanceScanLog[];
  currentUser?: any;
  students?: any[];
  school?: any;
}

// ==========================================
// CONSTANTS & HELPERS
// ==========================================

const MONTHS = [
  "January", "February", "March", "April",
  "May", "June", "July", "August",
  "September", "October", "November", "December"
];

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

// Calculate undertime/tardiness in minutes based on DepEd standard 8:00 AM - 12:00 PM / 1:00 PM - 5:00 PM
function calculateDailyUndertime(record: DTRRecord): { hours: number; minutes: number; totalMinutes: number } {
  let undertime = 0;
  const amIn = getMinutes(record.morningIn);
  const amOut = getMinutes(record.morningOut);
  const pmIn = getMinutes(record.afternoonIn);
  const pmOut = getMinutes(record.afternoonOut);

  // If completely empty (e.g. weekend or absent), undertime is 0 unless marked
  if (amIn === null && amOut === null && pmIn === null && pmOut === null) {
    return { hours: 0, minutes: 0, totalMinutes: 0 };
  }

  const standardAmIn = 8 * 60; // 08:00
  const standardAmOut = 12 * 60; // 12:00
  const standardPmIn = 13 * 60; // 13:00
  const standardPmOut = 17 * 60; // 17:00

  // AM Late
  if (amIn !== null && amIn > standardAmIn) {
    undertime += (amIn - standardAmIn);
  }
  // AM Early Departure
  if (amOut !== null && amOut < standardAmOut) {
    undertime += (standardAmOut - amOut);
  }
  // PM Late
  if (pmIn !== null && pmIn > standardPmIn) {
    undertime += (pmIn - standardPmIn);
  }
  // PM Early Departure
  if (pmOut !== null && pmOut < standardPmOut) {
    undertime += (standardPmOut - pmOut);
  }

  const hours = Math.floor(undertime / 60);
  const minutes = undertime % 60;
  return { hours, minutes, totalMinutes: undertime };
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
// OFFICIAL DEPED CS FORM 48 BUILDER
// ==========================================

function createOfficialDepEdCSCForm48(
  employee: Employee,
  records: DTRRecord[],
  totals: { total: number; daysPresent: number; formatted: string; totalUndertimeMinutes: number }
): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const ws: XLSX.WorkSheet = {};

  const periodText = `${MONTHS[employee.month]} 1-${records.length}, ${employee.year}`;
  const totalUndertimeHours = Math.floor(totals.totalUndertimeMinutes / 60);
  const totalUndertimeMins = totals.totalUndertimeMinutes % 60;

  // Base style helpers
  const fontRegular = { name: "Arial", sz: 8.5 };
  const fontBold = { name: "Arial", sz: 8.5, bold: true };
  const fontTitle = { name: "Arial", sz: 11, bold: true };
  const fontHeader = { name: "Arial", sz: 9, bold: true };
  const borderThin = {
    top: { style: "thin", color: { rgb: "000000" } },
    bottom: { style: "thin", color: { rgb: "000000" } },
    left: { style: "thin", color: { rgb: "000000" } },
    right: { style: "thin", color: { rgb: "000000" } }
  };

  const setC = (addr: string, val: any, style?: any) => {
    ws[addr] = {
      t: typeof val === "number" ? "n" : "s",
      v: val,
      s: style || {}
    };
  };

  // DepEd CS Form 48 typically has TWO identical copies side-by-side on an A4/Letter sheet (Left = Copy 1, Right = Copy 2)
  const slipOffsets = [0, 8]; // Slip 1 starts col 0 (A), Slip 2 starts col 8 (I)

  slipOffsets.forEach(baseCol => {
    const colLetter = (c: number) => XLSX.utils.encode_col(baseCol + c);

    // Title Block
    setC(`${colLetter(0)}1`, "Civil Service Form No. 48", { font: fontRegular, alignment: { horizontal: "center" } });
    setC(`${colLetter(0)}2`, "DAILY TIME RECORD", { font: fontTitle, alignment: { horizontal: "center" } });
    setC(`${colLetter(0)}3`, "-----o0o-----", { font: fontRegular, alignment: { horizontal: "center" } });

    // Employee Name
    setC(`${colLetter(0)}4`, employee.employeeName.toUpperCase(), {
      font: { name: "Arial", sz: 10, bold: true, underline: true },
      alignment: { horizontal: "center" }
    });
    setC(`${colLetter(0)}5`, "(Name)", { font: { name: "Arial", sz: 8, italic: true }, alignment: { horizontal: "center" } });

    // Period
    setC(`${colLetter(0)}6`, `For the month of ${periodText}`, { font: fontBold, alignment: { horizontal: "center" } });
    setC(`${colLetter(0)}7`, "Official hours for arrival   { Regular days: 8:00 AM - 12:00 PM / 1:00 PM - 5:00 PM", { font: { name: "Arial", sz: 7.5 }, alignment: { horizontal: "left" } });
    setC(`${colLetter(0)}8`, "and departure              { Saturdays:   -----------------------------------", { font: { name: "Arial", sz: 7.5 }, alignment: { horizontal: "left" } });

    // Table Header Row 9 (Major Groupings)
    setC(`${colLetter(0)}9`, "Day", { font: fontHeader, alignment: { horizontal: "center", vertical: "center" }, border: borderThin });
    setC(`${colLetter(1)}9`, "A. M.", { font: fontHeader, alignment: { horizontal: "center", vertical: "center" }, border: borderThin });
    setC(`${colLetter(2)}9`, "", { border: borderThin });
    setC(`${colLetter(3)}9`, "P. M.", { font: fontHeader, alignment: { horizontal: "center", vertical: "center" }, border: borderThin });
    setC(`${colLetter(4)}9`, "", { border: borderThin });
    setC(`${colLetter(5)}9`, "UNDERTIME", { font: fontHeader, alignment: { horizontal: "center", vertical: "center" }, border: borderThin });
    setC(`${colLetter(6)}9`, "", { border: borderThin });

    // Table Header Row 10 (Sub-columns)
    setC(`${colLetter(0)}10`, "", { border: borderThin });
    setC(`${colLetter(1)}10`, "Arrival", { font: fontBold, alignment: { horizontal: "center" }, border: borderThin });
    setC(`${colLetter(2)}10`, "Departure", { font: fontBold, alignment: { horizontal: "center" }, border: borderThin });
    setC(`${colLetter(3)}10`, "Arrival", { font: fontBold, alignment: { horizontal: "center" }, border: borderThin });
    setC(`${colLetter(4)}10`, "Departure", { font: fontBold, alignment: { horizontal: "center" }, border: borderThin });
    setC(`${colLetter(5)}10`, "Hours", { font: fontBold, alignment: { horizontal: "center" }, border: borderThin });
    setC(`${colLetter(6)}10`, "Minutes", { font: fontBold, alignment: { horizontal: "center" }, border: borderThin });

    // Attendance Data Rows (Row 11 to 41 for days 1 to 31)
    for (let dayNum = 1; dayNum <= 31; dayNum++) {
      const rowIdx = 10 + dayNum;
      const rec = records[dayNum - 1];

      setC(`${colLetter(0)}${rowIdx}`, dayNum, { font: fontBold, alignment: { horizontal: "center" }, border: borderThin });

      if (rec) {
        const undertime = calculateDailyUndertime(rec);
        const dayOfWeek = new Date(rec.date + "T12:00:00").getDay();
        const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

        if (isWeekend && !rec.morningIn && !rec.morningOut && !rec.afternoonIn && !rec.afternoonOut) {
          const weekendLabel = dayOfWeek === 6 ? "Saturday" : "Sunday";
          setC(`${colLetter(1)}${rowIdx}`, weekendLabel, {
            font: { name: "Arial", sz: 8, italic: true },
            alignment: { horizontal: "center" },
            border: borderThin
          });
          setC(`${colLetter(2)}${rowIdx}`, "", { border: borderThin });
          setC(`${colLetter(3)}${rowIdx}`, "", { border: borderThin });
          setC(`${colLetter(4)}${rowIdx}`, "", { border: borderThin });
          setC(`${colLetter(5)}${rowIdx}`, "", { border: borderThin });
          setC(`${colLetter(6)}${rowIdx}`, "", { border: borderThin });
        } else {
          setC(`${colLetter(1)}${rowIdx}`, formatDisplayTime(rec.morningIn), { font: fontRegular, alignment: { horizontal: "center" }, border: borderThin });
          setC(`${colLetter(2)}${rowIdx}`, formatDisplayTime(rec.morningOut), { font: fontRegular, alignment: { horizontal: "center" }, border: borderThin });
          setC(`${colLetter(3)}${rowIdx}`, formatDisplayTime(rec.afternoonIn), { font: fontRegular, alignment: { horizontal: "center" }, border: borderThin });
          setC(`${colLetter(4)}${rowIdx}`, formatDisplayTime(rec.afternoonOut), { font: fontRegular, alignment: { horizontal: "center" }, border: borderThin });
          setC(`${colLetter(5)}${rowIdx}`, undertime.hours > 0 ? undertime.hours : "", { font: fontRegular, alignment: { horizontal: "center" }, border: borderThin });
          setC(`${colLetter(6)}${rowIdx}`, undertime.minutes > 0 ? undertime.minutes : "", { font: fontRegular, alignment: { horizontal: "center" }, border: borderThin });
        }
      } else {
        // Empty days beyond month length (e.g. 29, 30, 31 in Feb)
        setC(`${colLetter(1)}${rowIdx}`, "", { border: borderThin });
        setC(`${colLetter(2)}${rowIdx}`, "", { border: borderThin });
        setC(`${colLetter(3)}${rowIdx}`, "", { border: borderThin });
        setC(`${colLetter(4)}${rowIdx}`, "", { border: borderThin });
        setC(`${colLetter(5)}${rowIdx}`, "", { border: borderThin });
        setC(`${colLetter(6)}${rowIdx}`, "", { border: borderThin });
      }
    }

    // Total Row (Row 42)
    setC(`${colLetter(0)}42`, "TOTAL", { font: fontHeader, alignment: { horizontal: "center" }, border: borderThin });
    setC(`${colLetter(1)}42`, "", { border: borderThin });
    setC(`${colLetter(2)}42`, "", { border: borderThin });
    setC(`${colLetter(3)}42`, "", { border: borderThin });
    setC(`${colLetter(4)}42`, "", { border: borderThin });
    setC(`${colLetter(5)}42`, totalUndertimeHours > 0 ? totalUndertimeHours : 0, { font: fontHeader, alignment: { horizontal: "center" }, border: borderThin });
    setC(`${colLetter(6)}42`, totalUndertimeMins > 0 ? totalUndertimeMins : 0, { font: fontHeader, alignment: { horizontal: "center" }, border: borderThin });

    // Certification Block
    setC(`${colLetter(0)}44`, "I certify on my honor that the above is a true and correct report of the hours of work", { font: { name: "Arial", sz: 7.5 }, alignment: { horizontal: "left" } });
    setC(`${colLetter(0)}45`, "performed, record of which was made daily at the time of arrival and departure from office.", { font: { name: "Arial", sz: 7.5 }, alignment: { horizontal: "left" } });

    setC(`${colLetter(0)}48`, employee.employeeName.toUpperCase(), {
      font: { name: "Arial", sz: 9, bold: true, underline: true },
      alignment: { horizontal: "center" }
    });
    setC(`${colLetter(0)}49`, "Verified as to the prescribed office hours:", { font: { name: "Arial", sz: 7.5 }, alignment: { horizontal: "center" } });

    setC(`${colLetter(0)}52`, "____________________________________", { font: fontRegular, alignment: { horizontal: "center" } });
    setC(`${colLetter(0)}53`, "In Charge / School Head", { font: fontBold, alignment: { horizontal: "center" } });
  });

  // Setup merges for both slips
  ws["!merges"] = [
    // Slip 1
    { s: { r: 0, c: 0 }, e: { r: 0, c: 6 } }, // Title 1
    { s: { r: 1, c: 0 }, e: { r: 1, c: 6 } }, // Title 2
    { s: { r: 2, c: 0 }, e: { r: 2, c: 6 } }, // o0o
    { s: { r: 3, c: 0 }, e: { r: 3, c: 6 } }, // Name
    { s: { r: 4, c: 0 }, e: { r: 4, c: 6 } }, // (Name)
    { s: { r: 5, c: 0 }, e: { r: 5, c: 6 } }, // Month
    { s: { r: 6, c: 0 }, e: { r: 6, c: 6 } }, // Official hours 1
    { s: { r: 7, c: 0 }, e: { r: 7, c: 6 } }, // Official hours 2
    { s: { r: 8, c: 0 }, e: { r: 9, c: 0 } }, // Day header
    { s: { r: 8, c: 1 }, e: { r: 8, c: 2 } }, // A.M.
    { s: { r: 8, c: 3 }, e: { r: 8, c: 4 } }, // P.M.
    { s: { r: 8, c: 5 }, e: { r: 8, c: 6 } }, // Undertime
    { s: { r: 43, c: 0 }, e: { r: 43, c: 6 } }, // Cert 1
    { s: { r: 44, c: 0 }, e: { r: 44, c: 6 } }, // Cert 2
    { s: { r: 47, c: 0 }, e: { r: 47, c: 6 } }, // Sig line 1
    { s: { r: 48, c: 0 }, e: { r: 48, c: 6 } }, // Verified
    { s: { r: 51, c: 0 }, e: { r: 51, c: 6 } }, // Sig line 2
    { s: { r: 52, c: 0 }, e: { r: 52, c: 6 } }, // In charge

    // Slip 2
    { s: { r: 0, c: 8 }, e: { r: 0, c: 14 } },
    { s: { r: 1, c: 8 }, e: { r: 1, c: 14 } },
    { s: { r: 2, c: 8 }, e: { r: 2, c: 14 } },
    { s: { r: 3, c: 8 }, e: { r: 3, c: 14 } },
    { s: { r: 4, c: 8 }, e: { r: 4, c: 14 } },
    { s: { r: 5, c: 8 }, e: { r: 5, c: 14 } },
    { s: { r: 6, c: 8 }, e: { r: 6, c: 14 } },
    { s: { r: 7, c: 8 }, e: { r: 7, c: 14 } },
    { s: { r: 8, c: 8 }, e: { r: 9, c: 8 } },
    { s: { r: 8, c: 9 }, e: { r: 8, c: 10 } },
    { s: { r: 8, c: 11 }, e: { r: 8, c: 12 } },
    { s: { r: 8, c: 13 }, e: { r: 8, c: 14 } },
    { s: { r: 43, c: 8 }, e: { r: 43, c: 14 } },
    { s: { r: 44, c: 8 }, e: { r: 44, c: 14 } },
    { s: { r: 47, c: 8 }, e: { r: 47, c: 14 } },
    { s: { r: 48, c: 8 }, e: { r: 48, c: 14 } },
    { s: { r: 51, c: 8 }, e: { r: 51, c: 14 } },
    { s: { r: 52, c: 8 }, e: { r: 52, c: 14 } }
  ];

  // Set column widths
  ws["!cols"] = [
    { wch: 5 }, { wch: 9 }, { wch: 9 }, { wch: 9 }, { wch: 9 }, { wch: 6 }, { wch: 7 }, // Slip 1
    { wch: 3 }, // Divider col H
    { wch: 5 }, { wch: 9 }, { wch: 9 }, { wch: 9 }, { wch: 9 }, { wch: 6 }, { wch: 7 }  // Slip 2
  ];

  ws["!ref"] = "A1:O55";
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
  totals: { total: number; daysPresent: number; formatted: string; totalUndertimeMinutes: number }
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

  // 1. Fill Employee Info & Period across the sheet wherever labels are found
  for (let r = range.s.r; r <= Math.min(range.e.r, 20); r++) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = ws[addr];
      if (!cell || typeof cell.v !== "string") continue;
      const text = cell.v.trim();

      // Name label detection
      if (/^(name|employee\s*name|name\s*of\s*employee)[\s:_-]*$/i.test(text) || /\(name\)/i.test(text)) {
        // If it's a label like "(Name)", often the actual name goes into the row directly above or on the cell itself
        if (/\(name\)/i.test(text) && r > 0) {
          const aboveAddr = XLSX.utils.encode_cell({ r: r - 1, c });
          setCellVal(aboveAddr, employee.employeeName.toUpperCase());
        } else {
          // Look to the right
          const nextAddr = XLSX.utils.encode_cell({ r, c: c + 1 });
          setCellVal(nextAddr, employee.employeeName.toUpperCase());
        }
      }

      // Period / Month label detection
      if (/for\s*the\s*month\s*of|period\s*covered|month\s*:/i.test(text)) {
        const nextAddr = XLSX.utils.encode_cell({ r, c: c + 1 });
        const nextCell = ws[nextAddr];
        if (!nextCell || String(nextCell.v || "").trim() === "") {
          setCellVal(nextAddr, periodText);
        } else {
          setCellVal(addr, `${text} ${periodText}`);
        }
      }

      // ID label detection
      if (/^(employee\s*id|id\s*no|ac-no)[\s:_-]*$/i.test(text)) {
        const nextAddr = XLSX.utils.encode_cell({ r, c: c + 1 });
        setCellVal(nextAddr, employee.employeeId);
      }
    }
  }

  // 2. Identify Day Column(s) (1 to 31 pre-numbered columns, e.g. Col A, Col I, etc.)
  const dayColumns: number[] = [];
  for (let c = range.s.c; c <= range.e.c; c++) {
    let matchCount = 0;
    for (let r = range.s.r; r <= range.e.r; r++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      if (cell && (cell.v === 1 || cell.v === "1" || cell.v === 2 || cell.v === "2")) {
        matchCount++;
      }
    }
    if (matchCount >= 1) {
      dayColumns.push(c);
    }
  }

  let filledRowsCount = 0;

  // If pre-numbered day columns exist (Standard CS Form 48 or biometric report)
  if (dayColumns.length > 0) {
    dayColumns.forEach(dayCol => {
      // Find rows for days 1 to records.length
      for (let dayNum = 1; dayNum <= records.length; dayNum++) {
        const rec = records[dayNum - 1];
        if (!rec) continue;

        // Locate row where cell value == dayNum in dayCol
        for (let r = range.s.r; r <= range.e.r; r++) {
          const cell = ws[XLSX.utils.encode_cell({ r, c: dayCol })];
          if (cell && (cell.v === dayNum || String(cell.v).trim() === String(dayNum))) {
            const undertime = calculateDailyUndertime(rec);
            const dayOfWeek = new Date(rec.date + "T12:00:00").getDay();
            const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

            if (isWeekend && !rec.morningIn && !rec.morningOut && !rec.afternoonIn && !rec.afternoonOut) {
              const weekendLabel = rec.remarks || (dayOfWeek === 6 ? "Saturday" : "Sunday");
              setCellVal(XLSX.utils.encode_cell({ r, c: dayCol + 1 }), weekendLabel);
              setCellVal(XLSX.utils.encode_cell({ r, c: dayCol + 2 }), "");
              setCellVal(XLSX.utils.encode_cell({ r, c: dayCol + 3 }), "");
              setCellVal(XLSX.utils.encode_cell({ r, c: dayCol + 4 }), "");
            } else {
              setCellVal(XLSX.utils.encode_cell({ r, c: dayCol + 1 }), formatDisplayTime(rec.morningIn));
              setCellVal(XLSX.utils.encode_cell({ r, c: dayCol + 2 }), formatDisplayTime(rec.morningOut));
              setCellVal(XLSX.utils.encode_cell({ r, c: dayCol + 3 }), formatDisplayTime(rec.afternoonIn));
              setCellVal(XLSX.utils.encode_cell({ r, c: dayCol + 4 }), formatDisplayTime(rec.afternoonOut));
            }

            // Undertime hours & minutes
            setCellVal(XLSX.utils.encode_cell({ r, c: dayCol + 5 }), undertime.hours > 0 ? undertime.hours : "");
            setCellVal(XLSX.utils.encode_cell({ r, c: dayCol + 6 }), undertime.minutes > 0 ? undertime.minutes : "");

            filledRowsCount++;
            break;
          }
        }
      }
    });
  } else {
    // Header detection fallback (look for header with "Day" or "Date")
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
      const undertime = calculateDailyUndertime(rec);

      setCellVal(XLSX.utils.encode_cell({ r, c: startCol }), idx + 1);
      setCellVal(XLSX.utils.encode_cell({ r, c: startCol + 1 }), formatDisplayTime(rec.morningIn));
      setCellVal(XLSX.utils.encode_cell({ r, c: startCol + 2 }), formatDisplayTime(rec.morningOut));
      setCellVal(XLSX.utils.encode_cell({ r, c: startCol + 3 }), formatDisplayTime(rec.afternoonIn));
      setCellVal(XLSX.utils.encode_cell({ r, c: startCol + 4 }), formatDisplayTime(rec.afternoonOut));
      setCellVal(XLSX.utils.encode_cell({ r, c: startCol + 5 }), undertime.hours > 0 ? undertime.hours : "");
      setCellVal(XLSX.utils.encode_cell({ r, c: startCol + 6 }), undertime.minutes > 0 ? undertime.minutes : "");
      if (rec.remarks) {
        setCellVal(XLSX.utils.encode_cell({ r, c: startCol + 7 }), rec.remarks);
      }
      filledRowsCount++;
    });
  }

  // 3. Fill Total Undertime / Total Hours
  for (let r = range.s.r; r <= range.e.r; r++) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = ws[addr];
      if (cell && /^(total|total\s*hours|total\s*undertime)$/i.test(String(cell.v).trim())) {
        // Set adjacent cells with undertime or total working hours
        const nextAddr1 = XLSX.utils.encode_cell({ r, c: c + 5 });
        const nextAddr2 = XLSX.utils.encode_cell({ r, c: c + 6 });
        if (ws[nextAddr1]) setCellVal(nextAddr1, totalUndertimeHours);
        if (ws[nextAddr2]) setCellVal(nextAddr2, totalUndertimeMins);
      }
    }
  }

  return wb;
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

  let extractedCount = 0;
  const employeeInfo: Partial<Employee> = {};

  // Scan top 20 rows for employee name, ID, etc.
  for (let r = 0; r < Math.min(jsonRows.length, 20); r++) {
    const row = jsonRows[r] || [];
    for (let c = 0; c < row.length; c++) {
      const val = String(row[c] || "").trim();
      if (/^(name|employee\s*name)[\s:_-]*$/i.test(val)) {
        const nextVal = String(row[c + 1] || row[c + 2] || "").trim();
        if (nextVal) employeeInfo.employeeName = nextVal;
      }
      if (/^(id|employee\s*id|ac-no)[\s:_-]*$/i.test(val)) {
        const nextVal = String(row[c + 1] || "").trim();
        if (nextVal) employeeInfo.employeeId = nextVal;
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

  // Scan for daily attendance table rows
  for (let r = 0; r < jsonRows.length; r++) {
    const row = jsonRows[r] || [];
    if (!row || row.length < 2) continue;

    // Check if any column contains day number 1..31 or date in current month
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
        // Collect following values on that row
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
          extractedCount++;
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

export default function DTR({ scanLogs = [], currentUser, students = [], school }: DTRProps) {
  const today = new Date();

  const [employee, setEmployee] = useState<Employee>(() => ({
    employeeId: currentUser?.uid ? String(currentUser.uid).slice(0, 8).toUpperCase() : "",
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
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [showUpload, setShowUpload] = useState(false);

  // Sync initial user details if available
  useEffect(() => {
    if (currentUser?.displayName && !employee.employeeName) {
      setEmployee(prev => ({
        ...prev,
        employeeName: currentUser.displayName,
        employeeId: prev.employeeId || (currentUser.uid ? String(currentUser.uid).slice(0, 8).toUpperCase() : "")
      }));
    }
  }, [currentUser]);

  // Compute active month's available scan logs count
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

  // Employee Information updater
  const updateEmployee = (field: keyof Employee, value: string | number) => {
    setEmployee(prev => ({
      ...prev,
      [field]: value
    }));
  };

  // Change Month / Year
  const changePeriod = (month: number, year: number) => {
    if (!Number.isInteger(year) || year < 1900 || year > 2200) {
      setError("Please enter a valid year.");
      return;
    }
    setError("");

    const days = new Date(year, month + 1, 0).getDate();

    setRecords(prev => {
      const existing = new Map(prev.map(record => [record.date, record]));
      return Array.from({ length: days }, (_, index) => {
        const date = createDate(year, month, index + 1);
        return existing.get(date) ?? createRecord(date);
      });
    });

    setEmployee(prev => ({
      ...prev,
      month,
      year
    }));
  };

  // Update a single record
  const updateRecord = (index: number, field: keyof DTRRecord, value: string) => {
    setRecords(prev =>
      prev.map((record, i) =>
        i === index ? { ...record, [field]: value } : record
      )
    );
  };

  // Clear a single record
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
      setError("No attendance scan logs found in the system yet. You can scan QR IDs or auto-fill standard hours.");
      return;
    }

    const targetMonthStr = pad(employee.month + 1);
    const targetYearStr = String(employee.year);

    // Filter scan logs for current month and year
    let monthLogs = scanLogs.filter(log => {
      if (!log.scanDate) return false;
      const [y, m] = log.scanDate.split("-");
      return y === targetYearStr && m === targetMonthStr;
    });

    // If employee name or ID is specified, filter for that person
    if (employee.employeeName.trim()) {
      const empLower = employee.employeeName.toLowerCase();
      const filtered = monthLogs.filter(log => {
        const nameMatch = log.studentName?.toLowerCase().includes(empLower);
        const idMatch = employee.employeeId && (log.studentId === employee.employeeId || log.lrn === employee.employeeId);
        return nameMatch || idMatch;
      });
      if (filtered.length > 0) {
        monthLogs = filtered;
      }
    }

    if (monthLogs.length === 0) {
      setError(`No attendance logs found matching "${employee.employeeName || 'selected period'}" for ${MONTHS[employee.month]} ${employee.year}.`);
      return;
    }

    // Group logs by date
    const logsByDate = new Map<string, AttendanceScanLog[]>();
    monthLogs.forEach(log => {
      const list = logsByDate.get(log.scanDate) || [];
      list.push(log);
      logsByDate.set(log.scanDate, list);
    });

    let daysPopulated = 0;

    setRecords(prev =>
      prev.map(record => {
        const dayLogs = logsByDate.get(record.date);
        if (!dayLogs || dayLogs.length === 0) {
          return record;
        }

        // Sort chronologically by timestamp or scanTime
        dayLogs.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

        let amIn = "";
        let amOut = "";
        let pmIn = "";
        let pmOut = "";

        // Separate morning (< 12:30 PM) and afternoon (>= 12:00 PM) scans
        dayLogs.forEach(log => {
          const timeMins = getMinutes(log.scanTime) ?? 480;
          const parsed = parseTimeInput(log.scanTime);

          if (timeMins < 720) {
            // Before 12:00 PM
            if (log.scanType === "IN" && !amIn) {
              amIn = parsed;
            } else if (log.scanType === "OUT") {
              amOut = parsed;
            }
          } else {
            // 12:00 PM or later
            if (log.scanType === "IN" && !pmIn) {
              pmIn = parsed;
            } else if (log.scanType === "OUT") {
              pmOut = parsed;
            }
          }
        });

        // If only 1 IN and 1 OUT exists on the day (standard single punch-out)
        if (dayLogs.length === 2 && !amOut && !pmIn) {
          const first = dayLogs[0];
          const last = dayLogs[1];
          const firstMins = getMinutes(first.scanTime) ?? 480;
          const lastMins = getMinutes(last.scanTime) ?? 1020;

          if (firstMins < 720 && lastMins >= 720) {
            amIn = parseTimeInput(first.scanTime);
            amOut = "12:00";
            pmIn = "13:00";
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

  const handleAutoFillOfficialWorkingHours = () => {
    setRecords(prev =>
      prev.map(record => {
        const dayOfWeek = new Date(record.date + "T12:00:00").getDay();
        const isSaturday = dayOfWeek === 6;
        const isSunday = dayOfWeek === 0;

        if (isSaturday) {
          return {
            ...record,
            morningIn: "",
            morningOut: "",
            afternoonIn: "",
            afternoonOut: "",
            remarks: "Saturday"
          };
        }

        if (isSunday) {
          return {
            ...record,
            morningIn: "",
            morningOut: "",
            afternoonIn: "",
            afternoonOut: "",
            remarks: "Sunday"
          };
        }

        return {
          ...record,
          morningIn: "08:00",
          morningOut: "12:00",
          afternoonIn: "13:00",
          afternoonOut: "17:00",
          remarks: record.remarks === "Saturday" || record.remarks === "Sunday" ? "" : record.remarks
        };
      })
    );

    setMessage("Auto-filled standard working hours (8:00 AM - 12:00 PM / 1:00 PM - 5:00 PM) for all weekdays!");
    setError("");
  };

  // Clear all time entries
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

      const firstSheet = workbook.SheetNames[0];
      const activeWorksheet = workbook.Sheets[firstSheet];

      // Automatically inspect and extract daily attendance records if the file contains attendance data
      const extracted = extractRecordsFromUploadedSheet(activeWorksheet, employee.month, employee.year);
      const extractedCount = extracted.records.filter(r => r.morningIn || r.morningOut || r.afternoonIn || r.afternoonOut).length;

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

      if (extractedCount > 0) {
        setMessage(`Successfully loaded "${file.name}" and auto-filled ${extractedCount} daily attendance records from the sheet!`);
      } else {
        setMessage(`Excel template "${file.name}" loaded successfully! Ready to generate your DTR report.`);
      }

      setShowUpload(false);
    } catch (err: any) {
      console.error(err);
      setError(err?.message || "Unable to read the uploaded Excel file.");
    }

    event.target.value = "";
  };

  // ========================================
  // TOTALS COMPUTATION
  // ========================================

  const totals = useMemo(() => {
    const total = records.reduce(
      (sum, record) => sum + calculateDailyHours(record),
      0
    );

    const daysPresent = records.filter(
      record => calculateDailyHours(record) > 0 || (record.morningIn && record.afternoonOut)
    ).length;

    const totalUndertimeMinutes = records.reduce(
      (sum, record) => sum + calculateDailyUndertime(record).totalMinutes,
      0
    );

    return {
      total,
      daysPresent,
      formatted: formatHours(total),
      totalUndertimeMinutes
    };
  }, [records]);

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
        // USE THE UPLOADED FILE: Fill it based on the daily attendance records
        finalWorkbook = fillUploadedExcelTemplate(
          template,
          selectedSheet || templateInfo?.selectedSheet || "Sheet1",
          employee,
          records,
          totals
        );
      } else {
        // Built-in pristine DepEd CS Form 48 template
        finalWorkbook = createOfficialDepEdCSCForm48(employee, records, totals);
      }

      const fileName = `DTR_${employee.employeeName.replace(/\s+/g, "_")}_${employee.year}_${pad(employee.month + 1)}.xlsx`;
      XLSX.writeFile(finalWorkbook, fileName);

      setMessage(`DTR Excel report "${fileName}" generated and downloaded successfully based on the daily attendance records!`);
      setError("");
    } catch (err: any) {
      console.error(err);
      setError(err?.message || "Failed to generate the DTR report. Please check template file format.");
    }
  };

  // Download clean DepEd CS Form 48 template
  const downloadBlankCSCForm48Template = () => {
    try {
      const blankRecords = Array.from({ length: 31 }, (_, i) =>
        createRecord(createDate(employee.year, employee.month, i + 1))
      );
      const blankWb = createOfficialDepEdCSCForm48(
        { ...employee, employeeName: "JUAN DELA CRUZ" },
        blankRecords,
        { total: 0, daysPresent: 0, formatted: "00:00", totalUndertimeMinutes: 0 }
      );
      XLSX.writeFile(blankWb, "DepEd_CS_Form_48_Template.xlsx");
      setMessage("Downloaded blank DepEd CS Form 48 template! You can upload it anytime.");
    } catch (err: any) {
      console.error(err);
      setError("Failed to download CS Form 48 template.");
    }
  };

  const printReport = () => {
    window.print();
  };

  return (
    <div className="min-h-screen bg-slate-100 p-4 md:p-8">
      <div className="mx-auto max-w-7xl space-y-6">

        {/* HEADER */}
        <header className="flex flex-wrap items-center justify-between gap-4 print:hidden">
          <div>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
                <Clock size={22} />
              </div>
              <div>
                <h1 className="text-2xl md:text-3xl font-extrabold text-slate-800 tracking-tight">
                  Daily Time Record (DTR)
                </h1>
                <p className="text-xs md:text-sm text-slate-500 font-medium">
                  Official DepEd / Civil Service Form 48 Generator & Attendance Synchronizer
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={printReport}
              className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs md:text-sm font-bold text-slate-700 hover:bg-slate-50 shadow-xs cursor-pointer transition-all"
              title="Print DTR Form 48"
            >
              <Printer size={16} />
              <span>Print Form</span>
            </button>

            <button
              onClick={downloadBlankCSCForm48Template}
              className="flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3.5 py-2 text-xs md:text-sm font-bold text-indigo-700 hover:bg-indigo-100 cursor-pointer transition-all"
              title="Download clean official DepEd Form 48 Excel template"
            >
              <FileCheck2 size={16} />
              <span className="hidden sm:inline">Download Form 48 Template</span>
              <span className="sm:hidden">Template</span>
            </button>

            <button
              onClick={generateReport}
              className="flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs md:text-sm font-bold text-white hover:bg-indigo-700 shadow-sm cursor-pointer transition-all"
              title="Generate and download filled DTR report"
            >
              <Download size={16} />
              <span>Generate Report</span>
            </button>
          </div>
        </header>

        {/* NOTIFICATIONS */}
        {message && (
          <div className="flex items-center gap-3 rounded-2xl bg-emerald-50 border border-emerald-200 p-4 text-xs md:text-sm text-emerald-800 shadow-xs print:hidden animate-in fade-in">
            <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
            <span className="flex-1 font-semibold">{message}</span>
            <button
              className="text-emerald-600 hover:text-emerald-900 font-bold p-1 cursor-pointer"
              onClick={() => setMessage("")}
            >
              ×
            </button>
          </div>
        )}

        {error && (
          <div className="flex items-center gap-3 rounded-2xl bg-rose-50 border border-rose-200 p-4 text-xs md:text-sm text-rose-800 shadow-xs print:hidden animate-in fade-in">
            <AlertCircle size={18} className="text-rose-600 shrink-0" />
            <span className="flex-1 font-semibold">{error}</span>
            <button
              className="text-rose-600 hover:text-rose-900 font-bold p-1 cursor-pointer"
              onClick={() => setError("")}
            >
              ×
            </button>
          </div>
        )}

        {/* UPLOAD TEMPLATE / ATTENDANCE FILE */}
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 md:p-6 shadow-sm print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="flex items-center gap-2 text-base md:text-lg font-bold text-slate-800">
                <FileSpreadsheet className="text-emerald-600" size={20} />
                Excel DTR Template & Standard Report
              </h2>
              <p className="mt-1 text-xs md:text-sm text-slate-500">
                Upload your DepEd CS Form 48 template or Biometric Standard Report to auto-fill and generate reports.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setShowUpload(!showUpload)}
                className="flex items-center gap-2 rounded-xl border border-indigo-600/80 bg-indigo-50/50 px-3.5 py-2 text-xs md:text-sm font-bold text-indigo-700 hover:bg-indigo-100/70 cursor-pointer transition-all"
              >
                <Upload size={16} />
                <span>{template ? "Replace Uploaded File" : "Upload Excel File"}</span>
              </button>

              <button
                onClick={generateReport}
                className="flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs md:text-sm font-bold text-white shadow-xs cursor-pointer transition-all"
              >
                <Download size={16} />
                <span>Generate Filled Report</span>
              </button>
            </div>
          </div>

          {showUpload && (
            <div className="mt-5 rounded-2xl border-2 border-dashed border-indigo-300 bg-indigo-50/40 p-6 md:p-8 text-center transition-all">
              <Upload size={36} className="mx-auto mb-3 text-indigo-600" />
              <h3 className="font-bold text-slate-800 text-sm md:text-base">
                Upload DTR Excel Template or Standard Report
              </h3>
              <p className="mb-4 text-xs md:text-sm text-slate-500">
                Select your .xls or .xlsx template. Both blank forms and pre-filled biometric logs are supported.
              </p>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs md:text-sm font-bold text-white hover:bg-indigo-700 shadow-sm transition-all active:scale-95">
                <Upload size={16} />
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
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-emerald-600 text-white rounded-xl">
                  <FileSpreadsheet size={20} />
                </div>
                <div>
                  <p className="font-bold text-xs md:text-sm text-emerald-900">
                    {templateInfo.fileName}
                  </p>
                  <p className="text-[11px] text-emerald-700">
                    {templateInfo.sheetNames.length} sheet(s) detected
                    {templateInfo.extractedRecordsCount ? ` • ${templateInfo.extractedRecordsCount} records parsed from file` : " • Ready for generation"}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-600">Worksheet:</span>
                <select
                  className="rounded-lg border border-slate-300 bg-white p-1.5 text-xs font-semibold"
                  value={selectedSheet}
                  onChange={e => setSelectedSheet(e.target.value)}
                >
                  {templateInfo.sheetNames.map(sheet => (
                    <option key={sheet} value={sheet}>
                      {sheet}
                    </option>
                  ))}
                </select>

                <button
                  onClick={() => {
                    setTemplate(null);
                    setTemplateInfo(null);
                    setSelectedSheet("");
                    setMessage("Removed uploaded template. The generator will use the official built-in CS Form 48.");
                  }}
                  className="rounded-lg p-2 text-rose-600 hover:bg-rose-100/70 transition-colors cursor-pointer"
                  title="Remove template"
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
          )}
        </section>

        {/* EMPLOYEE INFORMATION */}
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 md:p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
            <h2 className="flex items-center gap-2 text-base md:text-lg font-bold text-slate-800">
              <User size={20} className="text-indigo-600" />
              Employee Information & Reporting Period
            </h2>

            {/* Quick Selector if people are in the system */}
            {(students.length > 0 || scanLogs.length > 0) && (
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-500">Quick Select:</span>
                <select
                  onChange={(e) => {
                    const selectedVal = e.target.value;
                    if (!selectedVal) return;
                    if (selectedVal === "CURRENT_USER" && currentUser) {
                      updateEmployee("employeeName", currentUser.displayName || currentUser.name || "");
                      updateEmployee("employeeId", currentUser.uid ? String(currentUser.uid).slice(0, 8).toUpperCase() : "");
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
                  className="text-xs border border-slate-300 rounded-lg p-1.5 font-semibold bg-white"
                >
                  <option value="">-- Select Person --</option>
                  {currentUser?.displayName && (
                    <option value="CURRENT_USER">Current User ({currentUser.displayName})</option>
                  )}
                  {students.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.lrn || 'No LRN'})
                    </option>
                  ))}
                  {/* Unique names from scan logs */}
                  {Array.from(new Set(scanLogs.map(l => l.studentName))).filter(Boolean).map(name => (
                    <option key={name} value={name}>
                      Scan Log: {name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-xs font-bold text-slate-600 uppercase tracking-wider">
              Employee Name
              <input
                value={employee.employeeName}
                onChange={e => updateEmployee("employeeName", e.target.value)}
                placeholder="e.g. JUAN DELA CRUZ"
                className="mt-1.5 w-full rounded-xl border border-slate-300 p-2.5 text-sm font-semibold text-slate-800 focus:border-indigo-500 focus:outline-hidden"
              />
            </label>

            <label className="text-xs font-bold text-slate-600 uppercase tracking-wider">
              Employee / DepEd ID
              <input
                value={employee.employeeId}
                onChange={e => updateEmployee("employeeId", e.target.value)}
                placeholder="e.g. 1029384"
                className="mt-1.5 w-full rounded-xl border border-slate-300 p-2.5 text-sm font-semibold text-slate-800 focus:border-indigo-500 focus:outline-hidden"
              />
            </label>

            <label className="text-xs font-bold text-slate-600 uppercase tracking-wider">
              Position / Designation
              <input
                value={employee.position}
                onChange={e => updateEmployee("position", e.target.value)}
                placeholder="e.g. Teacher I / Master Teacher"
                className="mt-1.5 w-full rounded-xl border border-slate-300 p-2.5 text-sm font-semibold text-slate-800 focus:border-indigo-500 focus:outline-hidden"
              />
            </label>

            <label className="text-xs font-bold text-slate-600 uppercase tracking-wider">
              Office / School Station
              <input
                value={employee.office}
                onChange={e => updateEmployee("office", e.target.value)}
                placeholder="e.g. Central Elementary School"
                className="mt-1.5 w-full rounded-xl border border-slate-300 p-2.5 text-sm font-semibold text-slate-800 focus:border-indigo-500 focus:outline-hidden"
              />
            </label>

            <label className="text-xs font-bold text-slate-600 uppercase tracking-wider">
              Month
              <select
                value={employee.month}
                onChange={e => changePeriod(Number(e.target.value), employee.year)}
                className="mt-1.5 w-full rounded-xl border border-slate-300 p-2.5 text-sm font-semibold text-slate-800 focus:border-indigo-500 focus:outline-hidden bg-white"
              >
                {MONTHS.map((month, index) => (
                  <option key={month} value={index}>
                    {month}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs font-bold text-slate-600 uppercase tracking-wider">
              Year
              <input
                type="number"
                value={employee.year}
                onChange={e => changePeriod(employee.month, Number(e.target.value))}
                className="mt-1.5 w-full rounded-xl border border-slate-300 p-2.5 text-sm font-semibold text-slate-800 focus:border-indigo-500 focus:outline-hidden"
              />
            </label>
          </div>
        </section>

        {/* SUMMARY STATS */}
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Days Present</p>
            <h3 className="mt-1 text-2xl font-black text-slate-800">{totals.daysPresent}</h3>
            <p className="text-[11px] text-slate-400">Out of {records.length} calendar days</p>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Total Hours</p>
            <h3 className="mt-1 text-2xl font-black text-indigo-600">{totals.formatted}</h3>
            <p className="text-[11px] text-slate-400">Calculated working time</p>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Total Undertime</p>
            <h3 className={`mt-1 text-2xl font-black ${totals.totalUndertimeMinutes > 0 ? 'text-amber-600' : 'text-slate-800'}`}>
              {Math.floor(totals.totalUndertimeMinutes / 60)}h {totals.totalUndertimeMinutes % 60}m
            </h3>
            <p className="text-[11px] text-slate-400">Late / early departures</p>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Reporting Period</p>
            <h3 className="mt-1 text-lg font-black text-slate-800 truncate">
              {MONTHS[employee.month]} {employee.year}
            </h3>
            <p className="text-[11px] text-slate-400">Form 48 Calendar</p>
          </div>
        </section>

        {/* ATTENDANCE TABLE */}
        <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between border-b border-slate-100 p-4 md:p-5 gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base md:text-lg font-bold text-slate-800">
                <CalendarDays size={20} className="text-indigo-600" />
                Daily Attendance Records
              </h2>
              <p className="text-xs text-slate-500">
                Verify and edit your daily morning and afternoon punch times.
              </p>
            </div>

            {/* ACTION TOOLBAR TO FILL FROM RECORDS */}
            <div className="flex flex-wrap items-center gap-2 print:hidden">
              <button
                onClick={handleFillFromDailyAttendanceLogs}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs cursor-pointer transition-all"
                title="Populate table with actual QR scans from attendance_scan_logs"
              >
                <RefreshCw size={14} />
                <span>Fill from Scan Logs</span>
                {matchingScanLogsCount > 0 && (
                  <span className="ml-1 bg-white/20 text-white rounded-md px-1.5 py-0.2 text-[10px] font-black">
                    {matchingScanLogsCount}
                  </span>
                )}
              </button>

              <button
                onClick={handleAutoFillOfficialWorkingHours}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer transition-all"
                title="Fill 8:00 AM - 12:00 PM and 1:00 PM - 5:00 PM for all Monday to Friday days"
              >
                <CalendarCheck size={14} className="text-emerald-600" />
                <span>Auto-Fill 8-5 Weekdays</span>
              </button>

              <button
                onClick={handleClearAllTimes}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50/50 hover:bg-rose-100 text-rose-700 text-xs font-bold cursor-pointer transition-all"
                title="Clear all time inputs"
              >
                <Trash2 size={14} />
                <span>Clear</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse text-xs md:text-sm">
              <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
                <tr>
                  <th className="border-r border-slate-200 p-2.5 text-center" rowSpan={2}>Day / Date</th>
                  <th className="border-r border-slate-200 p-2.5 text-center bg-blue-50/50 text-blue-900" colSpan={2}>Morning (A.M.)</th>
                  <th className="border-r border-slate-200 p-2.5 text-center bg-amber-50/50 text-amber-900" colSpan={2}>Afternoon (P.M.)</th>
                  <th className="border-r border-slate-200 p-2.5 text-center" rowSpan={2}>Daily Hours</th>
                  <th className="border-r border-slate-200 p-2.5 text-center" rowSpan={2}>Undertime</th>
                  <th className="border-r border-slate-200 p-2.5 text-center" rowSpan={2}>Remarks</th>
                  <th className="p-2.5 text-center print:hidden" rowSpan={2}>Action</th>
                </tr>
                <tr className="border-t border-slate-200 bg-slate-100/60 text-[11px]">
                  <th className="border-r border-slate-200 p-1.5 text-center">Arrival (In)</th>
                  <th className="border-r border-slate-200 p-1.5 text-center">Departure (Out)</th>
                  <th className="border-r border-slate-200 p-1.5 text-center">Arrival (In)</th>
                  <th className="border-r border-slate-200 p-1.5 text-center">Departure (Out)</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100">
                {records.map((record, index) => {
                  const dayOfWeek = new Date(record.date + "T12:00:00").getDay();
                  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
                  const dailyHours = calculateDailyHours(record);
                  const undertime = calculateDailyUndertime(record);

                  return (
                    <tr
                      key={record.date}
                      className={`transition-colors ${isWeekend ? 'bg-slate-50/70' : 'hover:bg-slate-50/50'}`}
                    >
                      <td className="border-r border-slate-100 p-2 text-center font-bold text-slate-700">
                        <div className="flex items-center justify-center gap-1.5">
                          <span className="w-5 text-right">{index + 1}</span>
                          <span className={`text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded-sm ${isWeekend ? 'bg-slate-200 text-slate-600' : 'text-slate-400'}`}>
                            {new Date(record.date + "T12:00:00").toLocaleDateString("en-US", { weekday: "short" })}
                          </span>
                        </div>
                      </td>

                      {/* Morning In */}
                      <td className="border-r border-slate-100 p-1">
                        <input
                          type="time"
                          value={record.morningIn}
                          onChange={e => updateRecord(index, "morningIn", e.target.value)}
                          className="w-full rounded-lg border border-slate-200 p-1.5 text-center text-xs font-medium focus:border-indigo-500 focus:outline-hidden"
                        />
                      </td>

                      {/* Morning Out */}
                      <td className="border-r border-slate-100 p-1">
                        <input
                          type="time"
                          value={record.morningOut}
                          onChange={e => updateRecord(index, "morningOut", e.target.value)}
                          className="w-full rounded-lg border border-slate-200 p-1.5 text-center text-xs font-medium focus:border-indigo-500 focus:outline-hidden"
                        />
                      </td>

                      {/* Afternoon In */}
                      <td className="border-r border-slate-100 p-1">
                        <input
                          type="time"
                          value={record.afternoonIn}
                          onChange={e => updateRecord(index, "afternoonIn", e.target.value)}
                          className="w-full rounded-lg border border-slate-200 p-1.5 text-center text-xs font-medium focus:border-indigo-500 focus:outline-hidden"
                        />
                      </td>

                      {/* Afternoon Out */}
                      <td className="border-r border-slate-100 p-1">
                        <input
                          type="time"
                          value={record.afternoonOut}
                          onChange={e => updateRecord(index, "afternoonOut", e.target.value)}
                          className="w-full rounded-lg border border-slate-200 p-1.5 text-center text-xs font-medium focus:border-indigo-500 focus:outline-hidden"
                        />
                      </td>

                      {/* Daily Hours */}
                      <td className="border-r border-slate-100 p-2 text-center font-bold text-slate-700">
                        {dailyHours > 0 ? formatHours(dailyHours) : "-"}
                      </td>

                      {/* Undertime */}
                      <td className={`border-r border-slate-100 p-2 text-center font-bold ${undertime.totalMinutes > 0 ? 'text-amber-600' : 'text-slate-400'}`}>
                        {undertime.totalMinutes > 0 ? `${undertime.hours}h ${undertime.minutes}m` : "-"}
                      </td>

                      {/* Remarks */}
                      <td className="border-r border-slate-100 p-1">
                        <input
                          type="text"
                          value={record.remarks}
                          onChange={e => updateRecord(index, "remarks", e.target.value)}
                          placeholder={isWeekend ? (dayOfWeek === 6 ? "Saturday" : "Sunday") : "Remarks"}
                          className="w-full rounded-lg border border-slate-200 p-1.5 text-xs focus:border-indigo-500 focus:outline-hidden"
                        />
                      </td>

                      {/* Action */}
                      <td className="p-1 text-center print:hidden">
                        <button
                          onClick={() => clearRecord(index)}
                          className="rounded-lg p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer transition-colors"
                          title="Clear day"
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* PRINT / SIGNATURE BLOCK (Visible in Print or on screen footer) */}
        <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm print:shadow-none print:border-none">
          <p className="text-xs text-slate-600 leading-relaxed text-center italic mb-8">
            I certify on my honor that the above is a true and correct report of the hours of work performed,
            record of which was made daily at the time of arrival and departure from office.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 text-center pt-4">
            <div>
              <div className="border-b border-slate-900 pb-1 mx-auto max-w-xs font-bold text-slate-900 uppercase">
                {employee.employeeName || "______________________________"}
              </div>
              <p className="mt-1 text-xs text-slate-500 font-medium">
                Employee Signature
              </p>
            </div>

            <div>
              <div className="border-b border-slate-900 pb-1 mx-auto max-w-xs font-bold text-slate-900 uppercase">
                {school?.headName || "______________________________"}
              </div>
              <p className="mt-1 text-xs text-slate-500 font-medium">
                In Charge / School Head
              </p>
            </div>
          </div>
        </section>

      </div>

      {/* PRINT STYLES */}
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 8mm;
          }
          body {
            background: white !important;
          }
          .print\\:hidden {
            display: none !important;
          }
          input {
            border: none !important;
            background: transparent !important;
            appearance: none;
            padding: 0 !important;
          }
          section {
            box-shadow: none !important;
            border: none !important;
            break-inside: avoid;
            padding: 0 !important;
          }
          table {
            font-size: 9px;
            width: 100%;
          }
          th, td {
            padding: 2px 4px !important;
          }
        }
      `}</style>
    </div>
  );
}
