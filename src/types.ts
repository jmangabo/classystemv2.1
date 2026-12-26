/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface GradeComponent {
  scores: number[];
  maxScores: number[];
  names?: string[];
}

export interface MonthlyAttendance {
  present: number;
  absent: number;
}

export interface DailyAttendance {
  [day: number]: boolean;
}

export interface AttendanceScanLog {
  id: string;
  studentId: string;
  studentName: string;
  lrn: string;
  sectionId: string;
  sectionName: string;
  gradeLevel?: number;
  schoolId?: string;
  schoolYear?: string;
  scanDate: string; // YYYY-MM-DD
  scanTime: string; // HH:mm:ss AM/PM or 12-hour format
  scanType: 'IN' | 'OUT';
  personType?: 'student' | 'teacher';
  dtrSlot?: 'AM_IN' | 'AM_OUT' | 'PM_IN' | 'PM_OUT';
  period?: 'AM' | 'PM';
  employeeId?: string;
  position?: string;
  timestamp: string; // ISO string
  scannedBy?: string;
  status?: 'On Time' | 'Late' | 'Regular' | 'Early Leave';
  remarks?: string;
  smsStatus?: 'sending' | 'sent' | 'not_configured' | 'no_contact' | 'invalid_number' | 'skipped' | 'failed';
  smsRecipient?: string;
  smsProvider?: string;
  smsSentAt?: string;
  smsError?: string;
}

export interface TermData {
  writtenWorks: GradeComponent; // Max 5
  performanceTasks: GradeComponent; // Max 5
  summativeTests: GradeComponent; // 2
  termExam: { score: number; maxScore: number }; // 1
}

export type TermNumber = 1 | 2 | 3 | 4;

export type RatedValue = string;

export interface ObservedValues {
  [term: number]: {
    [statementId: string]: RatedValue;
  };
}

export interface Eligibility {
  type?: 'Elementary School Completer' | 'High School Completer' | 'Junior High School Completer' | 'PEPT Passer' | 'ALS A & E Passer' | 'Others';
  genAvg?: string;
  citation?: string;
  elemSchoolName?: string;
  elemSchoolId?: string;
  elemSchoolAddress?: string;
  elemCompletionDate?: string;
  peptRating?: string;
  peptDate?: string;
  alsRating?: string;
  alsCenterInfo?: string;
  othersSpecify?: string;
  hsSchoolName?: string;
  hsSchoolAddress?: string;
  hsCompletionDate?: string;
  jhsSchoolName?: string;
  jhsSchoolAddress?: string;
  jhsCompletionDate?: string;
}

export interface Student {
  id: string;
  name: string;
  lastName?: string;
  firstName?: string;
  middleName?: string;
  extension?: string;
  studentNumber: string;
  email?: string;
  lrn?: string;
  sectionId?: string;
  sectionName?: string;
  gradeLevel?: number;
  birthdate?: string;
  birthplace?: string;
  dateOfFirstAttendance?: string;
  age?: number;
  sex?: 'Male' | 'Female';
  address?: string;
  fatherName?: string;
  motherName?: string;
  guardianName?: string;
  guardianRelationship?: string;
  primaryContact?: 'father' | 'mother' | 'guardian';
  contactNumber?: string;
  photo?: string;
  attendance?: {
    [month: string]: MonthlyAttendance;
  };
  dailyAttendance?: {
    [month: string]: DailyAttendance;
  };
  observedValues?: ObservedValues;
  signatures?: {
    [term in TermNumber]?: string;
  };
  publishGrades?: {
    [term in TermNumber]?: boolean;
  };
  parentSignatureEnabled?: {
    [term in TermNumber]?: boolean;
  };
  grades?: {
    [subjectId: string]: {
      [term in TermNumber]?: TermData;
    }
  };
  weight?: number; // kg
  height?: number; // cm
  bmi?: number;
  nutritionalStatus?: {
    bmiCategory?: string;
    heightForAge?: string;
    weightForAge?: string;
  };
  sf9CardUnlocked?: boolean;
  adviserSignature?: string;
  siblingIds?: string[];
  excludedSiblingIds?: string[];
  status?: 'Active' | 'Regular' | 'Irregular' | 'Transferred Out' | 'Dropped Out' | 'Retained' | 'Promoted';
  dropoutDate?: string;
  dropoutReason?: string;
  isTransferredIn?: boolean;
  eligibility?: Eligibility;
  enrolledSubjectIds?: string[];
  tleEnrollmentTerms?: Record<string, string>;
}

