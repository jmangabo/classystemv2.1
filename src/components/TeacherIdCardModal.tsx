import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'react-qr-code';
import html2canvas from 'html2canvas-pro';
import {
  X,
  Printer,
  Download,
  IdCard,
  Check,
  QrCode,
  ShieldCheck,
  Loader2,
  AlertCircle,
  Palette
} from 'lucide-react';
import { School, UserProfile } from '../types';

export type TeacherIdThemeKey = 'navy' | 'indigo' | 'emerald' | 'slate';

interface ThemePreset {
  label: string;
  headerBg: string;
  accentBg: string;
  accentText: string;
  border: string;
  badgeBg: string;
  badgeText: string;
  dot: string;
}

const THEME_PRESETS: Record<TeacherIdThemeKey, ThemePreset> = {
  navy: {
    label: 'DepEd Navy',
    headerBg: '#0f294a',
    accentBg: '#1e3a8a',
    accentText: '#1e3a8a',
    border: '#1e3a8a',
    badgeBg: '#e0e7ff',
    badgeText: '#1e3a8a',
    dot: '#0f294a'
  },
  indigo: {
    label: 'Royal Indigo',
    headerBg: '#312e81',
    accentBg: '#4f46e5',
    accentText: '#4338ca',
    border: '#4f46e5',
    badgeBg: '#eef2ff',
    badgeText: '#3730a3',
    dot: '#4f46e5'
  },
  emerald: {
    label: 'Emerald',
    headerBg: '#064e3b',
    accentBg: '#059669',
    accentText: '#047857',
    border: '#059669',
    badgeBg: '#d1fae5',
    badgeText: '#065f46',
    dot: '#059669'
  },
  slate: {
    label: 'Slate',
    headerBg: '#0f172a',
    accentBg: '#334155',
    accentText: '#1e293b',
    border: '#334155',
    badgeBg: '#f1f5f9',
    badgeText: '#1e293b',
    dot: '#0f172a'
  }
};

export interface TeacherIdSchoolInfo extends Partial<School> {
  logo?: string;
  principalSignature?: string;
  contactNumber?: string;
}

interface TeacherIdCardModalProps {
  isOpen: boolean;
  onClose: () => void;
  users: UserProfile[];
  initialSelectedUid?: string | null;
  school?: TeacherIdSchoolInfo | null;
  schoolYear?: string;
  advisoryMap?: Record<string, string[]>;
}

const formatRoleLabel = (user: UserProfile): string => {
  if (user.role === 'admin_staff' && user.adminDesignation) {
    return `${user.adminDesignation} • Admin Staff`;
  }
  switch (user.role) {
    case 'teacher':
      return 'FACULTY / TEACHER';
    case 'school_head':
      return 'SCHOOL HEAD / PRINCIPAL';
    case 'guidance_designate':
      return 'GUIDANCE DESIGNATE';
    case 'admin_staff':
      return 'ADMINISTRATIVE STAFF';
    case 'system_admin':
      return 'SYSTEM ADMINISTRATOR';
    case 'admin':
      return 'ADMINISTRATOR';
    default:
      return String(user.role || 'PERSONNEL').replace(/_/g, ' ').toUpperCase();
  }
};

const getQrPayload = (user: UserProfile): string => {
  const dtr = String(user.dtrId || '').trim();
  if (dtr) return dtr;
  return String(user.uid || user.email || '').trim();
};

const getUserPhoto = (user: UserProfile): string => {
  const raw = (user as any)?.photoURL || (user as any)?.photo || '';
  return typeof raw === 'string' ? raw : '';
};

const getInitials = (user: UserProfile): string => {
  const name = String(user.displayName || user.email || 'T').trim();
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
};

interface CardFaceProps {
  user: UserProfile;
  school?: TeacherIdSchoolInfo | null;
  schoolYear?: string;
  theme: ThemePreset;
  advisoryNames?: string[];
  compactPrint?: boolean;
}

