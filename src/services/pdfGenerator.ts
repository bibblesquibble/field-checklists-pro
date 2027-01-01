import { jsPDF } from 'jspdf';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import {
  buildBriefFilename,
  buildUasFilename,
  isBriefRedStopActive,
  type DroneCheckStatus,
  type FlightModeOption,
  type JobBriefingData,
  type MadTableRow,
  type ProfileSettings,
  type QualityReviewBlock,
  type RiskLevel,
  type RiskRowState,
  type TemplateConfig,
  type UasChecklistRow,
  type UasPreflightData,
  type YesNa,
} from '../types/fieldChecklists';
import {
  ENVIRONMENTAL_ITEMS,
  MITIGATION_TOOL_ITEMS,
  PPE_ITEMS,
  SUBSTATION_ALL_MAD_TEXT,
  SUBSTATION_MAD_DEFAULT,
} from '../data/jobBriefDefaults';
import { formatLocalTimestamp, formatUsDate } from './locationWeather';

// US Letter width in points (612 x 792 pt)
const PAGE_W = 612;
const MARGIN = 24;
const USABLE_W = PAGE_W - MARGIN * 2; // 564 pt

type Rgb = [number, number, number];

const COLORS = {
  navy: [15, 31, 56] as Rgb,
  slateDark: [30, 41, 59] as Rgb,
  slateMid: [71, 85, 105] as Rgb,
  slateMuted: [148, 163, 184] as Rgb,
  border: [100, 116, 139] as Rgb,
  borderLight: [203, 213, 225] as Rgb,
  bgSubtle: [248, 250, 252] as Rgb,
  bgHeader: [241, 245, 249] as Rgb,
  bgBar: [226, 232, 240] as Rgb,
  white: [255, 255, 255] as Rgb,
  black: [15, 23, 42] as Rgb,
  crimson: [185, 28, 28] as Rgb,
  redFill: [254, 226, 226] as Rgb,
  redText: [127, 29, 29] as Rgb,
  amberBorder: [180, 83, 9] as Rgb,
  amberFill: [254, 243, 199] as Rgb,
  amberText: [120, 53, 15] as Rgb,
  greenBorder: [21, 128, 61] as Rgb,
  greenFill: [220, 252, 231] as Rgb,
  greenText: [20, 83, 45] as Rgb,
  yellowAlert: [254, 240, 138] as Rgb,
};

const ALL_FLIGHT_MODES: FlightModeOption[] = [
  'DJI Pilot',
  'DJI Go',
  'eMotion',
  'Litchi',
  'FreeFlight',
  'Other',
];

// ---------------------------------------------------------------------------
// Text Sanitization & Clamping Helpers (standard jsPDF Helvetica safe)
// ---------------------------------------------------------------------------

function cleanPdfText(
  raw: string | null | undefined,
  preserveNewlines = false
): string {
  if (!raw) return '';
  let text = String(raw)
    .replace(/\u2014|\u2013/g, '-')
    .replace(/\u2265/g, '>=')
    .replace(/\u2264/g, '<=')
    .replace(/\u00d7/g, 'x')
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '-')
    .replace(/[\u2713\u2714\u2610\u2611\u2612]/g, '');

  if (preserveNewlines) {
    text = text.replace(/\r\n?/g, '\n');
  } else {
    text = text.replace(/[\r\n]+/g, ' ');
  }

  // Keep printable ASCII + Latin-1 (preserves middot 0xB7, degree 0xB0, section 0xA7)
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (preserveNewlines && code === 10) {
      out += '\n';
    } else if (code >= 32 && code <= 255) {
      out += text[i];
    }
  }
  return preserveNewlines
    ? out.replace(/[ \t]+/g, ' ').trim()
    : out.replace(/\s+/g, ' ').trim();
}

function formatPdfDate(raw: string | null | undefined): string {
  return cleanPdfText(formatUsDate(raw), false);
}

function formatPdfTimestampText(raw: string | null | undefined): string {
  const cleaned = cleanPdfText(raw, false);
  if (!cleaned) return '';
  return cleaned.replace(
    /\b(\d{4})-(\d{2})-(\d{2})\b/g,
    (_m, yyyy: string, mm: string, dd: string) => `${mm}/${dd}/${yyyy}`
  );
}

function truncateSingleLine(
  doc: jsPDF,
  raw: string | null | undefined,
  maxWidth: number
): string {
  const text = cleanPdfText(raw, false);
  if (!text || maxWidth <= 4) return '';
  if (doc.getTextWidth(text) <= maxWidth) return text;
  const ellipsis = '...';
  const ellW = doc.getTextWidth(ellipsis);
  if (ellW >= maxWidth) return '';
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (doc.getTextWidth(text.slice(0, mid)) + ellW <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return text.slice(0, lo).trimEnd() + ellipsis;
}

function clampWrappedLines(
  doc: jsPDF,
  raw: string | null | undefined,
  maxWidth: number,
  maxLines: number,
  preserveNewlines = false
): string[] {
  const text = cleanPdfText(raw, preserveNewlines);
  if (!text || maxLines <= 0 || maxWidth <= 4) return [];
  const rawLines = doc.splitTextToSize(text, maxWidth) as string[];
  const lines = rawLines.map((l) => String(l).trimEnd());
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = truncateSingleLine(
    doc,
    kept[maxLines - 1].replace(/\.+$/, '') + '...',
    maxWidth
  );
  if (!kept[maxLines - 1].endsWith('...')) {
    kept[maxLines - 1] = truncateSingleLine(doc, kept[maxLines - 1], maxWidth - 10) + '...';
    kept[maxLines - 1] = truncateSingleLine(doc, kept[maxLines - 1], maxWidth);
  }
  return kept;
}

// ---------------------------------------------------------------------------
// Image Dimension Decoder & Contain-Fit Logo Drawer (ZERO stretching!)
// ---------------------------------------------------------------------------

interface DecodedImageInfo {
  width: number;
  height: number;
  format: 'JPEG' | 'PNG' | 'WEBP';
}

const BASE64_CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function decodeBase64ToBytes(b64: string, maxBytes = 131072): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/=]/g, '');
  const maxChars = Math.min(clean.length, Math.ceil((maxBytes * 4) / 3) + 4);
  const out: number[] = [];
  for (let i = 0; i < maxChars; i += 4) {
    const c1 = BASE64_CHARS.indexOf(clean[i] || '');
    const c2 = BASE64_CHARS.indexOf(clean[i + 1] || '');
    const c3 = clean[i + 2] === '=' ? -1 : BASE64_CHARS.indexOf(clean[i + 2] || '');
    const c4 = clean[i + 3] === '=' ? -1 : BASE64_CHARS.indexOf(clean[i + 3] || '');
    if (c1 < 0 || c2 < 0) break;
    out.push((c1 << 2) | (c2 >> 4));
    if (c3 >= 0) {
      out.push(((c2 & 15) << 4) | (c3 >> 2));
      if (c4 >= 0) {
        out.push(((c3 & 3) << 6) | c4);
      }
    }
    if (out.length >= maxBytes) break;
  }
  return new Uint8Array(out);
}

function parsePngDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24) return null;
  if (
    bytes[0] !== 0x89 ||
    bytes[1] !== 0x50 ||
    bytes[2] !== 0x4e ||
    bytes[3] !== 0x47
  ) {
    return null;
  }
  const width =
    ((bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19]) >>> 0;
  const height =
    ((bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23]) >>> 0;
  if (width > 0 && height > 0) return { width, height };
  return null;
}

function parseJpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let pos = 2;
  while (pos + 4 < bytes.length) {
    if (bytes[pos] !== 0xff) {
      pos += 1;
      continue;
    }
    while (pos < bytes.length && bytes[pos] === 0xff) {
      pos += 1;
    }
    if (pos >= bytes.length) break;
    const marker = bytes[pos];
    pos += 1;

    if (
      marker === 0x00 ||
      marker === 0x01 ||
      marker === 0xd8 ||
      marker === 0xd9 ||
      (marker >= 0xd0 && marker <= 0xd7)
    ) {
      continue;
    }

    if (pos + 2 > bytes.length) break;
    const segLen = (bytes[pos] << 8) | bytes[pos + 1];
    if (segLen < 2) break;

    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);

    if (isSof && pos + 7 < bytes.length) {
      const height = (bytes[pos + 3] << 8) | bytes[pos + 4];
      const width = (bytes[pos + 5] << 8) | bytes[pos + 6];
      if (width > 0 && height > 0) return { width, height };
    }

    pos += segLen;
  }
  return null;
}

function parseWebpDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 30) return null;
  const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const webp = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (riff !== 'RIFF' || webp !== 'WEBP') return null;
  const chunk = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
  if (chunk === 'VP8 ' && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
    const width = (bytes[26] | (bytes[27] << 8)) & 0x3fff;
    const height = (bytes[28] | (bytes[29] << 8)) & 0x3fff;
    if (width > 0 && height > 0) return { width, height };
  } else if (chunk === 'VP8L' && bytes[20] === 0x2f) {
    const bits =
      (bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24)) >>> 0;
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    if (width > 0 && height > 0) return { width, height };
  } else if (chunk === 'VP8X') {
    const width = (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)) + 1;
    const height = (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)) + 1;
    if (width > 0 && height > 0) return { width, height };
  }
  return null;
}

function getDataUrlImageInfo(dataUrl: string): DecodedImageInfo | null {
  const match = /^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/i.exec(dataUrl.trim());
  if (!match) return null;
  const rawType = match[1].toLowerCase();
  const format: 'JPEG' | 'PNG' | 'WEBP' =
    rawType === 'png' ? 'PNG' : rawType === 'webp' ? 'WEBP' : 'JPEG';
  const bytes = decodeBase64ToBytes(match[2]);
  const dims =
    format === 'PNG'
      ? parsePngDimensions(bytes)
      : format === 'WEBP'
        ? parseWebpDimensions(bytes)
        : parseJpegDimensions(bytes);
  if (!dims) return null;
  return { ...dims, format };
}

