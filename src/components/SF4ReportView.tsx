import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { db, safeGetDoc as getDoc, safeGetDocs as getDocs } from '../firebase';
import { collection, doc, limit, query, where } from 'firebase/firestore';
import { Section, Student, School } from '../types';
import { FileText, Download, Loader2, RefreshCw, X, Printer, AlertCircle } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import * as XLSX from 'xlsx-js-style';
import { printHTMLContent } from '../utils';

interface SF4ReportViewProps {
  schoolId: string;
  calendar: any[];
  globalSettings?: any;
  fallbackSections?: Section[];
}

interface MonthlySummary {
  sectionId: string;
  sectionName: string;
  gradeLevel: string;
  maleEnrolment: number;
  femaleEnrolment: number;
  // Attendance
  maleAvgAttendance: number;
  femaleAvgAttendance: number;
  maleAttendancePercentage: number;
  femaleAttendancePercentage: number;
  // NLPA (Dropped Out) 
  maleDroppedPrev: number;
  femaleDroppedPrev: number;
  maleDroppedMonth: number;
  femaleDroppedMonth: number;
  // Transferred Out
  maleTransOutPrev: number;
  femaleTransOutPrev: number;
  maleTransOutMonth: number;
  femaleTransOutMonth: number;
  // Transferred In
  maleTransInPrev: number;
  femaleTransInPrev: number;
  maleTransInMonth: number;
  femaleTransInMonth: number;
  // Late Enrollees
  maleLatePrev: number;
  femaleLatePrev: number;
  maleLateMonth: number;
  femaleLateMonth: number;
}

const toIsoDateString = (value: any): string | null => {
  if (!value) return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const match = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (match) {
      return `${match[1]}-${String(Number(match[2])).padStart(2, '0')}-${String(Number(match[3])).padStart(2, '0')}`;
    }
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
    }
    return null;
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  }
  if (typeof value?.toDate === 'function') {
    try {
      return toIsoDateString(value.toDate());
    } catch {
      return null;
    }
  }
  if (typeof value?.seconds === 'number') {
    return toIsoDateString(new Date(value.seconds * 1000));
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return toIsoDateString(new Date(value));
  }
  return null;
};

const parseYearMonth = (value: any): { year: number; monthIndex: number } | null => {
  const iso = toIsoDateString(value);
  if (!iso) return null;
  const parts = iso.split('-');
  if (parts.length < 2) return null;
  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) return null;
  return { year, monthIndex: month - 1 };
};

