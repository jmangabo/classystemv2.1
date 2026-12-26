import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'react-qr-code';
import { jsPDF } from 'jspdf';
import {
  X,
  Printer,
  Download,
  FileDown,
  IdCard,
  Check,
  QrCode,
  Loader2,
  AlertCircle,
  Palette
} from 'lucide-react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { School, UserProfile } from '../types';
import {
  CARD_EXPORT_SCALE,
  CARD_LOGICAL_HEIGHT,
  CARD_LOGICAL_WIDTH,
  CARD_MM_HEIGHT,
  CARD_MM_WIDTH,
  TeacherIdSchoolSpec,
  TeacherIdThemeSpec,
  combineCardCanvasesToPngDataUrl,
  dataUrlToBlob,
  getQrPayload,
  getUserPhoto,
  loadImageSafe,
  loadSvgElementAsImage,
  renderTeacherIdBackCanvas,
  renderTeacherIdFrontCanvas,
  triggerBlobDownload
} from '../lib/teacherIdCardRenderer';

export type TeacherIdThemeKey = 'navy' | 'indigo' | 'emerald' | 'slate';

const THEME_PRESETS: Record<TeacherIdThemeKey, TeacherIdThemeSpec> = {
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
  schoolLogo?: string;
  school_logo?: string;
  logoUrl?: string;
  logoURL?: string;
  schoolLogoUrl?: string;
  school_logo_url?: string;
  logo?: string;
  depEdLogo?: string;
  schoolSignature?: string;
  principalSignature?: string;
  contactNumber?: string;
}

const resolveSchoolLogo = (s?: TeacherIdSchoolInfo | null): string => {
  if (!s) return '';
  return String(
    s.schoolLogo ||
      s.school_logo ||
      s.logoUrl ||
      s.logoURL ||
      s.schoolLogoUrl ||
      s.school_logo_url ||
      s.logo ||
      s.depEdLogo ||
      ''
  ).trim();
};

const resolveSchoolSignature = (s?: TeacherIdSchoolInfo | null): string => {
  if (!s) return '';
  return String(s.schoolSignature || s.principalSignature || '').trim();
};

interface TeacherIdCardModalProps {
  isOpen: boolean;
  onClose: () => void;
  users: UserProfile[];
  initialSelectedUid?: string | null;
  school?: TeacherIdSchoolInfo | null;
  schoolYear?: string;
  advisoryMap?: Record<string, string[]>;
}

