import { UserProfile } from '../types';

export interface TeacherIdThemeSpec {
  label: string;
  headerBg: string;
  accentBg: string;
  accentText: string;
  border: string;
  badgeBg: string;
  badgeText: string;
  dot: string;
}

export interface TeacherIdSchoolSpec {
  name?: string;
  region?: string;
  division?: string;
  district?: string;
  schoolId?: string;
  headOfSchool?: string;
  logo?: string;
  principalSignature?: string;
  contactNumber?: string;
}

export const CARD_LOGICAL_WIDTH = 280;
export const CARD_LOGICAL_HEIGHT = 444;
// 54mm x 85.6mm CR80 physical print dimensions
export const CARD_MM_WIDTH = 54;
export const CARD_MM_HEIGHT = 85.6;
// 3x scale => 840 x 1332 px (~395 DPI at CR80 physical size)
export const CARD_EXPORT_SCALE = 3;

const SANS_FONT = '"Plus Jakarta Sans", ui-sans-serif, system-ui, -apple-system, sans-serif';
const MONO_FONT = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';

export const formatRoleLabel = (user: UserProfile): string => {
  if (user.role === 'admin_staff' && user.adminDesignation) {
    return `${user.adminDesignation} • Admin Staff`.toUpperCase();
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

export const getQrPayload = (user: UserProfile): string => {
  const dtr = String(user.dtrId || '').trim();
  if (dtr) return dtr;
  return String(user.uid || user.email || '').trim();
};

export const getUserPhoto = (user: UserProfile): string => {
  const raw = (user as any)?.photoURL || (user as any)?.photo || '';
  return typeof raw === 'string' ? raw : '';
};

export const getInitials = (user: UserProfile): string => {
  const name = String(user.displayName || user.email || 'T').trim();
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
};

const imageCache = new Map<string, Promise<HTMLImageElement | null>>();

/**
 * Loads an image safely for Canvas export (data URLs or CORS-enabled external URLs).
 * Returns null if loading or CORS fails so rendering never throws or taints the canvas.
 */
export function loadImageSafe(src?: string): Promise<HTMLImageElement | null> {
  const trimmed = String(src || '').trim();
  if (!trimmed) return Promise.resolve(null);

  const cached = imageCache.get(trimmed);
  if (cached) return cached;

  const promise = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    const isDataOrBlob = trimmed.startsWith('data:') || trimmed.startsWith('blob:');
    if (!isDataOrBlob) {
      img.crossOrigin = 'anonymous';
      img.referrerPolicy = 'no-referrer';
    }
    const timer = window.setTimeout(() => resolve(null), 6000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = trimmed;
  });

  imageCache.set(trimmed, promise);
  return promise;
}

/**
 * Converts a rendered <svg> element (from react-qr-code) into an Image ready for Canvas 2D drawing.
 */
export function loadSvgElementAsImage(svgEl: SVGSVGElement | null): Promise<HTMLImageElement | null> {
  if (!svgEl) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const clone = svgEl.cloneNode(true) as SVGSVGElement;
      if (!clone.getAttribute('xmlns')) {
        clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      }
      clone.setAttribute('width', '512');
      clone.setAttribute('height', '512');
      const serialized = new XMLSerializer().serializeToString(clone);
      const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(serialized)}`;
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    } catch {
      resolve(null);
    }
  });
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawImageCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number
) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const ir = iw / ih;
  const dr = dw / dh;
  let sx = 0;
  let sy = 0;
  let sw = iw;
  let sh = ih;
  if (ir > dr) {
    sw = ih * dr;
    sx = (iw - sw) / 2;
  } else {
    sh = iw / dr;
    sy = (ih - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

function drawImageContain(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number
) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const scale = Math.min(dw / iw, dh / ih);
  const w = iw * scale;
  const h = ih * scale;
  ctx.drawImage(img, dx + (dw - w) / 2, dy + (dh - h) / 2, w, h);
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  const clean = String(text || '').trim();
  if (!clean) return '';
  if (ctx.measureText(clean).width <= maxWidth) return clean;
  let out = clean;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out.trimEnd()}…`;
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  const pushHardBroken = (word: string) => {
    let chunk = '';
    for (const ch of word) {
      const test = chunk + ch;
      if (chunk && ctx.measureText(test).width > maxWidth) {
        lines.push(chunk);
        chunk = ch;
        if (lines.length === maxLines) return;
      } else {
        chunk = test;
      }
    }
    current = chunk;
  };

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else if (!current) {
      pushHardBroken(word);
    } else {
      lines.push(current);
      if (lines.length === maxLines - 1) {
        const rest = words.slice(i).join(' ');
        lines.push(truncateText(ctx, rest, maxWidth));
        return lines;
      }
      if (ctx.measureText(word).width > maxWidth) {
        current = '';
        pushHardBroken(word);
      } else {
        current = word;
      }
    }
    if (lines.length >= maxLines) {
      return lines.slice(0, maxLines);
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

function drawSpacedCenteredText(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  y: number,
  letterSpacing: number,
  maxWidth?: number
) {
  const chars = Array.from(text);
  if (chars.length === 0) return;

  const measureTotal = (spacing: number) => {
    let sum = 0;
    const w = chars.map((c) => {
      const cw = ctx.measureText(c).width;
      sum += cw;
      return cw;
    });
    sum += spacing * Math.max(0, chars.length - 1);
    return { total: sum, widths: w };
  };

  let effectiveSpacing = letterSpacing;
  let { total, widths } = measureTotal(effectiveSpacing);

  // Shrink letter-spacing first, then font size if needed so text never crosses border
  if (maxWidth && total > maxWidth) {
    const rawGlyphs = total - effectiveSpacing * Math.max(0, chars.length - 1);
    if (chars.length > 1 && rawGlyphs < maxWidth) {
      effectiveSpacing = Math.max(0, (maxWidth - rawGlyphs) / (chars.length - 1));
      ({ total, widths } = measureTotal(effectiveSpacing));
    } else {
      effectiveSpacing = 0;
      ({ total, widths } = measureTotal(0));
      if (total > maxWidth) {
        const match = ctx.font.match(/(\d+(?:\.\d+)?)px/);
        if (match) {
          const oldSize = parseFloat(match[1]);
          const nextSize = Math.max(5.2, oldSize * (maxWidth / total) * 0.96);
          ctx.font = ctx.font.replace(`${match[1]}px`, `${nextSize.toFixed(2)}px`);
          ({ total, widths } = measureTotal(0));
        }
      }
    }
  }

  let x = centerX - total / 2;
  const prevAlign = ctx.textAlign;
  ctx.textAlign = 'left';
  chars.forEach((c, idx) => {
    ctx.fillText(c, x, y);
    x += widths[idx] + effectiveSpacing;
  });
  ctx.textAlign = prevAlign;
}

function drawShieldIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) {
  const s = size / 24;
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(s, s);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(12, 2);
  ctx.lineTo(20, 5);
  ctx.lineTo(20, 11);
  ctx.bezierCurveTo(20, 16.5, 16.5, 20.5, 12, 22);
  ctx.bezierCurveTo(7.5, 20.5, 4, 16.5, 4, 11);
  ctx.lineTo(4, 5);
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(9, 12);
  ctx.lineTo(11, 14);
  ctx.lineTo(15, 10);
  ctx.stroke();
  ctx.restore();
}

export interface RenderFaceAssets {
  logoImg: HTMLImageElement | null;
  photoImg: HTMLImageElement | null;
  signatureImg: HTMLImageElement | null;
  qrImg: HTMLImageElement | null;
}

export interface RenderFaceParams {
  user: UserProfile;
  school?: TeacherIdSchoolSpec | null;
  schoolYear?: string;
  theme: TeacherIdThemeSpec;
  advisoryNames?: string[];
  assets: RenderFaceAssets;
  scale?: number;
}

export function renderTeacherIdFrontCanvas({
  user,
  school,
  schoolYear,
  theme,
  assets,
  scale = CARD_EXPORT_SCALE
}: RenderFaceParams): HTMLCanvasElement {
  const W = CARD_LOGICAL_WIDTH;
  const H = CARD_LOGICAL_HEIGHT;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);

  // Outer card clip
  ctx.save();
  drawRoundedRectPath(ctx, 1, 1, W - 2, H - 2, 12);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.clip();

  // --- HEADER BAND (clean multi-line layout; physically clipped so nothing ever overflows) ---
  const regionText = String(school?.region || '').replace(/\s+/g, ' ').trim().toUpperCase();
  const divisionText = String(school?.division || '').replace(/\s+/g, ' ').trim().toUpperCase();
  const schoolName = String(school?.name || 'DepEd Public School').replace(/\s+/g, ' ').trim().toUpperCase();
  const schoolIdText = school?.schoolId ? `SCHOOL ID: ${String(school.schoolId).trim()}` : '';

  const headerPadX = 12;
  const headerPadTop = 9;
  const headerPadBottom = 7;
  const innerW = W - headerPadX * 2; // 256px

  // Top meta lines beside logo (each field on its own clean wrapped line)
  const logoSize = 30;
  const metaX = headerPadX + logoSize + 8;
  const metaMaxW = W - metaX - headerPadX; // 218px

  ctx.font = `700 6.5px ${SANS_FONT}`;
  const agencyLines = ['DEPARTMENT OF EDUCATION'];
  const regionLines = regionText ? wrapTextLines(ctx, regionText, metaMaxW, 2) : [];
  ctx.font = `600 6.3px ${SANS_FONT}`;
  const divisionLines = divisionText ? wrapTextLines(ctx, divisionText, metaMaxW, 2) : [];

  const metaLineH = 8.4;
  const allMetaLines: Array<{ text: string; font: string; color: string }> = [
    ...agencyLines.map((text) => ({
      text,
      font: `700 6.4px ${SANS_FONT}`,
      color: 'rgba(255,255,255,0.92)'
    })),
    ...regionLines.map((text) => ({
      text,
      font: `600 6.1px ${SANS_FONT}`,
      color: 'rgba(255,255,255,0.82)'
    })),
    ...divisionLines.map((text) => ({
      text,
      font: `600 6.1px ${SANS_FONT}`,
      color: 'rgba(255,255,255,0.82)'
    }))
  ];
  const metaTextH = allMetaLines.length * metaLineH;
  const topRowH = Math.max(logoSize, metaTextH);

  // Full-width School Name block (up to 3 clean centered lines so long names never clip or overlap)
  ctx.font = `800 9.4px ${SANS_FONT}`;
  const schoolNameLines = wrapTextLines(ctx, schoolName, innerW - 6, 3);
  const schoolLineH = 11.8;
  const schoolBlockH = schoolNameLines.length * schoolLineH;

  const schoolIdH = schoolIdText ? 9.5 : 0;
  const gapAfterTopRow = 5;
  const gapAfterSchool = schoolIdText ? 2 : 0;
  const gapBeforeRibbon = 5;
  const ribbonH = 16;

  const headerH =
    headerPadTop +
    topRowH +
    gapAfterTopRow +
    schoolBlockH +
    gapAfterSchool +
    schoolIdH +
    gapBeforeRibbon +
    ribbonH +
    headerPadBottom;

  ctx.save();
  ctx.fillStyle = theme.headerBg;
  ctx.fillRect(0, 0, W, headerH);
  // Strict clip prevents any descender or glyph from escaping the header band
  ctx.beginPath();
  ctx.rect(0, 0, W, headerH);
  ctx.clip();

  // Logo circle
  const logoCx = headerPadX + logoSize / 2;
  const logoCy = headerPadTop + topRowH / 2;
  ctx.save();
  ctx.beginPath();
  ctx.arc(logoCx, logoCy, logoSize / 2, 0, Math.PI * 2);
  ctx.fillStyle = assets.logoImg ? '#ffffff' : 'rgba(255,255,255,0.16)';
  ctx.fill();
  ctx.clip();
  if (assets.logoImg) {
    const logoPad = 1.5;
    drawImageContain(
      ctx,
      assets.logoImg,
      headerPadX + logoPad,
      logoCy - logoSize / 2 + logoPad,
      logoSize - logoPad * 2,
      logoSize - logoPad * 2
    );
  } else {
    drawShieldIcon(ctx, logoCx, logoCy, 16);
  }
  ctx.restore();
  ctx.beginPath();
  ctx.arc(logoCx, logoCy, logoSize / 2, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Draw meta lines vertically centered next to logo using consistent middle baseline
  let hy = headerPadTop + (topRowH - metaTextH) / 2;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  allMetaLines.forEach((entry) => {
    ctx.font = entry.font;
    ctx.fillStyle = entry.color;
    ctx.fillText(truncateText(ctx, entry.text, metaMaxW), metaX, hy + metaLineH / 2);
    hy += metaLineH;
  });

  // Subtle divider line separating agency/division from school name
  const divY = headerPadTop + topRowH + gapAfterTopRow / 2;
  ctx.fillStyle = 'rgba(255,255,255,0.2)';
  ctx.fillRect(headerPadX, divY, innerW, 0.7);

  // Draw full-width centered School Name lines
  let sy = headerPadTop + topRowH + gapAfterTopRow;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 9.4px ${SANS_FONT}`;
  schoolNameLines.forEach((line) => {
    ctx.fillText(truncateText(ctx, line, innerW - 4), W / 2, sy + schoolLineH / 2);
    sy += schoolLineH;
  });

  // Draw School ID on its own crisp centered line
  if (schoolIdText) {
    sy += gapAfterSchool;
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.font = `600 6.7px ${MONO_FONT}`;
    ctx.fillText(truncateText(ctx, schoolIdText, innerW - 6), W / 2, sy + schoolIdH / 2);
    sy += schoolIdH;
  }

  // Personnel ID Ribbon (auto-fit inside innerW padding)
  const ribbonY = sy + gapBeforeRibbon;
  drawRoundedRectPath(ctx, headerPadX, ribbonY, innerW, ribbonH, 3.5);
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 6.9px ${SANS_FONT}`;
  ctx.textBaseline = 'middle';
  drawSpacedCenteredText(
    ctx,
    'PERSONNEL IDENTIFICATION CARD',
    W / 2,
    ribbonY + ribbonH / 2 + 0.2,
    1.05,
    innerW - 14
  );
  ctx.restore();

  // --- GOLD STRIPE ---
  const stripeY = headerH;
  const stripeH = 4;
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, stripeY, W, stripeH);

  // --- FOOTER BAND ---
  const footerH = 24;
  const footerY = H - footerH;
  ctx.fillStyle = theme.headerBg;
  ctx.fillRect(0, footerY, W, footerH);
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 7.6px ${SANS_FONT}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(
    truncateText(ctx, (schoolYear ? `SY ${schoolYear}` : 'OFFICIAL ID').toUpperCase(), innerW * 0.55),
    12,
    footerY + footerH / 2 + 0.2
  );
  ctx.textAlign = 'right';
  ctx.fillText(
    truncateText(ctx, 'SCAN FOR DTR', innerW * 0.42),
    W - 12,
    footerY + footerH / 2 + 0.2
  );

  // --- BODY (auto-computed heights so QR code is MAXIMUM size with zero overlap) ---
  const bodyTop = stripeY + stripeH;
  const bodyBottom = footerY;
  const bodyAvail = bodyBottom - bodyTop;
  const bodyPadY = 8;

  // Measure Name (up to 2 lines)
  const displayName = (user.displayName || user.email || 'Unnamed Staff').toUpperCase();
  ctx.font = `800 12px ${SANS_FONT}`;
  const nameLines = wrapTextLines(ctx, displayName, W - 24, 2);
  const nameLineH = 14;
  const nameH = nameLines.length * nameLineH;

  // Badge
  const roleLabel = formatRoleLabel(user);
  ctx.font = `800 7.2px ${SANS_FONT}`;
  const badgeText = truncateText(ctx, roleLabel, W - 44);
  const badgeW = Math.min(W - 28, ctx.measureText(badgeText).width + 18);
  const badgeH = 15.5;

  // QR label under box
  const qrLabelTitleH = 9.5;
  const qrValue = getQrPayload(user);
  const qrValueFontSize = qrValue.length > 22 ? 8.2 : qrValue.length > 16 ? 9.2 : 10.2;
  const qrValueH = 13;
  const qrMetaH = qrLabelTitleH + qrValueH;

  // Photo size (scales slightly down only if header wrapped to 3 school lines so QR stays big)
  const photoSize = bodyAvail < 305 ? 58 : bodyAvail < 322 ? 64 : 70;
  const fixedGaps = 6 + 3.5 + 7 + 3.5; // photo->name, name->badge, badge->qrBox, qrBox->qrMeta
  const qrBoxPad = 6;
  const remainingForQrBox =
    bodyAvail - bodyPadY * 2 - photoSize - nameH - badgeH - qrMetaH - fixedGaps;
  const qrSize = Math.max(118, Math.min(154, Math.floor(remainingForQrBox - qrBoxPad * 2)));
  const qrBoxSize = qrSize + qrBoxPad * 2;

  const contentTotalH = photoSize + nameH + badgeH + qrBoxSize + qrMetaH + fixedGaps;
  const extraSpace = Math.max(0, bodyAvail - bodyPadY * 2 - contentTotalH);
  let y = bodyTop + bodyPadY + extraSpace / 2;

  // Draw Photo
  const photoX = (W - photoSize) / 2;
  ctx.save();
  drawRoundedRectPath(ctx, photoX, y, photoSize, photoSize, 10);
  ctx.fillStyle = assets.photoImg ? '#f1f5f9' : theme.accentBg;
  ctx.fill();
  ctx.clip();
  if (assets.photoImg) {
    drawImageCover(ctx, assets.photoImg, photoX, y, photoSize, photoSize);
  } else {
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 24px ${SANS_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(getInitials(user), W / 2, y + photoSize / 2 + 0.5);
  }
  ctx.restore();
  drawRoundedRectPath(ctx, photoX, y, photoSize, photoSize, 10);
  ctx.strokeStyle = theme.border;
  ctx.lineWidth = 2;
  ctx.stroke();
  y += photoSize + 6;

  // Draw Name
  ctx.fillStyle = '#0f172a';
  ctx.font = `800 12px ${SANS_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  nameLines.forEach((line) => {
    ctx.fillText(line, W / 2, y + nameLineH / 2);
    y += nameLineH;
  });
  y += 3.5;

  // Draw Role Badge
  drawRoundedRectPath(ctx, (W - badgeW) / 2, y, badgeW, badgeH, 5);
  ctx.fillStyle = theme.badgeBg;
  ctx.fill();
  ctx.fillStyle = theme.badgeText;
  ctx.font = `800 7.2px ${SANS_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, W / 2, y + badgeH / 2 + 0.2);
  y += badgeH + 7;

  // Draw QR Code Box (razor-sharp crisp modules)
  const qrBoxX = (W - qrBoxSize) / 2;
  drawRoundedRectPath(ctx, qrBoxX, y, qrBoxSize, qrBoxSize, 8);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1;
  ctx.stroke();

  if (assets.qrImg) {
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(assets.qrImg, qrBoxX + qrBoxPad, y + qrBoxPad, qrSize, qrSize);
    ctx.restore();
  } else {
    ctx.fillStyle = '#94a3b8';
    ctx.font = `700 9px ${SANS_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('QR', W / 2, y + qrBoxSize / 2);
  }
  y += qrBoxSize + 3.5;

  // Draw QR Caption + ID
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#94a3b8';
  ctx.font = `800 6.8px ${SANS_FONT}`;
  drawSpacedCenteredText(
    ctx,
    user.dtrId ? 'DTR / EMPLOYEE ID' : 'ACCOUNT ID (QR)',
    W / 2,
    y,
    0.9
  );
  y += qrLabelTitleH;

  ctx.fillStyle = '#0f172a';
  ctx.font = `800 ${qrValueFontSize}px ${MONO_FONT}`;
  ctx.fillText(truncateText(ctx, qrValue, W - 20), W / 2, y);

  ctx.restore();

  // Outer card crisp border
  drawRoundedRectPath(ctx, 0.75, 0.75, W - 1.5, H - 1.5, 12);
  ctx.strokeStyle = theme.border;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  return canvas;
}

export function renderTeacherIdBackCanvas({
  user,
  school,
  schoolYear,
  theme,
  advisoryNames = [],
  assets,
  scale = CARD_EXPORT_SCALE
}: RenderFaceParams): HTMLCanvasElement {
  const W = CARD_LOGICAL_WIDTH;
  const H = CARD_LOGICAL_HEIGHT;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);

  ctx.save();
  drawRoundedRectPath(ctx, 1, 1, W - 2, H - 2, 12);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.clip();

  // Top strip
  const topH = 30;
  ctx.fillStyle = theme.headerBg;
  ctx.fillRect(0, 0, W, topH);
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 8.2px ${SANS_FONT}`;
  ctx.textBaseline = 'middle';
  drawSpacedCenteredText(ctx, 'OFFICIAL IDENTIFICATION', W / 2, topH / 2 + 0.2, 1.2, W - 24);

  // Gold stripe
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, topH, W, 4);

  // Footer strip
  const footerH = 24;
  const footerY = H - footerH;
  ctx.fillStyle = theme.headerBg;
  ctx.fillRect(0, footerY, W, footerH);
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 7.4px ${SANS_FONT}`;
  ctx.textBaseline = 'middle';
  drawSpacedCenteredText(ctx, 'AUTHORIZED PERSONNEL ONLY', W / 2, footerY + footerH / 2 + 0.2, 0.9, W - 24);

  // Body layout
  const padX = 16;
  const innerW = W - padX * 2;
  const bodyTop = topH + 4 + 13;
  const bodyBottom = footerY - 12;

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  let y = bodyTop;

  const drawLabel = (text: string, x: number, ly: number) => {
    ctx.fillStyle = '#94a3b8';
    ctx.font = `800 6.8px ${SANS_FONT}`;
    ctx.fillText(text.toUpperCase(), x, ly);
  };

  const drawDivider = (dy: number) => {
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(padX, dy, innerW, 0.8);
  };

  // Official Email
  drawLabel('Official Email', padX, y);
  y += 9.5;
  ctx.fillStyle = '#1e293b';
  ctx.font = `600 9.6px ${SANS_FONT}`;
  const emailLines = wrapTextLines(ctx, user.email || '', innerW, 2);
  emailLines.forEach((line) => {
    ctx.fillText(line, padX, y);
    y += 12;
  });

  // Divider + SY & Status
  y += 5;
  drawDivider(y);
  y += 7;
  drawLabel('School Year', padX, y);
  drawLabel('Status', padX + innerW / 2 + 4, y);
  y += 9.5;
  ctx.fillStyle = '#1e293b';
  ctx.font = `700 9.8px ${SANS_FONT}`;
  ctx.fillText(truncateText(ctx, schoolYear || 'Active SY', innerW / 2 - 4), padX, y);
  ctx.fillStyle = '#047857';
  const statusText = (
    user.approvalStatus === 'approved' ? 'ACTIVE' : user.approvalStatus || 'ACTIVE'
  ).toUpperCase();
  ctx.fillText(statusText, padX + innerW / 2 + 4, y);
  y += 14;

  // Optional Advisory Class
  if (advisoryNames.length > 0) {
    y += 4;
    drawDivider(y);
    y += 7;
    drawLabel('Advisory Class', padX, y);
    y += 9.5;
    ctx.fillStyle = '#1e293b';
    ctx.font = `700 9.6px ${SANS_FONT}`;
    const advLines = wrapTextLines(ctx, advisoryNames.join(', '), innerW, 2);
    advLines.forEach((line) => {
      ctx.fillText(line, padX, y);
      y += 12;
    });
  }

  // Station / School
  const schoolName = school?.name || 'DepEd Public School';
  y += 4;
  drawDivider(y);
  y += 7;
  drawLabel('Station / School', padX, y);
  y += 9.5;
  ctx.fillStyle = '#1e293b';
  ctx.font = `700 9.6px ${SANS_FONT}`;
  const stLines = wrapTextLines(ctx, schoolName, innerW, 2);
  stLines.forEach((line) => {
    ctx.fillText(line, padX, y);
    y += 12;
  });
  if (school?.district) {
    ctx.fillStyle = '#64748b';
    ctx.font = `500 8.2px ${SANS_FONT}`;
    ctx.fillText(truncateText(ctx, `District of ${school.district}`, innerW), padX, y + 0.5);
    y += 11;
  }

  // Bottom notice + Signature block (anchored upward from footer)
  const sigTextH = 22;
  const sigImgH = assets.signatureImg ? 26 : 6;
  ctx.font = `italic 500 7.6px ${SANS_FONT}`;
  const noticeText = `This ID card is non-transferable and remains the property of ${schoolName}. If found, please return to the School Office.`;
  const noticeLines = wrapTextLines(ctx, noticeText, innerW, 3);
  const noticeH = noticeLines.length * 10;
  const bottomBlockH = noticeH + 9 + sigImgH + 3 + sigTextH;
  const bottomBlockY = bodyBottom - bottomBlockH;

  // Quick-Scan QR box centered nicely between details and bottom block
  const qrSize = 78;
  const qrBoxPad = 5;
  const qrCardPad = 8;
  const qrCardH = qrSize + qrBoxPad * 2 + qrCardPad * 2;
  const middleGap = bottomBlockY - y;
  const qrCardY = Math.max(y + 6, y + (middleGap - qrCardH) / 2);

  drawRoundedRectPath(ctx, padX, qrCardY, innerW, qrCardH, 8);
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.stroke();

  const innerQrBoxSize = qrSize + qrBoxPad * 2;
  drawRoundedRectPath(ctx, padX + qrCardPad, qrCardY + qrCardPad, innerQrBoxSize, innerQrBoxSize, 5);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 0.8;
  ctx.stroke();

  if (assets.qrImg) {
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      assets.qrImg,
      padX + qrCardPad + qrBoxPad,
      qrCardY + qrCardPad + qrBoxPad,
      qrSize,
      qrSize
    );
    ctx.restore();
  }

  // Text beside Quick-Scan QR
  const descX = padX + qrCardPad + innerQrBoxSize + 10;
  const descMaxW = padX + innerW - descX - 8;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#334155';
  ctx.font = `800 8px ${SANS_FONT}`;
  const descTitleLines = wrapTextLines(ctx, 'DTR QUICK-SCAN QR', descMaxW, 2);
  ctx.font = `500 7.6px ${SANS_FONT}`;
  const descBodyLines = wrapTextLines(
    ctx,
    'Present at the school ID scanner to record AM/PM Time In & Time Out.',
    descMaxW,
    4
  );
  const descTotalH = descTitleLines.length * 10 + 3 + descBodyLines.length * 10;
  let dy = qrCardY + (qrCardH - descTotalH) / 2;
  ctx.fillStyle = '#1e293b';
  ctx.font = `800 8px ${SANS_FONT}`;
  descTitleLines.forEach((line) => {
    ctx.fillText(line, descX, dy);
    dy += 10;
  });
  dy += 3;
  ctx.fillStyle = '#64748b';
  ctx.font = `500 7.6px ${SANS_FONT}`;
  descBodyLines.forEach((line) => {
    ctx.fillText(line, descX, dy);
    dy += 10;
  });

  // Draw Notice
  let ny = bottomBlockY;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#64748b';
  ctx.font = `italic 500 7.6px ${SANS_FONT}`;
  noticeLines.forEach((line) => {
    ctx.fillText(line, W / 2, ny);
    ny += 10;
  });
  ny += 9;

  // Draw Signature image (zero overlap above signatory line)
  if (assets.signatureImg) {
    drawImageContain(ctx, assets.signatureImg, W / 2 - 68, ny, 136, sigImgH);
  }
  ny += sigImgH + 2;

  const ruleW = innerW * 0.84;
  ctx.fillStyle = '#334155';
  ctx.fillRect((W - ruleW) / 2, ny, ruleW, 1);
  ny += 4;

  ctx.fillStyle = '#0f172a';
  ctx.font = `800 9.4px ${SANS_FONT}`;
  ctx.fillText(
    truncateText(ctx, (school?.headOfSchool || 'School Head / Principal').toUpperCase(), innerW - 10),
    W / 2,
    ny
  );
  ny += 11.5;

  ctx.fillStyle = '#64748b';
  ctx.font = `700 6.9px ${SANS_FONT}`;
  drawSpacedCenteredText(ctx, 'AUTHORIZED SIGNATORY', W / 2, ny, 0.8);

  ctx.restore();

  // Outer card crisp border
  drawRoundedRectPath(ctx, 0.75, 0.75, W - 1.5, H - 1.5, 12);
  ctx.strokeStyle = theme.border;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  return canvas;
}

/**
 * Combines Front (and optional Back) canvases into a single side-by-side PNG data URL
 * matching the exact system card preview.
 */
export function combineCardCanvasesToPngDataUrl(
  front: HTMLCanvasElement,
  back?: HTMLCanvasElement | null
): string {
  if (!back) {
    return front.toDataURL('image/png');
  }
  const gap = 36;
  const pad = 32;
  const out = document.createElement('canvas');
  out.width = front.width + gap + back.width + pad * 2;
  out.height = Math.max(front.height, back.height) + pad * 2;
  const ctx = out.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(front, pad, pad);
  ctx.drawImage(back, pad + front.width + gap, pad);
  return out.toDataURL('image/png');
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header.match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/png';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}
