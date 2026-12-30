import { formatStudentName } from "../utils";
import React, { useMemo, useState, useEffect, useRef, useCallback } from 'react';
import { Student, AttendanceScanLog, Section } from '../types';
import { Filter, Calendar as CalendarIcon, QrCode, X, CheckCircle, AlertCircle, AlertTriangle, Clock, LogIn, LogOut } from 'lucide-react';
import { Scanner } from '@yudiel/react-qr-scanner';
import { AttendanceScanReport } from './AttendanceScanReport';

interface DailyAttendanceTrackerProps {
  students: Student[];
  calendar: any[];
  onUpdateAttendance: (studentId: string, month: string, day: number, present: boolean) => void;
  onMarkAllPresent: (studentId: string, month: string) => void;
  schoolYear?: string;
  userId?: string;
  section?: Section;
  sections?: Section[];
  scanLogs?: AttendanceScanLog[];
  onAddScanLog?: (log: Omit<AttendanceScanLog, 'id'>) => Promise<void> | void;
  onDeleteScanLog?: (logId: string) => Promise<void> | void;
  onClearScanLogs?: (logIds?: string[]) => Promise<void> | void;
  currentUserEmail?: string;
  schoolName?: string;
  schoolId?: string;
  division?: string;
  region?: string;
  onScanID?: () => void;
}

const MONTHS = ["June", "July", "August", "September", "October", "November", "December", "January", "February", "March", "April", "May"];

// Simple placeholder for Philippine holidays (static ones)
const PHILIPPINE_HOLIDAYS: Record<string, string> = {
  '01-01': 'New Year',
  '04-09': 'Araw ng Kagitingan',
  '05-01': 'Labor Day',
  '06-12': 'Independence Day',
  '08-21': 'Ninoy Aquino Day',
  '11-01': 'All Saints Day',
  '11-30': 'Bonifacio Day',
  '12-25': 'Christmas Day',
  '12-30': 'Rizal Day',
};

const monthIndices: { [key: string]: number } = {
  'January': 0, 'February': 1, 'March': 2, 'April': 3, 'May': 4, 'June': 5,
  'July': 6, 'August': 7, 'September': 8, 'October': 9, 'November': 10, 'December': 11
};