export interface Subject {
  id: string;
  sectionId?: string;
  group: 
    | 'SHS Core Subjects, Other SHS Academic Electives'
    | 'SHS Field Exposure, Arts Apprenticeship, Creative Production and Innovation'
    | 'SHS Arts, Sports, Health and Wellness Electives'
    | 'SHS Research Electives and Design and Innovation'
    | 'SHS TechPro Electives'
    | 'SHS Work Immersion'
    | 'Revised K-10 Curriculum';
  name: string;
  gradeLevel: number;
  subjectType: 'CORE' | 'ELECTIVE' | 'APPLIED' | 'SPECIALIZED';
  teacherEmail?: string;
  wwWeight: number;
  ptWeight: number;
  taWeight: number;
  order?: number;
  offeredTerms?: TermNumber[];
  finalizedTerms?: TermNumber[];
  isZeroBasedGrading?: boolean;
  unit?: number;
}

export const DEFAULT_TERM_DATA: TermData = {
  writtenWorks: { scores: [], maxScores: [] },
  performanceTasks: { scores: [], maxScores: [] },
  summativeTests: { scores: [], maxScores: [] },
  termExam: { score: 0, maxScore: 0 }
};

export interface School {
  id?: string;
  name: string;
  schoolId: string;
  headOfSchool: string;
  region?: string;
  division?: string;
  district?: string;
  schoolLogo?: string;
  depEdLogo?: string;
  schoolSignature?: string;
  createdAt?: string;
  isFinalized?: boolean;
}

export interface AralClass {
  id: string;
  name: string; // e.g., "Class 1", "Class 2"
  gradeLevel: number;
  schoolId: string;
  schoolYear: string;
  adviserName?: string;
  adviserEmail?: string;
  studentIds: string[];
  targetSubject?: string;
}

export interface Section {
  id: string;
  name: string;
  gradeLevel: number;
  adviserName: string;
  adviserEmail?: string;
  createdBy: string;
  region: string;
  division: string;
  district: string;
  schoolName: string;
  schoolId: string;
  schoolYear: string;
  headOfSchool?: string;
  teacherId?: string;
  teacherSubjects?: string[];
  learnerIdentified?: number;
  aralLearnerIds?: string[];
  signatureEnabled?: {
    [term in TermNumber]?: boolean;
  };
  deletionStatus?: 'pending' | 'approved' | 'rejected';
  deletionRequestedBy?: string;
  disapprovalReason?: string;
  deletionReason?: string;
  isFinalized?: boolean;
  globalSubjectIds?: string[];
  subjectTeachers?: Record<string, string>;
}

import type { SystemThemeSettings } from './components/ThemeCustomizerModal';

export type AdminDesignation = 'ADAS' | 'AO' | 'PDO' | 'PO' | 'Bookkeeper' | 'Disbursing Officer' | 'Property Custodian' | 'BAC Secretariat' | 'Other';

export interface UserProfile {
  uid: string;
  email: string;
  role: 'admin' | 'teacher' | 'student' | 'system_admin' | 'school_head' | 'guidance_designate' | 'admin_staff';
  adminDesignation?: AdminDesignation;
  displayName?: string;
  lrn?: string; // For student users to link to their record
  dtrId?: string; // Biometric / DTR employee ID for auto-loading Daily Time Records
  schoolId?: string;
  approvalStatus?: 'pending' | 'approved' | 'rejected';
  expiresAt?: string;
  themeSettings?: SystemThemeSettings;
}

export interface Course {
  name: string;
  code: string;
  instructor: string;
  section: string;
  termWeight: {
    written: number;
    performance: number;
    summative: number;
    exam: number;
  };
}

