import React, { useState, useRef, useEffect, useMemo } from 'react';
import { 
  AralSchoolInfo, 
  AralLearner, 
  AralSession, 
  AralCompetency, 
  AralRole 
} from './AralData';
import { 
  FileText, 
  Users, 
  Calendar, 
  TrendingUp, 
  Activity, 
  FileSignature, 
  Plus, 
  Edit, 
  Trash2, 
  Download, 
  Printer, 
  Search, 
  ArrowRight, 
  CheckCircle, 
  ChevronLeft, 
  Award, 
  HelpCircle,
  Clock
} from 'lucide-react';
import * as XLSX from 'xlsx';

const mapStudentToAralInput = (student: any, sectionName: string = "") => {
  let last = student.lastName || "";
  let first = student.firstName || "";
  let middle = student.middleName || "";
  
  if (!last && !first && student.name) {
    const parts = student.name.split(',');
    if (parts.length > 1) {
      last = parts[0].trim();
      const firstParts = parts[1].trim().split(' ');
      if (firstParts.length > 1) {
        first = firstParts.slice(0, firstParts.length - 1).join(' ');
        middle = firstParts[firstParts.length - 1];
      } else {
        first = parts[1].trim();
      }
    } else {
      const spaceParts = student.name.trim().split(' ');
      if (spaceParts.length > 1) {
        first = spaceParts[0];
        last = spaceParts.slice(1).join(' ');
      } else {
        first = student.name;
      }
    }
  }

  const parent = student.guardianName || student.fatherName || student.motherName || "";
  const contact = student.contactNumber || "";
  
  return {
    lrn: student.lrn || "",
    lastName: last,
    firstName: first,
    middleName: middle,
    extension: student.extension || "",
    gradeLevel: student.gradeLevel ? `Grade ${student.gradeLevel}` : "Grade 7",
    section: sectionName || student.sectionName || "Sampaguita",
    sex: student.sex === "Female" ? "Female" as const : "Male" as const,
    birthdate: student.birthdate || "2013-01-01",
    parentName: parent,
    parentContact: contact,
    learningNeeds: "",
    initialAssessment: "",
    teacherRecommendation: "",
    program: 'Aral Basic' as const
  };
};

interface AralFormsProps {
  schoolInfo: AralSchoolInfo;
  learners: AralLearner[];
  onAddLearner: (l: AralLearner) => void;
  onUpdateLearner: (l: AralLearner) => void;
  onDeleteLearner: (id: string) => void;
  sessions: AralSession[];
  onAddSession: (s: AralSession) => void;
  competencies: AralCompetency[];
  activeRole: AralRole;
  enrolledStudents?: any[];
  selectedSection?: any;
  sections?: any[];
  aralClasses?: any[];
}