export const DailyAttendanceTracker: React.FC<DailyAttendanceTrackerProps> = ({ 
  students, 
  calendar, 
  onUpdateAttendance, 
  onMarkAllPresent, 
  schoolYear, 
  userId,
  section,
  sections = [],
  scanLogs = [],
  onAddScanLog,
  onDeleteScanLog,
  onClearScanLogs,
  currentUserEmail,
  schoolName,
  schoolId,
  division,
  region,
  onScanID
}) => {
  const [viewMode, setViewMode] = useState<'grid' | 'scan_report'>('grid');
  const [scanMode, setScanMode] = useState<'auto' | 'in' | 'out'>('auto');
  const [recentScan, setRecentScan] = useState<{ status: 'success' | 'error', message: string, student?: Student | null, scanType?: 'IN' | 'OUT' } | null>(null);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('environment');
  const [scannerError, setScannerError] = useState<string | null>(null);

  const scannerConstraints = useMemo(() => ({
    facingMode: facingMode
  }), [facingMode]);

  const scannerComponents = useMemo(() => ({
    audio: false,
    finder: true,
  }), []);

  const [selectedTerm, setSelectedTerm] = useState<string>(() => {
    if (userId) {
      return localStorage.getItem(`dailyAttendance_selectedTerm_${userId}`) || 'all';
    }
    return 'all';
  });
  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    if (userId) {
      return localStorage.getItem(`dailyAttendance_selectedMonth_${userId}`) || 'all';
    }
    return 'all';
  });

  useEffect(() => {
    if (userId) {
      localStorage.setItem(`dailyAttendance_selectedTerm_${userId}`, selectedTerm);
    }
  }, [selectedTerm, userId]);

  useEffect(() => {
    if (userId) {
      localStorage.setItem(`dailyAttendance_selectedMonth_${userId}`, selectedMonth);
    }
  }, [selectedMonth, userId]);

  const monthIndices: { [key: string]: number } = {
    'January': 0, 'February': 1, 'March': 2, 'April': 3, 'May': 4, 'June': 5,
    'July': 6, 'August': 7, 'September': 8, 'October': 9, 'November': 10, 'December': 11
  };

  const monthOrder = ["June", "July", "August", "September", "October", "November", "December", "January", "February", "March", "April", "May"];

  const filteredCalendar = useMemo(() => {
    if (!calendar || calendar.length === 0) return [];
    if (!schoolYear) return calendar;
    const filtered = calendar.filter(c => c.schoolYear === schoolYear);
    
    // Sort by month order
    return filtered.sort((a, b) => monthOrder.indexOf(a.month as string) - monthOrder.indexOf(b.month as string));
  }, [calendar, schoolYear]);

  const hasCalendarMatch = useMemo(() => {
    if (!filteredCalendar || filteredCalendar.length === 0) return false;
    return true;
  }, [filteredCalendar]);

  const calendarMap = useMemo(() => {
    const map: { [key: string]: { schoolDays: number, year: number, term: string, month: string, openingDate: number, closingDate: number, validDays: number[], localHolidays: number[] } } = {};
    filteredCalendar.forEach(c => {
      const term = (c.term || '1').toString();
      const month = c.month as string;
      const key = `${month}_${term}`;
      const year = parseInt(c.year);
      const openingDate = parseInt(c.openingDate || '1');
      const closingDate = parseInt(c.closingDate || '31');
      const localHolidays = c.localHolidays || [];
      const daysInMonth = new Date(year, (monthIndices[month] || 0) + 1, 0).getDate();

      // Collect all possible school days for the month
      const allSchoolDays: number[] = [];
      for (let d = 1; d <= daysInMonth; d++) {
        const date = new Date(year, monthIndices[month], d);
        const dayOfWeek = date.getDay();
        const dateStr = `${(monthIndices[month] + 1).toString().padStart(2, '0')}-${d.toString().padStart(2, '0')}`;
        const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
        const isHoliday = !!PHILIPPINE_HOLIDAYS[dateStr];
        if (!isWeekend && !isHoliday) {
          allSchoolDays.push(d);
        }
      }

      const hasManualCoverage = openingDate !== 1 || (closingDate !== 31 && closingDate !== daysInMonth);
      let validDays: number[] = [];

      if (hasManualCoverage) {
        validDays = allSchoolDays.filter(d => d >= openingDate && d <= closingDate);
      } else {
        // Dynamic split
        const allEntriesForMonth = filteredCalendar.filter(entry => entry.month === month)
          .sort((a, b) => (parseInt(a.term) || 1) - (parseInt(b.term) || 1));
        
        const currentTermNum = parseInt(term);
        let startIndex = 0;
        for (const entry of allEntriesForMonth) {
          if ((parseInt(entry.term) || 1) < currentTermNum) {
            startIndex += parseInt(entry.days) || 0;
          } else {
            break;
          }
        }
        const daysToTake = parseInt(c.days) || allSchoolDays.length;
        validDays = allSchoolDays.slice(startIndex, startIndex + daysToTake);
      }

      map[key] = { 
        schoolDays: c.days, 
        year, 
        term, 
        month,
        openingDate,
        closingDate,
        validDays,
        localHolidays
      };
    });
    return map;
  }, [filteredCalendar]);

  const monthsByTerm = useMemo(() => {
    const terms: Record<string, string[]> = {};
    if (filteredCalendar.length === 0) {
      MONTHS.forEach((m, idx) => {
        let term = '1';
        if (idx >= 8) term = '3';
        else if (idx >= 4) term = '2';
        
        if (!terms[term]) terms[term] = [];
        terms[term].push(m);
      });
    } else {
      // Use the actual calendar entries to group months by term, appearing as many times as they are in the calendar
      filteredCalendar.forEach(c => {
        const term = (c.term || '1').toString();
        if (!terms[term]) terms[term] = [];
        terms[term].push(c.month as string);
      });
    }

    // Sort terms numeric
    const sortedTerms = Object.keys(terms).sort((a, b) => parseInt(a) - parseInt(b));

    // Sort months within terms based on the monthOrder
    sortedTerms.forEach(t => {
      terms[t].sort((a, b) => monthOrder.indexOf(a) - monthOrder.indexOf(b));
    });

    // Apply filters
    const finalTerms: Record<string, string[]> = {};
    sortedTerms.forEach(term => {
      if (selectedTerm !== 'all' && term !== selectedTerm) return;
      
      const filteredMonths = terms[term].filter(month => {
        return selectedMonth === 'all' || month === selectedMonth;
      });
      
      if (filteredMonths.length > 0) {
        finalTerms[term] = filteredMonths;
      }
    });

    return finalTerms;
  }, [filteredCalendar, selectedTerm, selectedMonth]);

  const availableTerms = useMemo(() => {
    const terms = new Set<string>();
    if (filteredCalendar.length === 0) {
      return ['1', '2', '3', '4'];
    }
    filteredCalendar.forEach(c => terms.add((c.term || '1').toString()));
    return Array.from(terms).sort();
  }, [filteredCalendar]);

  const availableMonths = useMemo(() => {
    const months = new Set<string>();
    if (filteredCalendar.length === 0) {
        return MONTHS;
    }
    filteredCalendar.forEach(c => months.add(c.month as string));
    return Array.from(months).sort((a, b) => monthOrder.indexOf(a) - monthOrder.indexOf(b));
  }, [filteredCalendar]);

  const getDaysInMonth = (year: number, month: string) => {
    const index = monthIndices[month];
    if (index === undefined) return 31;
    // Next month's 0th day is the last day of this month
    return new Date(year, index + 1, 0).getDate();
  };

  const handleScan = (scannedLrn: string) => {
    if (!scannedLrn) return;
    
    // Find student by LRN
    const student = students.find(s => s.lrn === scannedLrn);
    if (!student) {
      setRecentScan({ status: 'error', message: `LRN ${scannedLrn} not found in this section.`, student: null });
      setTimeout(() => setRecentScan(null), 3500);
      return;
    }

    // Get current date and formatted strings
    const today = new Date();
    const currentYear = today.getFullYear();
    const currentMonthStr = MONTHS[today.getMonth()];
    const currentDay = today.getDate();

    const monthStr = String(today.getMonth() + 1).padStart(2, '0');
    const dayStr = String(today.getDate()).padStart(2, '0');
    const scanDate = `${currentYear}-${monthStr}-${dayStr}`;
    
    const scanTime = today.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });

    // Find the term key for the current month/year
    let termKeyToUpdate: string | null = null;
    for (const key of Object.keys(calendarMap)) {
      const data = calendarMap[key];
      if (data.year === currentYear && data.month === currentMonthStr) {
        // Double check if day is within valid days
        if (data.validDays.includes(currentDay)) {
          termKeyToUpdate = key;
          break;
        }
      }
    }

    if (!termKeyToUpdate) {
      setRecentScan({ status: 'error', message: `Today (${currentMonthStr} ${currentDay}) is not a valid school day in the calendar.`, student });
      setTimeout(() => setRecentScan(null), 3500);
      return;
    }

    // Check if day is disabled for student
    const isDisabled = isDayDisabledForStudent(student, currentYear, currentMonthStr, currentDay);
    if (isDisabled) {
      setRecentScan({ status: 'error', message: `${formatStudentName(student)} is inactive or not enrolled today.`, student });
      setTimeout(() => setRecentScan(null), 3500);
      return;
    }

    // Determine scanType (IN vs OUT)
    let scanType: 'IN' | 'OUT' = 'IN';
    if (scanMode === 'in') {
      scanType = 'IN';
    } else if (scanMode === 'out') {
      scanType = 'OUT';
    } else {
      // Auto-detect mode: inspect student's today scan logs
      const studentTodayLogs = scanLogs
        .filter(l => l.scanDate === scanDate && (l.studentId === student.id || l.lrn === student.lrn))
        .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

      if (studentTodayLogs.length > 0) {
        const lastLog = studentTodayLogs[studentTodayLogs.length - 1];
        if (lastLog.scanType === 'IN') {
          scanType = 'OUT';
        } else {
          scanType = 'IN';
        }
      } else {
        scanType = 'IN';
      }
    }

    // Mark present
    onUpdateAttendance(student.id, termKeyToUpdate, currentDay, true);

    // Record scan log
    if (onAddScanLog) {
      onAddScanLog({
        studentId: student.id,
        studentName: formatStudentName(student),
        lrn: student.lrn || '',
        sectionId: section?.id || student.sectionId || '',
        sectionName: section?.name || student.sectionName || 'Section',
        gradeLevel: section?.gradeLevel || student.gradeLevel || 0,
        schoolId: section?.schoolId || schoolId || '',
        schoolYear: schoolYear || section?.schoolYear || '',
        scanDate,
        scanTime,
        scanType,
        timestamp: today.toISOString(),
        scannedBy: currentUserEmail || 'ID Scanner',
        status: 'On Time'
      });
    }

    setRecentScan({ 
      status: 'success', 
      message: `${formatStudentName(student)} logged TIME ${scanType} at ${scanTime}.`, 
      student,
      scanType
    });
    setTimeout(() => setRecentScan(null), 3500);
  };

  const trackerScanRef = useRef(handleScan);
  useEffect(() => {
    trackerScanRef.current = handleScan;
  }, [handleScan]);

  const handleScannerError = useCallback((err: any) => {
    const errName = (err && typeof err === 'object' ? (err.name || err.kind || '') : '') as string;
    const errMsgStr = (
      typeof err === 'string'
        ? err
        : (err && typeof err === 'object' ? String(err.message || '') : '')
    ).toLowerCase();

    if (
      errName === 'AbortError' ||
      errMsgStr.includes('the operation was aborted') ||
      errMsgStr.includes('play() request was interrupted') ||
      errMsgStr.includes('interrupted by a call to pause')
    ) {
      return;
    }

    console.warn("Scanner Error:", err?.message || err);
    let errMsg = "Unable to access camera.";
    
    if (err && typeof err === 'object') {
      const isPermissionDenied = 
        errName === 'NotAllowedError' || 
        errName === 'PermissionDeniedError' || 
        errName === 'permission-denied' ||
        errMsgStr.includes('not allowed') || 
        errMsgStr.includes('permission') || 
        errMsgStr.includes('denied') || 
        errMsgStr.includes('current context');
        
      if (isPermissionDenied) {
        errMsg = "Camera permission denied or blocked. If you are using this app inside the preview frame, please click 'Open in New Tab' at the top-right of the preview to allow camera access.";
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError' || errName === 'no-camera' || errMsgStr.includes('notfound') || errMsgStr.includes('no camera')) {
        errMsg = "No camera device found.";
      } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        errMsg = "Camera is busy or used by another app/tab. Close it and try again.";
      } else if (errName === 'OverconstrainedError' || errName === 'overconstrained') {
        errMsg = "Selected camera type is not available. Please try switching cameras.";
      } else if (err.message) {
        errMsg = err.message;
      }
    } else if (typeof err === 'string') {
      if (errMsgStr.includes('not allowed') || errMsgStr.includes('permission') || errMsgStr.includes('denied') || errMsgStr.includes('current context')) {
        errMsg = "Camera permission denied or blocked. If you are using this app inside the preview frame, please click 'Open in New Tab' at the top-right of the preview to allow camera access.";
      } else {
        errMsg = err;
      }
    }
    
    setScannerError(errMsg);
  }, []);

  const handleScannerScan = useCallback((result: any[]) => {
    if (result && result.length > 0) {
      trackerScanRef.current(result[0].rawValue);
    }
  }, []);

  const getDateInfo = (year: number, month: string, day: number, termKey: string) => {
    const monthIndex = monthIndices[month];
    const date = new Date(year, monthIndex, day);
    const dayOfWeek = date.getDay(); // 0 = Sun, 6 = Sat
    const dateStr = `${(monthIndex + 1).toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
    
    // Check if day falls within the term's coverage for this month
    const calendarData = calendarMap[termKey];

    const isLocalHoliday = calendarData?.localHolidays?.includes(day);
    const isHoliday = !!PHILIPPINE_HOLIDAYS[dateStr] || isLocalHoliday;
    const holidayName = isLocalHoliday ? 'Special Non-Working Holiday' : (PHILIPPINE_HOLIDAYS[dateStr] || '');
    
    let isOutsideCoverage = false;
    
    if (calendarData) {
      if (!calendarData.validDays.includes(day)) {
        isOutsideCoverage = true;
      }
    } else {
      // Fallback for missing calendar data
      const isFirstMonth = filteredCalendar.length > 0 && month === filteredCalendar[0].month;
      const openingDate = isFirstMonth ? parseInt(filteredCalendar[0].openingDate || '1') : 1;
      if (isFirstMonth && day < openingDate) {
        isOutsideCoverage = true;
      }
    }

    return {
      dayOfWeek: ['S', 'M', 'T', 'W', 'T', 'F', 'S'][dayOfWeek],
      disabled: isWeekend || isHoliday || isOutsideCoverage,
      isWeekend,
      isHoliday,
      holidayName
    };
  };

  const isDayDisabledForStudent = (student: Student, year: number, month: string, day: number) => {
    // Check Date of First Attendance
    if (student.dateOfFirstAttendance) {
      const [fYear, fMonth, fDay] = student.dateOfFirstAttendance.split('-').map(Number);
      const currentMonthIdx = monthIndices[month];
      
      if (year < fYear) return true;
      if (year === fYear) {
        if (currentMonthIdx < (fMonth - 1)) return true;
        if (currentMonthIdx === (fMonth - 1) && day < fDay) return true;
      }
    }

    // Check Transferred Out / Dropped Out
    if (student.status === 'Dropped Out' || student.status === 'Transferred Out') {
      if (student.dropoutDate) {
        const [dYear, dMonth, dDay] = student.dropoutDate.split('-').map(Number);
        const currentMonthIdx = monthIndices[month];
        
        if (year > dYear) return true;
        if (year === dYear) {
          if (currentMonthIdx > (dMonth - 1)) return true;
          if (currentMonthIdx === (dMonth - 1) && day >= dDay) return true;
        }
      }
    }

    return false;
  };

  const sortedStudents = useMemo(() => {
    const male = students
      .filter(s => s.sex?.toLowerCase() === 'male')
      .sort((a, b) => a.name.localeCompare(b.name));
    const female = students
      .filter(s => s.sex?.toLowerCase() === 'female')
      .sort((a, b) => a.name.localeCompare(b.name));
    return { male, female };
  }, [students]);

  const isStudentVisibleInMonth = (student: Student, month: string, year: number) => {
    // Check Date of First Attendance
    if (student.dateOfFirstAttendance) {
      const parts = student.dateOfFirstAttendance.split('-');
      if (parts.length === 3) {
        const foaYear = parseInt(parts[0]);
        const foaMonth = parseInt(parts[1]) - 1;
        const currentMonthIdx = monthIndices[month];
        if (foaYear > year || (foaYear === year && foaMonth > currentMonthIdx)) {
          return false;
        }
      }
    }

    // Check Transferred Out / Dropped Out
    if (student.status === 'Dropped Out' || student.status === 'Transferred Out') {
      if (student.dropoutDate) {
        const parts = student.dropoutDate.split('-');
        if (parts.length === 3) {
          const dropYear = parseInt(parts[0]);
          const dropMonth = parseInt(parts[1]) - 1;
          const currentMonthIdx = monthIndices[month];
          // Visible only if current month is BEFORE or EQUAL to drop month
          if (year > dropYear || (year === dropYear && currentMonthIdx > dropMonth)) {
            return false;
          }
        }
      }
    }

    return true;
  };

  if (!hasCalendarMatch && schoolYear) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200/90 bg-white px-6 py-14 text-center dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-lg border border-rose-200/80 bg-rose-50 text-rose-600 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-400">
          <CalendarIcon size={22} />
        </div>
        <h3 className="text-base font-semibold text-slate-900 dark:text-white">No Matching Calendar</h3>
        <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          The Daily Attendance Tracker cannot be displayed because there is no school calendar configured for <span className="font-semibold text-slate-800 dark:text-slate-200">SY {schoolYear}</span>.
        </p>
        <p className="mt-3 text-xs text-slate-400 dark:text-slate-500">Please contact your administrator.</p>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900">
      {/* Toolbar Header */}
      <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800 md:flex-row md:items-center md:justify-between print:hidden">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          {/* View Mode Toggle */}
          <div className="flex w-fit shrink-0 items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition ${
                viewMode === 'grid'
                  ? 'bg-white text-indigo-700 shadow-xs dark:bg-slate-900 dark:text-indigo-400'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <CalendarIcon size={13} />
              <span>Daily Matrix Grid</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('scan_report')}
              className={`flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition ${
                viewMode === 'scan_report'
                  ? 'bg-white text-indigo-700 shadow-xs dark:bg-slate-900 dark:text-indigo-400'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Clock size={13} />
              <span>ID Scan Logs</span>
            </button>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
            {sortedStudents.male.length} male · {sortedStudents.female.length} female
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            if (onScanID) onScanID();
          }}
          className="inline-flex h-9 w-fit shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-indigo-600 px-3.5 text-xs font-medium text-white transition hover:bg-indigo-700"
        >
          <QrCode size={14} />
          Scan QR ID
        </button>
      </div>

      {viewMode === 'scan_report' ? (
        <div className="p-5">
          <AttendanceScanReport
            logs={scanLogs}
            sections={sections.length > 0 ? sections : section ? [section] : []}
            students={students}
            selectedSectionId={section?.id}
            onDeleteLog={onDeleteScanLog}
            onClearLogs={onClearScanLogs}
            currentUserEmail={currentUserEmail}
            schoolName={schoolName}
            schoolId={schoolId}
            division={division}
            region={region}
          />
        </div>
      ) : (
        <>
          {/* Filter Bar */}
          <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50/60 px-5 py-3 dark:border-slate-800 dark:bg-slate-800/40 sm:flex-row sm:items-center sm:justify-between print:hidden">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <select
                  value={selectedTerm}
                  onChange={(e) => setSelectedTerm(e.target.value)}
                  className="h-9 cursor-pointer appearance-none rounded-lg border border-slate-200 bg-white pl-3 pr-8 text-xs font-medium text-slate-700 outline-none transition hover:border-slate-300 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <option value="all">All Terms</option>
                  {availableTerms.map((term, idx) => (
                    <option key={`${term}-${idx}`} value={term}>Term {term}</option>
                  ))}
                </select>
                <Filter size={12} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              </div>

              <div className="relative">
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="h-9 cursor-pointer appearance-none rounded-lg border border-slate-200 bg-white pl-3 pr-8 text-xs font-medium text-slate-700 outline-none transition hover:border-slate-300 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <option value="all">All Months</option>
                  {availableMonths.map((month, idx) => (
                    <option key={`${month}-${idx}`} value={month}>{month}</option>
                  ))}
                </select>
                <CalendarIcon size={12} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              </div>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400">
              Check the box to mark a learner present. Weekends and holidays are shaded.
            </p>
          </div>

          <div className="relative max-h-[650px] overflow-auto custom-scrollbar">
            <table className="w-full border-collapse text-[11px] text-slate-800 dark:text-slate-100">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
                  <th className="sticky left-0 top-0 z-30 min-w-[140px] border-r border-slate-200 bg-slate-50 px-3 py-2.5 text-left text-xs font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    Month
                  </th>
                  {[...Array(31)].map((_, i) => (
                    <th
                      key={`day-hdr-${i}`}
                      className="sticky top-0 z-20 min-w-[26px] border-r border-slate-200 bg-slate-50 px-1 py-2 text-center text-[11px] font-medium text-slate-600 tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    >
                      {i + 1}
                    </th>
                  ))}
                  <th className="sticky top-0 z-20 min-w-[48px] bg-slate-100 px-2 py-2 text-center text-[11px] font-semibold text-slate-900 dark:bg-slate-700 dark:text-white">
                    Total
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {/* Males */}
                {sortedStudents.male.length > 0 && (
                  <tr className="bg-blue-50/90 dark:bg-blue-950/50">
                    <td colSpan={33} className="border-y border-blue-200/80 px-3 py-2 text-xs font-semibold text-blue-800 dark:border-blue-900 dark:text-blue-300">
                      Male Learners ({sortedStudents.male.length})
                    </td>
                  </tr>
                )}
                {sortedStudents.male.map((student, sIdx) => {
                  const hasVisibleMonths = Object.keys(monthsByTerm).some(term => {
                    return monthsByTerm[term].some(month => {
                      const key = `${month}_${term}`;
                      const calendarData = calendarMap[key];
                      const year = calendarData?.year || new Date().getFullYear();
                      return isStudentVisibleInMonth(student, month, year);
                    });
                  });

                  if (!hasVisibleMonths) return null;

                  return (
                    <React.Fragment key={`m-${student.id}-${sIdx}`}>
                      <tr className="bg-slate-100/90 dark:bg-slate-800/80">
                        <td colSpan={33} className="sticky left-0 z-10 border-y border-slate-200 bg-slate-100/95 px-3 py-2 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white">
                          <span>{formatStudentName(student)}</span>
                          {student.status === 'Dropped Out' && (
                            <span className="ml-2 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                              · Dropped Out {student.dropoutDate || ''}{student.dropoutReason ? ` (${student.dropoutReason})` : ''}
                            </span>
                          )}
                          {student.status === 'Transferred Out' && (
                            <span className="ml-2 text-[11px] font-medium text-rose-700 dark:text-rose-400">
                              · Transferred Out {student.dropoutDate || ''}{student.dropoutReason ? ` (${student.dropoutReason})` : ''}
                            </span>
                          )}
                        </td>
                      </tr>
                      {Object.keys(monthsByTerm).sort().map(term => {
                        const termMonths = monthsByTerm[term].filter(month => {
                          const key = `${month}_${term}`;
                          const calendarData = calendarMap[key];
                          const year = calendarData?.year || new Date().getFullYear();
                          return isStudentVisibleInMonth(student, month, year);
                        });

                        if (termMonths.length === 0) return null;

                        return (
                          <React.Fragment key={`m-${student.id}-${sIdx}-${term}`}>
                            <tr className="bg-slate-50/70 dark:bg-slate-900/60">
                              <td colSpan={33} className="sticky left-0 z-10 px-3 py-1 text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
                                Term {term}
                              </td>
                            </tr>
                            {termMonths.map((month, mIdx) => {
                              const key = `${month}_${term}`;
                              const calendarData = calendarMap[key];
                              const year = calendarData?.year || new Date().getFullYear();
                              const daysInMonth = getDaysInMonth(year, month);
                              const studentMonthlyAttendance = student.dailyAttendance?.[key] || student.dailyAttendance?.[month] || {};

                              const isDropoutMonth = student.dropoutDate && (() => {
                                const parts = student.dropoutDate.split('-');
                                if (parts.length === 3) {
                                  const dYear = parseInt(parts[0]);
                                  const dMonth = parseInt(parts[1]) - 1;
                                  return year === dYear && monthIndices[month] === dMonth;
                                }
                                return false;
                              })();

                              let presentCount = 0;
                              [...Array(daysInMonth)].forEach((_, i) => {
                                if (studentMonthlyAttendance[i + 1]) presentCount++;
                              });

                              return (
                                <tr key={`m-${student.id}-${sIdx}-${key}-${mIdx}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                                  <td className="sticky left-0 z-10 flex min-w-[140px] items-center justify-between border-r border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100">
                                    <div className="flex flex-col">
                                      <span className="text-[10px] text-slate-400 dark:text-slate-500">Term {term}</span>
                                      <div className="flex items-center gap-1.5">
                                        <span>{month}</span>
                                        {isDropoutMonth && student.status === 'Dropped Out' && (
                                          <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400" title={student.dropoutReason ? `Reason: ${student.dropoutReason}` : 'Dropped'}>
                                            DRP
                                          </span>
                                        )}
                                        {isDropoutMonth && student.status === 'Transferred Out' && (
                                          <span className="text-[10px] font-semibold text-rose-600 dark:text-rose-400" title={student.dropoutReason ? `Reason: ${student.dropoutReason}` : 'Transferred'}>
                                            T/O
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => onMarkAllPresent(student.id, key)}
                                      className="ml-2 cursor-pointer rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-700 transition hover:bg-indigo-600 hover:text-white dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-600 dark:hover:text-white"
                                    >
                                      Fill
                                    </button>
                                  </td>
                                  {[...Array(31)].map((_, i) => {
                                    const day = i + 1;
                                    if (day > daysInMonth) return <td key={`empty-${day}`} className="border-r border-slate-100 bg-slate-50/70 p-1 dark:border-slate-800 dark:bg-slate-950/50"></td>;

                                    const dateInfo = getDateInfo(year, month, day, key);
                                    const studentSpecificDisabled = isDayDisabledForStudent(student, year, month, day);
                                    const finalDisabled = dateInfo.disabled || studentSpecificDisabled;

                                    return (
                                      <td
                                        key={`d-${day}`}
                                        className={`border-r border-slate-100 p-1 text-center dark:border-slate-800 ${
                                          dateInfo.isWeekend
                                            ? 'bg-rose-50/70 dark:bg-rose-950/25'
                                            : dateInfo.isHoliday
                                            ? 'bg-amber-50/80 dark:bg-amber-950/25'
                                            : studentSpecificDisabled
                                            ? 'bg-slate-100/80 dark:bg-slate-800/50'
                                            : ''
                                        }`}
                                        title={dateInfo.isHoliday && dateInfo.holidayName ? `Holiday: ${dateInfo.holidayName}` : studentSpecificDisabled ? 'Student Inactive' : ''}
                                      >
                                        <input
                                          type="checkbox"
                                          checked={!!studentMonthlyAttendance[day]}
                                          onChange={finalDisabled ? undefined : () => onUpdateAttendance(student.id, key, day, !studentMonthlyAttendance[day])}
                                          disabled={finalDisabled}
                                          className={`cursor-pointer ${finalDisabled ? 'cursor-not-allowed opacity-20' : 'accent-indigo-600'}`}
                                          title={dateInfo.isWeekend ? 'Weekend' : dateInfo.isHoliday && dateInfo.holidayName ? `Holiday: ${dateInfo.holidayName}` : studentSpecificDisabled ? 'Student Inactive' : ''}
                                        />
                                      </td>
                                    );
                                  })}
                                  <td className="px-2 py-1.5 text-center font-semibold text-slate-900 tabular-nums dark:text-white">
                                    {presentCount}
                                  </td>
                                </tr>
                              );
                            })}
                          </React.Fragment>
                        );
                      })}
                    </React.Fragment>
                  );
                })}

                {/* Females */}
                {sortedStudents.female.length > 0 && (
                  <tr className="bg-rose-50/90 dark:bg-rose-950/40">
                    <td colSpan={33} className="border-y border-rose-200/80 px-3 py-2 text-xs font-semibold text-rose-800 dark:border-rose-900 dark:text-rose-300">
                      Female Learners ({sortedStudents.female.length})
                    </td>
                  </tr>
                )}
                {sortedStudents.female.map((student, sIdx) => {
                  const hasVisibleMonths = Object.keys(monthsByTerm).some(term => {
                    return monthsByTerm[term].some(month => {
                      const key = `${month}_${term}`;
                      const calendarData = calendarMap[key];
                      const year = calendarData?.year || new Date().getFullYear();
                      return isStudentVisibleInMonth(student, month, year);
                    });
                  });

                  if (!hasVisibleMonths) return null;

                  return (
                    <React.Fragment key={`f-${student.id}-${sIdx}`}>
                      <tr className="bg-slate-100/90 dark:bg-slate-800/80">
                        <td colSpan={33} className="sticky left-0 z-10 border-y border-slate-200 bg-slate-100/95 px-3 py-2 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white">
                          <span>{formatStudentName(student)}</span>
                          {student.status === 'Dropped Out' && (
                            <span className="ml-2 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                              · Dropped Out {student.dropoutDate || ''}{student.dropoutReason ? ` (${student.dropoutReason})` : ''}
                            </span>
                          )}
                          {student.status === 'Transferred Out' && (
                            <span className="ml-2 text-[11px] font-medium text-rose-700 dark:text-rose-400">
                              · Transferred Out {student.dropoutDate || ''}{student.dropoutReason ? ` (${student.dropoutReason})` : ''}
                            </span>
                          )}
                        </td>
                      </tr>
                      {Object.keys(monthsByTerm).sort().map(term => {
                        const termMonths = monthsByTerm[term].filter(month => {
                          const key = `${month}_${term}`;
                          const calendarData = calendarMap[key];
                          const year = calendarData?.year || new Date().getFullYear();
                          return isStudentVisibleInMonth(student, month, year);
                        });

                        if (termMonths.length === 0) return null;

                        return (
                          <React.Fragment key={`f-${student.id}-${sIdx}-${term}`}>
                            <tr className="bg-slate-50/70 dark:bg-slate-900/60">
                              <td colSpan={33} className="sticky left-0 z-10 px-3 py-1 text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
                                Term {term}
                              </td>
                            </tr>
                            {termMonths.map((month, mIdx) => {
                              const key = `${month}_${term}`;
                              const calendarData = calendarMap[key];
                              const year = calendarData?.year || new Date().getFullYear();
                              const daysInMonth = getDaysInMonth(year, month);
                              const studentMonthlyAttendance = student.dailyAttendance?.[key] || student.dailyAttendance?.[month] || {};

                              const isDropoutMonth = student.dropoutDate && (() => {
                                const parts = student.dropoutDate.split('-');
                                if (parts.length === 3) {
                                  const dYear = parseInt(parts[0]);
                                  const dMonth = parseInt(parts[1]) - 1;
                                  return year === dYear && monthIndices[month] === dMonth;
                                }
                                return false;
                              })();

                              let presentCount = 0;
                              [...Array(daysInMonth)].forEach((_, i) => {
                                if (studentMonthlyAttendance[i + 1]) presentCount++;
                              });

                              return (
                                <tr key={`f-${student.id}-${sIdx}-${key}-${mIdx}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                                  <td className="sticky left-0 z-10 flex min-w-[140px] items-center justify-between border-r border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100">
                                    <div className="flex flex-col">
                                      <span className="text-[10px] text-slate-400 dark:text-slate-500">Term {term}</span>
                                      <div className="flex items-center gap-1.5">
                                        <span>{month}</span>
                                        {isDropoutMonth && student.status === 'Dropped Out' && (
                                          <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400" title={student.dropoutReason ? `Reason: ${student.dropoutReason}` : 'Dropped'}>
                                            DRP
                                          </span>
                                        )}
                                        {isDropoutMonth && student.status === 'Transferred Out' && (
                                          <span className="text-[10px] font-semibold text-rose-600 dark:text-rose-400" title={student.dropoutReason ? `Reason: ${student.dropoutReason}` : 'Transferred'}>
                                            T/O
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => onMarkAllPresent(student.id, key)}
                                      className="ml-2 cursor-pointer rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-700 transition hover:bg-indigo-600 hover:text-white dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-600 dark:hover:text-white"
                                    >
                                      Fill
                                    </button>
                                  </td>
                                  {[...Array(31)].map((_, i) => {
                                    const day = i + 1;
                                    if (day > daysInMonth) return <td key={`empty-${day}`} className="border-r border-slate-100 bg-slate-50/70 p-1 dark:border-slate-800 dark:bg-slate-950/50"></td>;

                                    const dateInfo = getDateInfo(year, month, day, key);
                                    const studentSpecificDisabled = isDayDisabledForStudent(student, year, month, day);
                                    const finalDisabled = dateInfo.disabled || studentSpecificDisabled;

                                    return (
                                      <td
                                        key={`d-${day}`}
                                        className={`border-r border-slate-100 p-1 text-center dark:border-slate-800 ${
                                          dateInfo.isWeekend
                                            ? 'bg-rose-50/70 dark:bg-rose-950/25'
                                            : dateInfo.isHoliday
                                            ? 'bg-amber-50/80 dark:bg-amber-950/25'
                                            : studentSpecificDisabled
                                            ? 'bg-slate-100/80 dark:bg-slate-800/50'
                                            : ''
                                        }`}
                                        title={dateInfo.isHoliday && dateInfo.holidayName ? `Holiday: ${dateInfo.holidayName}` : studentSpecificDisabled ? 'Student Inactive' : ''}
                                      >
                                        <input
                                          type="checkbox"
                                          checked={!!studentMonthlyAttendance[day]}
                                          onChange={finalDisabled ? undefined : () => onUpdateAttendance(student.id, key, day, !studentMonthlyAttendance[day])}
                                          disabled={finalDisabled}
                                          className={`cursor-pointer ${finalDisabled ? 'cursor-not-allowed opacity-20' : 'accent-indigo-600'}`}
                                          title={dateInfo.isWeekend ? 'Weekend' : dateInfo.isHoliday && dateInfo.holidayName ? `Holiday: ${dateInfo.holidayName}` : studentSpecificDisabled ? 'Student Inactive' : ''}
                                        />
                                      </td>
                                    );
                                  })}
                                  <td className="px-2 py-1.5 text-center font-semibold text-slate-900 tabular-nums dark:text-white">
                                    {presentCount}
                                  </td>
                                </tr>
                              );
                            })}
                          </React.Fragment>
                        );
                      })}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};