const TeacherIdFrontFace: React.FC<CardFaceProps> = ({
  user,
  school,
  schoolYear,
  theme,
  compactPrint = false
}) => {
  const qrValue = getQrPayload(user);
  const photo = getUserPhoto(user);
  const displayName = (user.displayName || user.email || 'Unnamed Staff').toUpperCase();
  const schoolName = (school?.name || 'DepEd Public School').toUpperCase();
  const regionDivision = [school?.region, school?.division].filter(Boolean).join(' • ') || 'Department of Education';

  return (
    <div
      className="relative flex flex-col overflow-hidden rounded-[12px] bg-white text-slate-900 select-none"
      style={{
        width: compactPrint ? '54mm' : '280px',
        height: compactPrint ? '85.6mm' : '444px',
        border: `1.5px solid ${theme.border}`,
        boxShadow: compactPrint ? 'none' : '0 16px 40px -16px rgba(15, 23, 42, 0.35)',
        WebkitPrintColorAdjust: 'exact',
        printColorAdjust: 'exact'
      }}
    >
      {/* Header Band — natural flow height so long school names never overlap */}
      <div
        className="shrink-0 flex flex-col items-center text-center text-white"
        style={{
          backgroundColor: theme.headerBg,
          padding: compactPrint ? '2.2mm 2.4mm 1.8mm' : '12px 14px 10px',
          gap: compactPrint ? '1.3mm' : '7px'
        }}
      >
        <div
          className="flex items-center w-full"
          style={{ gap: compactPrint ? '1.6mm' : '9px' }}
        >
          {school?.logo ? (
            <img
              src={school.logo}
              alt="School Logo"
              className="rounded-full bg-white object-cover border border-white/60 shrink-0"
              style={{
                width: compactPrint ? '8.5mm' : '38px',
                height: compactPrint ? '8.5mm' : '38px'
              }}
              referrerPolicy="no-referrer"
            />
          ) : (
            <div
              className="rounded-full bg-white/15 border border-white/40 flex items-center justify-center font-black shrink-0"
              style={{
                width: compactPrint ? '8.5mm' : '38px',
                height: compactPrint ? '8.5mm' : '38px'
              }}
            >
              <ShieldCheck size={compactPrint ? 13 : 18} />
            </div>
          )}
          <div className="min-w-0 flex-1 text-left" style={{ lineHeight: 1.2 }}>
            <p
              className="font-semibold uppercase tracking-wide opacity-85"
              style={{
                fontSize: compactPrint ? '4.1pt' : '7.5px',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis'
              }}
            >
              {regionDivision}
            </p>
            <p
              className="font-black uppercase tracking-tight"
              style={{
                fontSize: compactPrint ? '5.7pt' : '10.5px',
                lineHeight: 1.18,
                marginTop: compactPrint ? '0.4mm' : '2px',
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
                wordBreak: 'break-word'
              }}
            >
              {schoolName}
            </p>
            {school?.schoolId && (
              <p
                className="font-mono opacity-85"
                style={{
                  fontSize: compactPrint ? '4.1pt' : '7.5px',
                  marginTop: compactPrint ? '0.3mm' : '2px'
                }}
              >
                School ID: {school.schoolId}
              </p>
            )}
          </div>
        </div>
        <div
          className="w-full rounded-sm font-black uppercase tracking-[0.16em] text-center"
          style={{
            backgroundColor: 'rgba(255,255,255,0.16)',
            fontSize: compactPrint ? '4.5pt' : '8px',
            lineHeight: 1.2,
            padding: compactPrint ? '0.7mm 1mm' : '3px 6px'
          }}
        >
          Personnel Identification Card
        </div>
      </div>

      {/* Gold/Accent Stripe */}
      <div
        className="shrink-0"
        style={{ height: compactPrint ? '0.9mm' : '4px', backgroundColor: '#f59e0b', width: '100%' }}
      />

      {/* Body — balanced spacing to avoid any vertical overlap */}
      <div
        className="flex-1 min-h-0 flex flex-col items-center justify-between text-center bg-white"
        style={{
          padding: compactPrint ? '1.5mm 2mm' : '8px 12px 8px',
          gap: compactPrint ? '0.8mm' : '4px'
        }}
      >
        {/* Photo */}
        <div
          className="rounded-xl overflow-hidden border-2 shadow-sm bg-slate-100 flex items-center justify-center shrink-0"
          style={{
            width: compactPrint ? '15mm' : '70px',
            height: compactPrint ? '15mm' : '70px',
            borderColor: theme.border
          }}
        >
          {photo ? (
            <img
              src={photo}
              alt={user.displayName || 'Teacher'}
              className="w-full h-full object-cover"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div
              className="w-full h-full flex items-center justify-center font-black text-white"
              style={{
                backgroundColor: theme.accentBg,
                fontSize: compactPrint ? '11pt' : '24px'
              }}
            >
              {getInitials(user)}
            </div>
          )}
        </div>

        {/* Name & Role */}
        <div className="w-full min-w-0 flex flex-col items-center" style={{ gap: compactPrint ? '0.5mm' : '3px' }}>
          <p
            className="font-black text-slate-900 px-0.5 w-full"
            style={{
              fontSize: compactPrint ? '6.8pt' : '13px',
              lineHeight: 1.15,
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
              wordBreak: 'break-word'
            }}
          >
            {displayName}
          </p>
          <span
            className="inline-block rounded-md font-extrabold uppercase tracking-wider max-w-full truncate"
            style={{
              backgroundColor: theme.badgeBg,
              color: theme.badgeText,
              fontSize: compactPrint ? '4.5pt' : '8.5px',
              lineHeight: 1.2,
              padding: compactPrint ? '0.6mm 1.8mm' : '3px 9px'
            }}
          >
            {formatRoleLabel(user)}
          </span>
        </div>

        {/* QR Code Box */}
        <div className="flex flex-col items-center w-full shrink-0" style={{ gap: compactPrint ? '0.5mm' : '3px' }}>
          <div
            className="bg-white rounded-lg border border-slate-200 flex items-center justify-center shadow-2xs"
            style={{ padding: compactPrint ? '1mm' : '6px' }}
          >
            <QRCode
              value={qrValue}
              size={compactPrint ? 88 : 136}
              level="M"
              bgColor="#FFFFFF"
              fgColor="#0f172a"
              style={{
                width: compactPrint ? '23mm' : '136px',
                height: compactPrint ? '23mm' : '136px',
                display: 'block'
              }}
            />
          </div>
          <div className="leading-tight w-full min-w-0 px-1">
            <p
              className="font-black uppercase tracking-[0.14em] text-slate-400"
              style={{ fontSize: compactPrint ? '4pt' : '7.5px' }}
            >
              {user.dtrId ? 'DTR / Employee ID' : 'Account ID (QR)'}
            </p>
            <p
              className="font-mono font-black text-slate-900 truncate w-full"
              style={{ fontSize: compactPrint ? '5.6pt' : '11px' }}
            >
              {qrValue}
            </p>
          </div>
        </div>
      </div>

      {/* Footer Band */}
      <div
        className="shrink-0 w-full px-2.5 text-white flex items-center justify-between font-bold uppercase tracking-wider"
        style={{
          backgroundColor: theme.headerBg,
          height: compactPrint ? '5mm' : '24px',
          fontSize: compactPrint ? '4.4pt' : '8.5px'
        }}
      >
        <span>{schoolYear ? `SY ${schoolYear}` : 'Official ID'}</span>
        <span>Scan for DTR</span>
      </div>
    </div>
  );
};