function drawContainLogo(
  doc: jsPDF,
  dataUrl: string | null | undefined,
  boxX: number,
  boxY: number,
  maxW: number,
  maxH: number,
  align: 'left' | 'right' | 'center'
): boolean {
  if (!dataUrl || !dataUrl.trim().startsWith('data:image/')) return false;
  let info = getDataUrlImageInfo(dataUrl);
  if (!info) {
    try {
      const props = doc.getImageProperties(dataUrl);
      if (props && props.width > 0 && props.height > 0) {
        const fmt = String(props.fileType || 'JPEG').toUpperCase();
        info = {
          width: props.width,
          height: props.height,
          format: fmt === 'PNG' ? 'PNG' : fmt === 'WEBP' ? 'WEBP' : 'JPEG',
        };
      }
    } catch {
      return false;
    }
  }
  if (!info || info.width <= 0 || info.height <= 0) return false;

  const pad = 1.5;
  const innerW = Math.max(4, maxW - pad * 2);
  const innerH = Math.max(4, maxH - pad * 2);
  const scale = Math.min(innerW / info.width, innerH / info.height);
  const drawW = info.width * scale;
  const drawH = info.height * scale;

  let drawX = boxX + pad;
  if (align === 'right') {
    drawX = boxX + maxW - pad - drawW;
  } else if (align === 'center') {
    drawX = boxX + (maxW - drawW) / 2;
  }
  const drawY = boxY + (maxH - drawH) / 2;

  // Clean white backing rect behind logo
  setFill(doc, COLORS.white);
  setStroke(doc, COLORS.borderLight, 0.4);
  doc.rect(drawX - pad, drawY - pad, drawW + pad * 2, drawH + pad * 2, 'FD');

  try {
    doc.addImage(dataUrl, info.format, drawX, drawY, drawW, drawH, undefined, 'FAST');
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Crisp Vector Drawing Primitives (ZERO Unicode checkmark/box glyphs!)
// ---------------------------------------------------------------------------

function setStroke(doc: jsPDF, rgb: Rgb, width = 0.6): void {
  doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
  doc.setLineWidth(width);
}

function setFill(doc: jsPDF, rgb: Rgb): void {
  doc.setFillColor(rgb[0], rgb[1], rgb[2]);
}

function setText(doc: jsPDF, rgb: Rgb, size: number, style: 'normal' | 'bold' = 'normal'): void {
  doc.setTextColor(rgb[0], rgb[1], rgb[2]);
  doc.setFont('helvetica', style);
  doc.setFontSize(size);
}

function drawCheckbox(
  doc: jsPDF,
  x: number,
  y: number,
  size: number,
  checked: boolean,
  opts?: {
    borderColor?: Rgb;
    fillColor?: Rgb;
    checkColor?: Rgb;
  }
): void {
  const border = opts?.borderColor ?? COLORS.slateDark;
  const fill = opts?.fillColor ?? COLORS.white;
  const check = opts?.checkColor ?? COLORS.navy;

  setFill(doc, fill);
  setStroke(doc, border, 0.65);
  doc.rect(x, y, size, size, 'FD');

  if (checked) {
    setStroke(doc, check, Math.max(1.05, size * 0.17));
    doc.setLineCap('round');
    doc.setLineJoin('round');
    const x1 = x + size * 0.18;
    const y1 = y + size * 0.53;
    const x2 = x + size * 0.42;
    const y2 = y + size * 0.78;
    const x3 = x + size * 0.84;
    const y3 = y + size * 0.22;
    doc.line(x1, y1, x2, y2);
    doc.line(x2, y2, x3, y3);
    doc.setLineCap('butt');
    doc.setLineJoin('miter');
  }
}

function drawVectorX(
  doc: jsPDF,
  x: number,
  y: number,
  size: number,
  color: Rgb = COLORS.crimson
): void {
  setStroke(doc, color, Math.max(1.0, size * 0.18));
  doc.setLineCap('round');
  doc.line(x + size * 0.18, y + size * 0.18, x + size * 0.82, y + size * 0.82);
  doc.line(x + size * 0.82, y + size * 0.18, x + size * 0.18, y + size * 0.82);
  doc.setLineCap('butt');
}

function drawYesNaInline(
  doc: jsPDF,
  x: number,
  baselineY: number,
  value: YesNa,
  fontSize = 6.8,
  dimmed = false
): void {
  const boxSize = 7;
  const boxY = baselineY - boxSize + 1.2;
  const textColor = dimmed ? COLORS.slateMid : COLORS.black;

  drawCheckbox(doc, x, boxY, boxSize, value === 'YES', {
    borderColor: dimmed ? COLORS.slateMuted : COLORS.slateDark,
  });
  setText(doc, textColor, fontSize, 'normal');
  doc.text('Yes', x + boxSize + 2.5, baselineY);

  const naX = x + boxSize + 17;
  drawCheckbox(doc, naX, boxY, boxSize, value === 'NA', {
    borderColor: value === 'NA' ? COLORS.slateDark : dimmed ? COLORS.slateMuted : COLORS.slateDark,
    checkColor: COLORS.navy,
  });
  setText(doc, value === 'NA' ? COLORS.slateDark : textColor, fontSize, value === 'NA' ? 'bold' : 'normal');
  doc.text('N/A', naX + boxSize + 2.5, baselineY);
}

function drawHealthNYInline(
  doc: jsPDF,
  x: number,
  baselineY: number,
  value: 'N' | 'Y',
  fontSize = 7
): void {
  const boxSize = 7;
  const boxY = baselineY - boxSize + 1.2;

  drawCheckbox(doc, x, boxY, boxSize, value === 'N');
  setText(doc, COLORS.black, fontSize, 'bold');
  doc.text('N', x + boxSize + 2.5, baselineY);

  const yX = x + boxSize + 14;
  drawCheckbox(doc, yX, boxY, boxSize, value === 'Y', {
    borderColor: value === 'Y' ? COLORS.crimson : COLORS.slateDark,
    checkColor: value === 'Y' ? COLORS.crimson : COLORS.navy,
  });
  setText(doc, value === 'Y' ? COLORS.crimson : COLORS.black, fontSize, 'bold');
  doc.text('Y', yX + boxSize + 2.5, baselineY);
}

function drawUasStatusCell(
  doc: jsPDF,
  cellX: number,
  cellY: number,
  cellW: number,
  cellH: number,
  status: DroneCheckStatus
): void {
  const cx = cellX + cellW / 2;
  const cy = cellY + cellH / 2;

  if (status === 'PASS') {
    const size = Math.min(9.5, cellH - 3.5);
    drawCheckbox(doc, cx - size / 2, cy - size / 2, size, true, {
      fillColor: COLORS.greenFill,
      borderColor: COLORS.greenBorder,
      checkColor: COLORS.greenBorder,
    });
    return;
  }

  if (status === 'STOP') {
    const pillW = Math.min(26, cellW - 3);
    const pillH = Math.min(11.5, cellH - 2);
    const px = cx - pillW / 2;
    const py = cy - pillH / 2;
    setFill(doc, COLORS.redFill);
    setStroke(doc, COLORS.crimson, 0.9);
    doc.rect(px, py, pillW, pillH, 'FD');
    drawVectorX(doc, px + 1.5, py + (pillH - 5.2) / 2, 5.2, COLORS.crimson);
    setText(doc, COLORS.crimson, 5.4, 'bold');
    doc.text('STOP', px + 8.3, py + pillH * 0.73);
    return;
  }

  if (status === 'NA') {
    const pillW = Math.min(22, cellW - 4);
    const pillH = Math.min(11, cellH - 2.5);
    const px = cx - pillW / 2;
    const py = cy - pillH / 2;
    setFill(doc, COLORS.bgHeader);
    setStroke(doc, COLORS.border, 0.6);
    doc.rect(px, py, pillW, pillH, 'FD');
    setText(doc, COLORS.slateDark, 5.8, 'bold');
    doc.text('N/A', cx, py + pillH * 0.73, { align: 'center' });
    return;
  }

  const size = Math.min(9, cellH - 3.5);
  drawCheckbox(doc, cx - size / 2, cy - size / 2, size, false);
}

// ---------------------------------------------------------------------------
// LAYOUT #1: buildJobBriefPdfDoc — STRICTLY 2 LETTER PAGES (612 x 792 pt)
// ---------------------------------------------------------------------------

function drawLabeledField(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  value: string | null | undefined,
  opts?: { drawBorder?: boolean; dimmed?: boolean; valueFontSize?: number }
): void {
  if (opts?.drawBorder !== false) {
    setStroke(doc, COLORS.borderLight, 0.5);
    doc.rect(x, y, w, h, 'S');
  }
  const textY = y + h * 0.67;
  const cleanedVal = cleanPdfText(value, false);
  const labelDim = Boolean(opts?.dimmed && !cleanedVal);
  setText(doc, labelDim ? COLORS.slateMid : COLORS.slateDark, 6.6, 'bold');
  doc.text(label, x + 3.5, textY);
  const labelW = doc.getTextWidth(label) + 3;
  const valX = x + 3.5 + labelW;
  const availW = Math.max(4, w - (valX - x) - 3);
  setText(
    doc,
    cleanedVal ? COLORS.black : COLORS.slateMid,
    opts?.valueFontSize ?? 7.0,
    'normal'
  );
  doc.text(truncateSingleLine(doc, cleanedVal, availW), valX, textY);
}

function drawQualityReviewBox(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  title: string,
  review: QualityReviewBlock
): void {
  const compact = h < 122;
  const hdrH = compact ? 13.5 : 15;
  const rowH = compact ? 14.5 : 17;
  const botH = compact ? 17.5 : 20;

  setFill(doc, COLORS.white);
  setStroke(doc, COLORS.slateDark, 0.75);
  doc.rect(x, y, w, h, 'FD');

  // Header band
  setFill(doc, COLORS.slateDark);
  doc.rect(x, y, w, hdrH, 'F');
  setText(doc, COLORS.white, compact ? 7.2 : 7.6, 'bold');
  doc.text(title, x + w / 2, y + hdrH * 0.7, { align: 'center' });

  // Row 1: Post Job Briefing
  const r1Y = y + hdrH;
  setStroke(doc, COLORS.borderLight, 0.45);
  doc.line(x, r1Y + rowH, x + w, r1Y + rowH);
  setText(doc, COLORS.slateDark, compact ? 6.5 : 6.8, 'bold');
  doc.text('Post Job Briefing:', x + 4, r1Y + rowH * 0.68);
  drawYesNaInline(doc, x + w - 76, r1Y + rowH * 0.68, review.postJobBriefing, compact ? 6.5 : 6.8);

  // Row 2: Follow Up Required
  const r2Y = r1Y + rowH;
  setStroke(doc, COLORS.borderLight, 0.45);
  doc.line(x, r2Y + rowH, x + w, r2Y + rowH);
  setText(doc, COLORS.slateDark, compact ? 6.5 : 6.8, 'bold');
  doc.text('Follow Up Required:', x + 4, r2Y + rowH * 0.68);
  drawYesNaInline(doc, x + w - 76, r2Y + rowH * 0.68, review.followUpRequired, compact ? 6.5 : 6.8);

  // Comments block
  const cY = r2Y + rowH;
  const cH = Math.max(16, h - hdrH - rowH * 2 - botH);
  setText(doc, COLORS.slateDark, compact ? 6.4 : 6.6, 'bold');
  doc.text('Comments:', x + 4, cY + (compact ? 8.5 : 10));
  const commentLineH = compact ? 8.4 : 9.5;
  const commentStartOffset = compact ? 17 : 20;
  const maxCommentLines = Math.max(1, Math.min(4, Math.floor((cH - commentStartOffset + 6) / commentLineH)));
  setText(doc, COLORS.black, compact ? 6.7 : 7, 'normal');
  const lines = clampWrappedLines(doc, review.comments, w - 9, maxCommentLines, true);
  lines.forEach((line, idx) => {
    const ly = cY + commentStartOffset + idx * commentLineH;
    if (ly <= cY + cH - 2) {
      doc.text(line, x + 4, ly);
    }
  });

  // Bottom Initials / Date row
  const bY = y + h - botH;
  setStroke(doc, COLORS.borderLight, 0.5);
  doc.line(x, bY, x + w, bY);
  const splitX = x + Math.floor(w * 0.52);
  doc.line(splitX, bY, splitX, y + h);
  drawLabeledField(doc, x, bY, splitX - x, botH, 'Initials:', review.initials, {
    drawBorder: false,
  });
  drawLabeledField(doc, splitX, bY, x + w - splitX, botH, 'Date:', formatPdfDate(review.date), {
    drawBorder: false,
  });
}

interface MadGridLayout {
  rows: MadTableRow[];
  hasPG: boolean;
  hasPP: boolean;
  isMultiCol: boolean;
  panelCount: number;
  rowsPerPanel: number;
  hdrH: number;
  subHdrH: number;
  rowH: number;
  dataFontSize: number;
  subHdrFontSize: number;
  totalH: number;
  truncatedCount: number;
}

function computeMadGridLayout(
  rawRows: MadTableRow[] | undefined,
  maxAllowedH: number
): MadGridLayout {
  const rows = (Array.isArray(rawRows) ? rawRows : []).filter(
    (r) =>
      Boolean(cleanPdfText(r.voltageLabel, false)) ||
      Boolean(cleanPdfText(r.unqualifiedText, false)) ||
      Boolean(cleanPdfText(r.madText, false))
  );

  const hdrH = 12.5;
  if (rows.length === 0) {
    return {
      rows: [],
      hasPG: false,
      hasPP: false,
      isMultiCol: false,
      panelCount: 0,
      rowsPerPanel: 1,
      hdrH,
      subHdrH: 0,
      rowH: 14.5,
      dataFontSize: 6.3,
      subHdrFontSize: 6.0,
      totalH: Math.min(maxAllowedH, hdrH + 14.5),
      truncatedCount: 0,
    };
  }

  const hasPG = rows.some((r) => Boolean(cleanPdfText(r.phaseToGroundText, false)));
  const hasPP = rows.some((r) => Boolean(cleanPdfText(r.phaseToPhaseText, false)));
  const isMultiCol = hasPG || hasPP;

  let panelCount = isMultiCol
    ? rows.length <= 2
      ? 1
      : 2
    : rows.length <= 1
      ? 1
      : rows.length <= 4
        ? 2
        : 3;

  const subHdrH = 9.5;
  const padBottom = 2;
  let rowsPerPanel = Math.ceil(rows.length / panelCount);
  let rowH = 10.6;
  let totalH = hdrH + subHdrH + rowsPerPanel * rowH + padBottom;
  let truncatedCount = 0;

  if (totalH > maxAllowedH) {
    // For extreme 2-col row counts, try 4 panels before shrinking aggressively
    if (!isMultiCol && panelCount < 4 && rows.length > 18) {
      panelCount = 4;
      rowsPerPanel = Math.ceil(rows.length / panelCount);
    }
    const availBodyH = Math.max(12, maxAllowedH - hdrH - subHdrH - padBottom);
    const fitRowH = availBodyH / rowsPerPanel;
    if (fitRowH >= 6.8) {
      rowH = fitRowH;
      totalH = hdrH + subHdrH + rowsPerPanel * rowH + padBottom;
    } else {
      rowH = 6.8;
      const maxVisiblePerPanel = Math.max(1, Math.floor(availBodyH / rowH));
      const maxVisibleTotal = maxVisiblePerPanel * panelCount;
      truncatedCount = Math.max(0, rows.length - maxVisibleTotal);
      rowsPerPanel = maxVisiblePerPanel;
      totalH = Math.min(maxAllowedH, hdrH + subHdrH + rowsPerPanel * rowH + padBottom);
    }
  }

  const dataFontSize = Math.max(5.2, Math.min(6.3, rowH * 0.6));
  const subHdrFontSize = Math.max(5.2, Math.min(6.0, dataFontSize));

  return {
    rows: truncatedCount > 0 ? rows.slice(0, rowsPerPanel * panelCount) : rows,
    hasPG,
    hasPP,
    isMultiCol,
    panelCount,
    rowsPerPanel,
    hdrH,
    subHdrH,
    rowH,
    dataFontSize,
    subHdrFontSize,
    totalH,
    truncatedCount,
  };
}

function drawMadDistanceGrid(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  layout: MadGridLayout,
  brief: JobBriefingData,
  template: TemplateConfig
): void {
  // Outer framed box
  setFill(doc, COLORS.white);
  setStroke(doc, COLORS.navy, 0.75);
  doc.rect(x, y, w, layout.totalH, 'FD');

  // Header Strip (dark slate/navy with right-aligned All MAD Reviewed w/ Crew check)
  setFill(doc, COLORS.slateDark);
  doc.rect(x, y, w, layout.hdrH, 'F');

  const reviewVal: YesNa = brief.allMadReviewed ?? 'PENDING';
  const hdrTextY = y + layout.hdrH * 0.72;
  const checkSize = 6.2;
  const checkY = y + (layout.hdrH - checkSize) / 2;

  // Right-aligned: "All MAD Reviewed w/ Crew: [ ] Yes  [ ] N/A"
  const rightAreaW = 158;
  const reviewLabelX = x + w - rightAreaW;
  setText(doc, COLORS.white, 6.0, 'bold');
  doc.text('All MAD Reviewed w/ Crew:', reviewLabelX, hdrTextY);

  const yesBoxX = reviewLabelX + 86;
  drawCheckbox(doc, yesBoxX, checkY, checkSize, reviewVal === 'YES', {
    fillColor: COLORS.white,
    borderColor: COLORS.white,
    checkColor: COLORS.navy,
  });
  setText(doc, COLORS.white, 6.1, 'bold');
  doc.text('Yes', yesBoxX + checkSize + 2.2, hdrTextY);

  const naBoxX = yesBoxX + checkSize + 18;
  drawCheckbox(doc, naBoxX, checkY, checkSize, reviewVal === 'NA', {
    fillColor: COLORS.white,
    borderColor: COLORS.white,
    checkColor: COLORS.navy,
  });
  setText(doc, COLORS.white, 6.1, 'bold');
  doc.text('N/A', naBoxX + checkSize + 2.2, hdrTextY);

  // Left-aligned title + optional effective date (avoid duplicating if already in title) + optional source note
  const titleBase = cleanPdfText(template.madTableTitle, false) || 'ALL MAD DISTANCES';
  const effDate = cleanPdfText(template.madTableEffectiveDate, false);
  const srcNote = cleanPdfText(template.madTableSourceNote, false);
  const leftParts = [titleBase];
  if (effDate && !titleBase.toLowerCase().includes(effDate.toLowerCase())) {
    leftParts.push(effDate);
  }
  let headerLeft = leftParts.join(' \u00b7 ');
  if (srcNote) headerLeft = `${headerLeft} (${srcNote})`;

  setText(doc, COLORS.white, 6.4, 'bold');
  doc.text(truncateSingleLine(doc, headerLeft, w - rightAreaW - 16), x + 4, hdrTextY);

  // Empty table notice
  if (layout.rows.length === 0) {
    const bodyY = y + layout.hdrH;
    const bodyH = layout.totalH - layout.hdrH;
    setFill(doc, COLORS.amberFill);
    doc.rect(x + 0.5, bodyY, w - 1, bodyH - 0.5, 'F');
    setText(doc, COLORS.amberText, 6.5, 'bold');
    doc.text(
      truncateSingleLine(
        doc,
        'MAD Table not configured - add official substation MAD distances in Setup -> MAD Table.',
        w - 10
      ),
      x + w / 2,
      bodyY + bodyH * 0.68,
      { align: 'center' }
    );
    return;
  }

  // Side-by-side panels
  const panelGap = 3.5;
  const sidePad = 2;
  const innerW = w - sidePad * 2;
  const panelW = (innerW - panelGap * (layout.panelCount - 1)) / layout.panelCount;
  const subHdrY = y + layout.hdrH;
  const bodyTopY = subHdrY + layout.subHdrH;

  // Determine columns per panel
  interface ColDef {
    label: string;
    frac: number;
    bold?: boolean;
    getVal: (row: MadTableRow) => string;
  }

  const cols: ColDef[] = !layout.isMultiCol
    ? [
        {
          label: 'Voltage',
          frac: 0.45,
          bold: true,
          getVal: (r) => cleanPdfText(r.voltageLabel, false),
        },
        {
          label: 'MAD Distance',
          frac: 0.55,
          getVal: (r) =>
            cleanPdfText(r.unqualifiedText, false) || cleanPdfText(r.madText, false),
        },
      ]
    : layout.hasPG && layout.hasPP
      ? [
          {
            label: 'Voltage',
            frac: 0.36,
            bold: true,
            getVal: (r) => cleanPdfText(r.voltageLabel, false),
          },
          {
            label: 'Unqual / Pri',
            frac: 0.22,
            getVal: (r) =>
              cleanPdfText(r.unqualifiedText, false) || cleanPdfText(r.madText, false),
          },
          {
            label: 'Qual P-G',
            frac: 0.21,
            getVal: (r) => cleanPdfText(r.phaseToGroundText, false) || '--',
          },
          {
            label: 'Qual P-P',
            frac: 0.21,
            getVal: (r) => cleanPdfText(r.phaseToPhaseText, false) || '--',
          },
        ]
      : layout.hasPG
        ? [
            {
              label: 'Voltage',
              frac: 0.32,
              bold: true,
              getVal: (r) => cleanPdfText(r.voltageLabel, false),
            },
            {
              label: 'Unqual / Pri',
              frac: 0.34,
              getVal: (r) =>
                cleanPdfText(r.unqualifiedText, false) || cleanPdfText(r.madText, false),
            },
            {
              label: 'Qual P-G',
              frac: 0.34,
              getVal: (r) => cleanPdfText(r.phaseToGroundText, false) || '--',
            },
          ]
        : [
            {
              label: 'Voltage',
              frac: 0.32,
              bold: true,
              getVal: (r) => cleanPdfText(r.voltageLabel, false),
            },
            {
              label: 'Unqual / Pri',
              frac: 0.34,
              getVal: (r) =>
                cleanPdfText(r.unqualifiedText, false) || cleanPdfText(r.madText, false),
            },
            {
              label: 'Qual P-P',
              frac: 0.34,
              getVal: (r) => cleanPdfText(r.phaseToPhaseText, false) || '--',
            },
          ];

  for (let p = 0; p < layout.panelCount; p += 1) {
    const px = x + sidePad + p * (panelW + panelGap);
    const slice = layout.rows.slice(
      p * layout.rowsPerPanel,
      (p + 1) * layout.rowsPerPanel
    );
    const panelH = layout.subHdrH + layout.rowsPerPanel * layout.rowH;

    // Column subheader strip
    setFill(doc, COLORS.bgBar);
    doc.rect(px, subHdrY, panelW, layout.subHdrH, 'F');

    let cx = px;
    const colOffsets: { x: number; w: number; col: ColDef }[] = cols.map((col, idx) => {
      const cw =
        idx === cols.length - 1
          ? px + panelW - cx
          : Number((panelW * col.frac).toFixed(2));
      const item = { x: cx, w: cw, col };
      cx += cw;
      return item;
    });

    setText(doc, COLORS.navy, layout.subHdrFontSize, 'bold');
    colOffsets.forEach(({ x: ox, w: ow, col }) => {
      doc.text(truncateSingleLine(doc, col.label, ow - 3), ox + 2.2, subHdrY + layout.subHdrH * 0.74);
    });

    // Data rows with alternating zebra shading
    for (let r = 0; r < layout.rowsPerPanel; r += 1) {
      const ry = bodyTopY + r * layout.rowH;
      const rowData = slice[r];
      setFill(doc, r % 2 === 1 ? COLORS.bgHeader : COLORS.white);
      doc.rect(px, ry, panelW, layout.rowH, 'F');

      setStroke(doc, COLORS.borderLight, 0.35);
      doc.line(px, ry, px + panelW, ry);

      if (rowData) {
        const isLastOverflowCell =
          layout.truncatedCount > 0 &&
          p === layout.panelCount - 1 &&
          r === layout.rowsPerPanel - 1;
        const textBaseline = ry + layout.rowH * 0.72;
        colOffsets.forEach(({ x: ox, w: ow, col }, cIdx) => {
          let val = col.getVal(rowData);
          if (isLastOverflowCell && cIdx === colOffsets.length - 1) {
            val = `${val} (+${layout.truncatedCount})`;
          }
          setText(
            doc,
            col.bold ? COLORS.navy : COLORS.black,
            layout.dataFontSize,
            col.bold ? 'bold' : 'normal'
          );
          doc.text(truncateSingleLine(doc, val, ow - 3.5), ox + 2.2, textBaseline);
        });
      }
    }

    // Crisp vertical column dividers & outer panel frame
    setStroke(doc, COLORS.borderLight, 0.4);
    for (let c = 1; c < colOffsets.length; c += 1) {
      doc.line(colOffsets[c].x, subHdrY, colOffsets[c].x, subHdrY + panelH);
    }
    setStroke(doc, COLORS.border, 0.55);
    doc.rect(px, subHdrY, panelW, panelH, 'S');
  }
}

function drawRiskLevelStack(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  selected: RiskLevel
): void {
  const levels: RiskLevel[] = ['LOW', 'MED', 'HIGH'];
  const padX = 5;
  const padY = 4;
  const gap = 3;
  const pillW = w - padX * 2;
  const pillH = (h - padY * 2 - gap * 2) / 3;

  levels.forEach((lvl, idx) => {
    const py = y + padY + idx * (pillH + gap);
    const isSel = selected === lvl;
    const fill = isSel
      ? lvl === 'LOW'
        ? COLORS.greenFill
        : lvl === 'MED'
          ? COLORS.amberFill
          : COLORS.redFill
      : COLORS.white;
    const border = isSel
      ? lvl === 'LOW'
        ? COLORS.greenBorder
        : lvl === 'MED'
          ? COLORS.amberBorder
          : COLORS.crimson
      : COLORS.borderLight;
    const textCol = isSel
      ? lvl === 'LOW'
        ? COLORS.greenText
        : lvl === 'MED'
          ? COLORS.amberText
          : COLORS.redText
      : COLORS.slateMuted;

    setFill(doc, fill);
    setStroke(doc, border, isSel ? 1.0 : 0.45);
    doc.rect(x + padX, py, pillW, pillH, 'FD');

    if (isSel) {
      drawCheckbox(doc, x + padX + 4, py + (pillH - 7) / 2, 7, true, {
        fillColor: COLORS.white,
        borderColor: border,
        checkColor: border,
      });
    }
    setText(doc, textCol, isSel ? 7.4 : 6.7, isSel ? 'bold' : 'normal');
    doc.text(lvl, x + padX + (isSel ? pillW / 2 + 4 : pillW / 2), py + pillH * 0.67, {
      align: 'center',
    });
  });
}

function drawBriefPageFooter(
  doc: jsPDF,
  template: TemplateConfig,
  pageNum: 1 | 2,
  localTimestamp: string
): void {
  const ruleY = 762;
  setStroke(doc, COLORS.borderLight, 0.5);
  doc.line(MARGIN, ruleY, PAGE_W - MARGIN, ruleY);

  const legal = cleanPdfText(template.briefLegalFooter, false);
  if (legal) {
    setText(doc, COLORS.slateMid, 6, 'normal');
    doc.text(truncateSingleLine(doc, legal, 365), MARGIN, 773);
  }

  setText(doc, COLORS.slateMid, 6.5, 'normal');
  doc.text(
    `Page ${pageNum} of 2 \u00b7 Generated ${cleanPdfText(localTimestamp)}`,
    PAGE_W - MARGIN,
    773,
    { align: 'right' }
  );
}

function resolveCanonicalRiskRows(rows: RiskRowState[]): RiskRowState[] {
  const orderedIds: RiskRowState['id'][] = [
    'workArea',
    'seasonal',
    'energySources',
    'lineOfFire',
    'errorTraps',
  ];
  const fallbackTitles: Record<RiskRowState['id'], string> = {
    workArea: 'Work Area Protection',
    seasonal: 'Seasonal Conditions',
    energySources: 'Energy Sources',
    lineOfFire: 'Line-Of-Fire',
    errorTraps: 'Error Traps',
  };

  return orderedIds.map((id, idx) => {
    const found = rows.find((r) => r.id === id) ?? rows[idx];
    if (found) return found;
    return {
      id,
      title: fallbackTitles[id],
      subHazards: [],
      selectedSubHazards: [],
      before: 'LOW',
      mitigationNotes: '',
      after: 'LOW',
    };
  });
}

export function buildJobBriefPdfDoc(
  brief: JobBriefingData,
  template: TemplateConfig
): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'letter',
  });
  const localTimestamp = formatLocalTimestamp();

  // =========================================================================
  // PAGE 1 OF 2
  // =========================================================================

  // 1. Top Header Bar (y=20..46)
  const formCode = cleanPdfText(template.briefFormCode, false);
  if (formCode) {
    setText(doc, COLORS.slateMid, 7, 'bold');
    doc.text(truncateSingleLine(doc, formCode, 148), MARGIN, 35);
  }

  const formTitle =
    cleanPdfText(template.briefFormTitle, false) || 'Field Job Briefing Tool';
  setText(doc, COLORS.navy, 13, 'bold');
  doc.text(truncateSingleLine(doc, formTitle, 260), PAGE_W / 2, 36, {
    align: 'center',
  });

  if (template.companyLogoDataUrl) {
    drawContainLogo(doc, template.companyLogoDataUrl, PAGE_W - MARGIN - 115, 20, 115, 24, 'right');
  }

  // 2. Red Emergency Strip (y=48..63)
  const emergencyPhone = cleanPdfText(template.briefEmergencyPhone, false) || '9-1-1';
  const dispatchPhone = cleanPdfText(template.briefDispatchPhone, false);
  const emergencyLine = dispatchPhone
    ? `For emergency dial ${emergencyPhone}   |   Dispatch/OCC: ${dispatchPhone}`
    : `For emergency dial ${emergencyPhone}`;
  setFill(doc, COLORS.crimson);
  doc.rect(MARGIN, 48, USABLE_W, 15, 'F');
  setText(doc, COLORS.white, 8.2, 'bold');
  doc.text(truncateSingleLine(doc, emergencyLine, USABLE_W - 10), PAGE_W / 2, 58.2, {
    align: 'center',
  });

  // 3. Top 2-Column Header & Legible Employee Initials Table (y=66..196, h=130)
  const topY = 66;
  const topH = 130;
  const leftW = 266;
  const rightW = USABLE_W - leftW; // 298 pt (wider Job Locations column!)
  const rightX = MARGIN + leftW;

  setFill(doc, COLORS.white);
  setStroke(doc, COLORS.slateDark, 0.8);
  doc.rect(MARGIN, topY, USABLE_W, topH, 'FD');
  doc.line(rightX, topY, rightX, topY + topH);

  // Left side fields
  drawLabeledField(doc, MARGIN, topY, 98, 18, 'Work Order #:', brief.workOrderNo);
  drawLabeledField(doc, MARGIN + 98, topY, 78, 18, 'Task #:', brief.taskNo);
  drawLabeledField(doc, MARGIN + 176, topY, 90, 18, 'Date:', formatPdfDate(brief.date));

  drawLabeledField(doc, MARGIN, topY + 18, leftW, 18, 'Job Location:', brief.jobLocation);

  const supText = [brief.supervisorName?.trim(), brief.supervisorPhone?.trim()]
    .filter(Boolean)
    .join('  ');
  drawLabeledField(doc, MARGIN, topY + 36, leftW, 18, 'Supervisor & Phone:', supText);

  drawLabeledField(
    doc,
    MARGIN,
    topY + 54,
    leftW,
    18,
    'Person Giving Job Brief:',
    brief.personGivingBrief
  );

  // Job Description / Overview + Site Context Tag
  const descY = topY + 72;
  const descH = topH - 72; // 58 pt
  setStroke(doc, COLORS.borderLight, 0.5);
  doc.rect(MARGIN, descY, leftW, descH, 'S');
  setText(doc, COLORS.slateDark, 6.6, 'bold');
  doc.text('Job Description / Overview:', MARGIN + 3.5, descY + 10);

  let siteTag = '';
  if (brief.siteContext === 'activeSubstation') {
    siteTag = 'ACTIVE SUBSTATION';
  } else if (brief.siteContext === 'other') {
    siteTag = cleanPdfText(brief.siteContextOther, false) || 'OTHER SITE';
  }
  if (siteTag) {
    const tagText = truncateSingleLine(doc, siteTag, 122);
    setText(doc, COLORS.amberText, 6.0, 'bold');
    const tagW = doc.getTextWidth(tagText) + 8;
    const tagX = MARGIN + leftW - tagW - 3;
    setFill(doc, COLORS.amberFill);
    setStroke(doc, COLORS.amberBorder, 0.6);
    doc.rect(tagX, descY + 2.2, tagW, 10.5, 'FD');
    setText(doc, COLORS.amberText, 6.0, 'bold');
    doc.text(tagText, tagX + 4, descY + 9.5);
  }

  setText(doc, COLORS.black, 7.0, 'normal');
  const descLines = clampWrappedLines(doc, brief.jobDescription, leftW - 8, 4, true);
  descLines.forEach((line, idx) => {
    doc.text(line, MARGIN + 3.5, descY + 21 + idx * 9.2);
  });

  // Right side: Legible Employee Initials Table (6 clean rows, unclipped Job Locations)
  setFill(doc, COLORS.slateDark);
  doc.rect(rightX, topY, rightW, 15, 'F');
  setText(doc, COLORS.white, 7.5, 'bold');
  doc.text('Legible Employee Initials', rightX + rightW / 2, topY + 10.5, {
    align: 'center',
  });

  const colW = [86, 36, 36, 140]; // sum = 298 exact
  const colX = [
    rightX,
    rightX + colW[0],
    rightX + colW[0] + colW[1],
    rightX + colW[0] + colW[1] + colW[2],
  ];
  const hdrY = topY + 15;
  setFill(doc, COLORS.bgHeader);
  doc.rect(rightX, hdrY, rightW, 13, 'F');
  setStroke(doc, COLORS.border, 0.5);
  doc.line(rightX, hdrY + 13, rightX + rightW, hdrY + 13);

  setText(doc, COLORS.slateDark, 6.2, 'bold');
  doc.text('Name / Initials', colX[0] + 3, hdrY + 9);
  doc.text('1st Brief', colX[1] + colW[1] / 2, hdrY + 9, { align: 'center' });
  doc.text('2nd Brief', colX[2] + colW[2] / 2, hdrY + 9, { align: 'center' });
  doc.text('Job Locations', colX[3] + 3, hdrY + 9);

  for (let c = 1; c < colX.length; c += 1) {
    setStroke(doc, COLORS.borderLight, 0.5);
    doc.line(colX[c], hdrY, colX[c], topY + topH);
  }

  const crewRowH = 17; // 6 * 17 = 102; 15 + 13 + 102 = 130 exact
  for (let r = 0; r < 6; r += 1) {
    const ry = hdrY + 13 + r * crewRowH;
    if (r > 0) {
      setStroke(doc, COLORS.borderLight, 0.45);
      doc.line(rightX, ry, rightX + rightW, ry);
    }
    const crew = brief.crewRows[r];
    if (!crew) continue;

    const namePart = cleanPdfText(crew.name, false);
    const initPart = cleanPdfText(crew.initials, false);
    const displayCrew =
      namePart && initPart
        ? `${namePart} (${initPart})`
        : namePart || initPart;
    setText(doc, COLORS.black, 6.3, 'normal');
    const nameLines = clampWrappedLines(doc, displayCrew, colW[0] - 5, 2, false);
    const nameTop = nameLines.length > 1 ? ry + 7.2 : ry + 11.2;
    nameLines.forEach((line, lIdx) => {
      doc.text(line, colX[0] + 2.5, nameTop + lIdx * 7.0);
    });

    // 1st Brief checkbox (+ optional short time)
    if (crew.firstBriefAt) {
      drawCheckbox(doc, colX[1] + 2.5, ry + 5, 6.4, crew.firstBrief);
      setText(doc, COLORS.slateMid, 5.1, 'normal');
      doc.text(truncateSingleLine(doc, crew.firstBriefAt, 24), colX[1] + 10.5, ry + 10.3);
    } else {
      drawCheckbox(doc, colX[1] + (colW[1] - 6.8) / 2, ry + 5, 6.8, crew.firstBrief);
    }

    // 2nd Brief checkbox (+ optional short time)
    if (crew.secondBriefAt) {
      drawCheckbox(doc, colX[2] + 2.5, ry + 5, 6.4, crew.secondBrief);
      setText(doc, COLORS.slateMid, 5.1, 'normal');
      doc.text(truncateSingleLine(doc, crew.secondBriefAt, 24), colX[2] + 10.5, ry + 10.3);
    } else {
      drawCheckbox(doc, colX[2] + (colW[2] - 6.8) / 2, ry + 5, 6.8, crew.secondBrief);
    }

    // Job Locations: wide 140 pt column wrapped up to 2 lines (never chops mid-word!)
    setText(doc, COLORS.black, 6.2, 'normal');
    const locLines = clampWrappedLines(doc, crew.jobLocations, colW[3] - 6, 2, false);
    const locTop = locLines.length > 1 ? ry + 7.2 : ry + 11.2;
    locLines.forEach((line, lIdx) => {
      doc.text(line, colX[3] + 3, locTop + lIdx * 7.0);
    });
  }

  const showMadTable = brief.includeAllMadDistances === true;

  // 4. Health / Walk-Down / ERP / Non-Electrical LOTO Boxed Block
  // Standard mode: y=200..268 (h=68). Substation/All-MAD mode: y=199..263 (h=64).
  const hBlockY = showMadTable ? 199 : 200;
  const hRow1H = showMadTable ? 16 : 17;
  const hRow2H = showMadTable ? 29 : 31;
  const hRow3H = showMadTable ? 19 : 20;
  const hBlockH = hRow1H + hRow2H + hRow3H;
  setFill(doc, COLORS.white);
  setStroke(doc, COLORS.slateDark, 0.75);
  doc.rect(MARGIN, hBlockY, USABLE_W, hBlockH, 'FD');

  // Row 1: Special Health Concerns + Walk Down Complete
  const hSplit1 = MARGIN + 372;
  setStroke(doc, COLORS.borderLight, 0.5);
  doc.line(MARGIN, hBlockY + hRow1H, MARGIN + USABLE_W, hBlockY + hRow1H);
  doc.line(hSplit1, hBlockY, hSplit1, hBlockY + hRow1H);

  const hRow1TextY = hBlockY + hRow1H * 0.68;
  setText(doc, COLORS.slateDark, 6.8, 'bold');
  doc.text('Special Health Concerns?', MARGIN + 4, hRow1TextY);
  drawHealthNYInline(doc, MARGIN + 96, hRow1TextY, brief.specialHealthConcerns, 6.8);

  if (brief.specialHealthConcerns === 'Y') {
    const healthDisplay = brief.specialHealthKeepPrivate
      ? 'Private / Discussed'
      : cleanPdfText(brief.specialHealthNotes, false) || 'Discussed';
    setText(doc, COLORS.crimson, 6.8, 'bold');
    doc.text(
      truncateSingleLine(doc, healthDisplay, hSplit1 - (MARGIN + 136) - 4),
      MARGIN + 136,
      hRow1TextY
    );
  }

  setText(doc, COLORS.slateDark, 6.8, 'bold');
  doc.text('Walk Down Complete:', hSplit1 + 4, hRow1TextY);
  drawYesNaInline(doc, hSplit1 + 88, hRow1TextY, brief.walkDownComplete, 6.8);

  // Row 2: Discuss Emergency Response Plan + ERP Verified
  const erpY = hBlockY + hRow1H;
  const erpSplit = MARGIN + 422;
  setStroke(doc, COLORS.borderLight, 0.5);
  doc.line(MARGIN, erpY + hRow2H, MARGIN + USABLE_W, erpY + hRow2H);
  doc.line(erpSplit, erpY, erpSplit, erpY + hRow2H);

  setText(doc, COLORS.slateDark, 6.8, 'bold');
  doc.text('Discuss Emergency Response Plan:', MARGIN + 4, erpY + (showMadTable ? 9.5 : 10.5));
  const erpCombined = [
    cleanPdfText(brief.erpRescueNotes, false),
    ...(brief.erpRescueTags || [])
      .map((t) => cleanPdfText(t, false))
      .filter((t) => t && !cleanPdfText(brief.erpRescueNotes, false).includes(t)),
  ]
    .filter(Boolean)
    .join(' | ');
  setText(doc, COLORS.black, 7, 'normal');
  const erpLines = clampWrappedLines(doc, erpCombined, erpSplit - MARGIN - 10, 2, false);
  erpLines.forEach((line, idx) => {
    doc.text(line, MARGIN + 4, erpY + (showMadTable ? 18.2 : 20) + idx * (showMadTable ? 8.2 : 8.8));
  });

  setText(doc, COLORS.slateDark, 6.8, 'bold');
  doc.text('ERP Verified:', erpSplit + 4, erpY + hRow2H * 0.58);
  drawYesNaInline(doc, erpSplit + 54, erpY + hRow2H * 0.58, brief.erpVerified, 6.8);

  // Row 3: Non-Electrical LOTO
  const nonElecY = erpY + hRow2H;
  const nonElecTextY = nonElecY + hRow3H * 0.65;
  setStroke(doc, COLORS.borderLight, 0.5);
  doc.line(erpSplit, nonElecY, erpSplit, hBlockY + hBlockH);
  setText(doc, COLORS.slateDark, 6.8, 'bold');
  const nonElecLabel = 'Identified & isolated non-electrical hazards per LOTO:';
  doc.text(nonElecLabel, MARGIN + 4, nonElecTextY);
  const nonElecTags = (brief.zop.nonElectricalHazardTags || [])
    .map((t) => cleanPdfText(t, false))
    .filter(Boolean)
    .join(', ');
  if (nonElecTags) {
    const labelEndX = MARGIN + 4 + doc.getTextWidth(nonElecLabel) + 4;
    setText(doc, COLORS.black, 6.6, 'normal');
    doc.text(
      truncateSingleLine(doc, nonElecTags, erpSplit - labelEndX - 4),
      labelEndX,
      nonElecTextY
    );
  }
  drawYesNaInline(
    doc,
    erpSplit + 34,
    nonElecTextY,
    brief.zop.nonElectricalHazardsIsolated,
    6.8
  );

  // 5. Boxed Zone Of Protection Information / LOTO
  // Standard mode: exact v1.0.2 vertical geometry (y=272..486, h=214).
  // Substation/All-MAD mode: dynamically budgets MAD grid + compressed empty/NA blocks strictly <= y=757!
  const zopY = showMadTable ? hBlockY + hBlockH + 3 : 272; // 266 in MAD mode, 272 in standard mode
  const zopHdrH = showMadTable ? 15 : 16;
  const zRowH = showMadTable ? 15.5 : 18;
  const zGridY = zopY + zopHdrH;
  const zRowsEndY = zGridY + zRowH * 7; // 389.5 in MAD mode, 414 in standard mode
  const zHalfW = USABLE_W / 2; // 282
  const zMidX = MARGIN + zHalfW;
  const zopDim = brief.zop.masterNa;

  // Compute vertical budget for MAD mode vs Standard mode
  let madGridLayout: MadGridLayout | null = null;
  let altH = 72;
  let midH = 40;
  let starH = 40;
  let condH = 40;
  let bandGap = 3;
  let qrH = 134;
  let qrGapTop = 4;
  let zopGapBelow = 4;
  const madPadTop = 2.5;
  const madPadBot = 2.5;

  if (showMadTable) {
    altH = brief.zop.workersAlterationNa ? 14 : 36;
    const minMidH = brief.midShiftNa ? 15 : 30;
    const minStarH = brief.starNa ? 15 : 30;
    const minCondH = brief.conditionChangeNa ? 15 : 30;
    bandGap = 2.5;
    zopGapBelow = 3;
    qrGapTop = 3;
    const minQrH = 96;
    const page1MaxBottomY = 757; // clean 5 pt clearance above footer rule at y=762

    const minBelowMadY =
      madPadTop +
      madPadBot +
      altH +
      zopGapBelow +
      minMidH +
      bandGap +
      minStarH +
      bandGap +
      minCondH +
      qrGapTop +
      minQrH;

    const maxAllowedMadH = Math.max(27, page1MaxBottomY - zRowsEndY - minBelowMadY);
    madGridLayout = computeMadGridLayout(template.madLookupTable, maxAllowedMadH);

    // Distribute remaining vertical slack cleanly so Page 1 looks balanced and never sparse
    let slack = Math.max(
      0,
      page1MaxBottomY - (zRowsEndY + madPadTop + madGridLayout.totalH + madPadBot + minBelowMadY - madPadTop - madPadBot)
    );
    // Grow Quality Review boxes first (up to 124 pt)
    const qrAdd = Math.min(slack, 124 - minQrH);
    qrH = minQrH + qrAdd;
    slack -= qrAdd;

    // Grow active detail bands (up to 36 pt) and N/A bands (up to 21 pt)
    const growBand = (minH: number, isNa: boolean): number => {
      const targetMax = isNa ? 21 : 36;
      const add = Math.min(slack, Math.max(0, targetMax - minH));
      slack -= add;
      return minH + add;
    };
    starH = growBand(minStarH, brief.starNa);
    midH = growBand(minMidH, brief.midShiftNa);
    condH = growBand(minCondH, brief.conditionChangeNa);

    // If Workers Alteration Log is active and slack remains, give it up to 48 pt
    if (!brief.zop.workersAlterationNa && slack > 0) {
      const altAdd = Math.min(slack, 12);
      altH += altAdd;
      slack -= altAdd;
    }
  }

  const madAreaH =
    showMadTable && madGridLayout ? madPadTop + madGridLayout.totalH + madPadBot : 0;
  const zopH = zopHdrH + zRowH * 7 + madAreaH + altH;

  setFill(doc, COLORS.white);
  setStroke(doc, COLORS.slateDark, 0.8);
  doc.rect(MARGIN, zopY, USABLE_W, zopH, 'FD');

  // Header bar with Master N/A checkbox
  setFill(doc, COLORS.navy);
  doc.rect(MARGIN, zopY, USABLE_W, zopHdrH, 'F');
  setText(doc, COLORS.white, showMadTable ? 7.5 : 7.8, 'bold');
  doc.text(
    'Zone Of Protection Information / LOTO  -  USE PROPER TESTING EQUIPMENT',
    MARGIN + 5,
    zopY + zopHdrH * 0.7
  );
  drawCheckbox(doc, PAGE_W - MARGIN - 36, zopY + (zopHdrH - 7.8) / 2, 7.8, brief.zop.masterNa, {
    fillColor: COLORS.white,
    borderColor: COLORS.white,
    checkColor: COLORS.navy,
  });
  setText(doc, COLORS.white, 7.2, 'bold');
  doc.text('N/A', PAGE_W - MARGIN - 25, zopY + zopHdrH * 0.7);

  const drawZopYesNaCell = (
    cx: number,
    cy: number,
    label: string,
    val: YesNa
  ): void => {
    // Master N/A cascade: PENDING or NA sub-rows display checked N/A when masterNa === true
    const effectiveVal: YesNa =
      brief.zop.masterNa && (val === 'PENDING' || val === 'NA') ? 'NA' : val;
    setStroke(doc, COLORS.borderLight, 0.45);
    doc.rect(cx, cy, zHalfW, zRowH, 'S');
    const baselineY = cy + zRowH * 0.67;
    setText(doc, zopDim ? COLORS.slateMid : COLORS.slateDark, showMadTable ? 6.3 : 6.5, 'bold');
    doc.text(label, cx + 4, baselineY);
    drawYesNaInline(doc, cx + zHalfW - 76, baselineY, effectiveVal, showMadTable ? 6.4 : 6.6, zopDim);
  };

  // Row 1 — MAD Requirements points directly to Page 1 table when showMadTable === true
  const rawMadReq = cleanPdfText(brief.zop.madRequirements, false);
  const madReqDisplay = showMadTable
    ? !rawMadReq ||
      rawMadReq === cleanPdfText(SUBSTATION_ALL_MAD_TEXT, false) ||
      rawMadReq === cleanPdfText(SUBSTATION_MAD_DEFAULT, false) ||
      /^n\/a(\s*\(non-energized\))?$/i.test(rawMadReq)
      ? 'See ALL MAD table below'
      : rawMadReq
    : brief.zop.madRequirements;

  drawZopYesNaCell(
    MARGIN,
    zGridY,
    'Clearance / Admin Order Reviewed:',
    brief.zop.clearanceReviewed
  );
  drawLabeledField(
    doc,
    zMidX,
    zGridY,
    zHalfW,
    zRowH,
    'MAD Requirements:',
    madReqDisplay,
    { dimmed: showMadTable ? false : zopDim, valueFontSize: showMadTable ? 6.7 : 7.0 }
  );

  // Row 2
  drawLabeledField(
    doc,
    MARGIN,
    zGridY + zRowH,
    zHalfW,
    zRowH,
    'Clearance / Admin Order #:',
    brief.zop.clearanceOrderNo,
    { dimmed: zopDim, valueFontSize: showMadTable ? 6.7 : 7.0 }
  );
  drawLabeledField(
    doc,
    zMidX,
    zGridY + zRowH,
    zHalfW,
    zRowH,
    'Line / Feeder / Circuit #:',
    brief.zop.lineFeederCircuitNo,
    { dimmed: zopDim, valueFontSize: showMadTable ? 6.7 : 7.0 }
  );

  // Row 3
  drawLabeledField(
    doc,
    MARGIN,
    zGridY + zRowH * 2,
    zHalfW,
    zRowH,
    'Voltage(s):',
    brief.zop.voltages,
    { dimmed: zopDim, valueFontSize: showMadTable ? 6.7 : 7.0 }
  );
  drawLabeledField(
    doc,
    zMidX,
    zGridY + zRowH * 2,
    zHalfW,
    zRowH,
    'Equipment #:',
    brief.zop.equipmentNo,
    { dimmed: zopDim, valueFontSize: showMadTable ? 6.7 : 7.0 }
  );

  // Row 4
  drawZopYesNaCell(
    MARGIN,
    zGridY + zRowH * 3,
    'Equipment Lock Out Tag(s) Needed:',
    brief.zop.lockoutTagsNeeded
  );
  drawZopYesNaCell(
    zMidX,
    zGridY + zRowH * 3,
    'Lock Out Tag(s) Placed:',
    brief.zop.lockoutTagsPlaced
  );

  // Row 5
  drawZopYesNaCell(
    MARGIN,
    zGridY + zRowH * 4,
    'ZOP Established w/ Grounds & Barriers:',
    brief.zop.zopEstablished
  );
  drawZopYesNaCell(
    zMidX,
    zGridY + zRowH * 4,
    'ZOP Accepted from Designated Authority:',
    brief.zop.zopAccepted
  );

  // Row 6
  drawZopYesNaCell(
    MARGIN,
    zGridY + zRowH * 5,
    'Tested De-energized & Communicated:',
    brief.zop.testedDeenergized
  );
  drawZopYesNaCell(
    zMidX,
    zGridY + zRowH * 5,
    'Equipment / Line Grounded:',
    brief.zop.equipmentGrounded
  );

  // Row 7
  drawZopYesNaCell(
    MARGIN,
    zGridY + zRowH * 6,
    'Undispatched Grounds:',
    brief.zop.undispatchedGrounds
  );
  drawLabeledField(
    doc,
    zMidX,
    zGridY + zRowH * 6,
    zHalfW,
    zRowH,
    '# of Grnds.:',
    brief.zop.numGrounds,
    { dimmed: zopDim, valueFontSize: showMadTable ? 6.7 : 7.0 }
  );

  // Embedded Full-Width Adaptive Substation MAD Distance Grid (RIGHT INSIDE ZOP, BEFORE Workers Alteration Log!)
  if (showMadTable && madGridLayout) {
    drawMadDistanceGrid(
      doc,
      MARGIN + 3,
      zRowsEndY + madPadTop,
      USABLE_W - 6, // 558 pt full-width crisp inset frame
      madGridLayout,
      brief,
      template
    );
  }

  // Workers Alteration Log — collapses to crisp 14 pt single-line header when N/A in MAD mode!
  const altY = zRowsEndY + madAreaH;
  const altHdrH = showMadTable && brief.zop.workersAlterationNa ? altH : 14;
  setFill(doc, COLORS.bgHeader);
  setStroke(doc, COLORS.border, 0.5);
  doc.rect(MARGIN, altY, USABLE_W, altHdrH, 'FD');
  setText(doc, COLORS.slateDark, 7, 'bold');
  doc.text('Workers Alteration Log', MARGIN + 4, altY + altHdrH * 0.7);
  drawCheckbox(
    doc,
    PAGE_W - MARGIN - 34,
    altY + (altHdrH - 7) / 2,
    7,
    brief.zop.workersAlterationNa
  );
  setText(doc, COLORS.slateDark, 6.8, 'bold');
  doc.text('N/A', PAGE_W - MARGIN - 24, altY + altHdrH * 0.7);

  if (!brief.zop.workersAlterationNa) {
    const altEntries: string[] = [];
    (brief.zop.workersAlterationRows || []).forEach((row) => {
      const who = [cleanPdfText(row.name), cleanPdfText(row.initials)]
        .filter(Boolean)
        .join(' / ');
      const line = `[${row.action}] ${who || 'Worker'}${row.timeLocal ? ' @ ' + cleanPdfText(row.timeLocal) : ''}${row.note ? ' - ' + cleanPdfText(row.note) : ''}`;
      altEntries.push(line);
    });
    if (cleanPdfText(brief.zop.workersAlterationNotes, false)) {
      altEntries.push(cleanPdfText(brief.zop.workersAlterationNotes, false));
    }
    const altContent = altEntries.join('  |  ');
    if (altContent) {
      const altBodyH = altH - altHdrH;
      const altLineH = showMadTable ? 8.8 : 10;
      const maxAltLines = Math.max(1, Math.min(4, Math.floor((altBodyH - 4) / altLineH)));
      setText(doc, COLORS.black, showMadTable ? 6.6 : 6.9, 'normal');
      const altLines = clampWrappedLines(doc, altContent, USABLE_W - 10, maxAltLines, false);
      altLines.forEach((line, idx) => {
        const ly = altY + altHdrH + 9 + idx * altLineH;
        if (ly <= altY + altH - 2) {
          doc.text(line, MARGIN + 5, ly);
        }
      });
    }
  }

  // Re-stroke ZOP outer border crisp on top
  setStroke(doc, COLORS.slateDark, 0.8);
  doc.rect(MARGIN, zopY, USABLE_W, zopH, 'S');

  // 6. Mid-Shift / STAR Points / Condition & Scope Change
  // Leave body completely empty when header N/A is checked (ZERO duplicate "N/A N/A"!)
  const drawDetailBand = (
    by: number,
    bh: number,
    title: string,
    isNa: boolean,
    details: string,
    centerExtra?: string
  ): void => {
    const bandHdrH = bh <= 17 ? bh : 13;
    setFill(doc, COLORS.white);
    setStroke(doc, COLORS.slateDark, 0.7);
    doc.rect(MARGIN, by, USABLE_W, bh, 'FD');

    setFill(doc, COLORS.bgHeader);
    doc.rect(MARGIN, by, USABLE_W, bandHdrH, 'F');
    if (bh > bandHdrH) {
      setStroke(doc, COLORS.borderLight, 0.5);
      doc.line(MARGIN, by + bandHdrH, MARGIN + USABLE_W, by + bandHdrH);
    }

    const hdrBaseline = by + bandHdrH * 0.72;
    setText(doc, COLORS.slateDark, 7, 'bold');
    doc.text(title, MARGIN + 4, hdrBaseline);

    if (centerExtra) {
      setText(doc, COLORS.slateDark, 6.8, 'normal');
      doc.text(truncateSingleLine(doc, centerExtra, 260), MARGIN + 150, hdrBaseline);
    }

    drawCheckbox(doc, PAGE_W - MARGIN - 34, by + (bandHdrH - 7) / 2, 7, isNa);
    setText(doc, COLORS.slateDark, 6.8, 'bold');
    doc.text('N/A', PAGE_W - MARGIN - 24, hdrBaseline);

    if (!isNa && bh > bandHdrH + 6) {
      const bodyText = cleanPdfText(details, false);
      if (bodyText) {
        const bodyH = bh - bandHdrH;
        const lineH = bodyH < 21 ? 8.4 : 10;
        const maxLines = bodyH < 17 ? 1 : 2;
        setText(doc, COLORS.black, bodyH < 21 ? 6.8 : 7.1, 'normal');
        const bodyLines = clampWrappedLines(doc, bodyText, USABLE_W - 10, maxLines, false);
        bodyLines.forEach((line, idx) => {
          const ly = by + bandHdrH + (bodyH < 21 ? 8.8 : 10.5) + idx * lineH;
          if (ly <= by + bh - 2) {
            doc.text(line, MARGIN + 5, ly);
          }
        });
      }
    }
  };

  const midY = showMadTable ? zopY + zopH + zopGapBelow : 490;
  drawDetailBand(midY, midH, 'Mid-Shift Job Briefing', brief.midShiftNa, brief.midShiftDetails);

  const starY = midY + midH + bandGap;
  drawDetailBand(
    starY,
    starH,
    'STAR Points',
    brief.starNa,
    brief.starDetails,
    `Glove Change: ${cleanPdfText(brief.starGloveChange) || '--'}`
  );

  const condY = starY + starH + bandGap;
  drawDetailBand(
    condY,
    condH,
    'Condition / Scope Change',
    brief.conditionChangeNa,
    brief.conditionChangeDetails
  );

  // 7. Side-by-Side Quality Review Blocks (strictly ends <= 757 pt above y=762 footer rule!)
  const qrY = showMadTable ? condY + condH + qrGapTop : 620;
  const qrGap = 8;
  const qrW = (USABLE_W - qrGap) / 2; // 278 pt
  drawQualityReviewBox(doc, MARGIN, qrY, qrW, qrH, 'Person In Charge Only', brief.picReview);
  drawQualityReviewBox(
    doc,
    MARGIN + qrW + qrGap,
    qrY,
    qrW,
    qrH,
    'Supervisor Only',
    brief.supervisorReview
  );

  // 8. Page 1 Footer
  drawBriefPageFooter(doc, template, 1, localTimestamp);

  // =========================================================================
  // PAGE 2 OF 2 (STRICTLY 2 PAGES TOTAL — RE-BUDGETED FOR >= 12 PT CLEARANCE)
  // =========================================================================
  doc.addPage('letter', 'portrait');

  // 1. Compact Top 3-Column Boxed Grid (y=20..232, h=212 <= 242, zero clipping)
  const p2TopY = 20;
  const p2TopH = 212;
  const c1W = 186;
  const c2W = 194;
  const c3W = USABLE_W - c1W - c2W; // 184
  const c1X = MARGIN;
  const c2X = c1X + c1W;
  const c3X = c2X + c2W;

  setFill(doc, COLORS.white);
  setStroke(doc, COLORS.slateDark, 0.8);
  doc.rect(MARGIN, p2TopY, USABLE_W, p2TopH, 'FD');

  // Header strip
  setFill(doc, COLORS.navy);
  doc.rect(MARGIN, p2TopY, USABLE_W, 15, 'F');
  setText(doc, COLORS.white, 7.8, 'bold');
  doc.text('PPE', c1X + c1W / 2, p2TopY + 10.5, { align: 'center' });
  doc.text('Mitigation Tools', c2X + c2W / 2, p2TopY + 10.5, { align: 'center' });
  doc.text('Environmental', c3X + 8, p2TopY + 10.5);

  // Environmental master N/A in Col 3 header
  drawCheckbox(doc, c3X + c3W - 34, p2TopY + 3.8, 7.5, brief.environmentalMasterNa, {
    fillColor: COLORS.white,
    borderColor: COLORS.white,
    checkColor: COLORS.navy,
  });
  setText(doc, COLORS.white, 7, 'bold');
  doc.text('N/A', c3X + c3W - 24, p2TopY + 10.5);

  // Column dividers
  setStroke(doc, COLORS.slateDark, 0.7);
  doc.line(c2X, p2TopY, c2X, p2TopY + p2TopH);
  doc.line(c3X, p2TopY, c3X, p2TopY + p2TopH);

  // Col 1: PPE (12 exact checkboxes + Glove Class + Other)
  PPE_ITEMS.forEach((item, idx) => {
    const iy = p2TopY + 20 + idx * 12.8;
    drawCheckbox(doc, c1X + 5, iy, 6.8, Boolean(brief.ppe[item.key]));
    setText(doc, COLORS.black, 6.6, 'normal');
    doc.text(truncateSingleLine(doc, item.label, c1W - 19), c1X + 14.5, iy + 5.6);
  });
  setText(doc, COLORS.slateDark, 6.5, 'bold');
  doc.text('Glove Class:', c1X + 5, p2TopY + 189);
  setText(doc, COLORS.black, 6.7, 'normal');
  doc.text(
    truncateSingleLine(doc, brief.rubberGloveClass || '________', c1W - 55),
    c1X + 49,
    p2TopY + 189
  );
  setText(doc, COLORS.slateDark, 6.5, 'bold');
  doc.text('Other:', c1X + 5, p2TopY + 203);
  setText(doc, COLORS.black, 6.7, 'normal');
  doc.text(
    truncateSingleLine(doc, brief.ppeOther, c1W - 35),
    c1X + 29,
    p2TopY + 203
  );

  // Col 2: Mitigation Tools (15 exact checkboxes + Other + N/A)
  const allToolsOff =
    MITIGATION_TOOL_ITEMS.every((it) => !brief.mitigationTools[it.key]) &&
    !cleanPdfText(brief.mitigationToolsOther, false);

  MITIGATION_TOOL_ITEMS.forEach((item, idx) => {
    const iy = p2TopY + 18.5 + idx * 10.9;
    const label =
      item.key === 'conesSignsBarricades' && brief.conesLightsSuffix
        ? `${item.label} / LIGHTS`
        : item.label;
    drawCheckbox(doc, c2X + 5, iy, 6.2, Boolean(brief.mitigationTools[item.key]));
    setText(doc, COLORS.black, 6.4, 'normal');
    doc.text(truncateSingleLine(doc, label, c2W - 18), c2X + 14, iy + 5.2);
  });
  setText(doc, COLORS.slateDark, 6.4, 'bold');
  doc.text('Other:', c2X + 5, p2TopY + 191);
  setText(doc, COLORS.black, 6.5, 'normal');
  doc.text(
    truncateSingleLine(doc, brief.mitigationToolsOther, c2W - 35),
    c2X + 29,
    p2TopY + 191
  );
  drawCheckbox(doc, c2X + 5, p2TopY + 197.5, 6.5, allToolsOff);
  setText(doc, COLORS.slateDark, 6.5, 'bold');
  doc.text('N/A (No mitigation tools required)', c2X + 14, p2TopY + 203);

  // Col 3: Environmental (optional Dispatch/OCC + 8 exact checkboxes + Other)
  let envStartY = p2TopY + 22;
  if (dispatchPhone) {
    setFill(doc, COLORS.bgHeader);
    doc.rect(c3X + 0.5, p2TopY + 15.5, c3W - 1, 13, 'F');
    setText(doc, COLORS.navy, 6.5, 'bold');
    doc.text(
      truncateSingleLine(doc, `Dispatch/OCC: ${dispatchPhone}`, c3W - 8),
      c3X + 4,
      p2TopY + 24.5
    );
    envStartY = p2TopY + 33;
  }
  const envDim = brief.environmentalMasterNa;
  ENVIRONMENTAL_ITEMS.forEach((item, idx) => {
    const iy = envStartY + idx * 14.6;
    drawCheckbox(doc, c3X + 5, iy, 6.8, Boolean(brief.environmental[item.key]), {
      borderColor: envDim ? COLORS.slateMuted : COLORS.slateDark,
    });
    setText(doc, envDim ? COLORS.slateMid : COLORS.black, 6.7, 'normal');
    doc.text(truncateSingleLine(doc, item.label, c3W - 19), c3X + 14.5, iy + 5.6);
  });
  const envOtherY = envStartY + ENVIRONMENTAL_ITEMS.length * 14.6 + 8;
  setText(doc, COLORS.slateDark, 6.5, 'bold');
  doc.text('Other:', c3X + 5, envOtherY);
  setText(doc, envDim ? COLORS.slateMid : COLORS.black, 6.6, 'normal');
  const envOtherLines = clampWrappedLines(doc, brief.environmentalOther, c3W - 10, 2, false);
  envOtherLines.forEach((line, idx) => {
    if (envOtherY + 9.5 + idx * 8.8 <= p2TopY + p2TopH - 3) {
      doc.text(line, c3X + 5, envOtherY + 9.5 + idx * 8.8);
    }
  });

  // 2. Bold Safety for Life Bar (y=236..253, h=17)
  const sflY = 236;
  setFill(doc, COLORS.bgBar);
  setStroke(doc, COLORS.slateDark, 0.75);
  doc.rect(MARGIN, sflY, USABLE_W, 17, 'FD');
  drawCheckbox(doc, MARGIN + 8, sflY + 4.5, 8, brief.safetyForLifeDiscussed);
  setText(doc, COLORS.navy, 8, 'bold');
  doc.text(
    'Discuss ALL Safety for Life Rules as you Document the Risk Mitigation Strategy',
    MARGIN + 21,
    sflY + 11.4
  );

  // 3. 3-Column Risk Matrix + Strictly Interleaved Effective Insulation Peer Check (y=256..700)
  // Row 5 ends at y=700 -> 16 pt (>= 12 pt) clearance above bottom red bar at y=716!
  const matY = 256;
  const matHdrH = 18;
  const sideW = 88;
  const midW = USABLE_W - sideW * 2; // 388
  const midX = MARGIN + sideW;
  const afterX = midX + midW;

  // Matrix Header
  setFill(doc, COLORS.navy);
  setStroke(doc, COLORS.navy, 0.7);
  doc.rect(MARGIN, matY, USABLE_W, matHdrH, 'FD');
  setText(doc, COLORS.white, 7.2, 'bold');
  doc.text('Before Risk Mitigation', MARGIN + sideW / 2, matY + 11.5, { align: 'center' });
  doc.text(
    'Hazard Category, Sub-Hazards & Mitigation Strategy',
    midX + midW / 2,
    matY + 11.5,
    { align: 'center' }
  );
  doc.text('After Risk Mitigation', afterX + sideW / 2, matY + 11.5, { align: 'center' });

  const riskRows = resolveCanonicalRiskRows(brief.riskRows);
  const riskRowH = 76;
  const peerH = 46;

  const drawRiskRow = (row: RiskRowState, ry: number): void => {
    setFill(doc, COLORS.white);
    setStroke(doc, COLORS.slateDark, 0.7);
    doc.rect(MARGIN, ry, USABLE_W, riskRowH, 'FD');
    doc.line(midX, ry, midX, ry + riskRowH);
    doc.line(afterX, ry, afterX, ry + riskRowH);

    // Before column
    drawRiskLevelStack(doc, MARGIN, ry, sideW, riskRowH, row.before);

    // Middle column
    setFill(doc, COLORS.bgHeader);
    doc.rect(midX + 0.5, ry + 0.5, midW - 1, 13.5, 'F');
    setText(doc, COLORS.navy, 7.8, 'bold');
    doc.text(cleanPdfText(row.title), midX + 5, ry + 10);

    const flagged = (row.selectedSubHazards || [])
      .map((h) => cleanPdfText(h, false))
      .filter(Boolean);

    // Omit "Sub-Hazards: None flagged" completely whenever 0 sub-hazards are selected!
    let mitStartY = ry + 23.5;
    let maxMitLines = 5;
    if (flagged.length > 0) {
      setText(doc, COLORS.slateDark, 6.6, 'bold');
      doc.text('Sub-Hazards:', midX + 5, ry + 22.5);
      setText(doc, COLORS.black, 6.6, 'normal');
      const subLines = clampWrappedLines(doc, flagged.join(', '), midW - 56, 2, false);
      subLines.forEach((line, idx) => {
        doc.text(line, midX + 51, ry + 22.5 + idx * 8.4);
      });
      mitStartY = ry + (subLines.length > 1 ? 40.5 : 34.0);
      maxMitLines = subLines.length > 1 ? 4 : 5;
    }

    const mitText = cleanPdfText(row.mitigationNotes, true);
    if (mitText) {
      setText(doc, COLORS.slateDark, 6.6, 'bold');
      doc.text('Mitigation:', midX + 5, mitStartY);
      setText(doc, COLORS.black, 6.8, 'normal');
      const mitLines = clampWrappedLines(doc, mitText, midW - 46, maxMitLines, true);
      mitLines.forEach((line, idx) => {
        const ly = mitStartY + idx * 8.4;
        if (ly <= ry + riskRowH - 3.5) {
          doc.text(line, midX + 41, ly);
        }
      });
    }

    // After column
    drawRiskLevelStack(doc, afterX, ry, sideW, riskRowH, row.after);
  };

  let curY = matY + matHdrH; // 274

  // Rows 1..3: Work Area Protection, Seasonal Conditions, Energy Sources
  drawRiskRow(riskRows[0], curY);
  curY += riskRowH; // 350
  drawRiskRow(riskRows[1], curY);
  curY += riskRowH; // 426
  drawRiskRow(riskRows[2], curY);
  curY += riskRowH; // 502

  // STRICTLY BETWEEN ROW 3 & ROW 4: Effective Insulation Peer Check (y=502..548, h=46)
  const pcY = curY;
  setFill(doc, COLORS.bgSubtle);
  setStroke(doc, COLORS.navy, 1.0);
  doc.rect(MARGIN, pcY, USABLE_W, peerH, 'FD');

  setFill(doc, COLORS.bgBar);
  doc.rect(MARGIN + 0.5, pcY + 0.5, USABLE_W - 1, 13.5, 'F');
  setText(doc, COLORS.navy, 7.5, 'bold');
  doc.text('Effective Insulation Peer Check', MARGIN + 5, pcY + 9.8);

  // Checkboxes row inside Peer Check
  const pcRow1Y = pcY + 25.0;
  let px = MARGIN + 8;
  const drawPeerCheckItem = (label: string, checked: boolean): void => {
    drawCheckbox(doc, px, pcRow1Y - 5.8, 7.2, checked);
    setText(doc, COLORS.black, 7.1, 'bold');
    doc.text(label, px + 9.8, pcRow1Y);
    px += 9.8 + doc.getTextWidth(label) + 14;
  };
  drawPeerCheckItem('N/A', brief.peerCheck.na);
  drawPeerCheckItem('Primary', brief.peerCheck.primary);
  drawPeerCheckItem('Secondary', brief.peerCheck.secondary);
  drawPeerCheckItem('Equipment:', brief.peerCheck.equipment);

  setText(doc, COLORS.black, 7.1, 'normal');
  const eqVal = cleanPdfText(brief.peerCheck.equipmentType, false) || '________________';
  doc.text(truncateSingleLine(doc, eqVal, PAGE_W - MARGIN - px - 6), px - 8, pcRow1Y);

  // Bottom row of Peer Check: Peer Initials & Date (US MM/DD/YYYY)
  const pcRow2Y = pcY + 40.0;
  setStroke(doc, COLORS.borderLight, 0.45);
  doc.line(MARGIN, pcY + 30.5, PAGE_W - MARGIN, pcY + 30.5);
  setText(doc, COLORS.slateDark, 6.9, 'bold');
  doc.text('Peer Initials:', MARGIN + 8, pcRow2Y);
  setText(doc, COLORS.black, 7.1, 'normal');
  doc.text(
    truncateSingleLine(doc, brief.peerCheck.peerInitials || '______________', 180),
    MARGIN + 56,
    pcRow2Y
  );
  setText(doc, COLORS.slateDark, 6.9, 'bold');
  doc.text('Date:', MARGIN + 290, pcRow2Y);
  setText(doc, COLORS.black, 7.1, 'normal');
  doc.text(
    truncateSingleLine(doc, formatPdfDate(brief.peerCheck.date) || '______________', 180),
    MARGIN + 314,
    pcRow2Y
  );

  curY += peerH; // 548

  // Rows 4..5: Line-Of-Fire, Error Traps
  drawRiskRow(riskRows[3], curY);
  curY += riskRowH; // 624
  drawRiskRow(riskRows[4], curY);
  curY += riskRowH; // 700

  // 4. Bottom Bold Red Stop Bar (y=716..740/752 — 16 pt clearance below Row 5, cleanly above y=758!)
  const redStopActive = isBriefRedStopActive(brief);
  const stopBarY = 716;
  const stopBarH = redStopActive ? 36 : 24;

  setFill(doc, COLORS.crimson);
  setStroke(doc, COLORS.redText, 0.8);
  doc.rect(MARGIN, stopBarY, USABLE_W, stopBarH, 'FD');

  setText(doc, COLORS.white, 8.4, 'bold');
  doc.text(
    'IF AFTER MITIGATION JOB IS STILL IN RED - STOP - MUST CALL SUPERVISOR.',
    PAGE_W / 2,
    redStopActive ? stopBarY + 12.5 : stopBarY + 15,
    { align: 'center' }
  );

  if (redStopActive) {
    setFill(doc, COLORS.yellowAlert);
    doc.rect(MARGIN + 3, stopBarY + 17, USABLE_W - 6, 15.5, 'F');
    const stampText = brief.redStopSupervisorCallLogged
      ? `RED STOP ACTIVE - SUPERVISOR CALL LOGGED${
          brief.redStopCallTimestamp
            ? ` (${formatPdfTimestampText(brief.redStopCallTimestamp)})`
            : ''
        }${
          brief.redStopCallNotes
            ? ` - ${cleanPdfText(brief.redStopCallNotes)}`
            : ''
        }`
      : 'UNLOGGED RED STOP - DO NOT PROCEED UNTIL SUPERVISOR CALL IS LOGGED!';
    setText(doc, COLORS.redText, 7.2, 'bold');
    doc.text(truncateSingleLine(doc, stampText, USABLE_W - 14), PAGE_W / 2, stopBarY + 27.2, {
      align: 'center',
    });
  }

  // 5. Page 2 Footer
  drawBriefPageFooter(doc, template, 2, localTimestamp);

  return doc;
}

