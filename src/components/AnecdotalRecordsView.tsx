import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Plus, Search, FileText, Calendar, Clock, User, BookOpen, Tag, Filter, X, 
  HelpCircle, Trash2, Edit2, ChevronDown, CheckCircle, BarChart2, MessageSquare, 
  ArrowLeft, Download, AlertCircle, Sparkles, AlertTriangle, Printer, Loader2, Shield
} from 'lucide-react';
import { 
  collection, addDoc, updateDoc, deleteDoc, doc, onSnapshot, 
  query, where, orderBy 
} from 'firebase/firestore';
import { db, handleFirestoreError, safeGetDocs as getDocs } from '../firebase';
import { Student, Section, Subject, UserProfile, AnecdotalRecord } from '../types';
import { formatStudentName } from '../utils';
import { motion, AnimatePresence } from 'motion/react';
import jsPDF from 'jspdf';
import * as XLSX from 'xlsx';

export const getOffensePenalty = (level: 'level1' | 'level2' | 'level3', offenseCount: number): string => {
  if (level === 'level2') {
    if (offenseCount === 1) return "Suspension from classes for five (5) days, Summon of Parents, and referral to the Social Welfare Development Office";
    if (offenseCount === 2) return "Non-readmission";
    return "Exclusion";
  } else if (level === 'level3') {
    return "Exclusion";
  } else {
    // Default to level 1 for safety
    if (offenseCount === 1) return "Written reprimand and Summon of Parents";
    if (offenseCount === 2) return "Suspension from classes for three (3) days";
    return "Suspension from classes for five (5) days";
  }
};

export const LEVEL_OFFENSES = {
  level1: [
    "Uttering profanities / swearwords against a learner",
    "Disruptive behavior and/or pranks against a learner",
    "Grabbing belongings of another learner without permission",
    "Punching, pinching another learner which does not result in physical injuries",
    "Fighting a learner which does not result in physical injuries"
  ],
  level2: [
    "Stalking behavior against a learner",
    "Catcalling, wolf-whistling, persistent unwanted invitations or sexist remarks/slurs against a learner",
    "Assaulting or inflicting slight physical injuries to another learner",
    "Theft or stealing learner's belongings",
    "Intimidating or threatening a learner"
  ],
  level3: [
    "Inflicting physical injuries to another learner when the victim is incapacitated or requires medical intervention for 10 days or more",
    "Offensive physical/body gestures, flashing, indecent exposure, public masturbation, groping, or similar lewd sexual actions",
    "Uploading and sharing recorded or live videos which degrades, demeans or shames other learners",
    "Uploading and sharing recorded/live video, photo, or voice with sexual content in the social media or to any person"
  ]
};

export const CATEGORY_OFFENSES: Record<string, string[]> = {
  academic: [
    "Consistently submitting school assignments/projects past the deadline",
    "Displaying lack of focus, sleeping in class, or disengagement during lectures",
    "Showing significant improvement in class participation and test scores",
    "Failing multiple quizzes and needs remedial class support"
  ],
  social: [
    "Struggles to cooperate with classmates during group/collaborative activities",
    "Exhibiting signs of extreme anxiety, withdrawal from interactive school activities",
    "Initiating a friendly peer mentoring support system for struggling classmates",
    "Showing outstanding emotional mature leadership qualities during school events"
  ],
  attendance: [
    "Chronic tardiness during the first subject period in the morning",
    "Unexcused cutting of classes / escaping school compound during active school hours",
    "Frequent absences due to family/health issues, requiring modular/alternative delivery mode"
  ],
  other: [
    "Demonstrating active participation in environmental cleanups / solid waste program",
    "Exemplifying the core school values through honesty or returning lost/found valuable items"
  ]
};

interface AnecdotalRecordsViewProps {
  currentUser: any;
  userProfile: UserProfile | null;
  selectedSection: Section | null;
  students: Student[];
  sections: Section[];
  preselectedStudent: Student | null;
  onClearPreselectedStudent?: () => void;
}