export interface AnecdotalRecord {
  id: string;
  studentId: string;
  studentName: string;
  sectionId: string;
  sectionName: string;
  subjectId?: string;
  subjectName?: string;
  date: string; // YYYY-MM-DD
  time?: string; // HH:MM
  category: 'behavioral' | 'academic' | 'social' | 'attendance' | 'other';
  observation: string;
  actionTaken: string;
  createdBy: string; // User email or UID
  createdByName?: string; // User display name
  schoolId?: string;
  createdAt: string; // ISO DateTime
  // New fields
  parentConferenceDetails?: string;
  recommendations?: string;
  status?: 'Pending' | 'Ongoing' | 'Resolved';
  guidancePersonnelName?: string;
  documents?: string[];
  behaviorLevel?: 'level1' | 'level2' | 'level3';
}

export interface PTAFee {
  id: string;
  name: string;
  amount: number;
  description?: string;
  schoolYear: string;
  semester: '1st Semester' | '2nd Semester' | 'Full Year';
  status: 'active' | 'inactive';
  isVoluntary: boolean;
  allowSiblingCoverage?: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt?: string;
  schoolId: string;
}

export interface PTAPayment {
  id: string;
  studentId: string;
  studentName: string;
  lrn: string;
  sectionId: string;
  sectionName: string;
  gradeLevel: number;
  feeId: string;
  feeName: string;
  amountPaid: number;
  paymentDate: string; // YYYY-MM-DD
  orNumber: string;
  collectorName: string;
  collectorEmail: string;
  schoolYear: string;
  remarks?: string;
  coveredBySibling?: boolean;
  coveredSiblings?: { id: string; name: string; lrn?: string; sectionName?: string; gradeLevel?: number }[];
  coveredBySiblingPayeeId?: string;
  coveredBySiblingPayeeName?: string;
  schoolId: string;
  createdAt: string; // ISO DateTime
}

export interface PTAAuditLog {
  id: string;
  actionType: 'fee_setup_create' | 'fee_setup_update' | 'payment_record' | 'payment_void' | 'settlement' | 'system_action';
  details: string;
  performedByEmail: string;
  performedByName: string;
  timestamp: string; // ISO DateTime
  schoolId: string;
}

// ==========================================
// DepEd School Finance, MOOE & Liquidation
// ==========================================

export type DepEdFundSource =
  | 'MOOE - Regular'
  | 'MOOE - Supplemental'
  | 'SBFP'
  | 'Canteen Fund'
  | 'IGP'
  | 'Special Education Fund (SEF)'
  | 'Donated / Grants'
  | 'Other School Funds';

export type DepEdFinancialFormType =
  | 'LR'   // Liquidation Report (Appendix 44)
  | 'DV'   // Disbursement Voucher (Appendix 32)
  | 'PR'   // Purchase Request (Appendix 60)
  | 'AOQ'  // Abstract of Quotations / Canvass
  | 'PO'   // Purchase Order (Appendix 61)
  | 'IAR'  // Inspection & Acceptance Report (Appendix 62)
  | 'RIS'  // Requisition and Issue Slip (Appendix 63)
  | 'RER'  // Reimbursement Expense Receipt (Appendix 46)
  | 'CDR'; // Cash Disbursement Register (Appendix 36)

export type FinancialFormStatus = 'Draft' | 'Submitted' | 'Reviewed' | 'Approved' | 'Returned';

