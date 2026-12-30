import React, { useState, useEffect, useMemo } from 'react';
import {
  Landmark, Plus, Search, FileText, Printer, Download, Trash2, Edit2, CheckCircle,
  Clock, AlertCircle, Users, History, ArrowLeft, X, Shield, Eye, Send, RotateCcw,
  Coins, Wallet, Receipt, FileSpreadsheet, ClipboardCheck, Layers, Save, Check, Loader2, ShoppingBag
} from 'lucide-react';
import {
  collection, doc, setDoc, addDoc, updateDoc, deleteDoc, onSnapshot,
  query, where, limit, getDocs, writeBatch
} from 'firebase/firestore';
import { db, handleFirestoreError } from '../firebase';
import {
  UserProfile, MOOEAllotment, SchoolFinancialForm, SchoolFinanceAuditLog,
  SchoolFinanceAuditClearRequest,
  DepEdFundSource, DepEdFinancialFormType, FinancialFormStatus, FinancialFormLineItem
} from '../types';
import * as XLSX from 'xlsx-js-style';
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Legend
} from 'recharts';
import { PurchaseItemConsolidation } from './PurchaseItemConsolidation';

export const DEPED_FUND_SOURCES: DepEdFundSource[] = [
  'MOOE - Regular',
  'MOOE - Supplemental',
  'SBFP',
  'Canteen Fund',
  'IGP',
  'Special Education Fund (SEF)',
  'Donated / Grants',
  'Other School Funds'
];

export const DEPED_EXPENSE_CATEGORIES: { name: string; uacs: string }[] = [
  { name: 'Travelling Expenses - Local', uacs: '5020101000' },
  { name: 'Training Expenses', uacs: '5020201000' },
  { name: 'Office Supplies Expenses', uacs: '5020301000' },
  { name: 'Accountable Forms / Printing', uacs: '5020302000' },
  { name: 'Fuel, Oil and Lubricants', uacs: '5020309000' },
  { name: 'Semi-Expendable Machinery & Eqpt.', uacs: '5020321000' },
  { name: 'Other Supplies & Materials (Instructional)', uacs: '5020399000' },
  { name: 'Water Expenses', uacs: '5020401000' },
  { name: 'Electricity Expenses', uacs: '5020402000' },
  { name: 'Postage & Courier Services', uacs: '5020501000' },
  { name: 'Telephone / Mobile Expenses', uacs: '5020502000' },
  { name: 'Internet Subscription Expenses', uacs: '5020503000' },
  { name: 'Janitorial & General Services', uacs: '5021202000' },
  { name: 'Security Services', uacs: '5021203000' },
  { name: 'Repairs & Maint. - School Buildings', uacs: '5021304002' },
  { name: 'Repairs & Maint. - Equipment', uacs: '5021305000' },
  { name: 'Taxes, Duties, Insurance & Fidelity Bond', uacs: '5021501000' },
  { name: 'Representation / Meals & Snacks', uacs: '5029903000' },
  { name: 'School Feeding / SBFP Expenses', uacs: '5029999001' },
  { name: 'Other MOOE Expenses', uacs: '5029999099' }
];

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

export const FORM_TYPE_META: Record<DepEdFinancialFormType, { label: string; short: string; appendix: string; desc: string; color: string }> = {
  LR: {
    label: 'Liquidation Report',
    short: 'LR',
    appendix: 'Appendix 44',
    desc: 'Liquidate cash advances for MOOE and other school funds',
    color: 'bg-emerald-50 text-emerald-700 border-emerald-200'
  },
  DV: {
    label: 'Disbursement Voucher',
    short: 'DV',
    appendix: 'Appendix 32',
    desc: 'Authorize checks, ADA, or cash payments with tax deductions',
    color: 'bg-indigo-50 text-indigo-700 border-indigo-200'
  },
  PR: {
    label: 'Purchase Request',
    short: 'PR',
    appendix: 'Appendix 60',
    desc: 'Request procurement of supplies, materials, or services',
    color: 'bg-sky-50 text-sky-700 border-sky-200'
  },
  AOQ: {
    label: 'Abstract of Quotations',
    short: 'AOQ',
    appendix: 'Canvass Summary',
    desc: 'Compare up to 3 supplier quotations transparently',
    color: 'bg-violet-50 text-violet-700 border-violet-200'
  },
  PO: {
    label: 'Purchase Order',
    short: 'PO',
    appendix: 'Appendix 61',
    desc: 'Issue formal order to winning supplier for delivery of goods/materials',
    color: 'bg-cyan-50 text-cyan-700 border-cyan-200'
  },
  IAR: {
    label: 'Inspection & Acceptance Report',
    short: 'IAR',
    appendix: 'Appendix 62',
    desc: 'Certify delivery, quantity, and quality of procured items',
    color: 'bg-amber-50 text-amber-700 border-amber-200'
  },
  RIS: {
    label: 'Requisition & Issue Slip',
    short: 'RIS',
    appendix: 'Appendix 63',
    desc: 'Request and record issuance of supplies/materials to teachers and school units',
    color: 'bg-lime-50 text-lime-700 border-lime-200'
  },
  RER: {
    label: 'Reimbursement Expense Receipt',
    short: 'RER',
    appendix: 'Appendix 46',
    desc: 'Document petty/travel expenses without formal OR',
    color: 'bg-rose-50 text-rose-700 border-rose-200'
  },
  CDR: {
    label: 'Cash Disbursement Register',
    short: 'CDR',
    appendix: 'Appendix 36',
    desc: 'Daily ledger of cash advances, disbursements, and balances',
    color: 'bg-teal-50 text-teal-700 border-teal-200'
  }
};