const formatShortDate = (value: any): string => {
  const iso = toIsoDateString(value);
  if (!iso) return 'Unknown Date';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  if (Number.isNaN(dt.getTime())) return 'Unknown Date';
  return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

const normalizeSchoolYear = (value: any): string => {
  return String(value ?? '')
    .trim()
    .replace(/^s\.?y\.?\s*/i, '')
    .replace(/\s*[-–—]\s*/g, '-')
    .replace(/\s+/g, ' ');
};

const normalizeMonthName = (value: any): string | null => {
  const raw = String(value ?? '').trim().toLowerCase();
  if (!raw) return null;
  const map: Record<string, string> = {
    jan: 'January', january: 'January', '1': 'January', '01': 'January',
    feb: 'February', february: 'February', '2': 'February', '02': 'February',
    mar: 'March', march: 'March', '3': 'March', '03': 'March',
    apr: 'April', april: 'April', '4': 'April', '04': 'April',
    may: 'May', '5': 'May', '05': 'May',
    jun: 'June', june: 'June', '6': 'June', '06': 'June',
    jul: 'July', july: 'July', '7': 'July', '07': 'July',
    aug: 'August', august: 'August', '8': 'August', '08': 'August',
    sep: 'September', sept: 'September', september: 'September', '9': 'September', '09': 'September',
    oct: 'October', october: 'October', '10': 'October',
    nov: 'November', november: 'November', '11': 'November',
    dec: 'December', december: 'December', '12': 'December',
  };
  return map[raw] || null;
};

const normalizeSex = (value: any): 'male' | 'female' | null => {
  const s = String(value ?? '').trim().toLowerCase();
  if (s === 'male' || s === 'm' || s === 'boy') return 'male';
  if (s === 'female' || s === 'f' || s === 'girl') return 'female';
  return null;
};

const getStudentStatus = (s: any): 'dropped' | 'transOut' | 'active' => {
  const st = String(s?.status ?? '').trim().toLowerCase();
  if (st === 'dropped out' || st === 'dropped' || st === 'nlpa') return 'dropped';
  if (st === 'transferred out' || st === 'transfer out') return 'transOut';
  return 'active';
};

const getFirstAttendanceValue = (s: any): any =>
  s?.dateOfFirstAttendance || s?.transferInDate || s?.dateOfAdmission || null;

const getExitDateValue = (s: any): any =>
  s?.dropoutDate || s?.transferOutDate || s?.updatedAt || null;

const MONTH_ORDER = ["June", "July", "August", "September", "October", "November", "December", "January", "February", "March", "April", "May"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTH_INDICES: { [key: string]: number } = {
  'January': 0, 'February': 1, 'March': 2, 'April': 3, 'May': 4, 'June': 5,
  'July': 6, 'August': 7, 'September': 8, 'October': 9, 'November': 10, 'December': 11
};

export const SF4ReportView: React.FC<SF4ReportViewProps> = ({
  schoolId,
  calendar,
  globalSettings,
  fallbackSections,
}) => {
  const [sections, setSections] = useState<Section[]>([]);
  const [school, setSchool] = useState<School | null>(null);
  const [fetchedCalendar, setFetchedCalendar] = useState<any[]>([]);
  const [systemAdminName, setSystemAdminName] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [sectionStudents, setSectionStudents] = useState<{[sectionId: string]: Student[]}>({});
  const [selectedSchoolYear, setSelectedSchoolYear] = useState<string>('');
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<'dropped' | 'transOut' | 'transIn' | 'late' | null>(null);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);

  const normalizedSchoolId = String(schoolId ?? '').trim();
  const fallbackSectionsRef = useRef<Section[]>(Array.isArray(fallbackSections) ? fallbackSections : []);
  useEffect(() => {
    fallbackSectionsRef.current = Array.isArray(fallbackSections) ? fallbackSections : [];
  }, [fallbackSections]);

  // Merge calendar prop with direct school_calendar fetch (App.tsx uses orderBy('year') which skips docs without `year`).
  const safeCalendar = useMemo(() => {
    const propList = Array.isArray(calendar) ? calendar : [];
    const byId = new Map<string, any>();
    propList.forEach((entry, idx) => {
      if (!entry) return;
      const id = String(entry.id || `prop_${idx}_${entry.month}_${entry.schoolYear}_${entry.term}`);
      byId.set(id, entry);
    });
    fetchedCalendar.forEach((entry, idx) => {
      if (!entry) return;
      const id = String(entry.id || `fetch_${idx}_${entry.month}_${entry.schoolYear}_${entry.term}`);
      if (!byId.has(id)) byId.set(id, entry);
    });
    return Array.from(byId.values());
  }, [calendar, fetchedCalendar]);

  const loadReportData = useCallback(async () => {
    const safeFallback = fallbackSectionsRef.current;
    if (!normalizedSchoolId && safeFallback.length === 0) {
      setSchool(null);
      setSections([]);
      setSectionStudents({});
      setSystemAdminName('');
      setFetchError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setFetchError(null);
    try {
      let resolvedSchool: (School & { id?: string }) | null = null;

      // Fetch school info (non-fatal if restricted)
      if (normalizedSchoolId) {
        try {
          const schoolQ = query(collection(db, 'schools'), where('schoolId', '==', normalizedSchoolId));
          const schoolSnap = await getDocs(schoolQ);
          if (!schoolSnap.empty) {
            resolvedSchool = { id: schoolSnap.docs[0].id, ...(schoolSnap.docs[0].data() as School) };
          } else {
            // In case schoolId prop is the Firestore document ID instead of the schoolId field
            const byDoc = await getDoc(doc(db, 'schools', normalizedSchoolId));
            if (byDoc.exists()) {
              resolvedSchool = { id: byDoc.id, ...(byDoc.data() as School) };
            }
          }
          setSchool(resolvedSchool);
        } catch (schoolErr) {
          console.warn('Unable to load school metadata for SF4:', schoolErr);
          setSchool(null);
        }
      }

      // Fetch school_calendar directly without orderBy so entries lacking `year` are not silently dropped
      try {
        const calSnap = await getDocs(query(collection(db, 'school_calendar'), limit(200)));
        setFetchedCalendar(calSnap.docs.map(d => ({ id: d.id, ...d.data() })));
      } catch (calErr) {
        console.warn('Unable to load school_calendar fallback for SF4:', calErr);
      }

      // Resolve the System Admin's printed name from the users collection.
      try {
        const usersSnap = await getDocs(query(collection(db, 'users'), limit(500)));
        const users = usersSnap.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() } as any));
        const normalize = (value: unknown) => String(value ?? '').trim().toLowerCase().replace(/[\s_-]+/g, ' ');
        const admin = users.find(user => {
          const userSchool = String(user.schoolId ?? '').trim().toLowerCase();
          const matchesSchool = !normalizedSchoolId || !userSchool || userSchool === normalizedSchoolId.toLowerCase();
          if (!matchesSchool) return false;
          const roles = [user.role, user.userRole, user.accountType, user.position, ...(Array.isArray(user.roles) ? user.roles : [])]
            .map(normalize);
          return roles.some(role => role === 'system admin' || role === 'system administrator' || role.includes('system admin'));
        });
        const adminName = admin && (
          admin.fullName || admin.displayName || admin.name || admin.completeName || admin.username ||
          [admin.firstName || admin.firstname || admin.givenName, admin.middleName || admin.middlename, admin.lastName || admin.lastname || admin.surname]
            .filter(Boolean).join(' ')
        );
        setSystemAdminName(String(adminName || '').trim());
      } catch (adminLookupError) {
        console.warn('Unable to resolve System Admin name for SF4 signature:', adminLookupError);
        setSystemAdminName('');
      }

      // Fetch sections with multi-step tolerant matching (string -> numeric -> fallbackSections -> bounded client filter)
      const targetIds = new Set<string>();
      if (normalizedSchoolId) targetIds.add(normalizedSchoolId.toLowerCase());
      if (resolvedSchool?.schoolId) targetIds.add(String(resolvedSchool.schoolId).trim().toLowerCase());
      if (resolvedSchool?.id) targetIds.add(String(resolvedSchool.id).trim().toLowerCase());

      let fetchedSections: Section[] = [];

      if (normalizedSchoolId) {
        const sectionsQ = query(collection(db, 'sections'), where('schoolId', '==', normalizedSchoolId));
        const sectionsSnap = await getDocs(sectionsQ);
        fetchedSections = sectionsSnap.docs.map(d => ({ id: d.id, ...d.data() } as Section));

        // Check numeric schoolId if string query returned nothing
        if (fetchedSections.length === 0 && /^\d+$/.test(normalizedSchoolId)) {
          try {
            const numSnap = await getDocs(query(collection(db, 'sections'), where('schoolId', '==', Number(normalizedSchoolId))));
            fetchedSections = numSnap.docs.map(d => ({ id: d.id, ...d.data() } as Section));
          } catch {
            // ignore
          }
        }

        // Check resolved school's schoolId field if it differs from prop
        if (fetchedSections.length === 0 && resolvedSchool?.schoolId) {
          const altId = String(resolvedSchool.schoolId).trim();
          if (altId && altId !== normalizedSchoolId) {
            const altSnap = await getDocs(query(collection(db, 'sections'), where('schoolId', '==', altId)));
            fetchedSections = altSnap.docs.map(d => ({ id: d.id, ...d.data() } as Section));
          }
        }
      }

      // Fallback to already-loaded sections from App.tsx if Firestore exact query returned empty
      if (fetchedSections.length === 0 && safeFallback.length > 0) {
        const matchedFallback = targetIds.size > 0
          ? safeFallback.filter(sec => targetIds.has(String(sec?.schoolId ?? '').trim().toLowerCase()))
          : safeFallback;
        fetchedSections = matchedFallback.length > 0 ? matchedFallback : safeFallback;
      }

      // Final bounded client-side match for whitespace/casing mismatches in Firestore
      if (fetchedSections.length === 0) {
        try {
          const allSecSnap = await getDocs(query(collection(db, 'sections'), limit(300)));
          const allSecs = allSecSnap.docs.map(d => ({ id: d.id, ...d.data() } as Section));
          const matched = targetIds.size > 0
            ? allSecs.filter(sec => targetIds.has(String(sec?.schoolId ?? '').trim().toLowerCase()))
            : allSecs;
          fetchedSections = matched.length > 0 ? matched : (targetIds.size === 0 ? allSecs : []);
        } catch (fallbackErr) {
          console.warn('Unable to run fallback sections scan for SF4:', fallbackErr);
        }
      }

      setSections(fetchedSections);

      // Fetch students for each section in parallel with per-section error isolation
      const studentsEntries = await Promise.all(
        fetchedSections.map(async (section): Promise<[string, Student[]]> => {
          try {
            const studentsQ = query(collection(db, `sections/${section.id}/students`));
            const studentsSnap = await getDocs(studentsQ);
            return [section.id, studentsSnap.docs.map(d => ({ id: d.id, ...d.data() } as Student))];
          } catch (sectionErr) {
            console.warn(`Unable to load students for section ${section.id}:`, sectionErr);
            return [section.id, []];
          }
        })
      );
      const studentsRef: {[sectionId: string]: Student[]} = {};
      studentsEntries.forEach(([secId, list]) => {
        studentsRef[secId] = list;
      });
      setSectionStudents(studentsRef);
    } catch (error: any) {
      console.error('Failed to load SF4 report data:', error);
      setFetchError(error?.message || 'Unable to load School Form 4 data. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [normalizedSchoolId]);

  useEffect(() => {
    loadReportData();
  }, [loadReportData]);

  const schoolHeadName = useMemo(() => {
    const data = school as any;
    if (!data) return '';
    const directName = data.schoolHeadName || data.schoolHead || data.schoolHeadFullName ||
      data.headOfSchool || data.headName || data.principalName || data.principal ||
      data.schoolPrincipal || data.nameOfSchoolHead || data.schoolHeadFullname;
    if (typeof directName === 'string' && directName.trim()) return directName.trim();
    if (directName && typeof directName === 'object') {
      const name = directName.fullName || directName.name || [directName.firstName, directName.middleName, directName.lastName].filter(Boolean).join(' ');
      if (name) return String(name).trim();
    }
    return '';
  }, [school]);

  // All available normalized school years from both sections and calendar entries
  const availableSchoolYears = useMemo(() => {
    const sySet = new Set<string>();
    sections.forEach(s => {
      const sy = normalizeSchoolYear(s?.schoolYear);
      if (sy) sySet.add(sy);
    });
    safeCalendar.forEach(c => {
      const sy = normalizeSchoolYear(c?.schoolYear);
      if (sy) sySet.add(sy);
    });
    const activeSy = normalizeSchoolYear(globalSettings?.activeSchoolYear);
    if (activeSy) sySet.add(activeSy);
    return Array.from(sySet).sort((a, b) => b.localeCompare(a));
  }, [sections, safeCalendar, globalSettings]);

  const sectionSchoolYears = useMemo(() => {
    const sySet = new Set<string>();
    sections.forEach(s => {
      const sy = normalizeSchoolYear(s?.schoolYear);
      if (sy) sySet.add(sy);
    });
    return sySet;
  }, [sections]);

  useEffect(() => {
    if (availableSchoolYears.length === 0) {
      if (selectedSchoolYear) setSelectedSchoolYear('');
      return;
    }
    if (selectedSchoolYear && availableSchoolYears.includes(selectedSchoolYear)) return;
    const activeSy = normalizeSchoolYear(globalSettings?.activeSchoolYear);
    // Prefer activeSchoolYear when it actually has sections; otherwise pick the most recent SY with sections
    if (activeSy && sectionSchoolYears.has(activeSy)) {
      setSelectedSchoolYear(activeSy);
    } else if (sectionSchoolYears.size > 0) {
      const firstWithSections = availableSchoolYears.find(sy => sectionSchoolYears.has(sy));
      setSelectedSchoolYear(firstWithSections || availableSchoolYears[0]);
    } else if (activeSy && availableSchoolYears.includes(activeSy)) {
      setSelectedSchoolYear(activeSy);
    } else {
      setSelectedSchoolYear(availableSchoolYears[0]);
    }
  }, [availableSchoolYears, sectionSchoolYears, globalSettings, selectedSchoolYear]);

  const usingFallbackCalendar = useMemo(() => {
    const normalizedEntries = safeCalendar.filter(c => normalizeMonthName(c?.month));
    if (normalizedEntries.length === 0) return sections.length > 0;
    if (!selectedSchoolYear) return false;
    const hasForSy = normalizedEntries.some(c => {
      const cSy = normalizeSchoolYear(c?.schoolYear);
      return !cSy || cSy === selectedSchoolYear;
    });
    return !hasForSy && sections.length > 0;
  }, [safeCalendar, selectedSchoolYear, sections.length]);

  const monthsList = useMemo(() => {
    const targetSy = normalizeSchoolYear(selectedSchoolYear);
    let filteredCalendar = safeCalendar.filter(c => c && normalizeMonthName(c.month));

    if (targetSy && filteredCalendar.length > 0) {
      const exactMatches = filteredCalendar.filter(c => normalizeSchoolYear(c.schoolYear) === targetSy);
      const blankSyMatches = filteredCalendar.filter(c => !normalizeSchoolYear(c.schoolYear));
      if (exactMatches.length > 0) {
        filteredCalendar = exactMatches;
      } else if (blankSyMatches.length > 0) {
        filteredCalendar = blankSyMatches;
      }
    }

    // Deduplicate by (normalized month, normalized schoolYear) to align with SF2 (1 report per calendar month)
    const byMonthSy = new Map<string, { key: string; month: string; year: number; term: string; schoolYear: string; isFallback?: boolean }>();
    filteredCalendar.forEach((c) => {
      const month = normalizeMonthName(c?.month);
      if (!month) return;
      const schoolYear = normalizeSchoolYear(c?.schoolYear) || targetSy || '';
      const term = String(c?.term || '1').trim();
      const mapKey = `${month}_${schoolYear}`;
      if (!byMonthSy.has(mapKey)) {
        const syStart = parseInt(schoolYear.split('-')[0], 10);
        const rawYear = parseInt(String(c?.year ?? ''), 10);
        const mIdx = MONTH_INDICES[month];
        const inferredYear = Number.isFinite(rawYear) && rawYear > 1900
          ? rawYear
          : (Number.isFinite(syStart) ? (mIdx >= 5 ? syStart : syStart + 1) : new Date().getFullYear());
        byMonthSy.set(mapKey, {
          key: `${month}_${term}_${schoolYear || 'default'}`,
          month,
          year: inferredYear,
          term,
          schoolYear
        });
      }
    });

    const list = Array.from(byMonthSy.values());

    // If no calendar entries exist at all, synthesize current month so sections & learner counts still render
    if (list.length === 0 && sections.length > 0) {
      const now = new Date();
      const fallbackSy = targetSy || normalizeSchoolYear(sections[0]?.schoolYear) || `${now.getMonth() >= 5 ? now.getFullYear() : now.getFullYear() - 1}-${now.getMonth() >= 5 ? now.getFullYear() + 1 : now.getFullYear()}`;
      const month = MONTH_NAMES[now.getMonth()];
      list.push({
        key: `${month}_1_${fallbackSy}_fallback`,
        month,
        year: now.getFullYear(),
        term: '1',
        schoolYear: fallbackSy,
        isFallback: true
      });
    }

    return list.sort((a, b) => {
       if (a.schoolYear !== b.schoolYear) return a.schoolYear.localeCompare(b.schoolYear);
       const aIdx = MONTH_ORDER.indexOf(a.month);
       const bIdx = MONTH_ORDER.indexOf(b.month);
       return (aIdx === -1 ? 99 : aIdx) - (bIdx === -1 ? 99 : bIdx);
    });
  }, [safeCalendar, selectedSchoolYear, sections]);

  useEffect(() => {
    if (monthsList.length > 0) {
      if (!selectedMonthKey || !monthsList.some(m => m.key === selectedMonthKey)) {
        const now = new Date();
        const currentMonthName = MONTH_NAMES[now.getMonth()];
        const currentYear = now.getFullYear();

        const matchedMonth = monthsList.find(m => m.month === currentMonthName && m.year === currentYear)
          || monthsList.find(m => m.month === currentMonthName);
        setSelectedMonthKey(matchedMonth ? matchedMonth.key : monthsList[0].key);
      }
    } else {
      setSelectedMonthKey('');
    }
  }, [monthsList, selectedMonthKey]);

  const currentMonthData = useMemo(() => {
    return monthsList.find(m => m.key === selectedMonthKey) || monthsList[0];
  }, [monthsList, selectedMonthKey]);

  const matchingSections = useMemo(() => {
    if (!currentMonthData) return [];
    const currentSy = normalizeSchoolYear(currentMonthData.schoolYear);
    if (!currentSy) return sections;
    const exact = sections.filter(sec => {
      const secSy = normalizeSchoolYear(sec?.schoolYear);
      return !secSy || secSy === currentSy;
    });
    return exact;
  }, [sections, currentMonthData]);

  const reportData = useMemo(() => {
    if (!currentMonthData) return [];

    const reportMonthIndex = MONTH_INDICES[currentMonthData.month];
    if (reportMonthIndex === undefined) return [];
    const reportYear = currentMonthData.year;
    const currentSy = normalizeSchoolYear(currentMonthData.schoolYear);

    const syMonths = monthsList.filter(m => normalizeSchoolYear(m.schoolYear) === currentSy);
    const firstMonth = syMonths.length > 0 ? syMonths[0].month : 'June';
    const firstMonthData = monthsList.find(m => m.month === firstMonth && normalizeSchoolYear(m.schoolYear) === currentSy);

    const summaries: MonthlySummary[] = matchingSections.map(section => {
      const students = Array.isArray(sectionStudents[section.id]) ? sectionStudents[section.id] : [];
      const sectionSy = normalizeSchoolYear(section.schoolYear);

      // Filter students who were enrolled in or before this month
      // and were NOT yet dropped/transferred in PREVIOUS months.
      // If no first-attendance date is recorded, assume enrolled from start of school year.
      const activeOrLaterStudents = students.filter(s => {
        if (!s) return false;
        const foaRaw = getFirstAttendanceValue(s);
        let joinedBeforeOrIn = true;
        if (foaRaw) {
          const foa = parseYearMonth(foaRaw);
          if (foa) {
            joinedBeforeOrIn = foa.year < reportYear || (foa.year === reportYear && foa.monthIndex <= reportMonthIndex);
          }
        }
        if (!joinedBeforeOrIn) return false;

        const status = getStudentStatus(s);
        if (status === 'dropped' || status === 'transOut') {
          const parsedStatus = parseYearMonth(getExitDateValue(s));
          if (parsedStatus) {
            const droppedBefore = parsedStatus.year < reportYear || (parsedStatus.year === reportYear && parsedStatus.monthIndex < reportMonthIndex);
            if (droppedBefore) return false;
          }
        }
        return true;
      });

      const maleS = activeOrLaterStudents.filter(s => normalizeSex(s.sex) === 'male');
      const femaleS = activeOrLaterStudents.filter(s => normalizeSex(s.sex) === 'female');

      // Movement for THIS month vs PREVIOUS months
      const getStatusCount = (gender: 'male' | 'female', targetStatus: 'dropped' | 'transOut', period: 'prev' | 'month') => {
        return students.filter(s => {
          if (!s) return false;
          if (normalizeSex(s.sex) !== gender) return false;
          if (getStudentStatus(s) !== targetStatus) return false;

          const parsedStatus = parseYearMonth(getExitDateValue(s));
          if (!parsedStatus) return false;

          if (period === 'month') {
            return parsedStatus.year === reportYear && parsedStatus.monthIndex === reportMonthIndex;
          }
          return parsedStatus.year < reportYear || (parsedStatus.year === reportYear && parsedStatus.monthIndex < reportMonthIndex);
        }).length;
      };

      const transInCount = (gender: 'male' | 'female', period: 'prev' | 'month') => {
        return students.filter(s => {
          if (!s) return false;
          if (normalizeSex(s.sex) !== gender) return false;
          if (s.isTransferredIn !== true) return false;

          const foa = parseYearMonth(getFirstAttendanceValue(s));
          if (!foa) return false;

          const joinedThisMonth = foa.year === reportYear && foa.monthIndex === reportMonthIndex;
          const joinedPrev = foa.year < reportYear || (foa.year === reportYear && foa.monthIndex < reportMonthIndex);

          return period === 'month' ? joinedThisMonth : joinedPrev;
        }).length;
      };

      const lateEnrolleeCount = (gender: 'male' | 'female', period: 'prev' | 'month') => {
        return students.filter(s => {
          if (!s) return false;
          if (normalizeSex(s.sex) !== gender) return false;
          if (s.isTransferredIn === true) return false;

          const foa = parseYearMonth(getFirstAttendanceValue(s));
          if (!foa) return false;

          const joinedThisMonth = foa.year === reportYear && foa.monthIndex === reportMonthIndex;
          const joinedPrev = foa.year < reportYear || (foa.year === reportYear && foa.monthIndex < reportMonthIndex);

          if (period === 'month') {
            return joinedThisMonth && currentMonthData.month !== firstMonth;
          }
          if (!firstMonthData) return false;
          const firstMonthIdx = MONTH_INDICES[firstMonth] ?? 5;
          return joinedPrev && (foa.year > firstMonthData.year || (foa.year === firstMonthData.year && foa.monthIndex > firstMonthIdx));
        }).length;
      };

      // Attendance Calculation — keep SF4 aligned with SF2.
      const monthEntries = safeCalendar
        .filter(c => {
          if (normalizeMonthName(c?.month) !== currentMonthData.month) return false;
          const cSy = normalizeSchoolYear(c?.schoolYear);
          return !cSy || !sectionSy || cSy === sectionSy || cSy === currentSy;
        })
        .sort((a, b) => (parseInt(String(a?.term ?? '1'), 10) || 1) - (parseInt(String(b?.term ?? '1'), 10) || 1));
      const configuredSchoolDays = monthEntries.reduce(
        (sum, entry) => sum + Math.max(0, Number.parseInt(String(entry?.days ?? '0'), 10) || 0), 0
      );
      const daysInMonth = new Date(reportYear, reportMonthIndex + 1, 0).getDate();
      const openingDate = monthEntries.length
        ? Math.max(1, Math.min(...monthEntries.map(c => parseInt(String(c?.openingDate || '1'), 10) || 1)))
        : 1;
      const closingDate = monthEntries.length
        ? Math.min(daysInMonth, Math.max(...monthEntries.map(c => parseInt(String(c?.closingDate || String(daysInMonth)), 10) || daysInMonth)))
        : daysInMonth;
      const localHolidays = new Set<number>();
      monthEntries.forEach(entry => {
        (Array.isArray(entry?.localHolidays) ? entry.localHolidays : []).forEach((day: any) => {
          const value = Number(day);
          if (Number.isFinite(value)) localHolidays.add(value);
        });
      });
      const PHILIPPINE_HOLIDAYS_SF2 = ['01-01', '04-09', '05-01', '06-12', '08-21', '11-01', '11-30', '12-25', '12-30'];
      const validSchoolDates: string[] = [];
      for (let day = openingDate; day <= closingDate; day++) {
        const date = new Date(reportYear, reportMonthIndex, day);
        const dateId = `${String(reportMonthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        if (date.getDay() === 0 || date.getDay() === 6) continue;
        if (PHILIPPINE_HOLIDAYS_SF2.includes(dateId) || localHolidays.has(day)) continue;
        validSchoolDates.push(`${reportYear}-${String(reportMonthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
        if (configuredSchoolDays > 0 && validSchoolDates.length >= configuredSchoolDays) break;
      }
      const schoolDays = validSchoolDates.length;
      const monthDailyAttendance = (student: Student): Record<string, any> => {
        const raw: any = (student as any).dailyAttendance || {};
        const merged: Record<string, any> = {};
        const monthLower = currentMonthData.month.toLowerCase();
        Object.keys(raw).forEach(key => {
          const keyLower = key.toLowerCase();
          if (
            (keyLower === monthLower || keyLower.startsWith(`${monthLower}_`) || key === selectedMonthKey) &&
            raw[key] &&
            typeof raw[key] === 'object'
          ) {
            Object.assign(merged, raw[key]);
          }
        });
        return merged;
      };
      const isPresentValue = (value: any) => value === true || value === 1 || value === '1' || value === 'present' || value === 'P';
      const isRegisteredAtMonthEnd = (student: Student) => {
        const status = getStudentStatus(student);
        if (status === 'active') return true;
        const exitDate = toIsoDateString(getExitDateValue(student));
        if (!exitDate) return true;
        return exitDate.slice(0, 7) > `${reportYear}-${String(reportMonthIndex + 1).padStart(2, '0')}`;
      };
      const calcAvgAttendance = (genderStudents: Student[]) => {
        if (schoolDays <= 0) return 0;
        let totalPresent = 0;
        genderStudents.forEach(student => {
          if (!isRegisteredAtMonthEnd(student)) return;
          const firstAttendance = toIsoDateString(getFirstAttendanceValue(student));
          const exitDate = toIsoDateString(getExitDateValue(student));
          const status = getStudentStatus(student);
          const daily = monthDailyAttendance(student);
          Object.entries(daily).forEach(([dayKey, value]) => {
            if (!isPresentValue(value)) return;
            const day = Number(dayKey);
            if (!Number.isInteger(day) || day < 1 || day > daysInMonth) return;
            const dateKey = `${reportYear}-${String(reportMonthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            if (!validSchoolDates.includes(dateKey)) return;
            if (firstAttendance && dateKey < firstAttendance) return;
            if (exitDate && (status === 'dropped' || status === 'transOut') && dateKey > exitDate) return;
            totalPresent++;
          });
        });
        return Math.round((totalPresent / schoolDays) * 100) / 100;
      };
      const mAvg = calcAvgAttendance(maleS);
      const fAvg = calcAvgAttendance(femaleS);

      return {
        sectionId: section.id,
        sectionName: String(section.name ?? 'Unnamed Section'),
        gradeLevel: String(section.gradeLevel ?? ''),
        maleEnrolment: maleS.length,
        femaleEnrolment: femaleS.length,
        maleAvgAttendance: mAvg,
        femaleAvgAttendance: fAvg,
        maleAttendancePercentage: maleS.length > 0 ? Math.round(((mAvg / maleS.length) * 100) * 100) / 100 : 0,
        femaleAttendancePercentage: femaleS.length > 0 ? Math.round(((fAvg / femaleS.length) * 100) * 100) / 100 : 0,
        maleDroppedPrev: getStatusCount('male', 'dropped', 'prev'),
        femaleDroppedPrev: getStatusCount('female', 'dropped', 'prev'),
        maleDroppedMonth: getStatusCount('male', 'dropped', 'month'),
        femaleDroppedMonth: getStatusCount('female', 'dropped', 'month'),
        maleTransOutPrev: getStatusCount('male', 'transOut', 'prev'),
        femaleTransOutPrev: getStatusCount('female', 'transOut', 'prev'),
        maleTransOutMonth: getStatusCount('male', 'transOut', 'month'),
        femaleTransOutMonth: getStatusCount('female', 'transOut', 'month'),
        maleTransInPrev: transInCount('male', 'prev'),
        femaleTransInPrev: transInCount('female', 'prev'),
        maleTransInMonth: transInCount('male', 'month'),
        femaleTransInMonth: transInCount('female', 'month'),
        maleLatePrev: lateEnrolleeCount('male', 'prev'),
        femaleLatePrev: lateEnrolleeCount('female', 'prev'),
        maleLateMonth: lateEnrolleeCount('male', 'month'),
        femaleLateMonth: lateEnrolleeCount('female', 'month'),
      };
    }).sort((a, b) => {
       if (a.gradeLevel !== b.gradeLevel) {
         const ga = parseInt(a.gradeLevel, 10);
         const gb = parseInt(b.gradeLevel, 10);
         if (!Number.isNaN(ga) && !Number.isNaN(gb)) return ga - gb;
         return a.gradeLevel.localeCompare(b.gradeLevel);
       }
       return String(a.sectionName ?? '').localeCompare(String(b.sectionName ?? ''));
    });

    return summaries;
  }, [currentMonthData, matchingSections, sectionStudents, safeCalendar, selectedMonthKey, monthsList]);

  const categoryStudents = useMemo(() => {
    if (!currentMonthData || !selectedCategory) return [];

    const reportMonthIndex = MONTH_INDICES[currentMonthData.month];
    if (reportMonthIndex === undefined) return [];
    const reportYear = currentMonthData.year;
    const currentSy = normalizeSchoolYear(currentMonthData.schoolYear);
    const results: { student: Student, sectionName: string, gradeLevel: string }[] = [];

    const syMonths = monthsList.filter(m => normalizeSchoolYear(m.schoolYear) === currentSy);
    const firstMonth = syMonths.length > 0 ? syMonths[0].month : 'June';

    matchingSections.forEach(section => {
      const students = Array.isArray(sectionStudents[section.id]) ? sectionStudents[section.id] : [];
      const secName = String(section.name ?? 'Unnamed Section');
      const secGrade = String(section.gradeLevel ?? '');

      students.forEach(s => {
        if (!s) return;
        const status = getStudentStatus(s);
        const parsedStatus = parseYearMonth(getExitDateValue(s));
        const statusThisMonth = Boolean(parsedStatus && parsedStatus.year === reportYear && parsedStatus.monthIndex === reportMonthIndex);

        const explicitTransIn = s.isTransferredIn === true;
        const foaVal = getFirstAttendanceValue(s);
        const parsedFoa = parseYearMonth(foaVal);
        const joinedThisMonth = Boolean(parsedFoa && parsedFoa.year === reportYear && parsedFoa.monthIndex === reportMonthIndex);

        if (selectedCategory === 'dropped' && status === 'dropped' && statusThisMonth) {
          results.push({ student: s, sectionName: secName, gradeLevel: secGrade });
        } else if (selectedCategory === 'transOut' && status === 'transOut' && statusThisMonth) {
          results.push({ student: s, sectionName: secName, gradeLevel: secGrade });
        } else if (selectedCategory === 'transIn' && explicitTransIn && joinedThisMonth) {
          results.push({ student: s, sectionName: secName, gradeLevel: secGrade });
        } else if (selectedCategory === 'late' && !explicitTransIn && joinedThisMonth && currentMonthData.month !== firstMonth && foaVal) {
          results.push({ student: s, sectionName: secName, gradeLevel: secGrade });
        }
      });
    });

    return results.sort((a, b) => {
       const aName = String(a.student.lastName || a.student.name || '');
       const bName = String(b.student.lastName || b.student.name || '');
       return aName.localeCompare(bName);
    });
  }, [selectedCategory, currentMonthData, matchingSections, sectionStudents, monthsList]);

  const handlePrintNewWindow = () => {
    const printCard = document.getElementById('sf4-print-card');
    const printContents = printCard?.innerHTML || document.querySelector('.print-card-sf4')?.innerHTML;

    if (!printContents) {
      window.print();
      return;
    }

    // Build a self-contained print document: the Tailwind styles from the app
    // are not automatically available in a newly opened print window.
    const htmlContent = `
      <!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>School Form 4 (SF4) - Monthly Learner Movement and Attendance</title>
        <style>
          @page { size: A4 landscape; margin: 3mm; }
          * { box-sizing: border-box; }
          html, body { width: 100%; margin: 0; padding: 0; background: #fff; color: #000; }
          body { font-family: Arial, Helvetica, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .print-card-sf4 { width: 100%; max-width: 100%; margin: 0; padding: 0; border: 0; box-shadow: none; overflow: visible; }
          .print-card-sf4 > div:first-child { text-align: center; margin: 0 0 3mm; }
          .print-card-sf4 h1 { margin: 0; font-size: 11pt; line-height: 1.15; font-weight: 800; text-transform: uppercase; }
          .print-card-sf4 p { margin-top: 1mm; margin-bottom: 0; }
          /* School and reporting-period details: four aligned columns. */
          .print-card-sf4 > div:nth-child(2) { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); column-gap: 3mm; row-gap: 2mm; width: 100%; margin-bottom: 3mm; font-size: 7pt; line-height: 1.2; }
          .print-card-sf4 > div:nth-child(2) > div { display: flex; min-width: 0; align-items: end; gap: 1mm; }
          .print-card-sf4 > div:nth-child(2) > div:nth-child(5) { grid-column: span 2; }
          .print-card-sf4 > div:nth-child(2) > div > span:last-child { min-width: 0; overflow-wrap: anywhere; }
          .print-card-sf4 table { width: 100% !important; max-width: 100% !important; border-collapse: collapse !important; table-layout: fixed !important; font-size: 5.6pt !important; line-height: 1.08 !important; }
          .print-card-sf4 th, .print-card-sf4 td { border: 0.5pt solid #000 !important; padding: 1.1px 1px !important; text-align: center; vertical-align: middle; overflow-wrap: anywhere; word-break: normal; }
          .print-card-sf4 th { font-weight: 700; }
          .print-card-sf4 thead tr:first-child th:first-child { width: 12% !important; text-align: left; }
          .print-card-sf4 thead tr:first-child th:nth-child(2) { width: 7.333% !important; }
          .print-card-sf4 thead tr:first-child th:nth-child(3) { width: 14.667% !important; }
          .print-card-sf4 thead tr:first-child th:nth-child(4), .print-card-sf4 thead tr:first-child th:nth-child(5), .print-card-sf4 thead tr:first-child th:nth-child(6) { width: 22% !important; }
          .print-card-sf4 th:first-child, .print-card-sf4 td:first-child { text-align: left; white-space: normal !important; }
          .print-card-sf4 thead tr:nth-child(2) th[colspan="3"] { width: 7.333% !important; }
          .print-card-sf4 thead tr:nth-child(2) th[colspan="6"] { width: 14.667% !important; }
          .print-card-sf4 thead tr:nth-child(3) th { width: 2.444% !important; }
          .print-card-sf4 thead { display: table-header-group; }
          .print-card-sf4 tfoot { display: table-row-group; }
          .print-card-sf4 tr { break-inside: avoid; page-break-inside: avoid; }
          .print-card-sf4 > div:last-child { display: grid; grid-template-columns: 1fr 1fr; gap: 12mm; margin-top: 7mm; font-size: 7pt; }
          .print-card-sf4 > div:last-child > div { text-align: center; }
          .print-card-sf4 > div:last-child > div > div { width: 48mm; max-width: 80%; margin: 0 auto; border-bottom: 0.5pt solid #000; }
          /* Keep the on-screen PDF/print preview wide, not constrained to a fixed paper-width box. */
          @media screen {
            html, body { width: 100%; min-width: 0; margin: 0; padding: 0; }
            body { padding: 8px; background: #e5e7eb; }
            .print-card-sf4 { display: block; width: 100%; max-width: none; margin: 0; padding: 8px; background: white; }
            .print-card-sf4 table { width: 100% !important; max-width: 100% !important; table-layout: fixed !important; }
          }
          @media print {
            @page { size: A4 landscape; margin: 3mm; }
            html, body { display: block !important; width: 100% !important; min-width: 0 !important; margin: 0 !important; padding: 0 !important; }
            body { background: #fff !important; }
            .print-card-sf4 { display: block !important; width: 100% !important; max-width: none !important; margin: 0 !important; padding: 0 !important; border: 0 !important; box-shadow: none !important; overflow: visible !important; }
            .print-card-sf4 table { display: table !important; width: 100% !important; max-width: 100% !important; table-layout: fixed !important; }
          }
        </style>
      </head>
      <body>
        <main class="print-card-sf4">${printContents}</main>
        <script>
          window.onload = function () {
            setTimeout(function () {
              window.focus();
              window.print();
            }, 300);
          };
        </script>
      </body>
      </html>
    `;
    printHTMLContent(htmlContent);
  };

  const handleExportExcel = () => {
    if (!currentMonthData || reportData.length === 0) return;

    const tableWidth = 37;
    const padRow = (row: any[]) => {
      while (row.length < tableWidth) row.push("");
      return row;
    };

    const row2 = padRow([]); row2[0] = `School Name: ${school?.name || ''}`; row2[18] = `School ID: ${schoolId}`;
    const row3 = padRow([]); row3[0] = `District: ${school?.district || ''}`; row3[18] = `Division: ${school?.division || ''}`;
    const row4 = padRow([]); row4[0] = `Month: ${currentMonthData.month} ${currentMonthData.year}`; row4[18] = `School Year: ${currentMonthData.schoolYear}`;

    const exportData: any[] = [
      padRow([`School Form 4 (SF4) - Monthly Learner Movement and Attendance Report`]),
      padRow([]),
      row2,
      row3,
      row4,
      padRow([]),
      padRow([
        "Grade Level & Section", 
        "Enrolment", "", "", 
        "Attendance", "", "", "", "", "",
        "NLPA (Dropped Out)", "", "", "", "", "", "", "", "",
        "Transferred Out", "", "", "", "", "", "", "", "",
        "Transferred In / Late Enrollees"
      ]),
      padRow([
        "", // Merged with Grade Level
        "M", "F", "T", // Merged below
        "Daily Average", "", "", "Percentage", "", "", 
        "(A) Cumulative Prev. Month", "", "", "(B) For the Month", "", "", "(A+B) Cumul. End Month", "", "",
        "(A) Cumulative Prev. Month", "", "", "(B) For the Month", "", "", "(A+B) Cumul. End Month", "", "",
        "(A) Cumulative Prev. Month", "", "", "(B) For the Month", "", "", "(A+B) Cumul. End Month"
      ]),
      padRow([
        "", // Merged with Grade Level
        "", "", "", // Merged with Enrolment M F T
        "M", "F", "T", "M", "F", "T", 
        "M", "F", "T", "M", "F", "T", "M", "F", "T",
        "M", "F", "T", "M", "F", "T", "M", "F", "T",
        "M", "F", "T", "M", "F", "T", "M", "F", "T"
      ])
    ];

    reportData.forEach((row: any) => {
      const maleCumulNLPA = row.maleDroppedPrev + row.maleDroppedMonth;
      const femaleCumulNLPA = row.femaleDroppedPrev + row.femaleDroppedMonth;
      const maleCumulTO = row.maleTransOutPrev + row.maleTransOutMonth;
      const femaleCumulTO = row.femaleTransOutPrev + row.femaleTransOutMonth;
      const maleCumulTI = row.maleTransInPrev + row.maleTransInMonth;
      const femaleCumulTI = row.femaleTransInPrev + row.femaleTransInMonth;
      const maleCumulLate = row.maleLatePrev + row.maleLateMonth;
      const femaleCumulLate = row.femaleLatePrev + row.femaleLateMonth;
      const totalEnrolment = row.maleEnrolment + row.femaleEnrolment;
      const totalAvgAtt = row.maleAvgAttendance + row.femaleAvgAttendance;
      const totalAttPct = totalEnrolment > 0 ? totalAvgAtt / totalEnrolment : 0;

      exportData.push(padRow([
        `Gr. ${row.gradeLevel} - ${row.sectionName}`,
        row.maleEnrolment,
        row.femaleEnrolment,
        totalEnrolment,
        row.maleAvgAttendance.toFixed(2),
        row.femaleAvgAttendance.toFixed(2),
        totalAvgAtt.toFixed(2),
        row.maleAttendancePercentage.toFixed(2) + '%',
        row.femaleAttendancePercentage.toFixed(2) + '%',
        totalAttPct.toFixed(2) + '%',
        row.maleDroppedPrev, row.femaleDroppedPrev, row.maleDroppedPrev + row.femaleDroppedPrev,
        row.maleDroppedMonth, row.femaleDroppedMonth, row.maleDroppedMonth + row.femaleDroppedMonth,
        maleCumulNLPA, femaleCumulNLPA, maleCumulNLPA + femaleCumulNLPA,
        row.maleTransOutPrev, row.femaleTransOutPrev, row.maleTransOutPrev + row.femaleTransOutPrev,
        row.maleTransOutMonth, row.femaleTransOutMonth, row.maleTransOutMonth + row.femaleTransOutMonth,
        maleCumulTO, femaleCumulTO, maleCumulTO + femaleCumulTO,
        row.maleTransInPrev + row.maleLatePrev, row.femaleTransInPrev + row.femaleLatePrev, row.maleTransInPrev + row.maleLatePrev + row.femaleTransInPrev + row.femaleLatePrev,
        row.maleTransInMonth + row.maleLateMonth, row.femaleTransInMonth + row.femaleLateMonth, row.maleTransInMonth + row.maleLateMonth + row.femaleTransInMonth + row.femaleLateMonth,
        maleCumulTI + maleCumulLate, femaleCumulTI + femaleCumulLate, maleCumulTI + maleCumulLate + femaleCumulTI + femaleCumulLate
      ]));
    });

    const worksheet = XLSX.utils.aoa_to_sheet(exportData);
    
    // Apply styling and merges
    const range = XLSX.utils.decode_range(worksheet['!ref']!);
    
    const cellBaseStyle = {
      font: { name: "Arial", sz: 10 },
      border: { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } }
    };
    
    const titleStyle = {
        font: { name: "Arial", sz: 16, bold: true },
        alignment: { horizontal: "center", vertical: "center" },
        fill: { fgColor: { rgb: "E2E8F0" } }
    };

    const schoolInfoStyle = {
        font: { name: "Arial", sz: 11, bold: true },
        alignment: { horizontal: "left", vertical: "center" }
    };

    const headerStyle = {
      ...cellBaseStyle,
      font: { name: "Arial", sz: 11, bold: true },
      fill: { fgColor: { rgb: "D3D3D3" } },
      alignment: { horizontal: "center", vertical: "center", wrapText: true }
    };

    for (let R = range.s.r; R <= range.e.r; ++R) {
        for (let C = range.s.c; C <= range.e.c; ++C) {
            const cellAddress = XLSX.utils.encode_cell({ c: C, r: R });
            if (!worksheet[cellAddress]) {
                worksheet[cellAddress] = { t: 's', v: '' }; 
            }

            if (R === 0) {
               worksheet[cellAddress].s = titleStyle;
            } else if (R >= 2 && R <= 4) {
               worksheet[cellAddress].s = schoolInfoStyle;
            } else if (R >= 6 && R <= 8) { 
                worksheet[cellAddress].s = headerStyle;
            } else if (R > 8) {
                worksheet[cellAddress].s = cellBaseStyle;
                if (R % 2 === 0 && exportData[R] && exportData[R].some((v: any) => v !== "")) {
                   worksheet[cellAddress].s = { ...cellBaseStyle, fill: { fgColor: { rgb: "F9FAFB" } } };
                }
            }
        }
    }

    // Setup Merges for headers
    const merges = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: 36 } }, // Title
      { s: { r: 2, c: 0 }, e: { r: 2, c: 17 } }, // School Name
      { s: { r: 2, c: 18 }, e: { r: 2, c: 36 } },// School ID
      { s: { r: 3, c: 0 }, e: { r: 3, c: 17 } }, // District
      { s: { r: 3, c: 18 }, e: { r: 3, c: 36 } },// Division
      { s: { r: 4, c: 0 }, e: { r: 4, c: 17 } }, // Month
      { s: { r: 4, c: 18 }, e: { r: 4, c: 36 } },// School Year

      { s: { r: 6, c: 0 }, e: { r: 8, c: 0 } }, // Grade Level
      { s: { r: 6, c: 1 }, e: { r: 6, c: 3 } }, // Enrolment
      { s: { r: 7, c: 1 }, e: { r: 8, c: 1 } }, // Enrolment M
      { s: { r: 7, c: 2 }, e: { r: 8, c: 2 } }, // Enrolment F
      { s: { r: 7, c: 3 }, e: { r: 8, c: 3 } }, // Enrolment T
      
      { s: { r: 6, c: 4 }, e: { r: 6, c: 9 } }, // Attendance
      { s: { r: 7, c: 4 }, e: { r: 7, c: 6 } }, // Daily Avg
      { s: { r: 7, c: 7 }, e: { r: 7, c: 9 } }, // Percentage

      { s: { r: 6, c: 10 }, e: { r: 6, c: 18 } }, // NLPA
      { s: { r: 7, c: 10 }, e: { r: 7, c: 12 } }, // NLPA Prev
      { s: { r: 7, c: 13 }, e: { r: 7, c: 15 } }, // NLPA Month
      { s: { r: 7, c: 16 }, e: { r: 7, c: 18 } }, // NLPA End

      { s: { r: 6, c: 19 }, e: { r: 6, c: 27 } }, // TransOut
      { s: { r: 7, c: 19 }, e: { r: 7, c: 21 } }, // TransOut Prev
      { s: { r: 7, c: 22 }, e: { r: 7, c: 24 } }, // TransOut Month
      { s: { r: 7, c: 25 }, e: { r: 7, c: 27 } }, // TransOut End

      { s: { r: 6, c: 28 }, e: { r: 6, c: 36 } }, // TransIn
      { s: { r: 7, c: 28 }, e: { r: 7, c: 30 } }, // TransIn Prev
      { s: { r: 7, c: 31 }, e: { r: 7, c: 33 } }, // TransIn Month
      { s: { r: 7, c: 34 }, e: { r: 7, c: 36 } }, // TransIn End
    ];
    worksheet['!merges'] = merges;
    
    // Set column widths
    const colWidths = [
      { wch: 25 }, // Grade Level & Section
      ...Array(36).fill({ wch: 6 }) // M, F, T columns
    ];
    worksheet['!cols'] = colWidths;

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "SF4 Report");
    XLSX.writeFile(workbook, `SF4_Report_${currentMonthData.month}_${currentMonthData.schoolYear}.xlsx`);
  };



  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center p-16 bg-white rounded-xl border border-slate-200/90 dark:bg-slate-900 dark:border-slate-800">
        <Loader2 className="animate-spin text-indigo-600 mb-3" size={32} />
        <p className="text-slate-500 dark:text-slate-400 font-medium text-xs">Generating School Form 4 report...</p>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-xl border border-slate-200/90 overflow-hidden flex flex-col dark:bg-slate-900 dark:border-slate-800">
      <div className="px-5 py-4 sm:px-6 border-b border-slate-200/90 bg-white flex flex-col lg:flex-row lg:items-center justify-between gap-4 dark:bg-slate-900 dark:border-slate-800 print:hidden">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 bg-indigo-50 text-indigo-600 rounded-lg flex items-center justify-center border border-indigo-200/80 shrink-0 dark:bg-indigo-950/60 dark:border-indigo-900 dark:text-indigo-400">
            <FileText size={18} />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400">DepEd School Forms</p>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white tracking-tight leading-tight truncate">SF4 Summary Report</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">Monthly learner movement and attendance report (Form 4)</p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <button 
            type="button"
            onClick={() => loadReportData()}
            className="inline-flex items-center gap-1.5 px-3.5 h-9 bg-white border border-slate-200 text-slate-700 rounded-lg font-semibold text-xs hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer dark:bg-slate-800 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <RefreshCw size={14} />
            Refresh Data
          </button>
          <button 
            type="button"
            onClick={() => setIsPrintModalOpen(true)}
            disabled={!currentMonthData || reportData.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 h-9 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg font-semibold text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer size={14} />
            View &amp; Print Form
          </button>
          <button 
            type="button"
            onClick={handleExportExcel}
            disabled={!currentMonthData || reportData.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 h-9 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg font-semibold text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download size={14} />
            Excel Export
          </button>
        </div>
      </div>

      {(monthsList.length > 0 || availableSchoolYears.length > 1) && (
        <div className="px-5 py-3.5 sm:px-6 border-b border-slate-200/90 print:hidden bg-slate-50/70 dark:bg-slate-950/40 dark:border-slate-800 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Report period</p>
            {availableSchoolYears.length > 1 && (
              <div className="flex items-center gap-2">
                <label htmlFor="sf4-sy-select" className="text-xs font-medium text-slate-500 dark:text-slate-400">School Year</label>
                <select
                  id="sf4-sy-select"
                  value={selectedSchoolYear}
                  onChange={(e) => {
                    setSelectedSchoolYear(e.target.value);
                    setSelectedMonthKey('');
                  }}
                  className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-200"
                >
                  {availableSchoolYears.map(sy => (
                    <option key={sy} value={sy}>
                      SY {sy}{sectionSchoolYears.has(sy) ? '' : ' (no sections)'}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
          {usingFallbackCalendar && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200/80 text-amber-800 text-xs dark:bg-amber-950/40 dark:border-amber-900 dark:text-amber-300">
              <AlertCircle size={14} className="shrink-0" />
              <span>Using default calendar month for learner counts. Configure months in the School Calendar for official attendance school days.</span>
            </div>
          )}
          <div className="flex flex-wrap gap-1.5">
            {monthsList.map((m, idx) => (
              <button
                type="button"
                key={`sf4-month-${m.key}-${idx}`}
                onClick={() => setSelectedMonthKey(m.key)}
                className={`flex flex-col items-start px-3 py-1.5 rounded-lg border text-left transition-colors min-w-[96px] cursor-pointer whitespace-nowrap shrink-0 ${
                  currentMonthData?.key === m.key 
                    ? 'bg-indigo-600 border-indigo-600 text-white' 
                    : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-700 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <span className="text-xs font-semibold leading-tight">
                  {m.month}
                </span>
                <span className={`text-[10px] tabular-nums mt-0.5 ${currentMonthData?.key === m.key ? 'text-indigo-100' : 'text-slate-500 dark:text-slate-400'}`}>
                  {m.schoolYear ? `SY ${m.schoolYear}` : String(m.year)}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {!normalizedSchoolId && sections.length === 0 ? (
        <div className="p-16 text-center">
          <AlertCircle className="mx-auto mb-3 text-amber-500" size={28} />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">School ID is not configured</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Assign a school to your account or select a school section to view School Form 4.</p>
        </div>
      ) : fetchError ? (
        <div className="p-16 text-center">
          <AlertCircle className="mx-auto mb-3 text-rose-500" size={28} />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">Unable to load School Form 4</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">{fetchError}</p>
          <button
            type="button"
            onClick={() => loadReportData()}
            className="mt-4 inline-flex items-center gap-1.5 px-4 h-9 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-semibold text-xs transition-colors cursor-pointer"
          >
            <RefreshCw size={14} />
            Retry
          </button>
        </div>
      ) : monthsList.length === 0 ? (
        <div className="p-16 text-center">
          <AlertCircle className="mx-auto mb-3 text-slate-400" size={28} />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">No school calendar entries found</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Configure months in the School Calendar to generate monthly SF4 reports.</p>
        </div>
      ) : reportData.length === 0 ? (
        <div className="p-16 text-center text-slate-500 dark:text-slate-400">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">No section data available for {currentMonthData?.month} {currentMonthData?.year}</p>
          <p className="text-xs mt-1">
            {sections.length > 0 && currentMonthData
              ? `Found ${sections.length} section(s) for other school years (${Array.from(new Set(sections.map(s => String(s.schoolYear ?? '').trim()).filter(Boolean))).join(', ')}), none matching SY ${currentMonthData.schoolYear}.`
              : 'No sections were found for this school.'}
          </p>
        </div>
      ) : (
        <div className="p-5 sm:p-6 overflow-x-auto text-black print:p-0 print:overflow-visible">
          <style dangerouslySetInnerHTML={{ __html: `
            @media print {
              @page { size: A4 landscape; margin: 5mm; }
              body { background: white !important; }
              .print-hidden { display: none !important; }
            }
          `}} />

          {/* Interactive Flat KPI Strip above the printable paper sheet */}
          <div className="mb-5 rounded-xl border border-slate-200/90 bg-white overflow-hidden grid grid-cols-2 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-slate-200/90 dark:bg-slate-900 dark:border-slate-800 dark:divide-slate-800 print:hidden">
            <button
              type="button"
              onClick={() => setSelectedCategory('dropped')}
              className="p-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
            >
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Dropped (Month)</p>
              <p className="text-2xl font-semibold text-rose-600 dark:text-rose-400 tabular-nums mt-1">
                {reportData.reduce((acc, row) => acc + row.maleDroppedMonth + row.femaleDroppedMonth, 0)}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                M: {reportData.reduce((acc, row) => acc + row.maleDroppedMonth, 0)} · F: {reportData.reduce((acc, row) => acc + row.femaleDroppedMonth, 0)}
              </p>
            </button>

            <button
              type="button"
              onClick={() => setSelectedCategory('transOut')}
              className="p-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
            >
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Trans. Out (Month)</p>
              <p className="text-2xl font-semibold text-orange-600 dark:text-orange-400 tabular-nums mt-1">
                {reportData.reduce((acc, row) => acc + row.maleTransOutMonth + row.femaleTransOutMonth, 0)}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                M: {reportData.reduce((acc, row) => acc + row.maleTransOutMonth, 0)} · F: {reportData.reduce((acc, row) => acc + row.femaleTransOutMonth, 0)}
              </p>
            </button>

            <button
              type="button"
              onClick={() => setSelectedCategory('transIn')}
              className="p-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
            >
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Trans. In (Month)</p>
              <p className="text-2xl font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums mt-1">
                {reportData.reduce((acc, row) => acc + row.maleTransInMonth + row.femaleTransInMonth, 0)}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                M: {reportData.reduce((acc, row) => acc + row.maleTransInMonth, 0)} · F: {reportData.reduce((acc, row) => acc + row.femaleTransInMonth, 0)}
              </p>
            </button>

            <button
              type="button"
              onClick={() => setSelectedCategory('late')}
              className="p-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
            >
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Late Enrollees</p>
              <p className="text-2xl font-semibold text-teal-600 dark:text-teal-400 tabular-nums mt-1">
                {reportData.reduce((acc, row) => acc + row.maleLateMonth + row.femaleLateMonth, 0)}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                M: {reportData.reduce((acc, row) => acc + row.maleLateMonth, 0)} · F: {reportData.reduce((acc, row) => acc + row.femaleLateMonth, 0)}
              </p>
            </button>
          </div>
          
          <div id="sf4-print-area" className="w-full max-w-none mx-0 bg-white p-6 sm:p-8 border border-slate-200 dark:border-slate-700 rounded-xl print:w-full print:max-w-none print:mx-0 print:border-none print:p-0 print:rounded-none">
            <div className="text-center mb-6">
              <h1 className="text-lg font-bold uppercase">School Form 4 (SF4)</h1>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Monthly Learner Movement and Attendance Report</p>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-2 text-[11px] font-semibold uppercase tracking-tight mb-6 border border-slate-200 rounded-lg p-3.5 bg-slate-50/60">
              <div><span className="text-slate-500 mr-2">School Name:</span> {school?.name}</div>
              <div><span className="text-slate-500 mr-2">School ID:</span> <span className="tabular-nums">{schoolId}</span></div>
              <div><span className="text-slate-500 mr-2">District:</span> {school?.district}</div>
              <div><span className="text-slate-500 mr-2">Division:</span> {school?.division}</div>
              <div><span className="text-slate-500 mr-2">Month:</span> {currentMonthData?.month} {currentMonthData?.year}</div>
              <div><span className="text-slate-500 mr-2">School Year:</span> <span className="tabular-nums">{currentMonthData?.schoolYear}</span></div>
            </div>

            <table className="w-full border-collapse border border-slate-900 text-[9px] print:text-[8px]">
              <thead>
                <tr className="bg-slate-50">
                  <th rowSpan={3} className="border border-slate-900 p-2 text-left">Grade Level & Section</th>
                  <th colSpan={3} rowSpan={2} className="border border-slate-900 p-2 text-center uppercase font-black">Enrolment</th>
                  <th colSpan={6} className="border border-slate-900 p-2 text-center uppercase font-black bg-indigo-50/50">Attendance</th>
                  <th colSpan={9} className="border border-slate-900 p-2 text-center uppercase font-black bg-rose-50/50">NLPA (Dropped Out)</th>
                  <th colSpan={9} className="border border-slate-900 p-2 text-center uppercase font-black bg-orange-50/50">Transferred Out</th>
                  <th colSpan={9} className="border border-slate-900 p-2 text-center uppercase font-black bg-emerald-50/50">Transferred In / Late Enrollees<br/><span className="text-[7px] text-slate-500 lowercase">(Trans In / Late)</span></th>
                </tr>
                <tr className="bg-slate-50">
                  <th colSpan={3} className="border border-slate-900 p-1 text-center">Daily Average</th>
                  <th colSpan={3} className="border border-slate-900 p-1 text-center font-black">Percentage</th>
                  
                  <th colSpan={3} className="border border-slate-900 p-1 text-center leading-tight">(A) Cumulative Prev. Month</th>
                  <th colSpan={3} className="border border-slate-900 p-1 text-center font-black leading-tight">(B) For the Month</th>
                  <th colSpan={3} className="border border-slate-900 p-1 text-center font-black bg-slate-100 leading-tight">(A+B) Cumul. End Month</th>

                  <th colSpan={3} className="border border-slate-900 p-1 text-center leading-tight">(A) Cumulative Prev. Month</th>
                  <th colSpan={3} className="border border-slate-900 p-1 text-center font-black leading-tight">(B) For the Month</th>
                  <th colSpan={3} className="border border-slate-900 p-1 text-center font-black bg-slate-100 leading-tight">(A+B) Cumul. End Month</th>

                  <th colSpan={3} className="border border-slate-900 p-1 text-center leading-tight">(A) Cumulative Prev. Month</th>
                  <th colSpan={3} className="border border-slate-900 p-1 text-center font-black leading-tight">(B) For the Month</th>
                  <th colSpan={3} className="border border-slate-900 p-1 text-center font-black bg-slate-100 leading-tight">(A+B) Cumul. End Month</th>
                </tr>
                <tr className="bg-slate-50 text-[7px] font-black">
                  <th className="border border-slate-900 p-1">M</th><th className="border border-slate-900 p-1">F</th><th className="border border-slate-900 p-1 bg-slate-100">T</th>
                  
                  <th className="border border-slate-900 p-1">M</th><th className="border border-slate-900 p-1">F</th><th className="border border-slate-900 p-1 bg-slate-200">T</th>
                  <th className="border border-slate-900 p-1">M</th><th className="border border-slate-900 p-1">F</th><th className="border border-slate-900 p-1 bg-slate-200">T</th>

                  <th className="border border-slate-900 p-1">M</th><th className="border border-slate-900 p-1">F</th><th className="border border-slate-900 p-1">T</th>
                  <th className="border border-slate-900 p-1">M</th><th className="border border-slate-900 p-1">F</th><th className="border border-slate-900 p-1">T</th>
                  <th className="border border-slate-900 p-1 bg-slate-200">M</th><th className="border border-slate-900 p-1 bg-slate-200">F</th><th className="border border-slate-900 p-1 bg-slate-200">T</th>

                  <th className="border border-slate-900 p-1">M</th><th className="border border-slate-900 p-1">F</th><th className="border border-slate-900 p-1">T</th>
                  <th className="border border-slate-900 p-1">M</th><th className="border border-slate-900 p-1">F</th><th className="border border-slate-900 p-1">T</th>
                  <th className="border border-slate-900 p-1 bg-slate-200">M</th><th className="border border-slate-900 p-1 bg-slate-200">F</th><th className="border border-slate-900 p-1 bg-slate-200">T</th>

                  <th className="border border-slate-900 p-1">M</th><th className="border border-slate-900 p-1">F</th><th className="border border-slate-900 p-1">T</th>
                  <th className="border border-slate-900 p-1">M</th><th className="border border-slate-900 p-1">F</th><th className="border border-slate-900 p-1">T</th>
                  <th className="border border-slate-900 p-1 bg-slate-200">M</th><th className="border border-slate-900 p-1 bg-slate-200">F</th><th className="border border-slate-900 p-1 bg-slate-200">T</th>
                </tr>
              </thead>
              <tbody>
                {reportData.map((row, idx) => (
                  <tr key={`sf4-row-${row.sectionId || row.sectionName || idx}-${idx}`} className="hover:bg-slate-50">
                    <td className="border border-slate-900 p-1 font-bold whitespace-nowrap">Gr. {row.gradeLevel} - {row.sectionName}</td>
                    
                    <td className="border border-slate-900 p-1 text-center">{row.maleEnrolment}</td>
                    <td className="border border-slate-900 p-1 text-center">{row.femaleEnrolment}</td>
                    <td className="border border-slate-900 p-1 text-center font-bold bg-slate-50">{row.maleEnrolment + row.femaleEnrolment}</td>
                    
                    <td className="border border-slate-900 p-1 text-center">{row.maleAvgAttendance.toFixed(2)}</td>
                    <td className="border border-slate-900 p-1 text-center">{row.femaleAvgAttendance.toFixed(2)}</td>
                    <td className="border border-slate-900 p-1 text-center font-bold bg-slate-50">{(row.maleAvgAttendance + row.femaleAvgAttendance).toFixed(2)}</td>

                    <td className="border border-slate-900 p-1 text-center">{row.maleAttendancePercentage.toFixed(2)}%</td>
                    <td className="border border-slate-900 p-1 text-center">{row.femaleAttendancePercentage.toFixed(2)}%</td>
                    <td className="border border-slate-900 p-1 text-center font-bold bg-slate-50">{((row.maleAvgAttendance + row.femaleAvgAttendance) / (row.maleEnrolment + row.femaleEnrolment || 1) * 100).toFixed(2)}%</td>
                    
                    <td className="border border-slate-900 p-1 text-center">{row.maleDroppedPrev}</td>
                    <td className="border border-slate-900 p-1 text-center">{row.femaleDroppedPrev}</td>
                    <td className="border border-slate-900 p-1 text-center">{row.maleDroppedPrev + row.femaleDroppedPrev}</td>
                    
                    <td className="border border-slate-900 p-1 text-center font-bold">{row.maleDroppedMonth}</td>
                    <td className="border border-slate-900 p-1 text-center font-bold">{row.femaleDroppedMonth}</td>
                    <td className="border border-slate-900 p-1 text-center font-bold">{row.maleDroppedMonth + row.femaleDroppedMonth}</td>

                    <td className="border border-slate-900 p-1 text-center bg-slate-50 font-black">{row.maleDroppedPrev + row.maleDroppedMonth}</td>
                    <td className="border border-slate-900 p-1 text-center bg-slate-50 font-black">{row.femaleDroppedPrev + row.femaleDroppedMonth}</td>
                    <td className="border border-slate-900 p-1 text-center bg-slate-100 font-black">{row.maleDroppedPrev + row.maleDroppedMonth + row.femaleDroppedPrev + row.femaleDroppedMonth}</td>
                    
                    <td className="border border-slate-900 p-1 text-center">{row.maleTransOutPrev}</td>
                    <td className="border border-slate-900 p-1 text-center">{row.femaleTransOutPrev}</td>
                    <td className="border border-slate-900 p-1 text-center">{row.maleTransOutPrev + row.femaleTransOutPrev}</td>
                    
                    <td className="border border-slate-900 p-1 text-center font-bold">{row.maleTransOutMonth}</td>
                    <td className="border border-slate-900 p-1 text-center font-bold">{row.femaleTransOutMonth}</td>
                    <td className="border border-slate-900 p-1 text-center font-bold">{row.maleTransOutMonth + row.femaleTransOutMonth}</td>

                    <td className="border border-slate-900 p-1 text-center bg-slate-50 font-black">{row.maleTransOutPrev + row.maleTransOutMonth}</td>
                    <td className="border border-slate-900 p-1 text-center bg-slate-50 font-black">{row.femaleTransOutPrev + row.femaleTransOutMonth}</td>
                    <td className="border border-slate-900 p-1 text-center bg-slate-100 font-black">{row.maleTransOutPrev + row.maleTransOutMonth + row.femaleTransOutPrev + row.femaleTransOutMonth}</td>
                    
                    <td className="border border-slate-900 p-1 text-center"><span className="text-[7px] text-emerald-800">{row.maleTransInPrev}</span> / <span className="text-[7px] text-teal-700">{row.maleLatePrev}</span><br/><span className="font-bold">{row.maleTransInPrev + row.maleLatePrev}</span></td>
                    <td className="border border-slate-900 p-1 text-center"><span className="text-[7px] text-emerald-800">{row.femaleTransInPrev}</span> / <span className="text-[7px] text-teal-700">{row.femaleLatePrev}</span><br/><span className="font-bold">{row.femaleTransInPrev + row.femaleLatePrev}</span></td>
                    <td className="border border-slate-900 p-1 text-center bg-slate-50 font-black">{row.maleTransInPrev + row.maleLatePrev + row.femaleTransInPrev + row.femaleLatePrev}</td>

                    <td className="border border-slate-900 p-1 text-center"><span className="text-[7px] text-emerald-800">{row.maleTransInMonth}</span> / <span className="text-[7px] text-teal-700">{row.maleLateMonth}</span><br/><span className="font-bold">{row.maleTransInMonth + row.maleLateMonth}</span></td>
                    <td className="border border-slate-900 p-1 text-center"><span className="text-[7px] text-emerald-800">{row.femaleTransInMonth}</span> / <span className="text-[7px] text-teal-700">{row.femaleLateMonth}</span><br/><span className="font-bold">{row.femaleTransInMonth + row.femaleLateMonth}</span></td>
                    <td className="border border-slate-900 p-1 text-center bg-slate-50 font-black">{row.maleTransInMonth + row.maleLateMonth + row.femaleTransInMonth + row.femaleLateMonth}</td>

                    <td className="border border-slate-900 p-1 text-center bg-slate-100 font-black">{row.maleTransInPrev + row.maleTransInMonth + row.maleLatePrev + row.maleLateMonth}</td>
                    <td className="border border-slate-900 p-1 text-center bg-slate-100 font-black">{row.femaleTransInPrev + row.femaleTransInMonth + row.femaleLatePrev + row.femaleLateMonth}</td>
                    <td className="border border-slate-900 p-1 text-center bg-slate-200 font-black">{row.maleTransInPrev + row.maleTransInMonth + row.maleLatePrev + row.maleLateMonth + row.femaleTransInPrev + row.femaleTransInMonth + row.femaleLatePrev + row.femaleLateMonth}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-100 font-black">
                  <td className="border border-slate-900 p-1 uppercase">School Total</td>
                  <td className="border border-slate-900 p-1 text-center">{reportData.reduce((s, r) => s + r.maleEnrolment, 0)}</td>
                  <td className="border border-slate-900 p-1 text-center">{reportData.reduce((s, r) => s + r.femaleEnrolment, 0)}</td>
                  <td className="border border-slate-900 p-1 text-center underline font-bold">{reportData.reduce((s, r) => s + r.maleEnrolment + r.femaleEnrolment, 0)}</td>
                  
                  <td className="border border-slate-900 p-1 text-center">{(reportData.reduce((s, r) => s + r.maleAvgAttendance, 0)).toFixed(2)}</td>
                  <td className="border border-slate-900 p-1 text-center">{(reportData.reduce((s, r) => s + r.femaleAvgAttendance, 0)).toFixed(2)}</td>
                  <td className="border border-slate-900 p-1 text-center underline">{(reportData.reduce((s, r) => s + r.maleAvgAttendance + r.femaleAvgAttendance, 0)).toFixed(2)}</td>

                  <td className="border border-slate-900 p-1 text-center">{(reportData.reduce((s, r) => s + r.maleAvgAttendance, 0) / (reportData.reduce((s, r) => s + r.maleEnrolment, 0) || 1) * 100).toFixed(2)}%</td>
                  <td className="border border-slate-900 p-1 text-center">{(reportData.reduce((s, r) => s + r.femaleAvgAttendance, 0) / (reportData.reduce((s, r) => s + r.femaleEnrolment, 0) || 1) * 100).toFixed(2)}%</td>
                  <td className="border border-slate-900 p-1 text-center underline">{(reportData.reduce((s, r) => s + r.maleAvgAttendance + r.femaleAvgAttendance, 0) / (reportData.reduce((s, r) => s + r.maleEnrolment + r.femaleEnrolment, 0) || 1) * 100).toFixed(2)}%</td>
                  
                  <td className="border border-slate-900 p-1 text-center">{reportData.reduce((s, r) => s + r.maleDroppedPrev, 0)}</td>
                  <td className="border border-slate-900 p-1 text-center">{reportData.reduce((s, r) => s + r.femaleDroppedPrev, 0)}</td>
                  <td className="border border-slate-900 p-1 text-center">{reportData.reduce((s, r) => s + r.maleDroppedPrev + r.femaleDroppedPrev, 0)}</td>
                  
                  <td className="border border-slate-900 p-1 text-center">{reportData.reduce((s, r) => s + r.maleDroppedMonth, 0)}</td>
                  <td className="border border-slate-900 p-1 text-center">{reportData.reduce((s, r) => s + r.femaleDroppedMonth, 0)}</td>
                  <td className="border border-slate-900 p-1 text-center">{reportData.reduce((s, r) => s + r.maleDroppedMonth + r.femaleDroppedMonth, 0)}</td>

                  <td className="border border-slate-900 p-1 text-center bg-slate-200">{reportData.reduce((s, r) => s + r.maleDroppedPrev + r.maleDroppedMonth, 0)}</td>
                  <td className="border border-slate-900 p-1 text-center bg-slate-200">{reportData.reduce((s, r) => s + r.femaleDroppedPrev + r.femaleDroppedMonth, 0)}</td>
                  <td className="border border-slate-900 p-1 text-center bg-slate-300">{reportData.reduce((s, r) => s + r.maleDroppedPrev + r.maleDroppedMonth + r.femaleDroppedPrev + r.femaleDroppedMonth, 0)}</td>
                  
                  <td className="border border-slate-900 p-1 text-center">{reportData.reduce((s, r) => s + r.maleTransOutPrev, 0)}</td>
                  <td className="border border-slate-900 p-1 text-center">{reportData.reduce((s, r) => s + r.femaleTransOutPrev, 0)}</td>
                  <td className="border border-slate-900 p-1 text-center">{reportData.reduce((s, r) => s + r.maleTransOutPrev + r.femaleTransOutPrev, 0)}</td>
                  
                  <td className="border border-slate-900 p-1 text-center">{reportData.reduce((s, r) => s + r.maleTransOutMonth, 0)}</td>
                  <td className="border border-slate-900 p-1 text-center">{reportData.reduce((s, r) => s + r.femaleTransOutMonth, 0)}</td>
                  <td className="border border-slate-900 p-1 text-center">{reportData.reduce((s, r) => s + r.maleTransOutMonth + r.femaleTransOutMonth, 0)}</td>

                  <td className="border border-slate-900 p-1 text-center bg-slate-200">{reportData.reduce((s, r) => s + r.maleTransOutPrev + r.maleTransOutMonth, 0)}</td>
                  <td className="border border-slate-900 p-1 text-center bg-slate-200">{reportData.reduce((s, r) => s + r.femaleTransOutPrev + r.femaleTransOutMonth, 0)}</td>
                  <td className="border border-slate-900 p-1 text-center bg-slate-300">{reportData.reduce((s, r) => s + r.maleTransOutPrev + r.maleTransOutMonth + r.femaleTransOutPrev + r.femaleTransOutMonth, 0)}</td>
                  
                  <td className="border border-slate-900 p-1 text-center"><span className="text-[7px] font-normal text-emerald-800">{reportData.reduce((s, r) => s + r.maleTransInPrev, 0)}</span> / <span className="text-[7px] font-normal text-teal-700">{reportData.reduce((s, r) => s + r.maleLatePrev, 0)}</span><br/>{reportData.reduce((s, r) => s + r.maleTransInPrev + r.maleLatePrev, 0)}</td>
                  <td className="border border-slate-900 p-1 text-center"><span className="text-[7px] font-normal text-emerald-800">{reportData.reduce((s, r) => s + r.femaleTransInPrev, 0)}</span> / <span className="text-[7px] font-normal text-teal-700">{reportData.reduce((s, r) => s + r.femaleLatePrev, 0)}</span><br/>{reportData.reduce((s, r) => s + r.femaleTransInPrev + r.femaleLatePrev, 0)}</td>
                  <td className="border border-slate-900 p-1 text-center whitespace-nowrap"><span className="text-[7px] font-normal text-slate-500">{reportData.reduce((s, r) => s + r.maleTransInPrev + r.femaleTransInPrev, 0)} / {reportData.reduce((s, r) => s + r.maleLatePrev + r.femaleLatePrev, 0)}</span><br/>{reportData.reduce((s, r) => s + r.maleTransInPrev + r.femaleTransInPrev + r.maleLatePrev + r.femaleLatePrev, 0)}</td>

                  <td className="border border-slate-900 p-1 text-center"><span className="text-[7px] font-normal text-emerald-800">{reportData.reduce((s, r) => s + r.maleTransInMonth, 0)}</span> / <span className="text-[7px] font-normal text-teal-700">{reportData.reduce((s, r) => s + r.maleLateMonth, 0)}</span><br/>{reportData.reduce((s, r) => s + r.maleTransInMonth + r.maleLateMonth, 0)}</td>
                  <td className="border border-slate-900 p-1 text-center"><span className="text-[7px] font-normal text-emerald-800">{reportData.reduce((s, r) => s + r.femaleTransInMonth, 0)}</span> / <span className="text-[7px] font-normal text-teal-700">{reportData.reduce((s, r) => s + r.femaleLateMonth, 0)}</span><br/>{reportData.reduce((s, r) => s + r.femaleTransInMonth + r.femaleLateMonth, 0)}</td>
                  <td className="border border-slate-900 p-1 text-center whitespace-nowrap"><span className="text-[7px] font-normal text-slate-500">{reportData.reduce((s, r) => s + r.maleTransInMonth + r.femaleTransInMonth, 0)} / {reportData.reduce((s, r) => s + r.maleLateMonth + r.femaleLateMonth, 0)}</span><br/>{reportData.reduce((s, r) => s + r.maleTransInMonth + r.femaleTransInMonth + r.maleLateMonth + r.femaleLateMonth, 0)}</td>

                  <td className="border border-slate-900 p-1 text-center bg-slate-200">{reportData.reduce((s, r) => s + r.maleTransInPrev + r.maleTransInMonth + r.maleLatePrev + r.maleLateMonth, 0)}</td>
                  <td className="border border-slate-900 p-1 text-center bg-slate-200">{reportData.reduce((s, r) => s + r.femaleTransInPrev + r.femaleTransInMonth + r.femaleLatePrev + r.femaleLateMonth, 0)}</td>
                  <td className="border border-slate-900 p-1 text-center bg-slate-300">{reportData.reduce((s, r) => s + r.maleTransInPrev + r.maleTransInMonth + r.femaleTransInPrev + r.femaleTransInMonth + r.maleLatePrev + r.maleLateMonth + r.femaleLatePrev + r.femaleLateMonth, 0)}</td>
                </tr>
              </tfoot>
            </table>
            
            <div className="mt-12 grid grid-cols-2 gap-12 text-[11px] font-bold">
              <div className="text-center space-y-8">
                <p>Prepared by:</p>
                <div className="border-b border-slate-900 mx-auto w-64 min-h-[20px] pb-1">{systemAdminName || ' '}</div>
                <p className="uppercase text-[9px] text-slate-500">System Admin</p>
              </div>
              <div className="text-center space-y-8">
                <p>Submitted to:</p>
                <div className="border-b border-slate-900 mx-auto w-64 min-h-[20px] pb-1">{schoolHeadName || ' '}</div>
                <p className="uppercase text-[9px] text-slate-500">School Head</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {selectedCategory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm print:hidden">
          <div className="bg-white rounded-xl w-full max-w-2xl max-h-[80vh] flex flex-col overflow-hidden border border-slate-200/90 dark:bg-slate-900 dark:border-slate-800">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/90 bg-white dark:bg-slate-900 dark:border-slate-800">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  {selectedCategory === 'dropped' ? 'Dropped Out Learners' :
                   selectedCategory === 'transOut' ? 'Transferred Out Learners' :
                   selectedCategory === 'transIn' ? 'Transferred In Learners' :
                   'Late Enrollees'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  {currentMonthData?.month} {currentMonthData?.year} · SY {currentMonthData?.schoolYear}
                </p>
              </div>
              <button onClick={() => setSelectedCategory(null)} className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 dark:hover:text-slate-200 rounded-lg transition-colors cursor-pointer">
                <X size={18} />
              </button>
            </div>
            <div className="p-5 overflow-y-auto bg-white dark:bg-slate-900 flex-1">
              {categoryStudents.length === 0 ? (
                <div className="text-center py-12 text-slate-500 dark:text-slate-400">
                  <p className="text-sm font-medium">No learners found</p>
                  <p className="text-xs mt-1">There are no records for this category in the selected month.</p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200/90 dark:border-slate-800 rounded-lg overflow-hidden">
                   {categoryStudents.map((item, idx) => (
                      <div key={`cat-stu-${item.student.id || idx}-${idx}`} className="flex items-center justify-between px-4 py-3 bg-white hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-800/60 transition-colors">
                        <div className="flex items-center gap-3">
                          <div className={`w-9 h-9 rounded-lg flex items-center justify-center font-semibold text-xs shrink-0 ${
                            item.student.sex?.toLowerCase() === 'female' || item.student.sex?.toLowerCase() === 'f' 
                              ? 'bg-rose-50 text-rose-700 border border-rose-200/80 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900' 
                              : 'bg-blue-50 text-blue-700 border border-blue-200/80 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-900'
                          }`}>
                             {((item.student.lastName || item.student.name || '?')[0]).toUpperCase()}
                          </div>
                          <div>
                            <p className="text-sm font-semibold text-slate-900 dark:text-white">
                               {item.student.lastName ? `${item.student.lastName}, ${item.student.firstName} ${item.student.middleName || ''}` : item.student.name}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                              Grade {item.gradeLevel} - {item.sectionName} · {item.student.sex || 'Unknown'}
                              {item.student.dropoutDate && (item.student.status === 'Dropped Out' || item.student.status === 'Transferred Out') && (
                                <span className="ml-1.5 text-indigo-600 dark:text-indigo-400">· {formatShortDate(item.student.dropoutDate)}{item.student.dropoutReason ? ` - ${item.student.dropoutReason}` : ''}</span>
                              )}
                              {item.student.dateOfFirstAttendance && (selectedCategory === 'transIn' || selectedCategory === 'late') && (
                                <span className="ml-1.5 text-emerald-600 dark:text-emerald-400">· FOA: {formatShortDate(item.student.dateOfFirstAttendance)}</span>
                              )}
                            </p>
                          </div>
                        </div>
                      </div>
                   ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Full-Screen Landscape Print Modal matching School Form 2 */}
      <AnimatePresence>
        {isPrintModalOpen && currentMonthData && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[200] bg-slate-50 overflow-y-auto flex flex-col font-sans text-slate-800 print-modal-container"
          >
            <style dangerouslySetInnerHTML={{ __html: `
              @page { size: A4 landscape; margin: 4mm; }
              @media screen {
                .print-card-sf4 { background: #fff; }
              }
              @media print {
                html, body, #root { width: 100% !important; max-width: none !important; margin: 0 !important; padding: 0 !important; background: white !important; }
                body { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
                .print-modal-container { position: static !important; inset: auto !important; display: block !important; width: 100% !important; max-width: none !important; height: auto !important; min-height: 0 !important; overflow: visible !important; background: white !important; }
                .print-modal-container > *:not(style) { display: block !important; width: 100% !important; max-width: none !important; min-width: 0 !important; flex: none !important; }
                .print-card-sf4 { display: block !important; width: 100% !important; min-width: 100% !important; max-width: none !important; min-height: 0 !important; height: auto !important; margin: 0 !important; padding: 0 !important; box-sizing: border-box !important; box-shadow: none !important; border: none !important; border-radius: 0 !important; overflow: visible !important; }
                .print-card-sf4 table { width: 100% !important; max-width: 100% !important; table-layout: fixed !important; border-collapse: collapse !important; }
                .print-card-sf4 thead { display: table-header-group; }
                .print-card-sf4 tr { break-inside: avoid; page-break-inside: avoid; }
                .print-card-sf4 * { box-sizing: border-box !important; }
                .print-hidden, .print\\:hidden, button { display: none !important; }
              }
            `}} />

            {/* STICKY TOP BAR */}
            <div className="sticky top-0 z-[210] bg-slate-900 text-white px-5 py-3.5 sm:px-8 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 border-b border-slate-800 print:hidden shrink-0">
              <div className="flex flex-col min-w-0">
                <h2 className="text-sm font-semibold text-white truncate">School Form 4 (SF4) — Monthly Learner Movement and Attendance</h2>
                <p className="text-xs text-slate-400 mt-0.5 truncate tabular-nums">
                  School: <span className="text-slate-200 font-medium">{school?.name || ''}</span> · Month: <span className="text-slate-200 font-medium">{currentMonthData.month} {currentMonthData.year}</span>
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap shrink-0">
                <button 
                  onClick={handlePrintNewWindow}
                  className="h-9 px-3.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-semibold text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Printer size={14} />
                  Print Now
                </button>
                <button
                  onClick={handlePrintNewWindow}
                  title="Open the browser print dialog, then choose Save as PDF"
                  className="h-9 px-3.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download size={14} />
                  Save as PDF
                </button>
                <button 
                  onClick={() => setIsPrintModalOpen(false)}
                  className="h-9 px-3.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white rounded-lg font-semibold text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <X size={14} />
                  Close Page
                </button>
              </div>
            </div>

            {/* PRINT WRAPPER */}
            <div className="flex-1 flex flex-col items-center justify-start py-8 overflow-y-auto bg-slate-100 gap-10 print:bg-white print:p-0 print:overflow-visible print:block w-full">
              <motion.div
                initial={{ scale: 0.98, opacity: 0, y: 15 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                className="flex flex-col gap-8 print:gap-0 print:block print:transform-none select-none shadow-xl border border-slate-200/50 rounded-lg p-2 bg-white/50 print:border-0 print:p-0 print:bg-transparent"
              >
                {/* PRINT PAGE CARD */}
                <div id="sf4-print-card" className="bg-white w-full max-w-none min-h-[200mm] p-0 shadow-2xl rounded text-black border border-black flex flex-col box-border print:w-full print:max-w-none print:min-h-0 print:shadow-none print:m-0 print:p-0 print:border-0 print:rounded-none border-collapse print-card-sf4">
                  
                  {/* Header Section */}
                  <div className="text-center mb-4">
                    <h1 className="font-black text-[12pt] uppercase leading-none">Monthly Learner Movement and Attendance Report</h1>
                    <p className="text-[7pt] tracking-tight italic mt-1 font-bold text-slate-600 leading-none">(School Form 4)</p>
                  </div>

                  {/* Info Row block */}
                  <div className="grid grid-cols-4 gap-x-4 gap-y-2 text-[7.5pt] font-black mb-3 uppercase leading-none">
                    <div className="flex gap-1 items-end"><span>School ID:</span> <span className="border-b border-black flex-1 text-center font-bold pb-0.5">{schoolId}</span></div>
                    <div className="flex gap-1 items-end"><span>Region:</span> <span className="border-b border-black flex-1 text-center font-bold pb-0.5">{school?.region || ''}</span></div>
                    <div className="flex gap-1 items-end"><span>Division:</span> <span className="border-b border-black flex-1 text-center font-bold pb-0.5">{school?.division || ''}</span></div>
                    <div className="flex gap-1 items-end"><span>District:</span> <span className="border-b border-black flex-1 text-center font-bold pb-0.5">{school?.district || ''}</span></div>
                    
                    <div className="flex gap-1 items-end col-span-2"><span>School Name:</span> <span className="border-b border-black flex-1 text-center font-bold pb-0.5">{school?.name || ''}</span></div>
                    <div className="flex gap-1 items-end"><span>School Year:</span> <span className="border-b border-black flex-1 text-center font-bold pb-0.5">{currentMonthData.schoolYear}</span></div>
                    <div className="flex gap-1 items-end"><span>Month / Year:</span> <span className="border-b border-black flex-1 text-center text-indigo-700 font-bold pb-0.5">{currentMonthData.month} {currentMonthData.year}</span></div>
                  </div>

                  {/* Table Section */}
                  <div className="w-full overflow-visible">
                    <table className="w-full border-collapse border border-black text-[6.5px] leading-tight print:text-[6.5px]">
                      <thead>
                        <tr className="bg-slate-100 font-bold">
                          <th rowSpan={3} className="border border-black p-1 text-left">Grade Level & Section</th>
                          <th colSpan={3} rowSpan={2} className="border border-black p-1 text-center uppercase font-black">Enrolment</th>
                          <th colSpan={6} className="border border-black p-1 text-center uppercase font-black bg-slate-50">Attendance</th>
                          <th colSpan={9} className="border border-black p-1 text-center uppercase font-black bg-slate-50">NLPA (Dropped Out)</th>
                          <th colSpan={9} className="border border-black p-1 text-center uppercase font-black bg-slate-50">Transferred Out</th>
                          <th colSpan={9} className="border border-black p-1 text-center uppercase font-black bg-slate-50">Transferred In / Late Enrollees</th>
                        </tr>
                        <tr className="bg-slate-100 font-bold">
                          <th colSpan={3} className="border border-black p-0.5 text-center">Daily Average</th>
                          <th colSpan={3} className="border border-black p-0.5 text-center font-black">Percentage</th>
                          
                          <th colSpan={3} className="border border-black p-0.5 text-center leading-tight">(A) Cum. Prev</th>
                          <th colSpan={3} className="border border-black p-0.5 text-center font-black leading-tight">(B) This Month</th>
                          <th colSpan={3} className="border border-black p-0.5 text-center font-black bg-slate-200 leading-tight">(A+B) Total</th>

                          <th colSpan={3} className="border border-black p-0.5 text-center leading-tight">(A) Cum. Prev</th>
                          <th colSpan={3} className="border border-black p-0.5 text-center font-black leading-tight">(B) This Month</th>
                          <th colSpan={3} className="border border-black p-0.5 text-center font-black bg-slate-200 leading-tight">(A+B) Total</th>

                          <th colSpan={3} className="border border-black p-0.5 text-center leading-tight">(A) Cum. Prev</th>
                          <th colSpan={3} className="border border-black p-0.5 text-center font-black leading-tight">(B) This Month</th>
                          <th colSpan={3} className="border border-black p-0.5 text-center font-black bg-slate-200 leading-tight">(A+B) Total</th>
                        </tr>
                        <tr className="bg-slate-100 text-[6px] font-black">
                          <th className="border border-black p-0.5">M</th><th className="border border-black p-0.5">F</th><th className="border border-black p-0.5 bg-slate-200">T</th>
                          
                          <th className="border border-black p-0.5">M</th><th className="border border-black p-0.5">F</th><th className="border border-black p-0.5 bg-slate-200">T</th>
                          <th className="border border-black p-0.5">M</th><th className="border border-black p-0.5">F</th><th className="border border-black p-0.5 bg-slate-200">T</th>

                          <th className="border border-black p-0.5">M</th><th className="border border-black p-0.5">F</th><th className="border border-black p-0.5">T</th>
                          <th className="border border-black p-0.5">M</th><th className="border border-black p-0.5">F</th><th className="border border-black p-0.5">T</th>
                          <th className="border border-black p-0.5 bg-slate-200">M</th><th className="border border-black p-0.5 bg-slate-200">F</th><th className="border border-black p-0.5 bg-slate-200">T</th>

                          <th className="border border-black p-0.5">M</th><th className="border border-black p-0.5">F</th><th className="border border-black p-0.5">T</th>
                          <th className="border border-black p-0.5">M</th><th className="border border-black p-0.5">F</th><th className="border border-black p-0.5">T</th>
                          <th className="border border-black p-0.5 bg-slate-200">M</th><th className="border border-black p-0.5 bg-slate-200">F</th><th className="border border-black p-0.5 bg-slate-200">T</th>

                          <th className="border border-black p-0.5">M</th><th className="border border-black p-0.5">F</th><th className="border border-black p-0.5">T</th>
                          <th className="border border-black p-0.5">M</th><th className="border border-black p-0.5">F</th><th className="border border-black p-0.5">T</th>
                          <th className="border border-black p-0.5 bg-slate-200">M</th><th className="border border-black p-0.5 bg-slate-200">F</th><th className="border border-black p-0.5 bg-slate-200">T</th>
                        </tr>
                      </thead>
                      <tbody>
                        {reportData.map((row, idx) => (
                          <tr key={`sf4-print-row-${row.sectionId || row.sectionName || idx}-${idx}`} className="hover:bg-slate-50">
                            <td className="border border-black p-0.5 font-bold whitespace-nowrap">Gr. {row.gradeLevel} - {row.sectionName}</td>
                            
                            <td className="border border-black p-0.5 text-center">{row.maleEnrolment}</td>
                            <td className="border border-black p-0.5 text-center">{row.femaleEnrolment}</td>
                            <td className="border border-black p-0.5 text-center font-bold bg-slate-50">{row.maleEnrolment + row.femaleEnrolment}</td>
                            
                            <td className="border border-black p-0.5 text-center">{row.maleAvgAttendance.toFixed(2)}</td>
                            <td className="border border-black p-0.5 text-center">{row.femaleAvgAttendance.toFixed(2)}</td>
                            <td className="border border-black p-0.5 text-center font-bold bg-slate-50">{(row.maleAvgAttendance + row.femaleAvgAttendance).toFixed(2)}</td>

                            <td className="border border-black p-0.5 text-center">{row.maleAttendancePercentage.toFixed(2)}%</td>
                            <td className="border border-black p-0.5 text-center">{row.femaleAttendancePercentage.toFixed(2)}%</td>
                            <td className="border border-black p-0.5 text-center font-bold bg-slate-50">{((row.maleAvgAttendance + row.femaleAvgAttendance) / (row.maleEnrolment + row.femaleEnrolment || 1) * 100).toFixed(2)}%</td>
                            
                            <td className="border border-black p-0.5 text-center">{row.maleDroppedPrev}</td>
                            <td className="border border-black p-0.5 text-center">{row.femaleDroppedPrev}</td>
                            <td className="border border-black p-0.5 text-center">{row.maleDroppedPrev + row.femaleDroppedPrev}</td>
                            
                            <td className="border border-black p-0.5 text-center font-bold">{row.maleDroppedMonth}</td>
                            <td className="border border-black p-0.5 text-center font-bold">{row.femaleDroppedMonth}</td>
                            <td className="border border-black p-0.5 text-center font-bold">{row.maleDroppedMonth + row.femaleDroppedMonth}</td>

                            <td className="border border-black p-0.5 text-center bg-slate-50 font-black">{row.maleDroppedPrev + row.maleDroppedMonth}</td>
                            <td className="border border-black p-0.5 text-center bg-slate-50 font-black">{row.femaleDroppedPrev + row.femaleDroppedMonth}</td>
                            <td className="border border-black p-0.5 text-center bg-slate-100 font-black">{row.maleDroppedPrev + row.maleDroppedMonth + row.femaleDroppedPrev + row.femaleDroppedMonth}</td>
                            
                            <td className="border border-black p-0.5 text-center">{row.maleTransOutPrev}</td>
                            <td className="border border-black p-0.5 text-center">{row.femaleTransOutPrev}</td>
                            <td className="border border-black p-0.5 text-center">{row.maleTransOutPrev + row.femaleTransOutPrev}</td>
                            
                            <td className="border border-black p-0.5 text-center font-bold">{row.maleTransOutMonth}</td>
                            <td className="border border-black p-0.5 text-center font-bold">{row.femaleTransOutMonth}</td>
                            <td className="border border-black p-0.5 text-center font-bold">{row.maleTransOutMonth + row.femaleTransOutMonth}</td>

                            <td className="border border-black p-0.5 text-center bg-slate-50 font-black">{row.maleTransOutPrev + row.maleTransOutMonth}</td>
                            <td className="border border-black p-0.5 text-center bg-slate-50 font-black">{row.femaleTransOutPrev + row.femaleTransOutMonth}</td>
                            <td className="border border-black p-0.5 text-center bg-slate-100 font-black">{row.maleTransOutPrev + row.maleTransOutMonth + row.femaleTransOutPrev + row.femaleTransOutMonth}</td>
                            
                            <td className="border border-black p-0.5 text-center"><span className="text-[6px] text-emerald-800">{row.maleTransInPrev}</span>/<span className="text-[6px] text-teal-700">{row.maleLatePrev}</span><br/><span className="font-bold">{row.maleTransInPrev + row.maleLatePrev}</span></td>
                            <td className="border border-black p-0.5 text-center"><span className="text-[6px] text-emerald-800">{row.femaleTransInPrev}</span>/<span className="text-[6px] text-teal-700">{row.femaleLatePrev}</span><br/><span className="font-bold">{row.femaleTransInPrev + row.femaleLatePrev}</span></td>
                            <td className="border border-black p-0.5 text-center bg-slate-50 font-black">{row.maleTransInPrev + row.maleLatePrev + row.femaleTransInPrev + row.femaleLatePrev}</td>

                            <td className="border border-black p-0.5 text-center"><span className="text-[6px] text-emerald-800">{row.maleTransInMonth}</span>/<span className="text-[6px] text-teal-700">{row.maleLateMonth}</span><br/><span className="font-bold">{row.maleTransInMonth + row.maleLateMonth}</span></td>
                            <td className="border border-black p-0.5 text-center"><span className="text-[6px] text-emerald-800">{row.femaleTransInMonth}</span>/<span className="text-[6px] text-teal-700">{row.femaleLateMonth}</span><br/><span className="font-bold">{row.femaleTransInMonth + row.femaleLateMonth}</span></td>
                            <td className="border border-black p-0.5 text-center bg-slate-50 font-black">{row.maleTransInMonth + row.maleLateMonth + row.femaleTransInMonth + row.femaleLateMonth}</td>

                            <td className="border border-black p-0.5 text-center bg-slate-100 font-black">{row.maleTransInPrev + row.maleTransInMonth + row.maleLatePrev + row.maleLateMonth}</td>
                            <td className="border border-black p-0.5 text-center bg-slate-100 font-black">{row.femaleTransInPrev + row.femaleTransInMonth + row.femaleLatePrev + row.femaleLateMonth}</td>
                            <td className="border border-black p-0.5 text-center bg-slate-200 font-black">{row.maleTransInPrev + row.maleTransInMonth + row.maleLatePrev + row.maleLateMonth + row.femaleTransInPrev + row.femaleTransInMonth + row.femaleLatePrev + row.femaleLateMonth}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="bg-slate-100 font-black text-center">
                          <td className="border border-black p-0.5 text-left uppercase">School Total</td>
                          <td className="border border-black p-0.5">{reportData.reduce((s, r) => s + r.maleEnrolment, 0)}</td>
                          <td className="border border-black p-0.5">{reportData.reduce((s, r) => s + r.femaleEnrolment, 0)}</td>
                          <td className="border border-black p-0.5 underline font-bold">{reportData.reduce((s, r) => s + r.maleEnrolment + r.femaleEnrolment, 0)}</td>
                          
                          <td className="border border-black p-0.5">{(reportData.reduce((s, r) => s + r.maleAvgAttendance, 0)).toFixed(2)}</td>
                          <td className="border border-black p-0.5">{(reportData.reduce((s, r) => s + r.femaleAvgAttendance, 0)).toFixed(2)}</td>
                          <td className="border border-black p-0.5 underline">{(reportData.reduce((s, r) => s + r.maleAvgAttendance + r.femaleAvgAttendance, 0)).toFixed(2)}</td>

                          <td className="border border-black p-0.5">{(reportData.reduce((s, r) => s + r.maleAvgAttendance, 0) / (reportData.reduce((s, r) => s + r.maleEnrolment, 0) || 1) * 100).toFixed(2)}%</td>
                          <td className="border border-black p-0.5">{(reportData.reduce((s, r) => s + r.femaleAvgAttendance, 0) / (reportData.reduce((s, r) => s + r.femaleEnrolment, 0) || 1) * 100).toFixed(2)}%</td>
                          <td className="border border-black p-0.5 underline">{(reportData.reduce((s, r) => s + r.maleAvgAttendance + r.femaleAvgAttendance, 0) / (reportData.reduce((s, r) => s + r.maleEnrolment + r.femaleEnrolment, 0) || 1) * 100).toFixed(2)}%</td>
                          
                          <td className="border border-black p-0.5">{reportData.reduce((s, r) => s + r.maleDroppedPrev, 0)}</td>
                          <td className="border border-black p-0.5">{reportData.reduce((s, r) => s + r.femaleDroppedPrev, 0)}</td>
                          <td className="border border-black p-0.5">{reportData.reduce((s, r) => s + r.maleDroppedPrev + r.femaleDroppedPrev, 0)}</td>
                          
                          <td className="border border-black p-0.5">{reportData.reduce((s, r) => s + r.maleDroppedMonth, 0)}</td>
                          <td className="border border-black p-0.5">{reportData.reduce((s, r) => s + r.femaleDroppedMonth, 0)}</td>
                          <td className="border border-black p-0.5">{reportData.reduce((s, r) => s + r.maleDroppedMonth + r.femaleDroppedMonth, 0)}</td>

                          <td className="border border-black p-0.5 bg-slate-200">{reportData.reduce((s, r) => s + r.maleDroppedPrev + r.maleDroppedMonth, 0)}</td>
                          <td className="border border-black p-0.5 bg-slate-200">{reportData.reduce((s, r) => s + r.femaleDroppedPrev + r.femaleDroppedMonth, 0)}</td>
                          <td className="border border-black p-0.5 bg-slate-300">{reportData.reduce((s, r) => s + r.maleDroppedPrev + r.maleDroppedMonth + r.femaleDroppedPrev + r.femaleDroppedMonth, 0)}</td>
                          
                          <td className="border border-black p-0.5">{reportData.reduce((s, r) => s + r.maleTransOutPrev, 0)}</td>
                          <td className="border border-black p-0.5">{reportData.reduce((s, r) => s + r.femaleTransOutPrev, 0)}</td>
                          <td className="border border-black p-0.5">{reportData.reduce((s, r) => s + r.maleTransOutPrev + r.femaleTransOutPrev, 0)}</td>
                          
                          <td className="border border-black p-0.5">{reportData.reduce((s, r) => s + r.maleTransOutMonth, 0)}</td>
                          <td className="border border-black p-0.5">{reportData.reduce((s, r) => s + r.femaleTransOutMonth, 0)}</td>
                          <td className="border border-black p-0.5">{reportData.reduce((s, r) => s + r.maleTransOutMonth + r.femaleTransOutMonth, 0)}</td>

                          <td className="border border-black p-0.5 bg-slate-200">{reportData.reduce((s, r) => s + r.maleTransOutPrev + r.maleTransOutMonth, 0)}</td>
                          <td className="border border-black p-0.5 bg-slate-200">{reportData.reduce((s, r) => s + r.femaleTransOutPrev + r.femaleTransOutMonth, 0)}</td>
                          <td className="border border-black p-0.5 bg-slate-300">{reportData.reduce((s, r) => s + r.maleTransOutPrev + r.maleTransOutMonth + r.femaleTransOutPrev + r.femaleTransOutMonth, 0)}</td>
                          
                          <td className="border border-black p-0.5"><span className="text-[6px] font-normal text-emerald-800">{reportData.reduce((s, r) => s + r.maleTransInPrev, 0)}</span> / <span className="text-[6px] font-normal text-teal-700">{reportData.reduce((s, r) => s + r.maleLatePrev, 0)}</span><br/>{reportData.reduce((s, r) => s + r.maleTransInPrev + r.maleLatePrev, 0)}</td>
                          <td className="border border-black p-0.5"><span className="text-[6px] font-normal text-emerald-800">{reportData.reduce((s, r) => s + r.femaleTransInPrev, 0)}</span> / <span className="text-[6px] font-normal text-teal-700">{reportData.reduce((s, r) => s + r.femaleLatePrev, 0)}</span><br/>{reportData.reduce((s, r) => s + r.femaleTransInPrev + r.femaleLatePrev, 0)}</td>
                          <td className="border border-black p-0.5 whitespace-nowrap"><span className="text-[6px] font-normal text-slate-500">{reportData.reduce((s, r) => s + r.maleTransInPrev + r.femaleTransInPrev, 0)} / {reportData.reduce((s, r) => s + r.maleLatePrev + r.femaleLatePrev, 0)}</span><br/>{reportData.reduce((s, r) => s + r.maleTransInPrev + r.femaleTransInPrev + r.maleLatePrev + r.femaleLatePrev, 0)}</td>

                          <td className="border border-black p-0.5"><span className="text-[6px] font-normal text-emerald-800">{reportData.reduce((s, r) => s + r.maleTransInMonth, 0)}</span> / <span className="text-[6px] font-normal text-teal-700">{reportData.reduce((s, r) => s + r.maleLateMonth, 0)}</span><br/>{reportData.reduce((s, r) => s + r.maleTransInMonth + r.maleLateMonth, 0)}</td>
                          <td className="border border-black p-0.5"><span className="text-[6px] font-normal text-emerald-800">{reportData.reduce((s, r) => s + r.femaleTransInMonth, 0)}</span> / <span className="text-[6px] font-normal text-teal-700">{reportData.reduce((s, r) => s + r.femaleLateMonth, 0)}</span><br/>{reportData.reduce((s, r) => s + r.femaleTransInMonth + r.femaleLateMonth, 0)}</td>
                          <td className="border border-black p-0.5 whitespace-nowrap"><span className="text-[6px] font-normal text-slate-500">{reportData.reduce((s, r) => s + r.maleTransInMonth + r.femaleTransInMonth, 0)} / {reportData.reduce((s, r) => s + r.maleLateMonth + r.femaleLateMonth, 0)}</span><br/>{reportData.reduce((s, r) => s + r.maleTransInMonth + r.femaleTransInMonth + r.maleLateMonth + r.femaleLateMonth, 0)}</td>

                          <td className="border border-black p-0.5 bg-slate-200">{reportData.reduce((s, r) => s + r.maleTransInPrev + r.maleTransInMonth + r.maleLatePrev + r.maleLateMonth, 0)}</td>
                          <td className="border border-black p-0.5 bg-slate-200">{reportData.reduce((s, r) => s + r.femaleTransInPrev + r.femaleTransInMonth + r.femaleLatePrev + r.femaleLateMonth, 0)}</td>
                          <td className="border border-black p-0.5 bg-slate-300">{reportData.reduce((s, r) => s + r.maleTransInPrev + r.maleTransInMonth + r.femaleTransInPrev + r.femaleTransInMonth + r.maleLatePrev + r.maleLateMonth + r.femaleLatePrev + r.femaleLateMonth, 0)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                  {/* Signatures */}
                  <div className="mt-8 grid grid-cols-2 gap-12 text-[8px] font-bold">
                    <div className="text-center space-y-6">
                      <p>Prepared by:</p>
                      <div className="border-b border-black mx-auto w-48 min-h-[16px] pb-1">{systemAdminName || ' '}</div>
                      <p className="uppercase text-[7px] text-slate-500">System Admin</p>
                    </div>
                    <div className="text-center space-y-6">
                      <p>Submitted to:</p>
                      <div className="border-b border-black mx-auto w-48 min-h-[16px] pb-1">{schoolHeadName || ' '}</div>
                      <p className="uppercase text-[7px] text-slate-500">School Head</p>
                    </div>
                  </div>

                </div>
              </motion.div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

    </div>
  );
};