interface RenderedCardPair {
  frontDataUrl: string;
  backDataUrl: string;
  frontCanvas: HTMLCanvasElement;
  backCanvas: HTMLCanvasElement;
}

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
    () => users.filter((u) => u.role !== 'student'),
    [users]
  );

  const [selectedUids, setSelectedUids] = useState<string[]>(() => {
    if (initialSelectedUid) return [initialSelectedUid];
    return staffUsers.slice(0, 1).map((u) => u.uid);
  });
  const [themeKey, setThemeKey] = useState<TeacherIdThemeKey>('navy');
  const [includeBack, setIncludeBack] = useState<boolean>(true);
  const [isRendering, setIsRendering] = useState(false);
  const [isDownloadingPng, setIsDownloadingPng] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [notice, setNotice] = useState<{ type: 'error' | 'info'; text: string } | null>(null);
  const [renderedCards, setRenderedCards] = useState<Record<string, RenderedCardPair>>({});

  const qrBankRef = useRef<HTMLDivElement | null>(null);
  const renderSeqRef = useRef(0);

  // Sync selection whenever opened with a specific teacher
  useEffect(() => {
    if (!isOpen) return;
    setNotice(null);
    if (initialSelectedUid) {
      setSelectedUids([initialSelectedUid]);
    } else if (staffUsers.length > 0) {
      setSelectedUids(staffUsers.map((u) => u.uid));
    }
  }, [isOpen, initialSelectedUid, staffUsers.length]);

  const theme = THEME_PRESETS[themeKey];
  const selectedUsers = useMemo(
    () => staffUsers.filter((u) => selectedUids.includes(u.uid)),
    [staffUsers, selectedUids]
  );
  const previewUser = selectedUsers[0] || staffUsers[0] || null;
  const allSelected = staffUsers.length > 0 && selectedUsers.length === staffUsers.length;
  const missingDtrCount = selectedUsers.filter((u) => !String(u.dtrId || '').trim()).length;

  const [fallbackSchool, setFallbackSchool] = useState<TeacherIdSchoolInfo | null>(null);

  // One-time Firestore lookup if the passed activeSchool prop is missing the saved schoolLogo or signature
  useEffect(() => {
    if (!isOpen) return;
    const passedLogo = resolveSchoolLogo(school);
    const passedSig = resolveSchoolSignature(school);
    if (passedLogo && passedSig) {
      setFallbackSchool(null);
      return;
    }

    const targetSchoolId = String(
      school?.schoolId || previewUser?.schoolId || ''
    ).trim();

    let cancelled = false;
    const fetchSavedSchool = async () => {
      try {
        const q = targetSchoolId
          ? query(collection(db, 'schools'), where('schoolId', '==', targetSchoolId), limit(1))
          : query(collection(db, 'schools'), limit(1));
        const snap = await getDocs(q);
        if (!cancelled && !snap.empty) {
          const data = snap.docs[0].data() as TeacherIdSchoolInfo;
          setFallbackSchool({ id: snap.docs[0].id, ...data });
        }
      } catch (err) {
        console.warn('Could not load fallback school record for Teacher ID logo:', err);
      }
    };
    fetchSavedSchool();
    return () => {
      cancelled = true;
    };
  }, [isOpen, school?.schoolId, school?.schoolLogo, school?.logo, school?.schoolSignature, school?.principalSignature, previewUser?.schoolId]);

  const effectiveSchool: TeacherIdSchoolInfo | null = useMemo(() => {
    if (!school && !fallbackSchool) return null;
    return {
      ...(fallbackSchool || {}),
      ...(school || {}),
      schoolLogo: resolveSchoolLogo(school) || resolveSchoolLogo(fallbackSchool) || undefined,
      schoolSignature:
        resolveSchoolSignature(school) || resolveSchoolSignature(fallbackSchool) || undefined
    };
  }, [school, fallbackSchool]);

  const resolvedLogo = resolveSchoolLogo(effectiveSchool);
  const resolvedSignature = resolveSchoolSignature(effectiveSchool);

  // Normalized school spec for renderer
  const schoolSpec: TeacherIdSchoolSpec | null = useMemo(() => {
    if (!effectiveSchool) return null;
    return {
      name: effectiveSchool.name,
      region: effectiveSchool.region,
      division: effectiveSchool.division,
      district: effectiveSchool.district,
      schoolId: effectiveSchool.schoolId,
      headOfSchool: effectiveSchool.headOfSchool,
      logo: resolvedLogo || undefined,
      principalSignature: resolvedSignature || undefined,
      contactNumber: effectiveSchool.contactNumber
    };
  }, [
    effectiveSchool?.name,
    effectiveSchool?.region,
    effectiveSchool?.division,
    effectiveSchool?.district,
    effectiveSchool?.schoolId,
    effectiveSchool?.headOfSchool,
    resolvedLogo,
    resolvedSignature,
    effectiveSchool?.contactNumber
  ]);

  // Pre-render exact high-DPI Front & Back cards so preview, PNG, Print, and PDF are 100% identical
  useEffect(() => {
    if (!isOpen) return;
    const usersToRender = selectedUsers.length > 0 ? selectedUsers : previewUser ? [previewUser] : [];
    if (usersToRender.length === 0) {
      setRenderedCards({});
      return;
    }

    const seq = ++renderSeqRef.current;
    let cancelled = false;

    const runRender = async () => {
      setIsRendering(true);
      try {
        // Wait for web fonts (Plus Jakarta Sans / JetBrains Mono) so Canvas matches system typography
        if (document.fonts && document.fonts.ready) {
          await Promise.race([
            document.fonts.ready,
            new Promise<void>((res) => window.setTimeout(res, 1500))
          ]);
        }
        // Allow hidden QR SVGs to mount in DOM
        await new Promise<void>((res) => requestAnimationFrame(() => res()));
        if (cancelled || seq !== renderSeqRef.current) return;

        const [logoImg, signatureImg] = await Promise.all([
          loadImageSafe(schoolSpec?.logo),
          loadImageSafe(schoolSpec?.principalSignature)
        ]);
        if (cancelled || seq !== renderSeqRef.current) return;

        const nextMap: Record<string, RenderedCardPair> = {};

        for (const u of usersToRender) {
          if (cancelled || seq !== renderSeqRef.current) return;
          const svgEl = qrBankRef.current?.querySelector(
            `[data-qr-uid="${CSS.escape(u.uid)}"] svg`
          ) as SVGSVGElement | null;
          const [photoImg, qrImg] = await Promise.all([
            loadImageSafe(getUserPhoto(u)),
            loadSvgElementAsImage(svgEl)
          ]);
          const advisoryNames = advisoryMap[(u.email || '').trim().toLowerCase()] || [];
          const common = {
            user: u,
            school: schoolSpec,
            schoolYear,
            theme,
            advisoryNames,
            assets: { logoImg, photoImg, signatureImg, qrImg },
            scale: CARD_EXPORT_SCALE
          };
          const frontCanvas = renderTeacherIdFrontCanvas(common);
          const backCanvas = renderTeacherIdBackCanvas(common);
          nextMap[u.uid] = {
            frontCanvas,
            backCanvas,
            frontDataUrl: frontCanvas.toDataURL('image/png'),
            backDataUrl: backCanvas.toDataURL('image/png')
          };
        }

        if (!cancelled && seq === renderSeqRef.current) {
          setRenderedCards(nextMap);
        }
      } catch {
        if (!cancelled && seq === renderSeqRef.current) {
          setNotice({
            type: 'error',
            text: 'Could not render ID card graphics. Please try again.'
          });
        }
      } finally {
        if (!cancelled && seq === renderSeqRef.current) {
          setIsRendering(false);
        }
      }
    };

    runRender();
    return () => {
      cancelled = true;
    };
  }, [isOpen, selectedUsers, previewUser?.uid, themeKey, schoolSpec, schoolYear, advisoryMap]);

  if (!isOpen) return null;

  const toggleUser = (uid: string) => {
    setSelectedUids((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const toggleAll = () => {
    if (allSelected) {
      setSelectedUids([]);
    } else {
      setSelectedUids(staffUsers.map((u) => u.uid));
    }
  };

  const allSelectedReady =
    selectedUsers.length > 0 && selectedUsers.every((u) => Boolean(renderedCards[u.uid]));

  // Synchronous print inside user click gesture so browsers allow the print dialog reliably
  const handlePrint = () => {
    if (selectedUsers.length === 0) {
      setNotice({ type: 'error', text: 'Select at least one teacher or staff member to print.' });
      return;
    }
    if (!allSelectedReady) {
      setNotice({ type: 'info', text: 'Cards are still finishing rendering. Please click Print again in a moment.' });
      return;
    }
    setNotice(null);
    try {
      window.print();
    } catch {
      setNotice({
        type: 'info',
        text: 'Your browser blocked direct printing here. Click "Download PDF" for a ready-to-print CR80 sheet.'
      });
    }
  };

  const handleDownloadPng = async () => {
    if (!previewUser) return;
    const pair = renderedCards[previewUser.uid];
    if (!pair) {
      setNotice({ type: 'info', text: 'Card preview is still rendering. Please wait a moment.' });
      return;
    }
    setIsDownloadingPng(true);
    setNotice(null);
    try {
      const pngDataUrl = combineCardCanvasesToPngDataUrl(
        pair.frontCanvas,
        includeBack ? pair.backCanvas : null
      );
      const safeName = (previewUser.displayName || 'teacher').replace(/[^a-zA-Z0-9_-]+/g, '_');
      const suffix = includeBack ? 'Front_Back' : 'Front';
      triggerBlobDownload(dataUrlToBlob(pngDataUrl), `Teacher_ID_${safeName}_${suffix}.png`);
    } catch {
      setNotice({
        type: 'error',
        text: 'Could not generate PNG image. Please try Download PDF instead.'
      });
    } finally {
      setIsDownloadingPng(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (selectedUsers.length === 0) {
      setNotice({ type: 'error', text: 'Select at least one teacher or staff member to export.' });
      return;
    }
    if (!allSelectedReady) {
      setNotice({ type: 'info', text: 'Cards are still rendering. Please wait a moment and click Download PDF.' });
      return;
    }
    setIsDownloadingPdf(true);
    setNotice(null);
    try {
      const doc = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4'
      });

      const pageW = 210;

      if (includeBack) {
        // 1 Front+Back pair per row, 3 rows per A4 portrait page with crisp dashed cut lines
        const pairPad = 1.5;
        const innerGap = 3;
        const boxW = CARD_MM_WIDTH * 2 + innerGap + pairPad * 2; // 114mm
        const boxH = CARD_MM_HEIGHT + pairPad * 2; // 88.6mm
        const startX = (pageW - boxW) / 2;
        const startY = 7;
        const rowGap = 6;
        const perPage = 3;

        selectedUsers.forEach((u, idx) => {
          const card = renderedCards[u.uid];
          if (!card) return;
          if (idx > 0 && idx % perPage === 0) {
            doc.addPage();
          }
          const row = idx % perPage;
          const x = startX;
          const y = startY + row * (boxH + rowGap);

          // Dashed cut guide around pair
          doc.setDrawColor(180, 190, 205);
          doc.setLineWidth(0.2);
          doc.setLineDashPattern([1.5, 1.5], 0);
          doc.roundedRect(x, y, boxW, boxH, 3, 3, 'S');
          doc.setLineDashPattern([], 0);

          doc.addImage(
            card.frontDataUrl,
            'PNG',
            x + pairPad,
            y + pairPad,
            CARD_MM_WIDTH,
            CARD_MM_HEIGHT,
            undefined,
            'FAST'
          );
          doc.addImage(
            card.backDataUrl,
            'PNG',
            x + pairPad + CARD_MM_WIDTH + innerGap,
            y + pairPad,
            CARD_MM_WIDTH,
            CARD_MM_HEIGHT,
            undefined,
            'FAST'
          );
        });
      } else {
        // Front only: 3 cards x 3 rows = 9 CR80 ID cards per A4 portrait page
        const cardPad = 1.5;
        const boxW = CARD_MM_WIDTH + cardPad * 2; // 57mm
        const boxH = CARD_MM_HEIGHT + cardPad * 2; // 88.6mm
        const colGap = 6;
        const rowGap = 6;
        const totalRowW = boxW * 3 + colGap * 2; // 183mm
        const startX = (pageW - totalRowW) / 2;
        const startY = 7;
        const cols = 3;
        const perPage = 9;

        selectedUsers.forEach((u, idx) => {
          const card = renderedCards[u.uid];
          if (!card) return;
          if (idx > 0 && idx % perPage === 0) {
            doc.addPage();
          }
          const slot = idx % perPage;
          const col = slot % cols;
          const row = Math.floor(slot / cols);
          const x = startX + col * (boxW + colGap);
          const y = startY + row * (boxH + rowGap);

          doc.setDrawColor(180, 190, 205);
          doc.setLineWidth(0.2);
          doc.setLineDashPattern([1.5, 1.5], 0);
          doc.roundedRect(x, y, boxW, boxH, 3, 3, 'S');
          doc.setLineDashPattern([], 0);

          doc.addImage(
            card.frontDataUrl,
            'PNG',
            x + cardPad,
            y + cardPad,
            CARD_MM_WIDTH,
            CARD_MM_HEIGHT,
            undefined,
            'FAST'
          );
        });
      }

      const fileName =
        selectedUsers.length === 1
          ? `Teacher_ID_${(selectedUsers[0].displayName || 'teacher').replace(/[^a-zA-Z0-9_-]+/g, '_')}_CR80.pdf`
          : `Teacher_ID_Cards_${selectedUsers.length}_CR80.pdf`;
      doc.save(fileName);
    } catch {
      setNotice({
        type: 'error',
        text: 'Could not generate PDF file. Please try printing directly or saving PNG.'
      });
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const previewPair = previewUser ? renderedCards[previewUser.uid] : undefined;
  const usersForQrBank = selectedUsers.length > 0 ? selectedUsers : previewUser ? [previewUser] : [];

  return (
    <>
      {/* Scoped print stylesheet that works cleanly alongside src/index.css */}
      <style>{`
        @page teacher-id-sheet {
          size: A4 portrait;
          margin: 7mm;
        }
        @media print {
          html, body {
            background: #ffffff !important;
            margin: 0 !important;
            padding: 0 !important;
            height: auto !important;
            overflow: visible !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          body > *:not(#teacher-id-print-root) {
            display: none !important;
          }
          #teacher-id-print-root {
            page: teacher-id-sheet;
            display: block !important;
            visibility: visible !important;
            position: absolute !important;
            top: 0 !important;
            left: 0 !important;
            width: 100% !important;
            min-height: 100% !important;
            background: #ffffff !important;
            padding: 0 !important;
            margin: 0 !important;
            z-index: 999999 !important;
          }
          #teacher-id-print-root * {
            visibility: visible !important;
          }
          .teacher-id-print-pair {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
        }
      `}</style>

      {/* Offscreen QR SVG Bank — serialized into crisp vector images for our Canvas 2D renderer */}
      <div
        ref={qrBankRef}
        aria-hidden="true"
        className="print:hidden"
        style={{
          position: 'fixed',
          left: '-99999px',
          top: 0,
          width: 0,
          height: 0,
          overflow: 'hidden',
          visibility: 'hidden',
          pointerEvents: 'none'
        }}
      >
        {usersForQrBank.map((u) => (
          <div key={`qr-bank-${u.uid}`} data-qr-uid={u.uid}>
            <QRCode
              value={getQrPayload(u)}
              size={512}
              level="M"
              bgColor="#FFFFFF"
              fgColor="#0f172a"
            />
          </div>
        ))}
      </div>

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
                  Exact-match preview, PNG export, Print, and CR80 PDF for DTR scanning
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
                    {(Object.keys(THEME_PRESETS) as TeacherIdThemeKey[]).map((key) => (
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
                        <span
                          className="w-3 h-3 rounded-full shrink-0"
                          style={{ backgroundColor: THEME_PRESETS[key].dot }}
                        />
                        <span className="truncate">{THEME_PRESETS[key].label}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <label className="flex items-center justify-between gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                  <span>Include Back Side</span>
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
                  staffUsers.map((u) => {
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
                        <div
                          className={`w-4.5 h-4.5 rounded border flex items-center justify-center shrink-0 transition-colors ${
                            checked
                              ? 'bg-indigo-600 border-indigo-600 text-white'
                              : 'bg-white border-slate-300'
                          }`}
                        >
                          {checked && <Check size={11} strokeWidth={3} />}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-slate-800 truncate">
                            {u.displayName || u.email}
                          </p>
                          <p className="text-[10px] text-slate-500 truncate font-mono">
                            {u.dtrId ? `DTR: ${u.dtrId}` : 'No DTR ID (uses UID)'} •{' '}
                            {u.role.replace('_', ' ')}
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
                <div
                  className={`mb-4 px-4 py-2.5 rounded-xl border text-xs font-bold flex items-center gap-2 shrink-0 ${
                    notice.type === 'error'
                      ? 'bg-rose-50 border-rose-200 text-rose-700'
                      : 'bg-sky-50 border-sky-200 text-sky-800'
                  }`}
                >
                  <AlertCircle size={15} className="shrink-0" />
                  <span>{notice.text}</span>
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
                  <p className="text-sm font-bold text-slate-700">
                    Select a teacher or staff member
                  </p>
                  <p className="text-xs text-slate-400 mt-1">
                    Check one or more names on the left to preview, save, and print ID cards.
                  </p>
                </div>
              ) : (
                <div className="flex flex-col items-center my-auto">
                  <div className="mb-3 flex flex-wrap items-center justify-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <span>Previewing: {previewUser.displayName || previewUser.email}</span>
                    {selectedUsers.length > 1 && (
                      <span className="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-700 text-[10px]">
                        +{selectedUsers.length - 1} more on print / PDF sheet
                      </span>
                    )}
                    {isRendering && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-200 text-slate-600 text-[10px]">
                        <Loader2 size={10} className="animate-spin" /> Rendering
                      </span>
                    )}
                  </div>

                  {/* Exact rendered high-DPI card images — 100% identical to PNG, Print, and PDF */}
                  <div className="flex flex-col sm:flex-row items-center justify-center gap-6 p-3 rounded-2xl">
                    <div className="flex flex-col items-center gap-1.5">
                      <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                        Front
                      </span>
                      {previewPair ? (
                        <img
                          src={previewPair.frontDataUrl}
                          alt={`${previewUser.displayName || 'Teacher'} ID Front`}
                          className="rounded-[12px] shadow-xl bg-white"
                          style={{
                            width: `${CARD_LOGICAL_WIDTH}px`,
                            height: `${CARD_LOGICAL_HEIGHT}px`,
                            display: 'block'
                          }}
                        />
                      ) : (
                        <div
                          className="rounded-[12px] bg-white border border-slate-200 shadow-sm flex flex-col items-center justify-center gap-2 text-slate-400"
                          style={{
                            width: `${CARD_LOGICAL_WIDTH}px`,
                            height: `${CARD_LOGICAL_HEIGHT}px`
                          }}
                        >
                          <Loader2 size={22} className="animate-spin" />
                          <span className="text-xs font-semibold">Generating card…</span>
                        </div>
                      )}
                    </div>

                    {includeBack && (
                      <div className="flex flex-col items-center gap-1.5">
                        <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                          Back
                        </span>
                        {previewPair ? (
                          <img
                            src={previewPair.backDataUrl}
                            alt={`${previewUser.displayName || 'Teacher'} ID Back`}
                            className="rounded-[12px] shadow-xl bg-white"
                            style={{
                              width: `${CARD_LOGICAL_WIDTH}px`,
                              height: `${CARD_LOGICAL_HEIGHT}px`,
                              display: 'block'
                            }}
                          />
                        ) : (
                          <div
                            className="rounded-[12px] bg-white border border-slate-200 shadow-sm flex flex-col items-center justify-center gap-2 text-slate-400"
                            style={{
                              width: `${CARD_LOGICAL_WIDTH}px`,
                              height: `${CARD_LOGICAL_HEIGHT}px`
                            }}
                          >
                            <Loader2 size={22} className="animate-spin" />
                            <span className="text-xs font-semibold">Generating card…</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <p className="mt-2 text-[11px] text-slate-500 text-center">
                    Exact CR80 ID size (54 × 85.6 mm) • PNG export, Print, and PDF match this preview 1:1.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Footer Actions */}
          <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3 shrink-0">
            <p className="text-xs font-semibold text-slate-500">
              {selectedUsers.length} ID card{selectedUsers.length === 1 ? '' : 's'} queued
              {isRendering ? ' (preparing print quality…)' : ''}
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
                disabled={!previewPair || isDownloadingPng}
                className="px-4 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40"
              >
                {isDownloadingPng ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Download size={14} />
                )}
                <span>Save PNG</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={!allSelectedReady || isDownloadingPdf}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer disabled:opacity-40"
              >
                {isDownloadingPdf ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <FileDown size={14} />
                )}
                <span>Download PDF (CR80)</span>
              </button>
              <button
                type="button"
                onClick={handlePrint}
                disabled={!allSelectedReady}
                className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black uppercase tracking-wider inline-flex items-center gap-2 shadow-sm transition-colors cursor-pointer disabled:opacity-40"
              >
                <Printer size={14} />
                <span>
                  Print {selectedUsers.length > 1 ? `${selectedUsers.length} ID Cards` : 'ID Card'}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Dedicated Print Sheet rendered via portal to body — exact CR80 54x85.6mm high-DPI images */}
      {typeof document !== 'undefined' &&
        createPortal(
          <div
            id="teacher-id-print-root"
            className="print-modal-container"
            style={{ display: 'none' }}
          >
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: includeBack ? '6mm' : '5mm',
                justifyContent: includeBack ? 'center' : 'flex-start',
                alignItems: 'flex-start',
                width: '100%',
                background: '#ffffff'
              }}
            >
              {selectedUsers.map((u) => {
                const pair = renderedCards[u.uid];
                if (!pair) return null;
                return (
                  <div
                    key={`print-${u.uid}`}
                    className="teacher-id-print-pair"
                    style={{
                      display: 'inline-flex',
                      flexDirection: 'row',
                      gap: '3mm',
                      padding: '1.5mm',
                      border: '0.35mm dashed #94a3b8',
                      borderRadius: '3mm',
                      backgroundColor: '#ffffff',
                      boxSizing: 'border-box'
                    }}
                  >
                    <img
                      src={pair.frontDataUrl}
                      alt={`${u.displayName || 'Teacher'} ID Front`}
                      style={{
                        width: `${CARD_MM_WIDTH}mm`,
                        height: `${CARD_MM_HEIGHT}mm`,
                        display: 'block',
                        borderRadius: '2.3mm'
                      }}
                    />
                    {includeBack && (
                      <img
                        src={pair.backDataUrl}
                        alt={`${u.displayName || 'Teacher'} ID Back`}
                        style={{
                          width: `${CARD_MM_WIDTH}mm`,
                          height: `${CARD_MM_HEIGHT}mm`,
                          display: 'block',
                          borderRadius: '2.3mm'
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
