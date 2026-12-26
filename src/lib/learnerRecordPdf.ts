import jsPDF from 'jspdf';
import { Section, Student, Subject, TermData, TermNumber } from '../types';
import { formatStudentName } from '../utils';
import { getComponentItemInfo, getSubjectRecordConfig } from '../lib/calculations';

export interface PdfLearnerRecordData {
  studentTermData: TermData;
  effectiveTermData: TermData;
  computedGrades: any;
  descriptorText: string;
  wwTotalMax: number;
  ptTotalMax: number;
  taTotalMax: number;
  wwHasAnyScore: boolean;
  ptHasAnyScore: boolean;
  taHasAnyScore: boolean;
  fatherNameDisplay: string;
  motherNameDisplay: string;
  guardianNameDisplay: string;
  hasGuardian: boolean;
  parentSignatureUrl: string;
}

export interface PdfImageAsset {
  dataUrl: string;
  width: number;
  height: number;
}

const imageAssetCache = new Map<string, Promise<PdfImageAsset | null>>();

/**
 * Loads any image URL (PNG/JPEG/WebP/SVG data URI or CORS HTTPS URL) and converts it
 * to a PNG data URL with intrinsic dimensions so jsPDF.addImage always succeeds.
 */
export function loadPdfImageAsset(src?: string): Promise<PdfImageAsset | null> {
  const trimmed = String(src || '').trim();
  if (!trimmed) return Promise.resolve(null);

  const cached = imageAssetCache.get(trimmed);
  if (cached) return cached;

  const promise = new Promise<PdfImageAsset | null>((resolve) => {
    const img = new Image();
    const isDataOrBlob = trimmed.startsWith('data:') || trimmed.startsWith('blob:');
    if (!isDataOrBlob) {
      img.crossOrigin = 'anonymous';
      img.referrerPolicy = 'no-referrer';
    }
    const timer = window.setTimeout(() => resolve(null), 5000);
    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const iw = img.naturalWidth || img.width || 240;
        const ih = img.naturalHeight || img.height || 240;
        // Scale down oversized assets cleanly while keeping crisp print quality
        const maxDim = 600;
        const scale = Math.min(1, maxDim / Math.max(iw, ih));
        const cw = Math.max(1, Math.round(iw * scale));
        const ch = Math.max(1, Math.round(ih * scale));
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, cw, ch);
        resolve({
          dataUrl: canvas.toDataURL('image/png'),
          width: cw,
          height: ch,
        });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = trimmed;
  });

  imageAssetCache.set(trimmed, promise);
  return promise;
}

const formatScore = (raw: any, hasHps: boolean): string => {
  if (!hasHps) return '';
  if (raw === undefined || raw === null || raw === '') return '';
  return String(raw);
};

function drawImageContain(
  pdf: jsPDF,
  asset: PdfImageAsset,
  x: number,
  y: number,
  boxW: number,
  boxH: number,
  align: 'left' | 'center' | 'right' = 'center',
  vAlign: 'top' | 'middle' | 'bottom' = 'middle'
) {
  const ratio = Math.min(boxW / asset.width, boxH / asset.height);
  const w = asset.width * ratio;
  const h = asset.height * ratio;
  const dx = align === 'left' ? x : align === 'right' ? x + boxW - w : x + (boxW - w) / 2;
  const dy = vAlign === 'top' ? y : vAlign === 'bottom' ? y + boxH - h : y + (boxH - h) / 2;
  pdf.addImage(asset.dataUrl, 'PNG', dx, dy, w, h, undefined, 'FAST');
}