// ---------------------------------------------------------------------------
// LAYOUT #2: buildUasPreflightPdfDoc — STRICTLY 1 LETTER PAGE (612 x 792 pt)
// ---------------------------------------------------------------------------

interface MeasuredUasRow {
  row: UasChecklistRow;
  itemLines: string[];
  condLines: string[];
  weatherLine: string | null;
  height: number;
}

function buildUasRowConditionParts(
  row: UasChecklistRow,
  uas: UasPreflightData
): { mainText: string; weatherLine: string | null } {
  const base = cleanPdfText(row.acceptableCondition, false);

  if (row.no === '1a') {
    const approved = cleanPdfText(uas.planApprovedBy, false) || '________';
    if (/approved by:\s*$/i.test(base)) {
      return { mainText: `${base} ${approved}`, weatherLine: null };
    }
    return { mainText: `${base} Approved by: ${approved}`, weatherLine: null };
  }

  if (row.no === '2') {
    const wind = cleanPdfText(uas.weatherWind, false) || '--';
    const temp = cleanPdfText(uas.weatherTemp, false) || '--';
    const precip = cleanPdfText(uas.weatherPrecip, false) || '--';
    const f3 = cleanPdfText(uas.weatherForecastLt15, false) || '--';
    return {
      mainText: base,
      weatherLine: `Wind: ${wind} | Temp: ${temp} | Precip: ${precip} | <15 Forecast: ${f3}`,
    };
  }

  if (row.no === '9') {
    const approved = cleanPdfText(uas.sensorApprovedBy, false) || '________';
    if (/approved by:\s*$/i.test(base)) {
      return { mainText: `${base} ${approved}`, weatherLine: null };
    }
    return { mainText: `${base} Approved by: ${approved}`, weatherLine: null };
  }

  if (row.no === '14') {
    const alt = cleanPdfText(uas.rthAltitudeFt, false) || '--';
    return { mainText: `${base}  -  RTH Alt: ${alt} ft AGL`, weatherLine: null };
  }

  if (row.no === '15') {
    const formattedModes = ALL_FLIGHT_MODES.map((m, idx) => {
      const prefix = idx === ALL_FLIGHT_MODES.length - 1 ? 'or ' : '';
      if (uas.flightMode === m) {
        if (m === 'Other' && cleanPdfText(uas.flightModeOther, false)) {
          return `${prefix}[Other: ${cleanPdfText(uas.flightModeOther, false)}]`;
        }
        return `${prefix}[${m}]`;
      }
      return `${prefix}${m}`;
    }).join(', ');
    return { mainText: formattedModes, weatherLine: null };
  }

  if (row.no === '16') {
    const fixedText = 'Clear for > 100 ft radius - Fixed Wing';
    const rotaryText = 'Clear for > 25 ft radius - Rotary Wing';
    const highlighted =
      uas.airframeType === 'FIXED_WING'
        ? `[${fixedText}] | ${rotaryText}`
        : `${fixedText} | [${rotaryText}]`;
    return { mainText: highlighted, weatherLine: null };
  }

  return { mainText: base, weatherLine: null };
}