const formatPHP = (val: number | undefined | null) =>
  `₱${Number(val || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const PR_CUSTOM_DESCRIPTION_VALUE = '__PR_CUSTOM_OTHER__';

const PR_DESCRIPTION_CATEGORIES: { label: string; items: string[] }[] = [
  {
    label: '1. Writing and Office Supplies',
    items: [
      'Ballpoint pens (blue, black, and red)',
      'Pencils and mechanical pencils',
      'Erasers and sharpeners',
      'Permanent markers',
      'Whiteboard markers',
      'Highlighters',
      'Correction tape or correction fluid',
      'Sticky notes',
      'Paper clips and binder clips',
      'Stapler and staples',
      'Scissors and cutter',
      'Glue and adhesive tape'
    ]
  },
  {
    label: '2. Paper and Printing Materials',
    items: [
      'A4 bond paper',
      'Short bond paper',
      'Long bond paper',
      'Colored paper',
      'Construction paper',
      'Manila paper',
      'Cartolina',
      'Index cards',
      'Envelopes',
      'Folders and expanding envelopes',
      'Photo paper',
      'Printer ink or toner'
    ]
  },
  {
    label: '3. Lesson Planning and Instructional Materials',
    items: [
      "Teacher's planner",
      'Lesson plan notebook',
      'Class record notebook',
      'Attendance record notebook or sheets',
      'Flashcards',
      'Visual-aid materials',
      'Charts and posters',
      'Graphic organizers',
      'Activity sheets',
      'Learning Activity Sheets (LAS) materials',
      'Rubrics and assessment templates'
    ]
  },
  {
    label: '4. Classroom Management and Organization Supplies',
    items: [
      'Bulletin-board materials',
      'Push pins and thumbtacks',
      'Staple gun and staples',
      'Masking tape',
      'Double-sided tape',
      'Labels and stickers',
      'Storage boxes',
      'Plastic organizers',
      'Name tags',
      'Classroom signage',
      'Reward stickers',
      'Student portfolio folders'
    ]
  },
  {
    label: '5. ICT and Technology Supplies',
    items: [
      'Laptop or desktop computer (as needed)',
      'USB flash drive',
      'External hard drive or solid-state drive (SSD)',
      'Wireless mouse',
      'Keyboard',
      'HDMI cable and adapters',
      'Extension cord',
      'AVR or surge protector',
      'Wireless presentation remote',
      'Headset or microphone',
      'Printer',
      'Projector accessories'
    ]
  },
  {
    label: '6. Assessment and Student Evaluation Materials',
    items: [
      'Test papers',
      'Answer sheets',
      'Checking pens',
      'Assessment notebook',
      'Rubric sheets',
      'Performance-task templates',
      'Portfolio folders',
      'Student record sheets',
      'Envelopes for examination papers'
    ]
  },
  {
    label: '7. Personal, Health, and Classroom Essentials',
    items: [
      'First-aid kit',
      'Hand sanitizer',
      'Alcohol or disinfectant',
      'Tissue paper',
      'Desk organizer'
    ]
  }
];

const PR_DESCRIPTION_ALL_ITEMS = new Set(PR_DESCRIPTION_CATEGORIES.flatMap(category => category.items));

const emptyItem = (): FinancialFormLineItem => ({
  id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  date: new Date().toISOString().split('T')[0],
  orNo: '',
  stockNo: '',
  unit: 'pc',
  supplierOrPayee: '',
  description: '',
  category: 'Office Supplies Expenses',
  uacsCode: '5020301000',
  quantity: 1,
  unitCost: 0,
  amount: 0,
  quote1: 0,
  quote2: 0,
  quote3: 0,
  inspectionStatus: 'Complete'
});

const statusBadge = (status: FinancialFormStatus) => {
  switch (status) {
    case 'Approved':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'Submitted':
      return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    case 'Reviewed':
      return 'bg-sky-50 text-sky-700 border-sky-200';
    case 'Returned':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    default:
      return 'bg-slate-100 text-slate-600 border-slate-200';
  }
};

interface MOOELiquidationViewProps {
  currentUser: any;
  userProfile: UserProfile | null;
  schoolId: string;
  schoolName?: string;
  division?: string;
  region?: string;
  headOfSchool?: string;
  activeSchoolYear: string;
  onBack?: () => void;
  isAssignedFinanceEditor?: boolean;
  isAssignedFinanceViewer?: boolean;
  initialTab?: 'overview' | 'approvals' | 'liquidation' | 'forms' | 'mrd' | 'assignments' | 'audit';
  initialFormType?: DepEdFinancialFormType;
}

export function MOOELiquidationView({
  currentUser,
  userProfile,
  schoolId,
  schoolName = '',
  division = '',
  region = '',
  headOfSchool = '',
  activeSchoolYear,
  onBack,
  isAssignedFinanceEditor = false,
  isAssignedFinanceViewer = false,
  initialTab = 'overview',
  initialFormType
}: MOOELiquidationViewProps) {
  const role = userProfile?.role || '';
  const isAdmin = role === 'admin' || role === 'system_admin' || userProfile?.email === 'jessiemangabo@gmail.com';
  const isSchoolHead = role === 'school_head';
  const isAdminStaffRole = role === 'admin_staff' || ['ADAS', 'AO', 'PDO', 'PO', 'Bookkeeper', 'Disbursing Officer', 'Property Custodian', 'BAC Secretariat'].includes(userProfile?.adminDesignation || '');
  const canApprove = isAdmin || isSchoolHead;
  const canApproveTeacherPR = canApprove || isAssignedFinanceEditor || isAdminStaffRole;
  const canApproveForm = (f: SchoolFinancialForm) => canApprove || (canApproveTeacherPR && (f.formType === 'PR' || f.formType === 'RIS'));
  const canManageAssignments = isAdmin || isSchoolHead;
  const canEdit = isAdmin || isSchoolHead || isAssignedFinanceEditor || isAdminStaffRole;
  const canView = canEdit || isAssignedFinanceViewer;
  const isTeacherOnly = !canView && role === 'teacher';
  const canAccess = canView || isTeacherOnly;

  const [tab, setTab] = useState<'overview' | 'approvals' | 'liquidation' | 'forms' | 'mrd' | 'assignments' | 'audit'>(isTeacherOnly ? 'forms' : initialTab);
  const [selectedFiscalYear, setSelectedFiscalYear] = useState<string>(String(new Date().getFullYear()));
  const [selectedFundFilter, setSelectedFundFilter] = useState<string>('ALL');
  const [selectedFormTypeTab, setSelectedFormTypeTab] = useState<DepEdFinancialFormType>(isTeacherOnly ? 'PR' : (initialFormType || 'DV'));
  const [searchQuery, setSearchQuery] = useState('');
  const [approvalStatusFilter, setApprovalStatusFilter] = useState<'pending' | 'Approved' | 'Returned' | 'all'>('pending');
  const [approvalTypeFilter, setApprovalTypeFilter] = useState<'ALL' | DepEdFinancialFormType>('ALL');
  const [returningForm, setReturningForm] = useState<SchoolFinancialForm | null>(null);
  const [returnRemarks, setReturnRemarks] = useState('');
  const [togglingFulfillment, setTogglingFulfillment] = useState<Record<string, boolean>>({});
  const [liquidatingForm, setLiquidatingForm] = useState<SchoolFinancialForm | null>(null);
  const [liquidateOrNo, setLiquidateOrNo] = useState('');
  const [liquidateOrDate, setLiquidateOrDate] = useState(new Date().toISOString().slice(0, 10));

  useEffect(() => {
    if (isTeacherOnly) {
      setTab('forms');
      setSelectedFormTypeTab(prev => (prev === 'PR' || prev === 'RIS' ? prev : 'PR'));
      return;
    }
    setTab(initialTab);
    if (initialFormType) setSelectedFormTypeTab(initialFormType);
  }, [initialTab, initialFormType, isTeacherOnly]);

  // Firestore data
  const [allotments, setAllotments] = useState<MOOEAllotment[]>([]);
  const [forms, setForms] = useState<SchoolFinancialForm[]>([]);
  const [auditLogs, setAuditLogs] = useState<SchoolFinanceAuditLog[]>([]);
  const [auditClearRequests, setAuditClearRequests] = useState<SchoolFinanceAuditClearRequest[]>([]);
  const [showAuditClearRequestModal, setShowAuditClearRequestModal] = useState(false);
  const [auditClearReason, setAuditClearReason] = useState('');
  const [reviewingClearRequest, setReviewingClearRequest] = useState<SchoolFinanceAuditClearRequest | null>(null);
  const [reviewClearAction, setReviewClearAction] = useState<'approve' | 'reject' | null>(null);
  const [reviewClearRemarks, setReviewClearRemarks] = useState('');
  const [processingAuditClear, setProcessingAuditClear] = useState(false);
  const [cancelingClearRequestId, setCancelingClearRequestId] = useState<string | null>(null);
  const [schoolUsers, setSchoolUsers] = useState<UserProfile[]>([]);
  const [financeConfig, setFinanceConfig] = useState<{
    financeEditorEmails: string[];
    financeViewerEmails: string[];
    adminTaskManagerEmails: string[];
  }>({ financeEditorEmails: [], financeViewerEmails: [], adminTaskManagerEmails: [] });

  // UI feedback
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  // Allotment Modal
  const [showAllotmentModal, setShowAllotmentModal] = useState(false);
  const [editingAllotment, setEditingAllotment] = useState<MOOEAllotment | null>(null);
  const [allotmentForm, setAllotmentForm] = useState({
    fiscalYear: String(new Date().getFullYear()),
    month: 'Annual',
    fundSource: 'MOOE - Regular' as DepEdFundSource,
    category: 'Office Supplies Expenses',
    uacsCode: '5020301000',
    allottedAmount: '',
    releasedAmount: '',
    referenceNo: '',
    remarks: ''
  });

  // Financial Form Modal
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingForm, setEditingForm] = useState<SchoolFinancialForm | null>(null);
  const [customDescItemIds, setCustomDescItemIds] = useState<Record<string, boolean>>({});
  const [formState, setFormState] = useState<{
    formType: DepEdFinancialFormType;
    referenceNo: string;
    date: string;
    period: string;
    fundSource: DepEdFundSource;
    responsibilityCenter: string;
    payee: string;
    payeeAddress: string;
    tin: string;
    modeOfPayment: 'MDS Check' | 'Commercial Check' | 'ADA' | 'Cash' | 'Petty Cash';
    purpose: string;
    cashAdvanceAmount: string;
    withholdingTax: string;
    deductions: string;
    linkedRefNo: string;
    supplier1Name: string;
    supplier2Name: string;
    supplier3Name: string;
    awardedSupplier: string;
    inspectionResult: 'Complete' | 'Partial' | 'Rejected';
    requestedByName: string;
    requestedByUnit: string;
    preparedByName: string;
    preparedByDesignation: string;
    certifiedByName: string;
    certifiedByDesignation: string;
    approvedByName: string;
    approvedByDesignation: string;
    status: FinancialFormStatus;
    reviewRemarks: string;
    isLiquidated?: boolean;
    liquidationOrNo?: string;
    liquidationOrDate?: string;
    items: FinancialFormLineItem[];
  }>({
    formType: isTeacherOnly ? 'PR' : 'LR',
    referenceNo: '',
    date: new Date().toISOString().split('T')[0],
    period: `${MONTHS[new Date().getMonth()]} ${new Date().getFullYear()}`,
    fundSource: 'MOOE - Regular',
    responsibilityCenter: schoolName || `School ${schoolId}`,
    payee: '',
    payeeAddress: '',
    tin: '',
    modeOfPayment: 'Cash',
    purpose: '',
    cashAdvanceAmount: '',
    withholdingTax: '',
    deductions: '',
    linkedRefNo: '',
    supplier1Name: '',
    supplier2Name: '',
    supplier3Name: '',
    awardedSupplier: '',
    inspectionResult: 'Complete',
    requestedByName: userProfile?.displayName || currentUser?.displayName || '',
    requestedByUnit: '',
    preparedByName: userProfile?.displayName || currentUser?.displayName || '',
    preparedByDesignation: userProfile?.adminDesignation || (role === 'admin_staff' ? 'ADAS' : isTeacherOnly ? 'Teacher' : 'Disbursing Officer'),
    certifiedByName: headOfSchool || '',
    certifiedByDesignation: 'School Head / Principal',
    approvedByName: headOfSchool || '',
    approvedByDesignation: 'School Head / Approving Authority',
    status: 'Draft',
    reviewRemarks: '',
    isLiquidated: false,
    liquidationOrNo: '',
    liquidationOrDate: '',
    items: [emptyItem()]
  });

  // Print Preview Modal
  const [printingForm, setPrintingForm] = useState<SchoolFinancialForm | null>(null);
  const [prPrintCertifiedName, setPrPrintCertifiedName] = useState('');
  const [prPrintCertifiedDesig, setPrPrintCertifiedDesig] = useState('Administrative Assistant (ADAS)');
  const [showConsolidatedPrint, setShowConsolidatedPrint] = useState(false);
  const [reportStatusScope, setReportStatusScope] = useState<'all' | 'approved'>('all');
  const [reportFulfillmentScope, setReportFulfillmentScope] = useState<'all' | 'liquidated' | 'purchased'>('all');
  const [includePrInReport, setIncludePrInReport] = useState(true);
  const [includePoInReport, setIncludePoInReport] = useState(true);
  const [includeDvInReport, setIncludeDvInReport] = useState(true);

  // Assignment selector state
  const [assignEmailInput, setAssignEmailInput] = useState('');
  const [assignGroup, setAssignGroup] = useState<'editor' | 'viewer' | 'task_manager'>('editor');

  const effectiveSchoolId = schoolId || userProfile?.schoolId || 'default_school';

  // Manually editable "Reviewed / Noted By" signatory for consolidated print report
  const [reviewedByName, setReviewedByName] = useState('');
  const [reviewedByDesignation, setReviewedByDesignation] = useState('Division Accountant / Auditor');

  useEffect(() => {
    try {
      const saved = localStorage.getItem(`mooe_reviewed_by_${effectiveSchoolId}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        setReviewedByName(typeof parsed?.name === 'string' ? parsed.name : '');
        setReviewedByDesignation(
          typeof parsed?.designation === 'string' && parsed.designation.trim()
            ? parsed.designation
            : 'Division Accountant / Auditor'
        );
      }
    } catch {
      // Ignore storage errors
    }
  }, [effectiveSchoolId]);

  const handleReviewedByChange = (field: 'name' | 'designation', value: string) => {
    const nextName = field === 'name' ? value : reviewedByName;
    const nextDesignation = field === 'designation' ? value : reviewedByDesignation;
    if (field === 'name') setReviewedByName(value);
    else setReviewedByDesignation(value);
    try {
      localStorage.setItem(
        `mooe_reviewed_by_${effectiveSchoolId}`,
        JSON.stringify({ name: nextName, designation: nextDesignation })
      );
    } catch {
      // Ignore storage errors
    }
  };

  const notify = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 3500);
  };

  // Load Allotments
  useEffect(() => {
    if (!currentUser || !effectiveSchoolId || !canView) return;
    const q = query(
      collection(db, 'mooe_allotments'),
      where('schoolId', '==', effectiveSchoolId),
      limit(200)
    );
    const unsub = onSnapshot(q, (snap) => {
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as MOOEAllotment));
      list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setAllotments(list);
    }, (err) => {
      console.error('Error loading MOOE allotments:', err);
      handleFirestoreError(err, 'list', 'mooe_allotments');
    });
    return unsub;
  }, [currentUser, effectiveSchoolId, canView]);

  // Load Financial Forms (teachers only see their own PR / RIS requests)
  useEffect(() => {
    if (!currentUser || !effectiveSchoolId || !canAccess) return;
    const q = query(
      collection(db, 'school_financial_forms'),
      where('schoolId', '==', effectiveSchoolId),
      limit(300)
    );
    const unsub = onSnapshot(q, (snap) => {
      let list = snap.docs.map(d => ({ id: d.id, ...d.data() } as SchoolFinancialForm));
      if (isTeacherOnly) {
        list = list.filter(f => f.createdBy === currentUser.uid && (f.formType === 'PR' || f.formType === 'RIS'));
      }
      list.sort((a, b) => (b.date || b.createdAt || '').localeCompare(a.date || a.createdAt || ''));
      setForms(list);
    }, (err) => {
      console.error('Error loading financial forms:', err);
      handleFirestoreError(err, 'list', 'school_financial_forms');
    });
    return unsub;
  }, [currentUser, effectiveSchoolId, canAccess, isTeacherOnly]);

  // Load Finance Audit Logs
  useEffect(() => {
    if (!currentUser || !effectiveSchoolId || !canView) return;
    const q = query(
      collection(db, 'school_finance_audit_logs'),
      where('schoolId', '==', effectiveSchoolId),
      limit(150)
    );
    const unsub = onSnapshot(q, (snap) => {
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as SchoolFinanceAuditLog));
      list.sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
      setAuditLogs(list);
    }, (err) => {
      console.error('Error loading finance audit logs:', err);
    });
    return unsub;
  }, [currentUser, effectiveSchoolId, canView]);

  // Load Audit Log Clear Requests
  useEffect(() => {
    if (!currentUser || !effectiveSchoolId || !canView) return;
    const q = query(
      collection(db, 'school_finance_audit_clear_requests'),
      where('schoolId', '==', effectiveSchoolId),
      limit(50)
    );
    const unsub = onSnapshot(q, (snap) => {
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as SchoolFinanceAuditClearRequest));
      list.sort((a, b) => (b.requestedAt || '').localeCompare(a.requestedAt || ''));
      setAuditClearRequests(list);
    }, (err) => {
      console.error('Error loading audit clear requests:', err);
      handleFirestoreError(err, 'list', 'school_finance_audit_clear_requests');
    });
    return unsub;
  }, [currentUser, effectiveSchoolId, canView]);

  // Load Finance Config (assignments)
  useEffect(() => {
    if (!currentUser || !effectiveSchoolId || !canView) return;
    const configDocId = `finance_config_${effectiveSchoolId}`;
    const unsub = onSnapshot(doc(db, 'settings', configDocId), (snap) => {
      if (snap.exists()) {
        const data = snap.data() || {};
        setFinanceConfig({
          financeEditorEmails: (data.financeEditorEmails || []).map((e: string) => String(e).trim().toLowerCase()),
          financeViewerEmails: (data.financeViewerEmails || []).map((e: string) => String(e).trim().toLowerCase()),
          adminTaskManagerEmails: (data.adminTaskManagerEmails || []).map((e: string) => String(e).trim().toLowerCase())
        });
      } else {
        setFinanceConfig({ financeEditorEmails: [], financeViewerEmails: [], adminTaskManagerEmails: [] });
      }
    }, (err) => {
      console.error('Error loading finance_config:', err);
    });
    return unsub;
  }, [currentUser, effectiveSchoolId, canView]);

  // Load school users for assignment dropdown & ADAS signatory lookup on Purchase Requests
  useEffect(() => {
    if (!currentUser || !effectiveSchoolId || !canAccess) return;
    const loadUsers = async () => {
      try {
        const q = query(collection(db, 'users'), where('schoolId', '==', effectiveSchoolId), limit(200));
        const snap = await getDocs(q);
        const list = snap.docs
          .map(d => ({ uid: d.id, ...d.data() } as UserProfile))
          .filter(u => u.role !== 'student');
        list.sort((a, b) => (a.displayName || a.email || '').localeCompare(b.displayName || b.email || ''));
        setSchoolUsers(list);
      } catch (err) {
        console.error('Error loading school users:', err);
      }
    };
    loadUsers();
  }, [currentUser, effectiveSchoolId, canAccess]);

  // Resolve ADAS signatory user(s) from the school user directory for PR "Certified Correct"
  const adasUsers = useMemo(() => {
    const isAdasDesig = (u: UserProfile) =>
      String(u.adminDesignation || '').trim().toUpperCase().includes('ADAS');
    const exactAdminAdas = schoolUsers.filter(u => u.role === 'admin_staff' && isAdasDesig(u));
    if (exactAdminAdas.length > 0) return exactAdminAdas;
    const anyDesigAdas = schoolUsers.filter(isAdasDesig);
    if (anyDesigAdas.length > 0) return anyDesigAdas;
    return schoolUsers.filter(u => u.role === 'admin_staff' && !String(u.adminDesignation || '').trim());
  }, [schoolUsers]);

  const defaultAdasUser = adasUsers[0] || null;
  const defaultAdasName = (defaultAdasUser?.displayName || '').trim();
  const defaultAdasDesignation = defaultAdasUser?.adminDesignation?.trim()
    ? `${defaultAdasUser.adminDesignation.trim()}`
    : 'Administrative Assistant (ADAS)';

  useEffect(() => {
    if (!printingForm || printingForm.formType !== 'PR') return;
    setPrPrintCertifiedName(printingForm.certifiedByName || defaultAdasName || '');
    setPrPrintCertifiedDesig(
      printingForm.certifiedByDesignation && printingForm.certifiedByDesignation !== 'School Head / Principal'
        ? printingForm.certifiedByDesignation
        : defaultAdasDesignation
    );
  }, [printingForm, defaultAdasName, defaultAdasDesignation]);

  const logAudit = async (actionType: SchoolFinanceAuditLog['actionType'], details: string, formType?: string, referenceNo?: string) => {
    if (!canEdit) return;
    try {
      const ref = doc(collection(db, 'school_finance_audit_logs'));
      await setDoc(ref, {
        schoolId: effectiveSchoolId,
        actionType,
        ...(formType ? { formType } : {}),
        ...(referenceNo ? { referenceNo } : {}),
        details: details.slice(0, 990),
        performedByEmail: (currentUser?.email || userProfile?.email || 'unknown').slice(0, 160),
        performedByName: (userProfile?.displayName || currentUser?.displayName || currentUser?.email || 'User').slice(0, 120),
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      console.error('Audit log error:', err);
    }
  };

  const pendingAuditClearRequests = useMemo(
    () => auditClearRequests.filter(r => r.status === 'Pending'),
    [auditClearRequests]
  );

  const handleSubmitAuditClearRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !currentUser) {
      notify('error', 'You do not have permission to request clearing audit logs.');
      return;
    }
    if (pendingAuditClearRequests.length > 0) {
      notify('error', 'There is already a pending clear audit log request awaiting approval.');
      return;
    }
    const reason = auditClearReason.trim();
    if (!reason) {
      notify('error', 'Please enter a reason for clearing the audit logs.');
      return;
    }
    if (reason.length > 500) {
      notify('error', 'Reason must be 500 characters or fewer.');
      return;
    }

    setProcessingAuditClear(true);
    try {
      const ref = doc(collection(db, 'school_finance_audit_clear_requests'));
      const payload = {
        schoolId: effectiveSchoolId.slice(0, 128),
        status: 'Pending' as const,
        reason: reason.slice(0, 500),
        requestedLogCount: auditLogs.length,
        requestedByUid: currentUser.uid.slice(0, 128),
        requestedByEmail: (currentUser.email || userProfile?.email || 'unknown').slice(0, 160),
        requestedByName: (userProfile?.displayName || currentUser.displayName || currentUser.email || 'User').slice(0, 120),
        requestedAt: new Date().toISOString()
      };
      await setDoc(ref, payload);
      await logAudit(
        'audit_clear_request',
        `Requested to clear ${auditLogs.length} audit log(s) — Reason: ${reason}`
      );
      setShowAuditClearRequestModal(false);
      setAuditClearReason('');
      notify('success', 'Request submitted. Waiting for School Head or School System Admin approval.');
    } catch (err: any) {
      console.error('Error submitting audit clear request:', err);
      handleFirestoreError(err, 'create', 'school_finance_audit_clear_requests');
      notify('error', err?.message || 'Failed to submit clear audit log request.');
    } finally {
      setProcessingAuditClear(false);
    }
  };

  const handleCancelAuditClearRequest = async (req: SchoolFinanceAuditClearRequest) => {
    if (!currentUser) return;
    setProcessingAuditClear(true);
    try {
      await deleteDoc(doc(db, 'school_finance_audit_clear_requests', req.id));
      setCancelingClearRequestId(null);
      notify('success', 'Clear audit log request cancelled.');
    } catch (err: any) {
      console.error('Error cancelling audit clear request:', err);
      handleFirestoreError(err, 'delete', `school_finance_audit_clear_requests/${req.id}`);
      notify('error', err?.message || 'Failed to cancel request.');
    } finally {
      setProcessingAuditClear(false);
    }
  };

  const handleConfirmReviewAuditClear = async () => {
    if (!canApprove || !currentUser || !reviewingClearRequest || !reviewClearAction) {
      notify('error', 'Only the School Head or School System Admin can approve or reject this request.');
      return;
    }
    const remarks = reviewClearRemarks.trim().slice(0, 500);
    const req = reviewingClearRequest;
    const action = reviewClearAction;
    setProcessingAuditClear(true);
    try {
      const reviewerRoleLabel =
        role === 'school_head'
          ? 'School Head'
          : role === 'system_admin'
            ? 'School System Admin'
            : 'Admin';

      if (action === 'approve') {
        // Delete all school finance audit log documents for this school in chunked batches
        let totalDeleted = 0;
        while (true) {
          const snap = await getDocs(
            query(
              collection(db, 'school_finance_audit_logs'),
              where('schoolId', '==', effectiveSchoolId),
              limit(400)
            )
          );
          if (snap.empty) break;
          const batch = writeBatch(db);
          snap.docs.forEach(d => batch.delete(d.ref));
          await batch.commit();
          totalDeleted += snap.docs.length;
          if (snap.docs.length < 400) break;
        }

        await updateDoc(doc(db, 'school_finance_audit_clear_requests', req.id), {
          status: 'Approved',
          clearedLogCount: totalDeleted,
          reviewedByUid: currentUser.uid.slice(0, 128),
          reviewedByEmail: (currentUser.email || userProfile?.email || 'unknown').slice(0, 160),
          reviewedByName: (userProfile?.displayName || currentUser.displayName || currentUser.email || 'Approver').slice(0, 120),
          reviewedByRole: reviewerRoleLabel,
          ...(remarks ? { reviewRemarks: remarks } : {}),
          reviewedAt: new Date().toISOString()
        });
        notify('success', `Approved and cleared ${totalDeleted} audit log ${totalDeleted === 1 ? 'entry' : 'entries'}.`);
      } else {
        await updateDoc(doc(db, 'school_finance_audit_clear_requests', req.id), {
          status: 'Rejected',
          reviewedByUid: currentUser.uid.slice(0, 128),
          reviewedByEmail: (currentUser.email || userProfile?.email || 'unknown').slice(0, 160),
          reviewedByName: (userProfile?.displayName || currentUser.displayName || currentUser.email || 'Approver').slice(0, 120),
          reviewedByRole: reviewerRoleLabel,
          ...(remarks ? { reviewRemarks: remarks } : {}),
          reviewedAt: new Date().toISOString()
        });
        await logAudit(
          'audit_clear_rejected',
          `Rejected request by ${req.requestedByName} to clear audit logs${remarks ? ` — Remarks: ${remarks}` : ''}`
        );
        notify('success', 'Clear audit log request rejected.');
      }
      setReviewingClearRequest(null);
      setReviewClearAction(null);
      setReviewClearRemarks('');
    } catch (err: any) {
      console.error('Error reviewing audit clear request:', err);
      handleFirestoreError(err, 'update', `school_finance_audit_clear_requests/${req.id}`);
      notify('error', err?.message || 'Failed to process clear audit log request.');
    } finally {
      setProcessingAuditClear(false);
    }
  };

  // Filtered datasets
  const filteredAllotments = useMemo(() => allotments.filter(a =>
    (selectedFiscalYear === 'ALL' || a.fiscalYear === selectedFiscalYear) &&
    (selectedFundFilter === 'ALL' || a.fundSource === selectedFundFilter)
  ), [allotments, selectedFiscalYear, selectedFundFilter]);

  const filteredForms = useMemo(() => forms.filter(f =>
    (selectedFiscalYear === 'ALL' || f.fiscalYear === selectedFiscalYear) &&
    (selectedFundFilter === 'ALL' || f.fundSource === selectedFundFilter)
  ), [forms, selectedFiscalYear, selectedFundFilter]);

  // KPI calculations
  const kpis = useMemo(() => {
    const totalAllotted = filteredAllotments.reduce((s, a) => s + Number(a.allottedAmount || 0), 0);
    const totalReleased = filteredAllotments.reduce((s, a) => s + Number(a.releasedAmount || 0), 0);
    const lrForms = filteredForms.filter(f => f.formType === 'LR');
    const dvForms = filteredForms.filter(f => f.formType === 'DV');
    const totalLiquidated = lrForms.reduce((s, f) => s + Number(f.totalAmount || 0), 0);
    const totalApprovedLiquidated = lrForms.filter(f => f.status === 'Approved').reduce((s, f) => s + Number(f.totalAmount || 0), 0);
    const totalDisbursed = dvForms.reduce((s, f) => s + Number(f.netAmount ?? f.totalAmount ?? 0), 0);
    const totalCashAdvance = lrForms.reduce((s, f) => s + Number(f.cashAdvanceAmount || 0), 0);
    const remainingBalance = Math.max(0, (totalReleased || totalAllotted) - totalLiquidated);
    const liquidationRate = (totalReleased || totalAllotted) > 0
      ? Math.min(100, (totalLiquidated / (totalReleased || totalAllotted)) * 100)
      : 0;
    const pendingReview = filteredForms.filter(f => f.status === 'Submitted' || f.status === 'Reviewed').length;
    const pendingPrReview = filteredForms.filter(f => (f.formType === 'PR' || f.formType === 'RIS') && (f.status === 'Submitted' || f.status === 'Reviewed')).length;
    const approvedCount = filteredForms.filter(f => f.status === 'Approved').length;
    const returnedCount = filteredForms.filter(f => f.status === 'Returned').length;
    const pendingAmount = filteredForms
      .filter(f => f.status === 'Submitted' || f.status === 'Reviewed')
      .reduce((s, f) => s + Number(f.formType === 'DV' ? (f.netAmount ?? f.totalAmount ?? 0) : (f.totalAmount ?? 0)), 0);
    return {
      totalAllotted,
      totalReleased,
      totalLiquidated,
      totalApprovedLiquidated,
      totalDisbursed,
      totalCashAdvance,
      remainingBalance,
      liquidationRate,
      pendingReview,
      pendingPrReview,
      approvedCount,
      returnedCount,
      pendingAmount,
      totalForms: filteredForms.length
    };
  }, [filteredAllotments, filteredForms]);

  const approvalForms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return filteredForms.filter(f => {
      if (approvalStatusFilter === 'pending' && f.status !== 'Submitted' && f.status !== 'Reviewed') return false;
      if (approvalStatusFilter === 'Approved' && f.status !== 'Approved') return false;
      if (approvalStatusFilter === 'Returned' && f.status !== 'Returned') return false;
      if (approvalTypeFilter !== 'ALL' && f.formType !== approvalTypeFilter) return false;
      if (q) {
        const hay = `${f.referenceNo} ${f.formType} ${f.payee || ''} ${f.purpose || ''} ${f.requestedByName || ''} ${f.requestedByUnit || ''} ${f.createdByName || ''} ${f.preparedByName || ''} ${f.fundSource || ''} ${f.reviewRemarks || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [filteredForms, approvalStatusFilter, approvalTypeFilter, searchQuery]);

  // Monthly utilization chart data
  const monthlyChartData = useMemo(() => {
    return MONTHS.map((monthName, idx) => {
      const mPrefix = `${selectedFiscalYear}-${String(idx + 1).padStart(2, '0')}`;
      const released = filteredAllotments
        .filter(a => a.month === monthName)
        .reduce((s, a) => s + Number(a.releasedAmount || a.allottedAmount || 0), 0);
      const liquidated = filteredForms
        .filter(f => f.formType === 'LR' && (f.date || '').startsWith(mPrefix))
        .reduce((s, f) => s + Number(f.totalAmount || 0), 0);
      const disbursed = filteredForms
        .filter(f => f.formType === 'DV' && (f.date || '').startsWith(mPrefix))
        .reduce((s, f) => s + Number(f.totalAmount || 0), 0);
      return { month: monthName.slice(0, 3), released, liquidated, disbursed };
    });
  }, [filteredAllotments, filteredForms, selectedFiscalYear]);

  // MRD / FAR No. 4 Summary by expense category
  const categorySummary = useMemo(() => {
    const map: Record<string, { category: string; uacs: string; allotted: number; liquidated: number; disbursed: number }> = {};
    filteredAllotments.forEach(a => {
      const key = a.category;
      if (!map[key]) map[key] = { category: key, uacs: a.uacsCode || '', allotted: 0, liquidated: 0, disbursed: 0 };
      map[key].allotted += Number(a.releasedAmount || a.allottedAmount || 0);
    });
    filteredForms.forEach(f => {
      if (f.formType !== 'LR' && f.formType !== 'DV' && f.formType !== 'RER') return;
      (f.items || []).forEach(item => {
        const key = item.category || 'Other MOOE Expenses';
        if (!map[key]) map[key] = { category: key, uacs: item.uacsCode || '', allotted: 0, liquidated: 0, disbursed: 0 };
        if (f.formType === 'LR' || f.formType === 'RER') map[key].liquidated += Number(item.amount || 0);
        if (f.formType === 'DV') map[key].disbursed += Number(item.amount || 0);
      });
    });
    return Object.values(map).sort((a, b) => (b.liquidated + b.disbursed + b.allotted) - (a.liquidated + a.disbursed + a.allotted));
  }, [filteredAllotments, filteredForms]);

  // Consolidated printable Liquidation Report computed against MOOE Allotment, based on PR, PO, and DV
  const consolidatedReport = useMemo(() => {
    const scopedForms = filteredForms.filter(f => {
      if (f.formType !== 'PR' && f.formType !== 'PO' && f.formType !== 'DV') return false;
      if (reportStatusScope === 'approved' && f.status !== 'Approved') return false;
      if (reportFulfillmentScope === 'liquidated' && !f.isLiquidated) return false;
      if (reportFulfillmentScope === 'purchased' && !f.isPurchased) return false;
      return true;
    });

    const isFormIncluded = (ft: DepEdFinancialFormType) =>
      (ft === 'PR' && includePrInReport) ||
      (ft === 'PO' && includePoInReport) ||
      (ft === 'DV' && includeDvInReport);

    const totalAllotted = filteredAllotments.reduce((s, a) => s + Number(a.allottedAmount || 0), 0);
    const totalReleased = filteredAllotments.reduce((s, a) => s + Number(a.releasedAmount || a.allottedAmount || 0), 0);

    const catMap: Record<string, {
      category: string;
      uacs: string;
      allotted: number;
      released: number;
      prAmount: number;
      poAmount: number;
      dvAmount: number;
    }> = {};

    filteredAllotments.forEach(a => {
      const key = a.category || 'Other MOOE Expenses';
      if (!catMap[key]) {
        catMap[key] = { category: key, uacs: a.uacsCode || '', allotted: 0, released: 0, prAmount: 0, poAmount: 0, dvAmount: 0 };
      }
      catMap[key].allotted += Number(a.allottedAmount || 0);
      catMap[key].released += Number(a.releasedAmount || a.allottedAmount || 0);
      if (!catMap[key].uacs && a.uacsCode) catMap[key].uacs = a.uacsCode;
    });

    const rawEntries: {
      id: string;
      date: string;
      refNo: string;
      formType: 'PR' | 'PO' | 'DV';
      orNo: string;
      orDate: string;
      payee: string;
      description: string;
      category: string;
      uacs: string;
      status: FinancialFormStatus;
      isPurchased: boolean;
      isLiquidated: boolean;
      amount: number;
    }[] = [];

    let countPR = 0;
    let countPO = 0;
    let countDV = 0;
    let purchasedCount = 0;
    let liquidatedCount = 0;

    scopedForms.forEach(f => {
      const ft = f.formType as 'PR' | 'PO' | 'DV';
      const included = isFormIncluded(ft);
      if (included) {
        if (ft === 'PR') countPR++;
        if (ft === 'PO') countPO++;
        if (ft === 'DV') countDV++;
        if (f.isPurchased) purchasedCount++;
        if (f.isLiquidated) liquidatedCount++;
      }

      const items = f.items || [];
      if (items.length === 0) {
        const amt = ft === 'DV' ? Number(f.netAmount ?? f.totalAmount ?? 0) : Number(f.totalAmount || 0);
        const key = 'Other MOOE Expenses';
        if (!catMap[key]) catMap[key] = { category: key, uacs: '', allotted: 0, released: 0, prAmount: 0, poAmount: 0, dvAmount: 0 };
        if (ft === 'PR') catMap[key].prAmount += amt;
        if (ft === 'PO') catMap[key].poAmount += amt;
        if (ft === 'DV') catMap[key].dvAmount += amt;

        if (included) {
          rawEntries.push({
            id: `${f.id}-summary`,
            date: f.date || '',
            refNo: f.referenceNo,
            formType: ft,
            orNo: f.isLiquidated ? (f.liquidationOrNo || '') : '',
            orDate: f.isLiquidated ? (f.liquidationOrDate || '') : '',
            payee: f.payee || '',
            description: f.purpose || f.particulars || FORM_TYPE_META[ft].label,
            category: key,
            uacs: '',
            status: f.status,
            isPurchased: Boolean(f.isPurchased),
            isLiquidated: Boolean(f.isLiquidated),
            amount: amt
          });
        }
        return;
      }

      items.forEach((item, idx) => {
        const key = item.category || 'Other MOOE Expenses';
        const amt = Number(item.amount || 0);
        if (!catMap[key]) {
          catMap[key] = { category: key, uacs: item.uacsCode || '', allotted: 0, released: 0, prAmount: 0, poAmount: 0, dvAmount: 0 };
        }
        if (!catMap[key].uacs && item.uacsCode) catMap[key].uacs = item.uacsCode;

        if (ft === 'PR') catMap[key].prAmount += amt;
        if (ft === 'PO') catMap[key].poAmount += amt;
        if (ft === 'DV') catMap[key].dvAmount += amt;

        if (included) {
          rawEntries.push({
            id: `${f.id}-${item.id || idx}`,
            date: item.date || f.date || '',
            refNo: f.referenceNo,
            formType: ft,
            orNo: f.isLiquidated ? (item.orNo || f.liquidationOrNo || '') : (ft === 'DV' ? (item.orNo || '') : ''),
            orDate: f.isLiquidated ? (f.liquidationOrDate || '') : '',
            payee: item.supplierOrPayee || f.payee || '',
            description: item.description || f.purpose || f.particulars || '—',
            category: key,
            uacs: item.uacsCode || catMap[key].uacs || '',
            status: f.status,
            isPurchased: Boolean(f.isPurchased),
            isLiquidated: Boolean(f.isLiquidated),
            amount: amt
          });
        }
      });
    });

    rawEntries.sort((a, b) => {
      const dateCmp = (a.date || '').localeCompare(b.date || '');
      if (dateCmp !== 0) return dateCmp;
      return (a.refNo || '').localeCompare(b.refNo || '');
    });

    let running = totalReleased;
    const ledger = rawEntries.map(entry => {
      running -= entry.amount;
      return { ...entry, runningBalance: running };
    });

    const categories = Object.values(catMap)
      .map(row => {
        const totalExp =
          (includePrInReport ? row.prAmount : 0) +
          (includePoInReport ? row.poAmount : 0) +
          (includeDvInReport ? row.dvAmount : 0);
        return {
          ...row,
          totalExpenses: totalExp,
          remaining: row.released - totalExp,
          utilizationPct: row.released > 0 ? (totalExp / row.released) * 100 : 0
        };
      })
      .sort((a, b) => (b.released + b.prAmount + b.poAmount + b.dvAmount) - (a.released + a.prAmount + a.poAmount + a.dvAmount));

    const totalPR = categories.reduce((s, r) => s + r.prAmount, 0);
    const totalPO = categories.reduce((s, r) => s + r.poAmount, 0);
    const totalDV = categories.reduce((s, r) => s + r.dvAmount, 0);
    const totalExpenses =
      (includePrInReport ? totalPR : 0) +
      (includePoInReport ? totalPO : 0) +
      (includeDvInReport ? totalDV : 0);
    const remainingBalance = totalReleased - totalExpenses;
    const utilizationPct = totalReleased > 0 ? (totalExpenses / totalReleased) * 100 : 0;

    return {
      totalAllotted,
      totalReleased,
      totalPR,
      totalPO,
      totalDV,
      countPR,
      countPO,
      countDV,
      purchasedCount,
      liquidatedCount,
      totalExpenses,
      remainingBalance,
      utilizationPct,
      allotments: [...filteredAllotments].sort((a, b) => (a.fiscalYear || '').localeCompare(b.fiscalYear || '') || (a.category || '').localeCompare(b.category || '')),
      categories,
      ledger
    };
  }, [filteredAllotments, filteredForms, reportStatusScope, reportFulfillmentScope, includePrInReport, includePoInReport, includeDvInReport]);

  // Open new form modal
  const openNewForm = (type: DepEdFinancialFormType) => {
    const countForType = forms.filter(f => f.formType === type).length + 1;
    const yr = selectedFiscalYear === 'ALL' ? String(new Date().getFullYear()) : selectedFiscalYear;
    const mo = String(new Date().getMonth() + 1).padStart(2, '0');
    setEditingForm(null);
    setCustomDescItemIds({});
    setFormState({
      formType: type,
      referenceNo: `${type}-${yr}-${mo}-${String(countForType).padStart(3, '0')}`,
      date: new Date().toISOString().split('T')[0],
      period: `${MONTHS[new Date().getMonth()]} ${yr}`,
      fundSource: selectedFundFilter !== 'ALL' ? (selectedFundFilter as DepEdFundSource) : 'MOOE - Regular',
      responsibilityCenter: schoolName || `School ${effectiveSchoolId}`,
      payee: '',
      payeeAddress: '',
      tin: '',
      modeOfPayment: type === 'DV' ? 'MDS Check' : 'Cash',
      purpose: '',
      cashAdvanceAmount: '',
      withholdingTax: '',
      deductions: '',
      linkedRefNo: '',
      supplier1Name: 'Supplier A',
      supplier2Name: 'Supplier B',
      supplier3Name: 'Supplier C',
      awardedSupplier: '',
      inspectionResult: 'Complete',
      requestedByName: userProfile?.displayName || currentUser?.displayName || '',
      requestedByUnit: '',
      preparedByName: userProfile?.displayName || currentUser?.displayName || '',
      preparedByDesignation: userProfile?.adminDesignation || (isTeacherOnly ? 'Teacher' : 'ADAS / Disbursing Officer'),
      certifiedByName: type === 'PR' ? defaultAdasName : (headOfSchool || ''),
      certifiedByDesignation: type === 'PR' ? defaultAdasDesignation : 'School Head / Principal',
      approvedByName: headOfSchool || '',
      approvedByDesignation: isTeacherOnly ? 'AO / ADAS / PO / School Head' : 'School Head / Approving Authority',
      status: 'Draft',
      reviewRemarks: '',
      isLiquidated: false,
      liquidationOrNo: '',
      liquidationOrDate: '',
      items: [emptyItem()]
    });
    setShowFormModal(true);
  };

  const openEditForm = (f: SchoolFinancialForm) => {
    setEditingForm(f);
    const initialCustomIds: Record<string, boolean> = {};
    if (f.formType === 'PR') {
      (f.items || []).forEach(it => {
        const desc = (it.description || '').trim();
        if (desc && !PR_DESCRIPTION_ALL_ITEMS.has(desc)) {
          initialCustomIds[it.id] = true;
        }
      });
    }
    setCustomDescItemIds(initialCustomIds);
    setFormState({
      formType: f.formType,
      referenceNo: f.referenceNo,
      date: f.date,
      period: f.period || '',
      fundSource: f.fundSource,
      responsibilityCenter: f.responsibilityCenter || schoolName || `School ${effectiveSchoolId}`,
      payee: f.payee || '',
      payeeAddress: f.payeeAddress || '',
      tin: f.tin || '',
      modeOfPayment: f.modeOfPayment || 'Cash',
      purpose: f.purpose || '',
      cashAdvanceAmount: f.cashAdvanceAmount !== undefined ? String(f.cashAdvanceAmount) : '',
      withholdingTax: f.withholdingTax !== undefined ? String(f.withholdingTax) : '',
      deductions: f.deductions !== undefined ? String(f.deductions) : '',
      linkedRefNo: f.linkedRefNo || '',
      supplier1Name: f.supplier1Name || 'Supplier A',
      supplier2Name: f.supplier2Name || 'Supplier B',
      supplier3Name: f.supplier3Name || 'Supplier C',
      awardedSupplier: f.awardedSupplier || '',
      inspectionResult: f.inspectionResult || 'Complete',
      requestedByName: f.requestedByName || f.createdByName || '',
      requestedByUnit: f.requestedByUnit || '',
      preparedByName: f.preparedByName || '',
      preparedByDesignation: f.preparedByDesignation || '',
      certifiedByName: f.formType === 'PR' ? (f.certifiedByName || defaultAdasName) : (f.certifiedByName || headOfSchool || ''),
      certifiedByDesignation: f.formType === 'PR'
        ? (f.certifiedByDesignation && f.certifiedByDesignation !== 'School Head / Principal' ? f.certifiedByDesignation : defaultAdasDesignation)
        : (f.certifiedByDesignation || 'School Head / Principal'),
      approvedByName: f.approvedByName || headOfSchool || '',
      approvedByDesignation: f.approvedByDesignation || 'School Head / Approving Authority',
      status: f.status,
      reviewRemarks: f.reviewRemarks || '',
      isLiquidated: Boolean(f.isLiquidated),
      liquidationOrNo: f.liquidationOrNo || '',
      liquidationOrDate: f.liquidationOrDate || '',
      items: (f.items && f.items.length > 0) ? f.items : [emptyItem()]
    });
    setShowFormModal(true);
  };

  // Line item helpers
  const updateItem = (idx: number, patch: Partial<FinancialFormLineItem>) => {
    setFormState(prev => {
      const next = [...prev.items];
      const merged = { ...next[idx], ...patch };
      if ('quantity' in patch || 'unitCost' in patch) {
        merged.amount = Number(merged.quantity || 0) * Number(merged.unitCost || 0);
      }
      if (patch.category) {
        const cat = DEPED_EXPENSE_CATEGORIES.find(c => c.name === patch.category);
        if (cat) merged.uacsCode = cat.uacs;
      }
      next[idx] = merged;
      return { ...prev, items: next };
    });
  };

  const formTotals = useMemo(() => {
    const itemsTotal = formState.items.reduce((s, it) => s + Number(it.amount || 0), 0);
    const cashAdv = Number(formState.cashAdvanceAmount || 0);
    const wht = Number(formState.withholdingTax || 0);
    const ded = Number(formState.deductions || 0);
    const netAmount = Math.max(0, itemsTotal - wht - ded);
    const diff = cashAdv - itemsTotal;
    const amountRefunded = diff > 0 ? diff : 0;
    const amountReimbursed = diff < 0 ? Math.abs(diff) : 0;
    return { itemsTotal, cashAdv, wht, ded, netAmount, amountRefunded, amountReimbursed };
  }, [formState.items, formState.cashAdvanceAmount, formState.withholdingTax, formState.deductions]);

  // Save Financial Form
  const handleSaveForm = async (submitStatus?: FinancialFormStatus) => {
    const allowedTypeForTeacher = formState.formType === 'PR' || formState.formType === 'RIS';
    if (!canEdit && !(isTeacherOnly && allowedTypeForTeacher)) return;
    if (!formState.referenceNo.trim()) {
      notify('error', 'Please enter a Reference / Serial Number.');
      return;
    }
    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      let targetStatus: FinancialFormStatus = submitStatus || formState.status || 'Draft';
      if (isTeacherOnly && targetStatus !== 'Draft' && targetStatus !== 'Submitted') {
        targetStatus = 'Submitted';
      }
      const fiscalYear = (formState.date || '').slice(0, 4) || String(new Date().getFullYear());
      const docRef = editingForm
        ? doc(db, 'school_financial_forms', editingForm.id)
        : doc(collection(db, 'school_financial_forms'));

      const payload: SchoolFinancialForm = {
        id: docRef.id,
        schoolId: effectiveSchoolId,
        schoolName,
        division,
        schoolYear: activeSchoolYear,
        fiscalYear,
        formType: formState.formType,
        referenceNo: formState.referenceNo.trim().slice(0, 100),
        date: formState.date,
        period: formState.period.trim().slice(0, 64),
        fundSource: formState.fundSource,
        responsibilityCenter: formState.responsibilityCenter.trim().slice(0, 120),
        requestedByName: (formState.requestedByName || (isTeacherOnly ? (userProfile?.displayName || currentUser?.displayName || '') : '')).trim().slice(0, 120),
        requestedByUnit: (formState.requestedByUnit || '').trim().slice(0, 120),
        payee: formState.payee.trim().slice(0, 160),
        payeeAddress: formState.payeeAddress.trim().slice(0, 240),
        tin: formState.tin.trim().slice(0, 40),
        modeOfPayment: formState.modeOfPayment,
        purpose: formState.purpose.trim().slice(0, 990),
        cashAdvanceAmount: formTotals.cashAdv,
        totalAmount: formTotals.itemsTotal,
        withholdingTax: formTotals.wht,
        deductions: formTotals.ded,
        netAmount: formTotals.netAmount,
        amountRefunded: formTotals.amountRefunded,
        amountReimbursed: formTotals.amountReimbursed,
        linkedRefNo: formState.linkedRefNo.trim().slice(0, 100),
        supplier1Name: formState.supplier1Name.trim().slice(0, 120),
        supplier2Name: formState.supplier2Name.trim().slice(0, 120),
        supplier3Name: formState.supplier3Name.trim().slice(0, 120),
        awardedSupplier: formState.awardedSupplier.trim().slice(0, 120),
        inspectionResult: formState.inspectionResult,
        items: formState.items.slice(0, 100),
        preparedByName: formState.preparedByName.trim().slice(0, 120),
        preparedByDesignation: formState.preparedByDesignation.trim().slice(0, 120),
        certifiedByName: formState.certifiedByName.trim().slice(0, 120),
        certifiedByDesignation: formState.certifiedByDesignation.trim().slice(0, 120),
        approvedByName: formState.approvedByName.trim().slice(0, 120),
        approvedByDesignation: formState.approvedByDesignation.trim().slice(0, 120),
        status: targetStatus,
        reviewRemarks: formState.reviewRemarks.trim().slice(0, 500),
        isPurchased: editingForm ? Boolean(editingForm.isPurchased) : false,
        purchasedAt: editingForm?.purchasedAt || '',
        purchasedByName: editingForm?.purchasedByName || '',
        isLiquidated: editingForm ? Boolean(editingForm.isLiquidated) : false,
        liquidatedAt: editingForm?.liquidatedAt || '',
        liquidatedByName: editingForm?.liquidatedByName || '',
        liquidationOrNo: (formState.isLiquidated ? formState.liquidationOrNo : editingForm?.liquidationOrNo || '').trim().slice(0, 100),
        liquidationOrDate: (formState.isLiquidated ? formState.liquidationOrDate : editingForm?.liquidationOrDate || '').trim().slice(0, 32),
        createdBy: editingForm ? editingForm.createdBy : currentUser.uid,
        createdByEmail: editingForm ? editingForm.createdByEmail : (currentUser.email || ''),
        createdByName: editingForm ? editingForm.createdByName : (userProfile?.displayName || currentUser.displayName || ''),
        createdAt: editingForm ? editingForm.createdAt : nowIso,
        updatedAt: nowIso
      };

      await setDoc(docRef, payload);
      await logAudit(
        editingForm ? (targetStatus === 'Submitted' ? 'form_submit' : 'form_update') : 'form_create',
        `${editingForm ? 'Updated' : 'Created'} ${FORM_TYPE_META[payload.formType].label} (${payload.referenceNo}) — ${formatPHP(payload.totalAmount)} [${targetStatus}]`,
        payload.formType,
        payload.referenceNo
      );
      setShowFormModal(false);
      notify('success', `${FORM_TYPE_META[payload.formType].label} saved as ${targetStatus}.`);
    } catch (err: any) {
      console.error('Save financial form error:', err);
      notify('error', `Failed to save form: ${err.message || 'Check permissions.'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (f: SchoolFinancialForm, status: FinancialFormStatus, remarks = '') => {
    const teacherCanSubmit = isTeacherOnly && f.createdBy === currentUser?.uid && (f.formType === 'PR' || f.formType === 'RIS') && (f.status === 'Draft' || f.status === 'Returned') && status === 'Submitted';
    if (!canApproveForm(f) && !(canEdit && status === 'Submitted' && f.status !== 'Approved') && !teacherCanSubmit) return;
    try {
      await updateDoc(doc(db, 'school_financial_forms', f.id), {
        status,
        reviewRemarks: remarks,
        updatedAt: new Date().toISOString()
      });
      await logAudit(
        status === 'Approved' ? 'form_approve' : status === 'Returned' ? 'form_return' : 'form_submit',
        `Changed status of ${f.formType} (${f.referenceNo}) to ${status}${remarks ? ` — ${remarks}` : ''}`,
        f.formType,
        f.referenceNo
      );
      notify('success', `${f.referenceNo} marked as ${status}.`);
    } catch (err: any) {
      notify('error', `Status update failed: ${err.message || 'Permission denied.'}`);
    }
  };

  const handleToggleFulfillment = async (
    f: SchoolFinancialForm,
    kind: 'purchased' | 'liquidated',
    orDetails?: { orNo: string; orDate: string }
  ) => {
    if (!canEdit || !['PO', 'PR', 'DV'].includes(f.formType)) return;
    const isCurrentlySet = kind === 'purchased' ? Boolean(f.isPurchased) : Boolean(f.isLiquidated);

    // When liquidating a PO, PR, or DV for the first time, open the modal to capture the OR / Invoice No.
    if (kind === 'liquidated' && !isCurrentlySet && !orDetails) {
      setLiquidatingForm(f);
      setLiquidateOrNo(f.liquidationOrNo || '');
      setLiquidateOrDate(f.liquidationOrDate || new Date().toISOString().slice(0, 10));
      return;
    }

    const key = `${f.id}_${kind}`;
    const actorName = (userProfile?.displayName || currentUser?.email || 'Staff').slice(0, 120);
    const nowIso = new Date().toISOString();
    const nextVal = !isCurrentlySet;

    setTogglingFulfillment(prev => ({ ...prev, [key]: true }));
    try {
      const updates =
        kind === 'purchased'
          ? {
              isPurchased: nextVal,
              purchasedAt: nextVal ? nowIso : '',
              purchasedByName: nextVal ? actorName : '',
              updatedAt: nowIso
            }
          : {
              isLiquidated: nextVal,
              liquidatedAt: nextVal ? nowIso : '',
              liquidatedByName: nextVal ? actorName : '',
              liquidationOrNo: nextVal ? (orDetails?.orNo || '').trim().slice(0, 100) : '',
              liquidationOrDate: nextVal ? (orDetails?.orDate || '').trim().slice(0, 32) : '',
              updatedAt: nowIso
            };

      await updateDoc(doc(db, 'school_financial_forms', f.id), updates);
      await logAudit(
        'form_fulfillment_update',
        `Marked ${f.formType} (${f.referenceNo}) as ${nextVal ? '' : 'NOT '}${kind === 'purchased' ? 'Purchased' : `Liquidated${orDetails?.orNo ? ` — OR: ${orDetails.orNo.trim()}` : ''}`}`,
        f.formType,
        f.referenceNo
      );
      notify(
        'success',
        kind === 'purchased'
          ? `${f.referenceNo} marked as ${nextVal ? 'Purchased' : 'Not Purchased'}.`
          : nextVal
            ? `${f.referenceNo} marked as Liquidated${orDetails?.orNo ? ` (OR: ${orDetails.orNo.trim()})` : ''}.`
            : `${f.referenceNo} marked as Not Liquidated.`
      );
    } catch (err: any) {
      notify('error', `Update failed: ${err.message || 'Permission denied.'}`);
    } finally {
      setTogglingFulfillment(prev => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const handleDeleteForm = async (f: SchoolFinancialForm) => {
    if (!window.confirm(`Delete ${FORM_TYPE_META[f.formType].label} (${f.referenceNo})? This cannot be undone.`)) return;
    try {
      await deleteDoc(doc(db, 'school_financial_forms', f.id));
      await logAudit('form_delete', `Deleted ${f.formType} (${f.referenceNo}) — ${formatPHP(f.totalAmount)}`, f.formType, f.referenceNo);
      notify('success', 'Form deleted.');
    } catch (err: any) {
      notify('error', `Delete failed: ${err.message || 'Permission denied.'}`);
    }
  };

  // Save Allotment
  const handleSaveAllotment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    const allotted = Number(allotmentForm.allottedAmount || 0);
    const released = allotmentForm.releasedAmount === '' ? allotted : Number(allotmentForm.releasedAmount || 0);
    if (allotted <= 0) {
      notify('error', 'Please enter a valid allotted amount.');
      return;
    }
    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const docRef = editingAllotment
        ? doc(db, 'mooe_allotments', editingAllotment.id)
        : doc(collection(db, 'mooe_allotments'));
      const payload: MOOEAllotment = {
        id: docRef.id,
        schoolId: effectiveSchoolId,
        fiscalYear: allotmentForm.fiscalYear,
        schoolYear: activeSchoolYear,
        month: allotmentForm.month,
        fundSource: allotmentForm.fundSource,
        category: allotmentForm.category,
        uacsCode: allotmentForm.uacsCode,
        allottedAmount: allotted,
        releasedAmount: released,
        referenceNo: allotmentForm.referenceNo.trim().slice(0, 100),
        remarks: allotmentForm.remarks.trim().slice(0, 500),
        createdBy: editingAllotment ? editingAllotment.createdBy : currentUser.uid,
        createdByName: editingAllotment ? editingAllotment.createdByName : (userProfile?.displayName || currentUser.displayName || ''),
        createdAt: editingAllotment ? editingAllotment.createdAt : nowIso,
        updatedAt: nowIso
      };
      await setDoc(docRef, payload);
      await logAudit(
        editingAllotment ? 'allotment_update' : 'allotment_create',
        `${editingAllotment ? 'Updated' : 'Added'} ${payload.fundSource} allotment (${payload.category}, ${payload.month} ${payload.fiscalYear}): ${formatPHP(payload.allottedAmount)}`
      );
      setShowAllotmentModal(false);
      setEditingAllotment(null);
      notify('success', 'Allotment saved successfully.');
    } catch (err: any) {
      notify('error', `Failed to save allotment: ${err.message || 'Check permissions.'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAllotment = async (a: MOOEAllotment) => {
    if (!canApprove) return;
    if (!window.confirm(`Delete allotment for ${a.category} (${formatPHP(a.allottedAmount)})?`)) return;
    try {
      await deleteDoc(doc(db, 'mooe_allotments', a.id));
      await logAudit('allotment_delete', `Deleted allotment ${a.category} (${formatPHP(a.allottedAmount)})`);
      notify('success', 'Allotment deleted.');
    } catch (err: any) {
      notify('error', `Delete failed: ${err.message || 'Permission denied.'}`);
    }
  };

  // Save Finance User Assignments
  const saveFinanceConfig = async (next: typeof financeConfig, message: string) => {
    try {
      await setDoc(doc(db, 'settings', `finance_config_${effectiveSchoolId}`), {
        id: `finance_config_${effectiveSchoolId}`,
        schoolId: effectiveSchoolId,
        financeEditorEmails: next.financeEditorEmails,
        financeViewerEmails: next.financeViewerEmails,
        adminTaskManagerEmails: next.adminTaskManagerEmails,
        updatedAt: new Date().toISOString()
      }, { merge: true });
      await logAudit('assignment_update', message);
      notify('success', 'Assignments updated.');
    } catch (err: any) {
      notify('error', `Failed to update assignments: ${err.message || 'System Admin access required.'}`);
    }
  };

  const handleAssignUser = async () => {
    const email = assignEmailInput.trim().toLowerCase();
    if (!email || !email.includes('@')) {
      notify('error', 'Select or enter a valid user email.');
      return;
    }
    const next = { ...financeConfig };
    if (assignGroup === 'editor') {
      if (!next.financeEditorEmails.includes(email)) next.financeEditorEmails = [...next.financeEditorEmails, email];
    } else if (assignGroup === 'viewer') {
      if (!next.financeViewerEmails.includes(email)) next.financeViewerEmails = [...next.financeViewerEmails, email];
    } else {
      if (!next.adminTaskManagerEmails.includes(email)) next.adminTaskManagerEmails = [...next.adminTaskManagerEmails, email];
    }
    await saveFinanceConfig(next, `Assigned ${email} to ${assignGroup}`);
    setAssignEmailInput('');
  };

  const handleRemoveAssigned = async (email: string, group: 'editor' | 'viewer' | 'task_manager') => {
    const next = { ...financeConfig };
    if (group === 'editor') next.financeEditorEmails = next.financeEditorEmails.filter(e => e !== email);
    else if (group === 'viewer') next.financeViewerEmails = next.financeViewerEmails.filter(e => e !== email);
    else next.adminTaskManagerEmails = next.adminTaskManagerEmails.filter(e => e !== email);
    await saveFinanceConfig(next, `Removed ${email} from ${group}`);
  };

  // Excel Export
  const handleExportMRDExcel = () => {
    const rows = categorySummary.map(r => ({
      'UACS Code': r.uacs,
      'Object of Expenditure / Category': r.category,
      'Allotted / Released (PHP)': r.allotted,
      'Disbursed (DV) (PHP)': r.disbursed,
      'Liquidated (LR/RER) (PHP)': r.liquidated,
      'Balance (PHP)': Math.max(0, r.allotted - r.liquidated)
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Monthly Disbursements');
    XLSX.writeFile(wb, `DepEd_MOOE_MRD_${effectiveSchoolId}_${selectedFiscalYear}.xlsx`);
  };

  const handleExportFormExcel = (f: SchoolFinancialForm) => {
    const rows = (f.items || []).map((it, idx) => ({
      '#': idx + 1,
      Date: it.date || f.date,
      'OR / Invoice No.': f.isLiquidated ? (it.orNo || f.liquidationOrNo || '') : (it.orNo || ''),
      'Supplier / Payee': it.supplierOrPayee || f.payee || '',
      Description: it.description,
      Category: it.category,
      'UACS Code': it.uacsCode || '',
      Qty: it.quantity || 1,
      Unit: it.unit || '',
      'Unit Cost': it.unitCost || 0,
      'Amount (PHP)': it.amount || 0
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, f.formType);
    XLSX.writeFile(wb, `DepEd_${f.formType}_${f.referenceNo.replace(/[^a-zA-Z0-9_-]/g, '_')}.xlsx`);
  };

  const renderFormTable = (list: SchoolFinancialForm[], emptyLabel: string) => {
    const q = searchQuery.trim().toLowerCase();
    const visible = list.filter(f =>
      !q ||
      f.referenceNo.toLowerCase().includes(q) ||
      (f.payee || '').toLowerCase().includes(q) ||
      (f.purpose || '').toLowerCase().includes(q) ||
      (f.requestedByName || '').toLowerCase().includes(q) ||
      (f.requestedByUnit || '').toLowerCase().includes(q) ||
      (f.createdByName || '').toLowerCase().includes(q) ||
      f.fundSource.toLowerCase().includes(q)
    );

    if (visible.length === 0) {
      return (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-12 text-center">
          <FileText size={32} className="mx-auto text-slate-300 dark:text-slate-600 mb-3" />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{emptyLabel}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {isTeacherOnly
              ? 'Click "+ New Purchase Request" above to submit a request for AO / ADAS / PO approval.'
              : canEdit
                ? 'Click the button above to encode a new official DepEd form.'
                : 'Records created by assigned finance personnel will appear here.'}
          </p>
        </div>
      );
    }

    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/80 dark:bg-slate-800/60 border-b border-slate-200/90 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                <th className="px-4 py-3 whitespace-nowrap">Ref / Serial No.</th>
                <th className="px-4 py-3 whitespace-nowrap">Date &amp; Period</th>
                <th className="px-4 py-3 whitespace-nowrap">Fund Source</th>
                <th className="px-4 py-3">Payee / Purpose</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Amount</th>
                <th className="px-4 py-3 whitespace-nowrap">Status</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {visible.map((f, fIdx) => (
                <tr key={`form-row-${f.id}-${fIdx}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                  <td className="px-4 py-3">
                    <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">{f.referenceNo}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">{FORM_TYPE_META[f.formType].appendix}</div>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <div className="font-medium text-slate-800 dark:text-slate-200 tabular-nums">{f.date}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">{f.period || f.fiscalYear}</div>
                  </td>
                  <td className="px-4 py-3">
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {f.fundSource}
                    </span>
                  </td>
                  <td className="px-4 py-3 max-w-xs">
                    <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">{f.payee || f.awardedSupplier || '—'}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{f.purpose || `${f.items?.length || 0} line item(s)`}</div>
                    {(f.formType === 'PR' || f.formType === 'RIS') && (f.requestedByName || f.createdByName) && (
                      <div className="text-[11px] text-indigo-600 dark:text-indigo-400 font-medium mt-0.5 truncate">
                        Requested by: {f.requestedByName || f.createdByName}{f.requestedByUnit ? ` (${f.requestedByUnit})` : ''}
                      </div>
                    )}
                    {f.reviewRemarks && (
                      <div className="mt-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-[11px] font-medium">
                        Remarks: {f.reviewRemarks}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">{formatPHP(f.formType === 'DV' ? (f.netAmount ?? f.totalAmount) : f.totalAmount)}</div>
                    {f.formType === 'LR' && Number(f.cashAdvanceAmount || 0) > 0 && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">CA: {formatPHP(f.cashAdvanceAmount)}</div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col items-start gap-1">
                      <span className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-semibold border ${statusBadge(f.status)}`}>
                        {f.status}
                      </span>
                      {['PO', 'PR', 'DV'].includes(f.formType) && (f.isPurchased || f.isLiquidated) && (
                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium">
                          {f.isPurchased && (
                            <span
                              className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400"
                              title={f.purchasedAt ? `Purchased on ${new Date(f.purchasedAt).toLocaleDateString()}${f.purchasedByName ? ` by ${f.purchasedByName}` : ''}` : 'Purchased'}
                            >
                              <ShoppingBag size={11} /> Purchased
                            </span>
                          )}
                          {f.isLiquidated && (
                            <span
                              className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400"
                              title={f.liquidatedAt ? `Liquidated on ${new Date(f.liquidatedAt).toLocaleDateString()}${f.liquidatedByName ? ` by ${f.liquidatedByName}` : ''}${f.liquidationOrNo ? ` • OR: ${f.liquidationOrNo}` : ''}` : 'Liquidated'}
                            >
                              <Receipt size={11} /> Liquidated{f.liquidationOrNo ? ` · OR: ${f.liquidationOrNo}` : ''}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      {canEdit && ['PO', 'PR', 'DV'].includes(f.formType) && (
                        <>
                          <button
                            type="button"
                            disabled={Boolean(togglingFulfillment[`${f.id}_purchased`])}
                            onClick={() => handleToggleFulfillment(f, 'purchased')}
                            title={f.isPurchased ? 'Marked Purchased — click to undo' : `Mark ${f.formType} as Purchased`}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer disabled:opacity-50 ${
                              f.isPurchased
                                ? 'bg-sky-600 text-white border-sky-600 hover:bg-sky-700'
                                : 'bg-white dark:bg-slate-800 text-sky-700 dark:text-sky-400 border-sky-200 dark:border-sky-800 hover:bg-sky-50 dark:hover:bg-sky-950/40'
                            }`}
                          >
                            {togglingFulfillment[`${f.id}_purchased`] ? <Loader2 size={11} className="animate-spin" /> : <ShoppingBag size={11} />}
                            {f.isPurchased ? 'Purchased' : 'Purchase'}
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(togglingFulfillment[`${f.id}_liquidated`])}
                            onClick={() => handleToggleFulfillment(f, 'liquidated')}
                            title={f.isLiquidated ? 'Marked Liquidated — click to undo' : `Mark ${f.formType} as Liquidated`}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer disabled:opacity-50 ${
                              f.isLiquidated
                                ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                                : 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                            }`}
                          >
                            {togglingFulfillment[`${f.id}_liquidated`] ? <Loader2 size={11} className="animate-spin" /> : <Receipt size={11} />}
                            {f.isLiquidated ? 'Liquidated' : 'Liquidate'}
                          </button>
                        </>
                      )}
                      <button
                        onClick={() => setPrintingForm(f)}
                        className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer"
                        title="Print Official DepEd Form"
                      >
                        <Printer size={14} />
                      </button>
                      <button
                        onClick={() => handleExportFormExcel(f)}
                        className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
                        title="Export Excel"
                      >
                        <FileSpreadsheet size={14} />
                      </button>
                      {((canEdit && (f.status !== 'Approved' || canApprove)) || (isTeacherOnly && f.createdBy === currentUser?.uid && (f.formType === 'PR' || f.formType === 'RIS') && (f.status === 'Draft' || f.status === 'Returned'))) && (
                        <button
                          onClick={() => openEditForm(f)}
                          className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer"
                          title="Edit"
                        >
                          <Edit2 size={14} />
                        </button>
                      )}
                      {((canEdit && f.status === 'Draft') || (isTeacherOnly && f.createdBy === currentUser?.uid && (f.formType === 'PR' || f.formType === 'RIS') && (f.status === 'Draft' || f.status === 'Returned'))) && (
                        <button
                          onClick={() => handleStatusChange(f, 'Submitted')}
                          className="p-1.5 rounded-lg text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer"
                          title="Submit for Approval"
                        >
                          <Send size={14} />
                        </button>
                      )}
                      {canApproveForm(f) && (f.status === 'Submitted' || f.status === 'Reviewed') && (
                        <>
                          <button
                            onClick={() => handleStatusChange(f, 'Approved')}
                            className="p-1.5 rounded-lg text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
                            title="Approve"
                          >
                            <CheckCircle size={14} />
                          </button>
                          <button
                            onClick={() => {
                              setReturningForm(f);
                              setReturnRemarks(f.reviewRemarks || '');
                            }}
                            className="p-1.5 rounded-lg text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                            title="Return for Revision"
                          >
                            <RotateCcw size={14} />
                          </button>
                        </>
                      )}
                      {(canApprove || ((canEdit || isTeacherOnly) && f.status === 'Draft' && f.createdBy === currentUser?.uid)) && (
                        <button
                          onClick={() => handleDeleteForm(f)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          title="Delete"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  if (!canAccess) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-8 text-center">
          <Shield size={32} className="mx-auto text-slate-300 dark:text-slate-600 mb-3" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-white mb-1">Restricted Financial Access</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed mb-5">
            DepEd School Finance &amp; MOOE Liquidation records are restricted to the System Administrator, School Head, and users explicitly assigned by the System Admin.
          </p>
          {onBack && (
            <button onClick={onBack} className="h-9 px-4 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg cursor-pointer">
              Go Back
            </button>
          )}
        </div>
      </div>
    );
  }

  // Printable Consolidated MOOE Liquidation & Balance Report
  if (showConsolidatedPrint) {
    const r = consolidatedReport;
    const fyLabel = selectedFiscalYear === 'ALL' ? 'All Fiscal Years' : `FY ${selectedFiscalYear}`;
    const fundLabel = selectedFundFilter === 'ALL' ? 'All Fund Sources' : selectedFundFilter;
    const generatedDate = new Date().toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' });
    return (
      <div className="min-h-screen bg-slate-100 dark:bg-slate-950 p-4 md:p-8 print:bg-white print:p-0">
        <div className="max-w-6xl mx-auto mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
          <button
            type="button"
            onClick={() => setShowConsolidatedPrint(false)}
            className="inline-flex h-9 items-center gap-2 px-3.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft size={15} /> Back to MOOE
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedFiscalYear}
              onChange={e => setSelectedFiscalYear(e.target.value)}
              className="h-9 px-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="ALL">All Fiscal Years</option>
              {[2024, 2025, 2026, 2027, 2028].map(y => (
                <option key={y} value={String(y)}>FY {y}</option>
              ))}
            </select>
            <select
              value={selectedFundFilter}
              onChange={e => setSelectedFundFilter(e.target.value)}
              className="h-9 px-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="ALL">All Fund Sources</option>
              {DEPED_FUND_SOURCES.map(fs => (
                <option key={fs} value={fs}>{fs}</option>
              ))}
            </select>
            <div className="inline-flex h-9 items-center bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-0.5">
              <button
                type="button"
                onClick={() => setReportStatusScope('all')}
                className={`h-8 px-3 rounded-md text-xs font-semibold cursor-pointer transition whitespace-nowrap ${reportStatusScope === 'all' ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'}`}
              >
                All Records
              </button>
              <button
                type="button"
                onClick={() => setReportStatusScope('approved')}
                className={`h-8 px-3 rounded-md text-xs font-semibold cursor-pointer transition whitespace-nowrap ${reportStatusScope === 'approved' ? 'bg-emerald-600 text-white' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'}`}
              >
                Approved Only
              </button>
            </div>
            <select
              value={reportFulfillmentScope}
              onChange={e => setReportFulfillmentScope(e.target.value as 'all' | 'liquidated' | 'purchased')}
              className="h-9 px-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-indigo-500"
              title="Filter PR, PO, and DV records by fulfillment status"
            >
              <option value="all">All PR / PO / DV</option>
              <option value="liquidated">Liquidated Only</option>
              <option value="purchased">Purchased Only</option>
            </select>
            <div className="inline-flex h-9 items-center gap-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-0.5" title="Toggle which forms are deducted from MOOE Allotment (e.g. uncheck PR/PO to avoid double-counting with DV)">
              <button
                type="button"
                onClick={() => setIncludePrInReport(v => !v)}
                className={`inline-flex h-8 items-center gap-1 px-2.5 rounded-md text-xs font-semibold cursor-pointer transition ${includePrInReport ? 'bg-sky-600 text-white' : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'}`}
              >
                <Check size={12} className={includePrInReport ? 'opacity-100' : 'opacity-25'} /> PR
              </button>
              <button
                type="button"
                onClick={() => setIncludePoInReport(v => !v)}
                className={`inline-flex h-8 items-center gap-1 px-2.5 rounded-md text-xs font-semibold cursor-pointer transition ${includePoInReport ? 'bg-amber-600 text-white' : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'}`}
              >
                <Check size={12} className={includePoInReport ? 'opacity-100' : 'opacity-25'} /> PO
              </button>
              <button
                type="button"
                onClick={() => setIncludeDvInReport(v => !v)}
                className={`inline-flex h-8 items-center gap-1 px-2.5 rounded-md text-xs font-semibold cursor-pointer transition ${includeDvInReport ? 'bg-indigo-600 text-white' : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'}`}
              >
                <Check size={12} className={includeDvInReport ? 'opacity-100' : 'opacity-25'} /> DV
              </button>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-9 items-center gap-2 px-3.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Printer size={15} /> Print Report
            </button>
          </div>
        </div>

        <div className="max-w-6xl mx-auto bg-white border border-slate-300 p-6 md:p-10 shadow-sm print:shadow-none print:border-0 print:p-3 text-slate-900 font-serif">
          <div className="flex items-start justify-between text-[10px] font-sans font-bold uppercase tracking-widest text-slate-500 mb-2">
            <span>
              {reportStatusScope === 'approved' ? 'Scope: Approved Forms Only' : 'Scope: All Encoded Forms'}
              {' • Basis: '}
              {[includePrInReport && 'PR', includePoInReport && 'PO', includeDvInReport && 'DV'].filter(Boolean).join(', ') || 'None Selected'}
              {reportFulfillmentScope === 'liquidated' ? ' • Liquidated Only' : reportFulfillmentScope === 'purchased' ? ' • Purchased Only' : ''}
            </span>
            <span>Consolidated MOOE Liquidation (PR / PO / DV)</span>
          </div>

          <div className="text-center border-b-2 border-slate-900 pb-4 mb-5">
            <p className="text-[11px] tracking-wide">Republic of the Philippines</p>
            <p className="text-sm font-bold uppercase tracking-wider">Department of Education</p>
            {(region || division) && (
              <p className="text-[11px]">{[region, division].filter(Boolean).join(' • ')}</p>
            )}
            <p className="text-sm font-bold uppercase mt-0.5">{schoolName || `School ID: ${effectiveSchoolId}`}</p>
            <h2 className="text-base md:text-lg font-black uppercase tracking-widest mt-3">
              Consolidated MOOE Liquidation &amp; Remaining Balance Report
            </h2>
            <p className="text-[11px] font-sans text-slate-600 mt-1">
              {fyLabel} &nbsp;•&nbsp; {fundLabel} &nbsp;•&nbsp; Based on PR, PO &amp; DV &nbsp;•&nbsp; As of {generatedDate}
            </p>
          </div>

          {/* Section A: MOOE Allotment Less Expenses Statement */}
          <div className="mb-6 break-inside-avoid font-sans">
            <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-800 mb-2">
              I. MOOE Allotment Less Expenses Summary (PR, PO &amp; DV)
            </h3>
            <table className="w-full border-collapse border border-slate-800 text-xs">
              <tbody>
                <tr className="bg-slate-50">
                  <td className="border border-slate-800 px-3 py-2 font-bold">Total MOOE Allotment (Approved Budget)</td>
                  <td className="border border-slate-800 px-3 py-2 text-right font-mono font-semibold w-48">{formatPHP(r.totalAllotted)}</td>
                </tr>
                <tr className="bg-slate-100">
                  <td className="border border-slate-800 px-3 py-2 font-black uppercase">MOOE Allotment Released (Opening Balance)</td>
                  <td className="border border-slate-800 px-3 py-2 text-right font-mono font-black">{formatPHP(r.totalReleased)}</td>
                </tr>
                <tr>
                  <td colSpan={2} className="border border-slate-800 px-3 py-1.5 text-[10px] font-black uppercase tracking-wider text-slate-600 bg-white">
                    Less: Expenses (Based on PR, PO &amp; DV)
                  </td>
                </tr>
                {includePrInReport && (
                  <tr>
                    <td className="border border-slate-800 px-3 py-1.5 pl-7">
                      Purchase Requests (PR)
                      <span className="ml-2 text-[10px] text-slate-500">({r.countPR} form{r.countPR === 1 ? '' : 's'})</span>
                    </td>
                    <td className="border border-slate-800 px-3 py-1.5 text-right font-mono text-rose-800">({formatPHP(r.totalPR)})</td>
                  </tr>
                )}
                {includePoInReport && (
                  <tr>
                    <td className="border border-slate-800 px-3 py-1.5 pl-7">
                      Purchase Orders (PO)
                      <span className="ml-2 text-[10px] text-slate-500">({r.countPO} form{r.countPO === 1 ? '' : 's'})</span>
                    </td>
                    <td className="border border-slate-800 px-3 py-1.5 text-right font-mono text-rose-800">({formatPHP(r.totalPO)})</td>
                  </tr>
                )}
                {includeDvInReport && (
                  <tr>
                    <td className="border border-slate-800 px-3 py-1.5 pl-7">
                      Disbursement Vouchers (DV)
                      <span className="ml-2 text-[10px] text-slate-500">({r.countDV} form{r.countDV === 1 ? '' : 's'})</span>
                    </td>
                    <td className="border border-slate-800 px-3 py-1.5 text-right font-mono text-rose-800">({formatPHP(r.totalDV)})</td>
                  </tr>
                )}
                <tr className="bg-slate-50">
                  <td className="border border-slate-800 px-3 py-2 font-black uppercase">
                    Total Expenses (Deducted from MOOE Allotment)
                    <span className="ml-2 text-[10px] font-semibold normal-case text-slate-500">
                      {r.purchasedCount} Purchased • {r.liquidatedCount} Liquidated
                    </span>
                  </td>
                  <td className="border border-slate-800 px-3 py-2 text-right font-mono font-black text-rose-800">({formatPHP(r.totalExpenses)})</td>
                </tr>
                <tr className="bg-slate-200/80">
                  <td className="border border-slate-800 px-3 py-2.5 font-black uppercase">
                    Remaining MOOE Balance
                    <span className="ml-2 text-[10px] font-bold text-slate-600 normal-case">
                      ({r.utilizationPct.toFixed(2)}% of released allotment spent)
                    </span>
                  </td>
                  <td className={`border border-slate-800 px-3 py-2.5 text-right font-mono font-black text-sm ${r.remainingBalance < 0 ? 'text-rose-700' : 'text-slate-900'}`}>
                    {formatPHP(r.remainingBalance)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Section B: Computation by MOOE Allotment / Expense Category */}
          <div className="mb-6 font-sans">
            <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-800 mb-2">
              II. Balance Breakdown by MOOE Allotment / Object of Expenditure
            </h3>
            <table className="w-full border-collapse border border-slate-800 text-[10px]">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-800 px-2 py-1.5 text-left">UACS</th>
                  <th className="border border-slate-800 px-2 py-1.5 text-left">Object of Expenditure / Category</th>
                  <th className="border border-slate-800 px-2 py-1.5 text-right">Allotted</th>
                  <th className="border border-slate-800 px-2 py-1.5 text-right">Released</th>
                  <th className="border border-slate-800 px-2 py-1.5 text-right">PR</th>
                  <th className="border border-slate-800 px-2 py-1.5 text-right">PO</th>
                  <th className="border border-slate-800 px-2 py-1.5 text-right">DV</th>
                  <th className="border border-slate-800 px-2 py-1.5 text-right">Total Expenses</th>
                  <th className="border border-slate-800 px-2 py-1.5 text-right">Remaining Balance</th>
                  <th className="border border-slate-800 px-2 py-1.5 text-right">% Used</th>
                </tr>
              </thead>
              <tbody>
                {r.categories.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="border border-slate-800 px-3 py-4 text-center text-slate-500">
                      No allotment or PR / PO / DV records found for this filter.
                    </td>
                  </tr>
                ) : r.categories.map(row => (
                  <tr key={row.category}>
                    <td className="border border-slate-800 px-2 py-1.5 font-mono">{row.uacs || '—'}</td>
                    <td className="border border-slate-800 px-2 py-1.5 font-semibold">{row.category}</td>
                    <td className="border border-slate-800 px-2 py-1.5 text-right font-mono">{formatPHP(row.allotted)}</td>
                    <td className="border border-slate-800 px-2 py-1.5 text-right font-mono">{formatPHP(row.released)}</td>
                    <td className={`border border-slate-800 px-2 py-1.5 text-right font-mono ${!includePrInReport ? 'text-slate-400 line-through' : ''}`}>
                      {formatPHP(row.prAmount)}
                    </td>
                    <td className={`border border-slate-800 px-2 py-1.5 text-right font-mono ${!includePoInReport ? 'text-slate-400 line-through' : ''}`}>
                      {formatPHP(row.poAmount)}
                    </td>
                    <td className={`border border-slate-800 px-2 py-1.5 text-right font-mono ${!includeDvInReport ? 'text-slate-400 line-through' : ''}`}>
                      {formatPHP(row.dvAmount)}
                    </td>
                    <td className="border border-slate-800 px-2 py-1.5 text-right font-mono font-semibold text-rose-800">{formatPHP(row.totalExpenses)}</td>
                    <td className={`border border-slate-800 px-2 py-1.5 text-right font-mono font-bold ${row.remaining < 0 ? 'text-rose-700' : ''}`}>
                      {formatPHP(row.remaining)}
                    </td>
                    <td className="border border-slate-800 px-2 py-1.5 text-right font-mono">
                      {row.released > 0 ? `${row.utilizationPct.toFixed(1)}%` : '—'}
                    </td>
                  </tr>
                ))}
                {r.categories.length > 0 && (
                  <tr className="bg-slate-100 font-black">
                    <td colSpan={2} className="border border-slate-800 px-2 py-2 text-right uppercase">Total</td>
                    <td className="border border-slate-800 px-2 py-2 text-right font-mono">{formatPHP(r.totalAllotted)}</td>
                    <td className="border border-slate-800 px-2 py-2 text-right font-mono">{formatPHP(r.totalReleased)}</td>
                    <td className={`border border-slate-800 px-2 py-2 text-right font-mono ${!includePrInReport ? 'text-slate-400 line-through' : ''}`}>
                      {formatPHP(r.totalPR)}
                    </td>
                    <td className={`border border-slate-800 px-2 py-2 text-right font-mono ${!includePoInReport ? 'text-slate-400 line-through' : ''}`}>
                      {formatPHP(r.totalPO)}
                    </td>
                    <td className={`border border-slate-800 px-2 py-2 text-right font-mono ${!includeDvInReport ? 'text-slate-400 line-through' : ''}`}>
                      {formatPHP(r.totalDV)}
                    </td>
                    <td className="border border-slate-800 px-2 py-2 text-right font-mono text-rose-800">{formatPHP(r.totalExpenses)}</td>
                    <td className={`border border-slate-800 px-2 py-2 text-right font-mono ${r.remainingBalance < 0 ? 'text-rose-700' : ''}`}>
                      {formatPHP(r.remainingBalance)}
                    </td>
                    <td className="border border-slate-800 px-2 py-2 text-right font-mono">
                      {r.totalReleased > 0 ? `${r.utilizationPct.toFixed(1)}%` : '—'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Section C: Itemized PR, PO & DV Expenses Ledger with Running MOOE Balance */}
          <div className="mb-8 font-sans">
            <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-800 mb-2">
              III. Itemized PR, PO &amp; DV Expenses (Less from MOOE Allotment) &amp; Running Balance
            </h3>
            <table className="w-full border-collapse border border-slate-800 text-[10px]">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-800 px-1.5 py-1.5 text-center">#</th>
                  <th className="border border-slate-800 px-1.5 py-1.5 text-left">Date</th>
                  <th className="border border-slate-800 px-1.5 py-1.5 text-left">Ref. / Type</th>
                  <th className="border border-slate-800 px-1.5 py-1.5 text-left">OR / Inv.</th>
                  <th className="border border-slate-800 px-1.5 py-1.5 text-left">Payee / Description</th>
                  <th className="border border-slate-800 px-1.5 py-1.5 text-left">Category</th>
                  <th className="border border-slate-800 px-1.5 py-1.5 text-center">Fulfillment</th>
                  <th className="border border-slate-800 px-1.5 py-1.5 text-center">Status</th>
                  <th className="border border-slate-800 px-1.5 py-1.5 text-right">Less: Expense</th>
                  <th className="border border-slate-800 px-1.5 py-1.5 text-right">Running Balance</th>
                </tr>
              </thead>
              <tbody>
                <tr className="bg-slate-50 font-bold">
                  <td colSpan={8} className="border border-slate-800 px-2 py-1.5 uppercase">
                    Opening MOOE Released Allotment ({fyLabel} • {fundLabel})
                  </td>
                  <td className="border border-slate-800 px-1.5 py-1.5 text-right font-mono">—</td>
                  <td className="border border-slate-800 px-1.5 py-1.5 text-right font-mono">{formatPHP(r.totalReleased)}</td>
                </tr>
                {r.ledger.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="border border-slate-800 px-3 py-4 text-center text-slate-500">
                      No PR, PO, or DV entries match the selected filters.
                    </td>
                  </tr>
                ) : r.ledger.map((item, idx) => (
                  <tr key={item.id}>
                    <td className="border border-slate-800 px-1.5 py-1 text-center">{idx + 1}</td>
                    <td className="border border-slate-800 px-1.5 py-1 whitespace-nowrap">{item.date || '—'}</td>
                    <td className="border border-slate-800 px-1.5 py-1 whitespace-nowrap">
                      <span className="font-mono font-bold">{item.refNo}</span>
                      <span className="ml-1 text-[9px] text-slate-600">({item.formType})</span>
                    </td>
                    <td className="border border-slate-800 px-1.5 py-1 whitespace-nowrap font-mono">
                      {item.orNo ? (
                        <div>
                          <span>{item.orNo}</span>
                          {item.orDate && <span className="block text-[8px] text-slate-500">{item.orDate}</span>}
                        </div>
                      ) : !item.isLiquidated && (item.formType === 'PR' || item.formType === 'PO') ? (
                        <span className="text-[9px] font-sans italic text-slate-400">Pending OR</span>
                      ) : '—'}
                    </td>
                    <td className="border border-slate-800 px-1.5 py-1">
                      {item.payee && <span className="font-bold">{item.payee} — </span>}
                      <span>{item.description}</span>
                    </td>
                    <td className="border border-slate-800 px-1.5 py-1">
                      {item.category}
                      {item.uacs ? <span className="text-[9px] text-slate-500 block font-mono">{item.uacs}</span> : null}
                    </td>
                    <td className="border border-slate-800 px-1.5 py-1 text-center text-[8px] font-bold uppercase whitespace-nowrap">
                      {item.isPurchased || item.isLiquidated ? (
                        <div className="flex flex-col items-center gap-0.5">
                          {item.isPurchased && <span className="text-sky-800">Purchased</span>}
                          {item.isLiquidated && <span className="text-emerald-800">Liquidated</span>}
                        </div>
                      ) : '—'}
                    </td>
                    <td className="border border-slate-800 px-1.5 py-1 text-center text-[9px] font-bold uppercase">{item.status}</td>
                    <td className="border border-slate-800 px-1.5 py-1 text-right font-mono text-rose-800 whitespace-nowrap">({formatPHP(item.amount)})</td>
                    <td className={`border border-slate-800 px-1.5 py-1 text-right font-mono font-semibold whitespace-nowrap ${item.runningBalance < 0 ? 'text-rose-700' : ''}`}>
                      {formatPHP(item.runningBalance)}
                    </td>
                  </tr>
                ))}
                <tr className="bg-slate-100 font-black">
                  <td colSpan={8} className="border border-slate-800 px-2 py-2 text-right uppercase">
                    Total Expenses Deducted &amp; Ending Remaining Balance
                  </td>
                  <td className="border border-slate-800 px-1.5 py-2 text-right font-mono text-rose-800 whitespace-nowrap">({formatPHP(r.totalExpenses)})</td>
                  <td className={`border border-slate-800 px-1.5 py-2 text-right font-mono whitespace-nowrap ${r.remainingBalance < 0 ? 'text-rose-700' : ''}`}>
                    {formatPHP(r.remainingBalance)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Section D: Signatories */}
          <div className="grid grid-cols-3 gap-6 mt-10 pt-4 text-center font-sans text-xs break-inside-avoid">
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-500 mb-8">Prepared By:</p>
              <div className="border-b border-slate-900 font-bold uppercase pb-0.5">{userProfile?.displayName || '_______________________'}</div>
              <p className="text-[10px] mt-1">{userProfile?.adminDesignation || 'Disbursing Officer / ADAS'}</p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-500 mb-8">Certified Correct:</p>
              <div className="border-b border-slate-900 font-bold uppercase pb-0.5">{headOfSchool || '_______________________'}</div>
              <p className="text-[10px] mt-1">School Head / Principal</p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-500 mb-8">Reviewed / Noted By:</p>
              <div className="print:hidden space-y-1">
                <input
                  type="text"
                  value={reviewedByName}
                  onChange={e => handleReviewedByChange('name', e.target.value)}
                  placeholder="Enter full name..."
                  aria-label="Reviewed / Noted By Name"
                  className="w-full text-center font-bold uppercase text-xs pb-0.5 bg-indigo-50/40 border-b border-slate-900 focus:border-indigo-600 focus:bg-indigo-50/70 outline-none placeholder:normal-case placeholder:font-normal placeholder:text-slate-400"
                />
                <input
                  type="text"
                  value={reviewedByDesignation}
                  onChange={e => handleReviewedByChange('designation', e.target.value)}
                  placeholder="Enter designation / title..."
                  aria-label="Reviewed / Noted By Designation"
                  className="w-full text-center text-[10px] py-0.5 bg-transparent border-b border-dashed border-slate-300 focus:border-indigo-600 outline-none text-slate-700"
                />
              </div>
              <div className="hidden print:block">
                <div className="border-b border-slate-900 font-bold uppercase pb-0.5 min-h-[18px]">
                  {reviewedByName.trim() || '\u00A0'}
                </div>
                <p className="text-[10px] mt-1">{reviewedByDesignation.trim() || 'Division Accountant / Auditor'}</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Printable Official Form Mode
  if (printingForm) {
    const f = printingForm;
    const meta = FORM_TYPE_META[f.formType];
    return (
      <div className="min-h-screen bg-slate-100 dark:bg-slate-950 p-4 md:p-8 print:bg-white print:p-0">
        <div className="max-w-4xl mx-auto mb-4 flex items-center justify-between gap-3 print:hidden">
          <button
            onClick={() => setPrintingForm(null)}
            className="inline-flex h-9 items-center gap-2 px-3.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft size={15} /> Back to Forms
          </button>
          <button
            onClick={() => window.print()}
            className="inline-flex h-9 items-center gap-2 px-3.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Printer size={15} /> Print Official Form
          </button>
        </div>

        {f.formType === 'PR' && (
          <div className="max-w-4xl mx-auto mb-4 bg-white dark:bg-slate-900 border border-indigo-200/80 dark:border-indigo-900/60 rounded-xl p-4 print:hidden">
            <div className="flex flex-col md:flex-row md:items-end gap-3">
              <div className="flex-1">
                <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 block mb-1">
                  Certified Correct (ADAS Name)
                  <span className="ml-2 text-[11px] font-normal text-slate-400 dark:text-slate-500">
                    {defaultAdasName
                      ? 'Auto-filled from ADAS role'
                      : 'No ADAS user found — enter manually'}
                  </span>
                </label>
                <input
                  type="text"
                  list="pr-adas-print-options"
                  value={prPrintCertifiedName}
                  onChange={e => setPrPrintCertifiedName(e.target.value)}
                  placeholder="Enter ADAS name manually..."
                  className="w-full h-9 px-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-medium text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-indigo-500"
                />
                {adasUsers.length > 0 && (
                  <datalist id="pr-adas-print-options">
                    {adasUsers.map(u => (
                      <option key={u.uid} value={u.displayName || u.email || ''} />
                    ))}
                  </datalist>
                )}
              </div>
              <div className="w-full md:w-64">
                <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 block mb-1">Designation</label>
                <input
                  type="text"
                  value={prPrintCertifiedDesig}
                  onChange={e => setPrPrintCertifiedDesig(e.target.value)}
                  placeholder="Administrative Assistant (ADAS)"
                  className="w-full h-9 px-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
          </div>
        )}

        <div className="max-w-4xl mx-auto bg-white border border-slate-300 p-8 md:p-10 shadow-sm print:shadow-none print:border-0 print:p-4 text-slate-900 font-serif">
          <div className="text-right text-[10px] font-sans font-bold uppercase tracking-widest text-slate-500 mb-2">
            {meta.appendix} • GAM for NGAs
          </div>
          <div className="text-center border-b-2 border-slate-900 pb-4 mb-5">
            <p className="text-[11px] tracking-wide">Republic of the Philippines</p>
            <p className="text-sm font-bold uppercase tracking-wider">Department of Education</p>
            {(region || division) && (
              <p className="text-[11px]">{[region, division].filter(Boolean).join(' • ')}</p>
            )}
            <p className="text-sm font-bold uppercase mt-0.5">{schoolName || `School ID: ${effectiveSchoolId}`}</p>
            <h2 className="text-lg font-black uppercase tracking-widest mt-3">{meta.label}</h2>
          </div>

          <div className="grid grid-cols-2 gap-x-8 gap-y-1.5 text-xs font-sans mb-5">
            <div><span className="font-bold">Fund Cluster / Source:</span> {f.fundSource}</div>
            <div><span className="font-bold">Serial / {meta.short} No.:</span> <span className="font-mono font-bold">{f.referenceNo}</span></div>
            <div><span className="font-bold">Responsibility Center:</span> {f.responsibilityCenter || schoolName || effectiveSchoolId}</div>
            <div><span className="font-bold">Date:</span> {f.date} {f.period ? `(${f.period})` : ''}</div>
            {f.payee && <div><span className="font-bold">Payee / Claimant:</span> {f.payee}</div>}
            {(f.formType === 'PR' || f.formType === 'RIS') && (f.requestedByName || f.createdByName) && (
              <div><span className="font-bold">Requested By:</span> {f.requestedByName || f.createdByName}{f.requestedByUnit ? ` — ${f.requestedByUnit}` : ''}</div>
            )}
            {f.tin && <div><span className="font-bold">TIN / Employee No.:</span> {f.tin}</div>}
            {f.modeOfPayment && f.formType === 'DV' && <div><span className="font-bold">Mode of Payment:</span> {f.modeOfPayment}</div>}
            {f.linkedRefNo && <div><span className="font-bold">Ref. Document No.:</span> {f.linkedRefNo}</div>}
            {['PO', 'PR', 'DV'].includes(f.formType) && (f.isPurchased || f.isLiquidated) && (
              <div className="col-span-2 flex flex-wrap gap-2 mt-1">
                {f.isPurchased && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-50 border border-sky-300 text-sky-800 text-[10px] font-bold uppercase">
                    Purchased {f.purchasedAt ? `(${new Date(f.purchasedAt).toLocaleDateString()})` : ''}
                  </span>
                )}
                {f.isLiquidated && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-300 text-emerald-800 text-[10px] font-bold uppercase">
                    Liquidated {f.liquidationOrNo ? `— OR #: ${f.liquidationOrNo}` : ''}{f.liquidationOrDate ? ` (${f.liquidationOrDate})` : f.liquidatedAt ? ` (${new Date(f.liquidatedAt).toLocaleDateString()})` : ''}
                  </span>
                )}
              </div>
            )}
            <div className="col-span-2 mt-1"><span className="font-bold">Purpose / Particulars:</span> {f.purpose || '—'}</div>
          </div>

          <table className="w-full border-collapse border border-slate-800 text-[11px] font-sans mb-5">
            <thead>
              <tr className="bg-slate-100">
                <th className="border border-slate-800 px-2 py-1.5 text-left">#</th>
                <th className="border border-slate-800 px-2 py-1.5 text-left">{f.formType === 'PR' || f.formType === 'PO' || f.formType === 'IAR' ? 'Unit' : 'Date / OR No.'}</th>
                <th className="border border-slate-800 px-2 py-1.5 text-left">Description / Particulars</th>
                <th className="border border-slate-800 px-2 py-1.5 text-left">UACS / Category</th>
                {f.formType === 'AOQ' ? (
                  <>
                    <th className="border border-slate-800 px-2 py-1.5 text-right">{f.supplier1Name || 'Supplier 1'}</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-right">{f.supplier2Name || 'Supplier 2'}</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-right">{f.supplier3Name || 'Supplier 3'}</th>
                  </>
                ) : (
                  <>
                    <th className="border border-slate-800 px-2 py-1.5 text-right">Qty</th>
                    <th className="border border-slate-800 px-2 py-1.5 text-right">Amount</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {(f.items || []).map((it, i) => (
                <tr key={it.id || i}>
                  <td className="border border-slate-800 px-2 py-1.5">{i + 1}</td>
                  <td className="border border-slate-800 px-2 py-1.5 whitespace-nowrap">
                    {f.formType === 'PR' || f.formType === 'PO' || f.formType === 'IAR' ? (it.unit || 'pc') : [it.date, it.orNo].filter(Boolean).join(' / ') || '—'}
                  </td>
                  <td className="border border-slate-800 px-2 py-1.5">
                    <div className="font-semibold">{it.description || '—'}</div>
                    {it.supplierOrPayee && <div className="text-[10px] text-slate-600">{it.supplierOrPayee}</div>}
                  </td>
                  <td className="border border-slate-800 px-2 py-1.5 text-[10px]">
                    {it.category}{it.uacsCode ? ` (${it.uacsCode})` : ''}
                  </td>
                  {f.formType === 'AOQ' ? (
                    <>
                      <td className="border border-slate-800 px-2 py-1.5 text-right font-mono">{formatPHP(it.quote1)}</td>
                      <td className="border border-slate-800 px-2 py-1.5 text-right font-mono">{formatPHP(it.quote2)}</td>
                      <td className="border border-slate-800 px-2 py-1.5 text-right font-mono">{formatPHP(it.quote3)}</td>
                    </>
                  ) : (
                    <>
                      <td className="border border-slate-800 px-2 py-1.5 text-right">{it.quantity || 1}</td>
                      <td className="border border-slate-800 px-2 py-1.5 text-right font-mono">{formatPHP(it.amount)}</td>
                    </>
                  )}
                </tr>
              ))}
              <tr className="font-bold bg-slate-50">
                <td colSpan={f.formType === 'AOQ' ? 4 : 5} className="border border-slate-800 px-2 py-2 text-right uppercase">Total Amount</td>
                <td colSpan={f.formType === 'AOQ' ? 3 : 1} className="border border-slate-800 px-2 py-2 text-right font-mono">{formatPHP(f.totalAmount)}</td>
              </tr>
              {f.formType === 'LR' && (
                <>
                  <tr>
                    <td colSpan={5} className="border border-slate-800 px-2 py-1.5 text-right">Amount of Cash Advance</td>
                    <td className="border border-slate-800 px-2 py-1.5 text-right font-mono">{formatPHP(f.cashAdvanceAmount)}</td>
                  </tr>
                  <tr>
                    <td colSpan={5} className="border border-slate-800 px-2 py-1.5 text-right">Amount Refunded (Excess Cash)</td>
                    <td className="border border-slate-800 px-2 py-1.5 text-right font-mono">{formatPHP(f.amountRefunded)}</td>
                  </tr>
                  <tr>
                    <td colSpan={5} className="border border-slate-800 px-2 py-1.5 text-right">Amount to be Reimbursed</td>
                    <td className="border border-slate-800 px-2 py-1.5 text-right font-mono">{formatPHP(f.amountReimbursed)}</td>
                  </tr>
                </>
              )}
              {f.formType === 'DV' && (
                <>
                  <tr>
                    <td colSpan={5} className="border border-slate-800 px-2 py-1.5 text-right">Less: Withholding Tax / Deductions</td>
                    <td className="border border-slate-800 px-2 py-1.5 text-right font-mono">{formatPHP(Number(f.withholdingTax || 0) + Number(f.deductions || 0))}</td>
                  </tr>
                  <tr className="font-bold">
                    <td colSpan={5} className="border border-slate-800 px-2 py-1.5 text-right uppercase">Net Amount Paid</td>
                    <td className="border border-slate-800 px-2 py-1.5 text-right font-mono">{formatPHP(f.netAmount ?? f.totalAmount)}</td>
                  </tr>
                </>
              )}
            </tbody>
          </table>

          {f.formType === 'AOQ' && f.awardedSupplier && (
            <p className="text-xs font-sans mb-5"><strong>Awarded / Lowest Calculated &amp; Responsive Supplier:</strong> {f.awardedSupplier}</p>
          )}
          {f.formType === 'IAR' && f.inspectionResult && (
            <p className="text-xs font-sans mb-5"><strong>Inspection &amp; Acceptance Status:</strong> {f.inspectionResult}</p>
          )}

          <div className="grid grid-cols-3 gap-6 mt-10 pt-4 text-center font-sans text-xs">
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-500 mb-8">Prepared / Claimed By:</p>
              <div className="border-b border-slate-900 font-bold uppercase pb-0.5">{f.preparedByName || '_______________________'}</div>
              <p className="text-[10px] mt-1">{f.preparedByDesignation || 'Disbursing Officer / ADAS'}</p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-500 mb-8">Certified Correct:</p>
              <div className="border-b border-slate-900 font-bold uppercase pb-0.5">
                {f.formType === 'PR'
                  ? (prPrintCertifiedName.trim() || '_______________________')
                  : (f.certifiedByName || headOfSchool || '_______________________')}
              </div>
              <p className="text-[10px] mt-1">
                {f.formType === 'PR'
                  ? (prPrintCertifiedDesig.trim() || 'Administrative Assistant (ADAS)')
                  : (f.certifiedByDesignation || 'School Head / Principal')}
              </p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-500 mb-8">Approved / Received By:</p>
              <div className="border-b border-slate-900 font-bold uppercase pb-0.5">{f.approvedByName || headOfSchool || '_______________________'}</div>
              <p className="text-[10px] mt-1">{f.approvedByDesignation || 'Approving Authority / Auditor'}</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full min-h-screen bg-slate-50 text-slate-800 dark:bg-slate-950 dark:text-slate-100 font-sans pb-16">
      {/* Unified Flat Workspace Header */}
      <header className="w-full shrink-0 border-b border-slate-200/90 bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900 sm:px-8 lg:px-10 print:hidden">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                title="Back"
                aria-label="Back"
              >
                <ArrowLeft size={16} />
              </button>
            )}
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-indigo-200/80 bg-indigo-50 text-indigo-600 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-400">
              <Landmark size={18} />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                {isTeacherOnly ? 'Procurement Requests' : 'Finance & Liquidation'}
              </p>
              <h1 className="truncate text-lg font-semibold leading-tight tracking-tight text-slate-900 dark:text-white sm:text-xl">
                {isTeacherOnly ? 'My Purchase Requests (PR)' : 'DepEd MOOE & Financial Forms'}
              </h1>
              <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                {isTeacherOnly
                  ? `Submit & track Purchase Requests for AO / ADAS / PO approval · SY ${activeSchoolYear}`
                  : `Liquidation Reports, Disbursement Vouchers, Procurement & Budgets · SY ${activeSchoolYear}`}
              </p>
            </div>
          </div>

          {!isTeacherOnly && (
            <div className="inline-flex items-center gap-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 p-0.5 w-full lg:w-auto overflow-x-auto shrink-0">
              {[
                { id: 'overview', label: 'Overview', icon: Coins, badge: 0 },
                { id: 'approvals', label: 'Approvals', icon: ClipboardCheck, badge: kpis.pendingReview },
                { id: 'liquidation', label: 'Liquidation (LR)', icon: Receipt, badge: 0 },
                { id: 'forms', label: 'Other Forms', icon: FileText, badge: 0 },
                { id: 'mrd', label: 'MRD / FAR 4', icon: Layers, badge: 0 },
                ...(canManageAssignments ? [{ id: 'assignments', label: 'Assigned Users', icon: Users, badge: 0 }] : []),
                { id: 'audit', label: 'Audit Log', icon: History, badge: pendingAuditClearRequests.length }
              ].map(item => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    onClick={() => setTab(item.id as any)}
                    className={`h-8 px-3 text-xs font-semibold rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                      tab === item.id
                        ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-400 border border-slate-200/80 dark:border-slate-700'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 border border-transparent'
                    }`}
                  >
                    <Icon size={13} />
                    {item.label}
                    {item.badge > 0 && (
                      <span className="ml-0.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded bg-amber-500 text-white text-[10px] font-semibold leading-none tabular-nums">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </header>

      {/* Toast Notification */}
      {toast && (
        <div className={`fixed bottom-6 right-6 z-[200] px-4 py-3 rounded-lg text-xs font-semibold flex items-center gap-2 border ${
          toast.type === 'success' ? 'bg-emerald-600 text-white border-emerald-500' : 'bg-rose-600 text-white border-rose-500'
        }`}>
          {toast.type === 'success' ? <CheckCircle size={15} /> : <AlertCircle size={15} />}
          <span>{toast.text}</span>
        </div>
      )}

      <div className="px-5 sm:px-8 lg:px-10 py-6 space-y-5">
        {/* Filter Strip */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={selectedFiscalYear}
              onChange={e => setSelectedFiscalYear(e.target.value)}
              className="h-9 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="ALL">All Fiscal Years</option>
              {[2024, 2025, 2026, 2027, 2028].map(y => (
                <option key={y} value={String(y)}>FY {y}</option>
              ))}
            </select>
            <select
              value={selectedFundFilter}
              onChange={e => setSelectedFundFilter(e.target.value)}
              className="h-9 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="ALL">All Fund Sources</option>
              {DEPED_FUND_SOURCES.map(fs => (
                <option key={fs} value={fs}>{fs}</option>
              ))}
            </select>
            {!canEdit && !isTeacherOnly && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                <Eye size={13} /> Read-only access
              </span>
            )}
            {isTeacherOnly && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 dark:text-indigo-400">
                <Send size={13} /> Reviewed by AO / ADAS / PO
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!isTeacherOnly && (
              <button
                type="button"
                onClick={() => setShowConsolidatedPrint(true)}
                className="inline-flex h-9 items-center gap-1.5 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                <Printer size={14} /> Print Liquidation Report
              </button>
            )}
            {canEdit && (
              <button
                onClick={() => {
                  setEditingAllotment(null);
                  setAllotmentForm({
                    fiscalYear: selectedFiscalYear === 'ALL' ? String(new Date().getFullYear()) : selectedFiscalYear,
                    month: 'Annual',
                    fundSource: 'MOOE - Regular',
                    category: 'Office Supplies Expenses',
                    uacsCode: '5020301000',
                    allottedAmount: '',
                    releasedAmount: '',
                    referenceNo: '',
                    remarks: ''
                  });
                  setShowAllotmentModal(true);
                }}
                className="inline-flex h-9 items-center gap-1.5 px-3.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                <Wallet size={14} className="text-emerald-600 dark:text-emerald-400" /> Add MOOE Allotment
              </button>
            )}
            {(canEdit || isTeacherOnly) && (
              <button
                onClick={() => openNewForm(isTeacherOnly ? selectedFormTypeTab : (tab === 'forms' ? selectedFormTypeTab : 'LR'))}
                className="inline-flex h-9 items-center gap-1.5 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus size={14} /> New {isTeacherOnly
                  ? FORM_TYPE_META[selectedFormTypeTab].label
                  : (tab === 'forms' ? FORM_TYPE_META[selectedFormTypeTab].short : 'Liquidation Report')}
              </button>
            )}
          </div>
        </div>

        {/* ================= OVERVIEW TAB ================= */}
        {tab === 'overview' && (
          <div className="space-y-5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl overflow-hidden grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/90 dark:divide-slate-800">
              <div className="p-4">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total MOOE Allotment</p>
                <p className="text-lg font-semibold text-slate-900 dark:text-white mt-1 font-mono tabular-nums">{formatPHP(kpis.totalAllotted)}</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">Released: {formatPHP(kpis.totalReleased)}</p>
              </div>
              <div className="p-4">
                <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">Total Liquidated (LR)</p>
                <p className="text-lg font-semibold text-emerald-700 dark:text-emerald-400 mt-1 font-mono tabular-nums">{formatPHP(kpis.totalLiquidated)}</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">Approved: {formatPHP(kpis.totalApprovedLiquidated)}</p>
              </div>
              <div className="p-4">
                <p className="text-xs font-medium text-indigo-700 dark:text-indigo-400">Total Disbursed (DV)</p>
                <p className="text-lg font-semibold text-indigo-700 dark:text-indigo-400 mt-1 font-mono tabular-nums">{formatPHP(kpis.totalDisbursed)}</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">Cash Advances: {formatPHP(kpis.totalCashAdvance)}</p>
              </div>
              <div className="p-4">
                <p className="text-xs font-medium text-amber-700 dark:text-amber-400">Remaining Balance</p>
                <p className="text-lg font-semibold text-amber-700 dark:text-amber-400 mt-1 font-mono tabular-nums">{formatPHP(kpis.remainingBalance)}</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">Liquidation Rate: {kpis.liquidationRate.toFixed(1)}%</p>
              </div>
              <button
                type="button"
                onClick={() => setTab('approvals')}
                className="p-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 transition cursor-pointer"
              >
                <p className="text-xs font-medium text-amber-700 dark:text-amber-400">Pending Approval</p>
                <p className="text-lg font-semibold text-slate-900 dark:text-white mt-1 tabular-nums">{kpis.pendingReview}</p>
                <p className="text-[11px] text-indigo-600 dark:text-indigo-400 font-semibold mt-0.5">Open Approvals →</p>
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Utilization Chart */}
              <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-5">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Monthly Fund Utilization</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Released allotment vs. Liquidated (LR) &amp; Disbursed (DV)</p>
                  </div>
                </div>
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={monthlyChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#cbd5e1" opacity={0.4} />
                      <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                      <Tooltip formatter={(v: any) => formatPHP(Number(v))} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="released" name="Released" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="liquidated" name="Liquidated (LR)" fill="#10b981" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="disbursed" name="Disbursed (DV)" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Quick Create DepEd Forms */}
              <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col">
                <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Official DepEd Financial Forms</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Quick-open any standard school financial or procurement form</p>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(Object.keys(FORM_TYPE_META) as DepEdFinancialFormType[]).map(code => {
                    const m = FORM_TYPE_META[code];
                    const count = filteredForms.filter(f => f.formType === code).length;
                    return (
                      <div key={code} className="flex items-center justify-between gap-2 px-5 py-2.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border shrink-0 ${m.color}`}>{m.short}</span>
                            <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">{m.label}</span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5 tabular-nums">{m.appendix} · {count} record(s)</p>
                        </div>
                        <button
                          onClick={() => {
                            if (canEdit) {
                              openNewForm(code);
                            } else if (code === 'LR') {
                              setTab('liquidation');
                            } else {
                              setSelectedFormTypeTab(code);
                              setTab('forms');
                            }
                          }}
                          className="h-7 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-indigo-600 hover:border-indigo-600 hover:text-white text-[11px] font-semibold text-slate-700 dark:text-slate-200 transition cursor-pointer shrink-0 whitespace-nowrap"
                        >
                          {canEdit ? '+ New' : 'View'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Allotments Table */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">MOOE &amp; School Fund Allotments</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Tracked budgets by object of expenditure / UACS</p>
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{filteredAllotments.length} record(s)</span>
              </div>
              {filteredAllotments.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  No budget allotments recorded yet for the selected filters.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50/80 dark:bg-slate-800/60 border-b border-slate-200/90 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                        <th className="px-4 py-3 whitespace-nowrap">Period</th>
                        <th className="px-4 py-3 whitespace-nowrap">Fund Source</th>
                        <th className="px-4 py-3">Category / UACS</th>
                        <th className="px-4 py-3 whitespace-nowrap">Sub-ARO / Ref</th>
                        <th className="px-4 py-3 text-right whitespace-nowrap">Allotted</th>
                        <th className="px-4 py-3 text-right whitespace-nowrap">Released</th>
                        {canEdit && <th className="px-4 py-3 text-right whitespace-nowrap">Actions</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredAllotments.map((a, aIdx) => (
                        <tr key={`allot-${a.id}-${aIdx}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="px-4 py-3 font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap tabular-nums">{a.month} {a.fiscalYear}</td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300 font-medium whitespace-nowrap">{a.fundSource}</td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-800 dark:text-slate-100">{a.category}</div>
                            {a.uacsCode && <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">UACS: {a.uacsCode}</div>}
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-300 tabular-nums">{a.referenceNo || '—'}</td>
                          <td className="px-4 py-3 text-right font-mono font-semibold text-slate-800 dark:text-slate-100 tabular-nums">{formatPHP(a.allottedAmount)}</td>
                          <td className="px-4 py-3 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">{formatPHP(a.releasedAmount)}</td>
                          {canEdit && (
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              <button
                                onClick={() => {
                                  setEditingAllotment(a);
                                  setAllotmentForm({
                                    fiscalYear: a.fiscalYear,
                                    month: a.month,
                                    fundSource: a.fundSource,
                                    category: a.category,
                                    uacsCode: a.uacsCode || '',
                                    allottedAmount: String(a.allottedAmount),
                                    releasedAmount: String(a.releasedAmount),
                                    referenceNo: a.referenceNo || '',
                                    remarks: a.remarks || ''
                                  });
                                  setShowAllotmentModal(true);
                                }}
                                className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 rounded-lg cursor-pointer"
                              >
                                <Edit2 size={14} />
                              </button>
                              {canApprove && (
                                <button onClick={() => handleDeleteAllotment(a)} className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg cursor-pointer">
                                  <Trash2 size={14} />
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================= LIQUIDATION REPORT TAB ================= */}
        {tab === 'liquidation' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">DepEd Liquidation Reports (Appendix 44)</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">Liquidate MOOE, SBFP, SEF, and school cash advances with itemized receipts and printable official format.</p>
              </div>
              <div className="relative w-full sm:w-64">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Search LR no., payee, purpose..."
                  className="w-full h-9 pl-9 pr-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
            {renderFormTable(filteredForms.filter(f => f.formType === 'LR'), 'No Liquidation Reports encoded yet.')}
          </div>
        )}

        {/* ================= OTHER DEPED FORMS TAB ================= */}
        {tab === 'forms' && (
          <div className="space-y-4">
            <div className="inline-flex flex-wrap items-center gap-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 p-0.5">
              {((isTeacherOnly ? ['PR', 'RIS'] : ['DV', 'PR', 'AOQ', 'PO', 'IAR', 'RIS', 'RER', 'CDR']) as DepEdFinancialFormType[]).map(code => {
                const m = FORM_TYPE_META[code];
                const cnt = filteredForms.filter(f => f.formType === code).length;
                return (
                  <button
                    key={code}
                    onClick={() => setSelectedFormTypeTab(code)}
                    className={`h-8 px-3 rounded-md text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                      selectedFormTypeTab === code
                        ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-400 border border-slate-200/80 dark:border-slate-700'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 border border-transparent'
                    }`}
                  >
                    <span>{m.short} — {m.label}</span>
                    <span className={`text-[11px] tabular-nums ${selectedFormTypeTab === code ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400 dark:text-slate-500'}`}>
                      {cnt}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  {FORM_TYPE_META[selectedFormTypeTab].label} ({FORM_TYPE_META[selectedFormTypeTab].appendix})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">{FORM_TYPE_META[selectedFormTypeTab].desc}</p>
              </div>
              <div className="relative w-full sm:w-64">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Search reference, payee..."
                  className="w-full h-9 pl-9 pr-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
            {canView && (selectedFormTypeTab === 'PR' || selectedFormTypeTab === 'PO') && (
              <PurchaseItemConsolidation
                key={selectedFormTypeTab}
                forms={filteredForms}
                schoolId={effectiveSchoolId}
                defaultSourceScope={selectedFormTypeTab === 'PO' ? 'PO' : 'PR'}
                title={`Consolidated ${selectedFormTypeTab === 'PO' ? 'PO' : 'Purchase Request'} Items (Auto-Count by Item & pc)`}
                subtitle="Automatically counts pcs/units for identical purchase items across forms. Click any row to inspect each requester's breakdown."
                onOpenForm={f => setPrintingForm(f)}
              />
            )}
            {renderFormTable(
              filteredForms.filter(f => f.formType === selectedFormTypeTab),
              `No ${FORM_TYPE_META[selectedFormTypeTab].label} records yet.`
            )}
          </div>
        )}

        {/* ================= MRD / FAR NO. 4 SUMMARY TAB ================= */}
        {tab === 'mrd' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">Monthly Report of Disbursements (FAR No. 4 Summary)</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">Auto-consolidated totals by UACS object of expenditure across allotments, DVs, RERs, and Liquidation Reports.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowConsolidatedPrint(true)}
                  className="inline-flex h-9 items-center gap-1.5 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Printer size={14} /> Print Full Report
                </button>
                <button
                  onClick={handleExportMRDExcel}
                  className="inline-flex h-9 items-center gap-1.5 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Download size={14} /> Export Excel
                </button>
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50/80 dark:bg-slate-800/60 border-b border-slate-200/90 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                      <th className="px-4 py-3 whitespace-nowrap">UACS Code</th>
                      <th className="px-4 py-3">Object of Expenditure</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">Allotted / Released</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">Disbursed (DV)</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">Liquidated (LR/RER)</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {categorySummary.length === 0 ? (
                      <tr><td colSpan={6} className="p-8 text-center text-slate-500 dark:text-slate-400">No financial records yet to summarize.</td></tr>
                    ) : categorySummary.map((row, rIdx) => (
                      <tr key={`mrd-${row.category}-${rIdx}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3 font-mono text-slate-500 dark:text-slate-400 tabular-nums">{row.uacs || '—'}</td>
                        <td className="px-4 py-3 font-semibold text-slate-800 dark:text-slate-100">{row.category}</td>
                        <td className="px-4 py-3 text-right font-mono text-slate-800 dark:text-slate-200 tabular-nums">{formatPHP(row.allotted)}</td>
                        <td className="px-4 py-3 text-right font-mono text-indigo-700 dark:text-indigo-400 tabular-nums">{formatPHP(row.disbursed)}</td>
                        <td className="px-4 py-3 text-right font-mono text-emerald-700 dark:text-emerald-400 font-semibold tabular-nums">{formatPHP(row.liquidated)}</td>
                        <td className="px-4 py-3 text-right font-mono font-semibold text-amber-700 dark:text-amber-400 tabular-nums">{formatPHP(Math.max(0, row.allotted - row.liquidated))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ================= APPROVALS TAB ================= */}
        {tab === 'approvals' && (
          <div className="space-y-5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <ClipboardCheck size={18} />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">MOOE &amp; Procurement Approvals</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {canApprove
                      ? 'Review, approve, or return submitted Purchase Requests (PR), RIS, Liquidation Reports, Disbursement Vouchers, and procurement forms.'
                      : canApproveTeacherPR
                        ? 'Review, approve, or return teacher Purchase Requests (PR) and RIS requests. Other financial forms require School Head or Admin approval.'
                        : 'Track the approval status of submitted forms. Only the School Head, System Admin, or Admin can approve or return forms.'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {kpis.pendingPrReview > 0 && (
                  <button
                    type="button"
                    onClick={() => { setApprovalStatusFilter('pending'); setApprovalTypeFilter('PR'); }}
                    className="inline-flex h-8 items-center gap-1.5 px-3 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    <Send size={13} /> {kpis.pendingPrReview} Pending PR / RIS
                  </button>
                )}
                {!canApprove && (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 shrink-0">
                    <Shield size={13} /> {canApproveTeacherPR ? 'PR / RIS Approver: AO / ADAS / PO' : 'Approver: School Head / Admin'}
                  </span>
                )}
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl overflow-hidden grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/90 dark:divide-slate-800">
              <div className="p-4">
                <p className="text-xs font-medium text-amber-700 dark:text-amber-400">Pending Approval</p>
                <p className="text-2xl font-semibold text-slate-900 dark:text-white mt-1 tabular-nums">{kpis.pendingReview}</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Awaiting review</p>
              </div>
              <div className="p-4">
                <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">Approved</p>
                <p className="text-2xl font-semibold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">{kpis.approvedCount}</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Cleared records</p>
              </div>
              <div className="p-4">
                <p className="text-xs font-medium text-rose-700 dark:text-rose-400">Returned</p>
                <p className="text-2xl font-semibold text-rose-700 dark:text-rose-400 mt-1 tabular-nums">{kpis.returnedCount}</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Needs revision</p>
              </div>
              <div className="p-4">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Pending Value</p>
                <p className="text-xl font-semibold text-slate-900 dark:text-white mt-1 font-mono tabular-nums">{formatPHP(kpis.pendingAmount)}</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">Across {kpis.pendingReview} form(s)</p>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="inline-flex flex-wrap items-center gap-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 p-0.5 rounded-lg">
                  {[
                    { id: 'pending' as const, label: 'Pending Approval', count: kpis.pendingReview },
                    { id: 'Approved' as const, label: 'Approved', count: kpis.approvedCount },
                    { id: 'Returned' as const, label: 'Returned', count: kpis.returnedCount },
                    { id: 'all' as const, label: 'All Forms', count: kpis.totalForms }
                  ].map(item => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setApprovalStatusFilter(item.id)}
                      className={`h-8 px-3 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                        approvalStatusFilter === item.id
                          ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-400 border border-slate-200/80 dark:border-slate-700'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 border border-transparent'
                      }`}
                    >
                      {item.label} <span className="ml-1 text-[11px] opacity-75 tabular-nums">({item.count})</span>
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={approvalTypeFilter}
                    onChange={e => setApprovalTypeFilter(e.target.value as any)}
                    className="h-9 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="ALL">All Form Types</option>
                    {(Object.keys(FORM_TYPE_META) as DepEdFinancialFormType[]).map(code => (
                      <option key={code} value={code}>{code} — {FORM_TYPE_META[code].short}</option>
                    ))}
                  </select>
                  <div className="relative">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={e => setSearchQuery(e.target.value)}
                      placeholder="Search ref, payee, purpose..."
                      className="h-9 pl-8 pr-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-indigo-500 w-56"
                    />
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50/80 dark:bg-slate-800/60 border-b border-slate-200/90 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                      <th className="px-4 py-3 whitespace-nowrap">Form / Reference</th>
                      <th className="px-4 py-3 whitespace-nowrap">Date &amp; Fund</th>
                      <th className="px-4 py-3">Payee / Particulars</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">Amount</th>
                      <th className="px-4 py-3 whitespace-nowrap">Status</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {approvalForms.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="p-10 text-center text-slate-500 dark:text-slate-400">
                          <div className="flex flex-col items-center gap-2">
                            <ClipboardCheck size={24} className="text-slate-300 dark:text-slate-600" />
                            <p className="font-semibold text-slate-600 dark:text-slate-300">
                              {approvalStatusFilter === 'pending'
                                ? 'No forms waiting for approval right now.'
                                : 'No matching forms found.'}
                            </p>
                          </div>
                        </td>
                      </tr>
                    ) : approvalForms.map((f, fIdx) => (
                      <tr key={`approval-${f.id}-${fIdx}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold">
                              {f.formType}
                            </span>
                            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">{f.referenceNo}</span>
                          </div>
                          {f.preparedByName && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">By: {f.preparedByName}</div>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-medium text-slate-700 dark:text-slate-200 tabular-nums">{f.date}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">{f.fundSource}</div>
                        </td>
                        <td className="px-4 py-3 max-w-xs">
                          <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">{f.payee || '—'}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">{f.purpose || f.particulars || 'No particulars entered'}</div>
                          {(f.formType === 'PR' || f.formType === 'RIS') && (f.requestedByName || f.createdByName) && (
                            <div className="mt-0.5 text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                              Requested by: {f.requestedByName || f.createdByName}{f.requestedByUnit ? ` (${f.requestedByUnit})` : ''}
                            </div>
                          )}
                          {f.reviewRemarks && (
                            <div className="mt-1 px-2 py-1 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-[11px] font-medium">
                              Remarks: {f.reviewRemarks}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                          {formatPHP(f.formType === 'DV' ? (f.netAmount ?? f.totalAmount) : f.totalAmount)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="flex flex-col items-start gap-1">
                            <span className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-semibold border ${statusBadge(f.status)}`}>
                              {f.status}
                            </span>
                            {['PO', 'PR', 'DV'].includes(f.formType) && (f.isPurchased || f.isLiquidated) && (
                              <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium">
                                {f.isPurchased && (
                                  <span className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400">
                                    <ShoppingBag size={10} /> Purchased
                                  </span>
                                )}
                                {f.isLiquidated && (
                                  <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                                    <Receipt size={10} /> Liquidated{f.liquidationOrNo ? ` · OR: ${f.liquidationOrNo}` : ''}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {canEdit && ['PO', 'PR', 'DV'].includes(f.formType) && (
                              <>
                                <button
                                  type="button"
                                  disabled={Boolean(togglingFulfillment[`${f.id}_purchased`])}
                                  onClick={() => handleToggleFulfillment(f, 'purchased')}
                                  title={f.isPurchased ? 'Marked Purchased — click to undo' : `Mark ${f.formType} as Purchased`}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer disabled:opacity-50 ${
                                    f.isPurchased
                                      ? 'bg-sky-600 text-white border-sky-600 hover:bg-sky-700'
                                      : 'bg-white dark:bg-slate-800 text-sky-700 dark:text-sky-400 border-sky-200 dark:border-sky-800 hover:bg-sky-50 dark:hover:bg-sky-950/40'
                                  }`}
                                >
                                  {togglingFulfillment[`${f.id}_purchased`] ? <Loader2 size={11} className="animate-spin" /> : <ShoppingBag size={11} />}
                                  {f.isPurchased ? 'Purchased' : 'Purchase'}
                                </button>
                                <button
                                  type="button"
                                  disabled={Boolean(togglingFulfillment[`${f.id}_liquidated`])}
                                  onClick={() => handleToggleFulfillment(f, 'liquidated')}
                                  title={f.isLiquidated ? 'Marked Liquidated — click to undo' : `Mark ${f.formType} as Liquidated`}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer disabled:opacity-50 ${
                                    f.isLiquidated
                                      ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                                      : 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                                  }`}
                                >
                                  {togglingFulfillment[`${f.id}_liquidated`] ? <Loader2 size={11} className="animate-spin" /> : <Receipt size={11} />}
                                  {f.isLiquidated ? 'Liquidated' : 'Liquidate'}
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => setPrintingForm(f)}
                              className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer"
                              title="Preview / Print Form"
                            >
                              <Printer size={14} />
                            </button>
                            {canEdit && (f.status !== 'Approved' || canApprove) && (
                              <button
                                type="button"
                                onClick={() => openEditForm(f)}
                                className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer"
                                title="Edit Form"
                              >
                                <Edit2 size={14} />
                              </button>
                            )}
                            {canEdit && f.status === 'Draft' && (
                              <button
                                type="button"
                                onClick={() => handleStatusChange(f, 'Submitted')}
                                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold cursor-pointer"
                              >
                                <Send size={12} /> Submit
                              </button>
                            )}
                            {canApproveForm(f) && (f.status === 'Submitted' || f.status === 'Reviewed') && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleStatusChange(f, 'Approved')}
                                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer"
                                >
                                  <Check size={12} /> Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReturningForm(f);
                                    setReturnRemarks(f.reviewRemarks || '');
                                  }}
                                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-amber-700 dark:text-amber-400 text-[11px] font-semibold cursor-pointer"
                                >
                                  <RotateCcw size={12} /> Return
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ================= ASSIGNED USERS TAB (System Admin) ================= */}
        {tab === 'assignments' && canManageAssignments && (
          <div className="space-y-5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">Assign Authorized Users (System Admin Control)</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Delegate who can create/edit/submit MOOE Liquidation &amp; DepEd financial forms, view read-only reports, or manage school-wide ADAS/AO/PDO tasks.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                <div className="md:col-span-5">
                  <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">Select Registered School User</label>
                  <select
                    value={assignEmailInput}
                    onChange={e => setAssignEmailInput(e.target.value)}
                    className="w-full h-9 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-medium text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="">-- Choose staff / teacher --</option>
                    {schoolUsers.map(u => (
                      <option key={u.uid} value={u.email}>
                        {u.displayName || u.email} ({u.role.replace('_', ' ')}{u.adminDesignation ? ` • ${u.adminDesignation}` : ''}) — {u.email}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-4">
                  <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">Permission Role</label>
                  <select
                    value={assignGroup}
                    onChange={e => setAssignGroup(e.target.value as any)}
                    className="w-full h-9 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-medium text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="editor">Finance Editor (Create, Edit &amp; Submit MOOE Forms)</option>
                    <option value="viewer">Finance Viewer (Read-Only &amp; Exports)</option>
                    <option value="task_manager">Admin Task Manager (Manage ADAS/AO/PDO Tasks)</option>
                  </select>
                </div>
                <div className="md:col-span-3">
                  <button
                    onClick={handleAssignUser}
                    className="w-full h-9 px-4 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <Plus size={14} /> Assign User
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {[
                { key: 'editor' as const, title: 'Assigned Finance Editors', desc: 'Can encode allotments, Liquidation Reports, DV, PR, AOQ, IAR, RER & CDR', emails: financeConfig.financeEditorEmails },
                { key: 'viewer' as const, title: 'Assigned Finance Viewers', desc: 'Read-only access to MOOE balances, forms, prints, and exports', emails: financeConfig.financeViewerEmails },
                { key: 'task_manager' as const, title: 'Admin Task Managers', desc: 'Can assign, review, and oversee ADAS, AO, and PDO tasks', emails: financeConfig.adminTaskManagerEmails }
              ].map(group => (
                <div key={group.key} className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col">
                  <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{group.title}</h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{group.desc}</p>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 flex-1">
                    {group.emails.length === 0 ? (
                      <p className="text-xs text-slate-400 dark:text-slate-500 italic py-6 px-5 text-center">No users assigned yet.</p>
                    ) : group.emails.map((em, emIdx) => {
                      const matched = schoolUsers.find(u => (u.email || '').toLowerCase() === em);
                      return (
                        <div key={`${group.key}-${em}-${emIdx}`} className="flex items-center justify-between gap-2 px-5 py-2.5">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">{matched?.displayName || em}</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{em}</p>
                          </div>
                          <button
                            onClick={() => handleRemoveAssigned(em, group.key)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg cursor-pointer shrink-0"
                            title="Remove assignment"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {(() => {
              const autoAssigned = schoolUsers.filter(
                u =>
                  u.role === 'admin_staff' ||
                  ['ADAS', 'AO', 'PDO', 'PO', 'Bookkeeper', 'Disbursing Officer', 'Property Custodian', 'BAC Secretariat'].includes(u.adminDesignation || '')
              );
              return (
                <div className="bg-white dark:bg-slate-900 border border-sky-200/80 dark:border-sky-900/60 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 bg-sky-50/40 dark:bg-sky-950/20">
                    <h3 className="text-sm font-semibold text-sky-900 dark:text-sky-300">Auto-Assigned by Role (ADAS / AO / PDO / PO)</h3>
                    <p className="text-[11px] text-sky-700 dark:text-sky-400 mt-0.5">
                      Users logging in with these designations automatically receive Finance Editor, Finance Viewer, and Admin Task Manager access.
                    </p>
                  </div>
                  {autoAssigned.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400 italic p-5">No ADAS, AO, PDO, or PO users registered in this school yet.</p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 dark:divide-slate-800">
                      {autoAssigned.map((u, uIdx) => (
                        <div key={`auto-${u.uid}-${uIdx}`} className="flex items-center justify-between gap-2 px-5 py-3">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">{u.displayName || u.email}</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{u.email}</p>
                          </div>
                          <span className="text-[11px] font-semibold text-sky-700 dark:text-sky-400 shrink-0">
                            {u.adminDesignation || 'Admin Staff'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        )}

        {/* ================= AUDIT LOG TAB ================= */}
        {tab === 'audit' && (
          <div className="space-y-4">
            {/* Pending Clear Audit Log Approval Banner(s) */}
            {pendingAuditClearRequests.map(req => (
              <div
                key={req.id}
                className="bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-lg bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
                    <Shield size={18} />
                  </div>
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-amber-950 dark:text-amber-200">Pending Request to Clear Audit Logs</h3>
                      <span className="px-2 py-0.5 rounded bg-amber-200/80 dark:bg-amber-900/70 text-amber-900 dark:text-amber-200 text-[11px] font-semibold">
                        Awaiting Approval
                      </span>
                    </div>
                    <p className="text-xs text-amber-900 dark:text-amber-300">
                      Requested by <strong className="font-semibold">{req.requestedByName}</strong> ({req.requestedByEmail}) on{' '}
                      <span className="font-mono text-[11px] tabular-nums">{new Date(req.requestedAt).toLocaleString()}</span> ·{' '}
                      <strong className="font-semibold tabular-nums">{auditLogs.length}</strong> current log(s) will be cleared ({req.requestedLogCount} at time of request).
                    </p>
                    <p className="text-xs text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-amber-800/70 rounded-lg px-3 py-2">
                      <span className="font-semibold text-slate-900 dark:text-white">Reason:</span> {req.reason}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {canApprove ? (
                    <>
                      <button
                        type="button"
                        disabled={processingAuditClear}
                        onClick={() => {
                          setReviewingClearRequest(req);
                          setReviewClearAction('approve');
                          setReviewClearRemarks('');
                        }}
                        className="h-9 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <CheckCircle size={14} /> Approve &amp; Clear All
                      </button>
                      <button
                        type="button"
                        disabled={processingAuditClear}
                        onClick={() => {
                          setReviewingClearRequest(req);
                          setReviewClearAction('reject');
                          setReviewClearRemarks('');
                        }}
                        className="h-9 px-3.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 disabled:opacity-50 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <X size={14} /> Reject
                      </button>
                    </>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800 dark:text-amber-300">
                      <Clock size={13} /> Needs School Head / School System Admin Approval
                    </span>
                  )}
                  {(req.requestedByUid === currentUser?.uid || isAdmin) && (
                    cancelingClearRequestId === req.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={processingAuditClear}
                          onClick={() => handleCancelAuditClearRequest(req)}
                          className="h-9 px-3 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                        >
                          Confirm Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => setCancelingClearRequestId(null)}
                          className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-semibold cursor-pointer"
                        >
                          Keep
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={processingAuditClear}
                        onClick={() => setCancelingClearRequestId(req.id)}
                        className="h-9 px-3 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 hover:bg-amber-100/60 dark:hover:bg-amber-950/50 text-amber-900 dark:text-amber-300 text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        Cancel Request
                      </button>
                    )
                  )}
                </div>
              </div>
            ))}

            <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white">School Finance Audit Trail</h2>
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                      ({auditLogs.length} {auditLogs.length === 1 ? 'entry' : 'entries'})
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Immutable record of allotments, financial form changes, approvals, and user assignments. Clearing logs requires School Head or School System Admin approval.
                  </p>
                </div>
                {canEdit && (
                  <div className="flex items-center gap-2 shrink-0">
                    {pendingAuditClearRequests.length > 0 ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap">
                        <Clock size={14} /> Clear Request Pending
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={auditLogs.length === 0 || processingAuditClear}
                        onClick={() => {
                          setAuditClearReason('');
                          setShowAuditClearRequestModal(true);
                        }}
                        className="h-9 px-3.5 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 disabled:opacity-45 disabled:cursor-not-allowed text-rose-700 dark:text-rose-400 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <Trash2 size={14} /> Request Clear Audit Log
                      </button>
                    )}
                  </div>
                )}
              </div>
              {auditLogs.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">No audit entries yet.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50/80 dark:bg-slate-800/60 border-b border-slate-200/90 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                        <th className="px-4 py-3 whitespace-nowrap">Timestamp</th>
                        <th className="px-4 py-3 whitespace-nowrap">Action</th>
                        <th className="px-4 py-3">Details</th>
                        <th className="px-4 py-3 whitespace-nowrap">Performed By</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {auditLogs.map((log, lIdx) => (
                        <tr key={`audit-${log.id}-${lIdx}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="px-4 py-3 whitespace-nowrap text-slate-500 dark:text-slate-400 font-mono text-[11px] tabular-nums">
                            {new Date(log.timestamp).toLocaleString()}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 capitalize">
                              {log.actionType.replace(/_/g, ' ').toLowerCase()}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{log.details}</td>
                          <td className="px-4 py-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">{log.performedByName}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Clear Audit Log Request History */}
            {auditClearRequests.length > 0 && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Clear Audit Log Request History
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50/80 dark:bg-slate-800/60 border-b border-slate-200/90 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                        <th className="px-4 py-2.5 whitespace-nowrap">Requested</th>
                        <th className="px-4 py-2.5 whitespace-nowrap">Requested By</th>
                        <th className="px-4 py-2.5">Reason</th>
                        <th className="px-4 py-2.5 whitespace-nowrap">Logs</th>
                        <th className="px-4 py-2.5 whitespace-nowrap">Status</th>
                        <th className="px-4 py-2.5 whitespace-nowrap">Reviewed By</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {auditClearRequests.map((req, rqIdx) => (
                        <tr key={`clr-req-${req.id}-${rqIdx}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="px-4 py-2.5 whitespace-nowrap text-slate-500 dark:text-slate-400 font-mono text-[11px] tabular-nums">
                            {new Date(req.requestedAt).toLocaleString()}
                          </td>
                          <td className="px-4 py-2.5 text-slate-700 dark:text-slate-200 whitespace-nowrap">{req.requestedByName}</td>
                          <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300 max-w-xs">
                            <p>{req.reason}</p>
                            {req.reviewRemarks && (
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                <span className="font-semibold">Remarks:</span> {req.reviewRemarks}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap tabular-nums text-slate-600 dark:text-slate-300">
                            {req.status === 'Approved' ? (req.clearedLogCount ?? req.requestedLogCount) : req.requestedLogCount}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                                req.status === 'Approved'
                                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800'
                                  : req.status === 'Rejected'
                                    ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-800'
                                    : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                              }`}
                            >
                              {req.status}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {req.reviewedByName ? (
                              <span>
                                {req.reviewedByName}
                                {req.reviewedByRole ? ` (${req.reviewedByRole})` : ''}
                                {req.reviewedAt ? ` · ${new Date(req.reviewedAt).toLocaleDateString()}` : ''}
                              </span>
                            ) : (
                              '—'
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

      {/* ================= ALLOTMENT MODAL ================= */}
      {showAllotmentModal && (
        <div className="fixed inset-0 z-[150] bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl w-full max-w-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-slate-800/40">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                {editingAllotment ? 'Edit MOOE Allotment' : 'Add MOOE / Fund Allotment'}
              </h3>
              <button onClick={() => setShowAllotmentModal(false)} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer"><X size={16} /></button>
            </div>
            <form onSubmit={handleSaveAllotment} className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-600 dark:text-slate-300 block mb-1">Fiscal Year</label>
                  <select value={allotmentForm.fiscalYear} onChange={e => setAllotmentForm(p => ({ ...p, fiscalYear: e.target.value }))} className="w-full h-9 px-3 border border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-medium">
                    {[2024, 2025, 2026, 2027, 2028].map(y => <option key={y} value={String(y)}>{y}</option>)}
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-slate-600 dark:text-slate-300 block mb-1">Month / Period</label>
                  <select value={allotmentForm.month} onChange={e => setAllotmentForm(p => ({ ...p, month: e.target.value }))} className="w-full h-9 px-3 border border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-medium">
                    <option value="Annual">Annual</option>
                    {MONTHS.map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="font-semibold text-slate-600 dark:text-slate-300 block mb-1">Fund Source</label>
                <select value={allotmentForm.fundSource} onChange={e => setAllotmentForm(p => ({ ...p, fundSource: e.target.value as DepEdFundSource }))} className="w-full h-9 px-3 border border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-medium">
                  {DEPED_FUND_SOURCES.map(fs => <option key={fs} value={fs}>{fs}</option>)}
                </select>
              </div>
              <div>
                <label className="font-semibold text-slate-600 dark:text-slate-300 block mb-1">Object of Expenditure / Category</label>
                <select
                  value={allotmentForm.category}
                  onChange={e => {
                    const cat = DEPED_EXPENSE_CATEGORIES.find(c => c.name === e.target.value);
                    setAllotmentForm(p => ({ ...p, category: e.target.value, uacsCode: cat?.uacs || '' }));
                  }}
                  className="w-full h-9 px-3 border border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-medium"
                >
                  {DEPED_EXPENSE_CATEGORIES.map(c => <option key={c.name} value={c.name}>{c.name} ({c.uacs})</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-600 dark:text-slate-300 block mb-1">Allotted Amount (PHP) *</label>
                  <input type="number" step="0.01" required value={allotmentForm.allottedAmount} onChange={e => setAllotmentForm(p => ({ ...p, allottedAmount: e.target.value }))} className="w-full h-9 px-3 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-mono tabular-nums" placeholder="0.00" />
                </div>
                <div>
                  <label className="font-semibold text-slate-600 dark:text-slate-300 block mb-1">Released Amount (PHP)</label>
                  <input type="number" step="0.01" value={allotmentForm.releasedAmount} onChange={e => setAllotmentForm(p => ({ ...p, releasedAmount: e.target.value }))} className="w-full h-9 px-3 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-mono tabular-nums" placeholder="Defaults to allotted" />
                </div>
              </div>
              <div>
                <label className="font-semibold text-slate-600 dark:text-slate-300 block mb-1">Sub-ARO / Check / Reference No.</label>
                <input type="text" value={allotmentForm.referenceNo} onChange={e => setAllotmentForm(p => ({ ...p, referenceNo: e.target.value }))} className="w-full h-9 px-3 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100" placeholder="e.g., Sub-ARO-2026-001" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowAllotmentModal(false)} className="h-9 px-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">Cancel</button>
                <button type="submit" disabled={saving} className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold cursor-pointer flex items-center gap-1.5">
                  {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save Allotment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= FINANCIAL FORM BUILDER MODAL ================= */}
      {showFormModal && (
        <div className="fixed inset-0 z-[150] bg-slate-900/50 flex items-center justify-center p-2 md:p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl w-full max-w-5xl max-h-[94vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-slate-800/40 shrink-0">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  {editingForm ? 'Edit' : 'New'} {FORM_TYPE_META[formState.formType].label} ({FORM_TYPE_META[formState.formType].appendix})
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">{FORM_TYPE_META[formState.formType].desc}</p>
              </div>
              <button onClick={() => setShowFormModal(false)} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer"><X size={16} /></button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div>
                  <label className="font-bold text-slate-600 block mb-1">Form Type</label>
                  <select
                    value={formState.formType}
                    onChange={e => {
                      const nextType = e.target.value as DepEdFinancialFormType;
                      setFormState(p => {
                        if (editingForm) return { ...p, formType: nextType };
                        if (nextType === 'PR') {
                          return {
                            ...p,
                            formType: nextType,
                            certifiedByName: defaultAdasName,
                            certifiedByDesignation: defaultAdasDesignation
                          };
                        }
                        if (p.formType === 'PR') {
                          return {
                            ...p,
                            formType: nextType,
                            certifiedByName: headOfSchool || '',
                            certifiedByDesignation: 'School Head / Principal'
                          };
                        }
                        return { ...p, formType: nextType };
                      });
                    }}
                    className="w-full p-2.5 border border-slate-200 rounded-xl bg-slate-50 font-semibold"
                  >
                    {((isTeacherOnly ? ['PR', 'RIS'] : Object.keys(FORM_TYPE_META)) as DepEdFinancialFormType[]).map(k => <option key={k} value={k}>{k} — {FORM_TYPE_META[k].label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="font-bold text-slate-600 block mb-1">Serial / Reference No. *</label>
                  <input type="text" value={formState.referenceNo} onChange={e => setFormState(p => ({ ...p, referenceNo: e.target.value }))} className="w-full p-2.5 border border-slate-200 rounded-xl font-mono font-bold" />
                </div>
                <div>
                  <label className="font-bold text-slate-600 block mb-1">Date</label>
                  <input type="date" value={formState.date} onChange={e => setFormState(p => ({ ...p, date: e.target.value }))} className="w-full p-2.5 border border-slate-200 rounded-xl" />
                </div>
                <div>
                  <label className="font-bold text-slate-600 block mb-1">Fund Source</label>
                  <select value={formState.fundSource} onChange={e => setFormState(p => ({ ...p, fundSource: e.target.value as DepEdFundSource }))} className="w-full p-2.5 border border-slate-200 rounded-xl bg-slate-50 font-semibold">
                    {DEPED_FUND_SOURCES.map(fs => <option key={fs} value={fs}>{fs}</option>)}
                  </select>
                </div>
              </div>

              {(formState.formType === 'PR' || formState.formType === 'RIS') && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-indigo-50/60 border border-indigo-100 rounded-2xl p-3">
                  <div>
                    <label className="font-bold text-indigo-800 block mb-1">Requested By (Teacher / Staff Name)</label>
                    <input
                      type="text"
                      value={formState.requestedByName}
                      onChange={e => setFormState(p => ({ ...p, requestedByName: e.target.value }))}
                      className="w-full p-2.5 border border-indigo-200 rounded-xl bg-white"
                      placeholder="Full name of requester"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-indigo-800 block mb-1">Department / Grade Level / Unit</label>
                    <input
                      type="text"
                      value={formState.requestedByUnit}
                      onChange={e => setFormState(p => ({ ...p, requestedByUnit: e.target.value }))}
                      className="w-full p-2.5 border border-indigo-200 rounded-xl bg-white"
                      placeholder="e.g., Grade 7 - English / Science Dept."
                    />
                  </div>
                </div>
              )}

              {formState.formType === 'PR' && !formState.isLiquidated ? (
                <div>
                  <label className="font-bold text-slate-600 block mb-1">Target Period / Month</label>
                  <input
                    type="text"
                    value={formState.period}
                    onChange={e => setFormState(p => ({ ...p, period: e.target.value }))}
                    className="w-full p-2.5 border border-slate-200 rounded-xl"
                    placeholder="e.g., December 2026 or Q1 2027"
                  />
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="font-bold text-slate-600 block mb-1">{formState.formType === 'AOQ' ? 'Awarded Supplier' : 'Payee / Claimant / Supplier'}</label>
                    <input
                      type="text"
                      value={formState.formType === 'AOQ' ? formState.awardedSupplier : formState.payee}
                      onChange={e => setFormState(p => formState.formType === 'AOQ' ? { ...p, awardedSupplier: e.target.value } : { ...p, payee: e.target.value })}
                      className="w-full p-2.5 border border-slate-200 rounded-xl"
                      placeholder="Name of payee or supplier"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-600 block mb-1">TIN / Reference Doc No.</label>
                    <input
                      type="text"
                      value={formState.formType === 'AOQ' || formState.formType === 'IAR' ? formState.linkedRefNo : formState.tin}
                      onChange={e => setFormState(p => (formState.formType === 'AOQ' || formState.formType === 'IAR') ? { ...p, linkedRefNo: e.target.value } : { ...p, tin: e.target.value })}
                      className="w-full p-2.5 border border-slate-200 rounded-xl font-mono"
                      placeholder={formState.formType === 'AOQ' ? 'PR No.' : formState.formType === 'IAR' ? 'PO / Invoice No.' : '000-000-000'}
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-600 block mb-1">Period / Mode</label>
                    {formState.formType === 'DV' ? (
                      <select value={formState.modeOfPayment} onChange={e => setFormState(p => ({ ...p, modeOfPayment: e.target.value as any }))} className="w-full p-2.5 border border-slate-200 rounded-xl bg-slate-50 font-semibold">
                        <option>MDS Check</option>
                        <option>Commercial Check</option>
                        <option>ADA</option>
                        <option>Cash</option>
                        <option>Petty Cash</option>
                      </select>
                    ) : (
                      <input type="text" value={formState.period} onChange={e => setFormState(p => ({ ...p, period: e.target.value }))} className="w-full p-2.5 border border-slate-200 rounded-xl" placeholder="e.g., December 2026" />
                    )}
                  </div>
                </div>
              )}

              {formState.formType === 'AOQ' && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-violet-50/60 border border-violet-100 rounded-2xl p-3">
                  <input value={formState.supplier1Name} onChange={e => setFormState(p => ({ ...p, supplier1Name: e.target.value }))} placeholder="Supplier 1 Name" className="p-2 bg-white border border-violet-200 rounded-xl font-semibold" />
                  <input value={formState.supplier2Name} onChange={e => setFormState(p => ({ ...p, supplier2Name: e.target.value }))} placeholder="Supplier 2 Name" className="p-2 bg-white border border-violet-200 rounded-xl font-semibold" />
                  <input value={formState.supplier3Name} onChange={e => setFormState(p => ({ ...p, supplier3Name: e.target.value }))} placeholder="Supplier 3 Name" className="p-2 bg-white border border-violet-200 rounded-xl font-semibold" />
                </div>
              )}

              <div>
                <label className="font-bold text-slate-600 block mb-1">Purpose / Particulars</label>
                <textarea rows={2} value={formState.purpose} onChange={e => setFormState(p => ({ ...p, purpose: e.target.value }))} className="w-full p-2.5 border border-slate-200 rounded-xl" placeholder="Describe the school expense, liquidation purpose, or procurement request..." />
              </div>

              {/* Line Items Builder */}
              <div className="border border-slate-200 rounded-2xl overflow-hidden">
                <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-col gap-0.5">
                    <span className="font-black uppercase tracking-wider text-[10px] text-slate-600">
                      {(formState.formType === 'PR' || formState.formType === 'PO') && !formState.isLiquidated
                        ? `Itemized ${formState.formType} Lines (${formState.items.length})`
                        : `Itemized Particulars / Receipts (${formState.items.length})`}
                    </span>
                    {(formState.formType === 'PR' || formState.formType === 'PO') && !formState.isLiquidated && (
                      <span className="text-[10px] text-amber-700 font-medium">
                        No Official Receipt (OR) yet for {formState.formType} — click <strong>Liquidate</strong> once paid to record the OR / Sales Invoice No.
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setFormState(p => ({ ...p, items: [...p.items, emptyItem()] }))}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-600 text-white rounded-lg text-[10px] font-black cursor-pointer"
                  >
                    <Plus size={12} /> Add Line
                  </button>
                </div>
                {(formState.formType === 'PR' || formState.formType === 'PO' || formState.formType === 'DV') && formState.isLiquidated && (
                  <div className="px-4 py-2.5 bg-emerald-50/70 border-b border-emerald-200 flex flex-wrap items-center gap-3 text-[11px]">
                    <span className="inline-flex items-center gap-1 font-black uppercase text-[10px] text-emerald-800">
                      <Receipt size={12} /> Liquidation OR Details
                    </span>
                    <input
                      type="text"
                      value={formState.liquidationOrNo}
                      onChange={e => setFormState(p => ({ ...p, liquidationOrNo: e.target.value }))}
                      placeholder="OR / Sales Invoice No."
                      className="px-2.5 py-1 bg-white border border-emerald-300 rounded-lg font-mono text-[11px] font-semibold text-slate-800 w-44"
                    />
                    <input
                      type="date"
                      value={formState.liquidationOrDate}
                      onChange={e => setFormState(p => ({ ...p, liquidationOrDate: e.target.value }))}
                      className="px-2.5 py-1 bg-white border border-emerald-300 rounded-lg text-[11px] text-slate-800"
                    />
                  </div>
                )}
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-white border-b border-slate-100 text-[10px] font-bold uppercase text-slate-400">
                        <th className="px-2 py-2">
                          {(formState.formType === 'PR' || formState.formType === 'PO') && !formState.isLiquidated ? 'Unit' : 'OR / Date'}
                        </th>
                        <th className="px-2 py-2">Description</th>
                        <th className="px-2 py-2">Category</th>
                        <th className="px-2 py-2 w-16">Qty</th>
                        <th className="px-2 py-2 w-24">Unit Cost</th>
                        {formState.formType === 'AOQ' ? (
                          <>
                            <th className="px-2 py-2 w-24">Quote 1</th>
                            <th className="px-2 py-2 w-24">Quote 2</th>
                            <th className="px-2 py-2 w-24">Quote 3</th>
                          </>
                        ) : (
                          <th className="px-2 py-2 w-28">Amount</th>
                        )}
                        <th className="px-2 py-2 w-8"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {formState.items.map((it, idx) => (
                        <tr key={it.id}>
                          <td className="px-2 py-1.5">
                            {(formState.formType === 'PR' || formState.formType === 'PO') && !formState.isLiquidated ? (
                              <input type="text" value={it.unit || ''} onChange={e => updateItem(idx, { unit: e.target.value })} placeholder="pc / box" className="w-20 p-1.5 border border-slate-200 rounded-lg text-[11px]" />
                            ) : (
                              <input type="text" value={it.orNo || ''} onChange={e => updateItem(idx, { orNo: e.target.value })} placeholder="OR #" className="w-24 p-1.5 border border-slate-200 rounded-lg font-mono text-[11px]" />
                            )}
                          </td>
                          <td className="px-2 py-1.5 min-w-[240px]">
                            {formState.formType === 'PR' ? (
                              (() => {
                                const isCustom = Boolean(customDescItemIds[it.id]) || (Boolean(it.description.trim()) && !PR_DESCRIPTION_ALL_ITEMS.has(it.description));
                                const selectValue = isCustom
                                  ? PR_CUSTOM_DESCRIPTION_VALUE
                                  : PR_DESCRIPTION_ALL_ITEMS.has(it.description)
                                    ? it.description
                                    : '';
                                return (
                                  <div className="space-y-1.5">
                                    <select
                                      value={selectValue}
                                      onChange={e => {
                                        const val = e.target.value;
                                        if (val === PR_CUSTOM_DESCRIPTION_VALUE) {
                                          setCustomDescItemIds(prev => ({ ...prev, [it.id]: true }));
                                          if (PR_DESCRIPTION_ALL_ITEMS.has(it.description)) {
                                            updateItem(idx, { description: '' });
                                          }
                                        } else {
                                          setCustomDescItemIds(prev => {
                                            if (!prev[it.id]) return prev;
                                            const next = { ...prev };
                                            delete next[it.id];
                                            return next;
                                          });
                                          updateItem(idx, { description: val });
                                        }
                                      }}
                                      aria-label="Purchase Request item description"
                                      className="w-full min-w-[220px] p-1.5 border border-slate-200 rounded-lg text-[11px] bg-white focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                                    >
                                      <option value="">Select item description...</option>
                                      {PR_DESCRIPTION_CATEGORIES.map(group => (
                                        <optgroup key={group.label} label={group.label}>
                                          {group.items.map(option => (
                                            <option key={`${group.label}-${option}`} value={option}>
                                              {option}
                                            </option>
                                          ))}
                                        </optgroup>
                                      ))}
                                      <optgroup label="8. Others">
                                        <option value={PR_CUSTOM_DESCRIPTION_VALUE}>Others (Specify custom item)</option>
                                      </optgroup>
                                    </select>
                                    {isCustom && (
                                      <input
                                        type="text"
                                        value={it.description}
                                        onChange={e => updateItem(idx, { description: e.target.value })}
                                        placeholder="Enter custom item description"
                                        className="w-full min-w-[220px] p-1.5 border border-indigo-200 bg-indigo-50/40 rounded-lg text-[11px] focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
                                      />
                                    )}
                                  </div>
                                );
                              })()
                            ) : (
                              <input type="text" value={it.description} onChange={e => updateItem(idx, { description: e.target.value })} placeholder="Item / Expense description" className="w-full min-w-[160px] p-1.5 border border-slate-200 rounded-lg text-[11px]" />
                            )}
                          </td>
                          <td className="px-2 py-1.5">
                            <select value={it.category} onChange={e => updateItem(idx, { category: e.target.value })} className="p-1.5 border border-slate-200 rounded-lg text-[11px] bg-slate-50 max-w-[165px]">
                              {DEPED_EXPENSE_CATEGORIES.map(c => <option key={c.name} value={c.name}>{c.name}</option>)}
                            </select>
                          </td>
                          <td className="px-2 py-1.5">
                            <input type="number" min="0" value={it.quantity ?? 1} onChange={e => updateItem(idx, { quantity: Number(e.target.value) })} className="w-16 p-1.5 border border-slate-200 rounded-lg text-right font-mono text-[11px]" />
                          </td>
                          <td className="px-2 py-1.5">
                            <input type="number" step="0.01" min="0" value={it.unitCost ?? 0} onChange={e => updateItem(idx, { unitCost: Number(e.target.value) })} className="w-24 p-1.5 border border-slate-200 rounded-lg text-right font-mono text-[11px]" />
                          </td>
                          {formState.formType === 'AOQ' ? (
                            <>
                              <td className="px-2 py-1.5"><input type="number" step="0.01" value={it.quote1 ?? 0} onChange={e => updateItem(idx, { quote1: Number(e.target.value), amount: Math.min(Number(e.target.value) || Infinity, it.quote2 || Infinity, it.quote3 || Infinity) === Infinity ? 0 : Math.min(Number(e.target.value) || Infinity, it.quote2 || Infinity, it.quote3 || Infinity) })} className="w-24 p-1.5 border border-slate-200 rounded-lg text-right font-mono text-[11px]" /></td>
                              <td className="px-2 py-1.5"><input type="number" step="0.01" value={it.quote2 ?? 0} onChange={e => updateItem(idx, { quote2: Number(e.target.value) })} className="w-24 p-1.5 border border-slate-200 rounded-lg text-right font-mono text-[11px]" /></td>
                              <td className="px-2 py-1.5"><input type="number" step="0.01" value={it.quote3 ?? 0} onChange={e => updateItem(idx, { quote3: Number(e.target.value) })} className="w-24 p-1.5 border border-slate-200 rounded-lg text-right font-mono text-[11px]" /></td>
                            </>
                          ) : (
                            <td className="px-2 py-1.5">
                              <input type="number" step="0.01" min="0" value={it.amount} onChange={e => updateItem(idx, { amount: Number(e.target.value) })} className="w-28 p-1.5 border border-slate-200 rounded-lg text-right font-mono font-bold text-[11px]" />
                            </td>
                          )}
                          <td className="px-2 py-1.5 text-center">
                            {formState.items.length > 1 && (
                              <button type="button" onClick={() => setFormState(p => ({ ...p, items: p.items.filter((_, i) => i !== idx) }))} className="text-slate-400 hover:text-rose-600 cursor-pointer"><Trash2 size={13} /></button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Totals & Calculations */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 bg-slate-50 border border-slate-200 rounded-2xl p-4">
                {formState.formType === 'LR' && (
                  <>
                    <div>
                      <label className="font-bold text-slate-600 block mb-1">Cash Advance Amount</label>
                      <input type="number" step="0.01" value={formState.cashAdvanceAmount} onChange={e => setFormState(p => ({ ...p, cashAdvanceAmount: e.target.value }))} className="w-full p-2 border border-slate-200 rounded-xl bg-white font-mono" placeholder="0.00" />
                    </div>
                    <div>
                      <p className="font-bold text-slate-500 text-[10px] uppercase">Total Spent</p>
                      <p className="text-lg font-black text-slate-900 font-mono mt-1">{formatPHP(formTotals.itemsTotal)}</p>
                    </div>
                    <div>
                      <p className="font-bold text-emerald-600 text-[10px] uppercase">To Refund (Excess)</p>
                      <p className="text-lg font-black text-emerald-700 font-mono mt-1">{formatPHP(formTotals.amountRefunded)}</p>
                    </div>
                    <div>
                      <p className="font-bold text-rose-600 text-[10px] uppercase">To Reimburse</p>
                      <p className="text-lg font-black text-rose-700 font-mono mt-1">{formatPHP(formTotals.amountReimbursed)}</p>
                    </div>
                  </>
                )}
                {formState.formType === 'DV' && (
                  <>
                    <div>
                      <label className="font-bold text-slate-600 block mb-1">Withholding Tax (EWT/VAT)</label>
                      <input type="number" step="0.01" value={formState.withholdingTax} onChange={e => setFormState(p => ({ ...p, withholdingTax: e.target.value }))} className="w-full p-2 border border-slate-200 rounded-xl bg-white font-mono" placeholder="0.00" />
                    </div>
                    <div>
                      <label className="font-bold text-slate-600 block mb-1">Other Deductions</label>
                      <input type="number" step="0.01" value={formState.deductions} onChange={e => setFormState(p => ({ ...p, deductions: e.target.value }))} className="w-full p-2 border border-slate-200 rounded-xl bg-white font-mono" placeholder="0.00" />
                    </div>
                    <div>
                      <p className="font-bold text-slate-500 text-[10px] uppercase">Gross Amount</p>
                      <p className="text-lg font-black text-slate-900 font-mono mt-1">{formatPHP(formTotals.itemsTotal)}</p>
                    </div>
                    <div>
                      <p className="font-bold text-indigo-600 text-[10px] uppercase">Net Amount Payable</p>
                      <p className="text-lg font-black text-indigo-700 font-mono mt-1">{formatPHP(formTotals.netAmount)}</p>
                    </div>
                  </>
                )}
                {formState.formType !== 'LR' && formState.formType !== 'DV' && (
                  <div className="md:col-span-4 flex items-center justify-between">
                    <span className="font-black uppercase tracking-wider text-slate-500">Grand Total</span>
                    <span className="text-2xl font-black text-slate-900 font-mono">{formatPHP(formTotals.itemsTotal)}</span>
                  </div>
                )}
              </div>

              {/* Signatories */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="font-bold text-slate-600 block mb-1">Prepared By</label>
                  <input value={formState.preparedByName} onChange={e => setFormState(p => ({ ...p, preparedByName: e.target.value }))} className="w-full p-2 border border-slate-200 rounded-xl" />
                </div>
                <div>
                  <label className="font-bold text-slate-600 block mb-1">
                    {formState.formType === 'PR' ? 'Certified Correct (ADAS)' : 'Certified Correct (School Head)'}
                  </label>
                  <input
                    list={formState.formType === 'PR' && adasUsers.length > 0 ? 'pr-adas-modal-options' : undefined}
                    value={formState.certifiedByName}
                    onChange={e => setFormState(p => ({ ...p, certifiedByName: e.target.value }))}
                    placeholder={formState.formType === 'PR' ? 'Enter ADAS name manually' : ''}
                    className="w-full p-2 border border-slate-200 rounded-xl"
                  />
                  {formState.formType === 'PR' && (
                    <>
                      {adasUsers.length > 0 && (
                        <datalist id="pr-adas-modal-options">
                          {adasUsers.map(u => (
                            <option key={u.uid} value={u.displayName || u.email || ''} />
                          ))}
                        </datalist>
                      )}
                      <p className="text-[10px] text-slate-400 mt-1">
                        {defaultAdasName
                          ? `Auto-filled from ADAS role (${defaultAdasName}). You may edit manually.`
                          : 'No ADAS user account found — enter name manually.'}
                      </p>
                    </>
                  )}
                </div>
                <div>
                  <label className="font-bold text-slate-600 block mb-1">Approved / Received By</label>
                  <input value={formState.approvedByName} onChange={e => setFormState(p => ({ ...p, approvedByName: e.target.value }))} className="w-full p-2 border border-slate-200 rounded-xl" />
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-wrap items-center justify-end gap-2 shrink-0">
              <button type="button" onClick={() => setShowFormModal(false)} className="h-9 px-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">Cancel</button>
              <button type="button" disabled={saving} onClick={() => handleSaveForm('Draft')} className="h-9 px-4 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer">
                Save as Draft
              </button>
              <button type="button" disabled={saving} onClick={() => handleSaveForm('Submitted')} className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer flex items-center gap-1.5">
                <Send size={13} /> Save &amp; Submit
              </button>
              {(canApprove || (canApproveTeacherPR && (formState.formType === 'PR' || formState.formType === 'RIS'))) && (
                <button type="button" disabled={saving} onClick={() => handleSaveForm('Approved')} className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer flex items-center gap-1.5">
                  <Check size={14} /> Save &amp; Approve
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Return for Revision Modal */}
      {returningForm && (
        <div className="fixed inset-0 z-[150] bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Return Form for Revision</h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">{returningForm.formType} · {returningForm.referenceNo}</p>
              </div>
              <button
                type="button"
                onClick={() => { setReturningForm(null); setReturnRemarks(''); }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">Revision Remarks</label>
              <textarea
                rows={4}
                value={returnRemarks}
                onChange={e => setReturnRemarks(e.target.value)}
                placeholder="Explain what needs to be corrected or which supporting receipt is missing..."
                className="w-full p-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>
            <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => { setReturningForm(null); setReturnRemarks(''); }}
                className="h-9 px-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  await handleStatusChange(
                    returningForm,
                    'Returned',
                    returnRemarks.trim() || 'Please review supporting receipts.'
                  );
                  setReturningForm(null);
                  setReturnRemarks('');
                }}
                className="h-9 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw size={13} /> Return Form
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LIQUIDATE FORM MODAL — CAPTURE OFFICIAL RECEIPT (OR) / SALES INVOICE NO. */}
      {liquidatingForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <div className="bg-white dark:bg-slate-900 rounded-xl w-full max-w-md border border-slate-200/90 dark:border-slate-800 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-emerald-50/50 dark:bg-emerald-950/30">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Receipt size={15} className="text-emerald-600 dark:text-emerald-400" /> Liquidate {liquidatingForm.formType}
                </h3>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                  {liquidatingForm.referenceNo} · {formatPHP(liquidatingForm.formType === 'DV' ? (liquidatingForm.netAmount ?? liquidatingForm.totalAmount) : liquidatingForm.totalAmount)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => { setLiquidatingForm(null); setLiquidateOrNo(''); }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-white/60 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Enter the <strong>Official Receipt (OR) / Sales Invoice No.</strong> issued upon payment. This receipt will automatically appear on the form, badges, and Consolidated MOOE Liquidation Report.
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  OR / Sales Invoice No. {(liquidatingForm.formType === 'PR' || liquidatingForm.formType === 'PO') && <span className="text-rose-500">*</span>}
                </label>
                <input
                  type="text"
                  autoFocus
                  value={liquidateOrNo}
                  onChange={e => setLiquidateOrNo(e.target.value)}
                  placeholder="e.g. OR-2026-00123 / SI-4567"
                  className="w-full h-9 px-3 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg font-mono text-xs font-medium text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">OR / Receipt Date</label>
                <input
                  type="date"
                  value={liquidateOrDate}
                  onChange={e => setLiquidateOrDate(e.target.value)}
                  className="w-full h-9 px-3 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => { setLiquidatingForm(null); setLiquidateOrNo(''); }}
                className="h-9 px-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={(liquidatingForm.formType === 'PR' || liquidatingForm.formType === 'PO') && !liquidateOrNo.trim()}
                onClick={async () => {
                  const target = liquidatingForm;
                  const orNo = liquidateOrNo.trim();
                  const orDate = liquidateOrDate.trim();
                  setLiquidatingForm(null);
                  setLiquidateOrNo('');
                  await handleToggleFulfillment(target, 'liquidated', { orNo, orDate });
                }}
                className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Receipt size={13} /> Confirm Liquidate
              </button>
            </div>
          </div>
        </div>
      )}

      {/* REQUEST CLEAR AUDIT LOG MODAL */}
      {showAuditClearRequestModal && (
        <div className="fixed inset-0 z-[160] flex items-center justify-center p-4 bg-slate-900/50">
          <div className="bg-white dark:bg-slate-900 rounded-xl w-full max-w-md border border-slate-200/90 dark:border-slate-800 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-rose-50/50 dark:bg-rose-950/30">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Trash2 size={15} className="text-rose-600 dark:text-rose-400" /> Request Clear Audit Log
                </h3>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  Requires approval from School Head or School System Admin
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAuditClearRequestModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-white/60 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleSubmitAuditClearRequest}>
              <div className="p-5 space-y-4">
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-300 leading-relaxed">
                  <strong>No logs will be deleted yet.</strong> Your request to clear{' '}
                  <strong className="tabular-nums">{auditLogs.length}</strong> audit log{' '}
                  {auditLogs.length === 1 ? 'entry' : 'entries'} will be sent for review and must be approved by the{' '}
                  <strong>School Head</strong> or <strong>School System Admin</strong> before all logs are permanently cleared.
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                    Reason for Request <span className="text-rose-500">*</span>
                  </label>
                  <textarea
                    required
                    autoFocus
                    rows={3}
                    maxLength={500}
                    value={auditClearReason}
                    onChange={e => setAuditClearReason(e.target.value)}
                    placeholder="e.g. End of fiscal year archiving completed and verified..."
                    className="w-full p-2.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-rose-500 resize-none"
                  />
                  <p className="text-[11px] text-slate-400 text-right mt-1 tabular-nums">
                    {auditClearReason.length}/500
                  </p>
                </div>
              </div>
              <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAuditClearRequestModal(false)}
                  className="h-9 px-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!auditClearReason.trim() || processingAuditClear}
                  className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  {processingAuditClear ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                  Submit Request
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* APPROVE / REJECT CLEAR AUDIT LOG MODAL */}
      {reviewingClearRequest && reviewClearAction && (
        <div className="fixed inset-0 z-[165] flex items-center justify-center p-4 bg-slate-900/50">
          <div className="bg-white dark:bg-slate-900 rounded-xl w-full max-w-md border border-slate-200/90 dark:border-slate-800 overflow-hidden">
            <div
              className={`px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between ${
                reviewClearAction === 'approve' ? 'bg-rose-50/60 dark:bg-rose-950/30' : 'bg-slate-50/70 dark:bg-slate-800/40'
              }`}
            >
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                  {reviewClearAction === 'approve' ? (
                    <AlertCircle size={15} className="text-rose-600 dark:text-rose-400" />
                  ) : (
                    <X size={15} className="text-slate-600 dark:text-slate-400" />
                  )}
                  {reviewClearAction === 'approve'
                    ? 'Approve & Clear All Audit Logs?'
                    : 'Reject Clear Audit Log Request'}
                </h3>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  Requested by {reviewingClearRequest.requestedByName}
                </p>
              </div>
              <button
                type="button"
                disabled={processingAuditClear}
                onClick={() => {
                  setReviewingClearRequest(null);
                  setReviewClearAction(null);
                  setReviewClearRemarks('');
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-white/60 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-5 space-y-4">
              {reviewClearAction === 'approve' ? (
                <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-900 dark:text-rose-300 leading-relaxed">
                  Approving this request will <strong>permanently delete all {auditLogs.length}</strong> finance audit log{' '}
                  {auditLogs.length === 1 ? 'entry' : 'entries'} for this school. This action cannot be undone.
                </div>
              ) : (
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  All existing audit logs will remain intact and unchanged.
                </div>
              )}
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300">
                <p className="font-semibold text-slate-900 dark:text-white mb-0.5">Requester&apos;s Reason</p>
                <p>{reviewingClearRequest.reason}</p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  Approval / Rejection Remarks <span className="text-slate-400 font-normal">(optional)</span>
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={reviewClearRemarks}
                  onChange={e => setReviewClearRemarks(e.target.value)}
                  placeholder="Add notes for the request history record..."
                  className="w-full p-2.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex justify-end gap-2">
              <button
                type="button"
                disabled={processingAuditClear}
                onClick={() => {
                  setReviewingClearRequest(null);
                  setReviewClearAction(null);
                  setReviewClearRemarks('');
                }}
                className="h-9 px-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={processingAuditClear}
                onClick={handleConfirmReviewAuditClear}
                className={`h-9 px-4 rounded-lg text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                  reviewClearAction === 'approve'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-slate-800 hover:bg-slate-900'
                }`}
              >
                {processingAuditClear ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : reviewClearAction === 'approve' ? (
                  <CheckCircle size={13} />
                ) : (
                  <X size={13} />
                )}
                {reviewClearAction === 'approve' ? 'Approve & Clear All Logs' : 'Confirm Reject'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