export interface MOOEAllotment {
  id: string;
  schoolId: string;
  fiscalYear: string; // e.g., "2026"
  schoolYear: string;
  month: string; // e.g., "Annual" or "January".."December"
  fundSource: DepEdFundSource;
  category: string; // e.g., "Office Supplies", "Electricity", etc.
  uacsCode?: string;
  allottedAmount: number;
  releasedAmount: number;
  referenceNo?: string; // Sub-ARO / SARO / Check No.
  remarks?: string;
  createdBy: string;
  createdByName?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface FinancialFormLineItem {
  id: string;
  date?: string;
  orNo?: string;
  stockNo?: string;
  unit?: string;
  supplierOrPayee?: string;
  description: string;
  category: string;
  uacsCode?: string;
  quantity?: number;
  unitCost?: number;
  amount: number;
  // Optional AOQ 3-supplier quotes
  quote1?: number;
  quote2?: number;
  quote3?: number;
  // Optional IAR inspection status
  inspectionStatus?: 'Complete' | 'Partial' | 'Rejected';
  // Optional RIS issued qty / remarks
  issuedQuantity?: number;
  remarks?: string;
}

export interface SchoolFinancialForm {
  id: string;
  schoolId: string;
  schoolName?: string;
  division?: string;
  schoolYear: string;
  fiscalYear: string;
  formType: DepEdFinancialFormType;
  referenceNo: string; // Serial No. / LR No. / DV No. / PR No. / PO No. / IAR No. / RIS No.
  date: string; // YYYY-MM-DD
  period?: string; // e.g. "December 2026"
  fundSource: DepEdFundSource;
  responsibilityCenter?: string;
  requestedByName?: string; // Teacher / Staff / Head requesting materials
  requestedByUnit?: string; // e.g. "Grade 7", "Science Dept", "Entire School"
  payee?: string;
  payeeAddress?: string;
  tin?: string;
  modeOfPayment?: 'MDS Check' | 'Commercial Check' | 'ADA' | 'Cash' | 'Petty Cash';
  purpose: string;
  cashAdvanceAmount?: number;
  totalAmount: number; // Auto-sum of items
  withholdingTax?: number;
  deductions?: number;
  netAmount?: number;
  amountRefunded?: number;
  amountReimbursed?: number;
  linkedRefNo?: string; // e.g. PR Ref for AOQ/PO, PO No. for IAR
  supplier1Name?: string;
  supplier2Name?: string;
  supplier3Name?: string;
  awardedSupplier?: string;
  placeOfDelivery?: string;
  deliveryTerm?: string;
  paymentTerm?: string;
  inspectionResult?: 'Complete' | 'Partial' | 'Rejected';
  items: FinancialFormLineItem[];
  preparedByName?: string;
  preparedByDesignation?: string;
  certifiedByName?: string;
  certifiedByDesignation?: string;
  approvedByName?: string;
  approvedByDesignation?: string;
  status: FinancialFormStatus;
  reviewRemarks?: string;
  isPurchased?: boolean;
  purchasedAt?: string;
  purchasedByName?: string;
  isLiquidated?: boolean;
  liquidatedAt?: string;
  liquidatedByName?: string;
  liquidationOrNo?: string;
  liquidationOrDate?: string;
  createdBy: string; // uid or email
  createdByEmail: string;
  createdByName?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface SchoolFinanceAuditLog {
  id: string;
  schoolId: string;
  actionType:
    | 'allotment_create'
    | 'allotment_update'
    | 'allotment_delete'
    | 'form_create'
    | 'form_update'
    | 'form_submit'
    | 'form_approve'
    | 'form_return'
    | 'form_delete'
    | 'form_fulfillment_update'
    | 'assignment_update'
    | 'audit_clear_request'
    | 'audit_clear_approved'
    | 'audit_clear_rejected';
  formType?: string;
  referenceNo?: string;
  details: string;
  performedByEmail: string;
  performedByName: string;
  timestamp: string;
}

export interface SchoolFinanceAuditClearRequest {
  id: string;
  schoolId: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  reason: string;
  requestedLogCount: number;
  clearedLogCount?: number;
  requestedByUid: string;
  requestedByEmail: string;
  requestedByName: string;
  requestedAt: string;
  reviewedByUid?: string;
  reviewedByEmail?: string;
  reviewedByName?: string;
  reviewedByRole?: string;
  reviewRemarks?: string;
  reviewedAt?: string;
}

// ==========================================
// Administrative Tasks (ADAS, AO, PDO)
// ==========================================

export type AdminTaskTrack = 'ADAS' | 'AO' | 'PDO' | 'General';

export type AdminTaskStatus = 'Pending' | 'In Progress' | 'For Review' | 'Completed';

export type AdminTaskPriority = 'Low' | 'Medium' | 'High' | 'Urgent';

export interface AdminTask {
  id: string;
  schoolId: string;
  schoolYear?: string;
  title: string;
  description?: string;
  track: AdminTaskTrack;
  category: string;
  priority: AdminTaskPriority;
  status: AdminTaskStatus;
  recurrence: 'One-time' | 'Weekly' | 'Monthly' | 'Quarterly' | 'Annual';
  dueDate?: string; // YYYY-MM-DD
  assignedToEmail?: string;
  assignedToName?: string;
  linkedReference?: string; // e.g., LR-2026-12, SF7, AIP
  accomplishmentNotes?: string;
  completedAt?: string;
  createdBy: string; // uid
  createdByEmail: string;
  createdByName?: string;
  createdAt: string;
  updatedAt?: string;
}