function measureUasRows(
  doc: jsPDF,
  rows: UasChecklistRow[],
  uas: UasPreflightData,
  itemColW: number,
  condColW: number,
  maxTotalH: number,
  opts: {
    fontSize: number;
    lineH: number;
    padY: number;
    minRowH: number;
    maxCondLines: number;
  }
): MeasuredUasRow[] {
  const measured: MeasuredUasRow[] = rows.map((row) => {
    setText(doc, COLORS.slateDark, opts.fontSize, 'bold');
    const itemLines = clampWrappedLines(doc, row.item, itemColW - 7, 2, false);

    setText(doc, COLORS.black, opts.fontSize, 'normal');
    const { mainText, weatherLine } = buildUasRowConditionParts(row, uas);
    const allowedMain = weatherLine ? Math.max(1, opts.maxCondLines - 1) : opts.maxCondLines;
    const condLines = clampWrappedLines(doc, mainText, condColW - 8, allowedMain, false);
    const totalCondLines = condLines.length + (weatherLine ? 1 : 0);
    const effectiveLines = Math.max(1, itemLines.length, totalCondLines);
    const naturalH = Math.max(opts.minRowH, effectiveLines * opts.lineH + opts.padY);

    return {
      row,
      itemLines,
      condLines,
      weatherLine: weatherLine ? truncateSingleLine(doc, weatherLine, condColW - 8) : null,
      height: naturalH,
    };
  });

  const totalNatural = measured.reduce((sum, m) => sum + m.height, 0);
  if (totalNatural > maxTotalH && totalNatural > 0) {
    const ratio = maxTotalH / totalNatural;
    measured.forEach((m) => {
      m.height *= ratio;
    });
  }
  return measured;
}

