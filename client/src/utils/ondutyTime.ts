import * as XLSX from 'xlsx';
import type { OndutyEntry } from '../types/ems';

export function normOndutyName(name: string): string {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseOndutyTime(raw: unknown): { seconds: number; absent: boolean; timeStr: string } {
  if (raw === null || raw === undefined) {
    return { seconds: 0, absent: true, timeStr: 'x' };
  }

  // Excel serial time fraction (0 < x < 1 => e.g. 0.3236111 => 7:46:00)
  // Plain number >= 1 => "Phút hôm nay" (e.g. 175 => 2:55:00, 304 => 5:04:00)
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    if (raw <= 0) return { seconds: 0, absent: true, timeStr: 'x' };
    if (raw > 0 && raw < 1) {
      const sec = Math.round(raw * 86400);
      return { seconds: sec, absent: false, timeStr: formatSecondsHms(sec, false) };
    }
    const sec = Math.round(raw * 60);
    return { seconds: sec, absent: false, timeStr: formatSecondsHms(sec, false) };
  }

  const str = String(raw).trim();
  if (!str) return { seconds: 0, absent: true, timeStr: 'x' };
  const lower = str.toLowerCase();
  if (['x', '-', '--', 'off', 'nghi', 'nghỉ', 'vắng', 'vang', 'n/a', 'none'].includes(lower)) {
    return { seconds: 0, absent: true, timeStr: 'x' };
  }

  // H:MM:SS or HH:MM:SS
  const hms = str.match(/^(\d{1,3})\s*:\s*(\d{1,2})\s*:\s*(\d{1,2})$/);
  if (hms) {
    const sec = (Number(hms[1]) || 0) * 3600 + (Number(hms[2]) || 0) * 60 + (Number(hms[3]) || 0);
    return { seconds: sec, absent: false, timeStr: formatSecondsHms(sec, false) };
  }

  // H:MM
  const hm = str.match(/^(\d{1,3})\s*:\s*(\d{1,2})$/);
  if (hm) {
    const sec = (Number(hm[1]) || 0) * 3600 + (Number(hm[2]) || 0) * 60;
    return { seconds: sec, absent: false, timeStr: formatSecondsHms(sec, false) };
  }

  // Shorthand e.g. "2h 22m", "3 giờ 15 phút"
  const hMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*(?:h|gio|giờ|hr)/);
  const mMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*(?:m|p|phut|phút|min)/);
  const sMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*(?:s|giay|giây|sec)/);
  if (hMatch || mMatch || sMatch) {
    const h = hMatch ? Number(hMatch[1].replace(',', '.')) || 0 : 0;
    const m = mMatch ? Number(mMatch[1].replace(',', '.')) || 0 : 0;
    const s = sMatch ? Number(sMatch[1].replace(',', '.')) || 0 : 0;
    const sec = Math.round(h * 3600 + m * 60 + s);
    return { seconds: sec, absent: false, timeStr: formatSecondsHms(sec, false) };
  }

  // Plain number string => "Phút hôm nay" (e.g. "175" -> 2:55:00, "304" -> 5:04:00, "0" -> x)
  const num = Number(str.replace(',', '.'));
  if (Number.isFinite(num) && num >= 0) {
    const sec = Math.round(num * 60);
    return { seconds: sec, absent: sec === 0, timeStr: formatSecondsHms(sec, sec === 0) };
  }

  return { seconds: 0, absent: true, timeStr: 'x' };
}

export function formatSecondsHms(totalSeconds: number, absent = false): string {
  const sec = Math.max(0, Math.round(Number(totalSeconds) || 0));
  if (absent && sec === 0) return 'x';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatDurationShortVn(totalSeconds: number): string {
  const sec = Math.max(0, Math.round(Number(totalSeconds) || 0));
  if (sec === 0) return '0 phút';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h > 0 && m > 0) return `${h}g ${m}p`;
  if (h > 0) return `${h} giờ`;
  return `${m} phút`;
}

function isHeaderRow(cells: string[]): boolean {
  const joined = normOndutyName(cells.join(' '));
  return (
    joined.includes('ten ingame') ||
    joined.includes('ma hieu') ||
    joined.includes('chuc vu') ||
    joined.includes('gio onduty') ||
    joined.includes('phut hom nay') ||
    (joined.includes('stt') && joined.includes('ho ten'))
  );
}

