import React, { useState, useEffect, useMemo } from 'react';
import {
  ClipboardList, Plus, Search, Printer, Download, Trash2, Edit2, CheckCircle,
  Clock, AlertCircle, ArrowLeft, X, Users, Calendar, Filter, FileSpreadsheet,
  Sparkles, Loader2, Check, Briefcase, FileCheck, Layers
} from 'lucide-react';
import {
  collection, doc, addDoc, updateDoc, deleteDoc, onSnapshot,
  query, where, limit, getDocs, writeBatch
} from 'firebase/firestore';
import { db, handleFirestoreError } from '../firebase';
import {
  UserProfile, AdminTask, AdminTaskTrack, AdminTaskStatus, AdminTaskPriority,
  SchoolFinancialForm
} from '../types';
import { PurchaseItemConsolidation } from './PurchaseItemConsolidation';
import * as XLSX from 'xlsx-js-style';

interface AdminTasksViewProps {
  currentUser: any;
  userProfile: UserProfile | null;
  schoolId: string;
  schoolName?: string;
  division?: string;
  region?: string;
  headOfSchool?: string;
  activeSchoolYear: string;
  isAdminTaskManager: boolean;
  onBack: () => void;
}

type ActiveTab = 'ALL' | 'ADAS' | 'AO' | 'PDO' | 'REPORT';

const TRACK_META: Record<AdminTaskTrack, { label: string; fullTitle: string; badge: string; desc: string }> = {
  ADAS: {
    label: 'ADAS',
    fullTitle: 'Administrative Assistant (ADAS I–III)',
    badge: 'bg-sky-50 text-sky-700 border-sky-200',
    desc: 'Finance liquidation support, DTR & payroll, records, procurement, and supplies'
  },
  AO: {
    label: 'AO',
    fullTitle: 'Administrative Officer (AO II–V)',
    badge: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    desc: 'HR & 201 files, property/RPCPPE, APP/PPMP, BAC compliance, and budget oversight'
  },
  PDO: {
    label: 'PDO',
    fullTitle: 'Project Development Officer (PDO I–II)',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    desc: 'SIP/AIP, DRRM, SBM/MOVs, Brigada Eskwela, Adopt-a-School, and program monitoring'
  },
  General: {
    label: 'General',
    fullTitle: 'General School Administration',
    badge: 'bg-slate-100 text-slate-700 border-slate-200',
    desc: 'Cross-functional administrative and compliance assignments'
  }
};

const PRIORITY_STYLE: Record<AdminTaskPriority, string> = {
  Low: 'bg-slate-100 text-slate-600 border-slate-200',
  Medium: 'bg-blue-50 text-blue-700 border-blue-200',
  High: 'bg-amber-50 text-amber-700 border-amber-200',
  Urgent: 'bg-rose-50 text-rose-700 border-rose-200'
};

const STATUS_STYLE: Record<AdminTaskStatus, string> = {
  Pending: 'bg-slate-100 text-slate-700 border-slate-200',
  'In Progress': 'bg-sky-50 text-sky-700 border-sky-200',
  'For Review': 'bg-amber-50 text-amber-700 border-amber-200',
  Completed: 'bg-emerald-50 text-emerald-700 border-emerald-200'
};

const CATEGORIES_BY_TRACK: Record<AdminTaskTrack, string[]> = {
  ADAS: [
    'MOOE & Liquidation',
    'DTR & Attendance',
    'Payroll & Benefits',
    'Records & Correspondence',
    'Procurement Support (PR/AOQ)',
    'Supplies & RIS Inventory',
    'LIS / EBEIS Support',
    'General Clerical'
  ],
  AO: [
    'HR & 201 File Management',
    'Appointments & Step Increments',
    'Property & RPCPPE Inventory',
    'APP / PPMP & Procurement',
    'BAC Secretariat',
    'Budget & MOOE Oversight',
    'Financial Reports (MRD / FAR 4)',
    'Audit & COA Compliance'
  ],
  PDO: [
    'SIP / AIP Monitoring',
    'DRRM & Safety',
    'Brigada Eskwela / Adopt-a-School',
    'SBM Artifacts & MOVs',
    'WinS / Health & Nutrition',
    'Youth Formation / SSLG',
    'Monitoring & Evaluation (PIR)',
    'Stakeholder Partnerships'
  ],
  General: [
    'General Operations',
    'Reporting & Compliance',
    'Meeting & Coordination',
    'Special Assignment'
  ]
};

interface TaskTemplate {
  title: string;
  description: string;
  category: string;
  priority: AdminTaskPriority;
  recurrence: AdminTask['recurrence'];
  linkedReference?: string;
}