export function buildUasPreflightPdfDoc(
  uas: UasPreflightData,
  template: TemplateConfig
): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'letter',
  });
  const localTimestamp = formatLocalTimestamp();

  // 1. Header (y=22..64, h=42)
  const logoDrawn = template.companyLogoDataUrl
    ? drawContainLogo(doc, template.companyLogoDataUrl, MARGIN, 23, 140, 36, 'left')
    : false;
  if (!logoDrawn) {
    const companyName = cleanPdfText(template.companyName, false) || 'Your Company';
    setText(doc, COLORS.navy, 11, 'bold');
    doc.text(truncateSingleLine(doc, companyName, 165), MARGIN, 45);
  }

  setText(doc, COLORS.navy, 15, 'bold');
  doc.text('Pre-Flight Checklist', PAGE_W / 2, 43, { align: 'center' });

  const uasFormCode = cleanPdfText(template.uasFormCode, false);
  if (uasFormCode) {
    setText(doc, COLORS.slateMid, 7, 'bold');
    doc.text(truncateSingleLine(doc, uasFormCode, 165), PAGE_W - MARGIN, 43, {
      align: 'right',
    });
  }

  // 2. Metadata 2-Column Boxed Grid (y=66..126, h=60 -> 4 rows x 15 pt)
  const metaY = 66;
  const metaRowH = 15;
  const metaHalfW = USABLE_W / 2; // 282
  const metaRightX = MARGIN + metaHalfW;

  setFill(doc, COLORS.white);
  setStroke(doc, COLORS.slateDark, 0.75);
  doc.rect(MARGIN, metaY, USABLE_W, metaRowH * 4, 'FD');

  const resolvedModel =
    uas.uasModel === 'Other'
      ? cleanPdfText(uas.uasModelOther, false) || 'Other'
      : cleanPdfText(uas.uasModel, false);
  const resolvedPurpose =
    uas.purposeOfFlight === 'Other'
      ? cleanPdfText(uas.purposeOther, false) || 'Other'
      : cleanPdfText(uas.purposeOfFlight, false);
  const resolvedLocationTime = `${cleanPdfText(uas.locationTime, false)}${
    uas.airspaceAttachedNoted ? ' <<Airspace map noted attached>>' : ''
  }`.trim();
  const uasJobNo = cleanPdfText(uas.jobNumber, false);
  const uasProjDesc = cleanPdfText(uas.projectNoDesc, false);
  let resolvedProjectNoDesc = uasProjDesc;
  if (uasJobNo) {
    if (!uasProjDesc) {
      resolvedProjectNoDesc = uasJobNo;
    } else if (!uasProjDesc.toLowerCase().startsWith(uasJobNo.toLowerCase())) {
      resolvedProjectNoDesc = `${uasJobNo} - ${uasProjDesc}`;
    }
  }

  drawLabeledField(doc, MARGIN, metaY, metaHalfW, metaRowH, 'Pilot in Command:', uas.pilotInCommand);
  drawLabeledField(doc, metaRightX, metaY, metaHalfW, metaRowH, 'Date:', formatPdfDate(uas.date));

  drawLabeledField(
    doc,
    MARGIN,
    metaY + metaRowH,
    metaHalfW,
    metaRowH,
    'FAA Reg. No:',
    uas.faaRegNo
  );
  drawLabeledField(
    doc,
    metaRightX,
    metaY + metaRowH,
    metaHalfW,
    metaRowH,
    'UAS Model:',
    resolvedModel
  );

  drawLabeledField(
    doc,
    MARGIN,
    metaY + metaRowH * 2,
    metaHalfW,
    metaRowH,
    'Observer (if applicable):',
    uas.observer
  );
  drawLabeledField(
    doc,
    metaRightX,
    metaY + metaRowH * 2,
    metaHalfW,
    metaRowH,
    'Location/Time:',
    resolvedLocationTime,
    { valueFontSize: uas.airspaceAttachedNoted ? 6.3 : 6.9 }
  );

  drawLabeledField(
    doc,
    MARGIN,
    metaY + metaRowH * 3,
    metaHalfW,
    metaRowH,
    'Project No/Desc:',
    resolvedProjectNoDesc
  );
  drawLabeledField(
    doc,
    metaRightX,
    metaY + metaRowH * 3,
    metaHalfW,
    metaRowH,
    'Purpose of Flight:',
    resolvedPurpose
  );

  // 3. Restricted Airspace Box (y=129..159, h=30)
  const airY = 129;
  setFill(doc, COLORS.bgSubtle);
  setStroke(doc, COLORS.slateDark, 0.75);
  doc.rect(MARGIN, airY, USABLE_W, 30, 'FD');

  drawLabeledField(
    doc,
    MARGIN,
    airY,
    USABLE_W,
    15,
    'Authorization for flight in restricted airspace (otherwise NA):',
    cleanPdfText(uas.restrictedAirspaceAuth, false) || 'NA'
  );
  drawLabeledField(
    doc,
    MARGIN,
    airY + 15,
    metaHalfW,
    15,
    'Authorized by:',
    uas.restrictedAuthorizedBy
  );
  drawLabeledField(
    doc,
    metaRightX,
    airY + 15,
    metaHalfW,
    15,
    'Title:',
    uas.restrictedAuthorizedTitle
  );

  // 4. Pre-Start Checklist Single-Column Table (dynamic row heights inside fixed Page-1 budget)
  const colWidths = [24, 104, 406, 30]; // sum = 564 exact
  const colX = [
    MARGIN,
    MARGIN + colWidths[0],
    MARGIN + colWidths[0] + colWidths[1],
    MARGIN + colWidths[0] + colWidths[1] + colWidths[2],
  ];

  const preBannerY = 162;
  const preBannerH = 19;
  setFill(doc, COLORS.navy);
  setStroke(doc, COLORS.navy, 0.7);
  doc.rect(MARGIN, preBannerY, USABLE_W, preBannerH, 'FD');
  setText(doc, COLORS.white, 6.7, 'bold');
  const preBannerLines = clampWrappedLines(
    doc,
    'PRE-START CHECKLIST - Complete ALL check list items in the order they are presented. If you cannot check off an item STOP and correct the problem before continuing.',
    USABLE_W - 10,
    2,
    false
  );
  preBannerLines.forEach((line, idx) => {
    doc.text(
      line,
      PAGE_W / 2,
      preBannerY + (preBannerLines.length === 1 ? 12 : 8.2 + idx * 8.2),
      { align: 'center' }
    );
  });

  // Table header bar (y=181..193, h=12)
  const tblHdrY = preBannerY + preBannerH;
  const tblHdrH = 12;
  setFill(doc, COLORS.bgBar);
  setStroke(doc, COLORS.slateDark, 0.65);
  doc.rect(MARGIN, tblHdrY, USABLE_W, tblHdrH, 'FD');
  setText(doc, COLORS.navy, 6.8, 'bold');
  doc.text('No', colX[0] + colWidths[0] / 2, tblHdrY + 8.6, { align: 'center' });
  doc.text('Item', colX[1] + 4, tblHdrY + 8.6);
  doc.text('Acceptable Condition', colX[2] + 4, tblHdrY + 8.6);
  drawCheckbox(doc, colX[3] + (colWidths[3] - 6.5) / 2, tblHdrY + 2.7, 6.5, false, {
    borderColor: COLORS.navy,
  });

  for (let c = 1; c < colX.length; c += 1) {
    setStroke(doc, COLORS.slateDark, 0.5);
    doc.line(colX[c], tblHdrY, colX[c], tblHdrY + tblHdrH);
  }

  const preStartRows = (uas.rows || [])
    .filter((r) => r.section === 'preStart')
    .slice(0, 18);
  const preLineH = 7.9;
  const measuredPre = measureUasRows(
    doc,
    preStartRows,
    uas,
    colWidths[1],
    colWidths[2],
    374, // y=193..567 max so Motor Start + Proceed Banner + Notes fit comfortably on Page 1
    { fontSize: 6.6, lineH: preLineH, padY: 7.4, minRowH: 16.0, maxCondLines: 3 }
  );

  let rowY = tblHdrY + tblHdrH; // 193
  measuredPre.forEach((m, idx) => {
    const rh = m.height;
    setFill(doc, idx % 2 === 1 ? COLORS.bgSubtle : COLORS.white);
    setStroke(doc, COLORS.borderLight, 0.45);
    doc.rect(MARGIN, rowY, USABLE_W, rh, 'FD');
    for (let c = 1; c < colX.length; c += 1) {
      doc.line(colX[c], rowY, colX[c], rowY + rh);
    }

    // No
    setText(doc, COLORS.navy, 6.7, 'bold');
    doc.text(cleanPdfText(m.row.no), colX[0] + colWidths[0] / 2, rowY + rh / 2 + 2.3, {
      align: 'center',
    });

    // Item (vertically centered)
    setText(doc, COLORS.slateDark, 6.6, 'bold');
    const itemBlockH = m.itemLines.length * preLineH;
    const itemStartY = rowY + (rh - itemBlockH) / 2 + preLineH * 0.78;
    m.itemLines.forEach((line, lIdx) => {
      doc.text(line, colX[1] + 3.5, itemStartY + lIdx * preLineH);
    });

    // Acceptable Condition (vertically centered, never truncated on verbatim rev3 rows!)
    const allCondCount = m.condLines.length + (m.weatherLine ? 1 : 0);
    const condBlockH = Math.max(1, allCondCount) * preLineH;
    const condStartY = rowY + (rh - condBlockH) / 2 + preLineH * 0.78;
    setText(doc, COLORS.black, 6.6, 'normal');
    m.condLines.forEach((line, lIdx) => {
      doc.text(line, colX[2] + 4, condStartY + lIdx * preLineH);
    });
    if (m.weatherLine) {
      setText(doc, COLORS.navy, 6.4, 'bold');
      doc.text(m.weatherLine, colX[2] + 4, condStartY + m.condLines.length * preLineH);
    }

    drawUasStatusCell(doc, colX[3], rowY, colWidths[3], rh, m.row.status);
    rowY += rh;
  });

  // Outer frame around Pre-Start table
  setStroke(doc, COLORS.slateDark, 0.75);
  doc.rect(MARGIN, tblHdrY, USABLE_W, rowY - tblHdrY, 'S');

  // 5. Motor Start / Flight Checklist Table (strictly ends <= 685)
  const motorBannerY = rowY + 4;
  const motorBannerH = 14;
  setFill(doc, COLORS.navy);
  setStroke(doc, COLORS.navy, 0.7);
  doc.rect(MARGIN, motorBannerY, USABLE_W, motorBannerH, 'FD');
  setText(doc, COLORS.white, 7.5, 'bold');
  doc.text('MOTOR START / FLIGHT CHECKLIST', PAGE_W / 2, motorBannerY + 9.8, {
    align: 'center',
  });

  const motorRows = (uas.rows || [])
    .filter((r) => r.section === 'motorStart')
    .slice(0, 6);
  const motorStartTopY = motorBannerY + motorBannerH;
  const motorMaxH = Math.max(76, 685 - motorStartTopY);
  const motorLineH = 7.8;
  const measuredMotor = measureUasRows(
    doc,
    motorRows,
    uas,
    colWidths[1],
    colWidths[2],
    motorMaxH,
    { fontSize: 6.6, lineH: motorLineH, padY: 7.4, minRowH: 16.0, maxCondLines: 2 }
  );

  let mY = motorStartTopY;
  measuredMotor.forEach((m, idx) => {
    const rh = m.height;
    setFill(doc, idx % 2 === 1 ? COLORS.bgSubtle : COLORS.white);
    setStroke(doc, COLORS.borderLight, 0.45);
    doc.rect(MARGIN, mY, USABLE_W, rh, 'FD');
    for (let c = 1; c < colX.length; c += 1) {
      doc.line(colX[c], mY, colX[c], mY + rh);
    }

    setText(doc, COLORS.navy, 6.7, 'bold');
    doc.text(cleanPdfText(m.row.no), colX[0] + colWidths[0] / 2, mY + rh / 2 + 2.3, {
      align: 'center',
    });

    setText(doc, COLORS.slateDark, 6.6, 'bold');
    const itemBlockH = m.itemLines.length * motorLineH;
    const itemStartY = mY + (rh - itemBlockH) / 2 + motorLineH * 0.78;
    m.itemLines.forEach((line, lIdx) => {
      doc.text(line, colX[1] + 3.5, itemStartY + lIdx * motorLineH);
    });

    setText(doc, COLORS.black, 6.6, 'normal');
    const condBlockH = Math.max(1, m.condLines.length) * motorLineH;
    const condStartY = mY + (rh - condBlockH) / 2 + motorLineH * 0.78;
    m.condLines.forEach((line, lIdx) => {
      doc.text(line, colX[2] + 4, condStartY + lIdx * motorLineH);
    });

    drawUasStatusCell(doc, colX[3], mY, colWidths[3], rh, m.row.status);
    mY += rh;
  });

  setStroke(doc, COLORS.slateDark, 0.75);
  doc.rect(MARGIN, motorStartTopY, USABLE_W, mY - motorStartTopY, 'S');

  // 6. Bottom Strip: Proceed Banner STRICTLY ABOVE Boxed Notes Area (zero overlap!)
  const proceedY = Math.min(mY + 5, 690);
  const proceedH = 16;
  setFill(doc, COLORS.bgBar);
  setStroke(doc, COLORS.navy, 0.8);
  doc.rect(MARGIN, proceedY, USABLE_W, proceedH, 'FD');
  setText(doc, COLORS.navy, 7.5, 'bold');
  doc.text(
    'IF ALL ITEMS HAVE BEEN CHECKED OR ADDRESSED, PROCEED WITH FLIGHT - Save copy to job folder',
    PAGE_W / 2,
    proceedY + 10.6,
    { align: 'center' }
  );

  // Compact Boxed Notes Area cleanly below Proceed Banner & cleanly above Footer Rule (y=761)
  const notesY = proceedY + proceedH + 4;
  const notesBottomY = 756;
  const notesH = Math.max(40, notesBottomY - notesY);
  setFill(doc, COLORS.white);
  setStroke(doc, COLORS.slateDark, 0.75);
  doc.rect(MARGIN, notesY, USABLE_W, notesH, 'FD');

  setText(doc, COLORS.slateDark, 7, 'bold');
  doc.text('Notes:', MARGIN + 4.5, notesY + 10.5);

  const maxNoteLines = notesH >= 52 ? 4 : 3;
  setText(doc, COLORS.black, 7, 'normal');
  const noteLines = clampWrappedLines(doc, uas.notes, USABLE_W - 10, maxNoteLines, false);
  noteLines.forEach((line, idx) => {
    const ly = notesY + 20.5 + idx * 9.2;
    if (ly <= notesBottomY - 2.5) {
      doc.text(line, MARGIN + 4.5, ly);
    }
  });

  // Tiny Footer Line (y=771)
  const footerRuleY = 761;
  setStroke(doc, COLORS.borderLight, 0.5);
  doc.line(MARGIN, footerRuleY, PAGE_W - MARGIN, footerRuleY);

  const uasFooterNote = cleanPdfText(template.uasFooterNote, false);
  if (uasFooterNote) {
    setText(doc, COLORS.slateMid, 6, 'normal');
    doc.text(truncateSingleLine(doc, uasFooterNote, 365), MARGIN, 771);
  }

  setText(doc, COLORS.slateMid, 6.5, 'normal');
  doc.text(
    `Page 1 of 1 \u00b7 Generated ${cleanPdfText(localTimestamp)}`,
    PAGE_W - MARGIN,
    771,
    { align: 'right' }
  );

  return doc;
}