export function AnecdotalRecordsView({
  currentUser,
  userProfile,
  selectedSection,
  students: sectionStudents,
  sections,
  preselectedStudent,
  onClearPreselectedStudent
}: AnecdotalRecordsViewProps) {
  // State variables
  const [records, setRecords] = useState<AnecdotalRecord[]>([]);
  const [allSchoolRecords, setAllSchoolRecords] = useState<AnecdotalRecord[]>([]);
  const [loading, setLoading] = useState(true);
  
  // Filtering states
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('all');
  const [selectedSectionId, setSelectedSectionId] = useState<string>(selectedSection?.id || 'all');
  const [dateRange, setDateRange] = useState({ from: '', to: '' });
  
  // UI Panels / Modal states
  const [showForm, setShowForm] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [editingRecord, setEditingRecord] = useState<AnecdotalRecord | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  
  // Form input states
  const [formSectionId, setFormSectionId] = useState<string>('');
  const [formStudentId, setFormStudentId] = useState('');
  const [formDate, setFormDate] = useState(new Date().toISOString().split('T')[0]);
  const [formTime, setFormTime] = useState(new Date().toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit' }));
  const [formCategory, setFormCategory] = useState<AnecdotalRecord['category']>('behavioral');
  const [formSubjectId, setFormSubjectId] = useState('');
  const [formObservation, setFormObservation] = useState('');
  const [formActionTaken, setFormActionTaken] = useState('');
  const [formBehaviorLevel, setFormBehaviorLevel] = useState<'level1' | 'level2' | 'level3'>('level1');

  // Reading & Opening a record for Intervention Resolution
  const [readRecord, setReadRecord] = useState<AnecdotalRecord | null>(null);
  const [readActionTaken, setReadActionTaken] = useState('');
  const [isSavingIntervention, setIsSavingIntervention] = useState(false);

  const handleSaveActionTakenInRead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!readRecord) return;
    setIsSavingIntervention(true);
    try {
      const recordDocRef = doc(db, 'anecdotal_records', readRecord.id);
      await updateDoc(recordDocRef, {
        actionTaken: readActionTaken.trim()
      });
      setReadRecord(null);
      setReadActionTaken('');
      alert("Action Taken / Interventions Conducted has been documented successfully!");
    } catch (err) {
      console.error("Failed to update action taken in read modal:", err);
      alert("Error documenting actions. Please try again.");
    } finally {
      setIsSavingIntervention(false);
    }
  };

  // Loaded section metadata
  const [allStudents, setAllStudents] = useState<Student[]>([]);
  
  const [formStudents, setFormStudents] = useState<Student[]>([]);
  const [formSubjects, setFormSubjects] = useState<Subject[]>([]);
  
  // Refs for PDF exports
  const printContainerRef = useRef<HTMLDivElement>(null);
  
  // We can filter the simulated roles based on actual logged-in user role
  const getAllowedSimulatedRoles = () => {
    const actualRole = (userProfile?.role || 'teacher') as string;
    const allOptions = [
      { value: 'system_admin', label: 'System Admin' },
      { value: 'admin', label: 'Admin' },
      { value: 'school_head', label: 'School Head / Principal' },
      { value: 'guidance_designate', label: 'Guidance Counselor' },
      { value: 'teacher', label: 'Teacher' }
    ];

    if (actualRole === 'system_admin' || actualRole === 'admin') {
      return allOptions; // Can simulate everything
    }
    if (actualRole === 'school_head') {
      return allOptions.filter(o => ['school_head', 'guidance_designate', 'teacher'].includes(o.value));
    }
    if (actualRole === 'guidance_designate') {
      return allOptions.filter(o => ['guidance_designate', 'teacher'].includes(o.value));
    }
    if (actualRole === 'teacher') {
      return allOptions.filter(o => ['teacher'].includes(o.value));
    }
    return [ { value: 'teacher', label: 'Teacher' } ];
  };

  const initialRole = userProfile?.role || 'teacher';
  const allowedRoles = getAllowedSimulatedRoles();
  const defaultRole = allowedRoles.some(r => r.value === initialRole) ? initialRole : (allowedRoles[0]?.value || 'teacher');
  const [activeRole, setActiveRole] = useState<string>(defaultRole);

  // Roles permissions info based on active simulated role
  const isTeacher = activeRole === 'teacher';
  const isAdminOrSysAdmin = activeRole === 'admin' || activeRole === 'system_admin';

  const [globalSubjects, setGlobalSubjects] = useState<Subject[]>([]);

  // Fetch global subjects once
  useEffect(() => {
    if (!currentUser) return;
    const unsub = onSnapshot(collection(db, 'global_subjects'), (snap) => {
      setGlobalSubjects(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Subject));
    }, (err) => {
      console.warn("AnecdotalRecordsView global subjects load warnings:", err);
    });
    return () => unsub();
  }, [currentUser]);

  const [sectionSubjects, setSectionSubjects] = useState<Subject[]>([]);

  // Fetch form subjects and students
  useEffect(() => {
    if (!formSectionId || formSectionId === 'all') {
      setSectionSubjects([]);
      setFormStudents([]);
      return;
    }
    
    // Subjects
    const qSub = query(collection(db, `sections/${formSectionId}/subjects`));
    const unsubSub = onSnapshot(qSub, (snap) => {
      setSectionSubjects(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Subject));
    }, (err) => {
      console.error("Error loading subjects:", err);
    });
    
    // Students
    const qStu = query(collection(db, `sections/${formSectionId}/students`));
    const unsubStu = onSnapshot(qStu, (snap) => {
      setFormStudents(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Student));
    }, (err) => {
      console.error("Error loading form students:", err);
    });
    
    return () => {
      unsubSub();
      unsubStu();
    };
  }, [formSectionId]);

  useEffect(() => {
    if (!formSectionId || formSectionId === 'all') {
      setFormSubjects([]);
      return;
    }
    
    const activeSection = sections.find(s => s.id === formSectionId);
    let allSubjectsForSection = sectionSubjects;

    if (activeSection) {
      const globalIds = activeSection.globalSubjectIds || [];
      const activeGlobalSubjects = globalSubjects.filter(gs => 
        globalIds.includes(gs.id) || (Number(gs.gradeLevel) === Number(activeSection.gradeLevel))
      );
      allSubjectsForSection = [...sectionSubjects, ...activeGlobalSubjects];
    }
    
    // De-duplicate subjects
    const uniqueMap = new Map<string, Subject>();
    allSubjectsForSection.forEach(sub => {
       if (!uniqueMap.has(sub.id)) {
           uniqueMap.set(sub.id, sub);
       }
    });
    const uniqueSubjects = Array.from(uniqueMap.values());

    if (isTeacher && userProfile?.email) {
       setFormSubjects(uniqueSubjects.filter(sub => {
         const assignedTeacher = activeSection?.subjectTeachers?.[sub.id] || sub.teacherEmail;
         return assignedTeacher === userProfile.email;
       }));
    } else {
       setFormSubjects(uniqueSubjects);
    }
  }, [sectionSubjects, sections, globalSubjects, formSectionId, isTeacher, userProfile?.email]);

  // Handle cross-section student lists for Admin roles
  useEffect(() => {
    let active = true;
    const fetchStudentsForActiveView = async () => {
      if (selectedSectionId && selectedSectionId !== 'all') {
        const q = query(collection(db, `sections/${selectedSectionId}/students`));
        const snap = await getDocs(q);
        if (active) {
          const list = snap.docs.map(d => ({ id: d.id, ...d.data() }) as Student);
          setAllStudents(list);
        }
      } else {
        // If "All classes" are selected and we are admin, fetch all students from known classes
        const list: Student[] = [];
        const fetchPromises = sections.map(async (sec) => {
          const snap = await getDocs(collection(db, 'sections', sec.id, 'students'));
          snap.docs.forEach(doc => {
            const st = { id: doc.id, ...doc.data() } as Student;
            if (!list.some(existing => existing.id === st.id)) {
              list.push(st);
            }
          });
        });
        await Promise.all(fetchPromises);
        if (active) {
          setAllStudents(list);
        }
      }
    };

    fetchStudentsForActiveView();
    return () => {
      active = false;
    };
  }, [selectedSectionId, sections]);

  // Real-time listener on Anecdotal Records
  useEffect(() => {
    setLoading(true);
    // Build query
    const recordsCol = collection(db, 'anecdotal_records');
    let q = query(recordsCol, orderBy('createdAt', 'desc'));

    // Filter by school if schoolId exists on current user/section
    const currentSchoolId = selectedSection?.schoolId || userProfile?.schoolId;
    if (currentSchoolId) {
      q = query(recordsCol, where('schoolId', '==', currentSchoolId), orderBy('createdAt', 'desc'));
    }

    const unsub = onSnapshot(q, (snap) => {
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() }) as AnecdotalRecord);
      setAllSchoolRecords(list);
      
      // Filter list on-the-fly based on permissions
      // If teacher role and not admin/system_admin, only show entries in their classes or ones they made
      let filtered = list;
      if (activeRole === 'teacher') {
        const allowedSectionIds = new Set(sections.map(s => s.id));
        filtered = list.filter(r => 
          r.createdBy === currentUser?.uid || 
          allowedSectionIds.has(r.sectionId)
        );
      }
      
      setRecords(filtered);
      setLoading(false);
    }, (error) => {
      console.error("Error watching anecdotal records:", error);
      setLoading(false);
    });

    return () => unsub();
  }, [currentUser, userProfile, sections, selectedSection, activeRole]);

  // Monitor preselectedStudent and automatically trigger the form slide-over
  useEffect(() => {
    if (preselectedStudent) {
      setFormStudentId(preselectedStudent.id);
      const sectionId = preselectedStudent.sectionId || selectedSection?.id;
      if (sectionId) {
        setFormSectionId(sectionId);
      }
      setFormCategory('behavioral');
      setFormObservation('');
      setFormActionTaken('');
      setFormBehaviorLevel('level1');
      setFormDate(new Date().toISOString().split('T')[0]);
      setFormTime(new Date().toTimeString().split(' ')[0].substring(0, 5));
      setEditingRecord(null);
      setShowForm(true);
    }
  }, [preselectedStudent, selectedSection]);

  // Clean form input resets
  const openNewRecordForm = () => {
    setEditingRecord(null);
    const initialSectionId = selectedSectionId !== 'all' ? selectedSectionId : (sections[0]?.id || '');
    setFormSectionId(initialSectionId);
    setFormStudentId('');
    setFormDate(new Date().toISOString().split('T')[0]);
    setFormTime(new Date().toTimeString().split(' ')[0].substring(0, 5));
    setFormCategory('behavioral');
    setFormBehaviorLevel('level1');
    setFormSubjectId('');
    setFormObservation('');
    setFormActionTaken('');
    setShowForm(true);
  };

  const closeForm = () => {
    setShowForm(false);
    setEditingRecord(null);
    if (onClearPreselectedStudent) {
      onClearPreselectedStudent();
    }
  };

  // Create or Update Record Handler
  const handleSaveRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formStudentId) {
      alert("Please select a student.");
      return;
    }
    if (!formObservation.trim()) {
      alert("Please enter the observation details.");
      return;
    }

    const selectedStudentObj = formStudents.find(s => s.id === formStudentId) || allStudents.find(s => s.id === formStudentId);
    if (!selectedStudentObj) {
      alert("Invalid student selected.");
      return;
    }

    // Determine section context
    const studentSectionId = formSectionId && formSectionId !== 'all' 
      ? formSectionId 
      : selectedStudentObj.sectionId || selectedSection?.id || '';
    
    const activeSection = sections.find(s => s.id === studentSectionId) || selectedSection;
    if (!studentSectionId) {
      alert("No class context found for this student.");
      return;
    }

    const subjectObj = formSubjects.find(sub => sub.id === formSubjectId);

    const recordData: Omit<AnecdotalRecord, 'id'> = {
      studentId: selectedStudentObj.id,
      studentName: formatStudentName(selectedStudentObj),
      sectionId: studentSectionId,
      sectionName: activeSection?.name || 'Class Section',
      subjectId: formSubjectId || undefined,
      subjectName: subjectObj?.name || undefined,
      date: formDate,
      time: formTime || undefined,
      category: formCategory,
      observation: formObservation.trim(),
      actionTaken: formActionTaken.trim(),
      createdBy: currentUser?.uid || '',
      createdByName: userProfile?.displayName || currentUser?.email || 'Teacher',
      schoolId: activeSection?.schoolId || userProfile?.schoolId || undefined,
      createdAt: editingRecord ? editingRecord.createdAt : new Date().toISOString(),
      behaviorLevel: formCategory === 'behavioral' ? formBehaviorLevel : undefined
    };

    // Clean undefined values to prevent Firestore unsupported data type errors
    const savePayload: Record<string, any> = {};
    Object.entries(recordData).forEach(([key, value]) => {
      if (value !== undefined) {
        savePayload[key] = value;
      }
    });

    try {
      if (editingRecord) {
        // Edit record logic
        await updateDoc(doc(db, 'anecdotal_records', editingRecord.id), savePayload);
      } else {
        // Add record logic
        await addDoc(collection(db, 'anecdotal_records'), savePayload);
      }
      closeForm();
    } catch (err) {
      console.error("Failed saving anecdotal observation:", err);
      alert("An error occurred while saving the record.");
    }
  };

  // Delete observation handler
  const handleDeleteRecord = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'anecdotal_records', id));
      setDeleteConfirmId(null);
    } catch (err) {
      console.error("Deletion failed:", err);
      alert("Failed to delete record.");
    }
  };

  // Populate form with existing data when editing
  const initiateEdit = (r: AnecdotalRecord) => {
    setEditingRecord(r);
    setFormSectionId(r.sectionId);
    setFormStudentId(r.studentId);
    setFormDate(r.date);
    setFormTime(r.time || '');
    setFormCategory(r.category);
    setFormBehaviorLevel(r.behaviorLevel || 'level1');
    setFormSubjectId(r.subjectId || '');
    setFormObservation(r.observation);
    setFormActionTaken(r.actionTaken || '');
    setShowForm(true);
  };

  // Filter logs logic
  const filteredRecords = useMemo(() => {
    return records.filter(r => {
      // 1. Check Search Query
      if (searchQuery.trim() !== '') {
        const query = searchQuery.toLowerCase();
        const matchesName = r.studentName.toLowerCase().includes(query);
        const matchesObs = r.observation.toLowerCase().includes(query);
        const matchesAction = r.actionTaken.toLowerCase().includes(query);
        const matchesTeacher = r.createdByName?.toLowerCase().includes(query) || false;
        const matchesSubject = r.subjectName?.toLowerCase().includes(query) || false;

        if (!matchesName && !matchesObs && !matchesAction && !matchesTeacher && !matchesSubject) {
          return false;
        }
      }

      // 2. Filter by Category
      if (selectedCategory !== 'all' && r.category !== selectedCategory) {
        return false;
      }

      // 3. Filter by Student
      if (selectedStudentId !== 'all' && r.studentId !== selectedStudentId) {
        return false;
      }

      // 4. Filter by Class/Section id
      if (selectedSectionId !== 'all' && r.sectionId !== selectedSectionId) {
        return false;
      }

      // 5. Filter by Date range
      if (dateRange.from && r.date < dateRange.from) {
        return false;
      }
      if (dateRange.to && r.date > dateRange.to) {
        return false;
      }

      return true;
    });
  }, [records, searchQuery, selectedCategory, selectedStudentId, selectedSectionId, dateRange]);

  // Analytics Math
  const stats = useMemo(() => {
    const total = filteredRecords.length;
    let behavioral = 0;
    let academic = 0;
    let social = 0;
    let attendance = 0;
    let other = 0;
    let interventions = 0;

    filteredRecords.forEach(r => {
      if (r.category === 'behavioral') behavioral++;
      else if (r.category === 'academic') academic++;
      else if (r.category === 'social') social++;
      else if (r.category === 'attendance') attendance++;
      else other++;

      if (r.actionTaken && r.actionTaken.trim() !== '') {
        interventions++;
      }
    });

    return { total, behavioral, academic, social, attendance, other, interventions };
  }, [filteredRecords]);

  // Category Colors Helper
  const getCategoryDetails = (cat: AnecdotalRecord['category']) => {
    switch (cat) {
      case 'behavioral':
        return {
          title: 'Behavioral',
          color: 'rose',
          textClass: 'text-rose-700 dark:text-rose-400',
          bg: 'bg-rose-50 border-rose-100 text-rose-700 dark:bg-rose-950/40 dark:border-rose-900 dark:text-rose-300',
          badgeBg: 'bg-rose-600 text-white',
          dot: 'bg-rose-500'
        };
      case 'academic':
        return {
          title: 'Academic',
          color: 'violet',
          textClass: 'text-violet-700 dark:text-violet-400',
          bg: 'bg-violet-50 border-violet-100 text-violet-700 dark:bg-violet-950/40 dark:border-violet-900 dark:text-violet-300',
          badgeBg: 'bg-violet-600 text-white',
          dot: 'bg-violet-500'
        };
      case 'social':
        return {
          title: 'Social/Emotional',
          color: 'blue',
          textClass: 'text-blue-700 dark:text-blue-400',
          bg: 'bg-blue-50 border-blue-100 text-blue-700 dark:bg-blue-950/40 dark:border-blue-900 dark:text-blue-300',
          badgeBg: 'bg-blue-600 text-white',
          dot: 'bg-blue-500'
        };
      case 'attendance':
        return {
          title: 'Attendance',
          color: 'amber',
          textClass: 'text-amber-700 dark:text-amber-400',
          bg: 'bg-amber-50 border-amber-100 text-amber-700 dark:bg-amber-950/40 dark:border-amber-900 dark:text-amber-300',
          badgeBg: 'bg-amber-600 text-white',
          dot: 'bg-amber-500'
        };
      default:
        return {
          title: 'Other',
          color: 'slate',
          textClass: 'text-slate-600 dark:text-slate-400',
          bg: 'bg-slate-100 border-slate-200 text-slate-700 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300',
          badgeBg: 'bg-slate-600 text-white',
          dot: 'bg-slate-500'
        };
    }
  };

  // EXPORT TO EXCEL ROUTINE
  const exportToExcel = () => {
    if (filteredRecords.length === 0) {
      alert("No records to export.");
      return;
    }

    const dataToExport = filteredRecords.map((r, idx) => ({
      'No.': idx + 1,
      'Date': r.date,
      'Time': r.time || 'N/A',
      'Learner Name': r.studentName,
      'Class Section': r.sectionName,
      'Category': r.category.toUpperCase(),
      'Subject Context': r.subjectName || 'N/A',
      'Observation Details': r.observation,
      'Action Taken / Interventions': r.actionTaken || 'None',
      'Recorded By': r.createdByName || r.createdBy
    }));

    const ws = XLSX.utils.json_to_sheet(dataToExport);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Anecdotal Records Summary");
    
    // Auto-fit column widths
    const maxLens = Object.keys(dataToExport[0] || {}).map(key => {
      let max = key.length;
      dataToExport.forEach(row => {
        const val = String((row as any)[key] || '');
        if (val.length > max) max = val.length;
      });
      return { wch: Math.min(60, max + 3) };
    });
    ws['!cols'] = maxLens;

    XLSX.writeFile(wb, `CLASS_Anecdotal_Records_Report_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  // EXPORT TO PDF ROUTINE
  const exportToPDF = async () => {
    if (filteredRecords.length === 0) {
      alert("No anecdotal records found to export.");
      return;
    }

    const doc = new jsPDF({
      orientation: 'p',
      unit: 'mm',
      format: 'a4',
      compress: true
    });

    const activeSectionObj = sections.find(s => s.id === selectedSectionId);
    const filterContextLabel = activeSectionObj 
      ? `Class Section: ${activeSectionObj.name}` 
      : "All Managed Classes";

    // Build elegant document header
    doc.setFillColor(79, 70, 229); // Royal Indigo banner
    doc.rect(0, 0, doc.internal.pageSize.getWidth(), 38, 'F');
    
    doc.setTextColor(255, 255, 255);
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(16);
    doc.text("CLASS ENTERPRISE PORTAL", 15, 14);
    
    doc.setFont("Helvetica", "normal");
    doc.setFontSize(10);
    doc.text("CENTRALIZED DIGITAL ANECDOTAL RECORDS REPORT", 15, 20);
    doc.text(`Generated: ${new Date().toLocaleDateString()} ${new Date().toLocaleTimeString()} | Scope: ${filterContextLabel}`, 15, 26);
    doc.text(`Total Observations Logged: ${filteredRecords.length}`, 15, 32);

    let startY = 46;
    const pageHeight = doc.internal.pageSize.getHeight();

    // Iterate observations and list nicely
    filteredRecords.forEach((r, idx) => {
      // Check if we need a new page (each card is about 40mm tall)
      if (startY + 45 > pageHeight) {
        doc.addPage();
        startY = 20;
      }

      // Draw subtle card border
      doc.setDrawColor(226, 232, 240); // slate-200
      doc.setFillColor(248, 250, 252); // slate-50
      doc.roundedRect(12, startY, 186, 38, 2, 2, 'FD');

      // Index and Category Tag
      doc.setFont("Helvetica", "bold");
      doc.setFontSize(10);
      doc.setTextColor(79, 70, 229);
      doc.text(`#${idx + 1}   |   ${r.studentName.toUpperCase()}`, 16, startY + 6);

      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139); // slate-500
      doc.setFont("Helvetica", "bold");
      doc.text(`CATEGORY: ${r.category.toUpperCase()}  |  CLASS: ${r.sectionName}  |  DATE: ${r.date} ${r.time ? `@ ${r.time}` : ''}`, 16, startY + 12);

      if (r.subjectName) {
        doc.text(`SUBJECT CONTEXT: ${r.subjectName}`, 16, startY + 16);
      }

      // Text observations split lines to prevent text-bleeding out of the A4 page limits
      doc.setFont("Helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(30, 41, 59); // slate-800
      
      const detailsText = `OBSERVATION: ${r.observation}`;
      const splitDetails = doc.splitTextToSize(detailsText, 176);
      doc.text(splitDetails, 16, startY + (r.subjectName ? 21 : 18));

      // Action line
      doc.setFont("Helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(16, 185, 129); // emerald-600
      const actionText = `INTERVENTIONS LOGGED: ${r.actionTaken || 'None recorded yet.'}`;
      const splitActions = doc.splitTextToSize(actionText, 176);
      doc.text(splitActions, 16, startY + (r.subjectName ? 30 : 28));

      // Logger info
      doc.setFont("Helvetica", "italic");
      doc.setFontSize(7.5);
      doc.setTextColor(148, 163, 184); // slate-400
      doc.text(`Logged by: ${r.createdByName || 'Staff member'}`, 16, startY + 35);

      startY += 43; // spacing to next card
    });

    // Save document
    doc.save(`CLASS_Digital_Anecdotal_ClassReport_${new Date().toISOString().split('T')[0]}.pdf`);
  };

  const hasActiveFilters = Boolean(
    searchQuery ||
    selectedCategory !== 'all' ||
    selectedStudentId !== 'all' ||
    selectedSectionId !== (selectedSection?.id || 'all') ||
    dateRange.from ||
    dateRange.to
  );

  const pendingInterventionsCount = Math.max(0, stats.total - stats.interventions);

  return (
    <div className="min-h-full w-full min-w-0 bg-slate-50 text-slate-800 dark:bg-slate-950 dark:text-slate-100">
      <div className="mx-auto w-full max-w-[1600px] space-y-5 px-4 py-6 sm:px-6 lg:px-8">
        {/* Unified Workspace Header Card */}
        <header className="flex flex-col gap-4 rounded-xl border border-slate-200/90 bg-white p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950/50 dark:text-indigo-400">
              <MessageSquare size={20} />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
                Learner guidance
                {selectedSection?.name && (
                  <>
                    <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
                    <span className="text-slate-500 dark:text-slate-400">{selectedSection.name}</span>
                  </>
                )}
              </p>
              <h1 className="mt-0.5 truncate text-xl font-semibold leading-tight tracking-tight text-slate-900 sm:text-2xl dark:text-white">
                Anecdotal Records
              </h1>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                <span>Behavioral, academic, social, and classroom observations</span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                <span className="tabular-nums">{stats.total} record{stats.total === 1 ? '' : 's'} shown</span>
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowGuide(true)}
              className="inline-flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-white"
            >
              <AlertTriangle size={14} className="text-amber-600 dark:text-amber-400" />
              <span>Disciplinary Guide</span>
            </button>
            <button
              type="button"
              onClick={openNewRecordForm}
              className="inline-flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-indigo-700"
            >
              <Plus size={15} />
              <span>Add Record</span>
            </button>
          </div>
        </header>

        {/* 4-Column Flat Hairline KPI Summary Strip */}
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200/90 bg-slate-200/80 lg:grid-cols-4 dark:border-slate-800 dark:bg-slate-800">
          <div className="bg-white px-5 py-4 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Logs</span>
              <BarChart2 size={15} className="shrink-0 text-slate-400 dark:text-slate-500" />
            </div>
            <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums dark:text-white">
              {stats.total}
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              All categorized observations
            </p>
          </div>

          <div className="bg-white px-5 py-4 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Behavioral Incidents</span>
              <AlertTriangle size={15} className={`shrink-0 ${stats.behavioral > 0 ? 'text-rose-500 dark:text-rose-400' : 'text-slate-400 dark:text-slate-500'}`} />
            </div>
            <p className={`mt-2 text-2xl font-semibold tracking-tight tabular-nums ${stats.behavioral > 0 ? 'text-rose-700 dark:text-rose-400' : 'text-slate-900 dark:text-white'}`}>
              {stats.behavioral}
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Requiring counselor alignment
            </p>
          </div>

          <div className="bg-white px-5 py-4 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Academic Progress</span>
              <BookOpen size={15} className="shrink-0 text-slate-400 dark:text-slate-500" />
            </div>
            <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums dark:text-white">
              {stats.academic}
            </p>
            <p className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
              {stats.social + stats.attendance} social &amp; attendance
            </p>
          </div>

          <div className="bg-white px-5 py-4 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Interventions Done</span>
              <CheckCircle size={15} className="shrink-0 text-emerald-500 dark:text-emerald-400" />
            </div>
            <p className="mt-2 text-2xl font-semibold tracking-tight text-emerald-700 tabular-nums dark:text-emerald-400">
              {stats.interventions}
            </p>
            <p className={`mt-0.5 text-xs tabular-nums ${pendingInterventionsCount > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-500 dark:text-slate-400'}`}>
              {pendingInterventionsCount > 0 ? `${pendingInterventionsCount} pending action` : 'All cases resolved'}
            </p>
          </div>
        </div>

        {/* Unified Filter & Export Toolbar */}
        <div className="rounded-xl border border-slate-200/90 bg-white p-4 sm:px-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex flex-1 flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500" size={15} />
                <input
                  type="text"
                  placeholder="Search notes, learner, or teacher..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:ring-indigo-900/50"
                />
              </div>

              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                aria-label="Filter by category"
                className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:ring-indigo-900/50"
              >
                <option value="all">All Categories</option>
                <option value="behavioral">Behavioral</option>
                <option value="academic">Academic</option>
                <option value="social">Social-Emotional</option>
                <option value="attendance">Attendance</option>
                <option value="other">Other</option>
              </select>

              <select
                value={selectedSectionId}
                onChange={(e) => {
                  setSelectedSectionId(e.target.value);
                  setSelectedStudentId('all');
                }}
                aria-label="Filter by section"
                className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:ring-indigo-900/50"
              >
                <option value="all">All Sections</option>
                {sections.map((s, i) => (
                  <option key={`filter-sec-${s.id}-${i}`} value={s.id}>{s.name} ({s.schoolYear})</option>
                ))}
              </select>

              <select
                value={selectedStudentId}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                aria-label="Filter by learner"
                className="h-9 max-w-[220px] rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:ring-indigo-900/50"
              >
                <option value="all">All Learners</option>
                {(() => {
                  const sorted = [...allStudents].sort((a, b) => formatStudentName(a).localeCompare(formatStudentName(b)));
                  const maleStudents = sorted.filter(s => s.sex?.toLowerCase() === 'male');
                  const femaleStudents = sorted.filter(s => s.sex?.toLowerCase() === 'female');
                  const otherStudents = sorted.filter(s => s.sex?.toLowerCase() !== 'male' && s.sex?.toLowerCase() !== 'female');

                  return (
                    <>
                      {maleStudents.length > 0 && (
                        <optgroup label="Male Learners">
                          {maleStudents.map((s, i) => <option key={`filter-male-${s.id}-${i}`} value={s.id}>{formatStudentName(s)}</option>)}
                        </optgroup>
                      )}
                      {femaleStudents.length > 0 && (
                        <optgroup label="Female Learners">
                          {femaleStudents.map((s, i) => <option key={`filter-female-${s.id}-${i}`} value={s.id}>{formatStudentName(s)}</option>)}
                        </optgroup>
                      )}
                      {otherStudents.length > 0 && (
                        <optgroup label="Other">
                          {otherStudents.map((s, i) => <option key={`filter-other-${s.id}-${i}`} value={s.id}>{formatStudentName(s)}</option>)}
                        </optgroup>
                      )}
                    </>
                  );
                })()}
              </select>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={exportToPDF}
                className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                title="Download PDF Summary"
              >
                <Printer size={14} className="text-rose-600 dark:text-rose-400" />
                <span>PDF Summary</span>
              </button>
              <button
                type="button"
                onClick={exportToExcel}
                className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                title="Export Excel Report"
              >
                <Download size={14} className="text-emerald-600 dark:text-emerald-400" />
                <span>Excel Export</span>
              </button>
            </div>
          </div>

          <div className="mt-3 flex flex-col gap-3 border-t border-slate-100 pt-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300">
                <Calendar size={13} className="text-slate-400 dark:text-slate-500" />
                Date range
              </span>
              <input
                type="date"
                value={dateRange.from}
                onChange={(e) => setDateRange(prev => ({ ...prev, from: e.target.value }))}
                aria-label="Date from"
                className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:focus:ring-indigo-900/50"
              />
              <span>to</span>
              <input
                type="date"
                value={dateRange.to}
                onChange={(e) => setDateRange(prev => ({ ...prev, to: e.target.value }))}
                aria-label="Date to"
                className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:focus:ring-indigo-900/50"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {allowedRoles.length > 1 && (
                <label className="inline-flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <Shield size={13} className="text-amber-600 dark:text-amber-400" />
                  <span>View as</span>
                  <select
                    value={activeRole}
                    onChange={(e) => setActiveRole(e.target.value)}
                    className="h-8 cursor-pointer rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    {allowedRoles.map(opt => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </label>
              )}
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedCategory('all');
                    setSelectedStudentId('all');
                    setSelectedSectionId(selectedSection?.id || 'all');
                    setDateRange({ from: '', to: '' });
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                  title="Clear filters"
                >
                  <X size={13} /> Clear filters
                </button>
              )}
              <span className="hidden text-xs text-slate-400 tabular-nums sm:inline dark:text-slate-500">
                Showing {filteredRecords.length} record{filteredRecords.length === 1 ? '' : 's'}
              </span>
            </div>
          </div>
        </div>

        {/* High-Density Anecdotal Records Table */}
        <section className="overflow-hidden rounded-xl border border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <Loader2 size={24} className="mb-3 animate-spin text-indigo-600 dark:text-indigo-400" />
              <p className="text-sm font-medium text-slate-600 dark:text-slate-300">Loading anecdotal records…</p>
            </div>
          ) : filteredRecords.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
              <div className="mb-3.5 flex h-11 w-11 items-center justify-center rounded-lg bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500">
                <MessageSquare size={20} />
              </div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">No observation records found</h2>
              <p className="mt-1 max-w-sm text-sm text-slate-500 dark:text-slate-400">
                No observations match the current filters, or no records have been logged yet.
              </p>
              <button
                type="button"
                onClick={openNewRecordForm}
                className="mt-5 inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-indigo-700"
              >
                <Plus size={14} /> Log First Observation
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-slate-50/70 text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                    <th className="px-5 py-3 font-medium whitespace-nowrap sm:px-6">Date &amp; Time</th>
                    <th className="px-4 py-3 font-medium">Learner &amp; Class</th>
                    <th className="px-4 py-3 font-medium whitespace-nowrap">Category</th>
                    <th className="px-4 py-3 font-medium">Observation &amp; Resolution</th>
                    <th className="px-4 py-3 font-medium whitespace-nowrap">Recorded By</th>
                    <th className="px-5 py-3 text-right font-medium whitespace-nowrap sm:px-6">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white dark:divide-slate-800/70 dark:bg-slate-900">
                  {filteredRecords.map((r, index) => {
                    const catInfo = getCategoryDetails(r.category);
                    const isCreator = r.createdBy === currentUser?.uid;
                    const isSystemAdmin = activeRole === 'system_admin' || activeRole === 'admin';
                    const matchingSection = sections.find(s => s.id === r.sectionId);
                    const isAdviserOfThisSection = (matchingSection?.adviserEmail || "").trim().toLowerCase() === (currentUser?.email || userProfile?.email || "").trim().toLowerCase();
                    const isAuthorizedRole = activeRole === 'school_head' || activeRole === 'guidance_designate' || isAdviserOfThisSection;
                    const canEdit = isCreator;
                    const canDelete = isCreator || isSystemAdmin || isAdviserOfThisSection;

                    let offenseCount = 0;
                    if (r.category === 'behavioral') {
                      const sbr = allSchoolRecords.filter(sr => sr.studentId === r.studentId && sr.category === 'behavioral');
                      sbr.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
                      offenseCount = sbr.findIndex(sr => sr.id === r.id) + 1;
                    }

                    const offenseOrdinal = offenseCount === 1 ? '1st' : offenseCount === 2 ? '2nd' : offenseCount === 3 ? '3rd' : `${offenseCount}th`;

                    return (
                      <tr key={`${r.id}-${index}`} className="transition-colors hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                        <td className="whitespace-nowrap px-5 py-3.5 align-top tabular-nums sm:px-6">
                          <p className="font-medium text-slate-900 dark:text-slate-100">{r.date}</p>
                          {r.time && (
                            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{r.time}</p>
                          )}
                        </td>

                        <td className="max-w-[220px] px-4 py-3.5 align-top">
                          <p className="font-medium text-slate-900 dark:text-slate-100">{r.studentName}</p>
                          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {r.sectionName}
                            <span aria-hidden="true" className="mx-1 text-slate-300 dark:text-slate-600">·</span>
                            <span className="font-mono">{r.id.substring(0, 5).toUpperCase()}</span>
                          </p>
                          {r.subjectName && (
                            <p className="mt-0.5 truncate text-[11px] text-indigo-600 dark:text-indigo-400" title={r.subjectName}>
                              {r.subjectName}
                            </p>
                          )}
                        </td>

                        <td className="whitespace-nowrap px-4 py-3.5 align-top">
                          <p className={`font-medium ${catInfo.textClass}`}>
                            {catInfo.title}
                          </p>
                          {offenseCount > 0 && (
                            <p className="mt-0.5 text-[11px] font-medium text-rose-600 dark:text-rose-400">
                              {offenseOrdinal} Offense
                            </p>
                          )}
                          {r.category === 'behavioral' && (
                            <p className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">
                              {r.behaviorLevel === 'level3' ? 'Level 3' : r.behaviorLevel === 'level2' ? 'Level 2' : 'Level 1'}
                            </p>
                          )}
                        </td>

                        <td className="max-w-[460px] px-4 py-3.5 align-top">
                          <p className="whitespace-pre-wrap leading-relaxed text-slate-700 dark:text-slate-200">
                            {r.observation}
                          </p>
                          {r.category === 'behavioral' && (
                            <p className="mt-1.5 text-[11px] leading-relaxed text-rose-700 dark:text-rose-400">
                              <span className="font-medium">Prescribed penalty:</span>{' '}
                              {getOffensePenalty(r.behaviorLevel || 'level1', offenseCount)}
                            </p>
                          )}
                          {r.actionTaken ? (
                            <p className="mt-1.5 text-[11px] leading-relaxed text-emerald-700 dark:text-emerald-400">
                              <span className="font-medium">Action taken:</span>{' '}
                              {r.actionTaken}
                            </p>
                          ) : (
                            <p className="mt-1.5 text-[11px] text-amber-700 dark:text-amber-400">
                              Pending intervention
                            </p>
                          )}
                        </td>

                        <td className="whitespace-nowrap px-4 py-3.5 align-top text-slate-600 dark:text-slate-400">
                          {r.createdByName || 'Staff'}
                        </td>

                        <td className="whitespace-nowrap px-5 py-3.5 text-right align-top sm:px-6">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {isAuthorizedRole && (
                              <button
                                type="button"
                                onClick={() => {
                                  setReadRecord(r);
                                  setReadActionTaken(r.actionTaken || '');
                                }}
                                className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-indigo-700 transition-colors hover:border-indigo-300 hover:bg-indigo-50 dark:border-slate-700 dark:bg-slate-800 dark:text-indigo-300 dark:hover:bg-indigo-950/50"
                              >
                                <FileText size={12} />
                                <span>Open</span>
                              </button>
                            )}
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => initiateEdit(r)}
                                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-indigo-950/50 dark:hover:text-indigo-400"
                                title="Edit Record"
                                aria-label="Edit Record"
                              >
                                <Edit2 size={13} />
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => setDeleteConfirmId(r.id)}
                                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                                title="Delete Record"
                                aria-label="Delete Record"
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Slide-over Right Overlay Form */}
      <AnimatePresence>
        {showForm && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={closeForm}
              className="fixed inset-0 z-[110] bg-slate-950/60 backdrop-blur-[2px]"
            />

            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 260 }}
              className="fixed bottom-0 right-0 top-0 z-[120] flex w-full max-w-md flex-col overflow-hidden border-l border-slate-200 bg-white shadow-xl outline-none dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-center justify-between border-b border-slate-200/80 px-5 py-4 dark:border-slate-800">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950/50 dark:text-indigo-400">
                    <MessageSquare size={16} />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      {editingRecord ? "Edit Observation Record" : "Log Anecdotal Observation"}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {editingRecord ? `Record ID ${editingRecord.id.substring(0, 5).toUpperCase()}` : "Record behavioral and academic developments"}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeForm}
                  aria-label="Close panel"
                  className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-white"
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleSaveRecord} className="custom-scrollbar flex-1 space-y-4 overflow-y-auto p-5">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Class Section</label>
                  <select
                    disabled={!!editingRecord}
                    value={formSectionId}
                    onChange={(e) => {
                      setFormSectionId(e.target.value);
                      setFormStudentId('');
                    }}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-50 disabled:text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:disabled:bg-slate-800/50"
                  >
                    <option value="">Select section class</option>
                    {sections.map((s, i) => (
                      <option key={`form-sec-${s.id}-${i}`} value={s.id}>{s.name} ({s.schoolYear})</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Learner Name</label>
                  <select
                    required
                    disabled={!!editingRecord || !!preselectedStudent}
                    value={formStudentId}
                    onChange={(e) => setFormStudentId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-50 disabled:text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:disabled:bg-slate-800/50"
                  >
                    <option value="">Choose learner</option>
                    {(() => {
                      const sorted = [...formStudents].sort((a, b) => formatStudentName(a).localeCompare(formatStudentName(b)));
                      const maleStudents = sorted.filter(s => s.sex?.toLowerCase() === 'male');
                      const femaleStudents = sorted.filter(s => s.sex?.toLowerCase() === 'female');
                      const otherStudents = sorted.filter(s => s.sex?.toLowerCase() !== 'male' && s.sex?.toLowerCase() !== 'female');

                      return (
                        <>
                          {maleStudents.length > 0 && (
                            <optgroup label="Male Learners">
                              {maleStudents.map((s, i) => <option key={`form-male-${s.id}-${i}`} value={s.id}>{formatStudentName(s)} ({s.lrn || 'N/A'})</option>)}
                            </optgroup>
                          )}
                          {femaleStudents.length > 0 && (
                            <optgroup label="Female Learners">
                              {femaleStudents.map((s, i) => <option key={`form-female-${s.id}-${i}`} value={s.id}>{formatStudentName(s)} ({s.lrn || 'N/A'})</option>)}
                            </optgroup>
                          )}
                          {otherStudents.length > 0 && (
                            <optgroup label="Other">
                              {otherStudents.map((s, i) => <option key={`form-other-${s.id}-${i}`} value={s.id}>{formatStudentName(s)} ({s.lrn || 'N/A'})</option>)}
                            </optgroup>
                          )}
                        </>
                      );
                    })()}
                  </select>
                  {preselectedStudent && (
                    <span className="mt-1 block text-xs text-indigo-600 dark:text-indigo-400">
                      Locked to {formatStudentName(preselectedStudent)}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Date</label>
                    <input
                      required
                      type="date"
                      value={formDate}
                      onChange={(e) => setFormDate(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Time (Optional)</label>
                    <input
                      type="time"
                      value={formTime}
                      onChange={(e) => setFormTime(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Category</label>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { value: 'behavioral', label: 'Behavioral', activeClass: 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300' },
                      { value: 'academic', label: 'Academic', activeClass: 'border-violet-300 bg-violet-50 text-violet-700 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-300' },
                      { value: 'social', label: 'Social-Emotional', activeClass: 'border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300' },
                      { value: 'attendance', label: 'Attendance', activeClass: 'border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300' },
                      { value: 'other', label: 'Other', activeClass: 'border-slate-400 bg-slate-100 text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100' }
                    ].map(item => (
                      <button
                        type="button"
                        key={item.value}
                        onClick={() => {
                          setFormCategory(item.value as any);
                          if (item.value === 'behavioral') {
                            setFormObservation(LEVEL_OFFENSES[formBehaviorLevel][0]);
                          } else {
                            const templates = CATEGORY_OFFENSES[item.value];
                            if (templates && templates.length > 0) {
                              setFormObservation(templates[0]);
                            }
                          }
                        }}
                        className={`cursor-pointer rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors ${
                          formCategory === item.value
                            ? item.activeClass
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-400 dark:hover:bg-slate-800'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>

                  {formCategory === 'behavioral' && (
                    <div className="space-y-3 pt-2">
                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Disciplinary Level</label>
                        <select
                          value={formBehaviorLevel}
                          onChange={(e) => {
                            const newLevel = e.target.value as 'level1' | 'level2' | 'level3';
                            setFormBehaviorLevel(newLevel);
                            setFormObservation(LEVEL_OFFENSES[newLevel][0]);
                          }}
                          className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                        >
                          <option value="level1">First Level — Minor Bullying Acts &amp; Precursors</option>
                          <option value="level2">Second Level — Serious Bullying Acts</option>
                          <option value="level3">Third Level — Extreme / Unresolvable Acts</option>
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Predefined Offense Type</label>
                        <select
                          value={LEVEL_OFFENSES[formBehaviorLevel].includes(formObservation) ? formObservation : ""}
                          onChange={(e) => {
                            if (e.target.value) setFormObservation(e.target.value);
                          }}
                          className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                        >
                          {LEVEL_OFFENSES[formBehaviorLevel].map((item, idx) => (
                            <option key={`offense-option-${idx}`} value={item}>
                              {item.length > 55 ? `${item.substring(0, 55)}...` : item}
                            </option>
                          ))}
                          {!LEVEL_OFFENSES[formBehaviorLevel].includes(formObservation) && (
                            <option value="">Custom description typed below</option>
                          )}
                        </select>
                      </div>

                      {formStudentId && (() => {
                        const prevCount = allSchoolRecords.filter(r => r.studentId === formStudentId && r.category === 'behavioral' && (!editingRecord || r.id !== editingRecord.id)).length;
                        const nextOffense = prevCount + 1;
                        return (
                          <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-3.5 dark:border-rose-900/70 dark:bg-rose-950/30">
                            <p className="text-xs font-semibold text-rose-800 dark:text-rose-300">
                              {nextOffense === 1 ? "1st Offense" : `${nextOffense}${nextOffense === 2 ? 'nd' : nextOffense === 3 ? 'rd' : 'th'} Offense`}
                              <span aria-hidden="true" className="mx-1.5 text-rose-300 dark:text-rose-700">·</span>
                              <span className="font-normal tabular-nums">{prevCount} prior record{prevCount === 1 ? '' : 's'}</span>
                            </p>
                            <p className="mt-1.5 text-xs leading-relaxed text-rose-950 dark:text-rose-200">
                              {getOffensePenalty(formBehaviorLevel, nextOffense)}
                            </p>
                            <p className="mt-1 text-[11px] text-rose-700/90 dark:text-rose-400">
                              Please document parental notification or corresponding actions.
                            </p>
                          </div>
                        );
                      })()}

                      <button
                        type="button"
                        onClick={() => setShowGuide(true)}
                        className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-amber-700 transition-colors hover:bg-amber-50 dark:border-slate-700 dark:bg-slate-800 dark:text-amber-400 dark:hover:bg-amber-950/40"
                      >
                        <AlertTriangle size={14} />
                        <span>View Disciplinary Interventions Guide</span>
                      </button>
                    </div>
                  )}

                  {formCategory !== 'behavioral' && CATEGORY_OFFENSES[formCategory] && (
                    <div className="space-y-1.5 pt-2">
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Observation Template</label>
                      <select
                        value={CATEGORY_OFFENSES[formCategory].includes(formObservation) ? formObservation : ""}
                        onChange={(e) => {
                          if (e.target.value) setFormObservation(e.target.value);
                        }}
                        className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      >
                        {CATEGORY_OFFENSES[formCategory].map((tmpl, idx) => (
                          <option key={`tmpl-option-${idx}`} value={tmpl}>
                            {tmpl.length > 55 ? `${tmpl.substring(0, 55)}...` : tmpl}
                          </option>
                        ))}
                        {!CATEGORY_OFFENSES[formCategory].includes(formObservation) && (
                          <option value="">Custom description typed below</option>
                        )}
                      </select>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Subject Context (Optional)</label>
                  <select
                    value={formSubjectId}
                    onChange={(e) => setFormSubjectId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    <option value="">No subject context</option>
                    {formSubjects.map((sub, i) => (
                      <option key={`form-sub-${sub.id}-${i}`} value={sub.id}>{sub.name}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Observation Details</label>
                  <textarea
                    required
                    rows={4}
                    value={formObservation}
                    onChange={(e) => setFormObservation(e.target.value)}
                    placeholder="Provide a clear, unbiased depiction of the learner's behavior, academic achievement, attendance issue, or general progress..."
                    className="w-full rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
                  />
                </div>

                <div className="flex gap-2.5 border-t border-slate-200/80 pt-4 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={closeForm}
                    className="flex-1 cursor-pointer rounded-lg border border-slate-200 bg-white py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="flex-1 cursor-pointer rounded-lg bg-indigo-600 py-2.5 text-sm font-medium text-white transition-colors hover:bg-indigo-700"
                  >
                    {editingRecord ? "Save Changes" : "Save Record"}
                  </button>
                </div>
              </form>
            </motion.div>
          </>
        )}

        {/* Read & Open Slide-over */}
        {readRecord && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => {
                setReadRecord(null);
                setReadActionTaken('');
              }}
              className="fixed inset-0 z-[110] bg-slate-950/60 backdrop-blur-[2px]"
            />

            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 260 }}
              className="fixed bottom-0 right-0 top-0 z-[120] flex w-full max-w-md flex-col overflow-hidden border-l border-slate-200 bg-white shadow-xl outline-none dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-center justify-between border-b border-slate-200/80 px-5 py-4 dark:border-slate-800">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950/50 dark:text-indigo-400">
                    <FileText size={16} />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Observation Detail</h3>
                    <p className="font-mono text-xs text-slate-500 dark:text-slate-400">
                      ID {readRecord.id.substring(0, 8).toUpperCase()}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setReadRecord(null);
                    setReadActionTaken('');
                  }}
                  aria-label="Close panel"
                  className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-white"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="custom-scrollbar flex-1 space-y-5 overflow-y-auto p-5">
                <div className="space-y-3 border-b border-slate-200/80 pb-5 dark:border-slate-800">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-base font-semibold text-slate-900 dark:text-white">{readRecord.studentName}</h4>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {readRecord.sectionName}
                        <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
                        <span className={`font-medium ${getCategoryDetails(readRecord.category).textClass}`}>
                          {getCategoryDetails(readRecord.category).title}
                        </span>
                      </p>
                    </div>
                  </div>

                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700 dark:text-slate-200">
                    {readRecord.observation}
                  </p>

                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                    <span>{readRecord.date}</span>
                    {readRecord.time && (
                      <>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                        <span>{readRecord.time}</span>
                      </>
                    )}
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                    <span>By {readRecord.createdByName || 'Staff'}</span>
                  </div>
                </div>

                {(() => {
                  const matchingSection = sections.find(s => s.id === readRecord.sectionId);
                  const userRole = activeRole;
                  const isAdviserOfThisSection = (matchingSection?.adviserEmail || "").trim().toLowerCase() === (currentUser?.email || userProfile?.email || "").trim().toLowerCase();
                  const canSaveAction = readRecord.createdBy === currentUser?.uid || isAdminOrSysAdmin || isAdviserOfThisSection || userRole === 'school_head' || userRole === 'guidance_designate';

                  return (
                    <form onSubmit={handleSaveActionTakenInRead} className="space-y-3">
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Action Taken / Interventions Conducted
                      </label>
                      {!canSaveAction ? (
                        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300">
                          <p>{readRecord.actionTaken ? readRecord.actionTaken : "No action taken has been documented yet."}</p>
                          <p className="mt-2 text-xs text-slate-400 dark:text-slate-500">
                            Only class advisers, record creators, or administrators can document interventions.
                          </p>
                        </div>
                      ) : (
                        <>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Document counseling sessions, parental consultations, or guidance follow-ups taken for this case.
                          </p>
                          <textarea
                            required
                            rows={4}
                            value={readActionTaken}
                            onChange={(e) => setReadActionTaken(e.target.value)}
                            placeholder="Describe counseling, family conferences, referrals, or follow-up actions..."
                            className="w-full rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
                          />
                          <button
                            type="submit"
                            disabled={isSavingIntervention}
                            className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-indigo-600 py-2.5 text-sm font-medium text-white transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {isSavingIntervention ? (
                              <>
                                <Loader2 size={15} className="animate-spin" />
                                <span>Saving...</span>
                              </>
                            ) : (
                              <>
                                <CheckCircle size={15} />
                                <span>Save Action Taken</span>
                              </>
                            )}
                          </button>
                        </>
                      )}
                    </form>
                  );
                })()}
              </div>
            </motion.div>
          </>
        )}

        {/* Disciplinary Interventions Guide Modal */}
        <AnimatePresence>
          {showGuide && (
            <>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setShowGuide(false)}
                className="fixed inset-0 z-[150] bg-slate-950/60 backdrop-blur-[2px]"
              />

              <div className="fixed inset-0 z-[160] flex items-center justify-center overflow-y-auto p-4">
                <motion.div
                  initial={{ scale: 0.96, opacity: 0, y: 10 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  exit={{ scale: 0.96, opacity: 0, y: 10 }}
                  className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex shrink-0 items-center justify-between border-b border-slate-200/80 px-6 py-4 dark:border-slate-800">
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-400">
                        <AlertTriangle size={18} />
                      </div>
                      <div>
                        <h2 className="text-base font-semibold text-slate-900 dark:text-white">Levels of Disciplinary Intervention &amp; Penalties</h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400">Reference guide for teachers, advisers, and school heads</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowGuide(false)}
                      aria-label="Close guide"
                      className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-white"
                    >
                      <X size={16} />
                    </button>
                  </div>

                  <div className="custom-scrollbar divide-y divide-slate-200/80 overflow-y-auto dark:divide-slate-800">
                    {/* First Level */}
                    <div className="p-6">
                      <div className="mb-3">
                        <h3 className="text-sm font-semibold text-rose-700 dark:text-rose-400">First Level — Minor Bullying Acts &amp; Precursors</h3>
                      </div>
                      <div className="grid gap-6 md:grid-cols-3">
                        <div className="space-y-2 md:col-span-2">
                          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                            Applies to precursors to bullying or bullying behaviors classified as <strong>minor bullying acts</strong> such as, but not limited to:
                          </p>
                          <ol className="list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-slate-600 marker:font-semibold marker:text-rose-600 dark:text-slate-300 dark:marker:text-rose-400">
                            <li>Uttering profanities / swearwords against a learner;</li>
                            <li>Disruptive behavior and/or pranks against a learner;</li>
                            <li>Grabbing belongings of another learner without permission;</li>
                            <li>Punching, pinching another learner which does not result in physical injuries; and</li>
                            <li>Fighting a learner which does not result in physical injuries.</li>
                          </ol>
                        </div>
                        <div className="space-y-2.5 border-t border-slate-100 pt-3 md:border-l md:border-t-0 md:pl-5 md:pt-0 dark:border-slate-800">
                          <h4 className="text-xs font-semibold text-slate-900 dark:text-white">Penalties</h4>
                          <div className="space-y-2 text-xs">
                            <div>
                              <span className="font-medium text-slate-500 dark:text-slate-400">First Offense: </span>
                              <span className="text-slate-800 dark:text-slate-200">Written reprimand and Summon of Parents</span>
                            </div>
                            <div>
                              <span className="font-medium text-slate-500 dark:text-slate-400">Second Offense: </span>
                              <span className="text-slate-800 dark:text-slate-200">Suspension from classes for three (3) days</span>
                            </div>
                            <div>
                              <span className="font-medium text-slate-500 dark:text-slate-400">Third / Subsequent: </span>
                              <span className="text-slate-800 dark:text-slate-200">Suspension from classes for five (5) days</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Second Level */}
                    <div className="p-6">
                      <div className="mb-3">
                        <h3 className="text-sm font-semibold text-amber-700 dark:text-amber-400">Second Level — Serious Bullying Acts</h3>
                      </div>
                      <div className="grid gap-6 md:grid-cols-3">
                        <div className="space-y-2 md:col-span-2">
                          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                            Applies to bullying behaviors classified as <strong>serious bullying acts</strong> such as, but not limited to:
                          </p>
                          <ol className="list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-slate-600 marker:font-semibold marker:text-amber-600 dark:text-slate-300 dark:marker:text-amber-400">
                            <li>Stalking;</li>
                            <li>Catcalling, wolf-whistling, unwanted invitations, misogynistic, transphobic, homophobic and sexist slurs, persistent uninvited comments or gestures on a person's appearance, relentless requests for personal details, statement of sexual comments and suggestions against a learner;</li>
                            <li>Assaulting or inflicting slight physical injuries to another learner;</li>
                            <li>Theft or stealing learner's belongings; and</li>
                            <li>Intimidating or threatening a learner.</li>
                          </ol>
                        </div>
                        <div className="space-y-2.5 border-t border-slate-100 pt-3 md:border-l md:border-t-0 md:pl-5 md:pt-0 dark:border-slate-800">
                          <h4 className="text-xs font-semibold text-slate-900 dark:text-white">Penalties</h4>
                          <div className="space-y-2 text-xs">
                            <div>
                              <span className="font-medium text-slate-500 dark:text-slate-400">First Offense: </span>
                              <span className="text-slate-800 dark:text-slate-200">Suspension from classes for five (5) days, Summon of Parents, and referral to the Social Welfare Development Office</span>
                            </div>
                            <div>
                              <span className="font-medium text-slate-500 dark:text-slate-400">Second Offense: </span>
                              <span className="text-slate-800 dark:text-slate-200">Non-readmission</span>
                            </div>
                            <div>
                              <span className="font-medium text-slate-500 dark:text-slate-400">Third / Subsequent: </span>
                              <span className="text-slate-800 dark:text-slate-200">Exclusion</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Third Level */}
                    <div className="p-6">
                      <div className="mb-3">
                        <h3 className="text-sm font-semibold text-indigo-700 dark:text-indigo-400">Third Level — Extreme / Unresolvable Acts</h3>
                      </div>
                      <div className="grid gap-6 md:grid-cols-3">
                        <div className="space-y-2 md:col-span-2">
                          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                            Applies to acts of bullying that cannot be resolved by the teacher at the classroom level or by the Learner Formation Officer, such as, but not limited to:
                          </p>
                          <ol className="list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-slate-600 marker:font-semibold marker:text-indigo-600 dark:text-slate-300 dark:marker:text-indigo-400">
                            <li>Inflicting physical injuries to another learner when the victim is incapacitated or requires medical intervention for 10 days or more;</li>
                            <li>Offensive physical or body gestures at someone, and exposing private parts for the sexual gratification of the respondent with the effect of demeaning, harassing, threatening or intimidating the offended party, including flashing of private parts, public masturbation, groping, and similar lewd sexual actions;</li>
                            <li>Uploading and sharing recorded or live videos which degrades, demeans or shames other learners; and</li>
                            <li>Uploading and sharing one's or another student's recorded/live video, photo, or voice with sexual content in the social media or to any person willing to pay for purposes of gain or profit.</li>
                          </ol>
                        </div>
                        <div className="space-y-2.5 border-t border-slate-100 pt-3 md:border-l md:border-t-0 md:pl-5 md:pt-0 dark:border-slate-800">
                          <h4 className="text-xs font-semibold text-slate-900 dark:text-white">Penalties</h4>
                          <div className="space-y-2 text-xs">
                            <div>
                              <span className="font-medium text-slate-500 dark:text-slate-400">First Offense: </span>
                              <span className="text-slate-800 dark:text-slate-200">Exclusion</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </motion.div>
              </div>
            </>
          )}
        </AnimatePresence>

        {/* Delete Confirmation Modal */}
        {deleteConfirmId && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setDeleteConfirmId(null)}
              className="fixed inset-0 z-[130] bg-slate-950/60 backdrop-blur-[2px]"
            />

            <div className="fixed inset-0 z-[140] flex items-center justify-center overflow-y-auto p-4">
              <motion.div
                initial={{ scale: 0.96, opacity: 0, y: 8 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.96, opacity: 0, y: 8 }}
                className="w-full max-w-sm overflow-hidden rounded-xl border border-slate-200/90 bg-white p-6 text-center shadow-lg dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-lg bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400">
                  <AlertTriangle size={22} />
                </div>

                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  Delete anecdotal record?
                </h3>

                <p className="mt-2 mb-6 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                  This will permanently remove this observation log from the database history. This action cannot be undone.
                </p>

                <div className="flex w-full gap-2.5">
                  <button
                    type="button"
                    onClick={() => setDeleteConfirmId(null)}
                    className="flex-1 cursor-pointer rounded-lg border border-slate-200 bg-white py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteRecord(deleteConfirmId)}
                    className="flex-1 cursor-pointer rounded-lg bg-rose-600 py-2.5 text-sm font-medium text-white transition-colors hover:bg-rose-700"
                  >
                    Delete
                  </button>
                </div>
              </motion.div>
            </div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
