import React, { useState, useMemo, useEffect, useRef } from 'react';
import { formatStudentName } from "../utils";
import { 
  FileText, 
  Activity, 
  Search, 
  Download, 
  Filter,
  BarChart,
  Users,
  ChevronDown,
  ArrowRight,
  TrendingDown,
  TrendingUp,
  AlertCircle,
  Loader2,
  Table as TableIcon
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Student, Section, UserProfile, School } from '../types';
import { db, safeGetDoc as getDoc, safeGetDocs as getDocs } from '../firebase';
import { collection, query, where, doc } from 'firebase/firestore';
import * as XLSX from 'xlsx-js-style';
import { jsPDF } from "jspdf";
import html2canvas from "html2canvas-pro";

interface SF8ViewProps {
  section: Section | null;
  students: Student[];
  userProfile: UserProfile | null;
  activeSchoolYear?: string;
}

const computeBMI = (weightKg: number, heightCm: number) => {
  if (!weightKg || !heightCm) return { bmi: 0, category: 'N/A' };
  const heightM = heightCm / 100;
  const bmi = weightKg / (heightM * heightM);
  let category = 'Normal';
  
  if (bmi < 16.0) category = 'Severely Wasted';
  else if (bmi < 18.5) category = 'Wasted';
  else if (bmi < 25) category = 'Normal';
  else if (bmi < 30) category = 'Overweight';
  else category = 'Obese';
  
  return { bmi: parseFloat(bmi.toFixed(1)), category };
};

const computeHFA = (ageYears: number | string | undefined, heightCm: number) => {
  if (!heightCm || !ageYears) return { hfaCategory: 'N/A' };
  const age = typeof ageYears === 'string' ? parseFloat(ageYears) : ageYears;
  if(isNaN(age)) return { hfaCategory: 'Normal' };

  const expectedH = age * 6 + 77;
  const diff = heightCm - expectedH;

  let hfaCategory = 'Normal';
  if (diff <= -15) hfaCategory = 'Severely Stunted';
  else if (diff <= -5) hfaCategory = 'Stunted';
  else if (diff >= 15) hfaCategory = 'Tall';
  
  return { hfaCategory };
};

const calculateNutritionalStats = (displayData: {student: Student}[]) => {
  const active = displayData.filter(d => d.student.weight && d.student.height);
  const total = active.length;
  if (total === 0) return null;

  const male = active.filter(d => d.student.sex === 'Male');
  const female = active.filter(d => d.student.sex === 'Female');

  const getStats = (list: any[]) => ({
    SeverelyWasted: list.filter(d => computeBMI(d.student.weight!, d.student.height!).category === 'Severely Wasted').length,
    Wasted: list.filter(d => computeBMI(d.student.weight!, d.student.height!).category === 'Wasted').length,
    Normal: list.filter(d => computeBMI(d.student.weight!, d.student.height!).category === 'Normal').length,
    Overweight: list.filter(d => computeBMI(d.student.weight!, d.student.height!).category === 'Overweight').length,
    Obese: list.filter(d => computeBMI(d.student.weight!, d.student.height!).category === 'Obese').length,
    SevStunted: list.filter(d => computeHFA(d.student.age, d.student.height!).hfaCategory === 'Severely Stunted').length,
    Stunted: list.filter(d => computeHFA(d.student.age, d.student.height!).hfaCategory === 'Stunted').length,
    NormalHFA: list.filter(d => computeHFA(d.student.age, d.student.height!).hfaCategory === 'Normal').length,
    Tall: list.filter(d => computeHFA(d.student.age, d.student.height!).hfaCategory === 'Tall').length,
  });

  const maleStats = getStats(male);
  const femaleStats = getStats(female);

  return {
    total,
    male: { count: male.length, ...maleStats },
    female: { count: female.length, ...femaleStats },
    overall: {
      SeverelyWasted: maleStats.SeverelyWasted + femaleStats.SeverelyWasted,
      Wasted: maleStats.Wasted + femaleStats.Wasted,
      Normal: maleStats.Normal + femaleStats.Normal,
      Overweight: maleStats.Overweight + femaleStats.Overweight,
      Obese: maleStats.Obese + femaleStats.Obese,
      SevStunted: maleStats.SevStunted + femaleStats.SevStunted,
      Stunted: maleStats.Stunted + femaleStats.Stunted,
      NormalHFA: maleStats.NormalHFA + femaleStats.NormalHFA,
      Tall: maleStats.Tall + femaleStats.Tall,
    }
  };
};

