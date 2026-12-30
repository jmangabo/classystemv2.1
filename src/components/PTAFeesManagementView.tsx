import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  CreditCard, Plus, Search, FileText, Calendar, User, Users, BookOpen, Filter, X, 
  HelpCircle, Trash2, Edit2, ChevronDown, CheckCircle, BarChart2, CheckCircle2,
  ArrowLeft, Download, AlertCircle, Sparkles, AlertTriangle, Printer, Coins,
  Clock, ShieldAlert, ListFilter, FileSpreadsheet, RefreshCw, Layers, Check, UserCheck, Database
} from 'lucide-react';
import {
  collection, collectionGroup, addDoc, updateDoc, deleteDoc, doc, onSnapshot,
  query, where, orderBy, writeBatch, serverTimestamp, getDocs, getDoc, setDoc,
  arrayUnion, arrayRemove
} from 'firebase/firestore';
import { db, handleFirestoreError } from '../firebase';
import { Student, Section, UserProfile, PTAFee, PTAPayment, PTAAuditLog } from '../types';
import { formatStudentName, printHTMLContent } from '../utils';
import { motion, AnimatePresence } from 'motion/react';
import * as XLSX from 'xlsx-js-style';
import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';

type ScopedStudent = Student & { refPath?: string };

interface SiblingTagDeleteTarget {
  owner: Student;
  sibling?: Student | null;
  siblingId: string;
  siblingLabel: string;
  reasons: string[];
  isBrokenId?: boolean;
  relatedWaivers: PTAPayment[];
}

interface PTAFeesManagementViewProps {
  currentUser: any;
  userProfile: UserProfile | null;
  selectedSection: Section | null;
  sections: Section[];
  initialTab?: 'collection' | 'setup' | 'reports' | 'audit' | 'siblings';
}