// ---------------------------------------------------------------------------
// Export, Native Share & Browser Download
// ---------------------------------------------------------------------------

export function exportPdfBytesOnly(doc: jsPDF): Uint8Array {
  const buf = doc.output('arraybuffer');
  return new Uint8Array(buf);
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += BASE64_CHARS[b0 >> 2];
    out += BASE64_CHARS[((b0 & 3) << 4) | (b1 >> 4)];
    out += i + 1 < bytes.length ? BASE64_CHARS[((b1 & 15) << 2) | (b2 >> 6)] : '=';
    out += i + 2 < bytes.length ? BASE64_CHARS[b2 & 63] : '=';
  }
  return out;
}

async function deliverPdfFile(
  filename: string,
  bytes: Uint8Array,
  title: string
): Promise<void> {
  // 1. Native Capacitor (Android/iOS): Cache write + native Share sheet
  const isNative =
    typeof Capacitor !== 'undefined' &&
    typeof Capacitor.isNativePlatform === 'function' &&
    Capacitor.isNativePlatform();

  if (isNative) {
    const base64 = uint8ArrayToBase64(bytes);
    const writeResult = await Filesystem.writeFile({
      path: filename,
      data: base64,
      directory: Directory.Cache,
    });
    const uri =
      writeResult.uri ||
      (await Filesystem.getUri({ path: filename, directory: Directory.Cache })).uri;
    await Share.share({
      title,
      text: filename,
      url: uri,
      dialogTitle: title,
    });
    return;
  }

  // 2. Web browser: clean blob download (guarded for headless jsdom tests)
  if (
    typeof document !== 'undefined' &&
    document.body &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function'
  ) {
    const blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    try {
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } finally {
      setTimeout(() => {
        if (typeof URL.revokeObjectURL === 'function') {
          URL.revokeObjectURL(url);
        }
      }, 1000);
    }
  }
}

export async function generateJobBriefPdf(
  brief: JobBriefingData,
  template: TemplateConfig,
  profile?: Partial<ProfileSettings>
): Promise<{ filename: string; pageCount: number; bytes: Uint8Array }> {
  const doc = buildJobBriefPdfDoc(brief, template);
  const filename = buildBriefFilename(brief, profile);
  const pageCount = doc.getNumberOfPages();
  const bytes = exportPdfBytesOnly(doc);
  await deliverPdfFile(filename, bytes, 'Field Job Briefing PDF');
  return { filename, pageCount, bytes };
}

export async function generateUasPreflightPdf(
  uas: UasPreflightData,
  template: TemplateConfig,
  profile?: Partial<ProfileSettings>
): Promise<{ filename: string; pageCount: number; bytes: Uint8Array }> {
  const doc = buildUasPreflightPdfDoc(uas, template);
  const filename = buildUasFilename(uas, profile);
  const pageCount = doc.getNumberOfPages();
  const bytes = exportPdfBytesOnly(doc);
  await deliverPdfFile(filename, bytes, 'UAS Pre-Flight Checklist PDF');
  return { filename, pageCount, bytes };
}