const TeacherIdBackFace: React.FC<CardFaceProps> = ({
  user,
  school,
  schoolYear,
  theme,
  advisoryNames = [],
  compactPrint = false
}) => {
  const qrValue = getQrPayload(user);
  const schoolName = school?.name || 'DepEd Public School';

  return (
    <div
      className="relative flex flex-col overflow-hidden rounded-[12px] bg-white text-slate-800 select-none"
      style={{
        width: compactPrint ? '54mm' : '280px',
        height: compactPrint ? '85.6mm' : '444px',
        border: `1.5px solid ${theme.border}`,
        boxShadow: compactPrint ? 'none' : '0 16px 40px -16px rgba(15, 23, 42, 0.35)',
        WebkitPrintColorAdjust: 'exact',
        printColorAdjust: 'exact'
      }}
    >
      {/* Top Strip */}
      <div
        className="shrink-0 w-full px-3 py-2 text-center text-white font-black uppercase tracking-[0.16em]"
        style={{
          backgroundColor: theme.headerBg,
          fontSize: compactPrint ? '5.2pt' : '9px',
          padding: compactPrint ? '2mm 2.5mm' : '10px 14px'
        }}
      >
        Official Identification
      </div>
      <div
        className="shrink-0"
        style={{ height: compactPrint ? '0.8mm' : '4px', backgroundColor: '#f59e0b', width: '100%' }}
      />

      <div
        className="flex-1 min-h-0 flex flex-col justify-between text-left"
        style={{ padding: compactPrint ? '2.2mm 2.6mm' : '14px 16px' }}
      >
        {/* Details */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: compactPrint ? '1.3mm' : '8px' }}>
          <div>
            <p className="font-bold uppercase tracking-wider text-slate-400" style={{ fontSize: compactPrint ? '4.2pt' : '7.5px' }}>
              Official Email
            </p>
            <p className="font-semibold text-slate-800 break-all leading-tight" style={{ fontSize: compactPrint ? '5.3pt' : '10px' }}>
              {user.email}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-100">
            <div>
              <p className="font-bold uppercase tracking-wider text-slate-400" style={{ fontSize: compactPrint ? '4.2pt' : '7.5px' }}>
                School Year
              </p>
              <p className="font-bold text-slate-800" style={{ fontSize: compactPrint ? '5.3pt' : '10px' }}>
                {schoolYear || 'Active SY'}
              </p>
            </div>
            <div>
              <p className="font-bold uppercase tracking-wider text-slate-400" style={{ fontSize: compactPrint ? '4.2pt' : '7.5px' }}>
                Status
              </p>
              <p className="font-bold text-emerald-700 uppercase" style={{ fontSize: compactPrint ? '5.3pt' : '10px' }}>
                {user.approvalStatus === 'approved' ? 'Active' : (user.approvalStatus || 'Active')}
              </p>
            </div>
          </div>
          {advisoryNames.length > 0 && (
            <div className="pt-1 border-t border-slate-100">
              <p className="font-bold uppercase tracking-wider text-slate-400" style={{ fontSize: compactPrint ? '4.2pt' : '7.5px' }}>
                Advisory Class
              </p>
              <p className="font-bold text-slate-800 leading-tight line-clamp-2" style={{ fontSize: compactPrint ? '5.3pt' : '10px' }}>
                {advisoryNames.join(', ')}
              </p>
            </div>
          )}
          <div className="pt-1 border-t border-slate-100">
            <p className="font-bold uppercase tracking-wider text-slate-400" style={{ fontSize: compactPrint ? '4.2pt' : '7.5px' }}>
              Station / School
            </p>
            <p className="font-bold text-slate-800 leading-tight line-clamp-2" style={{ fontSize: compactPrint ? '5.3pt' : '10px' }}>
              {schoolName}
            </p>
            {school?.district && (
              <p className="text-slate-500 leading-tight" style={{ fontSize: compactPrint ? '4.6pt' : '8.5px' }}>
                District of {school.district}
              </p>
            )}
          </div>
        </div>

        {/* Verification Mini QR */}
        <div
          className="rounded-lg bg-slate-50 border border-slate-200 flex items-center shrink-0"
          style={{ padding: compactPrint ? '1.4mm' : '9px', gap: compactPrint ? '1.6mm' : '10px' }}
        >
          <div className="bg-white rounded border border-slate-200 shrink-0" style={{ padding: compactPrint ? '0.8mm' : '5px' }}>
            <QRCode
              value={qrValue}
              size={compactPrint ? 54 : 74}
              level="M"
              bgColor="#FFFFFF"
              fgColor="#0f172a"
              style={{
                width: compactPrint ? '14mm' : '74px',
                height: compactPrint ? '14mm' : '74px',
                display: 'block'
              }}
            />
          </div>
          <div className="min-w-0 leading-snug">
            <p className="font-black uppercase tracking-wider text-slate-700" style={{ fontSize: compactPrint ? '4.6pt' : '8.5px' }}>
              DTR Quick-Scan QR
            </p>
            <p className="text-slate-500" style={{ fontSize: compactPrint ? '4.3pt' : '8px' }}>
              Present at the school ID scanner to record AM/PM Time In &amp; Time Out.
            </p>
          </div>
        </div>

        {/* Notice & Principal Signature */}
        <div className="text-center shrink-0" style={{ display: 'flex', flexDirection: 'column', gap: compactPrint ? '1.6mm' : '10px' }}>
          <p className="text-slate-500 italic leading-snug" style={{ fontSize: compactPrint ? '4.3pt' : '8px' }}>
            This ID card is non-transferable and remains the property of {schoolName}. If found, please return to the School Office.
          </p>
          <div className="flex flex-col items-center">
            {school?.principalSignature && (
              <img
                src={school.principalSignature}
                alt="School Head Signature"
                className="mx-auto object-contain mb-0.5"
                style={{ maxHeight: compactPrint ? '7mm' : '26px' }}
                referrerPolicy="no-referrer"
              />
            )}
            <div className="border-t border-slate-700 w-[82%] pt-0.5">
              <p className="font-black uppercase text-slate-900 truncate" style={{ fontSize: compactPrint ? '5.3pt' : '9.5px' }}>
                {school?.headOfSchool || 'School Head / Principal'}
              </p>
              <p className="font-semibold uppercase tracking-wider text-slate-500" style={{ fontSize: compactPrint ? '4.2pt' : '7.5px' }}>
                Authorized Signatory
              </p>
            </div>
          </div>
        </div>
      </div>

      <div
        className="shrink-0 w-full text-center text-white font-bold uppercase tracking-[0.14em] flex items-center justify-center"
        style={{
          backgroundColor: theme.headerBg,
          height: compactPrint ? '5mm' : '24px',
          fontSize: compactPrint ? '4.3pt' : '8px'
        }}
      >
        Authorized Personnel Only
      </div>
    </div>
  );
};