export function PTAFeesManagementView({
  currentUser,
  userProfile,
  selectedSection: initialSelectedSection,
  sections,
  initialTab = 'collection'
}: PTAFeesManagementViewProps) {
  // Navigation tabs within PTA module
  const [ptaTab, setPtaTab] = useState<'collection' | 'setup' | 'reports' | 'audit' | 'all-payments' | 'summary' | 'siblings'>(
    initialTab === 'siblings' ? 'siblings' : initialTab === 'collection' ? 'reports' : initialTab
  );

  // App-wide collections
  const [fees, setFees] = useState<PTAFee[]>([]);
  const [payments, setPayments] = useState<PTAPayment[]>([]);
  const [auditLogs, setAuditLogs] = useState<PTAAuditLog[]>([]);
  const [cashierEmails, setCashierEmails] = useState<string[]>([]);
  const [assignedTeacherEmails, setAssignedTeacherEmails] = useState<string[]>([]);
  const [schoolTeachers, setSchoolTeachers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);

  // Filter and search variables
  const [selectedSectionId, setSelectedSectionId] = useState<string>(initialSelectedSection?.id || 'all');
  const [gradeFilter, setGradeFilter] = useState<string>('all');
  const [stdSearchQuery, setStdSearchQuery] = useState('');
  const [auditSearchQuery, setAuditSearchQuery] = useState('');
  const [selectedYear, setSelectedYear] = useState<string>('all');

  // Currently loaded students for the collection list
  const [studentsList, setStudentsList] = useState<Student[]>([]);
  // Global learner directory used ONLY for sibling resolution. The collection list
  // stays section-scoped, but manually linked siblings in other sections must still
  // be detected so "Sibling Allowed" fees render coverage options and write waivers.
  const [directoryStudents, setDirectoryStudents] = useState<Student[]>([]);
  const [reportStudentDirectory, setReportStudentDirectory] = useState<Student[]>([]);
  const [studentsLoading, setStudentsLoading] = useState(false);

  useEffect(() => {
    if (initialSelectedSection) {
      setSelectedSectionId(initialSelectedSection.id);
    } else {
      setSelectedSectionId('all');
    }
  }, [initialSelectedSection]);

  // Modals & Panels
  const [showFeeModal, setShowFeeModal] = useState(false);
  const [editingFee, setEditingFee] = useState<PTAFee | null>(null);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentTarget, setPaymentTarget] = useState<{ student: Student; fee: PTAFee } | null>(null);
  const [showReceipt, setShowReceipt] = useState<PTAPayment | null>(null);
  const [receiptBundlePayments, setReceiptBundlePayments] = useState<PTAPayment[] | null>(null);
  const [cashierToRemove, setCashierToRemove] = useState<string | null>(null);
  const [assignedTeacherToRemove, setAssignedTeacherToRemove] = useState<string | null>(null);
  
  // Custom Fee Deletion confirmation states
  const [deleteConfirmFee, setDeleteConfirmFee] = useState<PTAFee | 'all' | null>(null);
  const [typedConfirmText, setTypedConfirmText] = useState('');
  const [showClearAuditConfirm, setShowClearAuditConfirm] = useState(false);
  const [showClearAllPaymentsConfirm, setShowClearAllPaymentsConfirm] = useState(false);

  // Form states - Fee Template
  const [feeFormName, setFeeFormName] = useState('');
  const [feeFormAmount, setFeeFormAmount] = useState<number>(0);
  const [feeFormDescription, setFeeFormDescription] = useState('');
  const [feeFormYear, setFeeFormYear] = useState('');
  const [feeFormSemester, setFeeFormSemester] = useState<'1st Semester' | '2nd Semester' | 'Full Year'>('Full Year');
  const [feeFormStatus, setFeeFormStatus] = useState<'active' | 'inactive'>('active');
  const [feeFormAllowSiblingCoverage, setFeeFormAllowSiblingCoverage] = useState(true);
  
  // Form states - Payment Record
  const [payAmount, setPayAmount] = useState<number>(0);
  const [selectedFeeIds, setSelectedFeeIds] = useState<string[]>([]);
  const [feeAmounts, setFeeAmounts] = useState<Record<string, number>>({});
  const [payOrNumber, setPayOrNumber] = useState('');
  const [payDate, setPayDate] = useState(new Date().toISOString().split('T')[0]);
  const [payCollector, setPayCollector] = useState('');
  const [payRemarks, setPayRemarks] = useState('');
  const [payCoveredBySibling, setPayCoveredBySibling] = useState(false);
  const [enableSiblingCoverageCheck, setEnableSiblingCoverageCheck] = useState(false);
  const [selectedSiblingIds, setSelectedSiblingIds] = useState<string[]>([]);
  // Prevents double-submission (double-click / Enter spam) that would create
  // duplicate Official Receipt payment entries under the same O.R. number.
  const [recordingPayment, setRecordingPayment] = useState(false);
  // Synchronous lock (not React state) so the second click/submit cannot slip
  // through before the component re-renders with the busy flag.
  const paymentBusyRef = useRef(false);

  const getGradeWeight = (g: string | number | undefined | null): number => {
    if (!g) return 0;
    const s = String(g).trim().toLowerCase();
    if (s === 'kinder' || s === 'kindergarten') return 0;
    const val = parseInt(s, 10);
    return isNaN(val) ? 0 : val;
  };

  const compareGradeLevels = (a: string | number | undefined | null, b: string | number | undefined | null): number => {
    const toWeight = (g: string | number | undefined | null) => {
      if (g === undefined || g === null || g === '') return Number.MAX_SAFE_INTEGER;
      const s = String(g).trim().toLowerCase();
      if (s === 'kinder' || s === 'kindergarten') return 0;
      const match = s.match(/\d+/);
      return match ? parseInt(match[0], 10) : Number.MAX_SAFE_INTEGER;
    };
    return toWeight(a) - toWeight(b);
  };

  // Sibling Coverage management states
  const [siblingSearchQuery, setSiblingSearchQuery] = useState('');
  const [siblingSourceFilter, setSiblingSourceFilter] = useState<'all' | 'manual' | 'waiver' | 'broken'>('all');
  const [siblingSectionFilter, setSiblingSectionFilter] = useState<string>(initialSelectedSection?.id || 'all');
  const [siblingGradeFilter, setSiblingGradeFilter] = useState<string>('all');
  const [siblingTagToDelete, setSiblingTagToDelete] = useState<SiblingTagDeleteTarget | null>(null);
  const [removeWaiversOnDelete, setRemoveWaiversOnDelete] = useState(true);
  const [siblingBulkDeleteTarget, setSiblingBulkDeleteTarget] = useState<{ owner: Student; tags: SiblingTagDeleteTarget[] } | null>(null);
  const [waiverPaymentToDelete, setWaiverPaymentToDelete] = useState<PTAPayment | null>(null);
  const [deletingSiblingTag, setDeletingSiblingTag] = useState(false);

  // Manual Sibling Tagging panel state (Advisers & System Admins only)
  const [manualTagPrimaryQuery, setManualTagPrimaryQuery] = useState('');
  const [manualTagSecondaryQuery, setManualTagSecondaryQuery] = useState('');
  const [manualTagPrimaryStudent, setManualTagPrimaryStudent] = useState<ScopedStudent | null>(null);
  const [manualTagSecondaryStudent, setManualTagSecondaryStudent] = useState<ScopedStudent | null>(null);
  const [savingManualSiblingTag, setSavingManualSiblingTag] = useState(false);
  const [manualTagStatus, setManualTagStatus] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Pool for sibling matching: the section-scoped collection list merged with the
  // global directory, so manually linked siblings in other sections are recognized.
  const siblingPool = useMemo(() => {
    const map = new Map<string, ScopedStudent>();
    [...directoryStudents, ...studentsList].forEach(st => {
      const existing = map.get(st.id);
      map.set(st.id, { ...(existing || {}), ...st, refPath: (st as ScopedStudent).refPath || existing?.refPath });
    });
    return [...map.values()];
  }, [directoryStudents, studentsList]);

  const isExcludedSibling = (a: Student, b: Student): boolean => {
    if (!a || !b) return false;
    return Boolean(
      (a.excludedSiblingIds && a.excludedSiblingIds.includes(b.id)) ||
      (b.excludedSiblingIds && b.excludedSiblingIds.includes(a.id))
    );
  };

  const getSiblingMatchDetails = (student: Student, other: Student) => {
    const isManual = Boolean(
      (student.siblingIds && student.siblingIds.includes(other.id)) ||
      (other.siblingIds && other.siblingIds.includes(student.id))
    );
    const reasons: string[] = [];
    if (isManual) reasons.push('Manual Tag');
    return { isManual, matchContact: false, matchNameAddress: false, isAuto: false, reasons };
  };

  const getRelatedWaiverPayments = (studentAId: string, studentBId: string) => {
    return payments.filter(p =>
      p.coveredBySibling === true && (
        (p.studentId === studentAId && p.coveredBySiblingPayeeId === studentBId) ||
        (p.studentId === studentBId && p.coveredBySiblingPayeeId === studentAId)
      )
    );
  };

  // Helper to find explicitly tagged lower-grade siblings for a given student.
  // Automatic matching is disabled: siblings must be manually tagged by section advisers or system admins.
  const getSiblingsForStudent = (student: Student): Student[] => {
    if (!student) return [];

    const explicitSiblings = siblingPool.filter(other =>
      other.id !== student.id &&
      !isExcludedSibling(student, other) && (
        (student.siblingIds && student.siblingIds.includes(other.id)) ||
        (other.siblingIds && other.siblingIds.includes(student.id))
      )
    );

    const currentGradeW = getGradeWeight(student.gradeLevel);

    // Only allow covering manually tagged siblings that are in a LOWER grade
    return explicitSiblings.filter(other => {
      return getGradeWeight(other.gradeLevel) < currentGradeW;
    });
  };

  // Helper to find all manually tagged siblings for a given student regardless of their grades
  const getAllSiblingsForStudent = (student: Student): Student[] => {
    if (!student) return [];

    return siblingPool.filter(other =>
      other.id !== student.id &&
      !isExcludedSibling(student, other) && (
        (student.siblingIds && student.siblingIds.includes(other.id)) ||
        (other.siblingIds && other.siblingIds.includes(student.id))
      )
    );
  };

  // Family members in a HIGHER grade than the current learner.
  // When sibling coverage tags are disabled, these higher-grade learners are the
  // ones expected to pay; lower-grade learners must not be collected individually.
  const getHigherGradeSiblings = (student: Student): Student[] => {
    if (!student) return [];
    const currentW = getGradeWeight(student.gradeLevel);
    return getAllSiblingsForStudent(student).filter(other => getGradeWeight(other.gradeLevel) > currentW);
  };

  // Highest-grade family member (used to direct collection to the paying learner).
  const getHighestGradeSibling = (student: Student): Student | null => {
    const higher = getHigherGradeSiblings(student);
    if (higher.length === 0) return null;
    return [...higher].sort((a, b) => getGradeWeight(b.gradeLevel) - getGradeWeight(a.gradeLevel))[0];
  };

  // Form states - Cashiers & Assigned Teachers Config
  const [newCashierEmail, setNewCashierEmail] = useState('');
  const [selectedTeacherToAssign, setSelectedTeacherToAssign] = useState('');
  const [newAssignedTeacherEmail, setNewAssignedTeacherEmail] = useState('');
  const [grantCashierWithTeacher, setGrantCashierWithTeacher] = useState(false);
  const [showTeacherAccessPanel, setShowTeacherAccessPanel] = useState(false);
  const [teacherAccessNotice, setTeacherAccessNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Auto-deduced active school year from global or section records
  const activeSchoolYear = useMemo(() => {
    if (initialSelectedSection?.schoolYear) return initialSelectedSection.schoolYear;
    if (sections.length > 0) return sections[0].schoolYear;
    return '2025-2026';
  }, [initialSelectedSection, sections]);

  useEffect(() => {
    if (feeFormYear === '') {
      setFeeFormYear(activeSchoolYear);
    }
  }, [activeSchoolYear, feeFormYear]);

  // Set default collector to logged in user displayName or email
  useEffect(() => {
    if (userProfile) {
      setPayCollector(userProfile.displayName || userProfile.email.split('@')[0].toUpperCase());
    }
  }, [userProfile]);

  // Roles verification
  const isSystemAdmin = userProfile?.role === 'system_admin';
  const isAdmin = userProfile?.role === 'admin';
  const isSchoolHead = userProfile?.role === 'school_head';
  const isSuperAdmin = isSystemAdmin || isAdmin;
  
  // Is current teacher authorized as Cashier?
  const isAuthorizedCashier = useMemo(() => {
    if (isSuperAdmin) return true;
    if (!userProfile?.email) return false;
    return cashierEmails.map(e => String(e).trim().toLowerCase()).includes(userProfile.email.trim().toLowerCase());
  }, [isSuperAdmin, userProfile, cashierEmails]);

  // Is current teacher assigned school-wide access to view all PTA Fees & Contributions?
  const isAssignedPtaTeacher = useMemo(() => {
    if (!userProfile?.email) return false;
    return assignedTeacherEmails.map(e => String(e).trim().toLowerCase()).includes(userProfile.email.trim().toLowerCase());
  }, [userProfile, assignedTeacherEmails]);

  // Users who can view all sections, all learners, all PTA fees & contributions on School Financial Statement
  const hasSchoolWidePtaAccess = isSuperAdmin || isSchoolHead || isAuthorizedCashier || isAssignedPtaTeacher;

  const activeSection = useMemo(() => {
    return sections.find(s => s.id === selectedSectionId) || null;
  }, [sections, selectedSectionId]);

  // Is current user the adviser of the selected section?
  const isAdviserOfSelectedSection = useMemo(() => {
    if (!activeSection || !userProfile) return false;
    return activeSection.adviserEmail?.toLowerCase() === userProfile.email.toLowerCase();
  }, [activeSection, userProfile]);

  useEffect(() => {
    if (initialSelectedSection) {
      setSiblingSectionFilter(initialSelectedSection.id);
    } else {
      setSiblingSectionFilter('all');
    }
  }, [initialSelectedSection]);

  useEffect(() => {
    if (initialTab === 'siblings') {
      setPtaTab('siblings');
    } else if (initialTab === 'collection' && (isAdviserOfSelectedSection || (!initialSelectedSection && hasSchoolWidePtaAccess))) {
      setPtaTab('collection');
    } else if ((initialTab === 'setup' || initialTab === 'audit') && hasSchoolWidePtaAccess) {
      setPtaTab(initialTab);
    } else if (isAdviserOfSelectedSection) {
      setPtaTab(initialTab);
    } else {
      setPtaTab('reports');
    }
  }, [initialTab, isAdviserOfSelectedSection, initialSelectedSection, hasSchoolWidePtaAccess]);

  // Can collect payment? (Has Cashier or is Adviser of selected section)
  const canCollectPayments = isAuthorizedCashier || isAdviserOfSelectedSection;

  const canCollectForStudent = (student: Student) => {
    if (isAuthorizedCashier) return true;
    const studentSec = sections.find(s => s.id === student.sectionId);
    return Boolean(
      userProfile?.email &&
      studentSec?.adviserEmail?.toLowerCase() === userProfile.email.toLowerCase()
    );
  };

  // Only system admins / admins and section advisers may manually tag or remove sibling links.
  const isAnySectionAdviser = useMemo(() => {
    if (!userProfile?.email) return false;
    const emailLower = userProfile.email.toLowerCase();
    return sections.some(s => s.adviserEmail?.toLowerCase() === emailLower);
  }, [sections, userProfile]);

  const canManageSiblingCoverage = isSuperAdmin || isAdviserOfSelectedSection || isAnySectionAdviser;

  // Load the report directory across the user's authorized section scope. This keeps
  // school-wide reports complete even when the collection tab is viewing one section.
  useEffect(() => {
    let active = true;
    const loadReportDirectory = async () => {
      if (!userProfile) return;
      const permittedSections = hasSchoolWidePtaAccess
        ? sections
        : sections.filter(sec => sec.adviserEmail?.toLowerCase() === userProfile.email.toLowerCase());
      try {
        const records = await Promise.all(permittedSections.map(async sec => {
          const snap = await getDocs(collection(db, `sections/${sec.id}/students`));
          return snap.docs.map(d => ({ id: d.id, ...d.data(), sectionId: sec.id, sectionName: sec.name, gradeLevel: sec.gradeLevel, refPath: d.ref.path } as any as ScopedStudent));
        }));
        if (active) setReportStudentDirectory(records.flat());
      } catch (error) {
        console.error('Error loading PTA report learner directory:', error);
        if (active) setReportStudentDirectory(studentsList);
      }
    };
    loadReportDirectory();
    return () => { active = false; };
  }, [sections, hasSchoolWidePtaAccess, userProfile]);

  // Financial Reports scope: admins, school heads, cashiers, and assigned PTA teachers see every section;
  // section advisers see only the sections they advise. Arranged by grade level lowest to highest.
  const reportVisibleSections = useMemo(() => {
    const email = (userProfile?.email || '').toLowerCase();
    const scoped = hasSchoolWidePtaAccess
      ? [...sections]
      : sections.filter(sec => (sec.adviserEmail || '').toLowerCase() === email);
    return scoped.sort(
      (a, b) =>
        compareGradeLevels(a.gradeLevel, b.gradeLevel) ||
        String(a.name || '').localeCompare(String(b.name || ''))
    );
  }, [sections, hasSchoolWidePtaAccess, userProfile]);

  // 1. Fetch PTA configurations, fees list, payments list, audit logs
  useEffect(() => {
    if (!userProfile) return;
    const schoolId = userProfile.schoolId || 'default_school';
    
    setLoading(true);

    // Dynamic listener for PTA setup templates
    const feesRef = collection(db, 'pta_fees');
    const feesQuery = query(feesRef, where('schoolId', '==', schoolId), orderBy('createdAt', 'desc'));
    const unsubFees = onSnapshot(feesQuery, (snap) => {
      setFees(snap.docs.map(doc => ({ id: doc.id, ...doc.data() }) as PTAFee));
    }, (err) => {
      console.error("Error loading PTA fees:", err);
    });

    // Dynamic listener for Payment Records
    const paymentsRef = collection(db, 'pta_payments');
    const paymentsQuery = query(paymentsRef, where('schoolId', '==', schoolId), orderBy('createdAt', 'desc'));
    const unsubPayments = onSnapshot(paymentsQuery, (snap) => {
      setPayments(snap.docs.map(doc => ({ id: doc.id, ...doc.data() }) as PTAPayment));
      setLoading(false);
    }, (err) => {
      console.error("Error loading payments list:", err);
      setLoading(false);
    });

    // Dynamic listener for Audit Trail
    const auditRef = collection(db, 'pta_audit_logs');
    const auditQuery = query(auditRef, where('schoolId', '==', schoolId), orderBy('timestamp', 'desc'));
    const unsubAudit = onSnapshot(auditQuery, (snap) => {
      setAuditLogs(snap.docs.map(doc => ({ id: doc.id, ...doc.data() }) as PTAAuditLog));
    }, (err) => {
      console.error("Error loading audit logs:", err);
    });

    // Listen to Cashiers & Assigned Teachers config under settings
    const ptaConfigQuery = query(collection(db, 'settings'), where('id', '==', `pta_config_${schoolId}`));
    const unsubConfig = onSnapshot(ptaConfigQuery, (snap) => {
      if (!snap.empty) {
        const configData = snap.docs[0].data();
        setCashierEmails(configData.cashierEmails || []);
        setAssignedTeacherEmails(configData.assignedTeacherEmails || []);
      } else {
        setCashierEmails([]);
        setAssignedTeacherEmails([]);
      }
    }, (err) => {
      console.error("Error load cashiers settings:", err);
    });

    return () => {
      unsubFees();
      unsubPayments();
      unsubAudit();
      unsubConfig();
    };
  }, [userProfile]);

  // 1b. Fetch teachers/staff in the same school so Admins can assign teachers directly
  useEffect(() => {
    if (!userProfile || !hasSchoolWidePtaAccess) return;
    const schoolId = userProfile.schoolId;
    const usersQ = schoolId
      ? query(collection(db, 'users'), where('schoolId', '==', schoolId))
      : query(collection(db, 'users'));
    const unsubUsers = onSnapshot(usersQ, (snap) => {
      const list = snap.docs
        .map(d => ({ uid: d.id, ...d.data() } as UserProfile))
        .filter(u => u.role !== 'student' && Boolean(u.email) && u.approvalStatus !== 'rejected')
        .sort((a, b) => (a.displayName || a.email || '').localeCompare(b.displayName || b.email || ''));
      setSchoolTeachers(list);
    }, (err) => {
      console.error('Error loading school teachers for PTA access:', err);
    });
    return () => unsubUsers();
  }, [userProfile, hasSchoolWidePtaAccess]);

  // 2. Fetch students dynamically when sectionId changes
  useEffect(() => {
    let active = true;
    const fetchStudentsList = async () => {
      // If student search is global (cashier/admin mode and selected section is "all")
      if (selectedSectionId === 'all') {
        setStudentsLoading(true);
        try {
          // If superadmin or cashier, we might fetch students across all sections. 
          // However, fetching sections on the fly is highly selective. Let's iterate through the active sections.
          const promises = sections.map(async (sec) => {
            const q = query(collection(db, `sections/${sec.id}/students`));
            const snap = await getDocs(q);
            return snap.docs.map(d => ({ 
              id: d.id, 
              ...d.data(), 
              sectionId: sec.id, 
              sectionName: sec.name,
              gradeLevel: sec.gradeLevel,
              refPath: d.ref.path
            } as any as ScopedStudent));
          });
          const studentArrays = await Promise.all(promises);
          const flatResult = studentArrays.flat();
          if (active) {
            setStudentsList(flatResult);
            setStudentsLoading(false);
          }
        } catch (error) {
          console.error("Error fetching all students:", error);
          if (active) setStudentsLoading(false);
        }
      } else {
        setStudentsLoading(true);
        try {
          const q = query(collection(db, `sections/${selectedSectionId}/students`));
          const snap = await getDocs(q);
          const sectionRef = sections.find(s => s.id === selectedSectionId);
          if (active) {
            setStudentsList(snap.docs.map(d => ({ 
              id: d.id, 
              ...d.data(), 
              sectionId: selectedSectionId,
              sectionName: sectionRef?.name || '',
              gradeLevel: sectionRef?.gradeLevel || 0,
              refPath: d.ref.path
            } as any as ScopedStudent)));
            setStudentsLoading(false);
          }
        } catch (error) {
          console.error("Error fetching section students:", error);
          if (active) setStudentsLoading(false);
        }
      }
    };

    fetchStudentsList();
    return () => {
      active = false;
    };
  }, [selectedSectionId, sections]);

  // Global sibling directory: collectionGroup lookup independent of the selected
  // section. Falls back silently to the visible section students if rules/indexes
  // do not permit the group query.
  useEffect(() => {
    let active = true;
    const fetchDirectory = async () => {
      if (!userProfile) return;
      try {
        const snap = await getDocs(collectionGroup(db, 'students'));
        const schoolId = userProfile.schoolId;
        const enriched = snap.docs.map(d => {
          const data: any = d.data();
          const pathParts = d.ref.path.split('/'); // sections/{sectionId}/students/{studentId}
          const sectionId = pathParts[1];
          const sec = sections.find(s => s.id === sectionId);
          return {
            id: d.id,
            ...data,
            sectionId,
            sectionName: sec?.name ?? data.sectionName ?? '',
            gradeLevel: sec?.gradeLevel ?? data.gradeLevel ?? 0,
            refPath: d.ref.path
          } as ScopedStudent;
        }).filter(st => {
          if (!schoolId) return true;
          return !(st as any).schoolId || (st as any).schoolId === schoolId;
        });
        if (active) setDirectoryStudents(enriched);
      } catch (err) {
        console.error("Error fetching global sibling directory:", err);
      }
    };
    fetchDirectory();
    return () => {
      active = false;
    };
  }, [userProfile, sections]);

  // Filter students based on role, section scope, search query, grade levels
  const actionableStudents = useMemo(() => {
    return studentsList.filter(student => {
      // 1. Advisers cannot see sections that aren't their own unless they have school-wide PTA access
      if (!hasSchoolWidePtaAccess) {
        const studentSec = sections.find(s => s.id === student.sectionId);
        const isActiveAdviser = studentSec?.adviserEmail?.toLowerCase() === userProfile?.email.toLowerCase();
        if (!isActiveAdviser) return false;
      }

      // 2. Search query filter
      const fullSearchString = `${student.name} ${student.lastName || ''} ${student.firstName || ''} ${student.lrn || ''}`.toLowerCase();
      if (stdSearchQuery.trim() && !fullSearchString.includes(stdSearchQuery.toLowerCase())) {
        return false;
      }

      // 3. Grade filter
      const currentGradeFilter = initialSelectedSection ? initialSelectedSection.gradeLevel.toString() : gradeFilter;
      if (currentGradeFilter !== 'all' && Number(student.gradeLevel) !== Number(currentGradeFilter)) {
        return false;
      }

      // Filter out dropped/transferred
      if (student.status === 'Dropped Out' || student.status === 'Transferred Out') {
        return false;
      }

      return true;
    });
  }, [studentsList, stdSearchQuery, gradeFilter, hasSchoolWidePtaAccess, userProfile, sections, initialSelectedSection]);

  // Map school years dynamically for simple pickers
  const schoolYears = useMemo(() => {
    const list = new Set<string>();
    fees.forEach(f => list.add(f.schoolYear));
    list.add(activeSchoolYear);
    return Array.from(list);
  }, [fees, activeSchoolYear]);

  // Compute stats lookup per student
  // We compute total billed, total paid, status (Paid, Partial, Unpaid) for the selection
  const studentPTALedger = useMemo(() => {
    const ledger: {
      [studentId: string]: {
        [feeId: string]: {
          billed: number;
          paid: number;
          balance: number;
          status: 'Paid' | 'Partial' | 'Unpaid';
          payments: PTAPayment[];
        }
      }
    } = {};

    actionableStudents.forEach(st => {
      ledger[st.id] = {};
      fees.forEach(fee => {
        // Find relevant payment records for this student and this fee
        const stFeePayments = payments.filter(p => p.studentId === st.id && p.feeId === fee.id);
        const hasSiblingPayment = stFeePayments.some(p => p.coveredBySibling);
        const totalPaid = stFeePayments.reduce((acc, p) => acc + p.amountPaid, 0);
        const billed = hasSiblingPayment ? 0 : fee.amount;
        const balance = Math.max(0, billed - totalPaid);
        
        let status: 'Paid' | 'Partial' | 'Unpaid' = 'Unpaid';
        if (hasSiblingPayment || totalPaid >= fee.amount) {
          status = 'Paid';
        } else if (totalPaid > 0) {
          status = 'Partial';
        }

        ledger[st.id][fee.id] = {
          billed,
          paid: totalPaid,
          balance,
          status,
          payments: stFeePayments
        };
      });
    });

    return ledger;
  }, [actionableStudents, fees, payments]);

  // 3. Setup/Audit Log Helper
  const writeAuditLog = async (actionType: PTAAuditLog['actionType'], details: string) => {
    if (!userProfile) return;
    const schoolId = userProfile.schoolId || 'default_school';
    try {
      await addDoc(collection(db, 'pta_audit_logs'), {
        actionType,
        details,
        performedByEmail: userProfile.email,
        performedByName: userProfile.displayName || userProfile.email.split('@')[0].toUpperCase(),
        timestamp: new Date().toISOString(),
        schoolId
      });
    } catch (e) {
      console.error("Critical: Failed to record audit path", e);
    }
  };

  const handleClearAuditLogs = () => {
    if (auditLogs.length === 0) {
      alert("No logs to clear.");
      return;
    }
    setShowClearAuditConfirm(true);
  };

  const handleClearAllPayments = () => {
    if (payments.length === 0) {
      alert("No payments recorded.");
      return;
    }
    setShowClearAllPaymentsConfirm(true);
  };
  
  const executeClearAllPayments = async () => {
    try {
      const batches = [];
      let currentBatch = writeBatch(db);
      let count = 0;
      payments.forEach((p) => {
        currentBatch.delete(doc(db, 'pta_payments', p.id));
        count++;
        if (count === 500) {
          batches.push(currentBatch.commit());
          currentBatch = writeBatch(db);
          count = 0;
        }
      });
      if (count > 0) batches.push(currentBatch.commit());
      await Promise.all(batches);
      
      await writeAuditLog(
        'system_action', 
        `Permanently cleared ALL ${payments.length} PTA payments and reset OR count.`
      );
    } catch(err) {
      handleFirestoreError(err, 'delete', 'pta_payments');
    } finally {
      setShowClearAllPaymentsConfirm(false);
    }
  };

  const executeClearAuditLogs = async () => {
    try {
      const logsToClear = [...auditLogs]; // Keep a copy of length
      const batches = [];
      let currentBatch = writeBatch(db);
      let count = 0;
      logsToClear.forEach((log) => {
        currentBatch.delete(doc(db, 'pta_audit_logs', log.id));
        count++;
        if (count === 500) {
          batches.push(currentBatch.commit());
          currentBatch = writeBatch(db);
          count = 0;
        }
      });
      if (count > 0) batches.push(currentBatch.commit());
      await Promise.all(batches);
      
      setTimeout(async () => {
        await writeAuditLog(
          'system_action', 
          `Permanently cleared ALL ${logsToClear.length} PTA audit logs.`
        );
      }, 500);
    } catch(err) {
      handleFirestoreError(err, 'delete', 'pta_audit_logs');
    } finally {
      setShowClearAuditConfirm(false);
    }
  };

  // 4. Save fee templates (Create/Update)
  const handleSaveFeeSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile) return;
    const schoolId = userProfile.schoolId || 'default_school';

    if (!feeFormName || feeFormAmount <= 0 || !feeFormYear) {
      alert("Please provide valid PTA contribution name, Amount, and School year.");
      return;
    }

    try {
      const data: Omit<PTAFee, 'id'> = {
        name: feeFormName.trim(),
        amount: Number(feeFormAmount),
        description: feeFormDescription.trim(),
        schoolYear: feeFormYear.trim(),
        semester: feeFormSemester,
        status: feeFormStatus,
        isVoluntary: true, // Rigid rule complying with DepEd guidance
        allowSiblingCoverage: feeFormAllowSiblingCoverage,
        createdBy: userProfile.email,
        createdAt: new Date().toISOString(),
        schoolId
      };

      if (editingFee) {
        await updateDoc(doc(db, 'pta_fees', editingFee.id), {
          ...data,
          updatedAt: new Date().toISOString()
        });
        await writeAuditLog(
          'fee_setup_update', 
          `Updated PTA Fee Entry: "${data.name}" [Amount: ₱${data.amount}, SY: ${data.schoolYear}, Status: ${data.status}]`
        );
      } else {
        await addDoc(collection(db, 'pta_fees'), data);
        await writeAuditLog(
          'fee_setup_create', 
          `Created Official PTA Fee Entry: "${data.name}" [Amount: ₱${data.amount}, SY: ${data.schoolYear}] clearly declared as strictly voluntary`
        );
      }

      setEditingFee(null);
      setFeeFormName('');
      setFeeFormAmount(0);
      setFeeFormDescription('');
      setFeeFormSemester('Full Year');
      setFeeFormStatus('active');
      setFeeFormAllowSiblingCoverage(true);
      setShowFeeModal(false);
    } catch(err) {
      handleFirestoreError(err, 'write', 'pta_fees');
    }
  };

  // 5. Toggle fee Status (Quick Activate / Deactivate)
  const handleToggleFeeStatus = async (fee: PTAFee) => {
    const newStatus = fee.status === 'active' ? 'inactive' : 'active';
    try {
      await updateDoc(doc(db, 'pta_fees', fee.id), { status: newStatus });
      await writeAuditLog(
        'fee_setup_update', 
        `Toggled PTA Fee status for "${fee.name}": Changed to ${newStatus.toUpperCase()}`
      );
    } catch(err) {
      handleFirestoreError(err, 'update', `pta_fees/${fee.id}`);
    }
  };

  // 6. Delete a Fee entry (trigged via custom alert or modal confirm overlays)
  const handleDeleteFee = (fee: PTAFee) => {
    setDeleteConfirmFee(fee);
  };

  const executeDeleteSingleFee = async (fee: PTAFee) => {
    try {
      await deleteDoc(doc(db, 'pta_fees', fee.id));
      await writeAuditLog(
        'fee_setup_update', 
        `Permanently DELETED PTA Fee config item: "${fee.name}" (Amount: ₱${fee.amount})`
      );
      setDeleteConfirmFee(null);
    } catch(err) {
      handleFirestoreError(err, 'delete', `pta_fees/${fee.id}`);
    }
  };

  // Trigger all entries deletion configuration flow
  const handleDeleteAllFees = () => {
    if (fees.length === 0) {
      alert("No registered voluntary PTA fee entries found to delete.");
      return;
    }
    setDeleteConfirmFee('all');
    setTypedConfirmText('');
  };

  const executeDeleteAllFees = async () => {
    if (fees.length === 0) return;
    try {
      const totalToDelete = fees.length;
      for (const fee of fees) {
        await deleteDoc(doc(db, 'pta_fees', fee.id));
      }
      await writeAuditLog(
        'fee_setup_update', 
        `Permanently DELETED ALL registered PTA Fee config items (${totalToDelete} items cleared)`
      );
      setDeleteConfirmFee(null);
      setTypedConfirmText('');
    } catch(err) {
      handleFirestoreError(err, 'delete', 'pta_fees');
    }
  };

  // 7. Add Cashier email Setup
  const handleAddCashier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCashierEmail.trim() || !userProfile) return;
    const schoolId = userProfile.schoolId || 'default_school';
    
    const emailToSet = newCashierEmail.trim().toLowerCase();
    if (cashierEmails.map(c => c.toLowerCase()).includes(emailToSet)) {
      setTeacherAccessNotice({ type: 'error', text: `${emailToSet} is already in the Cashier list.` });
      return;
    }

    const updated = [...cashierEmails, emailToSet];
    try {
      const docRef = doc(db, 'settings', `pta_config_${schoolId}`);
      await setDoc(docRef, {
        id: `pta_config_${schoolId}`,
        cashierEmails: updated,
        schoolId
      }, { merge: true });
      
      setCashierEmails(updated);
      setNewCashierEmail('');
      setTeacherAccessNotice({ type: 'success', text: `Granted Finance Cashier privileges to ${emailToSet}.` });
      await writeAuditLog(
        'fee_setup_update', 
        `Granted Cashier privileges to: ${emailToSet}`
      );
    } catch(err) {
      handleFirestoreError(err, 'write', 'settings');
      setTeacherAccessNotice({ type: 'error', text: 'Failed to grant Cashier access. Verify admin permissions.' });
    }
  };

  // 7b. Assign Teacher access on School Financial Statement (to view all PTA Fees & Contributions)
  const handleAssignPtaTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile || !isSuperAdmin) return;
    const emailToAssign = (selectedTeacherToAssign || newAssignedTeacherEmail).trim().toLowerCase();
    if (!emailToAssign) return;

    const schoolId = userProfile.schoolId || 'default_school';
    const nextAssigned = Array.from(new Set([...assignedTeacherEmails.map(x => x.trim().toLowerCase()), emailToAssign]));
    const nextCashiers = grantCashierWithTeacher
      ? Array.from(new Set([...cashierEmails.map(x => x.trim().toLowerCase()), emailToAssign]))
      : cashierEmails;

    try {
      const docRef = doc(db, 'settings', `pta_config_${schoolId}`);
      await setDoc(docRef, {
        id: `pta_config_${schoolId}`,
        assignedTeacherEmails: nextAssigned,
        cashierEmails: nextCashiers,
        schoolId
      }, { merge: true });

      setAssignedTeacherEmails(nextAssigned);
      if (grantCashierWithTeacher) setCashierEmails(nextCashiers);
      setSelectedTeacherToAssign('');
      setNewAssignedTeacherEmail('');
      setGrantCashierWithTeacher(false);
      setTeacherAccessNotice({
        type: 'success',
        text: `Granted ${emailToAssign} access to view all PTA Fees & Contributions on School Financial Statement${grantCashierWithTeacher ? ' (with Finance Cashier permissions)' : ''}.`
      });
      await writeAuditLog(
        'fee_setup_update',
        `Granted School Financial Statement PTA Fees & Contributions access to teacher: ${emailToAssign}${grantCashierWithTeacher ? ' (with Cashier collection access)' : ''}`
      );
    } catch (err) {
      handleFirestoreError(err, 'write', `settings/pta_config_${schoolId}`);
      setTeacherAccessNotice({ type: 'error', text: 'Failed to assign teacher access. Please check permissions.' });
    }
  };

  // 8. Remove Cashier email
  const handleRemoveCashier = (email: string) => {
    setCashierToRemove(email);
  };

  const confirmRemoveCashier = async () => {
    if (!cashierToRemove) return;
    if (!userProfile) return;
    const schoolId = userProfile.schoolId || 'default_school';
    
    const updated = cashierEmails.filter(e => e.toLowerCase() !== cashierToRemove.toLowerCase());
    try {
      const docRef = doc(db, 'settings', `pta_config_${schoolId}`);
      await updateDoc(docRef, { cashierEmails: updated });
      setCashierEmails(updated);
      await writeAuditLog(
        'fee_setup_update', 
        `Revoked Cashier privileges from: ${cashierToRemove}`
      );
      setCashierToRemove(null);
    } catch (err) {
      handleFirestoreError(err, 'write', `settings/pta_config_${schoolId}`);
    }
  };

  const confirmRemoveAssignedTeacher = async () => {
    if (!assignedTeacherToRemove || !userProfile) return;
    const schoolId = userProfile.schoolId || 'default_school';
    const updated = assignedTeacherEmails.filter(e => e.toLowerCase() !== assignedTeacherToRemove.toLowerCase());
    try {
      const docRef = doc(db, 'settings', `pta_config_${schoolId}`);
      await updateDoc(docRef, { assignedTeacherEmails: updated });
      setAssignedTeacherEmails(updated);
      setTeacherAccessNotice({ type: 'success', text: `Removed School Financial Statement access for ${assignedTeacherToRemove}.` });
      await writeAuditLog(
        'fee_setup_update',
        `Revoked School Financial Statement PTA Fees & Contributions access from: ${assignedTeacherToRemove}`
      );
      setAssignedTeacherToRemove(null);
    } catch (err) {
      handleFirestoreError(err, 'write', `settings/pta_config_${schoolId}`);
    }
  };

  // Generate next incremental OR number
  const generateNextOrNumber = () => {
    const currentYear = new Date().getFullYear().toString().slice(-2);
    const prefix = currentYear;

    const sameYearPayments = payments.filter(p => p.orNumber?.startsWith(prefix));
    
    if (sameYearPayments.length === 0) {
      return `${prefix}${(1).toString().padStart(4, '0')}`;
    }
    
    const orNumbers = sameYearPayments
      .map(p => {
        if (!p.orNumber) return 0;
        let numStr = p.orNumber;
        if (numStr.startsWith(prefix)) {
            numStr = numStr.substring(prefix.length);
        } else if (numStr.startsWith('OR-')) {
            numStr = numStr.substring(3);
        }
        const digits = numStr.replace(/\D/g, '');
        const parsed = parseInt(digits, 10);
        return isNaN(parsed) ? 0 : parsed;
      })
      .filter(num => num > 0);
      
    const maxNum = orNumbers.length > 0 ? Math.max(...orNumbers) : 0;
    return `${prefix}${(maxNum + 1).toString().padStart(4, '0')}`;
  };

  // Reserve a unique MAIN Official Receipt number from server data.
  // Scans existing main receipts for the current year prefix and returns the next
  // sequential number, so a stale local snapshot or two concurrent cashier sessions
  // cannot produce two payments under the same O.R. number.
  const reserveUniqueOrNumber = async (paymentRef: any, schoolId: string, proposed: string): Promise<string> => {
    try {
      const snap = await getDocs(query(paymentRef, where('schoolId', '==', schoolId)));
      const prefix = new Date().getFullYear().toString().slice(-2);
      let maxNum = 0;
      snap.docs.forEach(d => {
        const data = d.data() as PTAPayment;
        if (data.coveredBySibling === true) return; // coverage sub-entries share the parent receipt's O.R.
        let numStr = data.orNumber || '';
        if (numStr.startsWith('OR-')) numStr = numStr.substring(3);
        if (!numStr.startsWith(prefix)) return;
        const parsed = parseInt(numStr.substring(prefix.length).replace(/\D/g, ''), 10);
        if (!isNaN(parsed) && parsed > maxNum) maxNum = parsed;
      });
      const proposedDigits = proposed.startsWith(prefix)
        ? parseInt(proposed.substring(prefix.length).replace(/\D/g, ''), 10)
        : NaN;
      // Prefer the proposed number when it already exceeds the server max; otherwise start after the max.
      let candidate = (!isNaN(proposedDigits) && proposedDigits > maxNum) ? proposedDigits : maxNum + 1;
      // Probe each candidate and skip any number already consumed by a MAIN receipt (concurrent retries).
      let guard = 0;
      while (guard < 50) {
        const candidateOr = `${prefix}${String(candidate).padStart(4, '0')}`;
        const probe = await getDocs(
          query(paymentRef, where('schoolId', '==', schoolId), where('orNumber', '==', candidateOr))
        );
        const mainTaken = probe.docs.some(d => (d.data() as PTAPayment).coveredBySibling !== true);
        if (!mainTaken) return candidateOr;
        candidate++;
        guard++;
      }
      return `${prefix}${String(candidate).padStart(4, '0')}`;
    } catch {
      return proposed;
    }
  };

  // Active PTA fee eligibility & remaining balances for a learner
  const getStudentFeeItems = (student: Student) => {
    const activeFees = fees.filter(f => f.status === 'active');
    const hasHigherSibling = getHigherGradeSiblings(student).length > 0;
    return activeFees.map(fee => {
      const record = studentPTALedger[student.id]?.[fee.id];
      const balance = record ? record.balance : fee.amount;
      const paid = record ? record.paid : 0;
      const isPaid = record ? record.status === 'Paid' : balance <= 0;
      const blockedByHigherGradeSibling = fee.allowSiblingCoverage !== false && hasHigherSibling;
      const isCollectible = !isPaid && !blockedByHigherGradeSibling && balance > 0;
      return {
        fee,
        balance,
        paid,
        isPaid,
        blockedByHigherGradeSibling,
        isCollectible
      };
    });
  };

  // 9. Process/Receive PTA Contributions (supports single fee or bundled multi-fee under one O.R.)
  const handleOpenReceivePayment = (student: Student, fee?: PTAFee, selectAllCollectible = false) => {
    if (paymentBusyRef.current) return; // do not open a second form while a receipt is saving

    const feeItems = getStudentFeeItems(student);
    const collectibleItems = feeItems.filter(item => item.isCollectible);

    if (fee) {
      const record = studentPTALedger[student.id]?.[fee.id];
      const maxDue = record ? record.balance : fee.amount;

      // Sibling-Allowed fee: the higher-grade family member pays; lower-grade learners
      // are covered through that payer's receipt and must not open their own collection.
      // Individual-Only (Individual Pay) fees remain payable by every learner directly.
      if (fee.allowSiblingCoverage !== false) {
        const topPayer = getHighestGradeSibling(student);
        if (topPayer && maxDue > 0) {
          alert(`"${fee.name}" is tagged Sibling Allowed, so Grade ${student.gradeLevel} learners are covered by the higher-grade sibling. Record this under ${formatStudentName(topPayer)} (Grade ${topPayer.gradeLevel || 'N/A'}) and use "Allow Sibling Payment Coverage" for the lower-grade members.`);
          return;
        }
      }
    } else if (collectibleItems.length === 0) {
      alert(`All collectible PTA fees for ${formatStudentName(student)} are already settled or covered by a higher-grade sibling.`);
      return;
    }

    const primaryFee = fee || collectibleItems[0].fee;
    const initialAmounts: Record<string, number> = {};
    feeItems.forEach(item => {
      initialAmounts[item.fee.id] = item.balance;
    });

    const initialSelectedIds = selectAllCollectible
      ? collectibleItems.map(item => item.fee.id)
      : [primaryFee.id];

    const initialTotal = initialSelectedIds.reduce((sum, fid) => sum + (initialAmounts[fid] || 0), 0);

    // Auto-generate next O.R. number
    const automaticOr = generateNextOrNumber();
    
    setPaymentTarget({ student, fee: primaryFee });
    setSelectedFeeIds(initialSelectedIds);
    setFeeAmounts(initialAmounts);
    setPayAmount(initialTotal);
    setPayOrNumber(automaticOr);
    setPayRemarks('');
    setPayCoveredBySibling(false);
    setEnableSiblingCoverageCheck(false);
    setSelectedSiblingIds([]);
    setPayDate(new Date().toISOString().split('T')[0]);
    setShowPaymentModal(true);
  };

  // Sanitize a value into a safe Firestore document-id fragment
  const toDocIdFragment = (value: string) => String(value || '').replace(/[^A-Za-z0-9_-]/g, '_');

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentTarget || !userProfile) return;
    // Synchronous lock: a double-click / repeated Enter cannot start a second write
    // before React re-renders, which previously created two entries under one O.R.
    if (paymentBusyRef.current) return;

    const { student } = paymentTarget;
    const activeFees = fees.filter(f => f.status === 'active');
    const selectedFees = activeFees.filter(f => selectedFeeIds.includes(f.id));

    if (selectedFees.length === 0) {
      alert("Please select at least one PTA Fee to record under this receipt.");
      return;
    }

    // Validate amounts per selected fee
    for (const selectedFee of selectedFees) {
      const record = studentPTALedger[student.id]?.[selectedFee.id];
      const maxDue = record ? record.balance : selectedFee.amount;
      const amt = payCoveredBySibling ? 0 : Number(feeAmounts[selectedFee.id] ?? maxDue);

      if (!payCoveredBySibling && (isNaN(amt) || amt <= 0)) {
        alert(`Amount paid for "${selectedFee.name}" must be greater than zero.`);
        return;
      }
      if (!payCoveredBySibling && amt > maxDue) {
        alert(`Amount paid for "${selectedFee.name}" (₱${amt}) exceeds remaining balance (₱${maxDue}).`);
        return;
      }
    }

    // Validate siblings if selected
    if (enableSiblingCoverageCheck && selectedSiblingIds.length > 0) {
      const familySiblings = getSiblingsForStudent(student);
      const invalidSelections = selectedSiblingIds.filter(id => !familySiblings.some(s => s.id === id));
      if (invalidSelections.length > 0) {
        alert("Validation Error: One or more selected learners do not belong to the same family/sibling group.");
        return;
      }
    }

    // Sibling-Allowed fee hard rule: a lower-grade family learner cannot save an
    // individual receipt; the higher-grade member pays and covers the siblings.
    // Individual-Only fees bypass this rule so each learner pays their own.
    const blockedFee = selectedFees.find(f => f.allowSiblingCoverage !== false && !payCoveredBySibling && getHighestGradeSibling(student));
    if (blockedFee) {
      const topPayer = getHighestGradeSibling(student)!;
      alert(`Blocked: "${blockedFee.name}" is Sibling Allowed, so Grade ${student.gradeLevel} learners cannot pay individually. Record this under ${formatStudentName(topPayer)} (Grade ${topPayer.gradeLevel || 'N/A'}) and cover the lower-grade members from that receipt.`);
      return;
    }

    const schoolId = userProfile.schoolId || 'default_school';
    const paymentRef = collection(db, 'pta_payments');
    let finalOrNumber = payOrNumber.trim() || 'N/A';

    try {
      paymentBusyRef.current = true;
      setRecordingPayment(true);

      // ---- Duplicate Official Receipt protection -------------------------------
      // Server-authoritative collision check: a paid MAIN receipt must never reuse an
      // O.R. number, and a waived record for the same learner + fee must not repeat.
      // On collision (stale local counter, concurrent cashier, retry) we reserve the
      // next free number directly from server data instead of writing a duplicate row.
      if (finalOrNumber !== 'N/A') {
        const existingSnap = await getDocs(
          query(
            paymentRef,
            where('schoolId', '==', schoolId),
            where('orNumber', '==', finalOrNumber)
          )
        );
        const existingMain = existingSnap.docs.find(d => (d.data() as PTAPayment).coveredBySibling !== true);
        const existingWaived = existingSnap.docs.find(d => {
          const data = d.data() as PTAPayment;
          return data.coveredBySibling === true && data.studentId === student.id && selectedFeeIds.includes(data.feeId);
        });

        if (existingMain || existingWaived) {
          finalOrNumber = await reserveUniqueOrNumber(paymentRef, schoolId, finalOrNumber);
          setPayOrNumber(finalOrNumber);
        }
      }
      // ---------------------------------------------------------------------------

      const siblingObjects = (enableSiblingCoverageCheck && selectedSiblingIds.length > 0)
        ? selectedSiblingIds.map(sid => {
            const sib = siblingPool.find(st => st.id === sid) || studentsList.find(st => st.id === sid);
            return {
              id: sid,
              name: sib ? formatStudentName(sib) : 'Unknown Sibling',
              lrn: sib?.lrn || 'N/A',
              sectionName: sib?.sectionName || '',
              gradeLevel: sib?.gradeLevel || 0
            };
          })
        : undefined;

      const createdAtIso = new Date().toISOString();
      const writes: { id: string; payload: Omit<PTAPayment, 'id'>; isMain: boolean }[] = [];
      const createdMainPayments: PTAPayment[] = [];
      let totalReceiptAmount = 0;

      for (const fee of selectedFees) {
        const record = studentPTALedger[student.id]?.[fee.id];
        const maxDue = record ? record.balance : fee.amount;
        const feePaidAmount = payCoveredBySibling ? 0 : Number(feeAmounts[fee.id] ?? maxDue);
        totalReceiptAmount += feePaidAmount;

        const feeCanCoverSiblings = fee.allowSiblingCoverage !== false;
        const coveredSiblingsForFee = feeCanCoverSiblings && siblingObjects && siblingObjects.length > 0
          ? siblingObjects.filter(sibObj => {
              const existingSibPayments = payments.filter(p => p.studentId === sibObj.id && p.feeId === fee.id);
              const sibPaidSum = existingSibPayments.reduce((s, p) => s + p.amountPaid, 0);
              const sibAlreadyCovered = existingSibPayments.some(p => p.coveredBySibling) || sibPaidSum >= fee.amount;
              return !sibAlreadyCovered;
            })
          : undefined;

        const newPayment: Omit<PTAPayment, 'id'> = {
          studentId: student.id,
          studentName: formatStudentName(student),
          lrn: student.lrn || 'N/A',
          sectionId: student.sectionId || '',
          sectionName: student.sectionName || '',
          gradeLevel: student.gradeLevel || 0,
          feeId: fee.id,
          feeName: fee.name,
          amountPaid: feePaidAmount,
          paymentDate: payDate,
          orNumber: finalOrNumber,
          collectorName: payCollector.trim(),
          collectorEmail: userProfile.email,
          schoolYear: fee.schoolYear,
          remarks: payRemarks.trim(),
          coveredBySibling: payCoveredBySibling,
          schoolId,
          createdAt: createdAtIso
        };

        if (coveredSiblingsForFee && coveredSiblingsForFee.length > 0) {
          newPayment.coveredSiblings = coveredSiblingsForFee;
        }

        // Deterministic, idempotent document id for the MAIN receipt per fee:
        // all selected fees in one receipt share the same finalOrNumber while remaining
        // distinct per feeId so Learner Financial Transparency Ledger populates every fee column.
        const mainDocId = `pta_main_${toDocIdFragment(schoolId)}_${toDocIdFragment(finalOrNumber)}_${toDocIdFragment(student.id)}_${toDocIdFragment(fee.id)}`;
        writes.push({ id: mainDocId, payload: newPayment, isMain: true });
        createdMainPayments.push({ id: mainDocId, ...newPayment } as PTAPayment);

        // Save 0-amount sibling coverages for each eligible sibling on Sibling-Allowed fees
        if (feeCanCoverSiblings && enableSiblingCoverageCheck && coveredSiblingsForFee && coveredSiblingsForFee.length > 0) {
          for (const sibObj of coveredSiblingsForFee) {
            const sib = siblingPool.find(st => st.id === sibObj.id) || studentsList.find(st => st.id === sibObj.id);
            if (sib) {
              const siblingPayment: Omit<PTAPayment, 'id'> = {
                studentId: sib.id,
                studentName: formatStudentName(sib),
                lrn: sib.lrn || 'N/A',
                sectionId: sib.sectionId || '',
                sectionName: sib.sectionName || '',
                gradeLevel: sib.gradeLevel || 0,
                feeId: fee.id,
                feeName: fee.name,
                amountPaid: 0,
                paymentDate: payDate,
                orNumber: finalOrNumber,
                collectorName: payCollector.trim(),
                collectorEmail: userProfile.email,
                schoolYear: fee.schoolYear,
                remarks: `Waived/Covered by Sibling Payment of "${formatStudentName(student)}" (O.R. #${finalOrNumber})`,
                coveredBySibling: true,
                coveredBySiblingPayeeId: student.id,
                coveredBySiblingPayeeName: formatStudentName(student),
                schoolId,
                createdAt: createdAtIso
              };
              const sibDocId = `pta_sib_${toDocIdFragment(schoolId)}_${toDocIdFragment(finalOrNumber)}_${toDocIdFragment(sib.id)}_${toDocIdFragment(fee.id)}`;
              writes.push({ id: sibDocId, payload: siblingPayment, isMain: false });
            }
          }
        }
      }

      // Atomic commit of all fee entries & sibling waivers in this single Official Receipt
      for (let i = 0; i < writes.length; i += 450) {
        const batch = writeBatch(db);
        const chunk = writes.slice(i, i + 450);
        chunk.forEach(item => {
          batch.set(doc(db, 'pta_payments', item.id), item.payload);
        });
        await batch.commit();
      }

      // Auto-trigger unified Official Contribution Receipt showing all fee items under this O.R.
      setReceiptBundlePayments(createdMainPayments);
      setShowReceipt(createdMainPayments[0]);

      const primaryPayment = createdMainPayments[0];
      const feeSummaryText = selectedFees
        .map(f => {
          const amt = payCoveredBySibling ? 0 : Number(feeAmounts[f.id] ?? f.amount);
          return `${f.name} (₱${amt})`;
        })
        .join(', ');

      let logDetails = '';
      if (payCoveredBySibling) {
        logDetails = `PTA Sibling Exemption recorded for student "${primaryPayment.studentName}" (LRN: ${primaryPayment.lrn}) for ${feeSummaryText} (SY: ${primaryPayment.schoolYear}). OR-No: ${finalOrNumber}, Logged by ${primaryPayment.collectorName}`;
      } else {
        logDetails = `PTA Collection recorded: Received ₱${totalReceiptAmount} from student "${primaryPayment.studentName}" (LRN: ${primaryPayment.lrn}) for ${feeSummaryText} (SY: ${primaryPayment.schoolYear}). OR-No: ${finalOrNumber}, Collected by ${primaryPayment.collectorName}`;
        if (siblingObjects && siblingObjects.length > 0) {
          const namesStr = siblingObjects.map(s => s.name).join(', ');
          logDetails += ` [Covered ${siblingObjects.length} sibling(s): ${namesStr}]`;
        }
      }

      await writeAuditLog('payment_record', logDetails);

      setShowPaymentModal(false);
      setPaymentTarget(null);
    } catch(err) {
      handleFirestoreError(err, 'create', 'pta_payments');
    } finally {
      paymentBusyRef.current = false;
      setRecordingPayment(false);
    }
  };

  const [voidConfirmPayment, setVoidConfirmPayment] = useState<PTAPayment | null>(null);

  // Helper to extract OR-No and match payments
  const getPaymentsForLog = (details: string) => {
    const match = details.match(/OR-No:\s*([^\s,]+)/);
    if (!match) return [];
    const orNum = match[1].trim();
    if (!orNum || orNum === 'N/A') return [];
    return payments.filter(p => p.orNumber === orNum);
  };

  // Audit log full-text search: action type, details, performer name/email, and timestamp
  const filteredAuditLogs = useMemo(() => {
    const q = auditSearchQuery.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(log => {
      const haystack = [
        log.actionType || '',
        (log.actionType || '').replace(/_/g, ' '),
        log.details || '',
        log.performedByName || '',
        log.performedByEmail || '',
        new Date(log.timestamp).toLocaleString()
      ].join(' ').toLowerCase();
      return haystack.includes(q);
    });
  }, [auditLogs, auditSearchQuery]);

  const handleVoidPaymentsFromAudit = (associatedPayments: PTAPayment[], log: PTAAuditLog) => {
    if (!isSuperAdmin) {
      alert("Only system administrators or school finance managers are authorized to void payment transactions.");
      return;
    }
    const mainPayment = associatedPayments.find(p => !p.coveredBySibling) || associatedPayments[0];
    if (mainPayment) {
      setVoidConfirmPayment(mainPayment);
    }
  };

  // 10. Undo/Void recorded payment
  const handleVoidPayment = (paymentItem: PTAPayment) => {
    if (!isSuperAdmin) {
      alert("Only system administrators or school finance managers are authorized to void payment transactions.");
      return;
    }
    setVoidConfirmPayment(paymentItem);
  };

  const executeVoidPayment = async () => {
    if (!voidConfirmPayment) return;
    try {
      // Find all payments sharing the same OR number
      const related = payments.filter(p => p.orNumber === voidConfirmPayment.orNumber);
      
      const batches = [];
      let currentBatch = writeBatch(db);
      let count = 0;
      
      related.forEach((p) => {
        currentBatch.delete(doc(db, 'pta_payments', p.id));
        count++;
        if (count === 500) {
          batches.push(currentBatch.commit());
          currentBatch = writeBatch(db);
          count = 0;
        }
      });
      if (count > 0) batches.push(currentBatch.commit());
      await Promise.all(batches);

      const targetNames = related.map(p => p.studentName).join(', ');
      await writeAuditLog(
        'payment_void', 
        `VOIDED PTA Payment log: Removed receipt and coverage for [${targetNames}] tracking total ₱${related.reduce((sum, p) => sum + p.amountPaid, 0)} under OR-${voidConfirmPayment.orNumber}`
      );
      setVoidConfirmPayment(null);
      setShowReceipt(null);
      setReceiptBundlePayments(null);
    } catch (err) {
      handleFirestoreError(err, 'delete', `pta_payments`);
    } finally {
      setVoidConfirmPayment(null);
    }
  };

  // Sibling Coverage Deletion & Manual Tagging Helpers
  const applyLocalSiblingAdd = (learnerAId: string, learnerBId: string) => {
    const updater = (list: Student[]) =>
      list.map(st => {
        if (st.id === learnerAId) {
          return {
            ...st,
            siblingIds: Array.from(new Set([...(st.siblingIds || []), learnerBId])),
            excludedSiblingIds: (st.excludedSiblingIds || []).filter(id => id !== learnerBId)
          };
        }
        if (st.id === learnerBId) {
          return {
            ...st,
            siblingIds: Array.from(new Set([...(st.siblingIds || []), learnerAId])),
            excludedSiblingIds: (st.excludedSiblingIds || []).filter(id => id !== learnerAId)
          };
        }
        return st;
      });
    setStudentsList(updater);
    setDirectoryStudents(updater);
    setReportStudentDirectory(updater);
  };

  const applyLocalSiblingRemoval = (ownerId: string, siblingId: string) => {
    const updater = (list: Student[]) =>
      list.map(st => {
        if (st.id === ownerId) {
          return {
            ...st,
            siblingIds: (st.siblingIds || []).filter(id => id !== siblingId),
            excludedSiblingIds: Array.from(new Set([...(st.excludedSiblingIds || []), siblingId]))
          };
        }
        if (st.id === siblingId) {
          return {
            ...st,
            siblingIds: (st.siblingIds || []).filter(id => id !== ownerId),
            excludedSiblingIds: Array.from(new Set([...(st.excludedSiblingIds || []), ownerId]))
          };
        }
        return st;
      });
    setStudentsList(updater);
    setDirectoryStudents(updater);
    setReportStudentDirectory(updater);
  };

  const resolveStudentPath = (student: Student | null | undefined, studentId: string): string | null => {
    const scoped = student as ScopedStudent | null | undefined;
    if (scoped?.refPath) return scoped.refPath;
    if (student?.sectionId && studentId) return `sections/${student.sectionId}/students/${studentId}`;
    const poolHit = siblingPool.find(s => s.id === studentId);
    if (poolHit?.refPath) return poolHit.refPath;
    if (poolHit?.sectionId) return `sections/${poolHit.sectionId}/students/${studentId}`;
    return null;
  };

  const handleAddManualSiblingTag = async () => {
    if (!canManageSiblingCoverage) return;
    setManualTagStatus(null);
    if (!manualTagPrimaryStudent || !manualTagSecondaryStudent) {
      setManualTagStatus({ type: 'error', text: 'Please select both learners before adding a sibling tag.' });
      return;
    }
    if (manualTagPrimaryStudent.id === manualTagSecondaryStudent.id) {
      setManualTagStatus({ type: 'error', text: 'You cannot tag a learner as their own sibling.' });
      return;
    }
    const alreadyTagged =
      (manualTagPrimaryStudent.siblingIds || []).includes(manualTagSecondaryStudent.id) ||
      (manualTagSecondaryStudent.siblingIds || []).includes(manualTagPrimaryStudent.id);
    if (alreadyTagged) {
      setManualTagStatus({ type: 'error', text: 'These two learners are already manually tagged as siblings.' });
      return;
    }

    const pathA = resolveStudentPath(manualTagPrimaryStudent, manualTagPrimaryStudent.id);
    const pathB = resolveStudentPath(manualTagSecondaryStudent, manualTagSecondaryStudent.id);
    if (!pathA || !pathB) {
      setManualTagStatus({ type: 'error', text: 'Unable to resolve Firestore record paths for one or both learners.' });
      return;
    }

    setSavingManualSiblingTag(true);
    try {
      await updateDoc(doc(db, pathA), {
        siblingIds: arrayUnion(manualTagSecondaryStudent.id),
        excludedSiblingIds: arrayRemove(manualTagSecondaryStudent.id)
      });
      await updateDoc(doc(db, pathB), {
        siblingIds: arrayUnion(manualTagPrimaryStudent.id),
        excludedSiblingIds: arrayRemove(manualTagPrimaryStudent.id)
      });

      applyLocalSiblingAdd(manualTagPrimaryStudent.id, manualTagSecondaryStudent.id);
      setManualTagPrimaryStudent(prev =>
        prev
          ? {
              ...prev,
              siblingIds: Array.from(new Set([...(prev.siblingIds || []), manualTagSecondaryStudent.id])),
              excludedSiblingIds: (prev.excludedSiblingIds || []).filter(id => id !== manualTagSecondaryStudent.id)
            }
          : prev
      );

      await writeAuditLog(
        'system_action',
        `Manually tagged Sibling Coverage pair: "${formatStudentName(manualTagPrimaryStudent)}" (Grade ${manualTagPrimaryStudent.gradeLevel || 'N/A'}) <-> "${formatStudentName(manualTagSecondaryStudent)}" (Grade ${manualTagSecondaryStudent.gradeLevel || 'N/A'}).`
      );

      setManualTagStatus({
        type: 'success',
        text: `Manually tagged "${formatStudentName(manualTagPrimaryStudent)}" and "${formatStudentName(manualTagSecondaryStudent)}" as siblings.`
      });
      setManualTagSecondaryStudent(null);
      setManualTagSecondaryQuery('');
    } catch (err) {
      handleFirestoreError(err, 'update', 'sections/students');
      setManualTagStatus({ type: 'error', text: 'Could not save manual sibling tag. Check permissions and try again.' });
    } finally {
      setSavingManualSiblingTag(false);
    }
  };

  const removeSiblingLinkInFirestore = async (owner: Student, siblingId: string, sibling?: Student | null) => {
    const ownerPath = resolveStudentPath(owner, owner.id);
    if (ownerPath) {
      await updateDoc(doc(db, ownerPath), {
        siblingIds: arrayRemove(siblingId),
        excludedSiblingIds: arrayUnion(siblingId)
      });
    }
    const sibPath = resolveStudentPath(sibling, siblingId);
    if (sibPath) {
      try {
        await updateDoc(doc(db, sibPath), {
          siblingIds: arrayRemove(owner.id),
          excludedSiblingIds: arrayUnion(owner.id)
        });
      } catch (err) {
        console.warn('Reciprocal sibling unlink update skipped or inaccessible:', err);
      }
    }
    applyLocalSiblingRemoval(owner.id, siblingId);
  };

  const removeWaiverPaymentRecord = async (waiver: PTAPayment) => {
    await deleteDoc(doc(db, 'pta_payments', waiver.id));
    const parentReceipts = payments.filter(
      p => !p.coveredBySibling &&
        p.orNumber === waiver.orNumber &&
        p.feeId === waiver.feeId &&
        p.coveredSiblings?.some(cs => cs.id === waiver.studentId)
    );
    for (const parent of parentReceipts) {
      const updatedCovered = (parent.coveredSiblings || []).filter(cs => cs.id !== waiver.studentId);
      await updateDoc(doc(db, 'pta_payments', parent.id), {
        coveredSiblings: updatedCovered
      });
    }
  };

  const openDeleteSiblingTagModal = (owner: Student, sibling: Student | null, siblingId: string, reasons?: string[], isBrokenId = false) => {
    const sibLabel = sibling ? formatStudentName(sibling) : `Unresolved ID (${String(siblingId).slice(0, 10)})`;
    const computedReasons = reasons && reasons.length > 0
      ? reasons
      : sibling
        ? getSiblingMatchDetails(owner, sibling).reasons
        : ['Manual Tag (Record Missing)'];
    const relatedWaivers = getRelatedWaiverPayments(owner.id, siblingId);
    setRemoveWaiversOnDelete(relatedWaivers.length > 0);
    setSiblingTagToDelete({
      owner,
      sibling,
      siblingId,
      siblingLabel: sibLabel,
      reasons: computedReasons,
      isBrokenId,
      relatedWaivers
    });
  };

  const executeDeleteSiblingTag = async () => {
    if (!siblingTagToDelete) return;
    setDeletingSiblingTag(true);
    try {
      const { owner, sibling, siblingId, siblingLabel, relatedWaivers } = siblingTagToDelete;
      await removeSiblingLinkInFirestore(owner, siblingId, sibling);
      let clearedWaivers = 0;
      if (removeWaiversOnDelete && relatedWaivers.length > 0 && (canCollectPayments || isSuperAdmin)) {
        for (const waiver of relatedWaivers) {
          await removeWaiverPaymentRecord(waiver);
          clearedWaivers++;
        }
      }
      await writeAuditLog(
        'system_action',
        `Deleted Sibling Coverage tag between "${formatStudentName(owner)}" and "${siblingLabel}"${clearedWaivers > 0 ? ` (and removed ${clearedWaivers} sibling waiver receipt record(s))` : ''}.`
      );
      setSiblingTagToDelete(null);
    } catch (err) {
      handleFirestoreError(err, 'update', 'sections/students');
    } finally {
      setDeletingSiblingTag(false);
    }
  };

  const executeDeleteAllTagsForStudent = async () => {
    if (!siblingBulkDeleteTarget) return;
    setDeletingSiblingTag(true);
    try {
      const { owner, tags } = siblingBulkDeleteTarget;
      for (const t of tags) {
        await removeSiblingLinkInFirestore(owner, t.siblingId, t.sibling);
        if (t.relatedWaivers.length > 0 && (canCollectPayments || isSuperAdmin)) {
          for (const waiver of t.relatedWaivers) {
            await removeWaiverPaymentRecord(waiver);
          }
        }
      }
      await writeAuditLog(
        'system_action',
        `Deleted ALL (${tags.length}) Sibling Coverage tags for "${formatStudentName(owner)}".`
      );
      setSiblingBulkDeleteTarget(null);
    } catch (err) {
      handleFirestoreError(err, 'update', 'sections/students');
    } finally {
      setDeletingSiblingTag(false);
    }
  };

  const executeDeleteWaiverPayment = async () => {
    if (!waiverPaymentToDelete) return;
    setDeletingSiblingTag(true);
    try {
      const waiver = waiverPaymentToDelete;
      await removeWaiverPaymentRecord(waiver);
      await writeAuditLog(
        'payment_void',
        `Removed Sibling Coverage PTA waiver for "${waiver.studentName}" on "${waiver.feeName}" (OR-${waiver.orNumber}).`
      );
      setWaiverPaymentToDelete(null);
    } catch (err) {
      handleFirestoreError(err, 'delete', 'pta_payments');
    } finally {
      setDeletingSiblingTag(false);
    }
  };

  // All Sibling Coverage rows in authorized scope for the Sibling Coverage management page
  const siblingCoverageBaseStudents = useMemo(() => {
    const sourcePool = hasSchoolWidePtaAccess && !initialSelectedSection
      ? siblingPool
      : studentsList;
    const map = new Map<string, ScopedStudent>();
    sourcePool.forEach(st => {
      if (!st?.id) return;
      if (!hasSchoolWidePtaAccess) {
        const studentSec = sections.find(s => s.id === st.sectionId);
        const isActiveAdviser = studentSec?.adviserEmail?.toLowerCase() === userProfile?.email?.toLowerCase();
        if (!isActiveAdviser) return;
      }
      if (initialSelectedSection && st.sectionId !== initialSelectedSection.id) return;
      map.set(st.id, st as ScopedStudent);
    });
    return [...map.values()];
  }, [siblingPool, studentsList, hasSchoolWidePtaAccess, initialSelectedSection, sections, userProfile]);

  const siblingCoverageRows = useMemo(() => {
    const rows: {
      student: Student;
      tags: SiblingTagDeleteTarget[];
    }[] = [];

    siblingCoverageBaseStudents.forEach(student => {
      if (siblingSectionFilter !== 'all' && student.sectionId !== siblingSectionFilter) return;
      if (siblingGradeFilter !== 'all' && String(student.gradeLevel || '') !== siblingGradeFilter) return;

      const resolved = getAllSiblingsForStudent(student);
      const excludedSet = new Set(student.excludedSiblingIds || []);
      const resolvedIds = new Set(resolved.map(r => r.id));

      const tags: SiblingTagDeleteTarget[] = resolved.map(sib => {
        const details = getSiblingMatchDetails(student, sib);
        return {
          owner: student,
          sibling: sib,
          siblingId: sib.id,
          siblingLabel: formatStudentName(sib),
          reasons: details.reasons.length > 0 ? details.reasons : ['Manual Tag'],
          isBrokenId: false,
          relatedWaivers: getRelatedWaiverPayments(student.id, sib.id)
        };
      });

      // Also include any broken/stale IDs in siblingIds that don't resolve to an active directory student
      (student.siblingIds || []).forEach(rawId => {
        if (!rawId || rawId === student.id || resolvedIds.has(rawId) || excludedSet.has(rawId)) return;
        tags.push({
          owner: student,
          sibling: null,
          siblingId: rawId,
          siblingLabel: `Unresolved Learner ID (${String(rawId).slice(0, 12)})`,
          reasons: ['Manual Tag (Missing Record)'],
          isBrokenId: true,
          relatedWaivers: getRelatedWaiverPayments(student.id, rawId)
        });
      });

      if (tags.length === 0) return;

      const filteredTags = tags.filter(t => {
        if (siblingSourceFilter === 'manual') return t.reasons.some(r => r.startsWith('Manual'));
        if (siblingSourceFilter === 'waiver') return t.relatedWaivers.length > 0;
        if (siblingSourceFilter === 'broken') return Boolean(t.isBrokenId);
        return true;
      });

      if (filteredTags.length === 0) return;

      const q = siblingSearchQuery.trim().toLowerCase();
      if (q) {
        const ownerHaystack = `${formatStudentName(student)} ${student.lrn || ''} ${student.sectionName || ''} ${student.contactNumber || ''} ${student.address || ''}`.toLowerCase();
        const tagMatches = filteredTags.some(t =>
          `${t.siblingLabel} ${t.sibling?.lrn || ''} ${t.sibling?.sectionName || ''} ${t.sibling?.contactNumber || ''} ${t.sibling?.address || ''} ${t.reasons.join(' ')}`.toLowerCase().includes(q)
        );
        if (!ownerHaystack.includes(q) && !tagMatches) return;
      }

      rows.push({ student, tags: filteredTags });
    });

    return rows.sort((a, b) => formatStudentName(a.student).localeCompare(formatStudentName(b.student)));
  }, [siblingCoverageBaseStudents, siblingPool, payments, siblingSectionFilter, siblingGradeFilter, siblingSourceFilter, siblingSearchQuery]);

  const siblingCoverageWaiverRecords = useMemo(() => {
    const scopeIds = new Set(siblingCoverageBaseStudents.map(s => s.id));
    return payments.filter(p => {
      if (p.coveredBySibling !== true) return false;
      if (initialSelectedSection && p.sectionId !== initialSelectedSection.id && !scopeIds.has(p.studentId)) return false;
      if (!hasSchoolWidePtaAccess && !scopeIds.has(p.studentId) && !(p.coveredBySiblingPayeeId && scopeIds.has(p.coveredBySiblingPayeeId))) return false;
      const q = siblingSearchQuery.trim().toLowerCase();
      if (!q) return true;
      return `${p.studentName} ${p.coveredBySiblingPayeeName || ''} ${p.feeName} ${p.orNumber}`.toLowerCase().includes(q);
    });
  }, [payments, siblingCoverageBaseStudents, initialSelectedSection, hasSchoolWidePtaAccess, siblingSearchQuery]);

  const totalSiblingTagsCount = useMemo(() => {
    return siblingCoverageRows.reduce((sum, r) => sum + r.tags.length, 0);
  }, [siblingCoverageRows]);

  // 11. Reports & Financial Insights formulas
  // Active selected year filter inside reports (fallback to activeSY)
  const [repSchoolYear, setRepSchoolYear] = useState(activeSchoolYear);
  const [repGradeLevel, setRepGradeLevel] = useState('all');
  const [repSectionId, setRepSectionId] = useState('all');
  const [repFeeId, setRepFeeId] = useState('all');
  const [repLearnerId, setRepLearnerId] = useState('');
  const [repReportType, setRepReportType] = useState<'individual' | 'section' | 'school'>('individual');
  const [showFinancialPrintPreview, setShowFinancialPrintPreview] = useState(false);

  useEffect(() => {
    if (!showFinancialPrintPreview) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowFinancialPrintPreview(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showFinancialPrintPreview]);

  // Advisers are locked to their own section(s); default the section filter there
  // instead of exposing an "All Sections" view of other classes.
  useEffect(() => {
    if (hasSchoolWidePtaAccess) return;
    if (reportVisibleSections.length === 0) return;
    if (!reportVisibleSections.some(s => s.id === repSectionId)) {
      setRepSectionId(reportVisibleSections[0].id);
    }
  }, [hasSchoolWidePtaAccess, reportVisibleSections, repSectionId]);

  // Report dataset is independent of the collection-list search box.
  const reportFees = useMemo(() => fees.filter(f => f.schoolYear === repSchoolYear && (repFeeId === 'all' || f.id === repFeeId)), [fees, repSchoolYear, repFeeId]);
  const reportStudents = useMemo(() => (reportStudentDirectory.length ? reportStudentDirectory : studentsList).filter(st => {
    if (st.status === 'Dropped Out' || st.status === 'Transferred Out') return false;
    if (repGradeLevel !== 'all' && String(st.gradeLevel) !== repGradeLevel) return false;
    if (repSectionId !== 'all' && st.sectionId !== repSectionId) return false;
    if (!hasSchoolWidePtaAccess) {
      if (!reportVisibleSections.some(x => x.id === st.sectionId)) return false;
    }
    return true;
  }).sort(
    (a, b) =>
      compareGradeLevels(a.gradeLevel, b.gradeLevel) ||
      String(a.sectionName || '').localeCompare(String(b.sectionName || '')) ||
      formatStudentName(a).localeCompare(formatStudentName(b))
  ), [reportStudentDirectory, studentsList, repGradeLevel, repSectionId, hasSchoolWidePtaAccess, reportVisibleSections]);
  const reportLedger = useMemo(() => reportStudents.map(student => {
    const rows = reportFees.map(fee => {
      const history = payments.filter(p => p.studentId === student.id && p.feeId === fee.id && p.schoolYear === repSchoolYear).sort((a, b) => String(a.paymentDate || '').localeCompare(String(b.paymentDate || '')));
      const recordedCoverage = history.some(p => p.coveredBySibling);
      // Sibling Allowed fees are paid by the highest-grade sibling; lower-grade
      // siblings carry no required balance in Financial Reports even before a
      // waiver record is entered. Individual Pay fees remain self-pay for everyone.
      const siblingAllowed = fee.allowSiblingCoverage !== false;
      const hasHigherGradePayer = getHigherGradeSiblings(student).length > 0;
      const covered = recordedCoverage || (siblingAllowed && hasHigherGradePayer);
      const required = covered ? 0 : Number(fee.amount || 0);
      const paid = history.reduce((sum, p) => sum + Number(p.amountPaid || 0), 0);
      return { fee, history, required, paid, balance: Math.max(0, required - paid), covered };
    });
    const required = rows.reduce((sum, r) => sum + r.required, 0);
    const paid = rows.reduce((sum, r) => sum + r.paid, 0);
    const balance = rows.reduce((sum, r) => sum + r.balance, 0);
    return { student, rows, required, paid, balance, status: balance <= 0 ? 'Fully Paid' : paid > 0 ? 'Partial Payment' : 'Unpaid' };
  }), [reportStudents, reportFees, payments, repSchoolYear, siblingPool]);
  const reportSectionRows = useMemo(() => reportVisibleSections.filter(sec => (repSectionId === 'all' || sec.id === repSectionId) && (repGradeLevel === 'all' || String(sec.gradeLevel) === repGradeLevel)).map(sec => {
    const learners = reportLedger.filter(row => row.student.sectionId === sec.id);
    const fullyPaid = learners.filter(row => row.status === 'Fully Paid').length;
    const partial = learners.filter(row => row.status === 'Partial Payment').length;
    const unpaid = learners.filter(row => row.status === 'Unpaid').length;
    const expected = learners.reduce((sum, row) => sum + row.required, 0);
    const collected = learners.reduce((sum, row) => sum + row.paid, 0);
    const outstanding = learners.reduce((sum, row) => sum + row.balance, 0);
    return { sec, learners: learners.length, fullyPaid, partial, unpaid, expected, collected, outstanding, percentage: expected > 0 ? collected / expected * 100 : 0 };
  }).filter(row => hasSchoolWidePtaAccess || row.learners > 0), [reportVisibleSections, reportLedger, repSectionId, repGradeLevel, hasSchoolWidePtaAccess]);
  // Detailed PTA fee breakdown for every section and every configured contribution item.
  const reportSectionFeeRows = useMemo(() => reportSectionRows.flatMap(sectionRow => reportFees.map(fee => {
    const learners = reportLedger.filter(row => row.student.sectionId === sectionRow.sec.id);
    const feeRows = learners.map(learner => learner.rows.find(row => row.fee.id === fee.id)).filter(Boolean) as NonNullable<(typeof reportLedger)[number]['rows'][number]>[];
    const expected = feeRows.reduce((sum, row) => sum + row.required, 0);
    const collected = feeRows.reduce((sum, row) => sum + row.paid, 0);
    const outstanding = feeRows.reduce((sum, row) => sum + row.balance, 0);
    return { sec: sectionRow.sec, fee, learners: learners.length, expected, collected, outstanding, percentage: expected > 0 ? collected / expected * 100 : 0 };
  })), [reportSectionRows, reportFees, reportLedger]);

  const reportTotals = useMemo(() => {
    const expected = reportLedger.reduce((sum, row) => sum + row.required, 0);
    const collected = reportLedger.reduce((sum, row) => sum + row.paid, 0);
    return { learners: reportLedger.length, fullyPaid: reportLedger.filter(row => row.status === 'Fully Paid').length, partial: reportLedger.filter(row => row.status === 'Partial Payment').length, unpaid: reportLedger.filter(row => row.status === 'Unpaid').length, expected, collected, outstanding: reportLedger.reduce((sum, row) => sum + row.balance, 0), percentage: expected > 0 ? collected / expected * 100 : 0 };
  }, [reportLedger]);
  const reportMoney = (value: number) => `PHP ${Number(value || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const reportTitle = repReportType === 'individual' ? 'Individual Learner Financial Standing' : repReportType === 'section' ? 'Per-Section Financial Standing' : 'School-Wide PTA Financial Summary';

  const buildReportRows = () => {
    if (repReportType === 'individual') {
      const learner = reportLedger.find(row => row.student.id === repLearnerId) || reportLedger[0];
      if (!learner) return [['No learner records found for the selected filters.']];
      const result: any[][] = [['Learner', formatStudentName(learner.student)], ['LRN', learner.student.lrn || 'N/A'], ['Grade / Section', `Grade ${learner.student.gradeLevel || 'N/A'} - ${learner.student.sectionName || 'N/A'}`], ['School Year', repSchoolYear], ['Total Required Contributions', learner.required], ['Total Amount Paid', learner.paid], ['Outstanding Balance', learner.balance], ['Payment Status', learner.status], [], ['Contribution Program', 'Required', 'Paid', 'Balance', 'Payment Date', 'OR Number']];
      learner.rows.forEach(r => { if (r.history.length) r.history.forEach(pay => result.push([r.fee.name, r.required, pay.amountPaid, r.balance, pay.paymentDate || '', pay.orNumber || 'N/A'])); else result.push([r.fee.name, r.required, 0, r.balance, r.covered ? 'Covered by higher-grade sibling' : '', r.covered ? 'Sibling Coverage' : '']); });
      return result;
    }
    if (repReportType === 'section') return [
      ['SECTION SUMMARY'], ['Grade / Section', 'Learners', 'Fully Paid', 'Partial', 'Unpaid', 'Expected PTA Fees', 'PTA Fees Collected', 'Outstanding PTA Fees', 'Collection %'],
      ...reportSectionRows.map(r => [`Grade ${r.sec.gradeLevel} - ${r.sec.name}`, r.learners, r.fullyPaid, r.partial, r.unpaid, r.expected, r.collected, r.outstanding, Number(r.percentage.toFixed(2))]),
      [], ['PTA FEES BREAKDOWN PER SECTION'],
      ['Grade / Section', 'Learners', ...reportFees.map(fee => `${fee.name} (Collected / Expected)`), 'Total Collected', 'Total Expected', 'Outstanding', 'Collection %'],
      ...reportSectionRows.map(sectionRow => {
        const feeCells = reportFees.map(fee => {
          const feeRow = reportSectionFeeRows.find(row => row.sec.id === sectionRow.sec.id && row.fee.id === fee.id);
          return feeRow ? `${feeRow.collected} / ${feeRow.expected}` : '0 / 0';
        });
        return [`Grade ${sectionRow.sec.gradeLevel} - ${sectionRow.sec.name}`, sectionRow.learners, ...feeCells, sectionRow.collected, sectionRow.expected, sectionRow.outstanding, Number(sectionRow.percentage.toFixed(2))];
      })
    ];
    return [['School Year', repSchoolYear], ['Contribution Program', repFeeId === 'all' ? 'All Programs' : reportFees[0]?.name || 'Selected Program'], ['Total Learners', reportTotals.learners], ['Fully Paid', reportTotals.fullyPaid], ['Partially Paid', reportTotals.partial], ['Unpaid', reportTotals.unpaid], ['Expected Contributions', reportTotals.expected], ['Total Collections', reportTotals.collected], ['Outstanding Balances', reportTotals.outstanding], ['Collection Percentage', Number(reportTotals.percentage.toFixed(2))]];
  };

  const handleExportFinancialExcel = () => {
    const wb = XLSX.utils.book_new();
    const rows = buildReportRows();
    const sheetRows = [['PTA FEES & CONTRIBUTIONS'], [reportTitle], [`School Year: ${repSchoolYear}`], [`Generated: ${new Date().toLocaleString()}`], ['PTA contributions are voluntary. This report is for financial transparency.'], [], ...rows];
    const ws = XLSX.utils.aoa_to_sheet(sheetRows);
    const columnCount = Math.max(1, ...sheetRows.map(row => row.length));
    const thinBorder = {
      top: { style: 'thin', color: { rgb: '9CA3AF' } },
      bottom: { style: 'thin', color: { rgb: '9CA3AF' } },
      left: { style: 'thin', color: { rgb: '9CA3AF' } },
      right: { style: 'thin', color: { rgb: '9CA3AF' } },
    };
    const applyRowStyle = (rowIndex: number, style: any, startColumn = 0, endColumn = columnCount - 1) => {
      for (let column = startColumn; column <= endColumn; column += 1) {
        const address = XLSX.utils.encode_cell({ r: rowIndex, c: column });
        if (!ws[address]) ws[address] = { t: 's', v: '' };
        ws[address].s = { ...(ws[address].s || {}), ...style };
      }
    };
    const tableCellStyle = { border: thinBorder, alignment: { vertical: 'center', wrapText: true } };
    const tableHeaderStyle = {
      border: thinBorder,
      fill: { fgColor: { rgb: 'DCE6F1' } },
      font: { bold: true, color: { rgb: '1F2937' } },
      alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    };
    const sectionHeadingStyle = {
      font: { bold: true, sz: 12, color: { rgb: '1F2937' } },
      alignment: { horizontal: 'center', vertical: 'center' },
    };

    // Main report heading and metadata layout.
    ws['!merges'] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: columnCount - 1 } },
      { s: { r: 1, c: 0 }, e: { r: 1, c: columnCount - 1 } },
    ];
    applyRowStyle(0, { font: { bold: true, sz: 16, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '17365D' } }, alignment: { horizontal: 'center', vertical: 'center' } });
    applyRowStyle(1, { font: { bold: true, sz: 13, color: { rgb: '17365D' } }, alignment: { horizontal: 'center', vertical: 'center' } });
    applyRowStyle(2, { font: { bold: true }, alignment: { horizontal: 'center' } });
    applyRowStyle(3, { font: { italic: true, color: { rgb: '6B7280' }, sz: 9 }, alignment: { horizontal: 'center' } });
    applyRowStyle(4, { font: { italic: true, color: { rgb: '6B7280' }, sz: 9 }, alignment: { horizontal: 'center', wrapText: true } });
    ws['!rows'] = [{ hpt: 28 }, { hpt: 23 }, { hpt: 19 }, { hpt: 17 }, { hpt: 20 }, { hpt: 10 }];

    if (repReportType === 'section') {
      // SECTION SUMMARY and PTA fee breakdown are separate, fully bordered tables.
      const sectionSummaryHeadingRow = 6;
      const sectionSummaryHeaderRow = 7;
      const sectionSummaryLastRow = sectionSummaryHeaderRow + reportSectionRows.length;
      const breakdownHeadingRow = 6 + rows.findIndex(row => row[0] === 'PTA FEES BREAKDOWN PER SECTION');
      const breakdownHeaderRow = breakdownHeadingRow + 1;
      const breakdownLastRow = breakdownHeaderRow + reportSectionRows.length;

      // Heading rows are centered and deliberately have no border.
      ws['!merges'].push(
        { s: { r: sectionSummaryHeadingRow, c: 0 }, e: { r: sectionSummaryHeadingRow, c: columnCount - 1 } },
        { s: { r: breakdownHeadingRow, c: 0 }, e: { r: breakdownHeadingRow, c: columnCount - 1 } },
      );
      applyRowStyle(sectionSummaryHeadingRow, sectionHeadingStyle);
      applyRowStyle(breakdownHeadingRow, sectionHeadingStyle);
      ws['!rows'][sectionSummaryHeadingRow] = { hpt: 23 };
      ws['!rows'][breakdownHeadingRow] = { hpt: 25 };

      for (let row = sectionSummaryHeaderRow; row <= sectionSummaryLastRow; row += 1) applyRowStyle(row, tableCellStyle);
      applyRowStyle(sectionSummaryHeaderRow, tableHeaderStyle);
      for (let row = breakdownHeaderRow; row <= breakdownLastRow; row += 1) applyRowStyle(row, tableCellStyle);
      applyRowStyle(breakdownHeaderRow, tableHeaderStyle);
      ws['!rows'][sectionSummaryHeaderRow] = { hpt: 34 };
      ws['!rows'][breakdownHeaderRow] = { hpt: 48 };
      ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: breakdownHeaderRow, c: 0 }, e: { r: breakdownLastRow, c: columnCount - 1 } }) };
      ws['!freeze'] = { xSplit: 2, ySplit: breakdownHeaderRow + 1 };
    } else {
      // Give the individual learner detail and school-wide summary a clear bordered layout too.
      rows.forEach((row, index) => {
        const sheetRow = index + 6;
        if (row.length > 2 && row.some(value => ['Contribution Program', 'Required', 'Paid', 'Balance'].includes(String(value)))) {
          applyRowStyle(sheetRow, tableHeaderStyle);
        } else if (row.length > 1) {
          applyRowStyle(sheetRow, tableCellStyle, 0, row.length - 1);
        }
      });
    }

    // Set practical widths; the fee columns remain readable and the section label gets extra room.
    ws['!cols'] = Array.from({ length: columnCount }, (_, index) => ({ wch: index === 0 ? 30 : index === 1 ? 12 : 21 }));
    if (repReportType === 'section') {
      ws['!cols'] = ws['!cols'].map((column, index) => ({ wch: index === 0 ? 30 : index === 1 ? 12 : index >= 2 && index < columnCount - 4 ? 24 : 19 }));
    }
    ws['!pageSetup'] = { orientation: repReportType === 'section' ? 'landscape' : 'portrait', fitToWidth: 1, fitToHeight: 0 };
    ws['!margins'] = { left: 0.25, right: 0.25, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 };

    XLSX.utils.book_append_sheet(wb, ws, 'Financial Standing');
    XLSX.writeFile(wb, `PTA_${repReportType}_Financial_Standing_${repSchoolYear}.xlsx`);
  };

  const handleExportFinancialPDF = () => {
    const pdf = new jsPDF({ orientation: repReportType === 'section' ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });
    const rows = buildReportRows();
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const left = 12;
    const right = 12;
    const usableWidth = pageWidth - left - right;
    let y = 16;

    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(15);
    pdf.text('PTA FEES & CONTRIBUTIONS', pageWidth / 2, y, { align: 'center' }); y += 7;
    pdf.setFontSize(11); pdf.text(reportTitle, pageWidth / 2, y, { align: 'center' }); y += 6;
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8.5);
    pdf.text(`School Year: ${repSchoolYear}   |   Generated: ${new Date().toLocaleDateString()}`, pageWidth / 2, y, { align: 'center' }); y += 8;

    if (repReportType === 'section') {
      const summaryHeadingIndex = rows.findIndex(row => row[0] === 'SECTION SUMMARY');
      const breakdownHeadingIndex = rows.findIndex(row => String(row[0] || '').startsWith('PTA FEES BREAKDOWN PER SECTION'));
      const summaryHeaderIndex = summaryHeadingIndex + 1;
      const breakdownHeaderIndex = breakdownHeadingIndex + 1;
      const summaryRows = rows.slice(summaryHeaderIndex + 1, breakdownHeadingIndex);
      const breakdownRows = rows.slice(breakdownHeaderIndex + 1);

      const drawSectionHeading = (heading: string) => {
        if (y + 10 > pageHeight - 12) { pdf.addPage(); y = 16; }
        pdf.setFont('helvetica', 'bold'); pdf.setFontSize(11);
        pdf.text(heading, pageWidth / 2, y, { align: 'center' });
        y += 6;
      };
      const drawTable = (tableRows: any[][], widths: number[], headerFontSize: number, bodyFontSize: number) => {
        const drawRow = (cells: any[], isHeader: boolean) => {
          pdf.setFont('helvetica', isHeader ? 'bold' : 'normal');
          pdf.setFontSize(isHeader ? headerFontSize : bodyFontSize);
          const wrapped = cells.map((cell, index) => pdf.splitTextToSize(String(cell ?? ''), Math.max(8, widths[index] - 2.2)));
          const lineCount = Math.max(1, ...wrapped.map(lines => lines.length));
          const rowHeight = Math.max(isHeader ? 11 : 8, lineCount * (isHeader ? 3.1 : 3.2) + 3);
          if (y + rowHeight > pageHeight - 12) { pdf.addPage(); y = 16; }
          let x = left;
          cells.forEach((cell, index) => {
            pdf.setDrawColor(120, 120, 120); pdf.setLineWidth(0.2);
            if (isHeader) { pdf.setFillColor(220, 230, 241); pdf.rect(x, y, widths[index], rowHeight, 'FD'); }
            else pdf.rect(x, y, widths[index], rowHeight, 'S');
            const lines = wrapped[index];
            const alignCenter = isHeader || index > 0;
            pdf.setTextColor(25, 35, 50);
            pdf.text(lines, alignCenter ? x + widths[index] / 2 : x + 1.2, y + 3.4, { align: alignCenter ? 'center' : 'left' });
            x += widths[index];
          });
          y += rowHeight;
        };
        tableRows.forEach((row, index) => drawRow(row, index === 0));
      };

      drawSectionHeading('SECTION SUMMARY');
      const summaryHeaders = rows[summaryHeaderIndex] || [];
      const summaryData = [summaryHeaders, ...summaryRows];
      const summaryWidths = [38, 16, 18, 17, 15, 29, 29, 29, 18];
      drawTable(summaryData, summaryWidths, 7, 7);
      y += 9;

      drawSectionHeading('PTA FEES BREAKDOWN PER SECTION ');
      const breakdownHeaders = rows[breakdownHeaderIndex] || [];
      const breakdownData = [breakdownHeaders, ...breakdownRows];
      const fixedWidths = [35, 13];
      const trailingWidths = [25, 25, 24, 17];
      const feeColumnCount = Math.max(0, breakdownHeaders.length - fixedWidths.length - trailingWidths.length);
      const remainingForFees = Math.max(feeColumnCount * 13, usableWidth - fixedWidths.reduce((a, b) => a + b, 0) - trailingWidths.reduce((a, b) => a + b, 0));
      const feeWidth = feeColumnCount ? remainingForFees / feeColumnCount : 0;
      const breakdownWidths = [...fixedWidths, ...Array(feeColumnCount).fill(feeWidth), ...trailingWidths];
      drawTable(breakdownData, breakdownWidths, feeColumnCount > 6 ? 5.5 : 6.5, feeColumnCount > 6 ? 5.5 : 6.5);
    } else {
      rows.forEach((row, index) => {
        const wrapped = pdf.splitTextToSize(row.map(value => String(value ?? '')).join('   |   '), usableWidth);
        const lineHeight = 4.5;
        if (y + wrapped.length * lineHeight > pageHeight - 14) { pdf.addPage(); y = 16; }
        pdf.setFont('helvetica', index === 0 && repReportType === 'individual' ? 'bold' : 'normal');
        pdf.setFontSize(8.5); pdf.text(wrapped, left, y); y += wrapped.length * lineHeight + 2;
      });
    }
    pdf.save(`PTA_${repReportType}_Financial_Standing_${repSchoolYear}.pdf`);
  };

  const getFinancialReportPrintCss = (isLandscape: boolean) => `
    .fin-report-sheet { font-family: Arial, Helvetica, sans-serif; color: #111; line-height: 1.35; }
    .fin-report-sheet h1 { text-align: center; font-size: 19px; font-weight: 800; margin: 0 0 4px; letter-spacing: 0.4px; color: #0f172a; }
    .fin-report-sheet h2 { text-align: center; font-size: 14px; font-weight: 700; margin: 0 0 4px; color: #1e293b; }
    .fin-report-sheet .fin-meta { text-align: center; font-size: 11px; color: #334155; margin: 0 0 14px; }
    .fin-report-sheet .fin-section-heading { text-align: center; font-size: 12.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; margin: 18px 0 8px; padding: 0; border: 0; color: #0f172a; }
    .fin-report-sheet .fin-breakdown-heading { margin-top: 26px; }
    .fin-report-sheet table { width: 100%; border-collapse: collapse; table-layout: auto; font-size: ${isLandscape ? '10px' : '10.5px'}; margin: 0 0 12px; }
    .fin-report-sheet th, .fin-report-sheet td { border: 1px solid #64748b; padding: 6px 6px; vertical-align: middle; color: #0f172a; }
    .fin-report-sheet th { background: #dce6f1; font-weight: 700; text-align: center; }
    .fin-report-sheet td:first-child { text-align: left; }
    .fin-report-sheet td:not(:first-child) { text-align: center; }
    .fin-report-sheet .fin-breakdown-table { font-size: 9px; }
    .fin-report-sheet .fin-breakdown-table th, .fin-report-sheet .fin-breakdown-table td { padding: 5px 4px; overflow-wrap: anywhere; }
    .fin-report-sheet .fin-kv-table { margin-bottom: 16px; }
    .fin-report-sheet .fin-kv-table td:first-child { width: 34%; font-weight: 700; background: #f1f5f9; }
    .fin-report-sheet .fin-kv-table td:not(:first-child) { text-align: left; }
    .fin-report-sheet .fin-notice { text-align: center; font-size: 10px; margin-top: 18px; font-style: italic; color: #475569; }
    .fin-report-sheet tr { break-inside: avoid; page-break-inside: avoid; }
    .fin-report-sheet thead { display: table-header-group; }
  `;

  const renderFinancialReportSheetData = () => {
    const rows = buildReportRows();
    if (repReportType === 'section') {
      const summaryHeadingIndex = rows.findIndex(row => row[0] === 'SECTION SUMMARY');
      const breakdownHeadingIndex = rows.findIndex(row => String(row[0] || '').startsWith('PTA FEES BREAKDOWN PER SECTION'));
      const summaryHeaderIndex = summaryHeadingIndex + 1;
      const breakdownHeaderIndex = breakdownHeadingIndex + 1;
      const summaryTableRows = [
        rows[summaryHeaderIndex] || [],
        ...rows.slice(summaryHeaderIndex + 1, breakdownHeadingIndex).filter(r => Array.isArray(r) && r.some(c => String(c ?? '').trim() !== ''))
      ];
      const breakdownTableRows = [
        rows[breakdownHeaderIndex] || [],
        ...rows.slice(breakdownHeaderIndex + 1).filter(r => Array.isArray(r) && r.some(c => String(c ?? '').trim() !== ''))
      ];
      return { mode: 'section' as const, summaryTableRows, breakdownTableRows };
    }
    if (repReportType === 'individual') {
      const emptyIdx = rows.findIndex(r => !Array.isArray(r) || r.length === 0);
      if (emptyIdx > 0) {
        const metaRows = rows.slice(0, emptyIdx).filter(r => Array.isArray(r) && r.some(c => String(c ?? '').trim() !== ''));
        const detailRows = rows.slice(emptyIdx + 1).filter(r => Array.isArray(r) && r.some(c => String(c ?? '').trim() !== ''));
        return { mode: 'individual' as const, metaRows, detailRows };
      }
      return { mode: 'general' as const, tableRows: rows.filter(r => Array.isArray(r) && r.some(c => String(c ?? '').trim() !== '')) };
    }
    return { mode: 'general' as const, tableRows: rows.filter(r => Array.isArray(r) && r.some(c => String(c ?? '').trim() !== '')) };
  };

  const handlePrintFinancialReport = () => {
    const escapeHtml = (value: any) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
    const isLandscape = repReportType === 'section';
    const previewNode = document.getElementById('financial-report-print-preview');
    const previewInnerHtml = previewNode?.innerHTML || '';

    const html = `<!doctype html><html><head><title>${escapeHtml(reportTitle)}</title><style>
      @page { size: A4 ${isLandscape ? 'landscape' : 'portrait'}; margin: 10mm; }
      * { box-sizing: border-box; }
      html, body { margin: 0 !important; padding: 0 !important; background: #fff; color: #111; }
      body { font-family: Arial, Helvetica, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .print-sheet { width: 100%; background: #fff; padding: 0; margin: 0 auto; }
      ${getFinancialReportPrintCss(isLandscape)}
      @media screen {
        body { background: #e5e7eb; padding: 8mm 0 !important; }
        .print-sheet { max-width: ${isLandscape ? '297mm' : '210mm'}; padding: 10mm; box-shadow: 0 1px 8px rgba(15, 23, 42, 0.16); }
      }
      @media print {
        body { padding: 0 !important; background: #fff !important; }
        .print-sheet { max-width: none; padding: 0; box-shadow: none; }
        table { break-inside: auto; }
      }
    </style></head><body><div class="print-sheet">${previewInnerHtml}</div><script>window.onload=function(){window.focus();setTimeout(function(){window.print();},350);};</script></body></html>`;

    printHTMLContent(html);
  };

  // Grouped payments by fee
  const analysisReport = useMemo(() => {
    // 1. Get active fees in the selected year
    const activePeriodFees = fees.filter(f => f.schoolYear === repSchoolYear);
    
    // Total registered active students
    // We count actionable students belonging to the chosen SY
    const studentsInYear = studentsList.length || 0; 

    let totalBilled = 0;
    let totalCollected = 0;
    const feeCollectedBreakdown: { [feeId: string]: { name: string; amount: number; collected: number; paidUsers: number; totalUsers: number } } = {};

    activePeriodFees.forEach(fee => {
      const feePayments = payments.filter(p => p.feeId === fee.id && p.schoolYear === repSchoolYear);
      const totalCollectedForFee = feePayments.reduce((acc, p) => acc + p.amountPaid, 0);
      
      // Calculate how many have fully paid this fee
      let feeTargetStudents = 0;
      let fullyPaidCount = 0;
      
      studentsList.forEach(st => {
        const pList = payments.filter(pay => pay.studentId === st.id && pay.feeId === fee.id);
        const hasSiblingCoverage = pList.some(p => p.coveredBySibling);
        if (!hasSiblingCoverage) {
          feeTargetStudents++;
          const sumPay = pList.reduce((sum, p) => sum + p.amountPaid, 0);
          if (sumPay >= fee.amount) fullyPaidCount++;
        }
      });

      feeCollectedBreakdown[fee.id] = {
        name: fee.name,
        amount: fee.amount,
        collected: totalCollectedForFee,
        paidUsers: fullyPaidCount,
        totalUsers: feeTargetStudents
      };

      totalBilled += fee.amount * feeTargetStudents;
      totalCollected += totalCollectedForFee;
    });

    // Class levels billing metrics
    const classLedgerBreakdown: { [sectionId: string]: { sectionName: string; gradeLevel: number; adviser: string; totalDue: number; totalPaid: number; studentsCount: number } } = {};
    sections.forEach(sec => {
      // Find students in this section
      const secStudents = studentsList.filter(s => s.sectionId === sec.id);
      const studentCount = secStudents.length;

      let secDue = 0;
      let secPaid = 0;

      activePeriodFees.forEach(fee => {
        let secActiveBilled = 0;
        secStudents.forEach(st => {
          const pList = payments.filter(p => p.feeId === fee.id && p.studentId === st.id);
          if (!pList.some(p => p.coveredBySibling)) {
            secActiveBilled += fee.amount;
          }
        });
        secDue += secActiveBilled;
        
        const secFeePayments = payments.filter(p => p.feeId === fee.id && p.sectionId === sec.id && p.schoolYear === repSchoolYear);
        secPaid += secFeePayments.reduce((sum, p) => sum + p.amountPaid, 0);
      });

      if (studentCount > 0 || secDue > 0) {
        classLedgerBreakdown[sec.id] = {
          sectionName: sec.name,
          gradeLevel: sec.gradeLevel,
          adviser: sec.adviserName,
          totalDue: secDue,
          totalPaid: secPaid,
          studentsCount: studentCount
        };
      }
    });

    return {
      totalBilled,
      totalCollected,
      feeCollectedBreakdown,
      classLedgerBreakdown,
      totalStudentsCount: studentsInYear
    };
  }, [fees, payments, repSchoolYear, studentsList, sections]);

  // Build unified line items for a single Official Receipt (supports single or multi-fee receipts)
  const receiptFeeDetails = useMemo(() => {
    if (!showReceipt) return null;

    const mergedMap = new Map<string, PTAPayment>();
    const matchingFromPayments = payments.filter(p => {
      if (p.studentId !== showReceipt.studentId) return false;
      if (Boolean(p.coveredBySibling) !== Boolean(showReceipt.coveredBySibling)) return false;
      if (showReceipt.orNumber && showReceipt.orNumber !== 'N/A') {
        return p.orNumber === showReceipt.orNumber;
      }
      return p.id === showReceipt.id;
    });

    matchingFromPayments.forEach(p => mergedMap.set(p.id, p));

    if (receiptBundlePayments) {
      receiptBundlePayments
        .filter(p =>
          p.studentId === showReceipt.studentId &&
          p.orNumber === showReceipt.orNumber &&
          Boolean(p.coveredBySibling) === Boolean(showReceipt.coveredBySibling)
        )
        .forEach(p => {
          if (!mergedMap.has(p.id)) mergedMap.set(p.id, p);
        });
    }

    if (!mergedMap.has(showReceipt.id)) {
      mergedMap.set(showReceipt.id, showReceipt);
    }

    const linePayments = Array.from(mergedMap.values());

    const lineItems = linePayments.map(item => {
      const relatedFee = fees.find(f => f.id === item.feeId);
      const totalFeeAmount = relatedFee ? relatedFee.amount : item.amountPaid;
      const allPaymentsForFee = payments.filter(p => p.studentId === item.studentId && p.feeId === item.feeId);
      const itemTime = item.createdAt ? new Date(item.createdAt).getTime() : Date.now();

      const priorPayments = allPaymentsForFee.filter(p => {
        if (p.id === item.id) return false;
        const pTime = p.createdAt ? new Date(p.createdAt).getTime() : Date.now();
        return pTime <= itemTime;
      });

      const totalPriorPaid = priorPayments.reduce((acc, p) => acc + p.amountPaid, 0);
      const totalPaidToDate = totalPriorPaid + item.amountPaid;
      const isCovered = Boolean(item.coveredBySibling || allPaymentsForFee.some(p => p.coveredBySibling));
      const remainingBalance = isCovered ? 0 : Math.max(0, totalFeeAmount - totalPaidToDate);
      const isPartial = isCovered ? false : (totalPaidToDate < totalFeeAmount);

      return {
        payment: item,
        totalFeeAmount,
        totalPriorPaid,
        totalPaidToDate,
        remainingBalance,
        isPartial,
        isCovered
      };
    });

    const totalFeeAmount = lineItems.reduce((sum, li) => sum + li.totalFeeAmount, 0);
    const totalPriorPaid = lineItems.reduce((sum, li) => sum + li.totalPriorPaid, 0);
    const totalPaidToDate = lineItems.reduce((sum, li) => sum + li.totalPaidToDate, 0);
    const remainingBalance = lineItems.reduce((sum, li) => sum + li.remainingBalance, 0);
    const totalReceiptPaid = lineItems.reduce((sum, li) => sum + (li.payment.coveredBySibling ? 0 : li.payment.amountPaid), 0);
    const isPartial = lineItems.some(li => li.isPartial);

    // Aggregate unique covered siblings across all fee lines sharing this O.R.
    const sibMap = new Map<string, { id: string; name: string; lrn?: string; sectionName?: string; gradeLevel?: number }>();
    linePayments.forEach(lp => {
      (lp.coveredSiblings || []).forEach(sib => {
        if (!sibMap.has(sib.id)) sibMap.set(sib.id, sib);
      });
    });

    return {
      lineItems,
      coveredSiblings: Array.from(sibMap.values()),
      totalReceiptPaid,
      totalFeeAmount,
      totalPriorPaid,
      totalPaidToDate,
      remainingBalance,
      isPartial
    };
  }, [showReceipt, receiptBundlePayments, fees, payments]);

  // Handle PDF Export trigger using jsPDF & HTML2Canvas for absolute precision
  const handleExportPDF = async () => {
    if (!showReceipt) return;
    
    const element = document.getElementById('receipt-print-container');
    if (!element) return;
    
    try {
      const canvas = await html2canvas(element, {
        scale: 2, // Enhances print resolution
        useCORS: true,
        logging: false,
        backgroundColor: '#ffffff'
      });
      
      const imgWidth = canvas.width;
      const imgHeight = canvas.height;
      
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4'
      });
      
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = pdf.internal.pageSize.getHeight();
      
      // Keep exact aspect ratio fit inside A4 format
      const widthRatio = pdfWidth / imgWidth;
      const renderedWidth = pdfWidth;
      const renderedHeight = imgHeight * widthRatio;
      
      let finalWidth = renderedWidth;
      let finalHeight = renderedHeight;
      let xOffset = 0;
      let yOffset = 0;
      
      if (renderedHeight > pdfHeight) {
        const heightRatio = pdfHeight / imgHeight;
        finalWidth = imgWidth * heightRatio;
        finalHeight = pdfHeight;
        xOffset = (pdfWidth - finalWidth) / 2;
      } else {
        yOffset = (pdfHeight - finalHeight) / 2; // Center vertically on page
      }
      
      const imgData = canvas.toDataURL('image/png');
      pdf.addImage(imgData, 'PNG', xOffset, yOffset, finalWidth, finalHeight);
      
      const filename = `PTA_Receipt_${showReceipt.orNumber || 'N-A'}_${showReceipt.studentName.replace(/\s+/g, '_')}.pdf`;
      pdf.save(filename);
    } catch (error) {
      console.error('Error generating receipt PDF with html2canvas:', error);
      
      // Clean, robust direct vector PDF fallback in case elements are hindered by the sandbox/DOM
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4'
      });
      
      pdf.setFillColor(248, 250, 252); // soft grey background
      pdf.rect(15, 15, 180, 267, 'F');
      
      pdf.setDrawColor(226, 232, 240);
      pdf.rect(15, 15, 180, 267, 'D');
      
      // Header Text
      pdf.setTextColor(148, 163, 184);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      pdf.text("SCHOOL PARENT-TEACHER ASSOCIATION (SPTA)", 105, 25, { align: 'center' });
      
      pdf.setTextColor(15, 23, 42);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(12);
      pdf.text("OFFICIAL RECEIPT", 105, 32, { align: 'center' });
      
      pdf.setTextColor(100, 116, 139);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9);
      pdf.text("SPTA CONTRIBUTION", 105, 38, { align: 'center' });
      
      // Receipt Details Frame
      pdf.setLineWidth(0.5);
      pdf.setDrawColor(203, 213, 225);
      pdf.line(20, 45, 190, 45);
      
      // OR and Date
      pdf.setTextColor(148, 163, 184);
      pdf.setFontSize(8);
      pdf.text("OR NUMBER", 20, 53);
      pdf.text("PAYMENT DATE", 190, 53, { align: 'right' });
      
      pdf.setTextColor(220, 38, 38);
      pdf.setFont('courier', 'bold');
      pdf.setFontSize(16);
      pdf.text(showReceipt.orNumber, 20, 61);
      
      pdf.setTextColor(15, 23, 42);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(10);
      pdf.text(showReceipt.paymentDate, 190, 60, { align: 'right' });
      
      // Learner frame
      pdf.setFillColor(255, 255, 255);
      pdf.rect(20, 68, 170, 42, 'F');
      pdf.rect(20, 68, 170, 42, 'D');
      
      pdf.setTextColor(148, 163, 184);
      pdf.setFontSize(8);
      pdf.text("LEARNER DETAILS", 24, 74);
      
      pdf.setTextColor(71, 85, 105);
      pdf.setFontSize(9);
      pdf.text("Full Name:", 24, 82);
      pdf.text("LRN:", 24, 89);
      pdf.text("Section/Grade:", 24, 96);
      
      pdf.setTextColor(15, 23, 42);
      pdf.setFont('helvetica', 'bold');
      pdf.text(showReceipt.studentName?.toUpperCase() || 'UNKNOWN', 55, 82);
      pdf.text(showReceipt.lrn || '', 55, 89);
      pdf.text(`${(showReceipt.sectionName || '').toUpperCase()} (Grade ${showReceipt.gradeLevel || 'N/A'})`, 55, 96);
      
      // Particulars (single or multi-fee)
      const items = receiptFeeDetails?.lineItems || [{
        payment: showReceipt,
        totalFeeAmount: fees.find(f => f.id === showReceipt.feeId)?.amount || showReceipt.amountPaid,
        totalPriorPaid: 0,
        totalPaidToDate: showReceipt.amountPaid,
        remainingBalance: 0,
        isPartial: false,
        isCovered: Boolean(showReceipt.coveredBySibling)
      }];
      const totalReceiptPaid = receiptFeeDetails?.totalReceiptPaid ?? (showReceipt.coveredBySibling ? 0 : showReceipt.amountPaid);

      const boxHeight = Math.max(50, 22 + items.length * 10);
      pdf.setFillColor(255, 255, 255);
      pdf.rect(20, 112, 170, boxHeight, 'F');
      pdf.rect(20, 112, 170, boxHeight, 'D');
      
      pdf.setFont('helvetica', 'bold');
      pdf.setFillColor(241, 245, 249);
      pdf.rect(20, 112, 170, 8, 'F');
      pdf.setDrawColor(203, 213, 225);
      pdf.line(20, 120, 190, 120);
      
      pdf.setTextColor(100, 116, 139);
      pdf.setFontSize(7);
      pdf.text("PARTICULARS", 24, 117);
      pdf.text("AMOUNT DETAIL", 186, 117, { align: 'right' });

      let rowY = 126;
      items.forEach(item => {
        pdf.setTextColor(15, 23, 42);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(9);
        pdf.text(item.payment.feeName, 24, rowY);
        pdf.text(
          item.payment.coveredBySibling
            ? "PHP 0.00 (SIBLING COVERED)"
            : `PHP ${item.payment.amountPaid.toFixed(2)}`,
          186, rowY, { align: 'right' }
        );
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7.5);
        pdf.setTextColor(100, 116, 139);
        pdf.text(
          item.isPartial
            ? `Target: PHP ${item.totalFeeAmount.toFixed(2)} | Balance: PHP ${item.remainingBalance.toFixed(2)}`
            : `Target: PHP ${item.totalFeeAmount.toFixed(2)} | Fully Settled`,
          24, rowY + 4
        );
        rowY += 10;
      });
      
      const footerLineY = 112 + boxHeight - 13;
      pdf.setDrawColor(203, 213, 225);
      pdf.line(20, footerLineY, 190, footerLineY);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9);
      pdf.setTextColor(15, 23, 42);
      pdf.text("TOTAL RECEIVED AMOUNT IN THIS RECEIPT", 24, footerLineY + 7);
      pdf.setTextColor(79, 70, 229);
      pdf.text(
        showReceipt.coveredBySibling 
          ? "PHP 0.00 (SIBLING COVERED)" 
          : `PHP ${totalReceiptPaid.toFixed(2)}`, 
        186, footerLineY + 7, { align: 'right' }
      );
      
      // Disclaimer Box
      const disclaimerY = 112 + boxHeight + 6;
      pdf.setFillColor(238, 242, 255);
      pdf.rect(20, disclaimerY, 170, 62, 'F');
      pdf.setDrawColor(224, 231, 255);
      pdf.rect(20, disclaimerY, 170, 62, 'D');
      
      pdf.setTextColor(49, 46, 129);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8.5);
      pdf.text("NOTICE: VOLUNTARY PTA CONTRIBUTION", 105, disclaimerY + 8, { align: 'center' });
      
      pdf.setFont('helvetica', 'normal');
      pdf.setTextColor(30, 41, 59);
      pdf.setFontSize(7.5);
      
      const noticeLines1 = pdf.splitTextToSize("This payment is strictly voluntary and is not a requirement for enrollment, attendance, promotion, release of school records, issuance of certificates/clearance, or receipt of any school benefit or service. Non-payment shall not result in any penalty or disadvantage to the learner or parent/guardian.", 160);
      pdf.text(noticeLines1, 25, disclaimerY + 15);

      const noticeLines2 = pdf.splitTextToSize("This receipt serves solely as an acknowledgment of the voluntary contribution received by the PTA and, by itself, does not establish that the contribution was compulsory or coerced.", 160);
      pdf.text(noticeLines2, 25, disclaimerY + 36);

      pdf.setFont('helvetica', 'bold');
      pdf.setTextColor(67, 56, 202);
      pdf.setFontSize(8);
      pdf.text("In accordance with DepEd Order No. 13, s. 2022.", 105, disclaimerY + 54, { align: 'center' });
      
      const filename = `PTA_Receipt_${showReceipt.orNumber || 'N-A'}_${showReceipt.studentName.replace(/\s+/g, '_')}.pdf`;
      pdf.save(filename);
    }
  };

  // Export to Excel handler
  const handleExportToExcel = () => {
    const workbook = XLSX.utils.book_new();
    const data: any[] = [];
    const merges: any[] = [];
    let r = 0;

    const addMerge = (startRow: number, startCol: number, endRow: number, endCol: number) => {
      merges.push({ s: { r: startRow, c: startCol }, e: { r: endRow, c: endCol } });
    };

    const activeFees = fees.filter(f => f.status === 'active');
    const totalCols = 5 + activeFees.length + 4;

    // Helper to generate perfectly styled cells
    const createCell = (
      val: any,
      options: {
        bold?: boolean;
        italic?: boolean;
        align?: 'left' | 'center' | 'right';
        bg?: string; // Hex color without '#'
        color?: string; // Hex for font color
        size?: number;
        borderTheme?: 'default' | 'none';
        numFormat?: string;
      } = {}
    ) => {
      const isNum = typeof val === 'number';
      const cellObj: any = {
        v: val === null || val === undefined ? "" : val,
        t: isNum ? 'n' : 's'
      };

      if (options.numFormat) {
        cellObj.z = options.numFormat;
      }

      const style: any = {
        font: {
          name: "Calibri",
          sz: options.size || 10,
          bold: !!options.bold,
          italic: !!options.italic
        },
        alignment: {
          horizontal: options.align || (isNum ? "right" : "left"),
          vertical: "center",
          wrapText: true
        }
      };

      if (options.color) {
        style.font.color = { rgb: options.color.replace('#', '') };
      } else {
        style.font.color = { rgb: "000000" };
      }

      if (options.bg) {
        style.fill = {
          patternType: "solid",
          fgColor: { rgb: options.bg.replace('#', '') }
        };
      }

      if (options.borderTheme !== 'none') {
        const borderCol = "A6A6A6"; // Clean medium-gray border
        style.border = {
          top: { style: "thin", color: { rgb: borderCol } },
          bottom: { style: "thin", color: { rgb: borderCol } },
          left: { style: "thin", color: { rgb: borderCol } },
          right: { style: "thin", color: { rgb: borderCol } }
        };
      } else {
        style.border = {};
      }

      cellObj.s = style;
      return cellObj;
    };

    const padRow = (rowCells: any[], total: number, bgHex?: string) => {
      const result = [...rowCells];
      while (result.length < total) {
        result.push(createCell("", { bg: bgHex, borderTheme: bgHex ? "default" : "none" }));
      }
      return result;
    };

    // --- Elegant Header Layout ---
    data.push(padRow([createCell("REPUBLIC OF THE PHILIPPINES", { size: 9, italic: true, bold: true, align: "center", color: "595959", borderTheme: "none" })], totalCols));
    addMerge(r, 0, r, totalCols - 1);
    r++;

    data.push(padRow([createCell("DEPARTMENT OF EDUCATION", { size: 12, bold: true, align: "center", color: "107C41", borderTheme: "none" })], totalCols));
    addMerge(r, 0, r, totalCols - 1);
    r++;

    const selectedSectionName = activeSection?.name || "All Sections";
    data.push(padRow([createCell("PARENT-TEACHER ASSOCIATION INDIVIDUAL CONTRIBUTION SUMMARY", { size: 13, bold: true, align: "center", color: "1F2937", borderTheme: "none" })], totalCols));
    addMerge(r, 0, r, totalCols - 1);
    r++;

    const subtitleText = `School Year: ${activeSchoolYear}  |  Section: ${selectedSectionName} (Grade ${activeSection?.gradeLevel || 'N/A'})  |  Exported Date: ${new Date().toLocaleDateString()}`;
    data.push(padRow([createCell(subtitleText, { size: 10, bold: true, align: "center", color: "4B5563", borderTheme: "none" })], totalCols));
    addMerge(r, 0, r, totalCols - 1);
    r++;

    const disclaimerText = "NOTICE: PTA contributions are voluntary and not mandatory under DepEd policies. All balances displayed are for transparency reporting only.";
    data.push(padRow([createCell(disclaimerText, { size: 8.5, italic: true, bold: true, align: "center", bg: "FFF1F2", color: "9F1239" })], totalCols, "FFF1F2"));
    addMerge(r, 0, r, totalCols - 1);
    r++;

    // Space row
    data.push(padRow([], totalCols));
    r++;

    // --- Table Headers ---
    const headerBg = "1E293B"; // Dark slate
    const headerColor = "FFFFFF";

    const headerCells = [
      createCell("No.", { bold: true, size: 10, align: "center", bg: headerBg, color: headerColor }),
      createCell("LRN", { bold: true, size: 10, align: "center", bg: headerBg, color: headerColor }),
      createCell("Learner Info", { bold: true, size: 10, align: "left", bg: headerBg, color: headerColor }),
      createCell("Section", { bold: true, size: 10, align: "center", bg: headerBg, color: headerColor }),
      createCell("Grade", { bold: true, size: 10, align: "center", bg: headerBg, color: headerColor }),
    ];

    activeFees.forEach(fee => {
      headerCells.push(
        createCell(`${fee.name} Paid\n(₱${fee.amount.toLocaleString()})`, { bold: true, size: 9.5, align: "center", bg: headerBg, color: headerColor })
      );
    });

    headerCells.push(createCell("Total Required\nTarget", { bold: true, size: 10, align: "center", bg: headerBg, color: headerColor }));
    headerCells.push(createCell("Total Value\nPaid", { bold: true, size: 10, align: "center", bg: headerBg, color: headerColor }));
    headerCells.push(createCell("Overall Remaining\nBalance", { bold: true, size: 10, align: "center", bg: headerBg, color: headerColor }));
    headerCells.push(createCell("Status", { bold: true, size: 10, align: "center", bg: headerBg, color: headerColor }));

    data.push(headerCells);
    r++;

    // --- Student Rows grouped by Sex ---
    const sexes: ('Male' | 'Female')[] = ['Male', 'Female'];
    sexes.forEach(sex => {
      const sexStudents = actionableStudents
        .filter(s => (s.sex || 'Male') === sex)
        .sort((a, b) => {
          const nameA = formatStudentName(a).toLowerCase();
          const nameB = formatStudentName(b).toLowerCase();
          return nameA.localeCompare(nameB);
        });

      if (sexStudents.length === 0) return;

      // Male/Female Section Header Row
      const sexHeaderBg = "F1F5F9";
      const sexHeaderCells = [
        createCell(`${sex.toUpperCase()} LEARNERS (${sexStudents.length})`, { bold: true, size: 10, bg: sexHeaderBg, color: "000000" })
      ];
      data.push(padRow(sexHeaderCells, totalCols, sexHeaderBg));
      addMerge(r, 0, r, totalCols - 1);
      r++;

      // Student Data Rows
      sexStudents.forEach((student, idx) => {
        const rowBg = idx % 2 === 0 ? "FFFFFF" : "F8FAFC"; // Zebra striping

        const totalTarget = activeFees.reduce((sum, fee) => sum + (studentPTALedger[student.id]?.[fee.id]?.billed ?? fee.amount), 0);
        const totalPaid = activeFees.reduce((sum, fee) => sum + (studentPTALedger[student.id]?.[fee.id]?.paid || 0), 0);
        const remainingBalance = activeFees.reduce((sum, fee) => {
          const lObj = studentPTALedger[student.id]?.[fee.id];
          return sum + (lObj ? lObj.balance : fee.amount);
        }, 0);
        const isFullySettled = remainingBalance === 0 && totalTarget > 0;

        const studentRow = [
          createCell(idx + 1, { align: "center", bg: rowBg }),
          createCell(student.lrn || 'N/A', { align: "center", bg: rowBg }),
          createCell(formatStudentName(student), { align: "left", bold: true, bg: rowBg }),
          createCell(student.sectionName || 'N/A', { align: "center", bg: rowBg }),
          createCell(student.gradeLevel ? `Grade ${student.gradeLevel}` : 'N/A', { align: "center", bg: rowBg }),
        ];

        // Specific Fee paid values
        activeFees.forEach(fee => {
          const feeLedger = studentPTALedger[student.id]?.[fee.id];
          const amountPaid = feeLedger?.paid || 0;
          studentRow.push(
            createCell(amountPaid, { align: "right", numFormat: '"₱"#,##0.00', bg: rowBg, color: "000000" })
          );
        });

        // Combined Target
        studentRow.push(
          createCell(totalTarget, { align: "right", numFormat: '"₱"#,##0.00', bg: rowBg, color: "000000" })
        );

        // Emphasis Total Paid (Indigo theme shading: light indigo background, dark indigo text)
        studentRow.push(
          createCell(totalPaid, { align: "right", bold: true, numFormat: '"₱"#,##0.00', bg: "EEF2FF", color: "4338CA" })
        );

        // Emphasis Remaining Balance (Rose theme shading for active balance, else neutral black)
        studentRow.push(
          createCell(remainingBalance, { 
            align: "right", 
            bold: true, 
            numFormat: '"₱"#,##0.00', 
            bg: remainingBalance > 0 ? "FFF1F2" : rowBg, 
            color: remainingBalance > 0 ? "E11D48" : "000000" 
          })
        );

        // Cleared Status highlight
        studentRow.push(
          createCell(isFullySettled ? "Cleared" : "Active Balance", {
            align: "center",
            bold: true,
            bg: isFullySettled ? "ECFDF5" : "FFFBEB",
            color: isFullySettled ? "047857" : "B45309"
          })
        );

        data.push(studentRow);
        r++;
      });
    });

    // --- Grand Totals Row ---
    let grandTargetSum = 0;
    let grandPaidSum = 0;
    let grandRemainingSum = 0;
    const feeTotals: { [key: string]: number } = {};
    activeFees.forEach(fee => {
      feeTotals[fee.id] = 0;
    });

    actionableStudents.forEach(st => {
      const target = activeFees.reduce((sum, fee) => sum + fee.amount, 0);
      const paid = activeFees.reduce((sum, fee) => sum + (studentPTALedger[st.id]?.[fee.id]?.paid || 0), 0);
      const remainingForStudent = activeFees.reduce((sum, fee) => {
        const lObj = studentPTALedger[st.id]?.[fee.id];
        return sum + (lObj ? lObj.balance : fee.amount);
      }, 0);

      grandTargetSum += target;
      grandPaidSum += paid;
      grandRemainingSum += remainingForStudent;

      activeFees.forEach(fee => {
        feeTotals[fee.id] += (studentPTALedger[st.id]?.[fee.id]?.paid || 0);
      });
    });

    const totalsBg = "E2E8F0"; // Slate-200 border bg
    const grandTotalsRow = [
      createCell("GRAND TOTALS", { bold: true, size: 10, align: "center", bg: totalsBg, color: "000000" }),
      createCell("", { bg: totalsBg }),
      createCell(`Registered: ${actionableStudents.length}`, { bold: true, size: 10, bg: totalsBg, color: "000000" }),
      createCell("", { bg: totalsBg }),
      createCell("", { bg: totalsBg })
    ];

    activeFees.forEach(fee => {
      grandTotalsRow.push(
        createCell(feeTotals[fee.id], { bold: true, align: "right", numFormat: '"₱"#,##0.00', bg: totalsBg, color: "000000" })
      );
    });

    // Total required target
    grandTotalsRow.push(
      createCell(grandTargetSum, { bold: true, align: "right", numFormat: '"₱"#,##0.00', bg: totalsBg, color: "000000" })
    );

    // Total Paid emphasis (bright blue/indigo cell highlight, navy font)
    grandTotalsRow.push(
      createCell(grandPaidSum, { bold: true, align: "right", numFormat: '"₱"#,##0.00', bg: "C7D2FE", color: "4338CA" })
    );

    // Total Remaining Balance emphasis (bright soft red cell highlight, dark red font)
    grandTotalsRow.push(
      createCell(grandRemainingSum, { bold: true, align: "right", numFormat: '"₱"#,##0.00', bg: "FCA5A5", color: "991B1B" })
    );

    // Status blank
    grandTotalsRow.push(
      createCell("", { bg: totalsBg })
    );

    data.push(grandTotalsRow);
    addMerge(r, 0, r, 1); // Merge GRAND TOTALS over No. and LRN
    addMerge(r, 3, r, 4); // Merge over Section and Grade
    r++;

    // Generate sheet & workbook
    const worksheet = XLSX.utils.aoa_to_sheet(data);

    // --- Precise Column Widths to Avoid Overlapping data completely ---
    const cols = [
      { wch: 6 },  // No.
      { wch: 16 }, // LRN
      { wch: 28 }, // Learner name
      { wch: 15 }, // Section
      { wch: 12 }, // Grade
    ];

    activeFees.forEach(() => {
      cols.push({ wch: 22 }); // Fee Columns
    });

    cols.push(
      { wch: 18 }, // Total Target
      { wch: 18 }, // Total Paid
      { wch: 22 }, // Overall Balance
      { wch: 15 }  // Status
    );

    worksheet['!cols'] = cols;
    worksheet['!merges'] = merges;

    // Set row height to 25 to give comfortable vertical breathing room for headers
    const rowHeights: any[] = [];
    for (let i = 0; i < data.length; i++) {
      if (i === 6) {
        rowHeights.push({ hpx: 32 }); // Header of table receives double content height
      } else {
        rowHeights.push({ hpx: 20 }); // standard comfortable padding
      }
    }
    worksheet['!rows'] = rowHeights;

    XLSX.utils.book_append_sheet(workbook, worksheet, "PTA Contribution Records");

    XLSX.writeFile(workbook, `PTA_Contributions_Summary_${selectedSectionName.replace(/\s+/g, '_')}_${activeSchoolYear}.xlsx`);
  };

  return (
    <div className="w-full space-y-0 pb-12 bg-slate-50 min-h-screen font-sans animate-fade-in" id="pta-fees-portal">
      {/* Unified Page Header */}
      <header className="sticky top-0 z-30 w-full shrink-0 border-b border-slate-200/90 bg-white/95 px-5 py-4 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/95 sm:px-8 lg:px-10">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-indigo-200/80 bg-indigo-50 text-indigo-600 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-400">
              <Coins size={18} />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-indigo-600 dark:text-indigo-400">
                School Finance
              </p>
              <h1 className="truncate text-lg font-semibold leading-tight tracking-tight text-slate-900 dark:text-white sm:text-xl">
                PTA Fees &amp; Contributions
              </h1>
              <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                Manage setups, collections, and audits for SY {activeSchoolYear}
              </p>
            </div>
          </div>

          {/* Module Nav Toggles */}
          <div className="flex w-full shrink-0 items-center space-x-1 overflow-x-auto rounded-xl border border-slate-200/60 bg-slate-100 p-1 lg:w-auto dark:border-slate-700 dark:bg-slate-800">
          {(isAdviserOfSelectedSection || (!initialSelectedSection && hasSchoolWidePtaAccess)) && (
            <button 
              onClick={() => setPtaTab('collection')}
              className={`px-3.5 py-2 text-[10px] font-black uppercase tracking-wider rounded-lg transition-all flex items-center gap-1.5 whitespace-nowrap ${ptaTab === 'collection' ? 'bg-white text-indigo-700 shadow-sm border border-slate-200/40' : 'text-slate-500 hover:text-slate-900'}`}
            >
              <CreditCard size={13} />
              Receive Collections
            </button>
          )}
          <button 
            onClick={() => setPtaTab('summary')}
            className={`px-3.5 py-2 text-[10px] font-black uppercase tracking-wider rounded-lg transition-all flex items-center gap-1.5 whitespace-nowrap ${ptaTab === 'summary' ? 'bg-white text-indigo-700 shadow-sm border border-slate-200/40' : 'text-slate-500 hover:text-slate-900'}`}
          >
            <UserCheck size={13} />
            Learner Summary
          </button>
          <button 
            onClick={() => setPtaTab('reports')}
            className={`px-3.5 py-2 text-[10px] font-black uppercase tracking-wider rounded-lg transition-all flex items-center gap-1.5 whitespace-nowrap ${ptaTab === 'reports' ? 'bg-white text-indigo-700 shadow-sm border border-slate-200/40' : 'text-slate-500 hover:text-slate-900'}`}
          >
            <BarChart2 size={13} />
            Financial Reports
          </button>
          <button 
            onClick={() => setPtaTab('siblings')}
            className={`px-3.5 py-2 text-[10px] font-black uppercase tracking-wider rounded-lg transition-all flex items-center gap-1.5 whitespace-nowrap ${ptaTab === 'siblings' ? 'bg-white text-purple-700 shadow-sm border border-purple-200/60' : 'text-slate-500 hover:text-slate-900'}`}
          >
            <Users size={13} />
            Sibling Coverage
            {totalSiblingTagsCount > 0 && (
              <span className={`px-1.5 py-0.2 rounded-full text-[9px] font-black ${ptaTab === 'siblings' ? 'bg-purple-100 text-purple-800' : 'bg-slate-200 text-slate-700'}`}>
                {totalSiblingTagsCount}
              </span>
            )}
          </button>
          {hasSchoolWidePtaAccess && (
            <>
              <button 
                onClick={() => setPtaTab('all-payments')}
                className={`px-3.5 py-2 text-[10px] font-black uppercase tracking-wider rounded-lg transition-all flex items-center gap-1.5 whitespace-nowrap ${ptaTab === 'all-payments' ? 'bg-white text-indigo-700 shadow-sm border border-slate-200/40' : 'text-slate-500 hover:text-slate-900'}`}
              >
                <Database size={13} />
                All Payments
              </button>
              <button 
                onClick={() => setPtaTab('setup')}
                className={`px-3.5 py-2 text-[10px] font-black uppercase tracking-wider rounded-lg transition-all flex items-center gap-1.5 whitespace-nowrap ${ptaTab === 'setup' ? 'bg-white text-indigo-700 shadow-sm border border-slate-200/40' : 'text-slate-500 hover:text-slate-900'}`}
              >
                <Layers size={13} />
                {isSystemAdmin ? 'PTA Fees Setup' : 'PTA Fees & Contributions'}
              </button>
            </>
          )} 
          <button 
            onClick={() => setPtaTab('audit')}
            className={`px-3.5 py-2 text-[10px] font-black uppercase tracking-wider rounded-lg transition-all flex items-center gap-1.5 whitespace-nowrap ${ptaTab === 'audit' ? 'bg-white text-indigo-700 shadow-sm border border-slate-200/40' : 'text-slate-500 hover:text-slate-900'}`}
          >
            <Clock size={13} />
            Audit Log
          </button>
          </div>
        </div>
      </header>

      {/* 2. DepEd Policy strict disclaimer banner inside portal, now placed cleanly below the header */}
      <div className="bg-amber-50 border-b border-amber-200 px-10 py-3 text-amber-900 flex justify-between space-x-2 md:items-center relative z-20 shrink-0">
        <div className="flex items-center gap-2.5">
          <ShieldAlert className="text-amber-600 shrink-0" size={18} />
          <p className="text-xs md:text-sm font-semibold tracking-wide">
            <span className="font-bold underline text-amber-950">DepEd Policy Compliance Notice:</span> “PTA’s collections are strictly voluntary. Enrolling, grading, and release of grades cannot be withheld due to PTA contribution standing.”
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {!initialSelectedSection && isSuperAdmin && (
            <button
              type="button"
              onClick={() => setShowTeacherAccessPanel(prev => !prev)}
              className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-1.5 border shadow-sm cursor-pointer ${
                showTeacherAccessPanel
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white text-indigo-700 border-indigo-200 hover:bg-indigo-50'
              }`}
            >
              <UserCheck size={13} />
              Assigned Teachers ({assignedTeacherEmails.length})
            </button>
          )}
          {!initialSelectedSection && !isSuperAdmin && (isAssignedPtaTeacher || isAuthorizedCashier || isSchoolHead) && (
            <div className="bg-emerald-600/10 text-emerald-800 border border-emerald-200 font-mono text-[10px] uppercase font-bold px-2.5 py-1 rounded tracking-wider hidden sm:inline-flex items-center gap-1.5">
              <UserCheck size={12} />
              {isAuthorizedCashier
                ? 'Finance Cashier • Full PTA Access'
                : isAssignedPtaTeacher
                  ? 'Assigned Teacher • All PTA Fees View'
                  : 'School Head • Full PTA View'}
            </div>
          )}
          <div className="bg-amber-600/10 text-amber-800 font-mono text-[10px] uppercase font-bold px-2 py-0.5 rounded tracking-widest hidden md:inline-block">
            Voluntary Status
          </div>
        </div>
      </div>

      {/* Main Container Content Segment */}
      <div className="px-10 py-10 space-y-8">
        {!initialSelectedSection && isSuperAdmin && showTeacherAccessPanel && (
          <div className="bg-white border border-indigo-200 rounded-2xl p-5 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-black text-slate-900 uppercase tracking-wider flex items-center gap-2">
                  <UserCheck size={16} className="text-indigo-600" />
                  Assigned Teacher Access — School Financial Statement
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Assign teachers to view all <strong className="text-slate-700">PTA Fees &amp; Contributions</strong> school-wide (Learner Summary, Financial Reports, Sibling Coverage, All Payments, PTA Fee Entries, and Audit Log).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowTeacherAccessPanel(false)}
                className="self-start sm:self-auto px-3 py-1.5 text-xs font-bold text-slate-500 hover:text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
              >
                Close
              </button>
            </div>

            {teacherAccessNotice && (
              <div className={`px-4 py-2.5 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${
                teacherAccessNotice.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}>
                <span>{teacherAccessNotice.text}</span>
                <button type="button" onClick={() => setTeacherAccessNotice(null)} className="opacity-60 hover:opacity-100">
                  <X size={14} />
                </button>
              </div>
            )}

            <form onSubmit={handleAssignPtaTeacher} className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
              <div className="lg:col-span-5 space-y-1">
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">Select Registered Teacher</label>
                <select
                  value={selectedTeacherToAssign}
                  onChange={(e) => {
                    setSelectedTeacherToAssign(e.target.value);
                    if (e.target.value) setNewAssignedTeacherEmail('');
                  }}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                >
                  <option value="">— Choose a teacher from this school —</option>
                  {schoolTeachers.map(t => (
                    <option key={t.uid} value={(t.email || '').toLowerCase()}>
                      {t.displayName || t.email} ({t.email})
                    </option>
                  ))}
                </select>
              </div>
              <div className="lg:col-span-4 space-y-1">
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">Or Enter Teacher Email</label>
                <input
                  type="email"
                  placeholder="teacher@deped.gov.ph"
                  value={newAssignedTeacherEmail}
                  onChange={(e) => {
                    setNewAssignedTeacherEmail(e.target.value);
                    if (e.target.value) setSelectedTeacherToAssign('');
                  }}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 lowercase placeholder-slate-400"
                />
              </div>
              <div className="lg:col-span-3 flex flex-col gap-2">
                <label className="flex items-center gap-2 text-[11px] font-bold text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={grantCashierWithTeacher}
                    onChange={(e) => setGrantCashierWithTeacher(e.target.checked)}
                    className="w-4 h-4 text-indigo-600 border-slate-300 rounded focus:ring-indigo-500"
                  />
                  <span>Also allow collecting payments</span>
                </label>
                <button
                  type="submit"
                  disabled={!selectedTeacherToAssign && !newAssignedTeacherEmail.trim()}
                  className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <Plus size={14} />
                  Assign Teacher Access
                </button>
              </div>
            </form>

            <div className="space-y-2 pt-1">
              <div className="text-[10px] font-black text-slate-500 uppercase tracking-wider">
                Currently Assigned Teachers ({assignedTeacherEmails.length})
              </div>
              {assignedTeacherEmails.length === 0 ? (
                <p className="text-xs text-slate-400 italic">No teachers assigned yet. Select a teacher above to grant school-wide PTA Fees &amp; Contributions view access.</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {assignedTeacherEmails.map(email => {
                    const matched = schoolTeachers.find(t => (t.email || '').toLowerCase() === email.toLowerCase());
                    const isAlsoCashier = cashierEmails.some(c => c.toLowerCase() === email.toLowerCase());
                    return (
                      <div key={email} className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                        <div className="min-w-0">
                          <p className="text-xs font-black text-slate-800 truncate">{matched?.displayName || email}</p>
                          <p className="text-[10px] font-mono text-slate-500 truncate">{email}</p>
                          <span className={`inline-block mt-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${isAlsoCashier ? 'bg-indigo-100 text-indigo-700' : 'bg-emerald-100 text-emerald-700'}`}>
                            {isAlsoCashier ? 'View All + Cashier' : 'View All PTA Fees'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setAssignedTeacherToRemove(email)}
                          className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition-colors shrink-0"
                          title="Remove teacher access"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Dynamic sub-tab screen outputs */}

        {/* ---------------- VIEW A: COLLECTIONS LEDGER (RECEIVE PAYMENT) ---------------- */}
        {ptaTab === 'collection' && (
          <div className="space-y-6">
            
            {/* Filtering Box */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-col md:flex-row gap-4 items-end">
              <div className="flex-1 w-full space-y-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">Search learners</label>
                <div className="relative">
                  <Search size={16} className="absolute left-3 top-3 text-slate-400" />
                  <input 
                    type="text" 
                    placeholder="Search by name, LRN..."
                    value={stdSearchQuery}
                    onChange={(e) => setStdSearchQuery(e.target.value)}
                    className="pl-9 pr-4 py-2.5 w-full bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold placeholder-slate-400 active:bg-white focus:bg-white text-slate-800 transition-all focus:border-indigo-500 font-mono"
                  />
                </div>
              </div>

              {/* Class choice filter */}
              <div className="w-full md:w-48 space-y-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">Section</label>
                <select 
                  value={selectedSectionId}
                  onChange={(e) => setSelectedSectionId(e.target.value)}
                  className={`px-3 py-2.5 w-full bg-slate-50 border border-slate-200 rounded-xl text-xs font-black ${initialSelectedSection ? 'text-slate-500 opacity-80 cursor-not-allowed' : 'text-slate-700'}`}
                  disabled={!!initialSelectedSection} // Locking to provided section context if active
                >
                  {initialSelectedSection ? (
                    <option value={initialSelectedSection.id}>{initialSelectedSection.name} (Gr. {initialSelectedSection.gradeLevel})</option>
                  ) : (
                    <>
                      <option value="all">All Sections (Entire School)</option>
                      {sections.map(sec => (
                        <option key={sec.id} value={sec.id}>{sec.name} (Gr. {sec.gradeLevel})</option>
                      ))}
                    </>
                  )}
                </select>
              </div>

              {/* Grade levels filter */}
              <div className="w-full md:w-36 space-y-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">Grade Level</label>
                <select 
                  value={initialSelectedSection ? initialSelectedSection.gradeLevel.toString() : gradeFilter}
                  onChange={(e) => setGradeFilter(e.target.value)}
                  className={`px-3 py-2.5 w-full bg-slate-50 border border-slate-200 rounded-xl text-xs font-black ${initialSelectedSection ? 'text-slate-500 opacity-80 cursor-not-allowed' : 'text-slate-700'}`}
                  disabled={!!initialSelectedSection} // Locking to provided section context if active
                >
                  {initialSelectedSection ? (
                    <option value={initialSelectedSection.gradeLevel.toString()}>Grade {initialSelectedSection.gradeLevel}</option>
                  ) : (
                    <>
                      <option value="all">All Grades</option>
                      {[7, 8, 9, 10, 11, 12].map(g => (
                        <option key={g} value={g}>Grade {g}</option>
                      ))}
                    </>
                  )}
                </select>
              </div>

              {/* Clear filters or export report */}
              <div className="w-full md:w-auto flex items-center justify-end space-x-2">
                <button 
                  onClick={handleExportToExcel}
                  className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm"
                  title="Export active selections to DepEd formatted spreadsheet"
                >
                  <FileSpreadsheet size={15} />
                  Export Sheet
                </button>
              </div>
            </div>

            {/* PTA Fees Contributions Matrix Grid */}
            <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
              <div className="px-5 py-4 bg-slate-50/50 border-b border-slate-200 flex justify-between items-center flex-wrap gap-2">
                <div>
                  <h3 className="text-sm font-black text-slate-800 uppercase tracking-wider">Learner Financial Transparency Ledger</h3>
                  <p className="text-[11px] font-semibold text-slate-500">Showing {actionableStudents.length} active registered learners</p>
                </div>
                <div className="bg-indigo-50 border border-indigo-100 rounded-full px-3 py-1 flex items-center space-x-1.5">
                  <div className="w-2 h-2 rounded-full bg-indigo-600 anim-pulse"></div>
                  <span className="text-[10px] font-bold text-indigo-700 uppercase tracking-widest">
                    Discharge Mode: {isAuthorizedCashier ? "Finance Cashier (Full Access)" : isAssignedPtaTeacher ? "Assigned Teacher (All PTA Fees View)" : isSchoolHead ? "School Head (Full View)" : "Section Adviser (Scoped View)"}
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto">
                {studentsLoading ? (
                  <div className="p-10 flex flex-col items-center justify-center space-y-2">
                    <RefreshCw className="animate-spin text-slate-400" size={32} />
                    <p className="text-xs text-slate-500 font-bold">Querying learners from database...</p>
                  </div>
                ) : actionableStudents.length === 0 ? (
                  <div className="p-10 text-center space-y-2">
                    <AlertCircle className="mx-auto text-slate-300" size={36} />
                    <p className="text-sm font-bold text-slate-700">No matching learners found</p>
                    <p className="text-xs text-slate-400 max-w-md mx-auto">Either the search keyword matched nothing, or you do not have permission to collect payments in this section scope.</p>
                  </div>
                ) : (
                  <table className="min-w-full divide-y divide-slate-200">
                    <thead className="bg-slate-50">
                      <tr>
                        <th className="px-5 py-3 text-left text-xs font-bold text-slate-400 uppercase tracking-widest">Learner Info</th>
                        <th className="px-5 py-3 text-left text-xs font-bold text-slate-400 uppercase tracking-widest">Section / Grade</th>
                        {fees.filter(f => f.status === 'active').map(fee => (
                          <th key={fee.id} className="px-5 py-3 text-center text-xs font-bold text-slate-500 uppercase tracking-wider font-mono">
                            <span className="block font-black text-slate-700">{fee.name}</span>
                            <span className="text-[10px] text-slate-400 block font-bold">₱{fee.amount} ({fee.semester === 'Full Year' ? 'Year' : 'Sem'})</span>
                            <span className={`inline-block text-[8px] font-extrabold uppercase tracking-widest px-1.5 py-0.5 rounded mt-1 border ${fee.allowSiblingCoverage !== false ? 'bg-purple-50 text-purple-700 border-purple-200' : 'bg-slate-50 text-slate-400 border-slate-200'}`}>
                              {fee.allowSiblingCoverage !== false ? '• Sibling Allowed' : '• Individual Pay'}
                            </span>
                          </th>
                        ))}
                        <th className="px-5 py-3 text-center text-xs font-bold text-indigo-500 uppercase tracking-widest bg-indigo-50/30 border-l border-indigo-100">Contribution Summary</th>
                      </tr>
                    </thead>
                    <tbody className="bg-white divide-y divide-slate-100">
                      {(['Male', 'Female'] as const).map(sex => {
                      const sexStudents = actionableStudents
                        .filter(s => (s.sex || 'Male') === sex)
                        .sort((a, b) => {
                          const nameA = formatStudentName(a).toLowerCase();
                          const nameB = formatStudentName(b).toLowerCase();
                          return nameA.localeCompare(nameB);
                        });

                      if (sexStudents.length === 0) return null;
                      
                      return (
                        <React.Fragment key={sex}>
                          <tr className="bg-slate-100">
                            <td colSpan={3 + fees.filter(f => f.status === 'active').length} className="px-5 py-2 text-xs font-black text-slate-600 uppercase tracking-wider">
                              {sex} Learners ({sexStudents.length})
                            </td>
                          </tr>
                          {sexStudents.map(student => (
                            <tr key={student.id} className="hover:bg-slate-50/50 transition-colors">
                              <td className="px-5 py-4 whitespace-nowrap">
                                <div className="flex items-center space-x-3">
                                  <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-xs font-bold text-indigo-700">
                                    {student.lastName?.[0] || ""}{student.firstName?.[0] || ""}
                                  </div>
                                  <div>
                                    <h4 className="text-xs font-black text-slate-800">{formatStudentName(student)}</h4>
                                    <div className="flex items-center gap-2 mt-0.5">
                                      <span className="font-mono text-[10px] text-slate-400 block font-bold">LRN: {student.lrn || 'Missing'}</span>
                                      {(() => {
                                        const siblings = getSiblingsForStudent(student);
                                        if (siblings.length > 0) {
                                          return (
                                            <span className="inline-flex items-center gap-1 px-1.5 py-0.2 bg-purple-50 text-purple-700 border border-purple-200/50 rounded text-[9px] font-black" title={siblings.map(sib => `${formatStudentName(sib)} (${sib.sectionName || 'N/A'}, Gr ${sib.gradeLevel})`).join('\n')}>
                                              {siblings.length} Sibling{siblings.length > 1 ? 's' : ''}
                                            </span>
                                          );
                                        }
                                        return null;
                                      })()}
                                    </div>
                                    {(() => {
                                      const siblings = getSiblingsForStudent(student);
                                      if (siblings.length > 0) {
                                        return (
                                          <div className="text-[9px] text-purple-700 font-heavy mt-1.5 max-w-sm flex flex-wrap items-center gap-1">
                                            <span className="shrink-0 bg-purple-100 px-1 py-0.5 rounded font-black text-[8px] tracking-wide">SIBLINGS:</span>
                                            {siblings.map(sib => (
                                              <span
                                                key={sib.id}
                                                className="inline-flex items-center gap-1 bg-purple-50 border border-purple-200 rounded px-1.5 py-0.5 text-[9px] font-bold text-purple-800"
                                              >
                                                <span className="truncate max-w-[140px]">{formatStudentName(sib)}</span>
                                                {canManageSiblingCoverage && (
                                                  <button
                                                    type="button"
                                                    onClick={() => openDeleteSiblingTagModal(student, sib, sib.id)}
                                                    className="p-0.5 text-rose-500 hover:text-rose-700 hover:bg-rose-100 rounded transition-colors"
                                                    title={`Delete sibling tag for ${formatStudentName(sib)}`}
                                                  >
                                                    <X size={10} />
                                                  </button>
                                                )}
                                              </span>
                                            ))}
                                          </div>
                                        );
                                      }
                                      return null;
                                    })()}
                                  </div>
                                </div>
                              </td>
                              <td className="px-5 py-4 whitespace-nowrap">
                                <span className="px-2 py-0.5 bg-slate-100 text-slate-600 rounded text-[10px] font-bold block w-max uppercase tracking-wider">{student.sectionName || 'N/A'}</span>
                                <span className="text-[10px] text-slate-400 block font-bold">Grade {student.gradeLevel || 'N/A'}</span>
                              </td>

                              {/* Dynamic PTA Fees templates evaluation */}
                              {fees.filter(f => f.status === 'active').map(fee => {
                                const ledg = studentPTALedger[student.id]?.[fee.id] || { paid: 0, balance: fee.amount, status: 'Unpaid' };
                                
                                return (
                                  <td key={fee.id} className="px-5 py-4 whitespace-nowrap text-center">
                                    <div className="inline-flex flex-col items-center">
                                      {/* Payment status badge */}
                                      <div className="flex flex-col gap-1 items-center">
                                        {ledg.status === 'Paid' ? (
                                          <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-heavy tracking-wider ${ledg.payments?.some(p => p.coveredBySibling) ? 'bg-purple-100 text-purple-800 border border-purple-200' : 'bg-emerald-100 text-emerald-800'}`}>
                                            <CheckCircle2 size={10} /> {ledg.payments?.some(p => p.coveredBySibling) ? 'Sibling Paid' : 'Fully Paid'}
                                          </span>
                                        ) : ledg.status === 'Partial' ? (
                                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 bg-amber-50 border border-amber-200 text-amber-800 rounded-full text-[10px] font-heavy tracking-wider">
                                            <span className="w-2 h-2 border border-amber-400 border-t-transparent rounded-full animate-spin inline-block"></span> Partial (₱{ledg.paid})
                                          </span>
                                        ) : (
                                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 bg-slate-50 border border-slate-200 text-slate-400 rounded-full text-[10px] font-heavy tracking-wider select-none">
                                            <span className="w-2 h-2 border border-slate-300 rounded inline-block"></span> Unpaid
                                          </span>
                                        )}

                                        {/* OR List for paid/partial payments */}
                                        {(ledg.status === 'Paid' || ledg.status === 'Partial') && ledg.payments && (
                                          <div className="flex flex-col gap-1 mt-1">
                                            {ledg.payments.map((p) => (
                                              <button
                                                key={p.id}
                                                onClick={() => setShowReceipt(p)}
                                                className="text-[10px] text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-100 hover:bg-indigo-100 font-bold whitespace-nowrap"
                                              >
                                                OR #{p.orNumber}{p.coveredBySibling ? ' (Sub)' : ''}
                                              </button>
                                            ))}
                                          </div>
                                        )}
                                      </div>

                                      {/* Cashier process payment action */}
                                      <div className="mt-1.5">
                                        {canCollectForStudent(student) && ledg.status !== 'Paid' ? (
                                          (() => {
                                            // Sibling-Allowed fee: lower-grade members are paid by the
                                            // higher-grade sibling. Individual-Only fees are self-pay.
                                            const blockedLowerGrade = fee.allowSiblingCoverage !== false && getHigherGradeSiblings(student).length > 0;
                                            if (blockedLowerGrade) {
                                              return (
                                                <span
                                                  className="text-[8.5px] font-black uppercase tracking-wider text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded"
                                                  title="Tagged Sibling Allowed: collect this family fee under the higher-grade sibling and use Allow Sibling Payment Coverage."
                                                >
                                                  Higher Grade Pays
                                                </span>
                                              );
                                            }
                                            return (
                                              <button
                                                onClick={() => handleOpenReceivePayment(student, fee)}
                                                className="px-2 py-1 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded text-[10px] font-black text-indigo-700 uppercase tracking-widest transition-colors flex items-center gap-0.5"
                                              >
                                                <Coins size={10} /> Collect
                                              </button>
                                            );
                                          })()
                                        ) : ledg.status !== 'Paid' && (
                                          <span className="text-[9px] font-bold text-slate-400 italic">
                                            {hasSchoolWidePtaAccess ? 'View Only' : 'Adviser Only'}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </td>
                                );
                              })}
                              
                              {/* Total Contribution Summary Cell */}
                              <td className="px-5 py-4 whitespace-nowrap text-center bg-indigo-50/10 border-l border-indigo-50">
                                <div className="flex flex-col items-center justify-center h-full">
                                  <span className="text-xl font-black text-indigo-700">
                                    ₱{fees.filter(f => f.status === 'active').reduce((sum, fee) => sum + (studentPTALedger[student.id]?.[fee.id]?.paid || 0), 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  </span>
                                  <span className="text-[9px] text-slate-400 font-bold uppercase tracking-widest mt-0.5">
                                    of ₱{fees.filter(f => f.status === 'active').reduce((sum, fee) => sum + (studentPTALedger[student.id]?.[fee.id]?.billed ?? fee.amount), 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Target
                                  </span>
                                  {(() => {
                                      const totPaid = fees.filter(f => f.status === 'active').reduce((sum, fee) => sum + (studentPTALedger[student.id]?.[fee.id]?.paid || 0), 0);
                                      const totAmt = fees.filter(f => f.status === 'active').reduce((sum, fee) => sum + (studentPTALedger[student.id]?.[fee.id]?.billed ?? fee.amount), 0);
                                      const collectibleCount = getStudentFeeItems(student).filter(item => item.isCollectible).length;
                                      return (
                                        <>
                                          {(totAmt > 0 || fees.find(f => studentPTALedger[student.id]?.[f.id]?.paid !== 0)) && totPaid >= totAmt && (
                                            <span className="mt-1 px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded-full text-[9px] font-black uppercase tracking-widest flex items-center gap-1"><CheckCircle2 size={10} /> Fully Settled</span>
                                          )}
                                          {canCollectForStudent(student) && collectibleCount > 0 && (
                                            <button
                                              type="button"
                                              onClick={() => handleOpenReceivePayment(student, undefined, true)}
                                              className="mt-1.5 px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[9px] font-black uppercase tracking-wider transition-colors flex items-center gap-1 shadow-sm"
                                              title="Collect all remaining PTA fees for this learner under one Official Receipt"
                                            >
                                              <Coins size={10} />
                                              {collectibleCount > 1 ? `Collect All (${collectibleCount}) • 1 O.R.` : 'Collect • 1 O.R.'}
                                            </button>
                                          )}
                                        </>
                                      );
                                  })()}
                                </div>
                              </td>

                            </tr>
                          ))}
                        </React.Fragment>
                      );
                    })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ---------------- VIEW A.2: LEARNER SUMMARY ---------------- */}
        {ptaTab === 'summary' && (
          <div className="space-y-6">
            {/* Filtering Box */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-col md:flex-row gap-4 items-end">
              <div className="flex-1 w-full space-y-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">Search learners</label>
                <div className="relative">
                  <Search size={16} className="absolute left-3 top-3 text-slate-400" />
                  <input 
                    type="text" 
                    placeholder="Search by name, LRN..."
                    value={stdSearchQuery}
                    onChange={(e) => setStdSearchQuery(e.target.value)}
                    className="pl-9 pr-4 py-2.5 w-full bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold placeholder-slate-400 active:bg-white focus:bg-white text-slate-800 transition-all focus:border-indigo-500 font-mono"
                  />
                </div>
              </div>

              {/* Class choice filter */}
              <div className="w-full md:w-48 space-y-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">Section</label>
                <select 
                  value={selectedSectionId}
                  onChange={(e) => setSelectedSectionId(e.target.value)}
                  className={`px-3 py-2.5 w-full bg-slate-50 border border-slate-200 rounded-xl text-xs font-black ${initialSelectedSection ? 'text-slate-500 opacity-80 cursor-not-allowed' : 'text-slate-700'}`}
                  disabled={!!initialSelectedSection} // Locking to provided section context if active
                >
                  {initialSelectedSection ? (
                    <option value={initialSelectedSection.id}>{initialSelectedSection.name} (Gr. {initialSelectedSection.gradeLevel})</option>
                  ) : (
                    <>
                      <option value="all">All Sections (Entire School)</option>
                      {sections.map(sec => (
                        <option key={sec.id} value={sec.id}>{sec.name} (Gr. {sec.gradeLevel})</option>
                      ))}
                    </>
                  )}
                </select>
              </div>

              {/* Grade levels filter */}
              <div className="w-full md:w-36 space-y-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">Grade Level</label>
                <select 
                  value={initialSelectedSection ? initialSelectedSection.gradeLevel.toString() : gradeFilter}
                  onChange={(e) => setGradeFilter(e.target.value)}
                  className={`px-3 py-2.5 w-full bg-slate-50 border border-slate-200 rounded-xl text-xs font-black ${initialSelectedSection ? 'text-slate-500 opacity-80 cursor-not-allowed' : 'text-slate-700'}`}
                  disabled={!!initialSelectedSection} // Locking to provided section context if active
                >
                  {initialSelectedSection ? (
                    <option value={initialSelectedSection.gradeLevel.toString()}>Grade {initialSelectedSection.gradeLevel}</option>
                  ) : (
                    <>
                      <option value="all">All Grades</option>
                      {[7, 8, 9, 10, 11, 12].map(g => (
                        <option key={g} value={g}>Grade {g}</option>
                      ))}
                    </>
                  )}
                </select>
              </div>
              
              <div className="w-full md:w-auto flex items-center justify-end space-x-2">
                <button 
                  onClick={() => {
                    const printContents = document.getElementById('learner-summary-print-container')?.innerHTML;
                    if (printContents) {
                      const printWindow = {
                        document: {
                          write: (html: string) => printHTMLContent(html),
                          close: () => {}
                        }
                      };
                      if (printWindow) {
                        const styleBlock = `
                          <style>
                            @page { size: landscape; margin: 10mm; } 
                            body { font-family: sans-serif; padding: 10px; color: #000; background: #fff; } 
                            
                            /* Layout & spacing */
                            table { width: 100%; border-collapse: collapse; margin-top: 20px; font-size: 10px; page-break-inside: auto; } 
                            thead { display: table-header-group; }
                            tr { page-break-inside: avoid; break-inside: avoid; } 
                            th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; vertical-align: middle; color: #000; } 
                            th { background-color: #f8fafc; text-transform: uppercase; color: #000; font-weight: bold; font-size: 9px; letter-spacing: 0.05em; } 
                            
                            /* Formatting help classes */
                            .text-center { text-align: center; } 
                            .font-bold { font-weight: bold; } 
                            .font-black { font-weight: 800; }
                            .text-indigo-700, .text-indigo-600, .text-indigo-500 { color: #4338ca !important; } 
                            .text-rose-600, .text-rose-500 { color: #e11d48 !important; } 
                            .bg-slate-150 { background-color: #f1f5f9; }
                            .bg-slate-100 { background-color: #f1f5f9; }
                            .bg-slate-50\\/50 { background-color: #f8fafc; }
                            .border-b { border-bottom: 1px solid #e2e8f0; }
                            .text-black { color: #000 !important; }
                            .text-slate-900, .text-slate-800, .text-slate-700, .text-slate-600, .text-slate-500, .text-slate-400 { color: #000 !important; }
                            .uppercase { text-transform: uppercase; }
                            .tracking-wider { letter-spacing: 0.05em; }
                            .rounded { border-radius: 4px; }
                            .px-2 { padding-left: 8px; padding-right: 8px; }
                            .py-0.5 { padding-top: 2px; padding-bottom: 2px; }
                            .text-xs { font-size: 10px; }
                            .text-sm { font-size: 11px; }
                            .text-lg { font-size: 13px; }
                            .rounded-full { border-radius: 9999px; }
                            .w-8 { width: 32px; }
                            .h-8 { height: 32px; }
                            
                            /* Flex support for printed row elements */
                            .flex { display: flex; } 
                            .flex-col { flex-direction: column; } 
                            .items-center { align-items: center; } 
                            .justify-center { justify-content: center; } 
                            .gap-2 { gap: 8px; } 
                            .space-x-3 > * + * { margin-left: 12px; }
                            .hidden { display: none; }
                          </style>
                        `;
                        printWindow.document.write('<html><head><title>Learner Contribution Summary</title>' + styleBlock + '</head><body>' + printContents + '<script>window.onload = function() { window.onafterprint = function() { window.close(); }; window.onfocus = function() { setTimeout(function() { window.close(); }, 800); }; setTimeout(function() { window.print(); }, 500); };</script></body></html>');
                        printWindow.document.close();
                      }
                    }
                  }}
                  className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-750 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm"
                  title="Print learner contribution summary"
                >
                  <Printer size={15} />
                  Print Summary
                </button>
                <button 
                  onClick={handleExportToExcel}
                  className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm"
                  title="Export active selections to DepEd formatted spreadsheet"
                >
                  <FileSpreadsheet size={15} />
                  Export Sheet
                </button>
              </div>
            </div>

            {/* Learner Summary Table */}
            <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden" id="learner-summary-print-container">
              <div className="px-5 py-4 bg-slate-50/50 border-b border-slate-200 flex justify-between items-center flex-wrap gap-2">
                <div>
                  <h3 className="text-sm font-black text-black uppercase tracking-wider">Learner Individual Contribution Summary</h3>
                  <p className="text-[11px] font-semibold text-black">Overview of {actionableStudents.length} learners' total PTA financial contributions</p>
                </div>
              </div>

              <div className="overflow-x-auto">
                {studentsLoading ? (
                  <div className="p-10 flex flex-col items-center justify-center space-y-2">
                    <RefreshCw className="animate-spin text-slate-400" size={32} />
                    <p className="text-xs text-slate-500 font-bold">Querying learners from database...</p>
                  </div>
                ) : actionableStudents.length === 0 ? (
                  <div className="p-10 text-center space-y-2">
                    <AlertCircle className="mx-auto text-slate-300" size={36} />
                    <p className="text-sm font-bold text-slate-700">No matching learners found</p>
                  </div>
                ) : (
                  <table className="min-w-full divide-y divide-slate-200">
                    <thead className="bg-slate-50">
                      <tr>
                        <th className="px-5 py-3 text-left text-xs font-bold text-black uppercase tracking-widest">Learner Info</th>
                        <th className="px-5 py-3 text-center text-xs font-bold text-black uppercase tracking-widest">Section / Grade</th>
                        {fees.filter(f => f.status === 'active').map(fee => (
                          <th key={fee.id} className="px-5 py-3 text-center text-xs font-bold text-black uppercase tracking-wider font-mono">
                            <span className="block font-black text-black">{fee.name}</span>
                            <span className="text-[10px] text-black block font-bold">₱{fee.amount} ({fee.semester === 'Full Year' ? 'Year' : 'Sem'})</span>
                            <span className="inline-block text-[8px] font-extrabold uppercase tracking-widest px-1 py-0.2 bg-slate-100 text-slate-700 rounded mt-1 border border-slate-300">
                              {fee.allowSiblingCoverage !== false ? '• Sibling Exception Yes' : '• Individual Pay'}
                            </span>
                          </th>
                        ))}
                        <th className="px-5 py-3 text-center text-xs font-bold text-black uppercase tracking-widest">Total Required Target</th>
                        <th className="px-5 py-3 text-center text-xs font-bold text-indigo-500 uppercase tracking-widest bg-indigo-50/30">Total Value Paid</th>
                        <th className="px-5 py-3 text-center text-xs font-bold text-rose-500 uppercase tracking-widest bg-rose-50/30">Overall Remaining Balance</th>
                        <th className="px-5 py-3 text-center text-xs font-bold text-black uppercase tracking-widest">Status</th>
                      </tr>
                    </thead>
                    <tbody className="bg-white divide-y divide-slate-100">
                      {(['Male', 'Female'] as const).map(sex => {
                      const sexStudents = actionableStudents
                        .filter(s => (s.sex || 'Male') === sex)
                        .sort((a, b) => {
                          const nameA = formatStudentName(a).toLowerCase();
                          const nameB = formatStudentName(b).toLowerCase();
                          return nameA.localeCompare(nameB);
                        });

                      if (sexStudents.length === 0) return null;
                      
                      return (
                        <React.Fragment key={sex}>
                          <tr className="bg-slate-100">
                            <td colSpan={6 + fees.filter(f => f.status === 'active').length} className="px-5 py-2 text-xs font-black text-black uppercase tracking-wider">
                              {sex} Learners ({sexStudents.length})
                            </td>
                          </tr>
                          {sexStudents.map(student => {
                            const totalTarget = fees.filter(f => f.status === 'active').reduce((sum, fee) => sum + (studentPTALedger[student.id]?.[fee.id]?.billed ?? fee.amount), 0);
                            const totalPaid = fees.filter(f => f.status === 'active').reduce((sum, fee) => sum + (studentPTALedger[student.id]?.[fee.id]?.paid || 0), 0);
                            const remainingBalance = Math.max(0, totalTarget - totalPaid);
                            const isFullySettled = totalPaid >= totalTarget && totalTarget > 0;

                            return (
                              <tr key={student.id} className="hover:bg-slate-50/50 transition-colors">
                                <td className="px-5 py-4 whitespace-nowrap">
                                  <div className="flex items-center space-x-3">
                                    <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-xs font-bold text-black">
                                      {student.lastName?.[0] || ""}{student.firstName?.[0] || ""}
                                    </div>
                                    <div>
                                      <h4 className="text-xs font-black text-black">{formatStudentName(student)}</h4>
                                      <div className="flex items-center gap-2 mt-0.5">
                                        <span className="font-mono text-[10px] text-black block font-bold">LRN: {student.lrn || 'Missing'}</span>
                                        {(() => {
                                          const siblings = getSiblingsForStudent(student);
                                          if (siblings.length > 0) {
                                            return (
                                              <span className="inline-flex items-center gap-1 px-1.5 py-0.2 bg-purple-50 text-purple-700 border border-purple-200/50 rounded text-[9px] font-black" title={siblings.map(sib => `${formatStudentName(sib)} (${sib.sectionName || 'N/A'}, Gr ${sib.gradeLevel})`).join('\n')}>
                                                {siblings.length} Sibling{siblings.length > 1 ? 's' : ''}
                                              </span>
                                            );
                                          }
                                          return null;
                                        })()}
                                      </div>
                                      {(() => {
                                        const siblings = getSiblingsForStudent(student);
                                        if (siblings.length > 0) {
                                          return (
                                            <div className="text-[9px] text-purple-700 font-heavy mt-1.5 max-w-sm flex flex-wrap items-center gap-1">
                                              <span className="shrink-0 bg-purple-100 px-1 py-0.5 rounded font-black text-[8px] tracking-wide">SIBLINGS:</span>
                                              {siblings.map(sib => (
                                                <span
                                                  key={sib.id}
                                                  className="inline-flex items-center gap-1 bg-purple-50 border border-purple-200 rounded px-1.5 py-0.5 text-[9px] font-bold text-purple-800"
                                                >
                                                  <span className="truncate max-w-[140px]">{formatStudentName(sib)}</span>
                                                  {canManageSiblingCoverage && (
                                                    <button
                                                      type="button"
                                                      onClick={() => openDeleteSiblingTagModal(student, sib, sib.id)}
                                                      className="p-0.5 text-rose-500 hover:text-rose-700 hover:bg-rose-100 rounded transition-colors"
                                                      title={`Delete sibling tag for ${formatStudentName(sib)}`}
                                                    >
                                                      <X size={10} />
                                                    </button>
                                                  )}
                                                </span>
                                              ))}
                                            </div>
                                          );
                                        }
                                        return null;
                                      })()}
                                    </div>
                                  </div>
                                </td>
                                <td className="px-5 py-4 whitespace-nowrap text-center">
                                  <div className="flex flex-col items-center justify-center gap-2">
                                    <span className="px-2 py-0.5 inline-block bg-slate-100 text-black rounded text-[10px] font-bold uppercase tracking-wider">{student.sectionName || 'N/A'}</span>
                                    <span className="text-[10px] text-black block font-bold">Grade {student.gradeLevel || 'N/A'}</span>
                                  </div>
                                </td>
                                {fees.filter(f => f.status === 'active').map(fee => {
                                  const feeLedger = studentPTALedger[student.id]?.[fee.id];
                                  const amountPaid = feeLedger?.paid || 0;
                                  return (
                                    <td key={fee.id} className="px-5 py-4 whitespace-nowrap text-center">
                                      {feeLedger?.payments?.some(p => p.coveredBySibling) ? (
                                        <span className="text-[10px] bg-purple-100 text-purple-800 px-2 py-0.5 rounded font-extrabold uppercase tracking-wider border border-purple-200">Sibling Waiver</span>
                                      ) : (
                                        <span className="text-sm font-bold text-black">₱{amountPaid.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
                                      )}
                                    </td>
                                  )
                                })}
                                <td className="px-5 py-4 whitespace-nowrap text-center">
                                  <span className="text-sm font-bold text-black">₱{totalTarget.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
                                </td>
                                <td className="px-5 py-4 whitespace-nowrap text-center bg-indigo-50/10">
                                  <span className="text-lg font-black text-indigo-700">₱{totalPaid.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
                                </td>
                                <td className="px-5 py-4 whitespace-nowrap text-center bg-rose-50/10">
                                  <span className={`text-sm font-black ${remainingBalance > 0 ? 'text-rose-600' : 'text-black'}`}>₱{remainingBalance.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
                                </td>
                                <td className="px-5 py-4 whitespace-nowrap text-center">
                                  {isFullySettled ? (
                                    <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 text-black rounded-full text-[10px] font-heavy tracking-wider">
                                      <CheckCircle2 size={12} className="text-black" /> Cleared
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 text-black rounded-full text-[10px] font-heavy tracking-wider">
                                      Active Balance
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </React.Fragment>
                      );
                    })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ---------------- VIEW B: PTA FEES CONFIGURATION & SETUP ---------------- */}
        {ptaTab === 'setup' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            
            {/* Left Panel: Create or Edit PTA Fee configurations (Only for active Admin) */}
            <div className="lg:col-span-1 space-y-6">
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider">PTArs Contributions Template</h3>
                  <div className="bg-amber-100 text-amber-800 text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded tracking-widest flex items-center gap-1">
                    <Sparkles size={10} /> Voluntary Check
                  </div>
                </div>

                {isSystemAdmin ? (
                  <form onSubmit={handleSaveFeeSetup} className="space-y-4">
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Contribution Item Name</label>
                      <input 
                        type="text" 
                        placeholder="e.g. Annual PTA Support Fund, General Projects"
                        value={feeFormName}
                        onChange={(e) => setFeeFormName(e.target.value)}
                        className="p-2.5 w-full bg-slate-50 border border-slate-200 rounded-xl text-xs font-heavy text-slate-800"
                        required
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Voluntary Amount (₱)</label>
                        <input 
                          type="number" 
                          min="0"
                          placeholder="e.g. 150"
                          value={feeFormAmount || ''}
                          onChange={(e) => setFeeFormAmount(Number(e.target.value))}
                          className="p-2.5 w-full bg-slate-50 border border-slate-200 rounded-xl text-xs font-heavy text-slate-800 font-mono"
                          required
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">School Year</label>
                        <input 
                          type="text" 
                          placeholder="e.g. 2025-2026"
                          value={feeFormYear}
                          onChange={(e) => setFeeFormYear(e.target.value)}
                          className="p-2.5 w-full bg-slate-50 border border-slate-200 rounded-xl text-xs font-heavy text-slate-800 font-mono"
                          required
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Applies To</label>
                        <select 
                          value={feeFormSemester}
                          onChange={(e) => setFeeFormSemester(e.target.value as any)}
                          className="p-2.5 w-full bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
                        >
                          <option value="Full Year">Full Year</option>
                          <option value="1st Semester">1st Semester</option>
                          <option value="2nd Semester">2nd Semester</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Initial Status</label>
                        <select 
                          value={feeFormStatus}
                          onChange={(e) => setFeeFormStatus(e.target.value as any)}
                          className="p-2.5 w-full bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
                        >
                          <option value="active">Active (Visible)</option>
                          <option value="inactive">Inactive (Hidden)</option>
                        </select>
                      </div>
                    </div>

                    {/* Sibling Waiver Setup Checkbox */}
                    <div className="flex items-start space-x-2 bg-slate-50 p-2.5 border border-slate-200 rounded-xl">
                      <input 
                        type="checkbox" 
                        id="setupAllowSiblingCoverage"
                        checked={feeFormAllowSiblingCoverage}
                        onChange={(e) => setFeeFormAllowSiblingCoverage(e.target.checked)}
                        className="w-4 h-4 text-indigo-600 border-slate-300 rounded focus:ring-indigo-500 cursor-pointer mt-0.5"
                      />
                      <label htmlFor="setupAllowSiblingCoverage" className="text-xs font-black text-slate-700 cursor-pointer select-none">
                        Allow Sibling Payment Coverage
                        <span className="text-[10px] text-slate-400 font-normal block leading-tight mt-0.5">Siblings are exempt once one family member contributes to this item.</span>
                      </label>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Description / PTA Target Scope</label>
                      <textarea 
                        rows={3}
                        placeholder="Purpose of contribution, project description, general terms..."
                        value={feeFormDescription}
                        onChange={(e) => setFeeFormDescription(e.target.value)}
                        className="p-2.5 w-full bg-slate-50 border border-slate-200 rounded-xl text-xs font-heavy text-slate-800"
                      />
                    </div>

                    <div className="pt-2">
                      <button 
                        type="submit"
                        className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 transition-all rounded-xl text-xs font-black text-white uppercase tracking-widest flex items-center justify-center gap-1.5 shadow-md"
                      >
                        <Check size={14} className="stroke-2" />
                        {editingFee ? "Update official Fee entry" : "Create official Fee entry"}
                      </button>
                    </div>

                    {editingFee && (
                      <button 
                        type="button"
                        onClick={() => {
                          setEditingFee(null);
                          setFeeFormName('');
                          setFeeFormAmount(0);
                          setFeeFormDescription('');
                          setFeeFormSemester('Full Year');
                          setFeeFormStatus('active');
                          setFeeFormAllowSiblingCoverage(true);
                        }}
                        className="w-full py-2 bg-slate-100 text-slate-500 text-xs font-bold rounded-lg hover:bg-slate-200"
                      >
                        Cancel Editing
                      </button>
                    )}
                  </form>
                ) : (
                  <div className="p-4 bg-slate-100 border border-slate-200 rounded-xl text-slate-500 text-xs font-bold text-center space-y-1">
                    <ShieldAlert className="mx-auto text-slate-400" size={24} />
                    <p>Setup Management Locked</p>
                    <p className="text-[10px] font-medium font-normal text-slate-400">Only authorized System Administrators can encode official voluntary school fund configurations.</p>
                  </div>
                )}
              </div>

              {/* Assigned Teachers registry config */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
                <div className="border-b border-slate-100 pb-3 flex items-center space-x-1.5">
                  <Users size={16} className="text-emerald-600" />
                  <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider">Assigned Teachers (View All PTA Fees)</h3>
                </div>

                {isSuperAdmin ? (
                  <form onSubmit={handleAssignPtaTeacher} className="space-y-3">
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Select teacher to grant full view access</label>
                      <select
                        value={selectedTeacherToAssign}
                        onChange={(e) => {
                          setSelectedTeacherToAssign(e.target.value);
                          if (e.target.value) setNewAssignedTeacherEmail('');
                        }}
                        className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                      >
                        <option value="">— Select registered teacher —</option>
                        {schoolTeachers.map(t => (
                          <option key={t.uid} value={(t.email || '').toLowerCase()}>
                            {t.displayName || t.email} ({t.email})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="email"
                        placeholder="or type teacher email..."
                        value={newAssignedTeacherEmail}
                        onChange={(e) => {
                          setNewAssignedTeacherEmail(e.target.value);
                          if (e.target.value) setSelectedTeacherToAssign('');
                        }}
                        className="flex-1 p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 lowercase placeholder-slate-400"
                      />
                      <button
                        type="submit"
                        disabled={!selectedTeacherToAssign && !newAssignedTeacherEmail.trim()}
                        className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 text-white rounded-xl text-xs font-bold transition-all"
                      >
                        Assign
                      </button>
                    </div>
                  </form>
                ) : null}

                <div className="space-y-2 max-h-48 overflow-y-auto pt-1">
                  {assignedTeacherEmails.length === 0 ? (
                    <p className="text-[10px] text-slate-400 italic">No assigned viewer teachers yet.</p>
                  ) : (
                    assignedTeacherEmails.map(email => (
                      <div key={email} className="flex justify-between items-center bg-slate-50 px-3 py-2 border border-slate-100 rounded-xl">
                        <span className="text-xs font-medium text-slate-700 font-mono truncate">{email}</span>
                        {isSuperAdmin ? (
                          <button
                            type="button"
                            onClick={() => setAssignedTeacherToRemove(email)}
                            className="p-1 hover:bg-rose-50 text-rose-600 rounded transition-all"
                            title="Remove assigned teacher access"
                          >
                            <Trash2 size={13} />
                          </button>
                        ) : null}
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Authorized Cashiers registry config */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
                <div className="border-b border-slate-100 pb-3 flex items-center space-x-1.5">
                  <UserCheck size={16} className="text-slate-600" />
                  <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider">Authorized Finance Cashiers</h3>
                </div>

                {isSuperAdmin ? (
                  <form onSubmit={handleAddCashier} className="space-y-3">
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Add staff email as Cashier</label>
                      <div className="flex gap-2">
                        <input 
                          type="email" 
                          placeholder="e.g. clerk@deped.gov.ph"
                          value={newCashierEmail}
                          onChange={(e) => setNewCashierEmail(e.target.value)}
                          className="flex-1 p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 lowercase placeholder-slate-400"
                          required
                        />
                        <button 
                          type="submit" 
                          className="px-3 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold transition-all hover:bg-black"
                        >
                          Add
                        </button>
                      </div>
                    </div>
                  </form>
                ) : null}

                {/* Cashier List */}
                <div className="space-y-2 max-h-48 overflow-y-auto pt-1">
                  {cashierEmails.length === 0 ? (
                    <p className="text-[10px] text-slate-400 italic">No custom cashier emails. Only overall Admins can collect school-wide.</p>
                  ) : (
                    cashierEmails.map(email => (
                      <div key={email} className="flex justify-between items-center bg-slate-50 px-3 py-2 border border-slate-100 rounded-xl">
                        <span className="text-xs font-medium text-slate-700 font-mono truncate">{email}</span>
                        {isSuperAdmin ? (
                          <button 
                            type="button"
                            onClick={() => handleRemoveCashier(email)}
                            className="p-1 hover:bg-rose-50 text-rose-600 rounded transition-all"
                            title="Deauthorize cashier"
                          >
                            <Trash2 size={13} />
                          </button>
                        ) : null}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Right Panel: Official fees template configured database overview */}
            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
              <div className="px-5 py-4 bg-slate-50/50 border-b border-slate-200 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                <div>
                  <h3 className="text-sm font-black text-slate-800 uppercase tracking-wider">Registered Voluntary PTA Fee Entries</h3>
                  <p className="text-[11px] font-semibold text-slate-500">Official configurations encoded per school year/semester</p>
                </div>
                {isSystemAdmin && fees.length > 0 && (
                  <button
                    onClick={handleDeleteAllFees}
                    className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-sm transition-all flex items-center gap-1.5 hover:shadow-indigo-100"
                    title="Permanently core clear all registered voluntary fee entries"
                  >
                    <Trash2 size={13} />
                    Delete All
                  </button>
                )}
              </div>

              <div className="divide-y divide-slate-100">
                {fees.length === 0 ? (
                  <div className="p-10 text-center text-slate-400 space-y-2">
                    <Coins size={36} className="mx-auto text-slate-300" />
                    <p className="text-xs font-black">No official PTA contributions setups currently configured</p>
                    <p className="text-[10px] font-normal text-slate-400">Manage the portal templates to record receipts.</p>
                  </div>
                ) : (
                  fees.map(fee => (
                    <div key={fee.id} className="p-5 hover:bg-slate-50/50 transition-colors flex justify-between items-start flex-col sm:flex-row gap-4">
                      <div className="space-y-2 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-lg font-black text-indigo-700 font-mono">₱{fee.amount}</span>
                          <span className="px-2 py-0.5 bg-slate-100 text-slate-600 rounded text-[10px] font-black uppercase tracking-widest">{fee.semester}</span>
                          <span className="px-2 py-0.5 bg-indigo-50 text-indigo-700 rounded text-[10px] font-black uppercase tracking-widest font-mono">SY {fee.schoolYear}</span>
                          
                          {fee.status === 'active' ? (
                            <span className="px-2.5 py-0.5 bg-emerald-100 text-emerald-800 rounded-full text-[9px] font-heavy tracking-wider">active</span>
                          ) : (
                            <span className="px-2.5 py-0.5 bg-slate-100 text-slate-500 rounded-full text-[9px] font-heavy tracking-wider">inactive</span>
                          )}

                          {fee.allowSiblingCoverage !== false ? (
                            <span className="px-2.5 py-0.5 bg-purple-100 text-purple-800 border border-purple-200/50 rounded-full text-[9px] font-heavy tracking-wider font-mono flex items-center gap-0.5">
                              ✓ Sibling Waiver Allowed
                            </span>
                          ) : (
                            <span className="px-2.5 py-0.5 bg-slate-50 text-slate-400 border border-slate-200/50 rounded-full text-[9px] font-heavy tracking-wider font-mono flex items-center gap-0.5">
                              ✗ Sibling Waiver Disabled
                            </span>
                          )}
                        </div>
                        <div>
                          <h4 className="text-xs font-black text-slate-800">{fee.name}</h4>
                          <p className="text-xs text-slate-500 font-medium mt-1 pr-4 leading-relaxed">{fee.description || 'No description provided.'}</p>
                        </div>
                        <div className="text-[10px] font-bold text-slate-400">
                          Encoded by: <span className="font-mono text-slate-600">{fee.createdBy}</span>
                        </div>
                      </div>

                      {/* Config actions */}
                      {isSystemAdmin && (
                        <div className="flex items-center space-x-1 shrink-0 self-end sm:self-start">
                          <button 
                            onClick={() => handleToggleFeeStatus(fee)}
                            className={`px-2 py-1 text-[10px] font-extrabold rounded-lg border transition-all ${fee.status === 'active' ? 'bg-amber-50 hover:bg-amber-100 text-amber-700 border-amber-200' : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'}`}
                            title="Turn on/off visibility"
                          >
                            {fee.status === 'active' ? 'Deactivate' : 'Activate'}
                          </button>
                          <button 
                            onClick={() => {
                              setEditingFee(fee);
                              setFeeFormName(fee.name);
                              setFeeFormAmount(fee.amount);
                              setFeeFormDescription(fee.description || '');
                              setFeeFormYear(fee.schoolYear);
                              setFeeFormSemester(fee.semester);
                              setFeeFormStatus(fee.status);
                              setFeeFormAllowSiblingCoverage(fee.allowSiblingCoverage !== false);
                              setShowFeeModal(true);
                              document.getElementById('pta-fees-portal')?.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition-all"
                            title="Edit general meta details"
                          >
                            <Edit2 size={13} />
                          </button>
                          <button 
                            onClick={() => handleDeleteFee(fee)}
                            className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg transition-all"
                            title="Permanently remove template"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* ---------------- VIEW C: COMPREHENSIVE TRANSPARENCY REPORTS ---------------- */}
        {ptaTab === 'reports' && (
          <div className="space-y-6">
            <section className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-sm font-black uppercase tracking-wider text-slate-900">Financial Reports Generator</h2><p className="text-xs text-slate-500 mt-1">Generate learner, section, and school-wide PTA financial standing reports.</p></div>
                <div className="flex flex-wrap gap-2"><button type="button" onClick={() => setShowFinancialPrintPreview(true)} className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-900 cursor-pointer text-white text-xs font-bold flex items-center gap-2 transition-colors"><Printer size={14}/> Print</button><button onClick={handleExportFinancialExcel} className="px-3 py-2 rounded-lg bg-emerald-700 text-white text-xs font-bold flex items-center gap-2"><FileSpreadsheet size={14}/> Export XLSX</button><button onClick={handleExportFinancialPDF} className="px-3 py-2 rounded-lg bg-indigo-700 text-white text-xs font-bold flex items-center gap-2"><Download size={14}/> Export PDF</button></div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <label className="text-[11px] font-bold text-slate-600">Report Type<select value={repReportType} onChange={e => setRepReportType(e.target.value as any)} className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-xs"><option value="individual">Individual Learner</option><option value="section">Per-Section</option><option value="school">School-Wide Summary</option></select></label>
                <label className="text-[11px] font-bold text-slate-600">School Year<select value={repSchoolYear} onChange={e => {setRepSchoolYear(e.target.value); setRepFeeId('all');}} className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-xs">{schoolYears.map(yr => <option key={yr} value={yr}>{yr}</option>)}</select></label>
                <label className="text-[11px] font-bold text-slate-600">Grade Level<select value={repGradeLevel} onChange={e => {setRepGradeLevel(e.target.value); setRepSectionId(hasSchoolWidePtaAccess ? 'all' : reportVisibleSections[0]?.id || 'all'); setRepLearnerId('');}} className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-xs"><option value="all">All Grade Levels</option>{Array.from<string>(new Set(reportVisibleSections.map(sec => String(sec.gradeLevel)))).sort((a, b) => compareGradeLevels(a, b)).map(g => <option key={g} value={g}>Grade {g}</option>)}</select></label>
                <label className="text-[11px] font-bold text-slate-600">Section<select value={repSectionId} onChange={e => {setRepSectionId(e.target.value); setRepLearnerId('');}} className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-xs">{hasSchoolWidePtaAccess && <option value="all">All Sections</option>}{reportVisibleSections.filter(sec => repGradeLevel === 'all' || String(sec.gradeLevel) === repGradeLevel).map(sec => <option key={sec.id} value={sec.id}>Grade {sec.gradeLevel} - {sec.name}</option>)}</select></label>
                <label className="text-[11px] font-bold text-slate-600">Contribution Program<select value={repFeeId} onChange={e => setRepFeeId(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-xs"><option value="all">All Programs</option>{fees.filter(f => f.schoolYear === repSchoolYear).map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
              </div>
              {repReportType === 'individual' && <label className="block text-[11px] font-bold text-slate-600 max-w-xl">Select Learner<select value={repLearnerId} onChange={e => setRepLearnerId(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2.5 text-xs"><option value="">Select learner...</option>{reportLedger.map(row => <option key={row.student.id} value={row.student.id}>{formatStudentName(row.student)} — {row.student.lrn || 'No LRN'}</option>)}</select></label>}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">{[['Learners', reportTotals.learners], ['Fully Paid', reportTotals.fullyPaid], ['Partial Payment', reportTotals.partial], ['Unpaid', reportTotals.unpaid]].map(([label, value]) => <div key={String(label)} className="rounded-xl bg-slate-50 border border-slate-100 p-3"><p className="text-[10px] uppercase font-bold text-slate-500">{label}</p><p className="text-xl font-black text-slate-900">{value}</p></div>)}</div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs"><div><span className="text-slate-500">Expected</span><p className="font-black text-slate-900">{reportMoney(reportTotals.expected)}</p></div><div><span className="text-slate-500">Collections</span><p className="font-black text-emerald-700">{reportMoney(reportTotals.collected)}</p></div><div><span className="text-slate-500">Outstanding</span><p className="font-black text-rose-700">{reportMoney(reportTotals.outstanding)}</p></div><div><span className="text-slate-500">Collection Rate</span><p className="font-black text-indigo-700">{reportTotals.percentage.toFixed(2)}%</p></div></div>
            </section>
            {repReportType === 'individual' && (() => { const selected = reportLedger.find(row => row.student.id === repLearnerId) || reportLedger[0]; return selected ? <section className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4"><div className="border-b border-slate-100 pb-3"><h3 className="text-base font-black text-slate-900">{formatStudentName(selected.student)}</h3><p className="text-xs text-slate-500">LRN: {selected.student.lrn || 'N/A'} · Grade {selected.student.gradeLevel} - {selected.student.sectionName} · SY {repSchoolYear}</p></div><div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs"><div><span className="text-slate-500">Required</span><p className="font-black">{reportMoney(selected.required)}</p></div><div><span className="text-slate-500">Paid</span><p className="font-black text-emerald-700">{reportMoney(selected.paid)}</p></div><div><span className="text-slate-500">Balance</span><p className="font-black text-rose-700">{reportMoney(selected.balance)}</p></div><div><span className="text-slate-500">Status</span><p className="font-black">{selected.status}</p></div></div><div className="overflow-x-auto"><table className="w-full text-xs"><thead className="bg-slate-50"><tr>{['Contribution Program','Required','Paid','Balance','Payment Date','OR Number'].map(h => <th key={h} className="p-3 text-left font-bold text-slate-500">{h}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{selected.rows.flatMap(r => r.history.length ? r.history.map((pay, i) => <tr key={`${pay.id}-${i}`}><td className="p-3 font-semibold">{r.fee.name}</td><td className="p-3">{reportMoney(r.required)}</td><td className="p-3 text-emerald-700">{reportMoney(pay.amountPaid)}</td><td className="p-3">{reportMoney(r.balance)}</td><td className="p-3">{pay.paymentDate || '—'}</td><td className="p-3 font-mono">{pay.orNumber || 'N/A'}</td></tr>) : [<tr key={r.fee.id}><td className="p-3 font-semibold">{r.fee.name}{r.covered ? <span className="ml-1 text-[9px] font-bold text-purple-600 uppercase">Sibling Covered</span> : null}</td><td className="p-3">{reportMoney(r.required)}</td><td className="p-3">{reportMoney(0)}</td><td className={r.covered ? 'p-3 text-emerald-700' : 'p-3 text-rose-700'}>{reportMoney(r.balance)}</td><td className="p-3">{r.covered ? 'Covered by higher-grade sibling' : '—'}</td><td className="p-3">{r.covered ? 'Sibling Coverage' : '—'}</td></tr>])}</tbody></table></div></section> : <p className="p-8 text-center text-sm text-slate-500 bg-white rounded-xl">No learner records found for the selected filters.</p>; })()}
            {repReportType === 'section' && <section className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-10 overflow-x-auto"><div className="pb-8"><h3 className="text-sm font-black mb-1 text-center">SECTION SUMMARY</h3><p className="text-xs text-slate-500 mb-4">{hasSchoolWidePtaAccess ? <>Showing {repGradeLevel === 'all' ? 'all grade levels' : `Grade ${repGradeLevel}`} {repSectionId === 'all' ? 'by section' : 'for the selected section'}, including sections with no currently enrolled learners.</> : <>Showing only your assigned section{reportVisibleSections.length === 1 ? '' : 's'} for {repGradeLevel === 'all' ? 'all grade levels' : `Grade ${repGradeLevel}`}; other sections are not visible.</>}</p><table className="w-full text-xs"><thead className="bg-slate-50"><tr>{['Grade / Section','Learners','Fully Paid','Partial','Unpaid','Expected PTA Fees','PTA Fees Collected','Outstanding PTA Fees','Collection %'].map(h => <th key={h} className="p-3 text-left font-bold text-slate-500">{h}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{reportSectionRows.map(r => <tr key={r.sec.id}><td className="p-3 font-bold">Grade {r.sec.gradeLevel} - {r.sec.name}</td><td className="p-3">{r.learners}</td><td className="p-3">{r.fullyPaid}</td><td className="p-3">{r.partial}</td><td className="p-3">{r.unpaid}</td><td className="p-3">{reportMoney(r.expected)}</td><td className="p-3 text-emerald-700">{reportMoney(r.collected)}</td><td className="p-3 text-rose-700">{reportMoney(r.outstanding)}</td><td className="p-3 font-bold">{r.percentage.toFixed(2)}%</td></tr>)}</tbody></table></div><div className="pt-2"><h4 className="text-xs font-black uppercase tracking-wide mb-4 text-center">PTA FEES BREAKDOWN PER SECTION</h4><p className="text-[11px] text-slate-500 mb-3">Each PTA fee is displayed in its own column. Each cell shows collected amount / expected amount.</p><table className="min-w-full w-full text-xs"><thead className="bg-slate-50"><tr><th className="p-3 text-left font-bold text-slate-500">Grade / Section</th><th className="p-3 text-left font-bold text-slate-500">Learners</th>{reportFees.map(fee => <th key={fee.id} className="p-3 text-right font-bold text-slate-600 min-w-[150px]">{fee.name}<span className="block text-[9px] font-medium text-slate-400">Collected / Expected</span></th>)}<th className="p-3 text-right font-bold text-slate-500">Total Collected</th><th className="p-3 text-right font-bold text-slate-500">Total Expected</th><th className="p-3 text-right font-bold text-slate-500">Outstanding</th><th className="p-3 text-right font-bold text-slate-500">Collection %</th></tr></thead><tbody className="divide-y divide-slate-100">{reportSectionRows.map(sectionRow => <tr key={sectionRow.sec.id}><td className="p-3 font-semibold whitespace-nowrap">Grade {sectionRow.sec.gradeLevel} - {sectionRow.sec.name}</td><td className="p-3">{sectionRow.learners}</td>{reportFees.map(fee => { const feeRow = reportSectionFeeRows.find(row => row.sec.id === sectionRow.sec.id && row.fee.id === fee.id); return <td key={`${sectionRow.sec.id}-${fee.id}`} className="p-3 text-right whitespace-nowrap"><span className="font-semibold text-emerald-700">{reportMoney(feeRow?.collected || 0)}</span><span className="text-slate-400"> / {reportMoney(feeRow?.expected || 0)}</span></td>; })}<td className="p-3 text-right font-bold text-emerald-700">{reportMoney(sectionRow.collected)}</td><td className="p-3 text-right">{reportMoney(sectionRow.expected)}</td><td className="p-3 text-right font-semibold text-rose-700">{reportMoney(sectionRow.outstanding)}</td><td className="p-3 text-right font-bold">{sectionRow.percentage.toFixed(2)}%</td></tr>)}</tbody></table></div></section>}
            {repReportType === 'school' && <section className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-10"><div className="pb-8"><h3 className="text-sm font-black mb-1 text-center">SECTION SUMMARY</h3><p className="text-xs text-slate-600">Summary of {reportTotals.learners} learners across the authorized report scope for {repSchoolYear}.</p><div className="overflow-x-auto mt-4"><table className="w-full text-xs"><thead className="bg-slate-50"><tr>{['Grade / Section','Learners','Fully Paid','Partial','Unpaid','Expected','Collections','Outstanding','Collection %'].map(h => <th key={h} className="p-3 text-left font-bold text-slate-500">{h}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{reportSectionRows.map(r => <tr key={r.sec.id}><td className="p-3 font-bold">Grade {r.sec.gradeLevel} - {r.sec.name}</td><td className="p-3">{r.learners}</td><td className="p-3">{r.fullyPaid}</td><td className="p-3">{r.partial}</td><td className="p-3">{r.unpaid}</td><td className="p-3">{reportMoney(r.expected)}</td><td className="p-3 text-emerald-700">{reportMoney(r.collected)}</td><td className="p-3 text-rose-700">{reportMoney(r.outstanding)}</td><td className="p-3 font-bold">{r.percentage.toFixed(2)}%</td></tr>)}</tbody></table></div></div><div className="pt-2 overflow-x-auto"><h4 className="text-xs font-black uppercase tracking-wide mb-3 text-center">PTA FEES BREAKDOWN PER SECTION</h4><p className="text-[11px] text-slate-500 mb-3">Each PTA fee is displayed in its own column. Each cell shows collected amount / expected amount.</p><table className="min-w-full w-full text-xs"><thead className="bg-slate-50"><tr><th className="p-3 text-left font-bold text-slate-500">Grade / Section</th><th className="p-3 text-left font-bold text-slate-500">Learners</th>{reportFees.map(fee => <th key={fee.id} className="p-3 text-right font-bold text-slate-600 min-w-[150px]">{fee.name}<span className="block text-[9px] font-medium text-slate-400">Collected / Expected</span></th>)}<th className="p-3 text-right font-bold text-slate-500">Total Collected</th><th className="p-3 text-right font-bold text-slate-500">Total Expected</th><th className="p-3 text-right font-bold text-slate-500">Outstanding</th><th className="p-3 text-right font-bold text-slate-500">Collection %</th></tr></thead><tbody className="divide-y divide-slate-100">{reportSectionRows.map(sectionRow => <tr key={sectionRow.sec.id}><td className="p-3 font-semibold whitespace-nowrap">Grade {sectionRow.sec.gradeLevel} - {sectionRow.sec.name}</td><td className="p-3">{sectionRow.learners}</td>{reportFees.map(fee => { const feeRow = reportSectionFeeRows.find(row => row.sec.id === sectionRow.sec.id && row.fee.id === fee.id); return <td key={`${sectionRow.sec.id}-${fee.id}`} className="p-3 text-right whitespace-nowrap"><span className="font-semibold text-emerald-700">{reportMoney(feeRow?.collected || 0)}</span><span className="text-slate-400"> / {reportMoney(feeRow?.expected || 0)}</span></td>; })}<td className="p-3 text-right font-bold text-emerald-700">{reportMoney(sectionRow.collected)}</td><td className="p-3 text-right">{reportMoney(sectionRow.expected)}</td><td className="p-3 text-right font-semibold text-rose-700">{reportMoney(sectionRow.outstanding)}</td><td className="p-3 text-right font-bold">{sectionRow.percentage.toFixed(2)}%</td></tr>)}</tbody></table></div></section>}
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-900">PTA contributions are voluntary. Financial standing is provided for transparency and must not be used to restrict enrollment, attendance, school records, or learner services.</div>
          </div>
        )}

        {/* ---------------- VIEW D: TRANS-PARENT & AUDITING CHRONICLE ---------------- */}
        {ptaTab === 'all-payments' && (
          <div className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
              <div className="flex justify-between items-center border-b border-slate-100 pb-3 flex-wrap gap-2">
                <div>
                  <h3 className="text-sm font-black text-slate-800 uppercase tracking-wider">All PTA Payments</h3>
                  <p className="text-[11px] font-semibold text-slate-500">List of all collected payments across all school years.</p>
                </div>
                {isSystemAdmin && (
                  <button
                    onClick={handleClearAllPayments}
                    className="text-[9px] font-black uppercase tracking-wider text-white bg-rose-600 hover:bg-rose-700 px-3 py-1.5 rounded flex items-center gap-1.5 transition-colors border border-rose-700"
                  >
                    <Trash2 size={11} />
                    Delete ALL Payments (Reset OR Count)
                  </button>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="px-5 py-3 text-left text-xs font-bold text-slate-400 uppercase tracking-widest">O.R.</th>
                      <th className="px-5 py-3 text-left text-xs font-bold text-slate-400 uppercase tracking-widest">Student</th>
                      <th className="px-5 py-3 text-left text-xs font-bold text-slate-400 uppercase tracking-widest">Fee</th>
                      <th className="px-5 py-3 text-center text-xs font-bold text-slate-400 uppercase tracking-widest">Amount</th>
                      <th className="px-5 py-3 text-center text-xs font-bold text-slate-400 uppercase tracking-widest">SY</th>
                    </tr>
                  </thead>
                  <tbody className="bg-white divide-y divide-slate-100 font-semibold text-slate-700">
                    {payments.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-5 py-10 text-center text-xs text-slate-400 font-bold">
                          No payments recorded.
                        </td>
                      </tr>
                    ) : (
                      payments.map(p => (
                        <tr key={p.id} className="text-xs hover:bg-slate-50">
                          <td className="px-5 py-3 font-mono font-bold text-slate-700">
                            <button
                              type="button"
                              onClick={() => setShowReceipt(p)}
                              className="text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 px-2 py-0.5 rounded border border-indigo-100 transition-colors cursor-pointer"
                              title="View Official Receipt"
                            >
                              {p.orNumber}
                            </button>
                          </td>
                          <td className="px-5 py-3">
                            <div className="font-black text-slate-800">{p.studentName}</div>
                            {p.coveredBySibling && p.coveredBySiblingPayeeName && (
                              <div className="text-[10px] text-indigo-600 font-bold mt-0.5">
                                Covered by sibling: {p.coveredBySiblingPayeeName}
                              </div>
                            )}
                            {p.coveredSiblings && p.coveredSiblings.length > 0 && (
                              <div className="text-[10px] text-purple-600 font-bold mt-0.5">
                                Covers sibling(s): {p.coveredSiblings.map(s => s.name).join(', ')}
                              </div>
                            )}
                          </td>
                          <td className="px-5 py-3 text-indigo-700">{p.feeName}</td>
                          <td className="px-5 py-3 text-center text-emerald-700">
                            {p.coveredBySibling ? (
                              <span className="bg-indigo-50 text-indigo-700 border border-indigo-100 px-2 py-0.5 rounded-full text-[10px] uppercase font-extrabold tracking-wider">
                                Sibling Covered
                              </span>
                            ) : (
                              `₱${p.amountPaid.toLocaleString()}`
                            )}
                          </td>
                          <td className="px-5 py-3 text-center">{p.schoolYear}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ---------------- VIEW D: TRANS-PARENT & AUDITING CHRONICLE ---------------- */}
        {ptaTab === 'audit' && (
          <div className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
              <div className="flex justify-between items-center border-b border-slate-100 pb-3 flex-wrap gap-2">
                <div>
                  <h3 className="text-sm font-black text-slate-800 uppercase tracking-wider">Permanent PTA Fin Audit Chronicle</h3>
                  <p className="text-[11px] font-semibold text-slate-500">Unmodifiable list of actions logged for absolute transparency and compliance with DepEd zero corruption policy</p>
                </div>
                <div className="flex gap-2">
                  {isSuperAdmin && auditLogs.length > 0 && (
                     <button
                       onClick={handleClearAuditLogs}
                       className="text-[9px] font-black uppercase tracking-wider text-rose-600 bg-rose-50 hover:bg-rose-100 px-3 py-1.5 rounded flex items-center gap-1.5 transition-colors border border-rose-100"
                     >
                       <Trash2 size={11} />
                       Clear Audit Log
                     </button>
                  )}
                  <div className="bg-rose-50 border border-rose-100 rounded px-2.5 py-1 flex items-center space-x-1">
                    <ShieldAlert className="text-rose-600" size={13} />
                    <span className="text-[9px] font-black text-rose-800 uppercase tracking-wider">Read Only Log</span>
                  </div>
                </div>
              </div>

              {/* Audit Log Search */}
              <div className="relative">
                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  value={auditSearchQuery}
                  onChange={(e) => setAuditSearchQuery(e.target.value)}
                  placeholder="Search audit logs by action, details, name, email, O.R. number, or date…"
                  className="w-full pl-8 pr-8 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700 placeholder:text-slate-400 placeholder:font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-300"
                />
                {auditSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setAuditSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 transition-colors"
                    title="Clear search"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
              <p className="text-[10px] font-semibold text-slate-400 -mt-2">
                {auditSearchQuery.trim()
                  ? `${filteredAuditLogs.length} of ${auditLogs.length} log(s) match "${auditSearchQuery.trim()}"`
                  : `${auditLogs.length} log(s) recorded`}
              </p>

              {/* Log Timeline Container */}
              <div className="space-y-4 max-h-[500px] overflow-y-auto pr-2 divide-y divide-slate-100">
                {filteredAuditLogs.length === 0 ? (
                  <div className="p-10 text-center text-slate-400 space-y-1">
                    <Clock size={32} className="mx-auto text-slate-300" />
                    <p className="text-xs font-bold">
                      {auditLogs.length === 0
                        ? 'No transactions or modifications have been captured yet.'
                        : `No audit entries match "${auditSearchQuery.trim()}". Try a different keyword.`}
                    </p>
                  </div>
                ) : (
                  filteredAuditLogs.map(log => {
                    const associatedPayments = log.actionType === 'payment_record' ? getPaymentsForLog(log.details) : [];
                    return (
                      <div key={log.id} className="pt-4 flex items-start space-x-3 text-xs">
                        <div className="mt-0.5">
                          {log.actionType.startsWith('fee_') ? (
                            <div className="p-1.5 bg-amber-50 rounded text-amber-700 border border-amber-100"><Layers size={14} /></div>
                          ) : log.actionType === 'payment_void' ? (
                            <div className="p-1.5 bg-rose-50 rounded text-rose-700 border border-rose-100"><ShieldAlert size={14} /></div>
                          ) : (
                            <div className="p-1.5 bg-emerald-50 rounded text-emerald-700 border border-emerald-100"><Coins size={14} /></div>
                          )}
                        </div>
                        <div className="space-y-1 flex-1">
                          <div className="flex justify-between items-center">
                            <span className="font-extrabold uppercase text-[10px] text-slate-500 tracking-wider">
                              {log.actionType.replace(/_/g, ' ')}
                            </span>
                            <span className="font-mono text-[10px] text-slate-400 font-bold bg-slate-100 px-1.5 py-0.5 rounded">
                              {new Date(log.timestamp).toLocaleString()}
                            </span>
                          </div>
                          <p className="text-slate-800 font-bold leading-relaxed">{log.details}</p>
                          <div className="text-[10px] font-semibold text-slate-400">
                            Performed by: <span className="font-mono text-slate-600 font-heavy">{log.performedByEmail}</span> ({log.performedByName})
                          </div>
                        </div>
                        {isSuperAdmin && log.actionType === 'payment_record' && associatedPayments.length > 0 && (
                          <div className="self-center pl-2">
                            <button
                              onClick={() => handleVoidPaymentsFromAudit(associatedPayments, log)}
                              className="p-1.5 text-rose-600 hover:text-rose-800 hover:bg-rose-50 rounded-lg transition-all border border-transparent hover:border-rose-100 flex items-center justify-center shadow-sm hover:shadow"
                              title="Void this payment transaction and revert learner paid status"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {/* ---------------- VIEW E: ALL SIBLING COVERAGE TAGS PAGE ---------------- */}
        {ptaTab === 'siblings' && (
          <div className="space-y-6">
            {/* Header & KPI Metrics */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">Learners with Sibling Tags</span>
                  <p className="text-2xl font-black text-slate-900 mt-1">{siblingCoverageRows.length}</p>
                </div>
                <div className="w-10 h-10 bg-purple-50 text-purple-600 rounded-xl flex items-center justify-center border border-purple-100">
                  <Users size={20} />
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">Active Sibling Coverage Tags</span>
                  <p className="text-2xl font-black text-purple-700 mt-1">{totalSiblingTagsCount}</p>
                </div>
                <div className="w-10 h-10 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center border border-indigo-100">
                  <CheckCircle2 size={20} />
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">Recorded Sibling Waivers</span>
                  <p className="text-2xl font-black text-emerald-700 mt-1">{siblingCoverageWaiverRecords.length}</p>
                </div>
                <div className="w-10 h-10 bg-emerald-50 text-emerald-600 rounded-xl flex items-center justify-center border border-emerald-100">
                  <CreditCard size={20} />
                </div>
              </div>
            </div>

            {/* Manual Sibling Tagging Card — Advisers & System Admins ONLY */}
            {canManageSiblingCoverage && (
              <div className="bg-white border border-purple-200/80 rounded-2xl p-5 shadow-sm space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-purple-100 pb-3">
                  <div>
                    <h3 className="text-sm font-black text-slate-900 uppercase tracking-wider flex items-center gap-2">
                      <Plus size={16} className="text-purple-600" />
                      Manually Tag Sibling Pair
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Only <strong className="text-slate-700">Section Advisers</strong> and <strong className="text-slate-700">System Administrators</strong> can tag siblings. Automatic matching by contact number or address is turned off.
                    </p>
                  </div>
                  <span className="px-2.5 py-1 bg-purple-50 text-purple-700 border border-purple-200 rounded-lg text-[10px] font-black uppercase tracking-wider shrink-0">
                    {isSuperAdmin ? 'System Admin Scope' : 'Section Adviser Scope'}
                  </span>
                </div>

                {manualTagStatus && (
                  <div className={`px-4 py-2.5 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${
                    manualTagStatus.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}>
                    <span>{manualTagStatus.text}</span>
                    <button
                      type="button"
                      onClick={() => setManualTagStatus(null)}
                      className="p-0.5 opacity-60 hover:opacity-100"
                    >
                      <X size={14} />
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                  {/* Learner 1 Picker */}
                  <div className="lg:col-span-5 space-y-2 relative">
                    <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">
                      1. Select Learner {isSuperAdmin ? '(School-Wide)' : '(Your Advised Section)'}
                    </label>
                    {manualTagPrimaryStudent ? (
                      <div className="flex items-center justify-between gap-2 px-3 py-2.5 bg-purple-50 border border-purple-200 rounded-xl">
                        <div className="min-w-0">
                          <p className="text-xs font-black text-purple-950 truncate">{formatStudentName(manualTagPrimaryStudent)}</p>
                          <p className="text-[10px] font-bold text-purple-700">
                            Grade {manualTagPrimaryStudent.gradeLevel || 'N/A'} - {manualTagPrimaryStudent.sectionName || 'N/A'} • LRN: {manualTagPrimaryStudent.lrn || 'Missing'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setManualTagPrimaryStudent(null);
                            setManualTagPrimaryQuery('');
                          }}
                          className="p-1 text-purple-600 hover:bg-purple-100 rounded-lg shrink-0"
                          title="Change learner"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ) : (
                      <div className="relative">
                        <Search size={14} className="absolute left-3 top-3 text-slate-400" />
                        <input
                          type="text"
                          value={manualTagPrimaryQuery}
                          onChange={(e) => setManualTagPrimaryQuery(e.target.value)}
                          placeholder="Type learner name or LRN..."
                          className="pl-9 pr-3 py-2.5 w-full bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 placeholder-slate-400 focus:bg-white focus:border-purple-500 outline-none"
                        />
                        {manualTagPrimaryQuery.trim() !== '' && (
                          <div className="absolute z-40 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-xl max-h-52 overflow-y-auto divide-y divide-slate-100">
                            {(() => {
                              const q = manualTagPrimaryQuery.trim().toLowerCase();
                              const basePool = isSuperAdmin
                                ? siblingPool
                                : siblingPool.filter(st => {
                                    if (initialSelectedSection && st.sectionId !== initialSelectedSection.id) return false;
                                    const sec = sections.find(s => s.id === st.sectionId);
                                    return sec?.adviserEmail?.toLowerCase() === userProfile?.email?.toLowerCase();
                                  });
                              const matches = basePool
                                .filter(st => {
                                  if (st.status === 'Dropped Out' || st.status === 'Transferred Out') return false;
                                  if (manualTagSecondaryStudent && st.id === manualTagSecondaryStudent.id) return false;
                                  const hay = `${formatStudentName(st)} ${st.lrn || ''} ${st.sectionName || ''}`.toLowerCase();
                                  return hay.includes(q);
                                })
                                .slice(0, 15);
                              if (matches.length === 0) {
                                return <div className="px-4 py-3 text-xs text-slate-400 text-center font-semibold">No matching learners found</div>;
                              }
                              return matches.map(st => (
                                <button
                                  key={st.id}
                                  type="button"
                                  onClick={() => {
                                    setManualTagPrimaryStudent(st);
                                    setManualTagPrimaryQuery('');
                                    setManualTagStatus(null);
                                  }}
                                  className="w-full text-left px-3.5 py-2.5 hover:bg-purple-50/70 transition-colors flex items-center justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <p className="text-xs font-black text-slate-800 truncate">{formatStudentName(st)}</p>
                                    <p className="text-[10px] font-semibold text-slate-500">
                                      Grade {st.gradeLevel || 'N/A'} - {st.sectionName || 'N/A'} • LRN: {st.lrn || 'Missing'}
                                    </p>
                                  </div>
                                  <Plus size={14} className="text-purple-600 shrink-0" />
                                </button>
                              ));
                            })()}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Learner 2 Picker */}
                  <div className="lg:col-span-5 space-y-2 relative">
                    <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">
                      2. Select Sibling Learner (School-Wide Registry)
                    </label>
                    {manualTagSecondaryStudent ? (
                      <div className="flex items-center justify-between gap-2 px-3 py-2.5 bg-indigo-50 border border-indigo-200 rounded-xl">
                        <div className="min-w-0">
                          <p className="text-xs font-black text-indigo-950 truncate">{formatStudentName(manualTagSecondaryStudent)}</p>
                          <p className="text-[10px] font-bold text-indigo-700">
                            Grade {manualTagSecondaryStudent.gradeLevel || 'N/A'} - {manualTagSecondaryStudent.sectionName || 'N/A'} • LRN: {manualTagSecondaryStudent.lrn || 'Missing'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setManualTagSecondaryStudent(null);
                            setManualTagSecondaryQuery('');
                          }}
                          className="p-1 text-indigo-600 hover:bg-indigo-100 rounded-lg shrink-0"
                          title="Change sibling"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ) : (
                      <div className="relative">
                        <Search size={14} className="absolute left-3 top-3 text-slate-400" />
                        <input
                          type="text"
                          value={manualTagSecondaryQuery}
                          onChange={(e) => setManualTagSecondaryQuery(e.target.value)}
                          placeholder="Search sibling name or LRN across sections..."
                          className="pl-9 pr-3 py-2.5 w-full bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 placeholder-slate-400 focus:bg-white focus:border-indigo-500 outline-none"
                        />
                        {manualTagSecondaryQuery.trim() !== '' && (
                          <div className="absolute z-40 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-xl max-h-52 overflow-y-auto divide-y divide-slate-100">
                            {(() => {
                              const q = manualTagSecondaryQuery.trim().toLowerCase();
                              const matches = siblingPool
                                .filter(st => {
                                  if (st.status === 'Dropped Out' || st.status === 'Transferred Out') return false;
                                  if (manualTagPrimaryStudent && st.id === manualTagPrimaryStudent.id) return false;
                                  if (manualTagPrimaryStudent) {
                                    const alreadyLinked =
                                      (manualTagPrimaryStudent.siblingIds || []).includes(st.id) ||
                                      (st.siblingIds || []).includes(manualTagPrimaryStudent.id);
                                    if (alreadyLinked) return false;
                                  }
                                  const hay = `${formatStudentName(st)} ${st.lrn || ''} ${st.sectionName || ''}`.toLowerCase();
                                  return hay.includes(q);
                                })
                                .slice(0, 15);
                              if (matches.length === 0) {
                                return <div className="px-4 py-3 text-xs text-slate-400 text-center font-semibold">No matching learners found</div>;
                              }
                              return matches.map(st => (
                                <button
                                  key={st.id}
                                  type="button"
                                  onClick={() => {
                                    setManualTagSecondaryStudent(st);
                                    setManualTagSecondaryQuery('');
                                    setManualTagStatus(null);
                                  }}
                                  className="w-full text-left px-3.5 py-2.5 hover:bg-indigo-50/70 transition-colors flex items-center justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <p className="text-xs font-black text-slate-800 truncate">{formatStudentName(st)}</p>
                                    <p className="text-[10px] font-semibold text-slate-500">
                                      Grade {st.gradeLevel || 'N/A'} - {st.sectionName || 'N/A'} • LRN: {st.lrn || 'Missing'}
                                    </p>
                                  </div>
                                  <Plus size={14} className="text-indigo-600 shrink-0" />
                                </button>
                              ));
                            })()}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Submit Button */}
                  <div className="lg:col-span-2 lg:pt-5">
                    <button
                      type="button"
                      disabled={!manualTagPrimaryStudent || !manualTagSecondaryStudent || savingManualSiblingTag}
                      onClick={handleAddManualSiblingTag}
                      className="w-full py-2.5 px-4 bg-purple-600 hover:bg-purple-700 disabled:bg-slate-200 disabled:text-slate-400 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 shadow-sm"
                    >
                      <Plus size={14} />
                      {savingManualSiblingTag ? 'Saving...' : 'Tag Sibling'}
                    </button>
                  </div>
                </div>

                {manualTagPrimaryStudent && manualTagSecondaryStudent && (
                  <div className="bg-slate-50 border border-slate-200/80 rounded-xl px-3.5 py-2 text-[11px] font-semibold text-slate-700">
                    {(() => {
                      const w1 = getGradeWeight(manualTagPrimaryStudent.gradeLevel);
                      const w2 = getGradeWeight(manualTagSecondaryStudent.gradeLevel);
                      if (w1 > w2) {
                        return (
                          <span>
                            Higher-grade payer: <strong className="text-indigo-700">{formatStudentName(manualTagPrimaryStudent)} (Grade {manualTagPrimaryStudent.gradeLevel})</strong> can cover <strong className="text-purple-700">{formatStudentName(manualTagSecondaryStudent)} (Grade {manualTagSecondaryStudent.gradeLevel})</strong>.
                          </span>
                        );
                      }
                      if (w2 > w1) {
                        return (
                          <span>
                            Higher-grade payer: <strong className="text-indigo-700">{formatStudentName(manualTagSecondaryStudent)} (Grade {manualTagSecondaryStudent.gradeLevel})</strong> can cover <strong className="text-purple-700">{formatStudentName(manualTagPrimaryStudent)} (Grade {manualTagPrimaryStudent.gradeLevel})</strong>.
                          </span>
                        );
                      }
                      return (
                        <span>
                          Both learners are in Grade {manualTagPrimaryStudent.gradeLevel || 'N/A'}. They will be manually tagged reciprocally in Sibling Coverage.
                        </span>
                      );
                    })()}
                  </div>
                )}
              </div>
            )}

            {/* Info & Filter Bar */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-sm font-black text-slate-900 uppercase tracking-wider flex items-center gap-2">
                    <Users size={16} className="text-purple-600" />
                    All Sibling Coverage Tags Management
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">
                    Automatic sibling tagging is disabled. Only sibling pairings manually tagged by section advisers or system administrators appear here. Click <strong className="text-rose-600">Delete Tag</strong> to remove any incorrect pairing.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div className="md:col-span-2 relative">
                  <Search size={15} className="absolute left-3 top-3 text-slate-400" />
                  <input
                    type="text"
                    value={siblingSearchQuery}
                    onChange={(e) => setSiblingSearchQuery(e.target.value)}
                    placeholder="Search by learner name, sibling name, LRN, contact no., or address..."
                    className="pl-9 pr-8 py-2.5 w-full bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 placeholder-slate-400 focus:bg-white focus:border-purple-500 outline-none"
                  />
                  {siblingSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setSiblingSearchQuery('')}
                      className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700"
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>

                <select
                  value={siblingSourceFilter}
                  onChange={(e) => setSiblingSourceFilter(e.target.value as any)}
                  className="px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
                >
                  <option value="all">All Manual Tags</option>
                  <option value="manual">Verified Manual Tags</option>
                  <option value="waiver">With PTA Payment Waiver</option>
                  <option value="broken">Unresolved / Broken IDs</option>
                </select>

                <div className="flex gap-2">
                  <select
                    value={initialSelectedSection ? initialSelectedSection.id : siblingSectionFilter}
                    onChange={(e) => setSiblingSectionFilter(e.target.value)}
                    disabled={!!initialSelectedSection}
                    className="flex-1 px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 disabled:opacity-60"
                  >
                    {initialSelectedSection ? (
                      <option value={initialSelectedSection.id}>{initialSelectedSection.name}</option>
                    ) : (
                      <>
                        <option value="all">All Sections</option>
                        {sections.map(sec => (
                          <option key={sec.id} value={sec.id}>{sec.name} (Gr. {sec.gradeLevel})</option>
                        ))}
                      </>
                    )}
                  </select>
                  <select
                    value={siblingGradeFilter}
                    onChange={(e) => setSiblingGradeFilter(e.target.value)}
                    className="w-28 px-2.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
                  >
                    <option value="all">All Grades</option>
                    {[7, 8, 9, 10, 11, 12].map(g => (
                      <option key={g} value={String(g)}>Gr. {g}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* All Tagged Learners List */}
            <div className="space-y-4">
              {studentsLoading ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-10 flex flex-col items-center justify-center space-y-2">
                  <RefreshCw className="animate-spin text-purple-500" size={28} />
                  <p className="text-xs font-bold text-slate-500">Loading all sibling coverage tags...</p>
                </div>
              ) : siblingCoverageRows.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center space-y-2">
                  <Users size={36} className="mx-auto text-slate-300" />
                  <p className="text-sm font-black text-slate-700">No Sibling Coverage Tags Found</p>
                  <p className="text-xs text-slate-400 max-w-md mx-auto">
                    {siblingSearchQuery || siblingSourceFilter !== 'all'
                      ? 'No tagged sibling links matched your current filters.'
                      : 'No manual sibling tags are assigned in this scope yet. Section advisers or system administrators can manually tag siblings above or inside a learner’s profile.'}
                  </p>
                </div>
              ) : (
                siblingCoverageRows.map(({ student, tags }) => {
                  const ownerGradeW = getGradeWeight(student.gradeLevel);
                  return (
                    <div key={student.id} className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                      {/* Learner Card Header */}
                      <div className="px-5 py-3.5 bg-slate-50/80 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-full bg-purple-100 text-purple-700 flex items-center justify-center text-xs font-black shrink-0">
                            {student.lastName?.[0] || ''}{student.firstName?.[0] || ''}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="text-sm font-black text-slate-900 truncate">{formatStudentName(student)}</h4>
                              <span className="px-2 py-0.5 bg-slate-200/70 text-slate-700 rounded text-[10px] font-bold uppercase">
                                Grade {student.gradeLevel || 'N/A'} - {student.sectionName || 'N/A'}
                              </span>
                              <span className="px-2 py-0.5 bg-purple-100 text-purple-800 rounded-full text-[10px] font-black">
                                {tags.length} Tag{tags.length > 1 ? 's' : ''}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-slate-500 font-semibold mt-1">
                              <span className="font-mono">LRN: {student.lrn || 'Missing'}</span>
                              {student.contactNumber && <span>Contact: {student.contactNumber}</span>}
                              {student.address && <span className="truncate max-w-xs">Address: {student.address}</span>}
                            </div>
                          </div>
                        </div>

                        {canManageSiblingCoverage && tags.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setSiblingBulkDeleteTarget({ owner: student, tags })}
                            className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 shrink-0 transition-colors"
                          >
                            <Trash2 size={12} />
                            Delete All ({tags.length})
                          </button>
                        )}
                      </div>

                      {/* Assigned Sibling Tags List — every tag has a Delete button */}
                      <div className="divide-y divide-slate-100">
                        {tags.map(tag => {
                          const sibGradeW = tag.sibling ? getGradeWeight(tag.sibling.gradeLevel) : null;
                          const coverageRole = sibGradeW === null
                            ? 'Broken Record'
                            : sibGradeW < ownerGradeW
                              ? 'Covered Lower-Grade Sibling'
                              : sibGradeW > ownerGradeW
                                ? 'Higher-Grade Payer Sibling'
                                : 'Same Grade Level';
                          return (
                            <div key={`${student.id}_${tag.siblingId}`} className="px-5 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors">
                              <div className="space-y-1 min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-xs font-black text-slate-800">{tag.siblingLabel}</span>
                                  {tag.sibling && (
                                    <span className="px-2 py-0.5 bg-slate-100 text-slate-600 rounded text-[10px] font-bold uppercase">
                                      Grade {tag.sibling.gradeLevel || 'N/A'} - {tag.sibling.sectionName || 'N/A'}
                                    </span>
                                  )}
                                  <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${
                                    sibGradeW === null
                                      ? 'bg-amber-100 text-amber-800'
                                      : sibGradeW < ownerGradeW
                                        ? 'bg-purple-100 text-purple-700'
                                        : sibGradeW > ownerGradeW
                                          ? 'bg-indigo-100 text-indigo-700'
                                          : 'bg-slate-100 text-slate-600'
                                  }`}>
                                    {coverageRole}
                                  </span>
                                  {tag.reasons.map((reason, rIdx) => (
                                    <span
                                      key={rIdx}
                                      className={`px-2 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wider border ${
                                        reason.startsWith('Manual')
                                          ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                          : 'bg-amber-50 text-amber-800 border-amber-200'
                                      }`}
                                    >
                                      {reason}
                                    </span>
                                  ))}
                                  {tag.relatedWaivers.length > 0 && (
                                    <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded text-[9px] font-black uppercase">
                                      {tag.relatedWaivers.length} PTA Waiver Receipt{tag.relatedWaivers.length > 1 ? 's' : ''}
                                    </span>
                                  )}
                                </div>

                                {tag.sibling && (
                                  <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[10px] text-slate-500 font-medium">
                                    <span className="font-mono">LRN: {tag.sibling.lrn || 'Missing'}</span>
                                    {tag.sibling.contactNumber && <span>Contact: {tag.sibling.contactNumber}</span>}
                                    {tag.sibling.address && <span className="truncate max-w-md">Address: {tag.sibling.address}</span>}
                                  </div>
                                )}
                              </div>

                              {canManageSiblingCoverage && (
                                <div className="flex items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => openDeleteSiblingTagModal(student, tag.sibling || null, tag.siblingId, tag.reasons, tag.isBrokenId)}
                                    className="px-3 py-1.5 bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 hover:border-rose-600 rounded-xl text-[11px] font-black uppercase tracking-wider transition-all flex items-center gap-1.5 shadow-sm"
                                    title={`Delete sibling tag between ${formatStudentName(student)} and ${tag.siblingLabel}`}
                                  >
                                    <Trash2 size={13} />
                                    Delete Tag
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Recorded PTA Payment Sibling Waivers Section */}
            {siblingCoverageWaiverRecords.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                <div className="px-5 py-4 bg-purple-50/60 border-b border-purple-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-black text-purple-900 uppercase tracking-wider">Recorded PTA Sibling Waiver Receipts</h3>
                    <p className="text-[11px] text-purple-700/80 font-medium">
                      Delete an individual waiver record below if a non-sibling learner was mistakenly marked as covered on a PTA receipt.
                    </p>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200 text-xs">
                    <thead className="bg-slate-50">
                      <tr>
                        <th className="px-4 py-2.5 text-left font-bold text-slate-500 uppercase text-[10px]">O.R. No.</th>
                        <th className="px-4 py-2.5 text-left font-bold text-slate-500 uppercase text-[10px]">Covered Learner</th>
                        <th className="px-4 py-2.5 text-left font-bold text-slate-500 uppercase text-[10px]">Covered By (Payee)</th>
                        <th className="px-4 py-2.5 text-left font-bold text-slate-500 uppercase text-[10px]">PTA Contribution</th>
                        <th className="px-4 py-2.5 text-center font-bold text-slate-500 uppercase text-[10px]">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {siblingCoverageWaiverRecords.map(w => (
                        <tr key={w.id} className="hover:bg-slate-50">
                          <td className="px-4 py-3 font-mono font-bold text-slate-700">{w.orNumber}</td>
                          <td className="px-4 py-3">
                            <span className="font-black text-slate-800 block">{w.studentName}</span>
                            <span className="text-[10px] text-slate-400 font-semibold">Grade {w.gradeLevel} - {w.sectionName}</span>
                          </td>
                          <td className="px-4 py-3 font-bold text-purple-700">{w.coveredBySiblingPayeeName || 'Sibling Payee'}</td>
                          <td className="px-4 py-3 font-semibold text-slate-700">{w.feeName} ({w.schoolYear})</td>
                          <td className="px-4 py-3 text-center">
                            {(canCollectPayments || isSuperAdmin) && (
                              <button
                                type="button"
                                onClick={() => setWaiverPaymentToDelete(w)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 hover:border-rose-600 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all"
                              >
                                <Trash2 size={12} />
                                Delete
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ---------------- SLIDE-OVER RIGHT DRAWER A: RECEIVE PAYMENT ---------------- */}
      <AnimatePresence>
        {showPaymentModal && paymentTarget && (
          <>
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.5 }}
              exit={{ opacity: 0 }}
              onClick={() => {
                if (recordingPayment) return;
                setShowPaymentModal(false);
                setPaymentTarget(null);
              }}
              className="fixed inset-0 bg-black z-[190]"
            />

            {/* Right Slide-Over Panel */}
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 200 }}
              className="fixed right-0 top-0 bottom-0 w-full max-w-md bg-white shadow-2xl z-[200] flex flex-col outline-none overflow-hidden border-l border-slate-200"
            >
              {/* Slideover Header */}
              <div className="p-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5">
                  <span className="p-1.5 bg-indigo-50 border border-indigo-100 rounded-lg text-indigo-600">
                    <Coins size={16} />
                  </span>
                  <div>
                    <h3 className="font-extrabold text-slate-900 tracking-tight text-sm uppercase">
                      Receive voluntary contribution
                    </h3>
                    <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest mt-0.5">
                      Record Collection
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={recordingPayment}
                  onClick={() => {
                    setShowPaymentModal(false);
                    setPaymentTarget(null);
                  }}
                  className="w-8 h-8 rounded-full flex items-center justify-center border border-slate-200 text-slate-400 hover:text-slate-900 bg-white transition-all shadow-sm disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Scrollable Form Content */}
              <form onSubmit={handleRecordPayment} className="flex-1 flex flex-col min-h-0">
                {(() => {
                  const studentFeeItems = getStudentFeeItems(paymentTarget.student);
                  const collectibleItems = studentFeeItems.filter(item => item.isCollectible);
                  const selectedFeeObjects = studentFeeItems.filter(item => selectedFeeIds.includes(item.fee.id)).map(item => item.fee);
                  const hasAnySiblingAllowedSelected = selectedFeeObjects.some(f => f.allowSiblingCoverage !== false);
                  const hasIndividualPaySelected = selectedFeeObjects.some(f => f.allowSiblingCoverage === false);
                  const allCollectibleSelected = collectibleItems.length > 0 && collectibleItems.every(item => selectedFeeIds.includes(item.fee.id));
                  const totalSelectedAmount = payCoveredBySibling
                    ? 0
                    : selectedFeeIds.reduce((sum, fid) => {
                        const item = studentFeeItems.find(it => it.fee.id === fid);
                        const fallback = item ? item.balance : 0;
                        return sum + Number(feeAmounts[fid] ?? fallback);
                      }, 0);

                  return (
                    <>
                      <div className="flex-1 overflow-y-auto p-5 space-y-4 custom-scrollbar">
                        <div className="bg-slate-50 border border-slate-100 rounded-xl p-3.5 text-xs space-y-1.5">
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-400 font-bold">Learner Name:</span>
                            <span className="text-slate-800 font-black text-right">{formatStudentName(paymentTarget.student)}</span>
                          </div>
                          {paymentTarget.student.lrn && (
                            <div className="flex justify-between gap-2">
                              <span className="text-slate-400 font-bold">LRN:</span>
                              <span className="text-slate-800 font-mono font-bold">{paymentTarget.student.lrn}</span>
                            </div>
                          )}
                          <div className="flex justify-between gap-2 border-t border-slate-100 pt-1.5 mt-1">
                            <span className="text-slate-400 font-bold">Section / Grade:</span>
                            <span className="text-slate-700 font-bold text-right">
                              {paymentTarget.student.sectionName || 'N/A'} • Grade {paymentTarget.student.gradeLevel || 'N/A'}
                            </span>
                          </div>
                        </div>

                        {/* Multi-Fee Single-Receipt Selector */}
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider">
                              PTA Fees in This Receipt ({selectedFeeIds.length})
                            </label>
                            {collectibleItems.length > 1 && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (allCollectibleSelected) {
                                    const fallbackId = collectibleItems.some(it => it.fee.id === paymentTarget.fee.id)
                                      ? paymentTarget.fee.id
                                      : collectibleItems[0].fee.id;
                                    setSelectedFeeIds([fallbackId]);
                                    setPayAmount(payCoveredBySibling ? 0 : (feeAmounts[fallbackId] ?? collectibleItems.find(it => it.fee.id === fallbackId)?.balance ?? 0));
                                  } else {
                                    const allIds = collectibleItems.map(it => it.fee.id);
                                    const updatedAmounts = { ...feeAmounts };
                                    collectibleItems.forEach(it => {
                                      if (!updatedAmounts[it.fee.id] || updatedAmounts[it.fee.id] <= 0) {
                                        updatedAmounts[it.fee.id] = it.balance;
                                      }
                                    });
                                    setFeeAmounts(updatedAmounts);
                                    setSelectedFeeIds(allIds);
                                    const newTotal = allIds.reduce((s, fid) => s + Number(updatedAmounts[fid] || 0), 0);
                                    setPayAmount(payCoveredBySibling ? 0 : newTotal);
                                  }
                                }}
                                className="text-[10px] font-black text-indigo-600 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-2 py-0.5 rounded-md transition-colors cursor-pointer"
                              >
                                {allCollectibleSelected ? 'Single Fee Only' : `Select All Eligible (${collectibleItems.length})`}
                              </button>
                            )}
                          </div>

                          <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 bg-white overflow-hidden">
                            {studentFeeItems.map(item => {
                              const isSelected = selectedFeeIds.includes(item.fee.id);
                              const currentVal = feeAmounts[item.fee.id] ?? item.balance;

                              return (
                                <div
                                  key={item.fee.id}
                                  className={`p-3 transition-colors ${
                                    !item.isCollectible
                                      ? 'bg-slate-50/70 opacity-65'
                                      : isSelected
                                      ? 'bg-indigo-50/40'
                                      : 'bg-white hover:bg-slate-50/60'
                                  }`}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <label className={`flex items-start gap-2.5 flex-1 min-w-0 ${item.isCollectible ? 'cursor-pointer' : 'cursor-not-allowed'}`}>
                                      <input
                                        type="checkbox"
                                        disabled={!item.isCollectible}
                                        checked={isSelected}
                                        onChange={(e) => {
                                          const checked = e.target.checked;
                                          const nextIds = checked
                                            ? [...selectedFeeIds, item.fee.id]
                                            : selectedFeeIds.filter(id => id !== item.fee.id);
                                          setSelectedFeeIds(nextIds);
                                          if (checked && (!feeAmounts[item.fee.id] || feeAmounts[item.fee.id] <= 0)) {
                                            setFeeAmounts(prev => ({ ...prev, [item.fee.id]: item.balance }));
                                          }
                                          const nextTotal = nextIds.reduce((s, fid) => {
                                            const found = studentFeeItems.find(it => it.fee.id === fid);
                                            const amt = fid === item.fee.id && checked
                                              ? (feeAmounts[fid] > 0 ? feeAmounts[fid] : item.balance)
                                              : (feeAmounts[fid] ?? (found?.balance || 0));
                                            return s + Number(amt);
                                          }, 0);
                                          setPayAmount(payCoveredBySibling ? 0 : nextTotal);
                                        }}
                                        className="w-4 h-4 mt-0.5 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500 shrink-0"
                                      />
                                      <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                          <span className="text-xs font-black text-slate-800">{item.fee.name}</span>
                                          <span className={`text-[8px] font-extrabold uppercase px-1.5 py-0.5 rounded border ${item.fee.allowSiblingCoverage !== false ? 'bg-purple-50 text-purple-700 border-purple-200' : 'bg-slate-100 text-slate-500 border-slate-200'}`}>
                                            {item.fee.allowSiblingCoverage !== false ? 'Sibling Allowed' : 'Individual Pay'}
                                          </span>
                                        </div>
                                        <span className="text-[10px] text-slate-500 font-semibold block mt-0.5">
                                          Target: ₱{item.fee.amount}
                                          {item.paid > 0 && !item.isPaid ? ` • Paid: ₱${item.paid} • Due: ₱${item.balance}` : ''}
                                        </span>
                                      </div>
                                    </label>

                                    {item.isPaid ? (
                                      <span className="text-[9px] font-black uppercase px-2 py-0.5 bg-emerald-100 text-emerald-700 rounded-full shrink-0">
                                        Settled
                                      </span>
                                    ) : item.blockedByHigherGradeSibling ? (
                                      <span className="text-[9px] font-black uppercase px-2 py-0.5 bg-amber-50 text-amber-700 border border-amber-200 rounded-md shrink-0">
                                        Higher Grade Pays
                                      </span>
                                    ) : isSelected ? (
                                      <div className="w-24 shrink-0">
                                        <div className="relative">
                                          <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[11px] font-black text-slate-400">₱</span>
                                          <input
                                            type="number"
                                            min={payCoveredBySibling ? 0 : 1}
                                            max={item.balance}
                                            disabled={payCoveredBySibling}
                                            value={payCoveredBySibling ? 0 : (currentVal || '')}
                                            onChange={(e) => {
                                              const val = Number(e.target.value);
                                              setFeeAmounts(prev => {
                                                const updated = { ...prev, [item.fee.id]: val };
                                                const nextTotal = selectedFeeIds.reduce((s, fid) => {
                                                  const found = studentFeeItems.find(it => it.fee.id === fid);
                                                  return s + Number(updated[fid] ?? found?.balance ?? 0);
                                                }, 0);
                                                setPayAmount(payCoveredBySibling ? 0 : nextTotal);
                                                return updated;
                                              });
                                            }}
                                            className={`pl-5 pr-2 py-1.5 w-full border rounded-lg text-xs font-black font-mono text-right outline-none ${payCoveredBySibling ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed' : 'bg-white border-indigo-200 text-slate-800 focus:ring-2 focus:ring-indigo-500'}`}
                                            required={isSelected && !payCoveredBySibling}
                                          />
                                        </div>
                                      </div>
                                    ) : (
                                      <span className="text-[11px] font-mono font-bold text-slate-400 shrink-0">₱{item.balance}</span>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          {/* Combined Official Receipt Total */}
                          <div className="flex items-center justify-between bg-indigo-50 border border-indigo-100 rounded-xl px-3.5 py-2.5">
                            <span className="text-[10px] font-black text-indigo-800 uppercase tracking-wider">
                              Total Voluntary Amount (1 Official Receipt)
                            </span>
                            <span className="text-sm font-black font-mono text-indigo-700">
                              {payCoveredBySibling ? '₱0.00 (Sibling Covered)' : `₱${totalSelectedAmount.toFixed(2)}`}
                            </span>
                          </div>
                        </div>

                        {/* Sibling Coverage Checkbox — only lower-grade learners (with a higher-grade sibling) can be marked covered */}
                        {hasAnySiblingAllowedSelected && getHigherGradeSiblings(paymentTarget.student).length > 0 && (
                          <div className="flex items-start space-x-2.5 bg-indigo-50/50 p-3 border border-indigo-100/60 rounded-xl">
                            <input 
                              type="checkbox" 
                              id="coveredBySibling"
                              checked={payCoveredBySibling}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setPayCoveredBySibling(checked);
                                if (checked) {
                                  setPayAmount(0);
                                  setEnableSiblingCoverageCheck(false);
                                  setSelectedSiblingIds([]);
                                } else {
                                  const restoredTotal = selectedFeeIds.reduce((s, fid) => {
                                    const found = studentFeeItems.find(it => it.fee.id === fid);
                                    return s + Number(feeAmounts[fid] ?? found?.balance ?? 0);
                                  }, 0);
                                  setPayAmount(restoredTotal);
                                }
                              }}
                              className="w-4 h-4 text-indigo-600 border-slate-300 rounded focus:ring-indigo-500 cursor-pointer mt-0.5"
                            />
                            <label htmlFor="coveredBySibling" className="text-xs font-black text-slate-700 cursor-pointer select-none">
                              Covered by Sibling Payment
                              <span className="text-[10px] text-slate-400 font-normal block leading-tight mt-0.5">Mark student as fully paid under sibling exception rules.</span>
                            </label>
                          </div>
                        )}

                        {/* Allow Sibling Payment Coverage Checkbox and Selector */}
                        {hasAnySiblingAllowedSelected && !payCoveredBySibling && (
                          (() => {
                            const siblings = getSiblingsForStudent(paymentTarget.student);
                            if (siblings.length === 0) {
                              return (
                                <div className="bg-purple-50/30 p-3.5 border border-purple-100/60 rounded-xl space-y-2 text-xs animate-in fade-in duration-150">
                                  <span className="text-[10px] font-black text-purple-700 uppercase tracking-widest block">No Manual Sibling Tags Found</span>
                                  <p className="text-[10px] text-slate-500 leading-normal">
                                    Automatic sibling matching is turned off. Only siblings manually tagged by a <strong className="text-slate-700">Section Adviser</strong> or <strong className="text-slate-700">System Administrator</strong> qualify for Sibling Coverage.
                                  </p>
                                  {canManageSiblingCoverage && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setShowPaymentModal(false);
                                        setPaymentTarget(null);
                                        setPtaTab('siblings');
                                      }}
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-[10px] font-black uppercase tracking-wider transition-colors"
                                    >
                                      <Users size={11} />
                                      Tag Siblings in Sibling Coverage
                                    </button>
                                  )}
                                </div>
                              );
                            }
                            return (
                              <div className="space-y-3 bg-purple-50/50 p-4 border border-purple-100 rounded-xl">
                                <div className="flex items-center space-x-2.5">
                                  <input 
                                    type="checkbox" 
                                    id="allowSiblingPaymentCoverage"
                                    checked={enableSiblingCoverageCheck}
                                    onChange={(e) => {
                                      const checked = e.target.checked;
                                      setEnableSiblingCoverageCheck(checked);
                                      if (!checked) {
                                        setSelectedSiblingIds([]);
                                      }
                                    }}
                                    className="w-4 h-4 text-purple-600 border-slate-300 rounded focus:ring-purple-500 cursor-pointer"
                                  />
                                  <label htmlFor="allowSiblingPaymentCoverage" className="text-xs font-black text-slate-700 cursor-pointer select-none">
                                    Allow Sibling Payment Coverage
                                    <span className="text-[10px] text-slate-400 font-normal block leading-tight mt-0.5">
                                      Cover lower-grade siblings' fees under this single transaction.
                                      {hasIndividualPaySelected && ' (Applies to Sibling-Allowed fees only.)'}
                                    </span>
                                  </label>
                                </div>

                                {enableSiblingCoverageCheck && (
                                  <div className="space-y-2 pt-1.5 border-t border-purple-100/50 animate-in fade-in slide-in-from-top-1 duration-150">
                                    <label className="text-[10px] font-bold text-purple-700 uppercase tracking-wider block flex justify-between">
                                      <span>Select Siblings to Cover (linked to same family group)</span>
                                      <span className="text-[9px] text-amber-600 lowercase bg-amber-50 px-1.5 rounded">only showing lower grades</span>
                                    </label>
                                    <div className="border border-purple-200/60 rounded-lg max-h-40 overflow-y-auto bg-white p-2 text-xs space-y-1.5 shadow-inner">
                                      {siblings.map(sib => {
                                        const isChecked = selectedSiblingIds.includes(sib.id);
                                        return (
                                          <div key={sib.id} className="flex items-center justify-between gap-2 p-1.5 hover:bg-slate-50 rounded transition-colors">
                                            <label className="flex items-center space-x-2.5 flex-1 min-w-0 cursor-pointer">
                                              <input 
                                                type="checkbox"
                                                checked={isChecked}
                                                onChange={() => {
                                                  if (isChecked) {
                                                    setSelectedSiblingIds(selectedSiblingIds.filter(id => id !== sib.id));
                                                  } else {
                                                    setSelectedSiblingIds([...selectedSiblingIds, sib.id]);
                                                  }
                                                }}
                                                className="w-3.5 h-3.5 text-purple-600 rounded border-slate-300 focus:ring-purple-500 shrink-0"
                                              />
                                              <div className="flex-1 min-w-0">
                                                <p className="font-extrabold text-slate-700 truncate">{formatStudentName(sib)}</p>
                                                <p className="text-[9px] text-slate-400 font-semibold">
                                                  {sib.sectionName || 'N/A'} • Grade {sib.gradeLevel || 0} {sib.lrn ? `• LRN: ${sib.lrn}` : ''}
                                                </p>
                                              </div>
                                            </label>
                                            {canManageSiblingCoverage && (
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  setSelectedSiblingIds(prev => prev.filter(id => id !== sib.id));
                                                  openDeleteSiblingTagModal(paymentTarget.student, sib, sib.id);
                                                }}
                                                className="px-2 py-1 text-[9px] font-black uppercase bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 rounded-md flex items-center gap-1 shrink-0 transition-colors"
                                                title="Not a sibling? Delete tag"
                                              >
                                                <Trash2 size={10} />
                                                Delete
                                              </button>
                                            )}
                                          </div>
                                        );
                                      })}
                                    </div>
                                    <span className="text-[9px] text-purple-600 font-bold block">
                                      {selectedSiblingIds.length} sibling(s) selected for waiver coverage.
                                    </span>
                                  </div>
                                )}
                              </div>
                            );
                          })()
                        )}

                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">Official Receipt (O.R.) No.</label>
                            <input 
                              type="text" 
                              value={payOrNumber}
                              readOnly
                              className="p-2.5 w-full bg-slate-100 border border-slate-200 rounded-xl text-xs font-black text-slate-500 font-mono cursor-not-allowed"
                              required
                            />
                            <span className="text-[9px] text-slate-400 block font-semibold">Automatically generated sequential serial.</span>
                          </div>
                          <div className="space-y-1">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">Collection Date</label>
                            <input 
                              type="date" 
                              value={payDate}
                              onChange={(e) => setPayDate(e.target.value)}
                              className="p-2.5 w-full bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 font-mono focus:ring-2 focus:ring-indigo-500 outline-none"
                              required
                            />
                          </div>
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">Collector Name (Optional)</label>
                          <input 
                            type="text" 
                            value={payCollector}
                            onChange={(e) => setPayCollector(e.target.value)}
                            className="p-2.5 w-full bg-slate-50 border border-slate-200 rounded-xl text-xs font-black text-slate-800 focus:ring-2 focus:ring-indigo-500 outline-none"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">Remarks (Optional)</label>
                          <input 
                            type="text" 
                            placeholder="e.g. partial contribution"
                            value={payRemarks}
                            onChange={(e) => setPayRemarks(e.target.value)}
                            className="p-2.5 w-full bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:ring-2 focus:ring-indigo-500 outline-none"
                          />
                        </div>

                        {/* Voluntary compliance disclaimer inside collect drawer */}
                        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-[10px] text-amber-800 font-medium leading-relaxed">
                          ⚠️ <strong>Strict Compliance:</strong> Voluntary contribution receipts should declare the statement &ldquo;PTA contributions are voluntary and not mandatory under DepEd policies.&rdquo;
                        </div>
                      </div>

                      {/* Sticky Bottom Action Bar */}
                      <div className="p-4 border-t border-slate-200 bg-white flex gap-2 shrink-0">
                        <button
                          type="submit"
                          disabled={recordingPayment || selectedFeeIds.length === 0}
                          className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black uppercase rounded-xl tracking-widest shadow-md transition-all flex items-center justify-center gap-1.5 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer active:scale-95"
                        >
                          {recordingPayment ? (
                            <>
                              <RefreshCw size={14} className="animate-spin" />
                              Recording…
                            </>
                          ) : (
                            <>
                              <CheckCircle size={14} />
                              {selectedFeeIds.length > 1
                                ? `Record ${selectedFeeIds.length} Fees (1 O.R.)`
                                : 'Record Collection'}
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={recordingPayment}
                          onClick={() => {
                            setShowPaymentModal(false);
                            setPaymentTarget(null);
                          }}
                          className="px-4 py-2.5 border border-slate-200 text-slate-600 text-xs font-bold uppercase rounded-xl hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-all"
                        >
                          Cancel
                        </button>
                      </div>
                    </>
                  );
                })()}
              </form>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* ---------------- SLIDE-OVER RIGHT DRAWER B: OFFICIAL CONTRIBUTION RECEIPT ---------------- */}
      <AnimatePresence>
        {showReceipt && (
          <>
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.5 }}
              exit={{ opacity: 0 }}
              onClick={() => { setShowReceipt(null); setReceiptBundlePayments(null); }}
              className="fixed inset-0 bg-black z-[240]"
            />

            {/* Right Slide-Over Panel */}
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 200 }}
              className="fixed right-0 top-0 bottom-0 w-full max-w-lg bg-white shadow-2xl z-[250] flex flex-col outline-none overflow-hidden border-l border-slate-200"
            >
              {/* Slideover Header */}
              <div className="p-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5">
                  <span className="p-1.5 bg-indigo-50 border border-indigo-100 rounded-lg text-indigo-600">
                    <Coins size={16} />
                  </span>
                  <div>
                    <h3 className="font-extrabold text-slate-900 tracking-tight text-sm uppercase">
                      Official Contribution Receipt
                    </h3>
                    <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest mt-0.5">
                      O.R. #{showReceipt.orNumber} • {showReceipt.paymentDate}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => { setShowReceipt(null); setReceiptBundlePayments(null); }}
                  className="w-8 h-8 rounded-full flex items-center justify-center border border-slate-200 text-slate-400 hover:text-slate-900 bg-white transition-all shadow-sm cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Scrollable Printable Receipt Area */}
              <div className="flex-1 overflow-y-auto custom-scrollbar bg-white">
                <div className="p-6 space-y-5 text-slate-800 bg-white" id="receipt-print-container">
                  {/* Receipt Header styling */}
                  <div className="text-center space-y-1 border-b border-dashed border-slate-300 pb-4">
                    <h2 className="text-[10px] font-black tracking-[0.25em] text-slate-400 uppercase">SCHOOL PARENT-TEACHER ASSOCIATION (SPTA)</h2>
                    <h1 className="text-sm font-black tracking-tight text-slate-900 uppercase">OFFICIAL RECEIPT</h1>
                    <p className="text-[10px] font-bold text-indigo-600 uppercase tracking-wide">SPTA Contribution</p>
                  </div>

                  {/* Receipt Core statistics */}
                  <div className="grid grid-cols-2 gap-4 text-xs">
                    <div className="space-y-1">
                      <span className="text-[9px] font-bold text-slate-400 uppercase block">OR Number</span>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-black text-red-600 bg-red-50/70 border border-red-200 px-3 py-1 rounded-lg text-2xl tracking-wider leading-none">{showReceipt.orNumber}</span>
                        {receiptFeeDetails?.isPartial ? (
                          <span className="px-2 py-0.5 bg-amber-50 text-amber-700 text-[8px] font-black rounded uppercase border border-amber-200">
                            Partial Payment
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 text-[8px] font-black rounded uppercase border border-emerald-200">
                            Fully Settled
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="space-y-1 text-right">
                      <span className="text-[9px] font-bold text-slate-400 uppercase block">Payment Date</span>
                      <span className="font-bold text-slate-900">{showReceipt.paymentDate}</span>
                    </div>
                  </div>

                  {/* Student details */}
                  <div className="border border-slate-200 rounded-xl p-4 bg-slate-50 space-y-2 text-xs">
                    <div className="flex justify-between items-center border-b border-slate-200 pb-1.5">
                      <span className="text-slate-400 font-bold uppercase text-[9px]">Learner Details</span>
                      <span className="text-[9px] font-heavy uppercase px-1.5 py-0.5 bg-slate-250/50 rounded font-bold">{showReceipt.schoolYear}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500 font-bold">Full Name:</span>
                      <span className="text-slate-900 font-black uppercase text-xs text-right">{showReceipt.studentName}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500 font-bold">LRN:</span>
                      <span className="text-slate-900 font-mono font-bold text-xs">{showReceipt.lrn}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 border-t border-slate-200 pt-1.5 mt-1.5 text-[11px]">
                      <div>
                        <span className="text-slate-500 font-bold block text-[9px]">Section</span>
                        <span className="text-slate-800 font-bold uppercase">{showReceipt.sectionName}</span>
                      </div>
                      <div className="text-right">
                        <span className="text-slate-500 font-bold block text-[9px]">Grade level</span>
                        <span className="text-slate-800 font-bold">Grade {showReceipt.gradeLevel}</span>
                      </div>
                    </div>

                    {showReceipt.coveredBySibling && showReceipt.coveredBySiblingPayeeName && (
                      <div className="flex justify-between border-t border-slate-200/60 pt-1.5 mt-1.5 text-[11px]">
                        <span className="text-slate-500 font-bold">Paid by Sibling:</span>
                        <span className="text-indigo-600 font-black uppercase text-xs">{showReceipt.coveredBySiblingPayeeName}</span>
                      </div>
                    )}

                    {receiptFeeDetails && receiptFeeDetails.coveredSiblings.length > 0 && (
                      <div className="border-t border-slate-200/60 pt-2 mt-2 space-y-1">
                        <span className="text-purple-600 font-heavy uppercase text-[9px] block tracking-wide">Covered Siblings (Waived)</span>
                        <div className="bg-purple-50/50 p-2 rounded-lg border border-purple-100/40 space-y-1">
                          {receiptFeeDetails.coveredSiblings.map((sib, sIdx) => (
                            <div key={sIdx} className="flex justify-between items-center text-[10px] text-slate-700">
                              <span className="font-extrabold truncate text-slate-800">{sib.name}</span>
                              <span className="text-[9px] text-slate-400 font-bold shrink-0 ml-2">
                                {sib.sectionName || 'N/A'} • Grade {sib.gradeLevel || 0}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Payment amounts receipt description (single or multi-fee) */}
                  <div className="border border-slate-200 rounded-xl overflow-hidden bg-white text-xs">
                    <div className="bg-slate-50 px-3 py-2 border-b border-slate-200 flex justify-between text-[9px] font-black text-slate-400 uppercase">
                      <span>Particulars</span>
                      <span>Contribution Size</span>
                    </div>

                    <div className="divide-y divide-slate-100">
                      {(receiptFeeDetails?.lineItems || [{
                        payment: showReceipt,
                        totalFeeAmount: fees.find(f => f.id === showReceipt.feeId)?.amount || showReceipt.amountPaid,
                        totalPriorPaid: 0,
                        totalPaidToDate: showReceipt.amountPaid,
                        remainingBalance: 0,
                        isPartial: false,
                        isCovered: Boolean(showReceipt.coveredBySibling)
                      }]).map(item => (
                        <div key={item.payment.id} className="p-3.5 space-y-1.5">
                          <div className="flex justify-between items-center font-bold gap-2">
                            <div>
                              <h4 className="text-slate-900 font-black">{item.payment.feeName}</h4>
                              <span className="text-[10px] text-slate-400 font-normal">Strictly voluntary parent association fund</span>
                            </div>
                            <span className="font-mono text-slate-900 text-sm font-black shrink-0">
                              {item.payment.coveredBySibling ? (
                                <span className="text-xs bg-indigo-50 border border-indigo-100 text-indigo-700 px-2 py-0.5 rounded font-black uppercase tracking-wide">Sibling Covered</span>
                              ) : (
                                `₱${item.payment.amountPaid.toFixed(2)}`
                              )}
                            </span>
                          </div>

                          <div className="flex justify-between items-center text-[10px] text-slate-500 pt-1">
                            <span>
                              Target: <strong className="font-mono text-slate-700">₱{item.totalFeeAmount.toFixed(2)}</strong>
                              {item.totalPriorPaid > 0 && ` • Prior Paid: ₱${item.totalPriorPaid.toFixed(2)}`}
                            </span>
                            {item.isPartial ? (
                              <span className="font-bold text-amber-700 font-mono">
                                Balance Due: ₱{item.remainingBalance.toFixed(2)}
                              </span>
                            ) : (
                              <span className="font-bold text-emerald-700">
                                {item.payment.coveredBySibling ? 'Sibling Coverage Settled' : 'Fully Settled'}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    {receiptFeeDetails && receiptFeeDetails.lineItems.length > 1 && (
                      <div className="border-t border-slate-100 px-4 py-2.5 bg-slate-50/50 space-y-1 text-[11px] text-slate-600">
                        <div className="flex justify-between">
                          <span>Combined Voluntary Fee Target ({receiptFeeDetails.lineItems.length} items):</span>
                          <span className="font-mono font-bold text-slate-800">₱{receiptFeeDetails.totalFeeAmount.toFixed(2)}</span>
                        </div>
                        <div className="flex justify-between font-bold">
                          {receiptFeeDetails.isPartial ? (
                            <>
                              <span className="text-amber-700">Combined Remaining Balance:</span>
                              <span className="font-mono text-amber-700">₱{receiptFeeDetails.remainingBalance.toFixed(2)}</span>
                            </>
                          ) : (
                            <>
                              <span className="text-emerald-700">All Items Status:</span>
                              <span className="font-mono text-emerald-700">Fully Settled (₱0.00)</span>
                            </>
                          )}
                        </div>
                      </div>
                    )}

                    <div className="bg-slate-50 px-4 py-3 border-t border-slate-200 flex justify-between items-center text-xs">
                      <span className="text-slate-500 font-black uppercase text-[10px]">Total Received Amount</span>
                      <span className="font-mono text-indigo-700 font-black text-base">
                        {showReceipt.coveredBySibling ? (
                          <span className="text-xs bg-indigo-50 border border-indigo-100 text-indigo-700 px-2.5 py-1 rounded font-black uppercase tracking-wide">Sibling Covered</span>
                        ) : (
                          `₱${(receiptFeeDetails?.totalReceiptPaid ?? showReceipt.amountPaid).toFixed(2)}`
                        )}
                      </span>
                    </div>
                  </div>

                  {/* Collector credentials & inline receipt actions */}
                  <div className="space-y-4 pt-1">
                    <div className="flex justify-end items-center gap-2">
                      {isSuperAdmin && (
                        <button 
                          type="button"
                          onClick={() => handleVoidPayment(showReceipt)}
                          className="px-2.5 py-1 text-rose-600 bg-rose-50 border border-rose-100 hover:bg-rose-100 text-[10px] font-black uppercase rounded tracking-wider flex items-center gap-1 shrink-0 transition-colors cursor-pointer"
                        >
                          <Trash2 size={10} /> Void Record
                        </button>
                      )}
                      <button 
                        type="button"
                        onClick={() => {
                          const printWindow = {
                            document: {
                              write: (html: string) => printHTMLContent(html),
                              close: () => {}
                            }
                          };
                          if (printWindow) {
                            const printItems = receiptFeeDetails?.lineItems || [{ payment: showReceipt }];
                            const printCoveredSiblings = receiptFeeDetails?.coveredSiblings || showReceipt.coveredSiblings || [];
                            const printTotalPaid = receiptFeeDetails?.totalReceiptPaid ?? showReceipt.amountPaid;
                            const receiptHTML = `
                            <div style="font-family: Arial, sans-serif; max-width: 100%; margin: 0 auto; color: #111;">
                              <div style="text-align: center; border-bottom: 2px dashed #ccc; padding-bottom: 20px; margin-bottom: 20px;">
                                <div style="font-size: 10px; font-weight: bold; letter-spacing: 2px; color: #666; text-transform: uppercase;">School Parent-Teacher Association (SPTA)</div>
                                <div style="font-size: 18px; font-weight: 900; margin-top: 5px; text-transform: uppercase;">Official Receipt</div>
                                <div style="font-size: 12px; font-weight: bold; color: #333; margin-top: 5px; text-transform: uppercase;">SPTA Contribution</div>
                              </div>
                              
                              <div style="display: flex; justify-content: space-between; margin-bottom: 20px; font-size: 12px;">
                                <div>
                                  <div style="font-size: 10px; color: #666; font-weight: bold; text-transform: uppercase;">OR Number</div>
                                  <div style="font-weight: 900; font-family: monospace; font-size: 22px; color: #dc2626; letter-spacing: 1px; margin-top: 2px;">${showReceipt.orNumber}</div>
                                </div>
                                <div style="text-align: right;">
                                  <div style="font-size: 10px; color: #666; font-weight: bold; text-transform: uppercase;">Payment Date</div>
                                  <div style="font-weight: bold;">${showReceipt.paymentDate}</div>
                                </div>
                              </div>
                              
                              <div style="border: 1px solid #ddd; padding: 15px; border-radius: 8px; margin-bottom: 20px; font-size: 12px; background: #f9f9f9;">
                                <div style="font-size: 10px; font-weight: bold; color: #666; text-transform: uppercase; margin-bottom: 10px; border-bottom: 1px solid #ddd; padding-bottom: 5px;">Learner Details (${showReceipt.schoolYear})</div>
                                <div style="display: flex; justify-content: space-between; margin-bottom: 5px;">
                                  <span style="color: #666;">Full Name:</span>
                                  <span style="font-weight: bold; text-transform: uppercase;">${showReceipt.studentName}</span>
                                </div>
                                <div style="display: flex; justify-content: space-between; margin-bottom: 10px;">
                                  <span style="color: #666;">LRN:</span>
                                  <span style="font-family: monospace; font-weight: bold;">${showReceipt.lrn}</span>
                                </div>
                                <div style="display: flex; justify-content: space-between; border-top: 1px solid #ddd; padding-top: 10px;">
                                  <div>
                                    <div style="font-size: 10px; color: #666;">Section</div>
                                    <div style="font-weight: bold; text-transform: uppercase;">${showReceipt.sectionName}</div>
                                  </div>
                                  <div style="text-align: right;">
                                    <div style="font-size: 10px; color: #666;">Grade Level</div>
                                    <div style="font-weight: bold; text-transform: uppercase;">Grade ${showReceipt.gradeLevel}</div>
                                  </div>
                                </div>

                                ${showReceipt.coveredBySibling && showReceipt.coveredBySiblingPayeeName ? `
                                <div style="display: flex; justify-content: space-between; border-top: 1px solid #ddd; padding-top: 10px; margin-top: 10px; font-size: 11px;">
                                  <span style="color: #666;">Paid by Sibling:</span>
                                  <span style="font-weight: bold; text-transform: uppercase; color: #4338ca;">${showReceipt.coveredBySiblingPayeeName}</span>
                                </div>
                                ` : ''}

                                ${printCoveredSiblings.length > 0 ? `
                                <div style="border-top: 1px solid #ddd; padding-top: 10px; margin-top: 10px; font-size: 11px;">
                                  <div style="font-size: 10px; color: #805ad5; font-weight: bold; text-transform: uppercase; margin-bottom: 5px;">Covered Siblings (Waived)</div>
                                  <div style="background: #faf5ff; border: 1px solid #e9d5ff; padding: 10px; border-radius: 6px;">
                                    ${printCoveredSiblings.map(sib => `
                                      <div style="display: flex; justify-content: space-between; margin-bottom: 3px; font-size: 11px;">
                                        <span style="font-weight: bold; color: #2d3748;">${sib.name}</span>
                                        <span style="color: #666;">${sib.sectionName || 'N/A'} • Grade ${sib.gradeLevel || 'N/A'}</span>
                                      </div>
                                    `).join('')}
                                  </div>
                                </div>
                                ` : ''}
                              </div>
                              
                              <div style="border: 1px solid #ddd; border-radius: 8px; overflow: hidden; margin-bottom: 20px;">
                                <div style="padding: 15px; font-size: 12px;">
                                  ${printItems.map(item => `
                                    <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
                                      <span style="font-weight: bold;">${item.payment.feeName}</span>
                                      <span style="font-weight: bold; font-family: monospace;">${item.payment.coveredBySibling ? 'SIBLING COVERED (PHP 0.00)' : 'PHP ' + item.payment.amountPaid.toFixed(2)}</span>
                                    </div>
                                  `).join('')}
                                </div>
                                <div style="background: #f1f5f9; padding: 15px; border-top: 1px solid #ddd; display: flex; justify-content: space-between; align-items: center;">
                                  <span style="font-size: 10px; font-weight: bold; text-transform: uppercase;">Total Received Amount</span>
                                  <span style="font-size: 16px; font-weight: 900; color: #1e1b4b; font-family: monospace;">${showReceipt.coveredBySibling ? 'SIBLING COVERED (PHP 0.00)' : 'PHP ' + printTotalPaid.toFixed(2)}</span>
                                </div>
                              </div>
                              
                              <div style="border: 1px solid #e0e7ff; background: #eef2ff; border-radius: 8px; padding: 12px 15px; margin-top: 15px; text-align: justify; font-size: 10px; line-height: 1.5; color: #1e293b;">
                                <div style="font-size: 10px; font-weight: 900; color: #1e1b4b; text-transform: uppercase; letter-spacing: 0.5px; text-align: center; margin-bottom: 8px;">NOTICE: VOLUNTARY PTA CONTRIBUTION</div>
                                <p style="margin: 0 0 8px 0;">This payment is strictly voluntary and is not a requirement for enrollment, attendance, promotion, release of school records, issuance of certificates/clearance, or receipt of any school benefit or service. Non-payment shall not result in any penalty or disadvantage to the learner or parent/guardian.</p>
                                <p style="margin: 0 0 8px 0;">This receipt serves solely as an acknowledgment of the voluntary contribution received by the PTA and, by itself, does not establish that the contribution was compulsory or coerced.</p>
                                <div style="font-weight: bold; font-size: 9.5px; color: #3730a3; text-align: center; margin-top: 6px;">In accordance with DepEd Order No. 13, s. 2022.</div>
                              </div>
                            </div>
                            `;
                            printWindow.document.write('<html><head><title>Official PTA Receipt - ' + showReceipt.orNumber + '</title><style>@page { size: A5 portrait; margin: 15mm; } body { padding: 0; margin: 0; }</style></head><body>' + receiptHTML + '<script>window.onload = function() { window.onafterprint = function() { window.close(); }; window.onfocus = function() { setTimeout(function() { window.close(); }, 800); }; setTimeout(function() { window.print(); }, 500); };</script></body></html>');
                            printWindow.document.close();
                          }
                        }}
                        className="px-2.5 py-1 text-indigo-600 bg-indigo-50 border border-indigo-100 hover:bg-indigo-100 text-[10px] font-black uppercase rounded tracking-wider flex items-center gap-1 shrink-0 transition-colors cursor-pointer"
                      >
                        <Printer size={10} /> Print Receipt
                      </button>
                    </div>

                    {/* Highly compliant statutory official disclaimer */}
                    <div className="p-4 bg-indigo-50/60 border border-indigo-100 rounded-2xl space-y-2 text-left">
                      <p className="text-[10.5px] font-black text-indigo-950 uppercase tracking-wide text-center">NOTICE: VOLUNTARY PTA CONTRIBUTION</p>
                      <p className="text-[10px] font-semibold text-slate-700 leading-relaxed">
                        This payment is strictly voluntary and is not a requirement for enrollment, attendance, promotion, release of school records, issuance of certificates/clearance, or receipt of any school benefit or service. Non-payment shall not result in any penalty or disadvantage to the learner or parent/guardian.
                      </p>
                      <p className="text-[10px] font-semibold text-slate-700 leading-relaxed">
                        This receipt serves solely as an acknowledgment of the voluntary contribution received by the PTA and, by itself, does not establish that the contribution was compulsory or coerced.
                      </p>
                      <p className="text-[9.5px] font-extrabold text-indigo-900 text-center pt-1">
                        In accordance with DepEd Order No. 13, s. 2022.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Sticky Bottom Footer Controls */}
              <div className="p-4 border-t border-slate-200 bg-white flex gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleExportPDF}
                  className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black uppercase rounded-xl tracking-widest shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                >
                  <Download size={14} />
                  Export to PDF
                </button>
                <button
                  type="button"
                  onClick={() => { setShowReceipt(null); setReceiptBundlePayments(null); }}
                  className="px-4 py-2.5 border border-slate-200 text-slate-600 text-xs font-bold uppercase rounded-xl hover:bg-slate-50 transition-all cursor-pointer"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Cashier Removal Confirmation Modal */}
      <AnimatePresence>
        {cashierToRemove && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm"
          >
            <motion.div 
              initial={{ scale: 0.95, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 20 }}
              className="bg-white rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl border border-slate-100"
            >
              <div className="p-6 space-y-4">
                <div className="w-12 h-12 bg-rose-100 text-rose-600 rounded-full flex items-center justify-center mb-4">
                  <ShieldAlert size={24} />
                </div>
                
                <div>
                  <h3 className="text-xl font-black text-slate-900">Remove Cashier?</h3>
                  <p className="text-sm text-slate-500 font-medium mt-1">This will revoke financial collection privileges for:</p>
                  <p className="text-sm font-bold text-slate-800 font-mono mt-2 bg-slate-50 p-2 rounded-lg border border-slate-100">{cashierToRemove}</p>
                </div>

                <div className="flex gap-3 pt-4">
                  <button
                    onClick={() => setCashierToRemove(null)}
                    className="flex-1 py-3 bg-white border border-slate-200 text-slate-700 font-bold rounded-xl hover:bg-slate-50 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={confirmRemoveCashier}
                    className="flex-1 py-3 bg-rose-600 text-white font-bold rounded-xl shadow-sm shadow-rose-200 hover:bg-rose-700 hover:shadow-md transition-all flex justify-center items-center gap-2"
                  >
                    <Trash2 size={16} />
                    Revoke
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Assigned Teacher Removal Confirmation Modal */}
      <AnimatePresence>
        {assignedTeacherToRemove && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.95, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 20 }}
              className="bg-white rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl border border-slate-100"
            >
              <div className="p-6 space-y-4">
                <div className="w-12 h-12 bg-rose-100 text-rose-600 rounded-full flex items-center justify-center mb-4">
                  <ShieldAlert size={24} />
                </div>
                <div>
                  <h3 className="text-xl font-black text-slate-900">Remove Teacher Access?</h3>
                  <p className="text-sm text-slate-500 font-medium mt-1">This will revoke School Financial Statement access to all PTA Fees &amp; Contributions for:</p>
                  <p className="text-sm font-bold text-slate-800 font-mono mt-2 bg-slate-50 p-2 rounded-lg border border-slate-100">{assignedTeacherToRemove}</p>
                </div>
                <div className="flex gap-3 pt-4">
                  <button
                    type="button"
                    onClick={() => setAssignedTeacherToRemove(null)}
                    className="flex-1 py-3 bg-white border border-slate-200 text-slate-700 font-bold rounded-xl hover:bg-slate-50 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={confirmRemoveAssignedTeacher}
                    className="flex-1 py-3 bg-rose-600 text-white font-bold rounded-xl shadow-sm shadow-rose-200 hover:bg-rose-700 hover:shadow-md transition-all flex justify-center items-center gap-2"
                  >
                    <Trash2 size={16} />
                    Revoke
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Custom Fee Deletion / Purge Confirmation Modals */}
      <AnimatePresence>
        {deleteConfirmFee && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[210] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          >
            <motion.div 
              initial={{ scale: 0.95, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 20 }}
              className="bg-white rounded-3xl w-full max-w-md overflow-hidden shadow-2xl border border-slate-100"
            >
              <div className="p-6 space-y-4">
                <div className="w-12 h-12 bg-rose-100 text-rose-600 rounded-full flex items-center justify-center">
                  <ShieldAlert size={24} />
                </div>
                
                {deleteConfirmFee === 'all' ? (
                  <div className="space-y-4">
                    <div>
                      <h3 className="text-lg font-black text-slate-900">Purge All Registered Fees?</h3>
                      <p className="text-[10px] font-bold uppercase tracking-wider mt-1 text-rose-600">⚠️ CRITICAL DANGER ZONE ACTION</p>
                      <p className="text-xs text-slate-500 font-semibold leading-relaxed mt-2">
                        You are about to permanently delete <strong className="font-extrabold text-slate-800">{fees.length}</strong> registered voluntary PTA fee configurations. This configuration deletion is immediate, recursive, and cannot be reverted in the future.
                      </p>
                    </div>

                    <div className="bg-rose-50 border border-rose-100 p-3.5 rounded-xl text-xs text-rose-950 space-y-1">
                      <p className="font-extrabold uppercase tracking-wide flex items-center gap-1.5">
                        <AlertCircle size={14} className="text-rose-600 shrink-0" />
                        DESTRUCTION LEVEL CLEARANCE
                      </p>
                      <p className="font-medium text-rose-800/90 mt-1">
                        Any unpaid reference structures or templates for parents in active portals will be fully unlinked. Active billing records configured for this year will be cleared.
                      </p>
                    </div>

                    <div className="space-y-1.5 focus-within:text-indigo-600">
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">
                        Type <strong className="text-rose-600 font-black">DELETE ALL</strong> to verify authorization
                      </label>
                      <input
                        type="text"
                        value={typedConfirmText}
                        onChange={(e) => setTypedConfirmText(e.target.value)}
                        placeholder="Type 'DELETE ALL' in uppercase letters"
                        className="px-3.5 py-2.5 w-full bg-slate-50 border border-slate-200 focus:border-rose-500 focus:ring-1 focus:ring-rose-500 focus:outline-none rounded-xl text-xs font-bold text-slate-800 font-mono tracking-wider transition-all placeholder:font-sans placeholder:normal-case placeholder:text-slate-450 placeholder:font-medium"
                      />
                    </div>

                    <div className="flex gap-3 pt-2">
                      <button
                        onClick={() => {
                          setDeleteConfirmFee(null);
                          setTypedConfirmText('');
                        }}
                        className="flex-1 py-3 bg-white border border-slate-250 text-slate-700 font-bold text-xs uppercase tracking-wider rounded-xl hover:bg-slate-50 transition-colors"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={executeDeleteAllFees}
                        disabled={typedConfirmText !== 'DELETE ALL'}
                        className={`flex-1 py-3 text-white font-heavy text-xs uppercase tracking-wider rounded-xl shadow-sm transition-all flex justify-center items-center gap-1.5 ${
                          typedConfirmText === 'DELETE ALL'
                            ? 'bg-rose-600 hover:bg-rose-700 active:bg-rose-800 shadow-rose-200 hover:shadow-md cursor-pointer font-black'
                            : 'bg-slate-200 text-slate-400 border-none shadow-none cursor-not-allowed font-bold'
                        }`}
                      >
                        <Trash2 size={13} />
                        Delete All Entries
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div>
                      <h3 className="text-lg font-black text-slate-900">Delete PTA Fee Setup?</h3>
                      <p className="text-[10px] font-bold uppercase tracking-wider mt-1 text-indigo-600">SINGLE ITEM CLEANUP</p>
                      <p className="text-xs text-slate-500 font-semibold leading-relaxed mt-2">
                        Are you sure you want to delete the configuration template for this voluntary parent contribution program?
                      </p>
                    </div>

                    <div className="bg-slate-50 border border-slate-100 rounded-xl p-3.5 text-xs space-y-1.5">
                      <div className="flex justify-between items-baseline">
                        <span className="text-slate-400 font-bold">Contribution Program:</span>
                        <span className="text-slate-900 font-black text-right max-w-[180px] truncate" title={deleteConfirmFee.name}>{deleteConfirmFee.name}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400 font-bold">Configured Target:</span>
                        <span className="text-indigo-700 font-black font-mono">₱{deleteConfirmFee.amount}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400 font-bold">Target Period:</span>
                        <span className="text-slate-700 font-bold uppercase">{deleteConfirmFee.semester} (SY {deleteConfirmFee.schoolYear})</span>
                      </div>
                    </div>

                    <div className="flex gap-3 pt-2">
                      <button
                        onClick={() => setDeleteConfirmFee(null)}
                        className="flex-1 py-3 bg-white border border-slate-250 text-slate-700 font-bold text-xs uppercase tracking-wider rounded-xl hover:bg-slate-50 transition-colors"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={() => executeDeleteSingleFee(deleteConfirmFee)}
                        className="flex-1 py-3 bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white font-heavy text-xs uppercase tracking-wider rounded-xl shadow-sm shadow-rose-200 hover:shadow-md transition-all flex justify-center items-center gap-1.5 font-black"
                      >
                        <Trash2 size={13} />
                        Confirm Delete
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Custom Clear Audit Logs Confirmation Modal */}
      <AnimatePresence>
        {showClearAuditConfirm && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.95, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 20 }}
              className="bg-white rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl border border-slate-100"
            >
              <div className="p-6 space-y-4">
                <div className="w-12 h-12 bg-amber-100 text-amber-600 rounded-full flex items-center justify-center">
                  <ShieldAlert size={24} />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-900">Clear All Audit Logs?</h3>
                  <p className="text-xs text-slate-500 font-semibold leading-relaxed mt-2">
                    You are about to permanently delete all <strong className="font-extrabold text-slate-800">{auditLogs.length}</strong> audit log entries for your school. This action is permanently IRREVERSIBLE.
                  </p>
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    onClick={() => setShowClearAuditConfirm(false)}
                    className="flex-1 py-3 bg-white border border-slate-250 text-slate-700 font-bold text-xs uppercase tracking-wider rounded-xl hover:bg-slate-50 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={executeClearAuditLogs}
                    className="flex-1 py-3 bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white font-heavy text-xs uppercase tracking-wider rounded-xl shadow-sm shadow-amber-200 hover:shadow-md transition-all flex justify-center items-center gap-1.5 font-black"
                  >
                    <Trash2 size={13} />
                    Clear All
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Custom Clear All Payments Confirmation Modal */}
      <AnimatePresence>
        {showClearAllPaymentsConfirm && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.95, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 20 }}
              className="bg-white rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl border border-slate-100"
            >
              <div className="p-6 space-y-4">
                <div className="w-12 h-12 bg-rose-100 text-rose-600 rounded-full flex items-center justify-center">
                  <Trash2 size={24} />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-900">Delete ALL Payments?</h3>
                  <p className="text-xs text-slate-500 font-semibold leading-relaxed mt-2">
                    You are about to permanently delete all <strong className="font-extrabold text-slate-800">{payments.length}</strong> payment records for your school. 
                    <br/><br/>
                    <span className="text-rose-600 font-extrabold">This action effectively resets all O.R. numbers to start from 1 upon the next payment.</span> 
                    <br/><br/>
                    This action is permanently IRREVERSIBLE.
                  </p>
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    onClick={() => setShowClearAllPaymentsConfirm(false)}
                    className="flex-1 py-3 bg-white border border-slate-250 text-slate-700 font-bold text-xs uppercase tracking-wider rounded-xl hover:bg-slate-50 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={executeClearAllPayments}
                    className="flex-1 py-3 bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white font-heavy text-xs uppercase tracking-wider rounded-xl shadow-sm shadow-rose-200 hover:shadow-md transition-all flex justify-center items-center gap-1.5 font-black"
                  >
                    <Trash2 size={13} />
                    Confirm & Delete
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Custom Void Payment Confirmation Modal */}
      <AnimatePresence>
        {voidConfirmPayment && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.95, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 20 }}
              className="bg-white rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl border border-slate-100"
            >
              <div className="p-6 space-y-4">
                <div className="w-12 h-12 bg-rose-100 text-rose-600 rounded-full flex items-center justify-center">
                  <AlertTriangle size={24} />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-900">Void Payment?</h3>
                  <p className="text-xs text-slate-500 font-semibold leading-relaxed mt-2">
                    Are you absolutely sure you want to VOID and delete payment of <strong className="font-extrabold text-slate-800">₱{voidConfirmPayment.amountPaid.toLocaleString()}</strong> by <span className="font-bold text-slate-800">{voidConfirmPayment.studentName}</span> logged under <strong className="font-mono bg-slate-100 px-1 rounded text-slate-700">OR-{voidConfirmPayment.orNumber}</strong>? 
                    <br/><br/>
                    This action is permanently IRREVERSIBLE.
                  </p>
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    onClick={() => setVoidConfirmPayment(null)}
                    className="flex-1 py-3 bg-white border border-slate-250 text-slate-700 font-bold text-xs uppercase tracking-wider rounded-xl hover:bg-slate-50 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={executeVoidPayment}
                    className="flex-1 py-3 bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white font-heavy text-xs uppercase tracking-wider rounded-xl shadow-sm shadow-rose-200 hover:shadow-md transition-all flex justify-center items-center gap-1.5 font-black"
                  >
                    <Trash2 size={13} />
                    Confirm & Void
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Sibling Tag Delete Confirmation Modal */}
      <AnimatePresence>
        {siblingTagToDelete && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[320] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.95, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 20 }}
              className="bg-white rounded-3xl w-full max-w-md overflow-hidden shadow-2xl border border-slate-100"
            >
              <div className="p-6 space-y-4">
                <div className="w-12 h-12 bg-rose-100 text-rose-600 rounded-full flex items-center justify-center">
                  <Trash2 size={22} />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-900">Delete Sibling Coverage Tag?</h3>
                  <p className="text-xs text-slate-500 font-semibold leading-relaxed mt-2">
                    Remove sibling tag between <strong className="text-slate-900">{formatStudentName(siblingTagToDelete.owner)}</strong> and <strong className="text-slate-900">{siblingTagToDelete.siblingLabel}</strong>? Learner records will NOT be deleted, and their manual sibling coverage linkage will be removed.
                  </p>
                </div>

                <div className="bg-slate-50 border border-slate-100 rounded-xl p-3 text-[11px] space-y-1">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-400 font-bold">Tag Reason:</span>
                    <span className="text-slate-700 font-bold text-right">{siblingTagToDelete.reasons.join(', ')}</span>
                  </div>
                </div>

                {siblingTagToDelete.relatedWaivers.length > 0 && (canCollectPayments || isSuperAdmin) && (
                  <label className="flex items-start gap-2.5 bg-amber-50 border border-amber-200 rounded-xl p-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={removeWaiversOnDelete}
                      onChange={(e) => setRemoveWaiversOnDelete(e.target.checked)}
                      className="w-4 h-4 text-rose-600 rounded border-amber-300 mt-0.5"
                    />
                    <span className="text-[11px] text-amber-900 font-bold leading-snug">
                      Also remove {siblingTagToDelete.relatedWaivers.length} active PTA sibling waiver record(s) between these learners.
                    </span>
                  </label>
                )}

                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    disabled={deletingSiblingTag}
                    onClick={() => setSiblingTagToDelete(null)}
                    className="flex-1 py-3 bg-white border border-slate-200 text-slate-700 font-bold text-xs uppercase tracking-wider rounded-xl hover:bg-slate-50 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={deletingSiblingTag}
                    onClick={executeDeleteSiblingTag}
                    className="flex-1 py-3 bg-rose-600 hover:bg-rose-700 text-white font-black text-xs uppercase tracking-wider rounded-xl shadow-sm flex justify-center items-center gap-1.5 disabled:opacity-50"
                  >
                    <Trash2 size={13} />
                    {deletingSiblingTag ? 'Deleting...' : 'Delete Tag'}
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bulk Sibling Tags Delete Modal */}
      <AnimatePresence>
        {siblingBulkDeleteTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[320] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.95, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 20 }}
              className="bg-white rounded-3xl w-full max-w-md overflow-hidden shadow-2xl border border-slate-100"
            >
              <div className="p-6 space-y-4">
                <div className="w-12 h-12 bg-rose-100 text-rose-600 rounded-full flex items-center justify-center">
                  <Trash2 size={22} />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-900">Delete All Sibling Tags?</h3>
                  <p className="text-xs text-slate-500 font-semibold leading-relaxed mt-2">
                    Remove all <strong className="text-slate-900">{siblingBulkDeleteTarget.tags.length}</strong> Sibling Coverage tags assigned to <strong className="text-slate-900">{formatStudentName(siblingBulkDeleteTarget.owner)}</strong>? Learner records will not be deleted.
                  </p>
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    disabled={deletingSiblingTag}
                    onClick={() => setSiblingBulkDeleteTarget(null)}
                    className="flex-1 py-3 bg-white border border-slate-200 text-slate-700 font-bold text-xs uppercase tracking-wider rounded-xl hover:bg-slate-50 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={deletingSiblingTag}
                    onClick={executeDeleteAllTagsForStudent}
                    className="flex-1 py-3 bg-rose-600 hover:bg-rose-700 text-white font-black text-xs uppercase tracking-wider rounded-xl shadow-sm flex justify-center items-center gap-1.5 disabled:opacity-50"
                  >
                    <Trash2 size={13} />
                    {deletingSiblingTag ? 'Deleting...' : 'Delete All Tags'}
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Waiver Receipt Delete Modal */}
      <AnimatePresence>
        {waiverPaymentToDelete && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[320] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.95, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 20 }}
              className="bg-white rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl border border-slate-100"
            >
              <div className="p-6 space-y-4">
                <div className="w-12 h-12 bg-rose-100 text-rose-600 rounded-full flex items-center justify-center">
                  <Trash2 size={22} />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-900">Delete Sibling Waiver?</h3>
                  <p className="text-xs text-slate-500 font-semibold leading-relaxed mt-2">
                    Remove the Sibling Coverage waiver for <strong className="text-slate-900">{waiverPaymentToDelete.studentName}</strong> on <strong className="text-indigo-700">{waiverPaymentToDelete.feeName}</strong> (OR-{waiverPaymentToDelete.orNumber})?
                  </p>
                </div>
                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    disabled={deletingSiblingTag}
                    onClick={() => setWaiverPaymentToDelete(null)}
                    className="flex-1 py-3 bg-white border border-slate-200 text-slate-700 font-bold text-xs uppercase tracking-wider rounded-xl hover:bg-slate-50 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={deletingSiblingTag}
                    onClick={executeDeleteWaiverPayment}
                    className="flex-1 py-3 bg-rose-600 hover:bg-rose-700 text-white font-black text-xs uppercase tracking-wider rounded-xl shadow-sm flex justify-center items-center gap-1.5 disabled:opacity-50"
                  >
                    <Trash2 size={13} />
                    {deletingSiblingTag ? 'Deleting...' : 'Delete Waiver'}
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* SCHOOL FINANCIAL STATEMENT PRINT PREVIEW MODAL (matches DTR print preview modal) */}
      {showFinancialPrintPreview && (() => {
        const isLandscape = repReportType === 'section';
        const sheetData = renderFinancialReportSheetData();
        const generatedDate = new Date().toLocaleDateString();

        return (
          <div
            className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-[2px] md:p-6"
            role="dialog"
            aria-modal="true"
            aria-label={`${reportTitle} print preview`}
            onMouseDown={event => {
              if (event.target === event.currentTarget) setShowFinancialPrintPreview(false);
            }}
          >
            <div className="flex max-h-[95vh] w-full max-w-[1060px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-100 shadow-2xl dark:border-slate-800 dark:bg-slate-950">
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    {reportTitle} — Print Preview
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isLandscape ? 'A4 Landscape' : 'A4 Portrait'} &middot; School Year {repSchoolYear}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handlePrintFinancialReport}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700"
                  >
                    <Printer size={14} /> Print / Save PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowFinancialPrintPreview(false)}
                    className="cursor-pointer rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Close
                  </button>
                </div>
              </div>
              <div className="flex-1 overflow-auto p-3 md:p-5">
                <section
                  id="financial-report-print-preview"
                  className={`mx-auto bg-white text-black shadow-sm ${isLandscape ? 'fin-print-landscape' : 'fin-print-portrait'}`}
                >
                  <div className="fin-report-sheet">
                    <h1>PTA FEES &amp; CONTRIBUTIONS</h1>
                    <h2>{reportTitle}</h2>
                    <p className="fin-meta">School Year: {repSchoolYear} | Generated: {generatedDate}</p>

                    {sheetData.mode === 'section' && (
                      <>
                        <h3 className="fin-section-heading">SECTION SUMMARY</h3>
                        <table className="fin-summary-table">
                          <thead>
                            <tr>
                              {(sheetData.summaryTableRows[0] || []).map((cell, cIdx) => (
                                <th key={`sum-h-${cIdx}`}>{String(cell ?? '')}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {sheetData.summaryTableRows.slice(1).map((row, rIdx) => (
                              <tr key={`sum-r-${rIdx}`}>
                                {row.map((cell, cIdx) => (
                                  <td key={`sum-c-${rIdx}-${cIdx}`}>{String(cell ?? '')}</td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>

                        <h3 className="fin-section-heading fin-breakdown-heading">PTA FEES BREAKDOWN PER SECTION</h3>
                        <table className="fin-breakdown-table">
                          <thead>
                            <tr>
                              {(sheetData.breakdownTableRows[0] || []).map((cell, cIdx) => (
                                <th key={`brk-h-${cIdx}`}>{String(cell ?? '')}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {sheetData.breakdownTableRows.slice(1).map((row, rIdx) => (
                              <tr key={`brk-r-${rIdx}`}>
                                {row.map((cell, cIdx) => (
                                  <td key={`brk-c-${rIdx}-${cIdx}`}>{String(cell ?? '')}</td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </>
                    )}

                    {sheetData.mode === 'individual' && (
                      <>
                        <table className="fin-kv-table">
                          <tbody>
                            {sheetData.metaRows.map((row, rIdx) => (
                              <tr key={`ind-m-${rIdx}`}>
                                <td>{String(row[0] ?? '')}</td>
                                <td>{String(row[1] ?? '')}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>

                        {sheetData.detailRows.length > 0 && (
                          <table>
                            <thead>
                              <tr>
                                {(sheetData.detailRows[0] || []).map((cell, cIdx) => (
                                  <th key={`ind-h-${cIdx}`}>{String(cell ?? '')}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {sheetData.detailRows.slice(1).map((row, rIdx) => (
                                <tr key={`ind-r-${rIdx}`}>
                                  {row.map((cell, cIdx) => (
                                    <td key={`ind-c-${rIdx}-${cIdx}`}>{String(cell ?? '')}</td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </>
                    )}

                    {sheetData.mode === 'general' && (
                      <table className={repReportType === 'school' ? 'fin-kv-table' : ''}>
                        {repReportType !== 'school' && sheetData.tableRows.length > 0 && (
                          <thead>
                            <tr>
                              {(sheetData.tableRows[0] || []).map((cell, cIdx) => (
                                <th key={`gen-h-${cIdx}`}>{String(cell ?? '')}</th>
                              ))}
                            </tr>
                          </thead>
                        )}
                        <tbody>
                          {(repReportType === 'school' ? sheetData.tableRows : sheetData.tableRows.slice(1)).map((row, rIdx) => (
                            <tr key={`gen-r-${rIdx}`}>
                              {row.map((cell, cIdx) => (
                                <td key={`gen-c-${rIdx}-${cIdx}`}>{String(cell ?? '')}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}

                    <p className="fin-notice">
                      PTA contributions are voluntary. This report is for financial transparency and recordkeeping.
                    </p>
                  </div>
                </section>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Styled Printable Styles Layer Injector */}
      <style>{`
        #financial-report-print-preview.fin-print-landscape {
          display: block; box-sizing: border-box; width: 297mm; min-width: 297mm; max-width: 297mm;
          margin: 0 auto; padding: 10mm; background: #fff; border: 1px solid #cbd5e1;
        }
        #financial-report-print-preview.fin-print-portrait {
          display: block; box-sizing: border-box; width: 210mm; min-width: 210mm; max-width: 210mm;
          margin: 0 auto; padding: 12mm; background: #fff; border: 1px solid #cbd5e1;
        }
        ${getFinancialReportPrintCss(repReportType === 'section').replace(/\.fin-report-sheet/g, '#financial-report-print-preview .fin-report-sheet')}
        @media (max-width:700px) { #financial-report-print-preview { margin-left: 0; margin-right: 0; } }
        @media print {
          body * {
            visibility: hidden;
          }
          #receipt-print-container, #receipt-print-container * {
            visibility: visible;
          }
          #receipt-print-container {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            border: none;
            box-shadow: none;
            padding: 20px;
          }
        }
      `}</style>
    </div>
  );
}