export function SF8View({ section, students, userProfile, activeSchoolYear }: SF8ViewProps) {
  const reportRef = useRef<HTMLDivElement>(null);
  const [viewType, setViewType] = useState<'section' | 'consolidated'>(
    userProfile?.role === 'admin' || userProfile?.role === 'system_admin' ? 'consolidated' : 'section'
  );
  
  const [schoolStudents, setSchoolStudents] = useState<{student: Student, sectionName: string}[]>([]);
  const [loadingConsolidated, setLoadingConsolidated] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [schoolInfo, setSchoolInfo] = useState<School | null>(null);

  const isAdmin = userProfile?.role === 'admin' || userProfile?.role === 'system_admin';

  useEffect(() => {
    if (userProfile?.schoolId) {
      const q = query(collection(db, "schools"), where("schoolId", "==", userProfile.schoolId));
      getDocs(q).then(snapshot => {
        if (!snapshot.empty) {
          setSchoolInfo(snapshot.docs[0].data() as School);
        }
      });
    }
  }, [userProfile?.schoolId]);

  useEffect(() => {
    if (viewType === 'consolidated' && isAdmin && userProfile?.schoolId) {
      fetchSchoolData();
    }
  }, [viewType, userProfile?.schoolId, isAdmin, section?.schoolYear, activeSchoolYear]);

  const fetchSchoolData = async () => {
    setLoadingConsolidated(true);
    try {
      const targetYear = section?.schoolYear || activeSchoolYear;
      let sectionsQuery;
      
      if (targetYear) {
        sectionsQuery = query(
          collection(db, 'sections'), 
          where('schoolId', '==', userProfile?.schoolId),
          where('schoolYear', '==', targetYear)
        );
      } else {
        sectionsQuery = query(collection(db, 'sections'), where('schoolId', '==', userProfile?.schoolId));
      }

      const sectionsSnap = await getDocs(sectionsQuery);
      
      const allStuds: {student: Student, sectionName: string}[] = [];
      
      for (const sectionDoc of sectionsSnap.docs) {
        const secData = sectionDoc.data() as Section;
        const studentsSnap = await getDocs(collection(db, `sections/${sectionDoc.id}/students`));
        studentsSnap.docs.forEach(doc => {
          allStuds.push({
             student: { id: doc.id, ...doc.data() } as Student,
             sectionName: secData.name
          });
        });
      }
      setSchoolStudents(allStuds);
    } catch (error) {
      console.error("Error fetching school nutritional data:", error);
    } finally {
      setLoadingConsolidated(false);
    }
  };

  const displayData = useMemo(() => {
    if (viewType === 'section') {
      return students.map(s => ({ student: s, sectionName: section?.name || 'Current' }));
    }
    return schoolStudents;
  }, [viewType, students, schoolStudents, section]);

  const filteredData = useMemo(() => {
    return displayData.filter(item => 
      formatStudentName(item.student).toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.student.lrn?.includes(searchTerm)
    ).sort((a, b) => {
      // Sort by Sex first: Male then Female
      // Assuming 'Male' and 'Female' are the values. If 'Male' < 'Female' alphabetically, we can use localeCompare
      // but to be explicit:
      if (a.student.sex !== b.student.sex) {
        return a.student.sex === 'Male' ? -1 : 1;
      }
      // Then sort by Name
      return formatStudentName(a.student).localeCompare(formatStudentName(b.student));
    });
  }, [displayData, searchTerm]);

  const stats = useMemo(() => {
    return calculateNutritionalStats(displayData);
  }, [displayData]);

  const schoolStats = useMemo(() => {
    return calculateNutritionalStats(schoolStudents);
  }, [schoolStudents]);

  const consolidatedStatsBySection = useMemo(() => {
    const emptyStats = () => ({
      Normal: 0, Wasted: 0, SeverelyWasted: 0, Overweight: 0, Obese: 0,
      NormalHFA: 0, Stunted: 0, SevStunted: 0, Tall: 0,
      total: 0
    });

    const grouped: { [key: string]: { male: any, female: any, total: number } } = {};
    
    schoolStudents.forEach(item => {
      if (!grouped[item.sectionName]) {
        grouped[item.sectionName] = { 
          male: emptyStats(), 
          female: emptyStats(), 
          total: 0 
        };
      }
      
      const { category } = computeBMI(item.student.weight || 0, item.student.height || 0);
      const { hfaCategory } = computeHFA(item.student.age, item.student.height || 0);
      
      const sex = item.student.sex?.toLowerCase() === 'female' ? 'female' : 'male';
      const stats = grouped[item.sectionName][sex];

      if (category !== 'N/A') {
        const catKey = category.replace(' ', '') as keyof typeof stats;
        if (stats[catKey] !== undefined) stats[catKey]++;
        stats.total++;
        grouped[item.sectionName].total++;
      }

      if (hfaCategory !== 'N/A') {
        let hfaKey: any = 'NormalHFA';
        if (hfaCategory === 'Severely Stunted') hfaKey = 'SevStunted';
        else if (hfaCategory === 'Stunted') hfaKey = 'Stunted';
        else if (hfaCategory === 'Tall') hfaKey = 'Tall';
        
        if (stats[hfaKey] !== undefined) stats[hfaKey]++;
      }
    });
    
    return Object.entries(grouped).map(([name, data]) => ({
      sectionName: name,
      ...data
    })).sort((a, b) => a.sectionName.localeCompare(b.sectionName));
  }, [schoolStudents]);

  const handleExportPDF = async () => {
    if (!reportRef.current) return;
    try {
      const doc = new jsPDF({
        orientation: 'p',
        unit: 'mm',
        format: 'a4',
        compress: true
      });
      
      const element = reportRef.current;
      
      await doc.html(element, {
        callback: function (doc) {
          doc.save(`SF8_${viewType === 'consolidated' ? 'Consolidated' : (section?.name || 'Report')}.pdf`);
        },
        margin: [10, 10, 10, 10],
        autoPaging: 'text',
        x: 0,
        y: 0,
        width: 190,
        windowWidth: 1000 
      });
    } catch (error) {
      console.error("PDF generation failed:", error);
    }
  };

  const handleExportExcel = () => {
    let data: any[] = [];

    const padRow = (row: any[], length: number) => {
       while (row.length < length) row.push("");
       return row;
    };

    if (viewType === 'consolidated') {
      const w = 12;
      data = [
        padRow(["School Form 8 (Nutritional Status) - Consolidated"], w),
        padRow([] , w),
        padRow(["Section", "Sex", "Normal (BMI)", "Wasted", "Severely Wasted", "Overweight", "Obese", "Normal (HFA)", "Stunted", "Severely Stunted", "Tall", "Total"], w),
        ...consolidatedStatsBySection.flatMap(s => [
          padRow([s.sectionName, "Male", s.male.Normal, s.male.Wasted, s.male.SeverelyWasted, s.male.Overweight, s.male.Obese, s.male.NormalHFA, s.male.Stunted, s.male.SevStunted, s.male.Tall, s.male.total], w),
          padRow(["", "Female", s.female.Normal, s.female.Wasted, s.female.SeverelyWasted, s.female.Overweight, s.female.Obese, s.female.NormalHFA, s.female.Stunted, s.female.SevStunted, s.female.Tall, s.female.total], w)
        ])
      ];
    } else {
      const w = 8;
      data = [
        padRow(["School Form 8 (Nutritional Status) - Section: " + (section?.name || 'N/A')], w),
        padRow([] , w),
        padRow(["No.", "LRN", "Name", "Sex", "Weight (kg)", "Height (cm)", "BMI", "Status"], w),
        ...filteredData.map((item, idx) => {
          const { bmi, category } = computeBMI(item.student.weight || 0, item.student.height || 0);
          return padRow([idx + 1, item.student.lrn, formatStudentName(item.student), item.student.sex, item.student.weight, item.student.height, bmi, category], w);
        })
      ];
    }

    const worksheet = XLSX.utils.aoa_to_sheet(data);

    // Apply merges
    worksheet['!merges'] = [
        { s: { r: 0, c: 0 }, e: { r: 0, c: viewType === 'consolidated' ? 11 : 7 } } // Title
    ];

    // Apply styles
    const range = XLSX.utils.decode_range(worksheet['!ref']!);
    
    // Define styles
    const cellBaseStyle = {
      font: { name: "Arial", sz: 10 },
      border: { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } }
    };
    
    const titleStyle = {
        font: { name: "Arial", sz: 16, bold: true },
        alignment: { horizontal: "center", vertical: "center" },
        fill: { fgColor: { rgb: "E2E8F0" } } // Slate-200
    };

    const headerStyle = {
      ...cellBaseStyle,
      font: { name: "Arial", sz: 11, bold: true },
      fill: { fgColor: { rgb: "D3D3D3" } },
      alignment: { horizontal: "center", vertical: "center" }
    };

    for (let R = range.s.r; R <= range.e.r; ++R) {
        for (let C = range.s.c; C <= range.e.c; ++C) {
            const cellAddress = XLSX.utils.encode_cell({ c: C, r: R });
            if (!worksheet[cellAddress]) {
                worksheet[cellAddress] = { t: 's', v: '' }; // Ensure cell exists
            }

            // Apply styles based on Row
            if (R === 0) { // Title
               worksheet[cellAddress].s = titleStyle;
            } else if (R === 2) { // Column Headers
                worksheet[cellAddress].s = headerStyle;
            } else if (R > 2) {
                worksheet[cellAddress].s = cellBaseStyle;
                // Add Zebra striping for table data
                if (R % 2 === 0 && data[R] && data[R].some((v: any) => v !== "")) {
                   worksheet[cellAddress].s = { ...cellBaseStyle, fill: { fgColor: { rgb: "F9FAFB" } } };
                }
            }
        }
    }

    if (viewType === 'consolidated') {
       worksheet['!cols'] = [
          { wch: 25 }, { wch: 10 }, { wch: 15 }, { wch: 10 }, { wch: 15 }, { wch: 12 }, { wch: 10 }, { wch: 15 }, { wch: 10 }, { wch: 15 }, { wch: 10 }, { wch: 10 }
       ]
    } else {
       worksheet['!cols'] = [
          { wch: 5 }, { wch: 15 }, { wch: 30 }, { wch: 8 }, { wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 20 }
       ]
    }

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "SF8 Nutritional Status");
    XLSX.writeFile(workbook, `SF8_${viewType === 'consolidated' ? 'Consolidated' : (section?.name || 'Report')}.xlsx`);
  };

  const totalConsolidatedStats = useMemo(() => {
    const empty = () => ({
      Normal: 0, Wasted: 0, SeverelyWasted: 0, Overweight: 0, Obese: 0,
      NormalHFA: 0, Stunted: 0, SevStunted: 0, Tall: 0,
      count: 0
    });

    return consolidatedStatsBySection.reduce((acc, curr) => ({
      male: {
        Normal: acc.male.Normal + curr.male.Normal,
        Wasted: acc.male.Wasted + curr.male.Wasted,
        SeverelyWasted: acc.male.SeverelyWasted + curr.male.SeverelyWasted,
        Overweight: acc.male.Overweight + curr.male.Overweight,
        Obese: acc.male.Obese + curr.male.Obese,
        NormalHFA: acc.male.NormalHFA + curr.male.NormalHFA,
        Stunted: acc.male.Stunted + curr.male.Stunted,
        SevStunted: acc.male.SevStunted + curr.male.SevStunted,
        Tall: acc.male.Tall + curr.male.Tall,
        count: acc.male.count + curr.male.total
      },
      female: {
        Normal: acc.female.Normal + curr.female.Normal,
        Wasted: acc.female.Wasted + curr.female.Wasted,
        SeverelyWasted: acc.female.SeverelyWasted + curr.female.SeverelyWasted,
        Overweight: acc.female.Overweight + curr.female.Overweight,
        Obese: acc.female.Obese + curr.female.Obese,
        NormalHFA: acc.female.NormalHFA + curr.female.NormalHFA,
        Stunted: acc.female.Stunted + curr.female.Stunted,
        SevStunted: acc.female.SevStunted + curr.female.SevStunted,
        Tall: acc.female.Tall + curr.female.Tall,
        count: acc.female.count + curr.female.total
      },
      total: acc.total + curr.total
    }), { male: empty(), female: empty(), total: 0 });
  }, [consolidatedStatsBySection]);

  if (!section && !isAdmin) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center p-6">
        <div className="w-full max-w-md rounded-xl border border-slate-200/90 bg-white px-6 py-12 text-center dark:border-slate-800 dark:bg-slate-900">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-lg border border-indigo-200/80 bg-indigo-50 text-indigo-600 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-400">
            <Activity size={22} />
          </div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            School Form 8 (Nutritional Status)
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Please select a class section to view nutritional records or generate consolidated reports.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-16 animate-in fade-in duration-300">
      {/* Unified Workspace Header */}
      <div className="rounded-xl border border-slate-200/90 bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900 print:hidden">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-indigo-200/80 bg-indigo-50 text-indigo-600 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-400">
              <Activity size={18} />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
                DepEd School Forms
              </p>
              <h2 className="truncate text-lg font-semibold leading-tight tracking-tight text-slate-900 dark:text-white sm:text-xl">
                School Form 8 (Nutritional Status)
              </h2>
              <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                Record and monitoring of Learner&apos;s Height, Weight, BMI-for-Age, and Height-for-Age
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {isAdmin && (
              <div className="flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setViewType('section')}
                  className={`cursor-pointer whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition ${
                    viewType === 'section'
                      ? 'bg-white text-indigo-700 shadow-xs dark:bg-slate-900 dark:text-indigo-400'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  Adviser
                </button>
                <button
                  type="button"
                  onClick={() => setViewType('consolidated')}
                  className={`cursor-pointer whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition ${
                    viewType === 'consolidated'
                      ? 'bg-white text-indigo-700 shadow-xs dark:bg-slate-900 dark:text-indigo-400'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  School
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={handleExportPDF}
              className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <FileText size={14} />
              PDF
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-3.5 text-xs font-medium text-white transition hover:bg-emerald-700"
            >
              <Download size={14} />
              Excel
            </button>
          </div>
        </div>
      </div>

      {/* 4-Column Flat Hairline KPI Strip */}
      {viewType === 'consolidated' ? (
        <div className="grid grid-cols-2 divide-x divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200/90 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900 md:grid-cols-4 md:divide-y-0 print:hidden">
          <div className="px-5 py-4">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              Normal Rate
            </div>
            <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white tabular-nums">
              {totalConsolidatedStats.total > 0
                ? (((totalConsolidatedStats.male.Normal + totalConsolidatedStats.female.Normal) / totalConsolidatedStats.total) * 100).toFixed(1)
                : '0.0'}%
            </p>
          </div>
          <div className="px-5 py-4">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
              <span className="h-2 w-2 rounded-full bg-amber-500" />
              Wasted Rate
            </div>
            <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white tabular-nums">
              {totalConsolidatedStats.total > 0
                ? (((totalConsolidatedStats.male.Wasted + totalConsolidatedStats.male.SeverelyWasted + totalConsolidatedStats.female.Wasted + totalConsolidatedStats.female.SeverelyWasted) / totalConsolidatedStats.total) * 100).toFixed(1)
                : '0.0'}%
            </p>
          </div>
          <div className="px-5 py-4">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
              <span className="h-2 w-2 rounded-full bg-rose-500" />
              High Risk Rate
            </div>
            <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white tabular-nums">
              {totalConsolidatedStats.total > 0
                ? (((totalConsolidatedStats.male.Overweight + totalConsolidatedStats.female.Overweight + totalConsolidatedStats.male.Obese + totalConsolidatedStats.female.Obese) / totalConsolidatedStats.total) * 100).toFixed(1)
                : '0.0'}%
            </p>
          </div>
          <div className="px-5 py-4">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
              <span className="h-2 w-2 rounded-full bg-indigo-500" />
              Normal HFA Rate
            </div>
            <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white tabular-nums">
              {totalConsolidatedStats.total > 0
                ? (((totalConsolidatedStats.male.NormalHFA + totalConsolidatedStats.female.NormalHFA) / totalConsolidatedStats.total) * 100).toFixed(1)
                : '0.0'}%
            </p>
          </div>
        </div>
      ) : (
        stats && (
          <div className="grid grid-cols-2 divide-x divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200/90 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900 md:grid-cols-4 md:divide-y-0 print:hidden">
            <div className="px-5 py-4">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                <span className="h-2 w-2 rounded-full bg-indigo-500" />
                Screened Learners
              </div>
              <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white tabular-nums">
                {stats.total}
              </p>
            </div>
            <div className="px-5 py-4">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                Normal (BMI)
              </div>
              <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white tabular-nums">
                {stats.overall.Normal}
              </p>
            </div>
            <div className="px-5 py-4">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                Wasted / Sev. Wasted
              </div>
              <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white tabular-nums">
                {stats.overall.Wasted + stats.overall.SeverelyWasted}
              </p>
            </div>
            <div className="px-5 py-4">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                <span className="h-2 w-2 rounded-full bg-rose-500" />
                Overweight / Obese
              </div>
              <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white tabular-nums">
                {stats.overall.Overweight + stats.overall.Obese}
              </p>
            </div>
          </div>
        )
      )}

      {/* Filters / Summary Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200/90 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between print:hidden">
        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <span className="font-semibold text-slate-900 dark:text-white">
            {viewType === 'consolidated'
              ? 'School Summary'
              : `Section: ${section?.name || 'N/A'}`}
          </span>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
          <span className="text-slate-500 dark:text-slate-400 tabular-nums">
            {viewType === 'consolidated'
              ? `${consolidatedStatsBySection.length} sections`
              : `${filteredData.length} learners`}
          </span>
          {loadingConsolidated && <Loader2 size={14} className="ml-1 animate-spin text-indigo-600 dark:text-indigo-400" />}
        </div>

        {viewType === 'section' && (
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
            <input
              type="text"
              placeholder="Find learner..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs font-medium text-slate-800 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/15 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-indigo-400 dark:focus:bg-slate-900"
            />
          </div>
        )}
      </div>

      {/* Main Content Area - Exported to PDF */}
      <div
        ref={reportRef}
        className="overflow-hidden rounded-xl border border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900 print:rounded-none print:border-0 print:bg-white print:text-black"
      >
        <div className="p-5 sm:p-6 print:p-0">
          {/* Report Header for Paper/PDF */}
          <div className="mb-10 hidden border-b-2 border-black pb-6 text-center print:block">
            <h1 className="text-2xl font-black uppercase text-black">School Form 8 (Nutritional Status)</h1>
            <p className="mt-1 text-xs font-bold uppercase italic tracking-widest text-black">(Consolidated Record of Learner&apos;s Height and Weight)</p>

            <div className="mt-8 flex flex-wrap justify-between gap-y-4 px-2 text-[10px] font-bold uppercase text-black">
              <div className="flex gap-2"><span>School:</span> <span className="min-w-[200px] border-b border-black">{schoolInfo?.schoolName || section?.schoolName || 'N/A'}</span></div>
              <div className="flex gap-2"><span>District:</span> <span className="min-w-[150px] border-b border-black">{section?.district || 'N/A'}</span></div>
              <div className="flex gap-2"><span>Division:</span> <span className="min-w-[150px] border-b border-black">{section?.division || 'N/A'}</span></div>
              <div className="flex gap-2"><span>School Year:</span> <span className="min-w-[100px] border-b border-black">{section?.schoolYear || 'N/A'}</span></div>
            </div>
          </div>

          {/* Official DepEd Header (Print Only) */}
          <div className="mb-12 hidden flex-col items-center border-b-2 border-black pb-12 text-center text-black print:flex">
            <img src="https://upload.wikimedia.org/wikipedia/commons/thumb/f/f2/Department_of_Education.svg/1200px-Department_of_Education.svg.png" className="mb-4 w-20 opacity-80" alt="DepEd Logo" referrerPolicy="no-referrer" />
            <p className="text-[10px] font-medium uppercase tracking-[0.3em] text-slate-400">Republic of the Philippines</p>
            <p className="mt-1 text-base font-black uppercase text-slate-900">Department of Education</p>
            <h1 className="mt-4 text-2xl font-black uppercase italic leading-none tracking-tighter text-rose-600">School Form 8 (SF8)</h1>
            <p className="mt-2 text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">(Nutritional Status Record)</p>

            <div className="mt-8 grid w-full grid-cols-3 gap-y-4 px-2 text-[10px] font-black uppercase">
              <div className="text-left">
                <p>Region: {section?.region}</p>
                <p>Division: {section?.division}</p>
                <p>District: {section?.district}</p>
              </div>
              <div className="text-center">
                <p>Grade Level: {section?.gradeLevel}</p>
                <p>Section: {section?.name}</p>
              </div>
              <div className="text-right">
                <p>School Name: {section?.schoolName}</p>
                <p>School ID: {section?.schoolId}</p>
                <p>School Year: {section?.schoolYear}</p>
              </div>
            </div>
          </div>

          {/* Nutritional Status Summary Table - Section View */}
          {viewType === 'section' && stats && (
            <div className="mb-6 print:mb-10 print:text-black">
              <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white print:mb-4 print:border-y print:border-black print:py-2 print:text-center print:font-black print:uppercase print:text-black">
                Summary of Nutritional Status
              </h3>
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800 print:rounded-none print:border-0">
                <table className="w-full border-collapse text-xs text-slate-700 dark:text-slate-200 print:text-[10px] print:text-black">
                  <thead>
                    <tr className="bg-slate-50/80 dark:bg-slate-800/60 print:bg-slate-50">
                      <th rowSpan={2} className="border-b border-r border-slate-200 px-3 py-2 text-left font-medium text-slate-600 dark:border-slate-800 dark:text-slate-300 print:border print:border-black print:p-2 print:text-center print:uppercase print:text-black">Nutritional Status</th>
                      <th colSpan={3} className="border-b border-slate-200 px-3 py-2 text-center font-medium text-slate-600 dark:border-slate-800 dark:text-slate-300 print:border print:border-black print:p-2 print:uppercase print:text-black">BMI-for-Age</th>
                    </tr>
                    <tr className="bg-slate-50/80 dark:bg-slate-800/60 print:bg-slate-50">
                      <th className="w-24 border-b border-r border-slate-200 px-3 py-1.5 text-center font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400 print:w-20 print:border print:border-black print:p-2 print:uppercase print:text-black">Male</th>
                      <th className="w-24 border-b border-r border-slate-200 px-3 py-1.5 text-center font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400 print:w-20 print:border print:border-black print:p-2 print:uppercase print:text-black">Female</th>
                      <th className="w-24 border-b border-slate-200 px-3 py-1.5 text-center font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400 print:w-20 print:border print:border-black print:p-2 print:uppercase print:text-black">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 print:divide-black">
                    {[
                      { label: 'Severely Wasted', key: 'SeverelyWasted' },
                      { label: 'Wasted', key: 'Wasted' },
                      { label: 'Normal', key: 'Normal' },
                      { label: 'Overweight', key: 'Overweight' },
                      { label: 'Obese', key: 'Obese' }
                    ].map(row => (
                      <tr key={`sec-bmi-${row.key}`} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                        <td className="border-r border-slate-200 px-3 py-2 font-medium text-slate-800 dark:border-slate-800 dark:text-slate-100 print:border print:border-black print:p-2 print:font-bold print:text-black">{row.label}</td>
                        <td className="border-r border-slate-100 px-3 py-2 text-center tabular-nums dark:border-slate-800 print:border print:border-black print:p-2">{(stats.male as any)[row.key]}</td>
                        <td className="border-r border-slate-100 px-3 py-2 text-center tabular-nums dark:border-slate-800 print:border print:border-black print:p-2">{(stats.female as any)[row.key]}</td>
                        <td className="px-3 py-2 text-center font-semibold text-slate-900 tabular-nums dark:text-white print:border print:border-black print:p-2 print:font-black print:text-black">{(stats.overall as any)[row.key]}</td>
                      </tr>
                    ))}
                    <tr className="bg-slate-50/80 dark:bg-slate-800/60 print:bg-slate-50">
                      <th colSpan={4} className="px-3 py-1.5 text-left text-[11px] font-semibold text-slate-600 dark:text-slate-300 print:border print:border-black print:p-1 print:pl-2 print:text-[8px] print:uppercase print:text-black">Height-for-Age (HFA)</th>
                    </tr>
                    {[
                      { label: 'Severely Stunted', key: 'SevStunted' },
                      { label: 'Stunted', key: 'Stunted' },
                      { label: 'Normal', key: 'NormalHFA' },
                      { label: 'Tall', key: 'Tall' }
                    ].map(row => (
                      <tr key={`sec-hfa-${row.key}`} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                        <td className="border-r border-slate-200 px-3 py-2 font-medium text-slate-800 dark:border-slate-800 dark:text-slate-100 print:border print:border-black print:p-2 print:font-bold print:text-black">{row.label}</td>
                        <td className="border-r border-slate-100 px-3 py-2 text-center tabular-nums dark:border-slate-800 print:border print:border-black print:p-2">{(stats.male as any)[row.key]}</td>
                        <td className="border-r border-slate-100 px-3 py-2 text-center tabular-nums dark:border-slate-800 print:border print:border-black print:p-2">{(stats.female as any)[row.key]}</td>
                        <td className="px-3 py-2 text-center font-semibold text-slate-900 tabular-nums dark:text-white print:border print:border-black print:p-2 print:font-black print:text-black">{(stats.overall as any)[row.key]}</td>
                      </tr>
                    ))}
                    <tr className="bg-slate-100/90 font-semibold text-slate-900 dark:bg-slate-800 dark:text-white print:bg-slate-100 print:font-black print:text-black">
                      <td className="border-r border-slate-200 px-3 py-2 dark:border-slate-700 print:border print:border-black print:p-2 print:uppercase">Total Screened</td>
                      <td className="border-r border-slate-200 px-3 py-2 text-center tabular-nums dark:border-slate-700 print:border print:border-black print:p-2">{stats.male.count}</td>
                      <td className="border-r border-slate-200 px-3 py-2 text-center tabular-nums dark:border-slate-700 print:border print:border-black print:p-2">{stats.female.count}</td>
                      <td className="px-3 py-2 text-center tabular-nums print:border print:border-black print:p-2">{stats.total}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {viewType === 'consolidated' ? (
            <div className="space-y-6">
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800 print:rounded-none print:border print:border-black">
                <table className="w-full min-w-[780px] border-collapse text-left text-xs text-slate-700 dark:text-slate-200 print:min-w-0 print:text-[10px] print:text-black">
                  <thead className="bg-slate-50/80 dark:bg-slate-800/60 print:bg-white print:text-black">
                    <tr className="border-b border-slate-200 dark:border-slate-800">
                      <th rowSpan={2} className="px-4 py-2.5 font-medium text-slate-600 dark:text-slate-300 print:border print:border-black print:font-black print:uppercase print:text-black">Section</th>
                      <th rowSpan={2} className="px-3 py-2.5 text-center font-medium text-slate-600 dark:text-slate-300 print:border print:border-black print:font-black print:uppercase print:text-black">Sex</th>
                      <th colSpan={5} className="border-l border-slate-200 px-2 py-2 text-center font-medium text-slate-600 dark:border-slate-800 dark:text-slate-300 print:border print:border-black print:font-black print:uppercase print:text-black">BMI-for-Age</th>
                      <th colSpan={4} className="border-l border-slate-200 px-2 py-2 text-center font-medium text-slate-600 dark:border-slate-800 dark:text-slate-300 print:border print:border-black print:font-black print:uppercase print:text-black">HFA</th>
                      <th rowSpan={2} className="border-l border-slate-200 px-4 py-2.5 text-center font-medium text-slate-600 dark:border-slate-800 dark:text-slate-300 print:border print:border-black print:font-black print:uppercase print:text-black">Total</th>
                    </tr>
                    <tr className="border-b border-slate-200 dark:border-slate-800">
                      <th className="border-l border-slate-200 px-2 py-1.5 text-center text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400 print:border print:border-black print:text-[7px] print:uppercase print:text-black">Normal</th>
                      <th className="px-2 py-1.5 text-center text-[11px] font-medium text-slate-500 dark:text-slate-400 print:border print:border-black print:text-[7px] print:uppercase print:text-black">Wasted</th>
                      <th className="px-2 py-1.5 text-center text-[11px] font-medium text-slate-500 dark:text-slate-400 print:border print:border-black print:text-[7px] print:uppercase print:text-black">Sev.W</th>
                      <th className="px-2 py-1.5 text-center text-[11px] font-medium text-slate-500 dark:text-slate-400 print:border print:border-black print:text-[7px] print:uppercase print:text-black">Over.</th>
                      <th className="px-2 py-1.5 text-center text-[11px] font-medium text-slate-500 dark:text-slate-400 print:border print:border-black print:text-[7px] print:uppercase print:text-black">Obese</th>
                      <th className="border-l border-slate-200 px-2 py-1.5 text-center text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400 print:border print:border-black print:text-[7px] print:uppercase print:text-black">Normal</th>
                      <th className="px-2 py-1.5 text-center text-[11px] font-medium text-slate-500 dark:text-slate-400 print:border print:border-black print:text-[7px] print:uppercase print:text-black">Stunted</th>
                      <th className="px-2 py-1.5 text-center text-[11px] font-medium text-slate-500 dark:text-slate-400 print:border print:border-black print:text-[7px] print:uppercase print:text-black">Sev.S</th>
                      <th className="px-2 py-1.5 text-center text-[11px] font-medium text-slate-500 dark:text-slate-400 print:border print:border-black print:text-[7px] print:uppercase print:text-black">Tall</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 print:divide-black print:text-black">
                    {consolidatedStatsBySection.length === 0 ? (
                      <tr>
                        <td colSpan={12} className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                          {loadingConsolidated ? 'Loading school nutritional summary...' : 'No section nutritional records found.'}
                        </td>
                      </tr>
                    ) : (
                      consolidatedStatsBySection.map((row, idx) => (
                        <React.Fragment key={`${row.sectionName}-${idx}`}>
                          <tr className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                            <td rowSpan={2} className="px-4 py-2.5 text-xs font-semibold text-slate-900 dark:text-white print:border print:border-black print:font-black print:uppercase print:text-black">{row.sectionName}</td>
                            <td className="px-3 py-2 text-center text-xs font-semibold text-blue-600 dark:text-blue-400 print:border print:border-black print:text-black">M</td>
                            <td className="border-l border-slate-100 px-2 py-2 text-center tabular-nums dark:border-slate-800 print:border print:border-black">{row.male.Normal}</td>
                            <td className="px-2 py-2 text-center tabular-nums print:border print:border-black">{row.male.Wasted}</td>
                            <td className="px-2 py-2 text-center tabular-nums print:border print:border-black">{row.male.SeverelyWasted}</td>
                            <td className="px-2 py-2 text-center tabular-nums print:border print:border-black">{row.male.Overweight}</td>
                            <td className="px-2 py-2 text-center tabular-nums print:border print:border-black">{row.male.Obese}</td>
                            <td className="border-l border-slate-100 px-2 py-2 text-center tabular-nums dark:border-slate-800 print:border print:border-black">{row.male.NormalHFA}</td>
                            <td className="px-2 py-2 text-center tabular-nums print:border print:border-black">{row.male.Stunted}</td>
                            <td className="px-2 py-2 text-center tabular-nums print:border print:border-black">{row.male.SevStunted}</td>
                            <td className="px-2 py-2 text-center tabular-nums print:border print:border-black">{row.male.Tall}</td>
                            <td className="border-l border-slate-100 px-4 py-2 text-center font-semibold text-slate-900 tabular-nums dark:border-slate-800 dark:text-white print:border print:border-black print:font-black print:text-black">{row.male.total}</td>
                          </tr>
                          <tr className="bg-slate-50/40 transition-colors hover:bg-slate-50/80 dark:bg-slate-800/20 dark:hover:bg-slate-800/40">
                            <td className="border-t border-slate-100 px-3 py-2 text-center text-xs font-semibold text-rose-600 dark:border-slate-800 dark:text-rose-400 print:border print:border-black print:text-black">F</td>
                            <td className="border-l border-t border-slate-100 px-2 py-2 text-center tabular-nums dark:border-slate-800 print:border print:border-black">{row.female.Normal}</td>
                            <td className="border-t border-slate-100 px-2 py-2 text-center tabular-nums dark:border-slate-800 print:border print:border-black">{row.female.Wasted}</td>
                            <td className="border-t border-slate-100 px-2 py-2 text-center tabular-nums dark:border-slate-800 print:border print:border-black">{row.female.SeverelyWasted}</td>
                            <td className="border-t border-slate-100 px-2 py-2 text-center tabular-nums dark:border-slate-800 print:border print:border-black">{row.female.Overweight}</td>
                            <td className="border-t border-slate-100 px-2 py-2 text-center tabular-nums dark:border-slate-800 print:border print:border-black">{row.female.Obese}</td>
                            <td className="border-l border-t border-slate-100 px-2 py-2 text-center tabular-nums dark:border-slate-800 print:border print:border-black">{row.female.NormalHFA}</td>
                            <td className="border-t border-slate-100 px-2 py-2 text-center tabular-nums dark:border-slate-800 print:border print:border-black">{row.female.Stunted}</td>
                            <td className="border-t border-slate-100 px-2 py-2 text-center tabular-nums dark:border-slate-800 print:border print:border-black">{row.female.SevStunted}</td>
                            <td className="border-t border-slate-100 px-2 py-2 text-center tabular-nums dark:border-slate-800 print:border print:border-black">{row.female.Tall}</td>
                            <td className="border-l border-t border-slate-100 px-4 py-2 text-center font-semibold text-slate-900 tabular-nums dark:border-slate-800 dark:text-white print:border print:border-black print:font-black print:text-black">{row.female.total}</td>
                          </tr>
                        </React.Fragment>
                      ))
                    )}
                    <tr className="bg-slate-100 font-semibold text-slate-900 dark:bg-slate-800 dark:text-white print:bg-white print:font-black print:text-black">
                      <td colSpan={2} className="px-4 py-2.5 text-xs print:border print:border-black print:text-[10px] print:uppercase">Grand Total</td>
                      <td className="border-l border-slate-200 px-2 py-2 text-center tabular-nums dark:border-slate-700 print:border print:border-black">{totalConsolidatedStats.male.Normal + totalConsolidatedStats.female.Normal}</td>
                      <td className="px-2 py-2 text-center tabular-nums print:border print:border-black">{totalConsolidatedStats.male.Wasted + totalConsolidatedStats.female.Wasted}</td>
                      <td className="px-2 py-2 text-center tabular-nums print:border print:border-black">{totalConsolidatedStats.male.SeverelyWasted + totalConsolidatedStats.female.SeverelyWasted}</td>
                      <td className="px-2 py-2 text-center tabular-nums print:border print:border-black">{totalConsolidatedStats.male.Overweight + totalConsolidatedStats.female.Overweight}</td>
                      <td className="px-2 py-2 text-center tabular-nums print:border print:border-black">{totalConsolidatedStats.male.Obese + totalConsolidatedStats.female.Obese}</td>
                      <td className="border-l border-slate-200 px-2 py-2 text-center tabular-nums dark:border-slate-700 print:border print:border-black">{totalConsolidatedStats.male.NormalHFA + totalConsolidatedStats.female.NormalHFA}</td>
                      <td className="px-2 py-2 text-center tabular-nums print:border print:border-black">{totalConsolidatedStats.male.Stunted + totalConsolidatedStats.female.Stunted}</td>
                      <td className="px-2 py-2 text-center tabular-nums print:border print:border-black">{totalConsolidatedStats.male.SevStunted + totalConsolidatedStats.female.SevStunted}</td>
                      <td className="px-2 py-2 text-center tabular-nums print:border print:border-black">{totalConsolidatedStats.male.Tall + totalConsolidatedStats.female.Tall}</td>
                      <td className="border-l border-slate-200 px-4 py-2.5 text-center tabular-nums dark:border-slate-700 print:border print:border-black">{totalConsolidatedStats.total}</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {schoolStats && (
                <div className="print:mb-10 print:mt-12 print:text-black">
                  <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white print:mb-4 print:border-y print:border-black print:py-2 print:text-center print:font-black print:uppercase print:text-black">
                    School-Wide Summary of Nutritional Status
                  </h3>
                  <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800 print:rounded-none print:border-0">
                    <table className="w-full border-collapse text-xs text-slate-700 dark:text-slate-200 print:text-[10px] print:text-black">
                      <thead>
                        <tr className="bg-slate-50/80 dark:bg-slate-800/60 print:bg-slate-50">
                          <th rowSpan={2} className="border-b border-r border-slate-200 px-3 py-2 text-left font-medium text-slate-600 dark:border-slate-800 dark:text-slate-300 print:border print:border-black print:p-2 print:text-center print:uppercase print:text-black">Nutritional Status</th>
                          <th colSpan={3} className="border-b border-slate-200 px-3 py-2 text-center font-medium text-slate-600 dark:border-slate-800 dark:text-slate-300 print:border print:border-black print:p-2 print:uppercase print:text-black">BMI-for-Age</th>
                        </tr>
                        <tr className="bg-slate-50/80 dark:bg-slate-800/60 print:bg-slate-50">
                          <th className="w-24 border-b border-r border-slate-200 px-3 py-1.5 text-center font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400 print:w-20 print:border print:border-black print:p-2 print:uppercase print:text-black">Male</th>
                          <th className="w-24 border-b border-r border-slate-200 px-3 py-1.5 text-center font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400 print:w-20 print:border print:border-black print:p-2 print:uppercase print:text-black">Female</th>
                          <th className="w-24 border-b border-slate-200 px-3 py-1.5 text-center font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400 print:w-20 print:border print:border-black print:p-2 print:uppercase print:text-black">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 print:divide-black">
                        {[
                          { label: 'Severely Wasted', key: 'SeverelyWasted' },
                          { label: 'Wasted', key: 'Wasted' },
                          { label: 'Normal', key: 'Normal' },
                          { label: 'Overweight', key: 'Overweight' },
                          { label: 'Obese', key: 'Obese' }
                        ].map(row => (
                          <tr key={`sch-bmi-${row.key}`} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                            <td className="border-r border-slate-200 px-3 py-2 font-medium text-slate-800 dark:border-slate-800 dark:text-slate-100 print:border print:border-black print:p-2 print:font-bold print:text-black">{row.label}</td>
                            <td className="border-r border-slate-100 px-3 py-2 text-center tabular-nums dark:border-slate-800 print:border print:border-black print:p-2">{(schoolStats.male as any)[row.key]}</td>
                            <td className="border-r border-slate-100 px-3 py-2 text-center tabular-nums dark:border-slate-800 print:border print:border-black print:p-2">{(schoolStats.female as any)[row.key]}</td>
                            <td className="px-3 py-2 text-center font-semibold text-slate-900 tabular-nums dark:text-white print:border print:border-black print:p-2 print:font-black print:text-black">{(schoolStats.overall as any)[row.key]}</td>
                          </tr>
                        ))}
                        <tr className="bg-slate-50/80 dark:bg-slate-800/60 print:bg-slate-50">
                          <th colSpan={4} className="px-3 py-1.5 text-left text-[11px] font-semibold text-slate-600 dark:text-slate-300 print:border print:border-black print:p-1 print:pl-2 print:text-[8px] print:uppercase print:text-black">Height-for-Age (HFA)</th>
                        </tr>
                        {[
                          { label: 'Severely Stunted', key: 'SevStunted' },
                          { label: 'Stunted', key: 'Stunted' },
                          { label: 'Normal', key: 'NormalHFA' },
                          { label: 'Tall', key: 'Tall' }
                        ].map(row => (
                          <tr key={`sch-hfa-${row.key}`} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                            <td className="border-r border-slate-200 px-3 py-2 font-medium text-slate-800 dark:border-slate-800 dark:text-slate-100 print:border print:border-black print:p-2 print:font-bold print:text-black">{row.label}</td>
                            <td className="border-r border-slate-100 px-3 py-2 text-center tabular-nums dark:border-slate-800 print:border print:border-black print:p-2">{(schoolStats.male as any)[row.key]}</td>
                            <td className="border-r border-slate-100 px-3 py-2 text-center tabular-nums dark:border-slate-800 print:border print:border-black print:p-2">{(schoolStats.female as any)[row.key]}</td>
                            <td className="px-3 py-2 text-center font-semibold text-slate-900 tabular-nums dark:text-white print:border print:border-black print:p-2 print:font-black print:text-black">{(schoolStats.overall as any)[row.key]}</td>
                          </tr>
                        ))}
                        <tr className="bg-slate-100/90 font-semibold text-slate-900 dark:bg-slate-800 dark:text-white print:bg-slate-100 print:font-black print:text-black">
                          <td className="border-r border-slate-200 px-3 py-2 dark:border-slate-700 print:border print:border-black print:p-2 print:uppercase">Total Screened</td>
                          <td className="border-r border-slate-200 px-3 py-2 text-center tabular-nums dark:border-slate-700 print:border print:border-black print:p-2">{schoolStats.male.count}</td>
                          <td className="border-r border-slate-200 px-3 py-2 text-center tabular-nums dark:border-slate-700 print:border print:border-black print:p-2">{schoolStats.female.count}</td>
                          <td className="px-3 py-2 text-center tabular-nums print:border print:border-black print:p-2">{schoolStats.total}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="mt-20 hidden border-t border-slate-100 pt-10 print:block">
                <div className="grid grid-cols-2 gap-24 text-center text-black">
                  <div>
                    <div className="mx-12 mb-1 border-b-2 border-black"></div>
                    <p className="text-[10px] font-black uppercase tracking-widest">School Nurse / Health Provider</p>
                  </div>
                  <div>
                    <div className="mx-12 mb-1 border-b-2 border-black"></div>
                    <p className="text-[10px] font-black uppercase tracking-widest">School Head / Principal</p>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800 print:rounded-none print:border print:border-black">
                <table className="w-full min-w-[820px] border-collapse text-left print:min-w-0">
                  <thead className="bg-slate-50/80 dark:bg-slate-800/60 print:bg-white print:text-black">
                    <tr className="border-b border-slate-200 dark:border-slate-800">
                      <th className="w-12 px-3.5 py-2.5 text-xs font-medium text-slate-500 dark:text-slate-400 print:border print:border-black print:text-[10px] print:font-black print:uppercase print:text-black">No.</th>
                      <th className="px-3.5 py-2.5 text-xs font-medium text-slate-500 dark:text-slate-400 print:border print:border-black print:text-[10px] print:font-black print:uppercase print:text-black">LRN</th>
                      <th className="px-3.5 py-2.5 text-xs font-medium text-slate-500 dark:text-slate-400 print:border print:border-black print:text-[10px] print:font-black print:uppercase print:text-black">Learner Name</th>
                      <th className="px-3 py-2.5 text-center text-xs font-medium text-slate-500 dark:text-slate-400 print:border print:border-black print:text-[10px] print:font-black print:uppercase print:text-black">Sex</th>
                      <th className="px-3 py-2.5 text-center text-xs font-medium text-slate-500 dark:text-slate-400 print:border print:border-black print:text-[10px] print:font-black print:uppercase print:text-black">Age</th>
                      <th className="px-3 py-2.5 text-center text-xs font-medium text-slate-500 dark:text-slate-400 print:border print:border-black print:text-[10px] print:font-black print:uppercase print:text-black">W (kg)</th>
                      <th className="px-3 py-2.5 text-center text-xs font-medium text-slate-500 dark:text-slate-400 print:border print:border-black print:text-[10px] print:font-black print:uppercase print:text-black">H (cm)</th>
                      <th className="px-3 py-2.5 text-center text-xs font-medium text-slate-500 dark:text-slate-400 print:border print:border-black print:text-[10px] print:font-black print:uppercase print:text-black">BMI</th>
                      <th className="px-3.5 py-2.5 text-xs font-medium text-slate-500 dark:text-slate-400 print:border print:border-black print:text-[10px] print:font-black print:uppercase print:text-black">BMI-for-Age Status</th>
                      <th className="px-3.5 py-2.5 text-xs font-medium text-slate-500 dark:text-slate-400 print:border print:border-black print:text-[10px] print:font-black print:uppercase print:text-black">HFA Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 print:divide-black print:text-black">
                    {filteredData.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                          No learners match the current search filter.
                        </td>
                      </tr>
                    ) : (
                      filteredData.map((item, idx) => {
                        const { bmi, category } = computeBMI(item.student.weight || 0, item.student.height || 0);
                        const hfaCategory = computeHFA(item.student.age, item.student.height || 0).hfaCategory;
                        return (
                          <tr key={`${item.student.id}-${idx}`} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                            <td className="px-3.5 py-2.5 text-xs font-medium text-slate-400 tabular-nums dark:text-slate-500 print:border print:border-black print:text-black">{idx + 1}</td>
                            <td className="px-3.5 py-2.5 text-xs text-slate-500 tabular-nums dark:text-slate-400 print:border print:border-black print:text-[10px] print:text-black">{item.student.lrn}</td>
                            <td className="px-3.5 py-2.5 print:border print:border-black">
                              <div className="flex flex-col">
                                <p className="text-sm font-medium text-slate-900 dark:text-white print:font-black print:uppercase print:text-black">
                                  {formatStudentName(item.student)}
                                </p>
                                {item.student.status === 'Dropped Out' && (
                                  <span className="mt-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400 print:text-[8px] print:text-black">
                                    Dropped {item.student.dropoutDate ? `(${((d) => { try { const dt = new Date(d?.seconds ? d.seconds * 1000 : (typeof d?.toDate === 'function' ? d.toDate() : d)); return isNaN(dt.getTime()) ? (() => 'Unknown Date') : dt.toLocaleDateString.bind(dt); } catch { return () => 'Unknown Date'; } })(item.student.dropoutDate)(undefined, { month: 'short' })})` : ''}{item.student.dropoutReason ? ` · ${item.student.dropoutReason}` : ''}
                                  </span>
                                )}
                                {item.student.status === 'Transferred Out' && (
                                  <span className="mt-0.5 text-[11px] font-medium text-rose-700 dark:text-rose-400 print:text-[8px] print:text-black">
                                    Transferred {item.student.dropoutDate ? `(${((d) => { try { const dt = new Date(d?.seconds ? d.seconds * 1000 : (typeof d?.toDate === 'function' ? d.toDate() : d)); return isNaN(dt.getTime()) ? (() => 'Unknown Date') : dt.toLocaleDateString.bind(dt); } catch { return () => 'Unknown Date'; } })(item.student.dropoutDate)(undefined, { month: 'short' })})` : ''}{item.student.dropoutReason ? ` · ${item.student.dropoutReason}` : ''}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-center text-xs font-semibold print:border print:border-black print:text-black">
                              <span className={item.student.sex === 'Male' ? 'text-blue-600 dark:text-blue-400 print:text-black' : 'text-rose-600 dark:text-rose-400 print:text-black'}>
                                {item.student.sex === 'Male' ? 'M' : 'F'}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-center text-xs text-slate-700 tabular-nums dark:text-slate-300 print:border print:border-black print:text-black">{item.student.age || '-'}</td>
                            <td className="px-3 py-2.5 text-center text-xs font-medium text-slate-700 tabular-nums dark:text-slate-200 print:border print:border-black print:text-black">{item.student.weight || '-'}</td>
                            <td className="px-3 py-2.5 text-center text-xs font-medium text-slate-700 tabular-nums dark:text-slate-200 print:border print:border-black print:text-black">{item.student.height || '-'}</td>
                            <td className="px-3 py-2.5 text-center text-xs font-semibold text-indigo-600 tabular-nums dark:text-indigo-400 print:border print:border-black print:text-black">{bmi || '-'}</td>
                            <td className="whitespace-nowrap px-3.5 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 print:border print:border-black print:text-[8px] print:font-black print:uppercase print:text-black">
                              {category}
                            </td>
                            <td className="whitespace-nowrap px-3.5 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 print:border print:border-black print:text-[8px] print:font-black print:uppercase print:text-black">
                              {hfaCategory}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              <div className="mt-20 hidden border-t border-slate-100 pt-10 text-black print:block">
                <div className="grid grid-cols-2 gap-24">
                  <div className="text-center">
                    <p className="mb-1 text-[11px] font-bold uppercase underline decoration-2 underline-offset-4">{(userProfile?.email && section?.adviserEmail && userProfile.email.trim().toLowerCase() === section.adviserEmail.trim().toLowerCase() && userProfile.displayName) ? userProfile.displayName : (userProfile?.displayName || section?.adviserName || 'Adviser Name')}</p>
                    <p className="text-[10px] font-black uppercase tracking-widest">Class Adviser</p>
                  </div>
                  <div className="text-center">
                    <p className="mb-1 text-[11px] font-bold uppercase underline decoration-2 underline-offset-4">{schoolInfo?.headOfSchool || 'School Head Name'}</p>
                    <p className="text-[10px] font-black uppercase tracking-widest">School Head / Principal</p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