const STANDARD_DEPED_TEMPLATES: Record<'ADAS' | 'AO' | 'PDO', TaskTemplate[]> = {
  ADAS: [
    {
      title: 'Prepare Monthly MOOE Liquidation Report (LR) & CDR',
      description: 'Compile all official receipts, disbursement vouchers, RERs, and update the Cash Disbursement Register for submission to SDO.',
      category: 'MOOE & Liquidation',
      priority: 'High',
      recurrence: 'Monthly',
      linkedReference: 'Appendix 44 / Appendix 36'
    },
    {
      title: 'Consolidate & Verify Personnel DTR (CS Form 48)',
      description: 'Collect monthly DTR logs for teaching and non-teaching staff, verify tardiness/absences, and secure principal signature.',
      category: 'DTR & Attendance',
      priority: 'High',
      recurrence: 'Monthly',
      linkedReference: 'CS Form 48'
    },
    {
      title: 'Process Purchase Requests (PR) & Canvass Quotations',
      description: 'Draft PRs, gather 3 supplier quotations for the AOQ, and prepare IAR attachments for delivered supplies.',
      category: 'Procurement Support (PR/AOQ)',
      priority: 'Medium',
      recurrence: 'Monthly',
      linkedReference: 'Appendix 60 / AOQ / Appendix 62'
    },
    {
      title: 'Update Supply Ledger & Requisition and Issue Slip (RIS)',
      description: 'Log incoming school supplies and record teacher issuances with signed RIS forms.',
      category: 'Supplies & RIS Inventory',
      priority: 'Medium',
      recurrence: 'Monthly',
      linkedReference: 'Appendix 63'
    },
    {
      title: 'Maintain Incoming & Outgoing Records Logbook',
      description: 'Track DepEd memoranda, division issuances, and school communications with proper routing numbers.',
      category: 'Records & Correspondence',
      priority: 'Medium',
      recurrence: 'Weekly',
      linkedReference: 'Records Log'
    },
    {
      title: 'Assist in Payroll, Service Credits & Leave Applications',
      description: 'Prepare supporting documents for Form 6 leave requests, service credit requests, and salary differential claims.',
      category: 'Payroll & Benefits',
      priority: 'Medium',
      recurrence: 'Monthly',
      linkedReference: 'CS Form 6'
    }
  ],
  AO: [
    {
      title: 'Maintain Personnel 201 Files & Service Records',
      description: 'Audit and update employee 201 folders including PDS, SALN, IPCRF, trainings, and service records.',
      category: 'HR & 201 File Management',
      priority: 'Medium',
      recurrence: 'Quarterly',
      linkedReference: 'CS Form 212 / 201'
    },
    {
      title: 'Review & Submit Monthly Report of Disbursements (MRD / FAR 4)',
      description: 'Reconcile MOOE allotments, obligations, and disbursements against bank/check records before SDO deadline.',
      category: 'Financial Reports (MRD / FAR 4)',
      priority: 'Urgent',
      recurrence: 'Monthly',
      linkedReference: 'FAR No. 4'
    },
    {
      title: 'Update Annual Procurement Plan (APP) & PPMP',
      description: 'Align quarterly procurement items with the approved SIP/AIP and MOOE budget allocation.',
      category: 'APP / PPMP & Procurement',
      priority: 'High',
      recurrence: 'Quarterly',
      linkedReference: 'APP / PPMP'
    },
    {
      title: 'Conduct Physical Inventory of School Property (RPCPPE)',
      description: 'Verify equipment tags, update semi-expendable property cards, and reconcile accountable officers.',
      category: 'Property & RPCPPE Inventory',
      priority: 'High',
      recurrence: 'Annual',
      linkedReference: 'Appendix 73'
    },
    {
      title: 'Monitor Appointments, ERF & Step Increment Documents',
      description: 'Track due step increments, reclassification/ERF applications, and plantilla personnel movements.',
      category: 'Appointments & Step Increments',
      priority: 'Medium',
      recurrence: 'Quarterly',
      linkedReference: 'NOSI / Plantilla'
    },
    {
      title: 'Facilitate BAC Meetings & Procurement Compliance Files',
      description: 'Prepare notices, minutes, resolutions, and ensure complete RA 9184 supporting documents per purchase.',
      category: 'BAC Secretariat',
      priority: 'High',
      recurrence: 'Monthly',
      linkedReference: 'BAC Resolution'
    }
  ],
  PDO: [
    {
      title: 'Track School Improvement Plan (SIP) & AIP Milestones',
      description: 'Monitor physical and financial accomplishment of priority improvement projects and update AIP trackers.',
      category: 'SIP / AIP Monitoring',
      priority: 'High',
      recurrence: 'Quarterly',
      linkedReference: 'SIP / AIP'
    },
    {
      title: 'Compile School-Based Management (SBM) MOVs & Artifacts',
      description: 'Organize, validate, and digitize Means of Verification across Leadership, Curriculum, Accountability, and Resources.',
      category: 'SBM Artifacts & MOVs',
      priority: 'High',
      recurrence: 'Quarterly',
      linkedReference: 'SBM Checklist'
    },
    {
      title: 'Submit DRRM Preparedness & Quarterly Drill Report',
      description: 'Document earthquake/fire drills, hazard mapping updates, and RADaR readiness checks.',
      category: 'DRRM & Safety',
      priority: 'High',
      recurrence: 'Quarterly',
      linkedReference: 'NSED / RADaR'
    },
    {
      title: 'Coordinate Brigada Eskwela & Adopt-a-School Partnerships',
      description: 'Log stakeholder pledges, deeds of donation, volunteer hours, and accomplishment documentation.',
      category: 'Brigada Eskwela / Adopt-a-School',
      priority: 'Medium',
      recurrence: 'Annual',
      linkedReference: 'ASP / BE Report'
    },
    {
      title: 'Monitor WinS (Wash in Schools) & Health/SBFP Programs',
      description: 'Track three-star WinS indicators, hygiene facilities, and school feeding program reports.',
      category: 'WinS / Health & Nutrition',
      priority: 'Medium',
      recurrence: 'Monthly',
      linkedReference: 'WinS Tool'
    },
    {
      title: 'Facilitate Quarterly Program Implementation Review (PIR)',
      description: 'Gather performance data across programs, identify bottlenecks, and record catch-up action plans.',
      category: 'Monitoring & Evaluation (PIR)',
      priority: 'High',
      recurrence: 'Quarterly',
      linkedReference: 'PIR Deck'
    }
  ]
};

const isTaskOverdue = (task: AdminTask) => {
  if (!task.dueDate || task.status === 'Completed') return false;
  const today = new Date().toISOString().split('T')[0];
  return task.dueDate < today;
};