function isTimeLikeCell(val: unknown): boolean {
  if (typeof val === 'number' && val >= 0) return true;
  const s = String(val ?? '').trim().toLowerCase();
  if (!s) return false;
  if (['x', '-', '--', 'off', 'nghỉ', 'nghi'].includes(s)) return true;
  return (
    /^\d{1,3}:\d{1,2}(:\d{1,2})?$/.test(s) ||
    /\d+\s*(h|gio|giờ|p|phut|phút|m)/.test(s) ||
    /^\d{1,4}$/.test(s)
  );
}

function rowsToEntries(rawRows: unknown[][]): OndutyEntry[] {
  const cleaned = rawRows
    .map((r) => (Array.isArray(r) ? r : []))
    .filter((r) => r.some((c) => String(c ?? '').trim().length > 0));
  if (!cleaned.length) return [];

  // Detect header row & column indices
  let headerIdx = -1;
  let colStt = -1;
  let colMaHieu = -1;
  let colTen = -1;
  let colChucVu = -1;
  let colTime = -1;

  for (let i = 0; i < Math.min(5, cleaned.length); i++) {
    const strRow = cleaned[i].map((c) => String(c ?? '').trim());
    if (isHeaderRow(strRow)) {
      headerIdx = i;
      strRow.forEach((h, idx) => {
        const nh = normOndutyName(h);
        if (nh === 'stt' || nh === '#') colStt = idx;
        else if (nh.includes('ma hieu') || nh.includes('code') || nh === 'ma') colMaHieu = idx;
        else if (nh.includes('ten') || nh.includes('name') || nh.includes('nhan su')) colTen = idx;
        else if (nh.includes('chuc vu') || nh.includes('rank') || nh.includes('cap bac')) colChucVu = idx;
        else if (
          nh.includes('phut hom nay') ||
          nh.includes('onduty') ||
          nh.includes('online') ||
          nh.includes('gio') ||
          nh.includes('phut') ||
          nh.includes('time')
        ) {
          if (colTime === -1) colTime = idx;
        }
      });
      break;
    }
  }

  const dataRows = headerIdx >= 0 ? cleaned.slice(headerIdx + 1) : cleaned;
  const entries: OndutyEntry[] = [];

  dataRows.forEach((row, idx) => {
    const strs = row.map((c) => String(c ?? '').trim());
    if (strs.every((s) => !s)) return;

    let stt = idx + 1;
    let maHieu = '';
    let hoTen = '';
    let chucVu = '';
    let rawTime: unknown = '';

    if (colTen >= 0) {
      if (colStt >= 0 && /^\d+$/.test(strs[colStt] || '')) stt = Number(strs[colStt]);
      if (colMaHieu >= 0) maHieu = strs[colMaHieu] || '';
      hoTen = strs[colTen] || '';
      if (colChucVu >= 0) chucVu = strs[colChucVu] || '';
      if (colTime >= 0) {
        rawTime = row[colTime];
      } else {
        // Fallback: pick last non-empty time-like cell
        for (let c = row.length - 1; c > colTen; c--) {
          if (isTimeLikeCell(row[c])) {
            rawTime = row[c];
            break;
          }
        }
      }
    } else if (strs.length >= 5) {
      // Standard 5-column layout matching user's Excel: STT | MÃ HIỆU | TÊN INGAME | CHỨC VỤ | Giờ onduty
      if (/^\d+$/.test(strs[0])) stt = Number(strs[0]);
      maHieu = strs[1] || '';
      hoTen = strs[2] || '';
      chucVu = strs[3] || '';
      rawTime = row[4];
    } else if (strs.length === 4) {
      if (/^\d+$/.test(strs[0])) {
        stt = Number(strs[0]);
        hoTen = strs[1] || '';
        chucVu = strs[2] || '';
        rawTime = row[3];
      } else {
        maHieu = strs[0] || '';
        hoTen = strs[1] || '';
        chucVu = strs[2] || '';
        rawTime = row[3];
      }
    } else if (strs.length === 3) {
      if (/^\d+$/.test(strs[0])) {
        stt = Number(strs[0]);
        hoTen = strs[1] || '';
        rawTime = row[2];
      } else {
        hoTen = strs[0] || '';
        chucVu = strs[1] || '';
        rawTime = row[2];
      }
    } else if (strs.length === 2) {
      hoTen = strs[0] || '';
      rawTime = row[1];
    } else {
      return;
    }

    if (!hoTen || isHeaderRow([hoTen])) return;
    const parsed = parseOndutyTime(rawTime);
    entries.push({
      id: `od-${Date.now().toString(36)}-${idx}`,
      stt,
      maHieu,
      hoTen,
      chucVu,
      seconds: parsed.seconds,
      absent: parsed.absent,
      timeStr: parsed.timeStr,
    });
  });

  return entries;
}