export const TeacherIdCardModal: React.FC<TeacherIdCardModalProps> = ({
  isOpen,
  onClose,
  users,
  initialSelectedUid = null,
  school,
  schoolYear,
  advisoryMap = {}
}) => {
  const staffUsers = useMemo(
    () => users.filter(u => u.role !== 'student'),
    [users]
  );

  const [selectedUids, setSelectedUids] = useState<string[]>(() => {
    if (initialSelectedUid) return [initialSelectedUid];
    return staffUsers.slice(0, 1).map(u => u.uid);
  });
  const [themeKey, setThemeKey] = useState<TeacherIdThemeKey>('navy');
  const [includeBack, setIncludeBack] = useState<boolean>(true);
  const [isDownloading, setIsDownloading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const previewCardRef = useRef<HTMLDivElement | null>(null);

  // Sync selection whenever opened with a specific teacher
  React.useEffect(() => {
    if (!isOpen) return;
    setNotice(null);
    if (initialSelectedUid) {
      setSelectedUids([initialSelectedUid]);
    } else if (staffUsers.length > 0) {
      setSelectedUids(staffUsers.map(u => u.uid));
    }
  }, [isOpen, initialSelectedUid, staffUsers.length]);

  if (!isOpen) return null;

  const theme = THEME_PRESETS[themeKey];
  const selectedUsers = staffUsers.filter(u => selectedUids.includes(u.uid));
  const previewUser = selectedUsers[0] || staffUsers[0] || null;
  const allSelected = staffUsers.length > 0 && selectedUsers.length === staffUsers.length;
  const missingDtrCount = selectedUsers.filter(u => !String(u.dtrId || '').trim()).length;

  const toggleUser = (uid: string) => {
    setSelectedUids(prev => (prev.includes(uid) ? prev.filter(id => id !== uid) : [...prev, uid]));
  };

  const toggleAll = () => {
    if (allSelected) {
      setSelectedUids([]);
    } else {
      setSelectedUids(staffUsers.map(u => u.uid));
    }
  };

  const handlePrint = () => {
    if (selectedUsers.length === 0) {
      setNotice('Select at least one teacher or staff member to print.');
      return;
    }
    setNotice(null);
    // Allow React portal print container to settle before printing
    setTimeout(() => window.print(), 80);
  };

  const handleDownloadPng = async () => {
    if (!previewCardRef.current || !previewUser) return;
    setIsDownloading(true);
    setNotice(null);
    try {
      const canvas = await html2canvas(previewCardRef.current, {
        scale: 3,
        backgroundColor: '#f8fafc',
        useCORS: true
      });
      const link = document.createElement('a');
      const safeName = (previewUser.displayName || 'teacher').replace(/[^a-zA-Z0-9_-]+/g, '_');
      link.download = `Teacher_ID_${safeName}.png`;
      link.href = canvas.toDataURL('image/png');
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {
      setNotice('Could not generate PNG image. Please use Print / Save as PDF instead.');
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <>
      {/* Screen-only print stylesheet scoped to #teacher-id-print-root */}
      <style>{`
        @media print {
          body > *:not(#teacher-id-print-root) {
            display: none !important;
          }
          #teacher-id-print-root {
            display: block !important;
            position: static !important;
            width: 100% !important;
            background: #ffffff !important;
            padding: 6mm !important;
            margin: 0 !important;
          }
          .teacher-id-print-pair {
            break-inside: avoid;
            page-break-inside: avoid;
          }
        }
      `}</style>

      {/* Full-Screen Studio UI */}
      <div className="fixed inset-0 z-[140] bg-white flex flex-col overflow-hidden print:hidden">
        <div className="w-full h-full flex flex-col overflow-hidden">
          {/* Header */}
          <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm shrink-0">
                <IdCard size={20} />
              </div>
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-black text-slate-900 tracking-tight truncate">
                  Teacher &amp; Staff QR ID Card Studio
                </h3>
                <p className="text-xs text-slate-500 font-medium truncate">
                  Generate and print CR80 scannable ID cards for DTR Time In &amp; Time Out
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-xl border border-slate-200 bg-white flex items-center justify-center text-slate-500 hover:text-rose-600 hover:bg-rose-50 hover:border-rose-200 transition-colors cursor-pointer shrink-0"
              title="Close Studio"
            >
              <X size={20} />
            </button>
          </div>

          {/* Body Split */}
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
            {/* Left Sidebar: Staff Selector & Style */}
            <div className="lg:col-span-3 xl:col-span-3 border-b lg:border-b-0 lg:border-r border-slate-200 bg-slate-50/70 flex flex-col min-h-0 max-h-[34vh] lg:max-h-none">
              {/* Theme & Options */}
              <div className="p-4 border-b border-slate-200 space-y-3 shrink-0">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mb-2">
                    <Palette size={12} /> Card Theme
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(Object.keys(THEME_PRESETS) as TeacherIdThemeKey[]).map(key => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setThemeKey(key)}
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-2 transition-all cursor-pointer ${
                          themeKey === key
                            ? 'bg-white border-indigo-500 text-indigo-700 shadow-xs'
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: THEME_PRESETS[key].dot }} />
                        <span className="truncate">{THEME_PRESETS[key].label}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <label className="flex items-center justify-between gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                  <span>Include Back Side on Print</span>
                  <input
                    type="checkbox"
                    checked={includeBack}
                    onChange={(e) => setIncludeBack(e.target.checked)}
                    className="w-4 h-4 accent-indigo-600 rounded cursor-pointer"
                  />
                </label>
              </div>

              {/* Staff Checklist */}
              <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between bg-white shrink-0">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                  Selected: {selectedUsers.length} / {staffUsers.length}
                </span>
                <button
                  type="button"
                  onClick={toggleAll}
                  className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 cursor-pointer"
                >
                  {allSelected ? 'Clear All' : 'Select All'}
                </button>
              </div>
              <div className="flex-1 overflow-y-auto custom-scrollbar divide-y divide-slate-100">
                {staffUsers.length === 0 ? (
                  <p className="p-6 text-center text-xs text-slate-400 font-medium">
                    No teachers or staff found.
                  </p>
                ) : (
                  staffUsers.map(u => {
                    const checked = selectedUids.includes(u.uid);
                    return (
                      <button
                        key={u.uid}
                        type="button"
                        onClick={() => toggleUser(u.uid)}
                        className={`w-full px-4 py-2.5 text-left flex items-center gap-2.5 transition-colors cursor-pointer ${
                          checked ? 'bg-indigo-50/70' : 'hover:bg-slate-100/70'
                        }`}
                      >
                        <div className={`w-4.5 h-4.5 rounded border flex items-center justify-center shrink-0 transition-colors ${
                          checked ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-slate-300'
                        }`}>
                          {checked && <Check size={11} strokeWidth={3} />}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-slate-800 truncate">{u.displayName || u.email}</p>
                          <p className="text-[10px] text-slate-500 truncate font-mono">
                            {u.dtrId ? `DTR: ${u.dtrId}` : 'No DTR ID (uses UID)'} • {u.role.replace('_', ' ')}
                          </p>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right Preview Area */}
            <div className="lg:col-span-9 xl:col-span-9 flex flex-col min-h-0 overflow-y-auto custom-scrollbar bg-slate-100/80 p-5 sm:p-8">
              {notice && (
                <div className="mb-4 px-4 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-2 shrink-0">
                  <AlertCircle size={15} className="shrink-0" />
                  <span>{notice}</span>
                </div>
              )}

              {missingDtrCount > 0 && (
                <div className="mb-4 px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-medium flex items-start gap-2 shrink-0">
                  <QrCode size={15} className="shrink-0 mt-0.5 text-amber-600" />
                  <span>
                    {missingDtrCount === 1
                      ? 'This account does not have a DTR ID yet — the QR code uses their account UID and still scans properly in the ID Scanner.'
                      : `${missingDtrCount} selected accounts do not have a DTR ID yet — their QR codes use their account UID and still scan properly in the ID Scanner.`}
                  </span>
                </div>
              )}

              {!previewUser ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center py-12">
                  <IdCard size={40} className="text-slate-300 mb-3" />
                  <p className="text-sm font-bold text-slate-700">Select a teacher or staff member</p>
                  <p className="text-xs text-slate-400 mt-1">Check one or more names on the left to preview and print ID cards.</p>
                </div>
              ) : (
                <div className="flex flex-col items-center my-auto">
                  <div className="mb-3 flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <span>Previewing: {previewUser.displayName || previewUser.email}</span>
                    {selectedUsers.length > 1 && (
                      <span className="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-700 text-[10px]">
                        +{selectedUsers.length - 1} more on print sheet
                      </span>
                    )}
                  </div>

                  {/* Capture wrapper for single PNG download */}
                  <div
                    ref={previewCardRef}
                    className="flex flex-col sm:flex-row items-center justify-center gap-5 p-4 rounded-2xl"
                  >
                    <div className="flex flex-col items-center gap-1.5">
                      <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">Front</span>
                      <TeacherIdFrontFace
                        user={previewUser}
                        school={school}
                        schoolYear={schoolYear}
                        theme={theme}
                      />
                    </div>
                    {includeBack && (
                      <div className="flex flex-col items-center gap-1.5">
                        <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">Back</span>
                        <TeacherIdBackFace
                          user={previewUser}
                          school={school}
                          schoolYear={schoolYear}
                          theme={theme}
                          advisoryNames={advisoryMap[(previewUser.email || '').trim().toLowerCase()] || []}
                        />
                      </div>
                    )}
                  </div>

                  <p className="mt-2 text-[11px] text-slate-500 text-center">
                    Standard CR80 ID size (54 × 85.6 mm) • Ready to print, cut, laminate, and scan at the school ID Scanner.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Footer Actions */}
          <div className="px-5 py-3.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3 shrink-0">
            <p className="text-xs font-semibold text-slate-500">
              {selectedUsers.length} ID card{selectedUsers.length === 1 ? '' : 's'} queued for printing
            </p>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={handleDownloadPng}
                disabled={!previewUser || isDownloading}
                className="px-4 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40"
              >
                {isDownloading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                <span>Save Preview PNG</span>
              </button>
              <button
                type="button"
                onClick={handlePrint}
                disabled={selectedUsers.length === 0}
                className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black uppercase tracking-wider inline-flex items-center gap-2 shadow-sm transition-colors cursor-pointer disabled:opacity-40"
              >
                <Printer size={14} />
                <span>Print {selectedUsers.length > 1 ? `${selectedUsers.length} ID Cards` : 'ID Card'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Dedicated Print Sheet rendered via portal to body so only the cards print */}
      {typeof document !== 'undefined' &&
        createPortal(
          <div id="teacher-id-print-root" style={{ display: 'none' }}>
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '6mm',
                justifyContent: 'flex-start',
                alignItems: 'flex-start'
              }}
            >
              {selectedUsers.map(u => (
                <div
                  key={`print-${u.uid}`}
                  className="teacher-id-print-pair"
                  style={{
                    display: 'inline-flex',
                    flexDirection: 'row',
                    gap: '3mm',
                    padding: '2mm',
                    border: '0.5pt dashed #cbd5e1',
                    borderRadius: '4mm',
                    backgroundColor: '#ffffff'
                  }}
                >
                  <TeacherIdFrontFace
                    user={u}
                    school={school}
                    schoolYear={schoolYear}
                    theme={theme}
                    compactPrint={true}
                  />
                  {includeBack && (
                    <TeacherIdBackFace
                      user={u}
                      school={school}
                      schoolYear={schoolYear}
                      theme={theme}
                      advisoryNames={advisoryMap[(u.email || '').trim().toLowerCase()] || []}
                      compactPrint={true}
                    />
                  )}
                </div>
              ))}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