export const AdminTasksView: React.FC<AdminTasksViewProps> = ({
  currentUser,
  userProfile,
  schoolId,
  schoolName,
  division,
  region,
  headOfSchool,
  activeSchoolYear,
  isAdminTaskManager,
  onBack
}) => {
  const resolveDefaultTrack = (designation?: string): 'ADAS' | 'AO' | 'PDO' => {
    const d = String(designation || '').trim().toUpperCase();
    if (d === 'PDO') return 'PDO';
    if (d === 'AO' || d === 'PO' || d === 'PROPERTY CUSTODIAN' || d === 'BAC SECRETARIAT') return 'AO';
    return 'ADAS';
  };
  const isDedicatedAdminTrack =
    userProfile?.role === 'admin_staff' &&
    Boolean(userProfile?.adminDesignation);
  const initialTrack = isDedicatedAdminTrack ? resolveDefaultTrack(userProfile?.adminDesignation) : 'ALL';
  const [activeTab, setActiveTab] = useState<ActiveTab>(initialTrack);
  const [tasks, setTasks] = useState<AdminTask[]>([]);
  const [financialForms, setFinancialForms] = useState<SchoolFinancialForm[]>([]);
  const [schoolUsers, setSchoolUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [priorityFilter, setPriorityFilter] = useState<string>('ALL');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('ALL');
  const [reportTrackFilter, setReportTrackFilter] = useState<string>('ALL');

  // Modals
  const [showTaskModal, setShowTaskModal] = useState(false);
  const [editingTask, setEditingTask] = useState<AdminTask | null>(null);
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [templateTrack, setTemplateTrack] = useState<'ADAS' | 'AO' | 'PDO'>(
    resolveDefaultTrack(userProfile?.adminDesignation)
  );

  // Form state
  const [formTitle, setFormTitle] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formTrack, setFormTrack] = useState<AdminTaskTrack>('ADAS');
  const [formCategory, setFormCategory] = useState(CATEGORIES_BY_TRACK.ADAS[0]);
  const [formPriority, setFormPriority] = useState<AdminTaskPriority>('Medium');
  const [formStatus, setFormStatus] = useState<AdminTaskStatus>('Pending');
  const [formRecurrence, setFormRecurrence] = useState<AdminTask['recurrence']>('Monthly');
  const [formDueDate, setFormDueDate] = useState('');
  const [formAssignedEmail, setFormAssignedEmail] = useState('');
  const [formLinkedRef, setFormLinkedRef] = useState('');
  const [formNotes, setFormNotes] = useState('');

  const role = userProfile?.role || '';
  const isFullAdmin =
    role === 'admin' ||
    role === 'system_admin' ||
    role === 'school_head' ||
    isAdminTaskManager;
  const userEmailLower = (currentUser?.email || '').trim().toLowerCase();

  const notify = (msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  useEffect(() => {
    if (!schoolId) {
      setLoading(false);
      return;
    }
    const q = query(
      collection(db, 'admin_tasks'),
      where('schoolId', '==', schoolId),
      limit(300)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AdminTask, 'id'>) }));
        list.sort((a, b) => {
          if (a.status === 'Completed' && b.status !== 'Completed') return 1;
          if (a.status !== 'Completed' && b.status === 'Completed') return -1;
          return (b.createdAt || '').localeCompare(a.createdAt || '');
        });
        setTasks(list);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        notify('Unable to load administrative tasks.', 'error');
        handleFirestoreError(err, 'list', 'admin_tasks');
      }
    );
    return () => unsub();
  }, [schoolId]);

  useEffect(() => {
    if (!schoolId || activeTab !== 'ADAS') return;
    const q = query(
      collection(db, 'school_financial_forms'),
      where('schoolId', '==', schoolId),
      limit(300)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<SchoolFinancialForm, 'id'>) }))
          .filter((f) => f.formType === 'PR' || f.formType === 'PO');
        list.sort((a, b) => (b.date || b.createdAt || '').localeCompare(a.date || a.createdAt || ''));
        setFinancialForms(list);
      },
      (err) => {
        console.error('Failed to load purchase forms for ADAS consolidation:', err);
        handleFirestoreError(err, 'list', 'school_financial_forms');
      }
    );
    return () => unsub();
  }, [schoolId, activeTab]);

  useEffect(() => {
    if (!schoolId) return;
    const loadUsers = async () => {
      try {
        const q = query(collection(db, 'users'), where('schoolId', '==', schoolId), limit(200));
        const snap = await getDocs(q);
        const ADMIN_DESIGNATIONS = new Set([
          'ADAS', 'AO', 'PDO', 'PO', 'Bookkeeper', 'Disbursing Officer',
          'Property Custodian', 'BAC Secretariat', 'Other'
        ]);
        const list = snap.docs
          .map((d) => d.data() as UserProfile)
          .filter((u) => {
            if (u.role === 'admin_staff') return true;
            const desig = String(u.adminDesignation || '').trim();
            return desig.length > 0 && (ADMIN_DESIGNATIONS.has(desig) || /adas|ao|pdo|\bpo\b|bookkeeper|disburs|property|custodian|bac/i.test(desig));
          });
        list.sort((a, b) => (a.displayName || a.email).localeCompare(b.displayName || b.email));
        setSchoolUsers(list);
      } catch (err) {
        console.error('Failed to load school staff for task assignment:', err);
      }
    };
    loadUsers();
  }, [schoolId]);

  const stats = useMemo(() => {
    const scope =
      activeTab === 'ADAS' || activeTab === 'AO' || activeTab === 'PDO'
        ? tasks.filter((t) => t.track === activeTab)
        : tasks;
    return {
      total: scope.length,
      pending: scope.filter((t) => t.status === 'Pending').length,
      inProgress: scope.filter((t) => t.status === 'In Progress').length,
      forReview: scope.filter((t) => t.status === 'For Review').length,
      completed: scope.filter((t) => t.status === 'Completed').length,
      overdue: scope.filter(isTaskOverdue).length
    };
  }, [tasks, activeTab]);

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter((t) => {
      if (activeTab === 'ADAS' || activeTab === 'AO' || activeTab === 'PDO') {
        if (t.track !== activeTab) return false;
      }
      if (activeTab === 'REPORT' && reportTrackFilter !== 'ALL' && t.track !== reportTrackFilter) {
        return false;
      }
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      if (priorityFilter !== 'ALL' && t.priority !== priorityFilter) return false;
      if (assigneeFilter === 'MINE') {
        if ((t.assignedToEmail || '').toLowerCase() !== userEmailLower && t.createdBy !== currentUser?.uid) {
          return false;
        }
      } else if (assigneeFilter !== 'ALL') {
        if ((t.assignedToEmail || '').toLowerCase() !== assigneeFilter.toLowerCase()) return false;
      }
      if (q) {
        const hay = `${t.title} ${t.description || ''} ${t.category} ${t.assignedToName || ''} ${t.assignedToEmail || ''} ${t.linkedReference || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tasks, activeTab, statusFilter, priorityFilter, assigneeFilter, reportTrackFilter, searchQuery, userEmailLower, currentUser?.uid]);

  const canEditTask = (task: AdminTask) => {
    if (isFullAdmin) return true;
    return (
      task.createdBy === currentUser?.uid ||
      (task.assignedToEmail || '').toLowerCase() === userEmailLower
    );
  };

  const canDeleteTask = (task: AdminTask) => {
    if (isFullAdmin) return true;
    return task.createdBy === currentUser?.uid;
  };

  const openCreateModal = (defaultTrack?: AdminTaskTrack) => {
    const tr =
      defaultTrack ||
      (activeTab === 'ADAS' || activeTab === 'AO' || activeTab === 'PDO'
        ? activeTab
        : resolveDefaultTrack(userProfile?.adminDesignation));
    setEditingTask(null);
    setFormTitle('');
    setFormDescription('');
    setFormTrack(tr);
    setFormCategory(CATEGORIES_BY_TRACK[tr][0]);
    setFormPriority('Medium');
    setFormStatus('Pending');
    setFormRecurrence('Monthly');
    setFormDueDate('');
    setFormAssignedEmail(currentUser?.email || '');
    setFormLinkedRef('');
    setFormNotes('');
    setShowTaskModal(true);
  };

  const openEditModal = (task: AdminTask) => {
    setEditingTask(task);
    setFormTitle(task.title);
    setFormDescription(task.description || '');
    setFormTrack(task.track);
    setFormCategory(task.category || CATEGORIES_BY_TRACK[task.track][0]);
    setFormPriority(task.priority);
    setFormStatus(task.status);
    setFormRecurrence(task.recurrence);
    setFormDueDate(task.dueDate || '');
    setFormAssignedEmail(task.assignedToEmail || '');
    setFormLinkedRef(task.linkedReference || '');
    setFormNotes(task.accomplishmentNotes || '');
    setShowTaskModal(true);
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim() || !schoolId || !currentUser?.uid) return;
    setSaving(true);
    try {
      const matchedUser = schoolUsers.find(
        (u) => (u.email || '').toLowerCase() === formAssignedEmail.trim().toLowerCase()
      );
      const assignedToEmail = formAssignedEmail.trim().slice(0, 160);
      const assignedToName = (
        matchedUser?.displayName ||
        (assignedToEmail.toLowerCase() === userEmailLower ? userProfile?.displayName || currentUser.displayName : '') ||
        assignedToEmail.split('@')[0] ||
        ''
      ).slice(0, 120);

      const now = new Date().toISOString();
      if (editingTask) {
        await updateDoc(doc(db, 'admin_tasks', editingTask.id), {
          title: formTitle.trim().slice(0, 200),
          description: formDescription.trim().slice(0, 1500),
          track: formTrack,
          category: formCategory.trim().slice(0, 100),
          priority: formPriority,
          status: formStatus,
          recurrence: formRecurrence,
          dueDate: formDueDate,
          assignedToEmail,
          assignedToName,
          linkedReference: formLinkedRef.trim().slice(0, 120),
          accomplishmentNotes: formNotes.trim().slice(0, 1500),
          completedAt: formStatus === 'Completed' ? editingTask.completedAt || now : '',
          updatedAt: now
        });
        notify('Administrative task updated.');
      } else {
        await addDoc(collection(db, 'admin_tasks'), {
          schoolId,
          schoolYear: activeSchoolYear || '',
          title: formTitle.trim().slice(0, 200),
          description: formDescription.trim().slice(0, 1500),
          track: formTrack,
          category: formCategory.trim().slice(0, 100),
          priority: formPriority,
          status: formStatus,
          recurrence: formRecurrence,
          dueDate: formDueDate,
          assignedToEmail,
          assignedToName,
          linkedReference: formLinkedRef.trim().slice(0, 120),
          accomplishmentNotes: formNotes.trim().slice(0, 1500),
          completedAt: formStatus === 'Completed' ? now : '',
          createdBy: currentUser.uid,
          createdByEmail: currentUser.email || '',
          createdByName: userProfile?.displayName || currentUser.displayName || currentUser.email || '',
          createdAt: now,
          updatedAt: now
        });
        notify('Administrative task created.');
      }
      setShowTaskModal(false);
    } catch (err) {
      notify('Unable to save task. Please check your permissions and try again.', 'error');
      handleFirestoreError(err, editingTask ? 'update' : 'create', 'admin_tasks');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickStatus = async (task: AdminTask, nextStatus: AdminTaskStatus) => {
    try {
      const now = new Date().toISOString();
      await updateDoc(doc(db, 'admin_tasks', task.id), {
        status: nextStatus,
        completedAt: nextStatus === 'Completed' ? now : '',
        updatedAt: now
      });
      notify(`Task marked as ${nextStatus}.`);
    } catch (err) {
      notify('Unable to update task status.', 'error');
      handleFirestoreError(err, 'update', 'admin_tasks');
    }
  };

  const handleDeleteTask = async (task: AdminTask) => {
    try {
      await deleteDoc(doc(db, 'admin_tasks', task.id));
      notify('Task deleted.');
    } catch (err) {
      notify('Unable to delete task.', 'error');
      handleFirestoreError(err, 'delete', 'admin_tasks');
    }
  };

  const handleLoadTemplates = async () => {
    if (!schoolId || !currentUser?.uid) return;
    setLoadingTemplates(true);
    try {
      const templates = STANDARD_DEPED_TEMPLATES[templateTrack];
      const existingTitles = new Set(
        tasks.filter((t) => t.track === templateTrack).map((t) => t.title.toLowerCase())
      );
      const toCreate = templates.filter((tpl) => !existingTitles.has(tpl.title.toLowerCase()));
      if (toCreate.length === 0) {
        notify(`All standard ${templateTrack} tasks are already in your list.`);
        setShowTemplateModal(false);
        return;
      }
      const batch = writeBatch(db);
      const now = new Date().toISOString();
      for (const tpl of toCreate) {
        const ref = doc(collection(db, 'admin_tasks'));
        batch.set(ref, {
          schoolId,
          schoolYear: activeSchoolYear || '',
          title: tpl.title,
          description: tpl.description,
          track: templateTrack,
          category: tpl.category,
          priority: tpl.priority,
          status: 'Pending',
          recurrence: tpl.recurrence,
          dueDate: '',
          assignedToEmail: currentUser.email || '',
          assignedToName: userProfile?.displayName || currentUser.displayName || (currentUser.email || '').split('@')[0],
          linkedReference: tpl.linkedReference || '',
          accomplishmentNotes: '',
          completedAt: '',
          createdBy: currentUser.uid,
          createdByEmail: currentUser.email || '',
          createdByName: userProfile?.displayName || currentUser.displayName || currentUser.email || '',
          createdAt: now,
          updatedAt: now
        });
      }
      await batch.commit();
      notify(`Added ${toCreate.length} standard ${templateTrack} task templates.`);
      setShowTemplateModal(false);
      setActiveTab(templateTrack);
    } catch (err) {
      notify('Unable to load task templates.', 'error');
      handleFirestoreError(err, 'create', 'admin_tasks');
    } finally {
      setLoadingTemplates(false);
    }
  };

  const handleExportExcel = () => {
    const rows = filteredTasks.map((t, idx) => ({
      'No.': idx + 1,
      Track: t.track,
      Category: t.category,
      'Task Title': t.title,
      Description: t.description || '',
      Priority: t.priority,
      Status: t.status,
      Recurrence: t.recurrence,
      'Due Date': t.dueDate || '',
      'Assigned To': t.assignedToName || t.assignedToEmail || '',
      'Reference / Form': t.linkedReference || '',
      'Accomplishment Notes': t.accomplishmentNotes || '',
      'Completed At': t.completedAt ? t.completedAt.split('T')[0] : ''
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
      { wch: 5 }, { wch: 8 }, { wch: 26 }, { wch: 36 }, { wch: 42 },
      { wch: 10 }, { wch: 13 }, { wch: 12 }, { wch: 12 }, { wch: 24 },
      { wch: 20 }, { wch: 34 }, { wch: 13 }
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Admin Tasks');
    XLSX.writeFile(wb, `Admin_Tasks_${activeTab}_${activeSchoolYear || 'SY'}.xlsx`);
  };

  const tabs: { id: ActiveTab; label: string; badge?: number }[] = [
    { id: 'ALL', label: 'All Tasks', badge: tasks.length },
    { id: 'ADAS', label: 'ADAS', badge: tasks.filter((t) => t.track === 'ADAS').length },
    { id: 'AO', label: 'AO', badge: tasks.filter((t) => t.track === 'AO').length },
    { id: 'PDO', label: 'PDO', badge: tasks.filter((t) => t.track === 'PDO').length },
    { id: 'REPORT', label: 'Accomplishment Report' }
  ];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-[120] print:hidden">
          <div
            className={`px-4 py-3 rounded-xl shadow-lg border text-sm font-semibold flex items-center gap-2 ${
              toast.type === 'success'
                ? 'bg-emerald-600 text-white border-emerald-700'
                : 'bg-rose-600 text-white border-rose-700'
            }`}
          >
            {toast.type === 'success' ? <CheckCircle className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
            {toast.msg}
          </div>
        </div>
      )}

      {/* Unified Page Header */}
      <header className="sticky top-0 z-30 w-full shrink-0 border-b border-slate-200/90 bg-white/95 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/95 print:hidden">
        <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-8 lg:px-10">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              title="Back to Dashboard"
              aria-label="Back to Dashboard"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-indigo-200/80 bg-indigo-50 text-indigo-600 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-400">
              <ClipboardList className="w-[18px] h-[18px]" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-indigo-600 dark:text-indigo-400">
                School Operations
              </p>
              <h1 className="truncate text-lg font-semibold leading-tight tracking-tight text-slate-900 dark:text-white sm:text-xl">
                Administrative Tasks
              </h1>
              <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                ADAS, AO &amp; PDO Compliance Tracker{schoolName ? ` · ${schoolName}` : ''}{activeSchoolYear ? ` · SY ${activeSchoolYear}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => {
                setTemplateTrack(activeTab === 'AO' ? 'AO' : activeTab === 'PDO' ? 'PDO' : 'ADAS');
                setShowTemplateModal(true);
              }}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Load Templates
            </button>
            <button
              onClick={handleExportExcel}
              className="hidden md:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-bold transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Export
            </button>
            <button
              onClick={() => openCreateModal()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition-colors"
            >
              <Plus className="w-4 h-4" />
              New Task
            </button>
          </div>
        </div>

        {/* Tab Bar */}
        <div className="flex items-center gap-1 overflow-x-auto border-t border-slate-100 px-5 sm:px-8 lg:px-10 dark:border-slate-800 no-scrollbar">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`relative px-4 py-2.5 text-xs font-bold whitespace-nowrap transition-colors flex items-center gap-1.5 border-b-2 ${
                  active
                    ? 'border-indigo-600 text-indigo-700 bg-indigo-50/40'
                    : 'border-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-50'
                }`}
              >
                {tab.label}
                {typeof tab.badge === 'number' && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                      active ? 'bg-indigo-600 text-white' : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      <main className="flex-1 max-w-[1600px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Track Description Banner */}
        {(activeTab === 'ADAS' || activeTab === 'AO' || activeTab === 'PDO') && (
          <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
            <div className="flex items-start gap-3">
              <div className={`px-2.5 py-1 rounded-lg text-xs font-black border ${TRACK_META[activeTab].badge}`}>
                {TRACK_META[activeTab].label}
              </div>
              <div>
                <h2 className="text-sm font-black text-slate-800">{TRACK_META[activeTab].fullTitle}</h2>
                <p className="text-xs text-slate-500">{TRACK_META[activeTab].desc}</p>
              </div>
            </div>
            <button
              onClick={() => {
                setTemplateTrack(activeTab);
                setShowTemplateModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 text-xs font-bold transition-colors shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Add {activeTab} Standard Tasks
            </button>
          </div>
        )}

        {/* ADAS Auto-Count Consolidated Purchase Items */}
        {activeTab === 'ADAS' && (
          <PurchaseItemConsolidation
            forms={financialForms}
            schoolId={schoolId}
            defaultSourceScope="PR"
            title="Purchase Items Summary (Auto-Count by Item & pc)"
            subtitle="Automatically combines and counts pcs/units across identical Purchase Request items submitted by teachers and staff."
          />
        )}

        {/* KPI Cards */}
        {activeTab !== 'REPORT' && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 print:hidden">
            {[
              { label: 'Total Tasks', value: stats.total, color: 'text-slate-800', bg: 'bg-white border-slate-200', icon: Layers },
              { label: 'Pending', value: stats.pending, color: 'text-slate-700', bg: 'bg-white border-slate-200', icon: Clock },
              { label: 'In Progress', value: stats.inProgress, color: 'text-sky-700', bg: 'bg-sky-50/60 border-sky-200', icon: Briefcase },
              { label: 'For Review', value: stats.forReview, color: 'text-amber-700', bg: 'bg-amber-50/60 border-amber-200', icon: FileCheck },
              { label: 'Completed', value: stats.completed, color: 'text-emerald-700', bg: 'bg-emerald-50/60 border-emerald-200', icon: CheckCircle },
              { label: 'Overdue', value: stats.overdue, color: 'text-rose-700', bg: 'bg-rose-50/60 border-rose-200', icon: AlertCircle }
            ].map((kpi) => {
              const Icon = kpi.icon;
              return (
                <div key={kpi.label} className={`rounded-2xl border p-4 ${kpi.bg}`}>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">{kpi.label}</span>
                    <Icon className={`w-4 h-4 ${kpi.color} opacity-80`} />
                  </div>
                  <div className={`text-2xl font-black ${kpi.color}`}>{kpi.value}</div>
                </div>
              );
            })}
          </div>
        )}

        {/* Filters */}
        {activeTab !== 'REPORT' && (
          <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row gap-3 items-stretch lg:items-center print:hidden">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search tasks, references, categories, or personnel..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
              />
            </div>
            <div className="flex flex-wrap gap-2 items-center">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-500 mr-1">
                <Filter className="w-3.5 h-3.5" />
                Filters:
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              >
                <option value="ALL">All Statuses</option>
                <option value="Pending">Pending</option>
                <option value="In Progress">In Progress</option>
                <option value="For Review">For Review</option>
                <option value="Completed">Completed</option>
              </select>
              <select
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              >
                <option value="ALL">All Priorities</option>
                <option value="Urgent">Urgent</option>
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
              <select
                value={assigneeFilter}
                onChange={(e) => setAssigneeFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 max-w-[200px]"
              >
                <option value="ALL">All Admin Personnel</option>
                <option value="MINE">Assigned to / Created by Me</option>
                {schoolUsers.map((u) => (
                  <option key={u.uid} value={u.email}>
                    {u.displayName || u.email} ({u.adminDesignation || 'Admin Staff'})
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {/* Task List */}
        {activeTab !== 'REPORT' && (
          loading ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-12 flex flex-col items-center justify-center text-slate-500 gap-2">
              <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
              <span className="text-sm font-semibold">Loading administrative tasks...</span>
            </div>
          ) : filteredTasks.length === 0 ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-12 flex flex-col items-center justify-center text-center">
              <div className="w-12 h-12 rounded-2xl bg-indigo-50 flex items-center justify-center text-indigo-600 mb-3">
                <ClipboardList className="w-6 h-6" />
              </div>
              <h3 className="text-base font-black text-slate-800">No administrative tasks found</h3>
              <p className="text-xs text-slate-500 max-w-md mt-1 mb-5">
                Create a new ADAS, AO, or PDO task or load standard DepEd templates to kick off your compliance tracker.
              </p>
              <div className="flex flex-wrap gap-2 justify-center">
                <button
                  onClick={() => openCreateModal()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold"
                >
                  <Plus className="w-4 h-4" />
                  Create Task
                </button>
                <button
                  onClick={() => {
                    setTemplateTrack(activeTab === 'AO' ? 'AO' : activeTab === 'PDO' ? 'PDO' : 'ADAS');
                    setShowTemplateModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold"
                >
                  <Sparkles className="w-4 h-4" />
                  Load Standard Templates
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredTasks.map((task) => {
                const overdue = isTaskOverdue(task);
                const editable = canEditTask(task);
                const deletable = canDeleteTask(task);
                return (
                  <div
                    key={task.id}
                    className={`bg-white border rounded-2xl p-4 sm:p-5 transition-all hover:shadow-sm ${
                      task.status === 'Completed'
                        ? 'border-emerald-200/80 bg-emerald-50/10'
                        : overdue
                        ? 'border-rose-200'
                        : 'border-slate-200'
                    }`}
                  >
                    <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                      <div className="space-y-2 flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase border ${TRACK_META[task.track].badge}`}>
                            {task.track}
                          </span>
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                            {task.category}
                          </span>
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase border ${PRIORITY_STYLE[task.priority]}`}>
                            {task.priority}
                          </span>
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-50 text-slate-500 border border-slate-200">
                            {task.recurrence}
                          </span>
                          {overdue && (
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-rose-600 text-white">
                              Overdue
                            </span>
                          )}
                        </div>

                        <h3 className={`text-sm sm:text-base font-black leading-snug ${task.status === 'Completed' ? 'text-slate-500 line-through' : 'text-slate-800'}`}>
                          {task.title}
                        </h3>

                        {task.description && (
                          <p className="text-xs text-slate-600 leading-relaxed">{task.description}</p>
                        )}

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] font-semibold text-slate-500 pt-1">
                          {(task.assignedToName || task.assignedToEmail) && (
                            <span className="inline-flex items-center gap-1">
                              <Users className="w-3.5 h-3.5 text-indigo-500" />
                              {task.assignedToName || task.assignedToEmail}
                            </span>
                          )}
                          {task.dueDate && (
                            <span className={`inline-flex items-center gap-1 ${overdue ? 'text-rose-600 font-bold' : ''}`}>
                              <Calendar className="w-3.5 h-3.5" />
                              Due {task.dueDate}
                            </span>
                          )}
                          {task.linkedReference && (
                            <span className="inline-flex items-center gap-1 text-slate-600">
                              <FileCheck className="w-3.5 h-3.5 text-emerald-600" />
                              Ref: {task.linkedReference}
                            </span>
                          )}
                        </div>

                        {task.accomplishmentNotes && (
                          <div className="mt-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-700">
                            <span className="font-black text-slate-500 uppercase text-[10px] tracking-wider mr-1.5">Notes:</span>
                            {task.accomplishmentNotes}
                          </div>
                        )}
                      </div>

                      <div className="flex sm:flex-row md:flex-col items-center md:items-end gap-2 shrink-0">
                        {editable ? (
                          <select
                            value={task.status}
                            onChange={(e) => handleQuickStatus(task, e.target.value as AdminTaskStatus)}
                            className={`px-3 py-1.5 rounded-xl border text-xs font-black focus:outline-none focus:ring-2 focus:ring-indigo-500/30 ${STATUS_STYLE[task.status]}`}
                          >
                            <option value="Pending">Pending</option>
                            <option value="In Progress">In Progress</option>
                            <option value="For Review">For Review</option>
                            <option value="Completed">Completed</option>
                          </select>
                        ) : (
                          <span className={`px-3 py-1.5 rounded-xl border text-xs font-black ${STATUS_STYLE[task.status]}`}>
                            {task.status}
                          </span>
                        )}

                        <div className="flex items-center gap-1.5">
                          {editable && (
                            <button
                              onClick={() => openEditModal(task)}
                              className="p-2 rounded-xl bg-slate-100 hover:bg-indigo-100 hover:text-indigo-700 text-slate-600 transition-colors"
                              title="Edit Task"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {editable && task.status !== 'Completed' && (
                            <button
                              onClick={() => handleQuickStatus(task, 'Completed')}
                              className="p-2 rounded-xl bg-emerald-50 hover:bg-emerald-600 hover:text-white text-emerald-700 transition-colors"
                              title="Mark Completed"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {deletable && (
                            <button
                              onClick={() => handleDeleteTask(task)}
                              className="p-2 rounded-xl bg-rose-50 hover:bg-rose-600 hover:text-white text-rose-600 transition-colors"
                              title="Delete Task"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        )}

        {/* Accomplishment Report Tab */}
        {activeTab === 'REPORT' && (
          <div className="space-y-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={reportTrackFilter}
                  onChange={(e) => setReportTrackFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-white"
                >
                  <option value="ALL">All Tracks (ADAS, AO, PDO)</option>
                  <option value="ADAS">ADAS Only</option>
                  <option value="AO">AO Only</option>
                  <option value="PDO">PDO Only</option>
                  <option value="General">General Only</option>
                </select>
                <select
                  value={assigneeFilter}
                  onChange={(e) => setAssigneeFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-white"
                >
                  <option value="ALL">All Admin Personnel</option>
                  <option value="MINE">My Tasks</option>
                  {schoolUsers.map((u) => (
                    <option key={u.uid} value={u.email}>
                      {u.displayName || u.email} {u.adminDesignation ? `(${u.adminDesignation})` : '(Admin Staff)'}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleExportExcel}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-bold"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export Excel
                </button>
                <button
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print Official Report
                </button>
              </div>
            </div>

            <div className="bg-white border border-slate-300 rounded-2xl p-6 sm:p-10 shadow-sm print:border-none print:shadow-none print:p-0">
              {/* Official Header */}
              <div className="text-center border-b-2 border-slate-800 pb-4 mb-6">
                <p className="text-xs font-semibold uppercase tracking-widest text-slate-600">Republic of the Philippines</p>
                <p className="text-sm font-black uppercase tracking-wide text-slate-900">Department of Education</p>
                {region && <p className="text-xs font-semibold text-slate-700">{region}</p>}
                {division && <p className="text-xs font-semibold text-slate-700">Schools Division of {division}</p>}
                <p className="text-sm font-bold text-slate-900 mt-1">{schoolName || 'School'}</p>
                <h2 className="text-base font-black uppercase tracking-wider text-slate-900 mt-3">
                  Administrative Accomplishment Report
                </h2>
                <p className="text-xs font-semibold text-slate-600">
                  {reportTrackFilter === 'ALL' ? 'ADAS, AO & PDO Personnel' : TRACK_META[reportTrackFilter as AdminTaskTrack]?.fullTitle || reportTrackFilter}
                  {activeSchoolYear ? ` • SY ${activeSchoolYear}` : ''} • Generated {new Date().toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' })}
                </p>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse border border-slate-400">
                  <thead>
                    <tr className="bg-slate-100 text-slate-800">
                      <th className="border border-slate-400 px-2 py-2 text-center w-8">#</th>
                      <th className="border border-slate-400 px-2 py-2 text-left">Track</th>
                      <th className="border border-slate-400 px-2 py-2 text-left">Key Result Area / Task</th>
                      <th className="border border-slate-400 px-2 py-2 text-left">Assigned To</th>
                      <th className="border border-slate-400 px-2 py-2 text-left">Reference / MOV</th>
                      <th className="border border-slate-400 px-2 py-2 text-center">Status</th>
                      <th className="border border-slate-400 px-2 py-2 text-left">Accomplishment / Remarks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTasks.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="border border-slate-400 px-4 py-8 text-center text-slate-500">
                          No tasks match the current filter.
                        </td>
                      </tr>
                    ) : (
                      filteredTasks.map((t, i) => (
                        <tr key={t.id} className="align-top">
                          <td className="border border-slate-400 px-2 py-2 text-center font-semibold">{i + 1}</td>
                          <td className="border border-slate-400 px-2 py-2 font-black">{t.track}</td>
                          <td className="border border-slate-400 px-2 py-2">
                            <div className="font-bold text-slate-900">{t.title}</div>
                            <div className="text-[10px] text-slate-600">{t.category} • {t.recurrence}</div>
                          </td>
                          <td className="border border-slate-400 px-2 py-2">{t.assignedToName || t.assignedToEmail || '—'}</td>
                          <td className="border border-slate-400 px-2 py-2">{t.linkedReference || '—'}</td>
                          <td className="border border-slate-400 px-2 py-2 text-center font-bold">{t.status}</td>
                          <td className="border border-slate-400 px-2 py-2">{t.accomplishmentNotes || '—'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Signature Block */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-8 mt-12 pt-4 text-xs">
                <div>
                  <p className="text-slate-600 mb-8">Prepared by:</p>
                  <div className="border-t border-slate-800 pt-1">
                    <p className="font-black uppercase text-slate-900">
                      {userProfile?.displayName || currentUser?.displayName || '_______________________'}
                    </p>
                    <p className="text-[11px] text-slate-600">
                      {userProfile?.adminDesignation || userProfile?.role?.replace('_', ' ') || 'Administrative Personnel'}
                    </p>
                  </div>
                </div>
                <div>
                  <p className="text-slate-600 mb-8">Reviewed by:</p>
                  <div className="border-t border-slate-800 pt-1">
                    <p className="font-black uppercase text-slate-900">_______________________</p>
                    <p className="text-[11px] text-slate-600">Administrative Officer / Finance Designate</p>
                  </div>
                </div>
                <div>
                  <p className="text-slate-600 mb-8">Approved by:</p>
                  <div className="border-t border-slate-800 pt-1">
                    <p className="font-black uppercase text-slate-900">{headOfSchool || '_______________________'}</p>
                    <p className="text-[11px] text-slate-600">School Head / Principal</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Create / Edit Task Modal */}
      {showTaskModal && (
        <div className="fixed inset-0 z-[100] bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto print:hidden">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl border border-slate-200 overflow-hidden my-8">
            <div className="px-6 py-4 bg-gradient-to-r from-indigo-600 to-sky-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ClipboardList className="w-5 h-5" />
                <h2 className="text-base font-black">{editingTask ? 'Edit Administrative Task' : 'New Administrative Task'}</h2>
              </div>
              <button onClick={() => setShowTaskModal(false)} className="p-1.5 rounded-xl hover:bg-white/20 transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveTask} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
              <div>
                <label className="block text-xs font-black text-slate-600 uppercase tracking-wider mb-1">Task Title *</label>
                <input
                  required
                  type="text"
                  maxLength={200}
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="e.g., Prepare Monthly MOOE Liquidation Report (Appendix 44)"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-black text-slate-600 uppercase tracking-wider mb-1">Position Track *</label>
                  <select
                    value={formTrack}
                    onChange={(e) => {
                      const next = e.target.value as AdminTaskTrack;
                      setFormTrack(next);
                      setFormCategory(CATEGORIES_BY_TRACK[next][0]);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                  >
                    <option value="ADAS">ADAS (Administrative Assistant)</option>
                    <option value="AO">AO (Administrative Officer)</option>
                    <option value="PDO">PDO (Project Development Officer)</option>
                    <option value="General">General Administration</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-black text-slate-600 uppercase tracking-wider mb-1">Category</label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                  >
                    {CATEGORIES_BY_TRACK[formTrack].map((cat) => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-black text-slate-600 uppercase tracking-wider mb-1">Priority</label>
                  <select
                    value={formPriority}
                    onChange={(e) => setFormPriority(e.target.value as AdminTaskPriority)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
                  >
                    <option value="Low">Low</option>
                    <option value="Medium">Medium</option>
                    <option value="High">High</option>
                    <option value="Urgent">Urgent</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-black text-slate-600 uppercase tracking-wider mb-1">Status</label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as AdminTaskStatus)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
                  >
                    <option value="Pending">Pending</option>
                    <option value="In Progress">In Progress</option>
                    <option value="For Review">For Review</option>
                    <option value="Completed">Completed</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-black text-slate-600 uppercase tracking-wider mb-1">Recurrence</label>
                  <select
                    value={formRecurrence}
                    onChange={(e) => setFormRecurrence(e.target.value as AdminTask['recurrence'])}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
                  >
                    <option value="One-time">One-time</option>
                    <option value="Weekly">Weekly</option>
                    <option value="Monthly">Monthly</option>
                    <option value="Quarterly">Quarterly</option>
                    <option value="Annual">Annual</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-black text-slate-600 uppercase tracking-wider mb-1">Assigned Personnel</label>
                  <select
                    value={formAssignedEmail}
                    onChange={(e) => setFormAssignedEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
                  >
                    <option value="">-- Unassigned --</option>
                    {formAssignedEmail && !schoolUsers.some((u) => (u.email || '').toLowerCase() === formAssignedEmail.trim().toLowerCase()) && (
                      <option value={formAssignedEmail}>{formAssignedEmail} (Current)</option>
                    )}
                    {schoolUsers.map((u) => (
                      <option key={u.uid} value={u.email}>
                        {u.displayName || u.email} ({u.adminDesignation || 'Admin Staff'})
                      </option>
                    ))}
                  </select>
                  {schoolUsers.length === 0 && (
                    <p className="text-[11px] text-amber-600 font-medium mt-1">
                      No ADAS, AO, PDO, or similar admin staff found. Set a user&apos;s role to Admin Staff in User Management.
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-black text-slate-600 uppercase tracking-wider mb-1">Due Date</label>
                  <input
                    type="date"
                    value={formDueDate}
                    onChange={(e) => setFormDueDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-black text-slate-600 uppercase tracking-wider mb-1">Linked Reference / DepEd Form / MOV</label>
                <input
                  type="text"
                  maxLength={120}
                  value={formLinkedRef}
                  onChange={(e) => setFormLinkedRef(e.target.value)}
                  placeholder="e.g., LR-2026-12, FAR No. 4, CS Form 48, RPCPPE"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-black text-slate-600 uppercase tracking-wider mb-1">Description / Deliverables</label>
                <textarea
                  rows={3}
                  maxLength={1500}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="Outline steps, required attachments, or submission guidelines..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-black text-slate-600 uppercase tracking-wider mb-1">Accomplishment Notes / Progress Update</label>
                <textarea
                  rows={3}
                  maxLength={1500}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Document completed actions, submission date, or follow-ups..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowTaskModal(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold shadow-sm"
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
                  {editingTask ? 'Save Changes' : 'Create Task'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Load Standard DepEd Templates Modal */}
      {showTemplateModal && (
        <div className="fixed inset-0 z-[100] bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4 print:hidden">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 bg-gradient-to-r from-indigo-600 to-sky-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5" />
                <h2 className="text-base font-black">Load Standard DepEd Task Templates</h2>
              </div>
              <button onClick={() => setShowTemplateModal(false)} className="p-1.5 rounded-xl hover:bg-white/20">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-xs text-slate-600">
                Choose a DepEd administrative position track to add its standard recurring duties to your school tracker. Existing tasks with the same title will not be duplicated.
              </p>
              <div className="grid grid-cols-3 gap-2">
                {(['ADAS', 'AO', 'PDO'] as const).map((tr) => (
                  <button
                    key={tr}
                    type="button"
                    onClick={() => setTemplateTrack(tr)}
                    className={`p-3 rounded-2xl border-2 text-left transition-all ${
                      templateTrack === tr
                        ? 'border-indigo-600 bg-indigo-50'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="text-sm font-black text-slate-800">{tr}</div>
                    <div className="text-[10px] font-semibold text-slate-500">
                      {STANDARD_DEPED_TEMPLATES[tr].length} tasks
                    </div>
                  </button>
                ))}
              </div>
              <div className="max-h-60 overflow-y-auto space-y-2 border border-slate-200 rounded-2xl p-3 bg-slate-50">
                {STANDARD_DEPED_TEMPLATES[templateTrack].map((tpl, i) => (
                  <div key={i} className="bg-white border border-slate-200 rounded-xl p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800">{tpl.title}</span>
                      <span className="text-[10px] font-bold text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded shrink-0">
                        {tpl.recurrence}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">{tpl.category}</p>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  onClick={() => setShowTemplateModal(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  onClick={handleLoadTemplates}
                  disabled={loadingTemplates}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold"
                >
                  {loadingTemplates ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                  Add {templateTrack} Templates
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