export async function parseOndutyExcelFile(file: File): Promise<OndutyEntry[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', raw: true });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) throw new Error('File Excel không có sheet dữ liệu nào.');
  const sheet = workbook.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, blankrows: false, raw: true });
  const entries = rowsToEntries(rawRows);
  if (!entries.length) {
    throw new Error('Không tìm thấy dòng nhân sự & giờ onduty hợp lệ trong file Excel.');
  }
  return entries;
}

export function parseOndutyPastedText(text: string): OndutyEntry[] {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const rawRows = lines.map((line) =>
    line.includes('\t') ? line.split('\t').map((c) => c.trim()) : line.split(/\s{2,}/).map((c) => c.trim())
  );
  return rowsToEntries(rawRows);
}

export interface RankedOndutyRow {
  rank: number;
  stt: number;
  maHieu: string;
  hoTen: string;
  chucVu: string;
  totalSeconds: number;
  activeDays: number;
  absentDays: number;
  avgSecondsPerDay: number;
  timeStr: string;
}

export function exportOndutyTableExcel(filename: string, entries: OndutyEntry[]) {
  const rows = entries.map((e, i) => ({
    STT: e.stt || i + 1,
    'MÃ HIỆU': e.maHieu,
    'TÊN INGAME': e.hoTen,
    'CHỨC VỤ': e.chucVu,
    'Giờ onduty': e.absent && e.seconds === 0 ? 'x' : formatSecondsHms(e.seconds, false),
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [{ wch: 6 }, { wch: 13 }, { wch: 22 }, { wch: 16 }, { wch: 14 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'TimeOnline');
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function exportOndutyRankingExcel(filename: string, ranked: RankedOndutyRow[]) {
  const rows = ranked.map((r) => ({
    Hạng: r.rank,
    'MÃ HIỆU': r.maHieu,
    'TÊN INGAME': r.hoTen,
    'CHỨC VỤ': r.chucVu,
    'Tổng Giờ Online': r.totalSeconds === 0 ? 'x' : formatSecondsHms(r.totalSeconds, false),
    'Số ngày onduty': r.activeDays,
    'Ngày nghỉ (x)': r.absentDays,
    'Trung bình/ngày': r.activeDays > 0 ? formatSecondsHms(r.avgSecondsPerDay, false) : '0:00:00',
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 7 },
    { wch: 13 },
    { wch: 22 },
    { wch: 16 },
    { wch: 17 },
    { wch: 15 },
    { wch: 14 },
    { wch: 16 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'BXH_TimeOnline');
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function buildOndutyRankingDiscordText(periodLabel: string, ranked: RankedOndutyRow[]): string {
  const totalSec = ranked.reduce((s, r) => s + r.totalSeconds, 0);
  const activeCount = ranked.filter((r) => r.totalSeconds > 0).length;
  const medals = ['🥇', '🥈', '🥉'];

  const lines = ranked.map((r, i) => {
    const badge = i < 3 && r.totalSeconds > 0 ? medals[i] : `**#${r.rank}**`;
    const meta = [r.maHieu, r.chucVu].filter(Boolean).join(' • ');
    const timeLabel = r.totalSeconds > 0 ? `**${formatSecondsHms(r.totalSeconds, false)}**` : '`x (Nghỉ)`';
    return `${badge} **${r.hoTen}**${meta ? ` (${meta})` : ''} — ${timeLabel}${
      r.activeDays > 1 ? ` _(${r.activeDays} ngày)_` : ''
    }`;
  });

  return [
    `⏱️ **BẢNG XẾP HẠNG TIME ONLINE (GIỜ ONDUTY) • ${periodLabel}**`,
    `👥 Có giờ onduty: **${activeCount}/${ranked.length}** nhân sự • Tổng toàn khoa: **${formatSecondsHms(totalSec, false)}**`,
    '',
    ...lines,
  ].join('\n');
}