function fitSingleLineText(pdf: jsPDF, text: string, maxWidth: number): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (pdf.getTextWidth(clean) <= maxWidth) return clean;
  let out = clean;
  while (out.length > 1 && pdf.getTextWidth(`${out}…`) > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out.trimEnd()}…`;
}

function drawFittedUnderlineField(
  pdf: jsPDF,
  label: string,
  value: string,
  x: number,
  baselineY: number,
  labelW: number,
  totalW: number
) {
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9.5);
  pdf.setTextColor('#334155');
  pdf.text(label, x, baselineY);

  const lineX1 = x + labelW;
  const lineX2 = x + totalW;
  const maxValW = lineX2 - lineX1 - 2;

  pdf.setFont('helvetica', 'bold');
  let fs = 9.5;
  pdf.setFontSize(fs);
  const upperVal = String(value || '').toUpperCase().trim();
  while (fs > 6.8 && pdf.getTextWidth(upperVal) > maxValW) {
    fs -= 0.4;
    pdf.setFontSize(fs);
  }
  pdf.setTextColor('#0f172a');
  pdf.text(fitSingleLineText(pdf, upperVal, maxValW), lineX1 + 1, baselineY - 0.3);

  pdf.setDrawColor('#334155');
  pdf.setLineWidth(0.3);
  pdf.line(lineX1, baselineY + 1.2, lineX2, baselineY + 1.2);
}

interface TableCell {
  text: string;
  colSpan?: number;
  rowSpan?: number;
  fill?: string;
  textColor?: string;
  bold?: boolean;
  fontSize?: number;
  align?: 'left' | 'center';
}

function drawBorderedRow(
  pdf: jsPDF,
  x: number,
  y: number,
  colWidths: number[],
  rowH: number,
  cells: TableCell[],
  borderColor = '#64748b'
) {
  let cursorX = x;
  let colIdx = 0;
  pdf.setDrawColor(borderColor);
  pdf.setLineWidth(0.25);

  cells.forEach((cell) => {
    const span = cell.colSpan || 1;
    let w = 0;
    for (let k = 0; k < span; k++) {
      w += colWidths[colIdx + k] || 0;
    }
    const h = rowH * (cell.rowSpan || 1);

    if (cell.fill) {
      pdf.setFillColor(cell.fill);
      pdf.rect(cursorX, y, w, h, 'FD');
    } else {
      pdf.setFillColor('#ffffff');
      pdf.rect(cursorX, y, w, h, 'FD');
    }

    if (cell.text) {
      pdf.setFont('helvetica', cell.bold ? 'bold' : 'normal');
      pdf.setFontSize(cell.fontSize || 8.5);
      pdf.setTextColor(cell.textColor || '#0f172a');
      const align = cell.align || 'center';
      const tx = align === 'left' ? cursorX + 2.2 : cursorX + w / 2;
      const ty = y + h / 2 + (cell.fontSize || 8.5) * 0.12;
      pdf.text(cell.text, tx, ty, { align });
    }

    cursorX += w;
    colIdx += span;
  });
}

function drawStandardScoreTable(
  pdf: jsPDF,
  x: number,
  y: number,
  title: string,
  headers: string[],
  hpsValues: string[],
  scoreValues: string[],
  colWidths: number[],
  rowHeights = { title: 7.5, header: 6.5, body: 7.5 }
) {
  const totalCols = colWidths.length;
  // Title row
  drawBorderedRow(pdf, x, y, colWidths, rowHeights.title, [
    { text: title, colSpan: totalCols, fill: '#e8eff7', bold: true, fontSize: 8.8 },
  ]);
  // Header row
  drawBorderedRow(
    pdf,
    x,
    y + rowHeights.title,
    colWidths,
    rowHeights.header,
    headers.map((h) => ({ text: h, fill: '#f1f5f9', bold: true, fontSize: 8.2 }))
  );
  // HPS row
  drawBorderedRow(
    pdf,
    x,
    y + rowHeights.title + rowHeights.header,
    colWidths,
    rowHeights.body,
    hpsValues.map((v, i) => ({
      text: v,
      textColor: i === 0 ? '#334155' : '#0f172a',
      bold: false,
      fontSize: 8.2,
      align: i === 0 ? 'left' : 'center',
    }))
  );
  // Score row
  drawBorderedRow(
    pdf,
    x,
    y + rowHeights.title + rowHeights.header + rowHeights.body,
    colWidths,
    rowHeights.body,
    scoreValues.map((v, i) => ({
      text: v,
      textColor: i === 0 ? '#334155' : '#0f172a',
      bold: false,
      fontSize: 8.2,
      align: i === 0 ? 'left' : 'center',
    }))
  );

  return y + rowHeights.title + rowHeights.header + rowHeights.body * 2;
}

function drawGmrcDomainTable(
  pdf: jsPDF,
  x: number,
  y: number,
  totalWidth: number,
  title: string,
  domains: Array<{ label: string; count: number }>,
  domainColor: string,
  itemCodes: string[],
  hpsValues: string[],
  scoreValues: string[],
  totalMax: number,
  totalScore: number | string,
  labelW: number,
  totalColW: number,
  rowHeights = { title: 6.5, domain: 5.5, code: 5.5, body: 6.5 }
) {
  const itemCount = itemCodes.length;
  const itemColW = (totalWidth - labelW - totalColW) / Math.max(1, itemCount);
  const colWidths = [labelW, ...Array.from({ length: itemCount }, () => itemColW), totalColW];

  // Title row
  drawBorderedRow(pdf, x, y, colWidths, rowHeights.title, [
    { text: title, colSpan: colWidths.length, fill: '#e8eff7', bold: true, fontSize: 8.5 },
  ]);

  const yDomain = y + rowHeights.title;
  const domainHeaderH = rowHeights.domain;
  const codeHeaderH = rowHeights.code;

  // Empty left corner cell spanning domain + code rows
  pdf.setDrawColor('#64748b');
  pdf.setLineWidth(0.25);
  pdf.setFillColor('#f1f5f9');
  pdf.rect(x, yDomain, labelW, domainHeaderH + codeHeaderH, 'FD');

  // Domain group headers
  let dx = x + labelW;
  domains.forEach((d) => {
    const dw = d.count * itemColW;
    pdf.setFillColor('#f1f5f9');
    pdf.rect(dx, yDomain, dw, domainHeaderH, 'FD');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(6.8);
    pdf.setTextColor(domainColor);
    pdf.text(fitSingleLineText(pdf, d.label, dw - 1.5), dx + dw / 2, yDomain + domainHeaderH / 2 + 0.8, {
      align: 'center',
    });
    dx += dw;
  });

  // Total column spanning domain + code rows
  const totalX = x + totalWidth - totalColW;
  pdf.setFillColor('#f1f5f9');
  pdf.rect(totalX, yDomain, totalColW, domainHeaderH + codeHeaderH, 'FD');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(7.6);
  pdf.setTextColor('#0f172a');
  pdf.text('Total', totalX + totalColW / 2, yDomain + (domainHeaderH + codeHeaderH) / 2 + 0.9, {
    align: 'center',
  });

  // Code row
  let cx = x + labelW;
  const yCode = yDomain + domainHeaderH;
  itemCodes.forEach((code) => {
    pdf.setFillColor('#f8fafc');
    pdf.rect(cx, yCode, itemColW, codeHeaderH, 'FD');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.2);
    pdf.setTextColor('#0f172a');
    pdf.text(code, cx + itemColW / 2, yCode + codeHeaderH / 2 + 0.8, { align: 'center' });
    cx += itemColW;
  });

  const yHps = yCode + codeHeaderH;
  drawBorderedRow(pdf, x, yHps, colWidths, rowHeights.body, [
    { text: 'HPS', align: 'left', textColor: '#334155', fontSize: 7.8 },
    ...hpsValues.map((v) => ({ text: v, fontSize: 7.8 })),
    { text: totalMax > 0 ? String(totalMax) : '', fontSize: 7.8 },
  ]);

  const yScore = yHps + rowHeights.body;
  drawBorderedRow(pdf, x, yScore, colWidths, rowHeights.body, [
    { text: 'Score', align: 'left', textColor: '#334155', fontSize: 7.8 },
    ...scoreValues.map((v) => ({ text: v, fontSize: 7.8 })),
    { text: totalScore !== '' ? String(totalScore) : '', fontSize: 7.8 },
  ]);

  return yScore + rowHeights.body;
}

function drawSignatureBlock(
  pdf: jsPDF,
  centerX: number,
  lineY: number,
  lineW: number,
  printedName: string,
  caption: string,
  sigAsset?: PdfImageAsset | null
) {
  if (sigAsset) {
    drawImageContain(pdf, sigAsset, centerX - 24, lineY - 12.5, 48, 12, 'center', 'bottom');
  }
  pdf.setDrawColor('#0f172a');
  pdf.setLineWidth(0.3);
  pdf.line(centerX - lineW / 2, lineY, centerX + lineW / 2, lineY);

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.8);
  pdf.setTextColor('#0f172a');
  pdf.text(
    fitSingleLineText(pdf, printedName.toUpperCase(), lineW + 10),
    centerX,
    lineY + 4.3,
    { align: 'center' }
  );

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7.6);
  pdf.setTextColor('#334155');
  pdf.text(caption, centerX, lineY + 8, { align: 'center' });
}

export interface DrawLearnerRecordPageParams {
  pdf: jsPDF;
  student: Student;
  data: PdfLearnerRecordData;
  selectedSubject: Subject;
  selectedSection: Section | null;
  localTerm: TermNumber;
  schoolNameDisplay: string;
  schoolYearDisplay: string;
  teacherDisplayName: string;
  schoolLogoAsset: PdfImageAsset | null;
  depEdLogoAsset: PdfImageAsset | null;
  parentSignatureAsset: PdfImageAsset | null;
}

export function drawLearnerRecordPage({
  pdf,
  student,
  data,
  selectedSubject,
  selectedSection,
  localTerm,
  schoolNameDisplay,
  schoolYearDisplay,
  teacherDisplayName,
  schoolLogoAsset,
  depEdLogoAsset,
  parentSignatureAsset,
}: DrawLearnerRecordPageParams) {
  const pageW = 297;
  const pageH = 210;
  const frameX = 10;
  const frameY = 10;
  const frameW = pageW - frameX * 2; // 277mm
  const frameH = pageH - frameY * 2; // 190mm

  // Pure white sheet + crisp thick outer border
  pdf.setFillColor('#ffffff');
  pdf.rect(frameX, frameY, frameW, frameH, 'F');
  pdf.setDrawColor('#0f172a');
  pdf.setLineWidth(0.7);
  pdf.rect(frameX, frameY, frameW, frameH, 'S');

  const padX = 11;
  const contentX = frameX + padX; // 21mm
  const contentW = frameW - padX * 2; // 255mm
  const centerX = pageW / 2;

  // --- INSTITUTIONAL HEADER ---
  const headerTop = frameY + 9;
  const headerBoxH = 32;

  // Left logo (School Logo)
  if (schoolLogoAsset) {
    drawImageContain(pdf, schoolLogoAsset, contentX, headerTop + 2, 23, 23, 'left', 'middle');
  }
  // Right logo (DepEd Logo)
  if (depEdLogoAsset) {
    drawImageContain(pdf, depEdLogoAsset, contentX + contentW - 30, headerTop + 5, 30, 17, 'right', 'middle');
  }

  // Center text block
  let hy = headerTop + 4.5;
  pdf.setFont('times', 'bold');
  pdf.setFontSize(13.5);
  pdf.setTextColor('#0f172a');
  const schoolNameLines = pdf.splitTextToSize(
    String(schoolNameDisplay || 'SCHOOL NAME').toUpperCase(),
    contentW - 72
  ) as string[];
  schoolNameLines.slice(0, 2).forEach((line) => {
    pdf.text(line, centerX, hy, { align: 'center' });
    hy += 5.2;
  });

  if (schoolYearDisplay) {
    pdf.setFont('times', 'normal');
    pdf.setFontSize(9.5);
    pdf.setTextColor('#334155');
    pdf.text(`SY ${schoolYearDisplay}`, centerX, hy - 0.5, { align: 'center' });
    hy += 4.6;
  } else {
    hy += 1.5;
  }

  pdf.setFont('times', 'bold');
  pdf.setFontSize(12);
  pdf.setTextColor('#1e3a8a');
  pdf.text("LEARNER'S INDIVIDUAL RECORD", centerX, hy + 1.2, { align: 'center' });
  hy += 5;

  // Term box (perfectly vertically & horizontally centered)
  const termBoxW = 36;
  const termBoxH = 10;
  const termBoxY = Math.max(hy, headerTop + 19);
  pdf.setFillColor('#ffffff');
  pdf.setDrawColor('#0f172a');
  pdf.setLineWidth(0.65);
  pdf.rect(centerX - termBoxW / 2, termBoxY, termBoxW, termBoxH, 'FD');
  pdf.setFont('times', 'bold');
  pdf.setFontSize(13);
  pdf.setTextColor('#0f172a');
  pdf.text(`Term ${localTerm}`, centerX, termBoxY + termBoxH / 2 + 1.5, { align: 'center' });

  // --- LEARNER & SUBJECT METADATA ---
  const metaY1 = Math.max(termBoxY + termBoxH + 9, headerTop + headerBoxH + 7);
  const metaY2 = metaY1 + 8.5;
  const colGap = 13;
  const colW = (contentW - colGap) / 2; // 121mm
  const gradeLabel = selectedSection
    ? `GRADE ${selectedSection.gradeLevel ?? ''} - ${String(selectedSection.name || '').toUpperCase()}`
    : '';

  drawFittedUnderlineField(pdf, 'Name:', formatStudentName(student), contentX, metaY1, 18, colW);
  drawFittedUnderlineField(pdf, 'Gr.&Sec:', gradeLabel, contentX, metaY2, 18, colW);

  drawFittedUnderlineField(
    pdf,
    'Subject:',
    selectedSubject.name || '',
    contentX + colW + colGap,
    metaY1,
    18,
    colW
  );
  drawFittedUnderlineField(
    pdf,
    'Teacher:',
    teacherDisplayName,
    contentX + colW + colGap,
    metaY2,
    18,
    colW
  );

  // --- THREE COMPONENT BREAKDOWN TABLES ---
  const recordConfig = getSubjectRecordConfig(selectedSubject);
  const {
    studentTermData,
    effectiveTermData,
    computedGrades,
    wwTotalMax,
    ptTotalMax,
    taTotalMax,
    wwHasAnyScore,
    ptHasAnyScore,
    taHasAnyScore,
  } = data;

  let afterTablesY = metaY2 + 9;
  const tableTopY = afterTablesY;

  if (recordConfig.isGmrc) {
    const wwIndices = Array.from({ length: recordConfig.wwCount }, (_, i) => i);
    const ptIndices = Array.from({ length: recordConfig.ptCount }, (_, i) => i);

    const wwCodes = wwIndices.map((idx) => getComponentItemInfo(recordConfig, 'ww', idx).code);
    const wwHps = wwIndices.map((idx) => {
      const m = effectiveTermData.writtenWorks.maxScores[idx] || 0;
      return m > 0 ? String(m) : '';
    });
    const wwScores = wwIndices.map((idx) => {
      const m = effectiveTermData.writtenWorks.maxScores[idx] || 0;
      return formatScore(studentTermData.writtenWorks?.scores?.[idx], m > 0);
    });

    const afterWwY = drawGmrcDomainTable(
      pdf,
      contentX,
      tableTopY,
      contentW,
      'Written Works',
      recordConfig.wwDomains,
      '#1e3a8a',
      wwCodes,
      wwHps,
      wwScores,
      wwTotalMax,
      wwTotalMax > 0 && wwHasAnyScore ? computedGrades.ww.total : '',
      15,
      16
    );

    const row2Y = afterWwY + 5;
    const gap = 4.5;
    const ptW = 160;
    const taW = contentW - ptW - gap; // 90.5mm

    const ptCodes = ptIndices.map((idx) => getComponentItemInfo(recordConfig, 'pt', idx).code);
    const ptHps = ptIndices.map((idx) => {
      const m = effectiveTermData.performanceTasks.maxScores[idx] || 0;
      return m > 0 ? String(m) : '';
    });
    const ptScores = ptIndices.map((idx) => {
      const m = effectiveTermData.performanceTasks.maxScores[idx] || 0;
      return formatScore(studentTermData.performanceTasks?.scores?.[idx], m > 0);
    });

    const afterPtY = drawGmrcDomainTable(
      pdf,
      contentX,
      row2Y,
      ptW,
      recordConfig.ptLabel,
      recordConfig.ptDomains,
      '#065f46',
      ptCodes,
      ptHps,
      ptScores,
      ptTotalMax,
      ptTotalMax > 0 && ptHasAnyScore ? computedGrades.pt.total : '',
      13,
      14
    );

    const st1Max = effectiveTermData.summativeTests.maxScores[0] || 0;
    const st2Max = effectiveTermData.summativeTests.maxScores[1] || 0;
    const teMax = effectiveTermData.termExam.maxScore || 0;
    const afterTaY = drawStandardScoreTable(
      pdf,
      contentX + ptW + gap,
      row2Y,
      'Summative Tests / Term Exam',
      ['', 'ST1', 'ST2', 'TE', 'Total'],
      [
        'HPS',
        st1Max > 0 ? String(st1Max) : '',
        st2Max > 0 ? String(st2Max) : '',
        teMax > 0 ? String(teMax) : '',
        taTotalMax > 0 ? String(taTotalMax) : '',
      ],
      [
        'Score',
        formatScore(studentTermData.summativeTests?.scores?.[0], st1Max > 0),
        formatScore(studentTermData.summativeTests?.scores?.[1], st2Max > 0),
        formatScore(studentTermData.termExam?.score, teMax > 0),
        taTotalMax > 0 && taHasAnyScore ? String(computedGrades.ta.total) : '',
      ],
      [14.5, 19, 19, 19, taW - 71.5],
      { title: 6.5, header: 11, body: 6.5 }
    );

    afterTablesY = Math.max(afterPtY, afterTaY);
  } else {
    const gap = 4.5;
    const wwW = 90;
    const ptW = 90;
    const taW = contentW - wwW - ptW - gap * 2; // 66mm

    const wwHps = [0, 1, 2, 3, 4].map((idx) => {
      const m = effectiveTermData.writtenWorks.maxScores[idx] || 0;
      return m > 0 ? String(m) : '';
    });
    const wwScores = [0, 1, 2, 3, 4].map((idx) => {
      const m = effectiveTermData.writtenWorks.maxScores[idx] || 0;
      return formatScore(studentTermData.writtenWorks?.scores?.[idx], m > 0);
    });
    const y1 = drawStandardScoreTable(
      pdf,
      contentX,
      tableTopY + 2,
      'Written/Oral Work',
      ['', '1', '2', '3', '4', '5', 'Total'],
      ['HPS', ...wwHps, wwTotalMax > 0 ? String(wwTotalMax) : ''],
      [
        'Score',
        ...wwScores,
        wwTotalMax > 0 && wwHasAnyScore ? String(computedGrades.ww.total) : '',
      ],
      [14, 12, 12, 12, 12, 12, 16]
    );

    const ptHps = [0, 1, 2, 3, 4].map((idx) => {
      const m = effectiveTermData.performanceTasks.maxScores[idx] || 0;
      return m > 0 ? String(m) : '';
    });
    const ptScores = [0, 1, 2, 3, 4].map((idx) => {
      const m = effectiveTermData.performanceTasks.maxScores[idx] || 0;
      return formatScore(studentTermData.performanceTasks?.scores?.[idx], m > 0);
    });
    const y2 = drawStandardScoreTable(
      pdf,
      contentX + wwW + gap,
      tableTopY + 2,
      'Product/Performance Tasks',
      ['', '1', '2', '3', '4', '5', 'Total'],
      ['HPS', ...ptHps, ptTotalMax > 0 ? String(ptTotalMax) : ''],
      [
        'Score',
        ...ptScores,
        ptTotalMax > 0 && ptHasAnyScore ? String(computedGrades.pt.total) : '',
      ],
      [14, 12, 12, 12, 12, 12, 16]
    );

    const st1Max = effectiveTermData.summativeTests.maxScores[0] || 0;
    const st2Max = effectiveTermData.summativeTests.maxScores[1] || 0;
    const teMax = effectiveTermData.termExam.maxScore || 0;
    const y3 = drawStandardScoreTable(
      pdf,
      contentX + wwW + gap + ptW + gap,
      tableTopY + 2,
      'Summative Tests / Term Exam',
      ['', 'ST1', 'ST2', 'TE', 'Total'],
      [
        'HPS',
        st1Max > 0 ? String(st1Max) : '',
        st2Max > 0 ? String(st2Max) : '',
        teMax > 0 ? String(teMax) : '',
        taTotalMax > 0 ? String(taTotalMax) : '',
      ],
      [
        'Score',
        formatScore(studentTermData.summativeTests?.scores?.[0], st1Max > 0),
        formatScore(studentTermData.summativeTests?.scores?.[1], st2Max > 0),
        formatScore(studentTermData.termExam?.score, teMax > 0),
        taTotalMax > 0 && taHasAnyScore ? String(computedGrades.ta.total) : '',
      ],
      [13, 13, 13, 13, taW - 52]
    );

    afterTablesY = Math.max(y1, y2, y3);
  }

  // --- BOTTOM SUMMARY ROW (exact #fde2c4 highlighted boxes) ---
  const summaryY = afterTablesY + (recordConfig.isGmrc ? 7.5 : 13);
  const boxH = 9.5;
  const initLabel = 'INITIAL GRADE:';
  const termLabel = 'TERM GRADE:';
  const descLabel = 'DESCRIPTOR:';

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.8);
  const initLabelW = pdf.getTextWidth(initLabel) + 3;
  const termLabelW = pdf.getTextWidth(termLabel) + 3;
  const descLabelW = pdf.getTextWidth(descLabel) + 3;

  const initBoxW = 24;
  const termGradeBoxW = 24;
  const descBoxW = 58;
  const itemGap = 11;
  const totalSummaryW =
    initLabelW + initBoxW + itemGap + termLabelW + termGradeBoxW + itemGap + descLabelW + descBoxW;

  let sx = centerX - totalSummaryW / 2;

  const drawSummaryItem = (label: string, labelW: number, val: string, boxW: number) => {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.8);
    pdf.setTextColor('#334155');
    pdf.text(label, sx, summaryY + boxH / 2 + 1.1);
    sx += labelW;

    pdf.setFillColor('#fde2c4');
    pdf.setDrawColor('#0f172a');
    pdf.setLineWidth(0.35);
    pdf.rect(sx, summaryY, boxW, boxH, 'FD');

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10.5);
    pdf.setTextColor('#0f172a');
    pdf.text(fitSingleLineText(pdf, val, boxW - 4), sx + boxW / 2, summaryY + boxH / 2 + 1.2, {
      align: 'center',
    });
    sx += boxW + itemGap;
  };

  drawSummaryItem(
    initLabel,
    initLabelW,
    computedGrades.hasData ? computedGrades.initial.toFixed(1) : '—',
    initBoxW
  );
  drawSummaryItem(
    termLabel,
    termLabelW,
    computedGrades.hasData ? String(computedGrades.final) : '—',
    termGradeBoxW
  );
  drawSummaryItem(
    descLabel,
    descLabelW,
    computedGrades.hasData ? data.descriptorText || '—' : '—',
    descBoxW
  );

  // --- SIGNATURE BLOCKS ---
  const parentSigLineY = recordConfig.isGmrc ? frameY + frameH - 35 : frameY + frameH - 42;
  const teacherSigLineY = frameY + frameH - 16;
  const sigLineW = 74;

  if (data.hasGuardian) {
    drawSignatureBlock(
      pdf,
      centerX,
      parentSigLineY,
      sigLineW,
      data.guardianNameDisplay,
      "Guardian's Signature",
      parentSignatureAsset
    );
  } else {
    const leftSigX = centerX - 58;
    const rightSigX = centerX + 58;
    const fatherSig = student.primaryContact !== 'mother' ? parentSignatureAsset : null;
    const motherSig = student.primaryContact === 'mother' ? parentSignatureAsset : null;

    drawSignatureBlock(
      pdf,
      leftSigX,
      parentSigLineY,
      sigLineW,
      data.fatherNameDisplay || "FATHER'S SIGNATURE",
      data.fatherNameDisplay ? "Father's Signature" : 'Signature over Printed Name',
      fatherSig
    );
    drawSignatureBlock(
      pdf,
      rightSigX,
      parentSigLineY,
      sigLineW,
      data.motherNameDisplay || "MOTHER'S SIGNATURE",
      data.motherNameDisplay ? "Mother's Signature" : 'Signature over Printed Name',
      motherSig
    );
  }

  drawSignatureBlock(
    pdf,
    centerX,
    teacherSigLineY,
    sigLineW,
    teacherDisplayName,
    "Teacher's Signature",
    null
  );
}