export const AralForms: React.FC<AralFormsProps> = ({
  schoolInfo,
  learners,
  onAddLearner,
  onUpdateLearner,
  onDeleteLearner,
  sessions,
  onAddSession,
  competencies,
  activeRole,
  enrolledStudents = [],
  selectedSection = null,
  sections = [],
  aralClasses = []
}) => {
  const [activeFormTab, setActiveFormTab] = useState<number>(1);
  const [selectedStudentId, setSelectedStudentId] = useState<string>(learners[0]?.id || '');
  const [selectedSectionFilter, setSelectedSectionFilter] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Signature Canvas State
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);

  // Form Modals states
  const [showAddLearnerModal, setShowAddLearnerModal] = useState(false);
  const [showAddSessionModal, setShowAddSessionModal] = useState(false);
  const [editingLearner, setEditingLearner] = useState<AralLearner | null>(null);

  // Form input states
  const [newLearnerInput, setNewLearnerInput] = useState({
    lrn: '',
    lastName: '',
    firstName: '',
    middleName: '',
    extension: '',
    gradeLevel: 'Grade 7',
    section: 'Sampaguita',
    sex: 'Male' as 'Male' | 'Female',
    birthdate: '2013-01-01',
    parentName: '',
    parentContact: '',
    learningNeeds: '',
    initialAssessment: '',
    teacherRecommendation: '',
    program: 'Aral Basic' as 'Aral Basic' | 'Aral Plus'
  });

  const [newSessionInput, setNewSessionInput] = useState({
    date: new Date().toISOString().split('T')[0],
    subject: 'Mathematics',
    gradeLevel: 'Grade 7',
    section: 'Sampaguita',
    competencyId: competencies[0]?.id || '',
    activities: '',
    presentCount: 2,
    reflection: '',
    challenges: '',
    intervention: '',
    teacherName: 'Teacher Karen Villena'
  });

  // Automatically update selected student ID if list changes and current is empty
  useEffect(() => {
    if (!selectedStudentId && learners.length > 0) {
      setSelectedStudentId(learners[0].id);
    }
  }, [learners, selectedStudentId]);

  // Automatically select first ARAL class when the session modal opens
  useEffect(() => {
    if (showAddSessionModal && aralClasses.length > 0) {
      const firstClass = aralClasses[0];
      setNewSessionInput(prev => ({
        ...prev,
        section: firstClass.name,
        gradeLevel: `Grade ${firstClass.gradeLevel}`,
        subject: firstClass.targetSubject && ["Mathematics", "Reading", "Science"].includes(firstClass.targetSubject)
          ? firstClass.targetSubject
          : (firstClass.targetSubject === "Reading / English" ? "Reading" : prev.subject),
        presentCount: firstClass.studentIds?.length || prev.presentCount
      }));
    }
  }, [showAddSessionModal, aralClasses]);

  const selectedLearnerObj = useMemo(() => {
    return learners.find(l => l.id === selectedStudentId);
  }, [learners, selectedStudentId]);

  const isCustomSec = useMemo(() => {
    if (!sections || sections.length === 0) return true;
    if (!newLearnerInput.section) return false;
    return !sections.some(s => s.name === newLearnerInput.section);
  }, [sections, newLearnerInput.section]);

  const isCustomSessionSec = useMemo(() => {
    if (!aralClasses || aralClasses.length === 0) return true;
    if (!newSessionInput.section) return false;
    return !aralClasses.some(c => c.name === newSessionInput.section);
  }, [aralClasses, newSessionInput.section]);

  // Unique sections list
  const uniqueSections = useMemo(() => {
    const secs = new Set<string>();
    learners.forEach(l => { if (l.section) secs.add(l.section); });
    return Array.from(secs);
  }, [learners]);

  // Filtered learners
  const filteredLearners = useMemo(() => {
    return learners.filter(l => {
      const matchesSection = selectedSectionFilter === 'All' || l.section === selectedSectionFilter;
      const fullName = `${l.firstName} ${l.middleName} ${l.lastName}`.toLowerCase();
      const matchesSearch = fullName.includes(searchQuery.toLowerCase()) || l.lrn.includes(searchQuery);
      return matchesSection && matchesSearch;
    });
  }, [learners, selectedSectionFilter, searchQuery]);

  // Sync default form inputs with selected section and competencies
  useEffect(() => {
    if (selectedSection) {
      setNewLearnerInput(prev => ({
        ...prev,
        section: selectedSection.name || prev.section,
        gradeLevel: selectedSection.gradeLevel ? `Grade ${selectedSection.gradeLevel}` : prev.gradeLevel
      }));

      setNewSessionInput(prev => ({
        ...prev,
        section: selectedSection.name || prev.section,
        gradeLevel: selectedSection.gradeLevel ? `Grade ${selectedSection.gradeLevel}` : prev.gradeLevel,
        competencyId: competencies[0]?.id || prev.competencyId,
        teacherName: selectedSection.adviserName || prev.teacherName
      }));
    }
  }, [selectedSection, competencies]);

  // -------------------------------------------------------------
  // CANVAS SIGNATURE BOARD CONTROLS (Form 7)
  // -------------------------------------------------------------
  const getCoordinates = (e: any) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    if (e.touches && e.touches.length > 0) {
      return {
        x: e.touches[0].clientX - rect.left,
        y: e.touches[0].clientY - rect.top
      };
    }
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    };
  };

  const startDrawing = (e: any) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    
    ctx.beginPath();
    const { x, y } = getCoordinates(e);
    ctx.moveTo(x, y);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#002060';
    setIsDrawing(true);
    e.preventDefault();
  };

  const draw = (e: any) => {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { x, y } = getCoordinates(e);
    ctx.lineTo(x, y);
    ctx.stroke();
    e.preventDefault();
  };

  const stopDrawing = () => {
    setIsDrawing(false);
  };

  const clearSignature = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  };

  const saveSignature = () => {
    const canvas = canvasRef.current;
    if (!canvas || !selectedLearnerObj) return;
    const signatureData = canvas.toDataURL('image/png');
    onUpdateLearner({
      ...selectedLearnerObj,
      consentSigned: true,
      consentSignature: signatureData,
      consentDate: new Date().toISOString().split('T')[0]
    });
    alert(`E-Signature captured and saved successfully for ${selectedLearnerObj.firstName}!`);
  };

  // -------------------------------------------------------------
  // EXPORTS & PRINTS HANDLERS
  // -------------------------------------------------------------
  const exportMasterlistExcel = () => {
    const exportData = filteredLearners.map((l, index) => ({
      'No.': index + 1,
      'LRN': l.lrn,
      'Last Name': l.lastName,
      'First Name': l.firstName,
      'Middle Name': l.middleName,
      'Grade Level': l.gradeLevel,
      'Section': l.section,
      'Gender': l.sex,
      'Parent Name': l.parentName,
      'Parent Contact': l.parentContact,
      'Status': l.status
    }));

    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "ARAL Form 1 Masterlist");
    XLSX.writeFile(wb, `ARAL_Form_1_Masterlist_${schoolInfo.schoolYear}.xlsx`);
  };

  const handlePrint = () => {
    window.print();
  };

  // -------------------------------------------------------------
  // CRUD SUBMISSIONS
  // -------------------------------------------------------------
  const handleAddLearnerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const newL: AralLearner = {
      id: `learner-${Date.now()}`,
      ...newLearnerInput,
      status: 'Enrolled',
      consentSigned: false,
      preTestScore: 0,
      postTestScore: 0,
      attendance: {},
      progressRemarks: {}
    };
    onAddLearner(newL);
    setShowAddLearnerModal(false);
    // Reset
    setNewLearnerInput({
      lrn: '',
      lastName: '',
      firstName: '',
      middleName: '',
      extension: '',
      gradeLevel: 'Grade 7',
      section: 'Sampaguita',
      sex: 'Male',
      birthdate: '2013-01-01',
      parentName: '',
      parentContact: '',
      learningNeeds: '',
      initialAssessment: '',
      teacherRecommendation: '',
      program: 'Aral Basic'
    });
  };

  const handleAddSessionSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const newS: AralSession = {
      id: `session-${Date.now()}`,
      ...newSessionInput
    };
    onAddSession(newS);
    setShowAddSessionModal(false);
  };

  const isEditable = activeRole === 'Admin' || activeRole === 'ARAL Coordinator' || activeRole === 'Teacher';

  return (
    <div className="flex flex-col gap-5 xl:flex-row xl:items-start">
      {/* FORM SELECTOR RAIL (horizontal strip on mobile/tablet, vertical rail on xl) */}
      <aside className="w-full shrink-0 space-y-4 xl:w-64 xl:sticky xl:top-24 print:hidden">
        <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-100 px-4 py-3 dark:border-slate-800">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">
              ARAL Form Registry
            </p>
          </div>
          <nav
            aria-label="ARAL Forms"
            className="flex gap-1 overflow-x-auto p-2 xl:flex-col xl:gap-0.5 xl:overflow-visible"
          >
            {[
              { id: 1, name: "Form 1", desc: "Learner Masterlist", icon: <Users size={14} /> },
              { id: 2, name: "Form 2", desc: "Learner Profile & Needs", icon: <FileText size={14} /> },
              { id: 3, name: "Form 3", desc: "Attendance Monitoring", icon: <Calendar size={14} /> },
              { id: 4, name: "Form 4", desc: "Session Log Sheets", icon: <Clock size={14} /> },
              { id: 5, name: "Form 5", desc: "Pre/Post Assessment", icon: <TrendingUp size={14} /> },
              { id: 6, name: "Form 6", desc: "Progress Reports", icon: <Activity size={14} /> },
              { id: 7, name: "Form 7", desc: "Parent Consent Form", icon: <FileSignature size={14} /> },
              { id: 8, name: "Form 8", desc: "Accomplishment Reports", icon: <FileText size={14} /> },
              { id: 9, name: "Form 9", desc: "Completion Summary", icon: <Award size={14} /> },
              { id: 10, name: "Form 10", desc: "Consolidated Statistics", icon: <TrendingUp size={14} /> }
            ].map(f => {
              const active = activeFormTab === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setActiveFormTab(f.id)}
                  className={`flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-left transition-colors xl:w-full cursor-pointer ${
                    active
                      ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-100'
                  }`}
                >
                  <span className={`shrink-0 ${active ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400'}`}>
                    {f.icon}
                  </span>
                  <span className="min-w-0 leading-tight">
                    <span className="block whitespace-nowrap text-xs font-semibold">{f.name}</span>
                    <span className={`hidden xl:block truncate text-[11px] ${active ? 'text-indigo-600/80 dark:text-indigo-300/80' : 'text-slate-500 dark:text-slate-500'}`}>
                      {f.desc}
                    </span>
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Focus Learner Selector for Individual Forms */}
        {[2, 7, 9].includes(activeFormTab) && (
          <div className="space-y-2 rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <label className="block text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">
              Focus Learner
            </label>
            <select
              value={selectedStudentId}
              onChange={e => setSelectedStudentId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:ring-indigo-900/40"
            >
              {learners.map(l => (
                <option key={l.id} value={l.id}>
                  {l.lastName}, {l.firstName} ({l.lrn})
                </option>
              ))}
            </select>
          </div>
        )}
      </aside>

      {/* CORE FORM VIEWS */}
      <div className="min-w-0 flex-1 space-y-5">
        {/* Form Header & Actions Toolbar */}
        <div className="flex flex-col gap-3 rounded-xl border border-slate-200/90 bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900 md:flex-row md:items-center md:justify-between print:hidden">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-indigo-600 dark:text-indigo-400">
              ARAL Form {activeFormTab}
            </p>
            <h2 className="mt-0.5 truncate text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
              {activeFormTab === 1 && "Remedial Learner Masterlist"}
              {activeFormTab === 2 && "Comprehensive Learner Profile"}
              {activeFormTab === 3 && "Attendance Monitoring Sheet"}
              {activeFormTab === 4 && "Remedial Session Log Registry"}
              {activeFormTab === 5 && "Diagnostic Pre-Test & Post-Test"}
              {activeFormTab === 6 && "Individual Learner Progress Logs"}
              {activeFormTab === 7 && "Official Parent Consent Letter"}
              {activeFormTab === 8 && "Weekly Accomplishment Report"}
              {activeFormTab === 9 && "Student Program Completion Report"}
              {activeFormTab === 10 && "School Consolidated Statistics"}
            </h2>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {activeFormTab === 1 && (
              <button
                type="button"
                onClick={exportMasterlistExcel}
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 cursor-pointer"
              >
                <Download size={14} />
                Export Excel
              </button>
            )}
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Printer size={14} />
              Print Form
            </button>
          </div>
        </div>

        {/* -------------------------------------------------------------
            FORM 1: LEARNER MASTERLIST
            ------------------------------------------------------------- */}
        {activeFormTab === 1 && (
          <div className="space-y-4 rounded-xl border border-slate-200/90 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            {enrolledStudents.length > 0 && learners.length === 0 && (
              <div className="flex flex-col gap-3 rounded-lg border border-indigo-200/80 bg-indigo-50/70 p-4 dark:border-indigo-900/60 dark:bg-indigo-950/30 md:flex-row md:items-center md:justify-between">
                <div className="space-y-0.5">
                  <h4 className="text-xs font-semibold text-indigo-900 dark:text-indigo-200">
                    Auto-populate ARAL with Section Learners
                  </h4>
                  <p className="text-xs text-indigo-800/80 dark:text-indigo-300/80">
                    Detected <strong>{enrolledStudents.length} students</strong> in section <strong>{selectedSection?.name || ""}</strong>. Import them to initialize DepEd ARAL forms.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm(`Are you sure you want to import all ${enrolledStudents.length} students into the ARAL Program masterlist?`)) {
                      enrolledStudents.forEach(student => {
                        const mapped = mapStudentToAralInput(student, selectedSection?.name);
                        const newL: AralLearner = {
                          id: `learner-${student.id || Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
                          ...mapped,
                          status: 'Enrolled',
                          consentSigned: false,
                          preTestScore: 0,
                          postTestScore: 0,
                          attendance: {},
                          progressRemarks: {}
                        };
                        onAddLearner(newL);
                      });
                      alert(`Successfully imported ${enrolledStudents.length} students into ARAL masterlist!`);
                    }
                  }}
                  className="shrink-0 whitespace-nowrap rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 cursor-pointer"
                >
                  Import Learners ({enrolledStudents.length})
                </button>
              </div>
            )}

            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between print:hidden">
              <div className="flex flex-1 flex-col gap-2.5 sm:flex-row">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-2.5 text-slate-400" size={15} />
                  <input
                    type="text"
                    placeholder="Search by name or LRN..."
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-800 outline-none transition-colors focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:ring-indigo-900/40"
                  />
                </div>
                <select
                  value={selectedSectionFilter}
                  onChange={e => setSelectedSectionFilter(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <option value="All">All Sections</option>
                  {uniqueSections.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>

              {isEditable && (
                <button
                  type="button"
                  onClick={() => setShowAddLearnerModal(true)}
                  className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 cursor-pointer"
                >
                  <Plus size={14} />
                  Identify Learner
                </button>
              )}
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200/90 dark:border-slate-800 print:block print:border-slate-300">
              {/* PRINT HEADER DEPED */}
              <div className="hidden border-b border-slate-200 py-6 text-center space-y-1 print:block">
                <span className="text-xs font-bold uppercase tracking-widest text-slate-400">Republic of the Philippines</span>
                <h4 className="text-sm font-black uppercase text-slate-800">Department of Education</h4>
                <p className="text-xs font-bold text-slate-600">{schoolInfo.region} • {schoolInfo.division}</p>
                <p className="text-xs font-medium text-slate-500">School ID: {schoolInfo.schoolId} • {schoolInfo.schoolName}</p>
                <h3 className="pt-2 text-base font-black text-slate-900">ARAL Form 1 – Remedial Learner Masterlist</h3>
              </div>

              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200/90 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                    <th className="px-4 py-3">LRN</th>
                    <th className="px-4 py-3">Full Name</th>
                    <th className="px-4 py-3">Grade / Section</th>
                    <th className="px-4 py-3">Parent / Guardian</th>
                    <th className="px-4 py-3">Consent</th>
                    <th className="px-4 py-3">Pre / Post</th>
                    <th className="px-4 py-3">Status</th>
                    {isEditable && <th className="px-4 py-3 text-right print:hidden">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700 dark:divide-slate-800 dark:text-slate-300">
                  {filteredLearners.map(l => (
                    <tr key={l.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="px-4 py-3 whitespace-nowrap font-mono font-semibold text-slate-900 tabular-nums dark:text-slate-100">{l.lrn}</td>
                      <td className="px-4 py-3">
                        <span className="font-semibold text-slate-900 dark:text-white">{l.lastName}, {l.firstName} {l.middleName}</span>
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400">{l.sex}</span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-medium text-slate-900 dark:text-slate-100">{l.gradeLevel}</span>
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                          {l.section} · <span className={l.program === 'Aral Plus' ? 'font-medium text-purple-600 dark:text-purple-400' : 'font-medium text-indigo-600 dark:text-indigo-400'}>{l.program || 'Aral Basic'}</span>
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="block text-slate-800 dark:text-slate-200">{l.parentName || '—'}</span>
                        <span className="text-[11px] text-slate-500 tabular-nums dark:text-slate-400">{l.parentContact}</span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={`font-medium ${
                          l.consentSigned
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}>
                          {l.consentSigned ? 'Signed' : 'Pending'}
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                        <span className="text-slate-500 dark:text-slate-400">{l.preTestScore || '—'}</span>
                        <span className="mx-1 text-slate-300 dark:text-slate-600">/</span>
                        <span className="font-semibold text-slate-900 dark:text-white">{l.postTestScore || '—'}</span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={`font-semibold ${
                          l.status === 'Completed'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : l.status === 'Enrolled'
                            ? 'text-indigo-600 dark:text-indigo-400'
                            : l.status === 'Dropped'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}>
                          {l.status}
                        </span>
                      </td>
                      {isEditable && (
                        <td className="px-4 py-3 text-right print:hidden">
                          <div className="flex justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingLearner(l);
                                setNewLearnerInput({
                                  lrn: l.lrn,
                                  lastName: l.lastName,
                                  firstName: l.firstName,
                                  middleName: l.middleName,
                                  extension: l.extension || '',
                                  gradeLevel: l.gradeLevel,
                                  section: l.section,
                                  sex: l.sex,
                                  birthdate: l.birthdate,
                                  parentName: l.parentName,
                                  parentContact: l.parentContact,
                                  learningNeeds: l.learningNeeds,
                                  initialAssessment: l.initialAssessment,
                                  teacherRecommendation: l.teacherRecommendation,
                                  program: l.program || 'Aral Basic'
                                });
                                setShowAddLearnerModal(true);
                              }}
                              className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-indigo-950/50 dark:hover:text-indigo-400 cursor-pointer"
                              title="Edit Learner"
                            >
                              <Edit size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteLearner(l.id)}
                              className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400 cursor-pointer"
                              title="Delete Learner"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                  {filteredLearners.length === 0 && (
                    <tr>
                      <td colSpan={isEditable ? 8 : 7} className="px-6 py-12 text-center text-slate-500 dark:text-slate-400">
                        No learners match your current filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* -------------------------------------------------------------
            FORM 2: LEARNER PROFILE
            ------------------------------------------------------------- */}
        {activeFormTab === 2 && selectedLearnerObj && (
          <div className="mx-auto max-w-3xl space-y-6 rounded-xl border border-slate-200/90 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 sm:p-8 print:border-0">
            <div className="space-y-1 border-b border-slate-200/90 pb-5 text-center dark:border-slate-800">
              <span className="text-[11px] font-semibold uppercase tracking-widest text-slate-500 dark:text-slate-400">Republic of the Philippines</span>
              <h4 className="text-xs font-bold uppercase text-slate-800 dark:text-slate-200">Department of Education</h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">{schoolInfo.region} • {schoolInfo.division}</p>
              <h3 className="pt-2 text-base font-semibold tracking-tight text-slate-900 dark:text-white">ARAL Form 2: Comprehensive Learner Profile</h3>
            </div>

            <div className="grid grid-cols-1 gap-6 text-xs md:grid-cols-2">
              <div className="space-y-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">A. Personal Information</p>
                <div>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">Learner Name</span>
                  <strong className="text-sm font-semibold text-slate-900 dark:text-white">{selectedLearnerObj.firstName} {selectedLearnerObj.middleName} {selectedLearnerObj.lastName} {selectedLearnerObj.extension}</strong>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">Learner LRN</span>
                  <strong className="font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-white">{selectedLearnerObj.lrn}</strong>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400">Grade & Section</span>
                    <strong className="font-medium text-slate-900 dark:text-slate-100">{selectedLearnerObj.gradeLevel} - {selectedLearnerObj.section}</strong>
                  </div>
                  <div>
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400">Gender</span>
                    <strong className="font-medium text-slate-900 dark:text-slate-100">{selectedLearnerObj.sex}</strong>
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">B. Parent / Guardian Information</p>
                <div>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">Parent / Guardian Name</span>
                  <strong className="font-semibold text-slate-900 dark:text-white">{selectedLearnerObj.parentName || '—'}</strong>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">Contact Number</span>
                  <strong className="font-medium text-slate-900 tabular-nums dark:text-slate-100">{selectedLearnerObj.parentContact || '—'}</strong>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">Consent Form Signed</span>
                  <strong className="font-medium text-slate-900 dark:text-slate-100">{selectedLearnerObj.consentSigned ? "Yes (Electronically Captured)" : "Pending Signature"}</strong>
                </div>
              </div>
            </div>

            <div className="space-y-4 border-t border-slate-100 pt-5 text-xs dark:border-slate-800">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">C. Diagnostic Needs Assessment</p>
              <div className="space-y-3">
                <div>
                  <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Identified Learning Gaps / Needs</span>
                  <p className="mt-1 rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-200">
                    {selectedLearnerObj.learningNeeds || "No learning gap entered yet."}
                  </p>
                </div>
                <div>
                  <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Initial Performance Level (Diagnostic Assessment)</span>
                  <p className="mt-1 rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-200">
                    {selectedLearnerObj.initialAssessment || "No initial diagnostic comments logged."}
                  </p>
                </div>
                <div>
                  <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Teacher Remedial Recommendations</span>
                  <p className="mt-1 rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-100">
                    {selectedLearnerObj.teacherRecommendation || "No recommendation entered."}
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* -------------------------------------------------------------
            FORM 3: ATTENDANCE MONITORING
            ------------------------------------------------------------- */}
        {activeFormTab === 3 && (
          <div className="space-y-4 rounded-xl border border-slate-200/90 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Log and review day-to-day attendance for enrolled ARAL learners.
              </p>
              <select
                value={selectedSectionFilter}
                onChange={e => setSelectedSectionFilter(e.target.value)}
                className="self-start rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 sm:self-auto"
              >
                <option value="All">All Sections</option>
                {uniqueSections.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200/90 dark:border-slate-800">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200/90 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                    <th className="px-4 py-3">Learner Name</th>
                    {["2026-07-01", "2026-07-02", "2026-07-03", "2026-07-06", "2026-07-07"].map(d => (
                      <th key={d} className="px-3 py-3 text-center whitespace-nowrap">{((d: any) => { try { const dt = new Date(d?.seconds ? d.seconds * 1000 : (typeof d?.toDate === "function" ? d.toDate() : d)); return isNaN(dt.getTime()) ? (() => "Unknown Date") : dt.toLocaleDateString.bind(dt); } catch(e) { return () => "Unknown Date"; } })(d)('en-US', { month: 'short', day: 'numeric' })}</th>
                    ))}
                    <th className="px-4 py-3 text-right whitespace-nowrap">Attendance %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700 dark:divide-slate-800 dark:text-slate-300">
                  {filteredLearners.filter(l => l.status === 'Identified' || l.status === 'Enrolled' || l.status === 'Completed').map(l => {
                    const dates = ["2026-07-01", "2026-07-02", "2026-07-03", "2026-07-06", "2026-07-07"];
                    const presentCount = dates.filter(d => l.attendance[d] === 'Present').length;
                    const logCount = dates.filter(d => l.attendance[d] !== undefined).length;
                    const attendancePercent = logCount > 0 ? Math.round((presentCount / logCount) * 100) : 100;

                    return (
                      <tr key={l.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white whitespace-nowrap">{l.lastName}, {l.firstName}</td>
                        {dates.map(d => (
                          <td key={d} className="px-3 py-2.5 text-center">
                            {isEditable ? (
                              <select
                                value={l.attendance[d] || ''}
                                onChange={e => {
                                  const updated = { ...l.attendance, [d]: e.target.value as any };
                                  onUpdateLearner({ ...l, attendance: updated });
                                }}
                                className={`rounded-md border px-2 py-1 text-[11px] font-medium outline-none ${
                                  l.attendance[d] === 'Present'
                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300'
                                    : l.attendance[d] === 'Absent'
                                    ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300'
                                    : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                                }`}
                              >
                                <option value="">—</option>
                                <option value="Present">Present</option>
                                <option value="Absent">Absent</option>
                                <option value="Excused">Excused</option>
                              </select>
                            ) : (
                              <span className={`text-[11px] font-semibold ${
                                l.attendance[d] === 'Present'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : l.attendance[d] === 'Absent'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-slate-400'
                              }`}>
                                {l.attendance[d] || '—'}
                              </span>
                            )}
                          </td>
                        ))}
                        <td className="px-4 py-3 text-right tabular-nums">
                          <span className={`font-semibold ${
                            attendancePercent >= 85
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}>
                            {attendancePercent}%
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* -------------------------------------------------------------
            FORM 4: SESSION LOGS
            ------------------------------------------------------------- */}
        {activeFormTab === 4 && (
          <div className="space-y-4 rounded-xl border border-slate-200/90 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Log remedial tutoring schedules and learning competencies covered.
              </p>
              {isEditable && (
                <button
                  type="button"
                  onClick={() => setShowAddSessionModal(true)}
                  className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 cursor-pointer"
                >
                  <Plus size={14} />
                  Log Remedial Session
                </button>
              )}
            </div>

            <div className="divide-y divide-slate-200/90 rounded-xl border border-slate-200/90 dark:divide-slate-800 dark:border-slate-800">
              {sessions.map((s, idx) => {
                const comp = competencies.find(c => c.id === s.competencyId);
                return (
                  <div key={s.id} className="space-y-3 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                        <span className="font-semibold text-indigo-600 tabular-nums dark:text-indigo-400">
                          Session #{sessions.length - idx}
                        </span>
                        <span className="font-medium text-slate-900 tabular-nums dark:text-white">{s.date}</span>
                        <span className="text-slate-500 dark:text-slate-400">{s.subject}</span>
                        <span className="text-slate-500 dark:text-slate-400">{s.gradeLevel} - {s.section}</span>
                      </div>
                      <span className="text-xs font-medium text-emerald-600 tabular-nums dark:text-emerald-400">
                        {s.presentCount} present
                      </span>
                    </div>

                    <div className="space-y-2 text-xs">
                      <p className="leading-relaxed text-slate-700 dark:text-slate-300">
                        {comp?.code && <span className="mr-2 font-mono font-semibold text-slate-900 dark:text-slate-100">{comp.code}</span>}
                        {comp?.week && <span className="mr-2 font-medium text-indigo-600 dark:text-indigo-400">{comp.week}</span>}
                        {comp?.lesson && <span className="mr-1 font-semibold text-slate-900 dark:text-white">{comp.lesson} —</span>}
                        {comp?.description}
                      </p>
                      <p className="leading-relaxed text-slate-600 dark:text-slate-400">{s.activities}</p>
                      <div className="grid grid-cols-1 gap-3 pt-1 md:grid-cols-3">
                        <div className="rounded-lg bg-slate-50/80 p-3 dark:bg-slate-800/40">
                          <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Reflection</span>
                          <p className="mt-1 italic leading-relaxed text-slate-600 dark:text-slate-300">&ldquo;{s.reflection}&rdquo;</p>
                        </div>
                        <div className="rounded-lg bg-slate-50/80 p-3 dark:bg-slate-800/40">
                          <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Challenges</span>
                          <p className="mt-1 leading-relaxed text-rose-700 dark:text-rose-400">{s.challenges}</p>
                        </div>
                        <div className="rounded-lg bg-slate-50/80 p-3 dark:bg-slate-800/40">
                          <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Remedial Intervention</span>
                          <p className="mt-1 leading-relaxed text-emerald-700 dark:text-emerald-400">{s.intervention}</p>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
              {sessions.length === 0 && (
                <div className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
                  No remedial sessions logged yet.
                </div>
              )}
            </div>
          </div>
        )}

        {/* -------------------------------------------------------------
            FORM 5: PRE-TEST & POST-TEST
            ------------------------------------------------------------- */}
        {activeFormTab === 5 && (
          <div className="space-y-4 rounded-xl border border-slate-200/90 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Review learning diagnostic growth scores out of 50.
            </p>

            <div className="overflow-x-auto rounded-xl border border-slate-200/90 dark:border-slate-800">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200/90 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                    <th className="px-4 py-3">Learner</th>
                    <th className="px-4 py-3 text-center">Pre-test (/50)</th>
                    <th className="px-4 py-3 text-center">Post-test (/50)</th>
                    <th className="px-4 py-3 text-right">Gain</th>
                    <th className="px-4 py-3 text-right">Improvement</th>
                    <th className="px-4 py-3">Performance Level</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700 dark:divide-slate-800 dark:text-slate-300">
                  {filteredLearners.filter(l => l.status === 'Enrolled' || l.status === 'Completed').map(l => {
                    const gain = Math.max(0, l.postTestScore - l.preTestScore);
                    const improvement = l.preTestScore > 0 ? Math.round((gain / l.preTestScore) * 100) : 0;

                    let level = "Beginning";
                    let levelColor = "text-rose-600 dark:text-rose-400";
                    if (l.postTestScore >= 45) {
                      level = "Highly Proficient";
                      levelColor = "text-emerald-600 dark:text-emerald-400";
                    } else if (l.postTestScore >= 35) {
                      level = "Proficient";
                      levelColor = "text-indigo-600 dark:text-indigo-400";
                    } else if (l.postTestScore >= 20) {
                      level = "Developing";
                      levelColor = "text-amber-600 dark:text-amber-400";
                    }

                    return (
                      <tr key={l.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white whitespace-nowrap">{l.lastName}, {l.firstName}</td>
                        <td className="px-4 py-2.5 text-center tabular-nums">
                          {isEditable ? (
                            <input
                              type="number"
                              min="0"
                              max="50"
                              value={l.preTestScore}
                              onChange={e => onUpdateLearner({ ...l, preTestScore: parseInt(e.target.value) || 0 })}
                              className="w-16 rounded-md border border-slate-200 bg-white px-2 py-1 text-center text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 tabular-nums"
                            />
                          ) : (
                            l.preTestScore
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-center tabular-nums">
                          {isEditable ? (
                            <input
                              type="number"
                              min="0"
                              max="50"
                              value={l.postTestScore}
                              onChange={e => onUpdateLearner({ ...l, postTestScore: parseInt(e.target.value) || 0 })}
                              className="w-16 rounded-md border border-slate-200 bg-white px-2 py-1 text-center text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 tabular-nums"
                            />
                          ) : (
                            l.postTestScore
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-slate-900 tabular-nums dark:text-white">+{gain}</td>
                        <td className="px-4 py-3 text-right font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">+{improvement}%</td>
                        <td className={`px-4 py-3 font-semibold whitespace-nowrap ${levelColor}`}>{level}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* -------------------------------------------------------------
            FORM 6: INDIVIDUAL PROGRESS LOGS
            ------------------------------------------------------------- */}
        {activeFormTab === 6 && (
          <div className="space-y-5 rounded-xl border border-slate-200/90 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center gap-3">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Target Learner</label>
              <select
                value={selectedStudentId}
                onChange={e => setSelectedStudentId(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                {learners.map(l => (
                  <option key={l.id} value={l.id}>{l.lastName}, {l.firstName}</option>
                ))}
              </select>
            </div>

            {selectedLearnerObj && (
              <div className="space-y-5">
                {isEditable && (
                  <form
                    onSubmit={e => {
                      e.preventDefault();
                      const form = e.currentTarget;
                      const fd = new FormData(form);
                      const week = parseInt(fd.get('week') as string);
                      const compId = fd.get('competencyId') as string;
                      const intervention = fd.get('intervention') as string;
                      const assessment = fd.get('assessment') as string;
                      const remarks = fd.get('remarks') as string;

                      const updatedRemarks = {
                        ...(selectedLearnerObj.progressRemarks || {}),
                        [week]: { competencyId: compId, intervention, assessment, remarks }
                      };
                      onUpdateLearner({ ...selectedLearnerObj, progressRemarks: updatedRemarks });
                      form.reset();
                      alert("Weekly Progress remarks updated successfully!");
                    }}
                    className="space-y-4 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/30 sm:p-5"
                  >
                    <p className="text-xs font-semibold text-slate-900 dark:text-white">
                      Log Weekly Progress for {selectedLearnerObj.firstName}
                    </p>
                    <div className="grid grid-cols-1 gap-3.5 md:grid-cols-4">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Remedial Week</label>
                        <select name="week" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
                          {[1,2,3,4,5,6,7,8].map(w => <option key={w} value={w}>Week {w}</option>)}
                        </select>
                      </div>
                      <div className="md:col-span-2">
                        <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Mapped Competency</label>
                        <select name="competencyId" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
                          {competencies.map(c => (
                            <option key={c.id} value={c.id}>
                              {c.week ? `[${c.week}] ` : ""}{c.lesson ? `${c.lesson} (${c.code})` : c.code} - {c.description.slice(0, 40)}...
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Assessment Level</label>
                        <select name="assessment" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
                          <option value="Developing">Developing</option>
                          <option value="Satisfactory">Satisfactory</option>
                          <option value="Highly Proficient">Highly Proficient</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Intervention Strategy</label>
                        <input name="intervention" required placeholder="Describe strategy used..." className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Remarks</label>
                        <input name="remarks" required placeholder="How did the student respond?" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
                      </div>
                    </div>

                    <button type="submit" className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 cursor-pointer">
                      Log Progress
                    </button>
                  </form>
                )}

                <div className="overflow-x-auto rounded-xl border border-slate-200/90 dark:border-slate-800">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200/90 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                        <th className="px-4 py-3">Week</th>
                        <th className="px-4 py-3">Competency</th>
                        <th className="px-4 py-3">Intervention</th>
                        <th className="px-4 py-3">Assessment</th>
                        <th className="px-4 py-3">Remarks</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700 dark:divide-slate-800 dark:text-slate-300">
                      {Object.entries(selectedLearnerObj.progressRemarks || {}).map(([weekNum, value]: any) => {
                        const comp = competencies.find(c => c.id === value.competencyId);
                        return (
                          <tr key={weekNum} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                            <td className="px-4 py-3 font-semibold text-slate-900 tabular-nums whitespace-nowrap dark:text-white">Week {weekNum}</td>
                            <td className="px-4 py-3">
                              {comp?.code && <span className="mr-2 font-mono font-semibold text-slate-900 dark:text-slate-100">{comp.code}</span>}
                              {comp?.week && <span className="mr-2 font-medium text-indigo-600 dark:text-indigo-400">{comp.week}</span>}
                              {comp?.lesson && <span className="mr-1 font-semibold text-slate-800 dark:text-slate-200">{comp.lesson} —</span>}
                              <span className="text-slate-500 dark:text-slate-400">{comp?.description}</span>
                            </td>
                            <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{value.intervention}</td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <span className={`font-semibold ${
                                value.assessment === 'Highly Proficient'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : value.assessment === 'Satisfactory'
                                  ? 'text-indigo-600 dark:text-indigo-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}>
                                {value.assessment}
                              </span>
                            </td>
                            <td className="px-4 py-3 italic text-slate-500 dark:text-slate-400">&ldquo;{value.remarks}&rdquo;</td>
                          </tr>
                        );
                      })}
                      {Object.keys(selectedLearnerObj.progressRemarks || {}).length === 0 && (
                        <tr>
                          <td colSpan={5} className="px-6 py-10 text-center text-slate-500 dark:text-slate-400">
                            No weekly progress records entered yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* -------------------------------------------------------------
            FORM 7: PARENT CONSENT
            ------------------------------------------------------------- */}
        {activeFormTab === 7 && selectedLearnerObj && (
          <div className="mx-auto max-w-2xl space-y-6 rounded-xl border border-slate-200/90 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900 print:block print:border-0 print:p-0">
            
            {/* DEPED LETTERS */}
            <div className="space-y-1 border-b border-slate-200/80 pb-4 text-center dark:border-slate-800">
              <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">Republic of the Philippines</span>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-900 dark:text-white print:font-black">Department of Education</h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{schoolInfo.region} · {schoolInfo.division}</p>
              <h3 className="pt-3 text-sm font-semibold uppercase tracking-wide text-slate-900 dark:text-white print:font-black">ARAL Program Parent Consent &amp; Permit</h3>
            </div>

            <div className="space-y-4 pt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
              <p className="text-right font-medium text-slate-600 tabular-nums dark:text-slate-400">
                Date: <span className="font-semibold text-slate-900 dark:text-white">{selectedLearnerObj.consentDate || new Date().toISOString().split('T')[0]}</span>
              </p>
              
              <p>To the Adviser of <strong className="font-semibold text-slate-900 dark:text-white">{selectedLearnerObj.gradeLevel} - {selectedLearnerObj.section}</strong>,</p>
              
              <p>
                I hereby permit my child, <strong className="font-semibold text-slate-900 dark:text-white">{selectedLearnerObj.firstName} {selectedLearnerObj.middleName} {selectedLearnerObj.lastName}</strong>, to participate in the{' '}
                <strong className="font-semibold text-slate-900 dark:text-white">Academic Recovery and Accessible Learning (ARAL) Program</strong> remediation sessions officially scheduled by the school.
              </p>
              
              <p>
                I understand that this remedial program is designed to support my child&apos;s learning progress in crucial academic areas such as <strong className="font-semibold text-slate-900 dark:text-white">{selectedLearnerObj.learningNeeds || 'Reading and Mathematics'}</strong>.{' '}
                The sessions will be handled by qualified school tutors/teachers after regular school hours or during scheduled remedial blocks.
              </p>

              <div className="grid grid-cols-1 gap-6 border-t border-slate-200/80 pt-6 md:grid-cols-2 dark:border-slate-800">
                <div>
                  <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">Parent / Guardian Name</span>
                  <p className="border-b border-slate-200 pb-1.5 text-sm font-semibold text-slate-900 dark:border-slate-700 dark:text-white">{selectedLearnerObj.parentName || "_______________________"}</p>
                  <p className="mt-1.5 text-[11px] italic text-slate-500 dark:text-slate-400">Authorized Parent/Guardian signature authority</p>
                </div>

                <div className="space-y-2">
                  <span className="block text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">Captured E-Signature</span>
                  {selectedLearnerObj.consentSignature ? (
                    <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-white p-2.5 dark:border-slate-700">
                      <img src={selectedLearnerObj.consentSignature} alt="Parent Signature" className="max-h-16" />
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-4 text-center italic text-slate-500 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-400">
                      No signature captured yet.
                    </div>
                  )}
                </div>
              </div>

              {/* Electronic Signature Drawing board */}
              {isEditable && !selectedLearnerObj.consentSignature && (
                <div className="space-y-3 rounded-xl border border-slate-200/90 bg-slate-50/80 p-5 dark:border-slate-800 dark:bg-slate-800/40 print:hidden">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white">
                      Capture Electronic Signature
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">Sign inside the box below</span>
                  </div>
                  <div className="flex justify-center overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-700">
                    <canvas
                      ref={canvasRef}
                      width={400}
                      height={150}
                      onMouseDown={startDrawing}
                      onMouseMove={draw}
                      onMouseUp={stopDrawing}
                      onMouseLeave={stopDrawing}
                      onTouchStart={startDrawing}
                      onTouchMove={draw}
                      onTouchEnd={stopDrawing}
                      className="max-w-full cursor-crosshair bg-white"
                    />
                  </div>
                  <div className="flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={clearSignature}
                      className="cursor-pointer whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Clear Board
                    </button>
                    <button
                      type="button"
                      onClick={saveSignature}
                      className="cursor-pointer whitespace-nowrap rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700"
                    >
                      Save &amp; Attach Signature
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* -------------------------------------------------------------
            FORM 8: WEEKLY ACCOMPLISHMENT REPORT
            ------------------------------------------------------------- */}
        {activeFormTab === 8 && (
          <div className="mx-auto max-w-3xl space-y-6 rounded-xl border border-slate-200/90 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900 print:border-0 print:p-0">
            
            {/* DEPED HEADER */}
            <div className="space-y-1 border-b border-slate-200/80 pb-4 text-center dark:border-slate-800">
              <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">Republic of the Philippines</span>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-900 dark:text-white print:font-black">Department of Education</h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{schoolInfo.region} · {schoolInfo.division}</p>
              <h3 className="pt-2 text-sm font-semibold uppercase tracking-wide text-slate-900 dark:text-white print:font-black">ARAL Form 8: Weekly Accomplishment Report</h3>
            </div>

            {/* Accomplishment details */}
            <div className="grid grid-cols-2 divide-x divide-y divide-slate-200/80 overflow-hidden rounded-xl border border-slate-200/90 bg-slate-50/60 text-xs md:grid-cols-4 md:divide-y-0 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-800/30">
              <div className="p-3.5">
                <span className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">Week Range</span>
                <strong className="font-semibold text-slate-900 tabular-nums dark:text-white">Week 1–2 Summary</strong>
              </div>
              <div className="p-3.5">
                <span className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">Active Learners</span>
                <strong className="font-semibold text-slate-900 tabular-nums dark:text-white">{learners.filter(l => l.status === 'Enrolled').length} Learners</strong>
              </div>
              <div className="p-3.5">
                <span className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">Sessions Conducted</span>
                <strong className="font-semibold text-slate-900 tabular-nums dark:text-white">{sessions.length} sessions</strong>
              </div>
              <div className="p-3.5">
                <span className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">Avg Attendance Rate</span>
                <strong className="font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">95% average</strong>
              </div>
            </div>

            <div className="space-y-5 pt-1 text-xs text-slate-600 dark:text-slate-300">
              <div className="space-y-2">
                <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">A. Core Competencies Covered</h4>
                <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200/90 dark:divide-slate-800 dark:border-slate-800">
                  {competencies.slice(0, 3).map(c => (
                    <li key={c.id} className="px-4 py-2.5 leading-relaxed text-slate-700 dark:text-slate-300">
                      <span className="mr-2 font-mono text-[11px] font-semibold text-slate-900 dark:text-slate-100">{c.code}</span>
                      {c.week && <span className="mr-2 font-medium text-indigo-600 dark:text-indigo-400">{c.week}</span>}
                      {c.lesson && <span className="mr-1 font-semibold text-slate-800 dark:text-slate-200">{c.lesson} —</span>}
                      <span className="text-slate-600 dark:text-slate-400">{c.description}</span>
                    </li>
                  ))}
                  {competencies.length === 0 && (
                    <li className="px-4 py-4 text-center text-slate-500 dark:text-slate-400">No competencies configured yet.</li>
                  )}
                </ul>
              </div>

              <div className="space-y-3">
                <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">B. Accomplishment Logs</h4>
                <div className="divide-y divide-slate-200/80 overflow-hidden rounded-xl border border-slate-200/90 dark:divide-slate-800 dark:border-slate-800">
                  <div className="bg-slate-50/40 p-4 dark:bg-slate-800/20">
                    <span className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">Highlights &amp; Achievements</span>
                    <p className="leading-relaxed text-slate-700 dark:text-slate-200">
                      Successfully introduced signed integers arithmetic rules. Active student-to-student coaching model responded incredibly well.
                    </p>
                  </div>
                  <div className="p-4">
                    <span className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">Challenges Encountered</span>
                    <p className="leading-relaxed text-rose-700 dark:text-rose-400">
                      Juan dela Cruz requires individualized support and slower instructional pacing. Slow comprehension rate under timed quiz worksheets.
                    </p>
                  </div>
                  <div className="bg-slate-50/40 p-4 dark:bg-slate-800/20">
                    <span className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">Recommendations &amp; Adjustments</span>
                    <p className="leading-relaxed text-indigo-700 dark:text-indigo-400">
                      Integrate more visual colored block models for fraction computations. Extend remedial time from 40 to 60 minutes for select slow readers.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* -------------------------------------------------------------
            FORM 9: COMPLETION SUMMARY
            ------------------------------------------------------------- */}
        {activeFormTab === 9 && selectedLearnerObj && (
          <div className="mx-auto max-w-2xl space-y-6 rounded-xl border border-slate-200/90 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900 print:border-0 print:p-0">
            
            {/* DEPED HEADER */}
            <div className="space-y-1 border-b border-slate-200/80 pb-4 text-center dark:border-slate-800">
              <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">Republic of the Philippines</span>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-900 dark:text-white print:font-black">Department of Education</h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{schoolInfo.region} · {schoolInfo.division}</p>
              <h3 className="pt-2 text-sm font-semibold uppercase tracking-wide text-slate-900 dark:text-white print:font-black">ARAL Form 9: Learner Completion Report</h3>
            </div>

            <div className="space-y-5 text-xs text-slate-600 dark:text-slate-300">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <span className="mb-0.5 block text-[11px] font-medium text-slate-500 dark:text-slate-400">Student LRN</span>
                  <strong className="font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-white">{selectedLearnerObj.lrn}</strong>
                </div>
                <div>
                  <span className="mb-0.5 block text-[11px] font-medium text-slate-500 dark:text-slate-400">Student Name</span>
                  <strong className="text-sm font-semibold text-slate-900 dark:text-white">{selectedLearnerObj.lastName}, {selectedLearnerObj.firstName}</strong>
                </div>
              </div>

              {/* Progress and diagnostic growth stats */}
              <div className="space-y-4 rounded-xl border border-slate-200/90 bg-slate-50/60 p-5 dark:border-slate-800 dark:bg-slate-800/30">
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Remediation Program Summary Metrics</span>
                
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  {/* Pre/Post improvement rate */}
                  <div className="space-y-2">
                    <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Diagnostic score improvement</span>
                    <div className="flex items-baseline gap-2">
                      <span className="text-xl font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">+{Math.max(0, selectedLearnerObj.postTestScore - selectedLearnerObj.preTestScore)} / 50</span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">Score gain</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                      <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${Math.min(100, Math.max(0, (selectedLearnerObj.postTestScore / 50) * 100))}%` }} />
                    </div>
                  </div>

                  {/* Attendance overall rate */}
                  <div className="space-y-2">
                    <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Attendance rate</span>
                    <div className="flex items-baseline gap-2">
                      <span className="text-xl font-semibold text-indigo-600 tabular-nums dark:text-indigo-400">92%</span>
                      <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">Passed threshold</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                      <div className="h-full rounded-full bg-indigo-500 transition-all" style={{ width: '92%' }} />
                    </div>
                  </div>
                </div>
              </div>

              {/* Final Assessments */}
              <div className="space-y-4">
                <div>
                  <span className="mb-1.5 block text-[11px] font-medium text-slate-500 dark:text-slate-400">Tutor Assessment Summary</span>
                  <p className="rounded-xl border border-slate-200/90 bg-slate-50/50 p-4 leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-800/30 dark:text-slate-300">
                    The learner demonstrated substantial growth and active engagement throughout the remediation blocks.
                    Can solve multi-step integer math rules correctly and skim basic educational readings with ease.
                  </p>
                </div>

                <div>
                  <span className="mb-1.5 block text-[11px] font-medium text-slate-500 dark:text-slate-400">Final Program Recommendation</span>
                  <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200/80 bg-emerald-50/70 p-4 dark:border-emerald-800/60 dark:bg-emerald-950/30">
                    <CheckCircle className="mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" size={16} />
                    <p className="font-medium leading-relaxed text-emerald-800 dark:text-emerald-300">
                      <strong className="font-semibold">PROMOTED:</strong> Learner has completed all recovery milestones and is recommended for regular level progress.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* -------------------------------------------------------------
            FORM 10: CONSOLIDATED STATISTICS
            ------------------------------------------------------------- */}
        {activeFormTab === 10 && (() => {
          // Aggregate learners dynamically
          const groups: {
            [key: string]: {
              grade: string;
              subject: string;
              track: 'Aral Basic' | 'Aral Plus';
              identified: number;
              enrolled: number;
              completed: number;
              totalPre: number;
              totalPost: number;
              testedCount: number;
            }
          } = {};

          learners.forEach(l => {
            const grade = l.gradeLevel || 'Grade 7';
            const track = l.program || 'Aral Basic';
            let subject = 'Reading';
            const needs = (l.learningNeeds || '').toLowerCase();
            const initial = (l.initialAssessment || '').toLowerCase();
            if (needs.includes('math') || needs.includes('number') || needs.includes('fraction') || needs.includes('numeracy') ||
                initial.includes('numeracy') || initial.includes('math') || initial.includes('computation')) {
              subject = 'Mathematics';
            } else if (needs.includes('science') || initial.includes('science')) {
              subject = 'Science';
            }

            const key = `${grade}-${subject}-${track}`;
            if (!groups[key]) {
              groups[key] = {
                grade,
                subject,
                track,
                identified: 0,
                enrolled: 0,
                completed: 0,
                totalPre: 0,
                totalPost: 0,
                testedCount: 0
              };
            }

            groups[key].identified++;
            if (l.status === 'Enrolled' || l.status === 'Completed') {
              groups[key].enrolled++;
            }
            if (l.status === 'Completed') {
              groups[key].completed++;
            }

            if (l.preTestScore > 0 || l.postTestScore > 0) {
              groups[key].totalPre += l.preTestScore || 0;
              groups[key].totalPost += l.postTestScore || 0;
              groups[key].testedCount++;
            }
          });

          let rows = Object.values(groups);
          
          // Fallback static entries if no real learners exist yet
          if (rows.length === 0) {
            rows = [
              { grade: 'Grade 7', subject: 'Mathematics', track: 'Aral Basic', identified: 2, enrolled: 2, completed: 1, totalPre: 15, totalPost: 33, testedCount: 2 },
              { grade: 'Grade 7', subject: 'Reading', track: 'Aral Plus', identified: 1, enrolled: 1, completed: 0, totalPre: 14, totalPost: 34, testedCount: 1 },
              { grade: 'Grade 8', subject: 'Science', track: 'Aral Plus', identified: 1, enrolled: 1, completed: 0, totalPre: 0, totalPost: 0, testedCount: 0 }
            ];
          }

          return (
            <div className="space-y-4 rounded-xl border border-slate-200/90 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">ARAL Program Track Diagnostics &amp; Completion Analytics</h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Consolidated recovery statistics across grade levels, program tracks, and subjects</p>
              </div>

              {/* Consolidated Statistics Table */}
              <div className="overflow-x-auto rounded-xl border border-slate-200/90 dark:border-slate-800">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/90 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                      <th className="px-4 py-3">Grade Level</th>
                      <th className="px-4 py-3">Program Track</th>
                      <th className="px-4 py-3">Remedial Subject</th>
                      <th className="px-4 py-3 text-right">Identified</th>
                      <th className="px-4 py-3 text-right">Enrolled</th>
                      <th className="px-4 py-3 text-right">Completed</th>
                      <th className="px-4 py-3 text-right">Avg Gain Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700 dark:divide-slate-800 dark:text-slate-300">
                    {rows.map((row, idx) => {
                      let gainRateText = 'Not tested';
                      if (row.testedCount > 0) {
                        const preAvg = row.totalPre / row.testedCount;
                        const postAvg = row.totalPost / row.testedCount;
                        if (preAvg > 0) {
                          const rate = ((postAvg - preAvg) / preAvg) * 100;
                          gainRateText = `+${rate.toFixed(0)}% improvement`;
                        } else if (postAvg > 0) {
                          gainRateText = `+${(postAvg * 2).toFixed(0)}% gain`;
                        }
                      }
                      return (
                        <tr key={idx} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="px-4 py-3 font-semibold text-slate-900 whitespace-nowrap dark:text-white">{row.grade}</td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span className={`font-medium ${
                              row.track === 'Aral Plus'
                                ? 'text-violet-600 dark:text-violet-400'
                                : 'text-indigo-600 dark:text-indigo-400'
                            }`}>
                              {row.track}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{row.subject}</td>
                          <td className="px-4 py-3 text-right tabular-nums text-slate-700 dark:text-slate-300">{row.identified}</td>
                          <td className="px-4 py-3 text-right tabular-nums text-slate-700 dark:text-slate-300">{row.enrolled}</td>
                          <td className="px-4 py-3 text-right tabular-nums text-slate-700 dark:text-slate-300">{row.completed}</td>
                          <td className={`px-4 py-3 text-right font-semibold tabular-nums whitespace-nowrap ${gainRateText === 'Not tested' ? 'font-normal text-slate-400 dark:text-slate-500' : 'text-emerald-600 dark:text-emerald-400'}`}>
                            {gainRateText}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })()}

      </div>

      {/* =============================================================
          MODAL: ADD/EDIT LEARNER (FORM 1)
          ============================================================= */}
      {showAddLearnerModal && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200/80 bg-white px-6 py-4 dark:border-slate-800 dark:bg-slate-900">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  {editingLearner ? "Edit Learner Record" : "Identify Learner for ARAL Program"}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {editingLearner ? "Update learner profile and program status" : "Register a learner for ARAL Form 1 & Form 2"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowAddLearnerModal(false);
                  setEditingLearner(null);
                }}
                className="cursor-pointer rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                Close
              </button>
            </div>

            <form onSubmit={editingLearner ? (e) => {
              e.preventDefault();
              onUpdateLearner({ ...editingLearner, ...newLearnerInput });
              setShowAddLearnerModal(false);
              setEditingLearner(null);
            } : handleAddLearnerSubmit} className="space-y-4 p-6 text-xs">
              
              {!editingLearner && enrolledStudents.length > 0 && (
                <div className="space-y-1.5 rounded-xl border border-slate-200/90 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
                  <label className="block text-[11px] font-semibold text-indigo-700 dark:text-indigo-400">
                    Select Student from Class Database (Optional)
                  </label>
                  <select
                    onChange={(e) => {
                      const studentId = e.target.value;
                      const student = enrolledStudents.find(s => s.id === studentId);
                      if (student) {
                        const mapped = mapStudentToAralInput(student, selectedSection?.name);
                        setNewLearnerInput(mapped);
                      }
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    defaultValue=""
                  >
                    <option value="" disabled>Choose a student to auto-fill form...</option>
                    {enrolledStudents.map(s => {
                      const exists = learners.some(l => l.lrn === s.lrn);
                      return (
                        <option key={s.id} value={s.id}>
                          {s.lastName ? `${s.lastName}, ${s.firstName}` : s.name} {exists ? " (Already in ARAL)" : ""}
                        </option>
                      );
                    })}
                  </select>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Auto-fills LRN, section, full name, gender, birthdate, parent/guardian, and contact number.
                  </p>
                </div>
              )}
              
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Learner LRN (12 digits)</label>
                  <input
                    type="text"
                    required
                    maxLength={12}
                    placeholder="LRN Number"
                    value={newLearnerInput.lrn}
                    onChange={e => setNewLearnerInput(prev => ({ ...prev, lrn: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 tabular-nums outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Advisory Section</label>
                  {sections.length > 0 ? (
                    <div className="space-y-1.5">
                      <select
                        value={isCustomSec ? "custom_option_key" : newLearnerInput.section}
                        onChange={e => {
                          const val = e.target.value;
                          if (val === "custom_option_key") {
                            setNewLearnerInput(prev => ({ ...prev, section: "" }));
                          } else {
                            const matchedSec = sections.find(s => s.name === val);
                            setNewLearnerInput(prev => ({
                              ...prev,
                              section: val,
                              gradeLevel: matchedSec ? `Grade ${matchedSec.gradeLevel}` : prev.gradeLevel
                            }));
                          }
                        }}
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      >
                        <option value="" disabled>Select advisory section...</option>
                        {sections.map(s => (
                          <option key={s.id} value={s.name}>
                            {s.name} (Grade {s.gradeLevel} - {s.adviserName || 'No Adviser'})
                          </option>
                        ))}
                        <option value="custom_option_key">-- Type Custom Section --</option>
                      </select>
                      
                      {isCustomSec && (
                        <input
                          type="text"
                          required
                          placeholder="Type custom section name..."
                          value={newLearnerInput.section}
                          onChange={e => setNewLearnerInput(prev => ({ ...prev, section: e.target.value }))}
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      )}
                    </div>
                  ) : (
                    <input
                      type="text"
                      required
                      placeholder="Section Name"
                      value={newLearnerInput.section}
                      onChange={e => setNewLearnerInput(prev => ({ ...prev, section: e.target.value }))}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Last Name</label>
                  <input
                    type="text"
                    required
                    value={newLearnerInput.lastName}
                    onChange={e => setNewLearnerInput(prev => ({ ...prev, lastName: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">First Name</label>
                  <input
                    type="text"
                    required
                    value={newLearnerInput.firstName}
                    onChange={e => setNewLearnerInput(prev => ({ ...prev, firstName: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Middle Name</label>
                  <input
                    type="text"
                    value={newLearnerInput.middleName}
                    onChange={e => setNewLearnerInput(prev => ({ ...prev, middleName: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Gender</label>
                  <select
                    value={newLearnerInput.sex}
                    onChange={e => setNewLearnerInput(prev => ({ ...prev, sex: e.target.value as any }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Grade Level</label>
                  <select
                    value={newLearnerInput.gradeLevel}
                    onChange={e => setNewLearnerInput(prev => ({ ...prev, gradeLevel: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="Grade 7">Grade 7</option>
                    <option value="Grade 8">Grade 8</option>
                    <option value="Grade 9">Grade 9</option>
                    <option value="Grade 10">Grade 10</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Birthdate</label>
                  <input
                    type="date"
                    required
                    value={newLearnerInput.birthdate}
                    onChange={e => setNewLearnerInput(prev => ({ ...prev, birthdate: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 tabular-nums outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-indigo-700 dark:text-indigo-400">ARAL Program Track</label>
                <select
                  value={newLearnerInput.program}
                  onChange={e => setNewLearnerInput(prev => ({ ...prev, program: e.target.value as any }))}
                  className="w-full rounded-lg border border-indigo-200 bg-indigo-50/40 px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-indigo-800 dark:bg-indigo-950/30 dark:text-slate-100"
                >
                  <option value="Aral Basic">Aral Basic (Foundational Literacy &amp; Numeracy)</option>
                  <option value="Aral Plus">Aral Plus (Grade-Level Competency Enrichment)</option>
                </select>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <strong className="font-semibold text-slate-700 dark:text-slate-300">Aral Basic</strong> focuses on reading and fundamental numeracy.{' '}
                  <strong className="font-semibold text-slate-700 dark:text-slate-300">Aral Plus</strong> focuses on advanced grade-level recovery.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Parent / Guardian Name</label>
                  <input
                    type="text"
                    required
                    value={newLearnerInput.parentName}
                    onChange={e => setNewLearnerInput(prev => ({ ...prev, parentName: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Parent Contact Number</label>
                  <input
                    type="text"
                    required
                    value={newLearnerInput.parentContact}
                    onChange={e => setNewLearnerInput(prev => ({ ...prev, parentContact: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 tabular-nums outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              {/* Comprehensive Form 2 parameters */}
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Learning Gaps / Needs (Form 2)</label>
                <input
                  type="text"
                  placeholder="e.g. Struggles with division of negative integers"
                  value={newLearnerInput.learningNeeds}
                  onChange={e => setNewLearnerInput(prev => ({ ...prev, learningNeeds: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Initial Assessment Comments (Form 2)</label>
                <input
                  type="text"
                  placeholder="e.g. Low numeracy level (Beginning)"
                  value={newLearnerInput.initialAssessment}
                  onChange={e => setNewLearnerInput(prev => ({ ...prev, initialAssessment: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Tutor Action Recommendation (Form 2)</label>
                <input
                  type="text"
                  placeholder="e.g. Needs intense diagnostic worksheets and visual blocks"
                  value={newLearnerInput.teacherRecommendation}
                  onChange={e => setNewLearnerInput(prev => ({ ...prev, teacherRecommendation: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>

              {/* Status field if editing */}
              {editingLearner && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Program Status</label>
                  <select
                    value={editingLearner.status}
                    onChange={e => setEditingLearner(prev => prev ? ({ ...prev, status: e.target.value as any }) : null)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="Identified">Identified</option>
                    <option value="Enrolled">Enrolled</option>
                    <option value="Completed">Completed</option>
                    <option value="Dropped">Dropped</option>
                  </select>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 border-t border-slate-200/80 pt-4 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddLearnerModal(false);
                    setEditingLearner(null);
                  }}
                  className="cursor-pointer rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="cursor-pointer rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700"
                >
                  {editingLearner ? "Save Learner" : "Register & Identify Learner"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =============================================================
          MODAL: ADD REMEDIAL SESSION (FORM 4)
          ============================================================= */}
      {showAddSessionModal && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200/80 bg-white px-6 py-4 dark:border-slate-800 dark:bg-slate-900">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Log Remedial Tutoring Session
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">Record attendance, competency, and teacher reflection (Form 4)</p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddSessionModal(false)}
                className="cursor-pointer rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleAddSessionSubmit} className="space-y-4 p-6 text-xs">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Session Date</label>
                  <input
                    type="date"
                    required
                    value={newSessionInput.date}
                    onChange={e => setNewSessionInput(prev => ({ ...prev, date: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 tabular-nums outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Target Subject</label>
                  <select
                    value={newSessionInput.subject}
                    onChange={e => setNewSessionInput(prev => ({ ...prev, subject: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="Mathematics">Mathematics</option>
                    <option value="Reading">Reading / English</option>
                    <option value="Science">Science</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Grade Level</label>
                  <select
                    value={newSessionInput.gradeLevel}
                    onChange={e => setNewSessionInput(prev => ({ ...prev, gradeLevel: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="Grade 7">Grade 7</option>
                    <option value="Grade 8">Grade 8</option>
                    <option value="Grade 9">Grade 9</option>
                    <option value="Grade 10">Grade 10</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">ARAL Class</label>
                  {aralClasses.length > 0 ? (
                    <div className="space-y-1.5">
                      <select
                        value={isCustomSessionSec ? "custom_option_key" : newSessionInput.section}
                        onChange={e => {
                          const val = e.target.value;
                          if (val === "custom_option_key") {
                            setNewSessionInput(prev => ({ ...prev, section: "" }));
                          } else {
                            const matchedClass = aralClasses.find(c => c.name === val);
                            setNewSessionInput(prev => ({
                              ...prev,
                              section: val,
                              gradeLevel: matchedClass ? `Grade ${matchedClass.gradeLevel}` : prev.gradeLevel,
                              subject: matchedClass?.targetSubject && ["Mathematics", "Reading", "Science"].includes(matchedClass.targetSubject)
                                ? matchedClass.targetSubject
                                : (matchedClass?.targetSubject === "Reading / English" ? "Reading" : prev.subject),
                              presentCount: matchedClass ? (matchedClass.studentIds?.length || 1) : prev.presentCount
                            }));
                          }
                        }}
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      >
                        <option value="" disabled>Select ARAL class...</option>
                        {aralClasses.map(c => (
                          <option key={c.id} value={c.name}>
                            {c.name} (Grade {c.gradeLevel} - {c.targetSubject || 'General'})
                          </option>
                        ))}
                        <option value="custom_option_key">-- Type Custom Class Name --</option>
                      </select>
                      
                      {isCustomSessionSec && (
                        <input
                          type="text"
                          required
                          placeholder="Type custom class name..."
                          value={newSessionInput.section}
                          onChange={e => setNewSessionInput(prev => ({ ...prev, section: e.target.value }))}
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      )}
                    </div>
                  ) : (
                    <input
                      type="text"
                      required
                      placeholder="Type ARAL class name..."
                      value={newSessionInput.section}
                      onChange={e => setNewSessionInput(prev => ({ ...prev, section: e.target.value }))}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Present Count</label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={newSessionInput.presentCount}
                    onChange={e => setNewSessionInput(prev => ({ ...prev, presentCount: parseInt(e.target.value) || 1 }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 tabular-nums outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Select Core Competency</label>
                <select
                  value={newSessionInput.competencyId}
                  onChange={e => setNewSessionInput(prev => ({ ...prev, competencyId: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  {competencies.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.week ? `[${c.week}] ` : ""}{c.lesson ? `${c.lesson} (${c.code})` : c.code} - {c.description.slice(0, 50)}...
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Activities Conducted</label>
                <textarea
                  required
                  rows={2}
                  value={newSessionInput.activities}
                  onChange={e => setNewSessionInput(prev => ({ ...prev, activities: e.target.value }))}
                  className="w-full resize-none rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Teacher Reflection</label>
                  <input
                    type="text"
                    required
                    value={newSessionInput.reflection}
                    onChange={e => setNewSessionInput(prev => ({ ...prev, reflection: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Challenges Encountered</label>
                  <input
                    type="text"
                    required
                    value={newSessionInput.challenges}
                    onChange={e => setNewSessionInput(prev => ({ ...prev, challenges: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Remedial Intervention</label>
                  <input
                    type="text"
                    required
                    value={newSessionInput.intervention}
                    onChange={e => setNewSessionInput(prev => ({ ...prev, intervention: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Remedial Tutor / Teacher Name</label>
                <input
                  type="text"
                  required
                  value={newSessionInput.teacherName}
                  onChange={e => setNewSessionInput(prev => ({ ...prev, teacherName: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-200/80 pt-4 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowAddSessionModal(false)}
                  className="cursor-pointer rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="cursor-pointer rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700"
                >
                  Log Session
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};
