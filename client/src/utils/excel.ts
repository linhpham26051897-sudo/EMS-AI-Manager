import * as XLSX from 'xlsx';
import type { AIExtractedStaff, StaffRecord } from '../types/ems';

export interface ParsedExcelSheet {
  fileName: string;
  sheetName: string;
  columns: { index: number; header: string; sample: string }[];
  detectedColumnIndex: number;
  rows: string[][];
}

const NAME_HEADER_HINTS = [
  'ho ten',
  'họ tên',
  'ten',
  'tên',
  'name',
  'nhan su',
  'nhân sự',
  'nhan vien',
  'nhân viên',
  'staff',
  'ems',
  'ic',
  'ingame',
];

function normText(s: string): string {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

export async function parseExcelFile(file: File): Promise<ParsedExcelSheet> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    throw new Error('Tệp Excel không có sheet dữ liệu nào.');
  }
  const sheet = workbook.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json<(string | number | null | undefined)[]>(sheet, {
    header: 1,
    blankrows: false,
  });

  const rows = rawRows
    .map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? '').trim()) : []))
    .filter((r) => r.some((cell) => cell.length > 0));

  if (!rows.length) {
    throw new Error('Sheet Excel đang trống.');
  }

  const maxCols = Math.max(...rows.map((r) => r.length));
  const firstRow = rows[0] || [];
  const columns = Array.from({ length: maxCols }, (_, idx) => {
    const header = firstRow[idx] || `Cột ${XLSX.utils.encode_col(idx)}`;
    const sample = rows.slice(1).find((r) => r[idx])?.[idx] || firstRow[idx] || '';
    return { index: idx, header, sample };
  });

  // Auto-detect which column contains staff names
  let detectedColumnIndex = 0;
  for (const col of columns) {
    const nh = normText(col.header);
    if (NAME_HEADER_HINTS.some((hint) => nh.includes(normText(hint)))) {
      detectedColumnIndex = col.index;
      break;
    }
  }

  // If column 0 is purely numbers (like STT: 1, 2, 3...) and column 1 has text, pick column 1
  if (detectedColumnIndex === 0 && columns.length > 1) {
    const col0Data = rows.slice(1, 8).map((r) => r[0]).filter(Boolean);
    const allNumeric = col0Data.length > 0 && col0Data.every((v) => /^\d+$/.test(v));
    if (allNumeric) detectedColumnIndex = 1;
  }

  return {
    fileName: file.name,
    sheetName,
    columns,
    detectedColumnIndex,
    rows,
  };
}

export function extractNamesFromColumn(
  rows: string[][],
  colIndex: number,
  skipFirstRowHeader = true
): string[] {
  const startRow = skipFirstRowHeader && rows.length > 1 ? 1 : 0;
  const seen = new Set<string>();
  const names: string[] = [];

  for (let i = startRow; i < rows.length; i++) {
    const val = String(rows[i]?.[colIndex] || '').trim();
    if (!val) continue;
    // Skip obvious header labels or pure row numbers
    const n = normText(val);
    if (/^\d+$/.test(val)) continue;
    if (['stt', 'ho ten', 'ten', 'name', 'nhan su', 'tong', 'total'].includes(n)) continue;
    if (!seen.has(n)) {
      seen.add(n);
      names.push(val);
    }
  }
  return names;
}

export function parsePastedNames(text: string): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  const lines = String(text || '').split(/[\r\n]+/);
  for (const line of lines) {
    // If user copied multiple columns from Excel (tab-separated), pick first non-numeric cell
    const cells = line.split('\t').map((c) => c.trim()).filter(Boolean);
    const candidate = cells.find((c) => !/^\d+$/.test(c)) || '';
    if (!candidate) continue;
    const n = normText(candidate);
    if (['stt', 'ho ten', 'ten', 'name', 'nhan su'].includes(n)) continue;
    if (!seen.has(n)) {
      seen.add(n);
      names.push(candidate);
    }
  }
  return names;
}

export function exportStaffToExcel(params: {
  filename: string;
  mode: 'hieu-suat' | 'ca-cuu' | 'bang-gac';
  staff: (StaffRecord | AIExtractedStaff)[];
  excelTargetNames?: string[];
}) {
  const { filename, mode, staff, excelTargetNames = [] } = params;
  const byNorm = new Map(staff.map((s) => [normText(s.hoTen), s]));

  // If user has an Excel roster, output rows in exact Excel order so they can copy-paste straight back!
  const orderedRows: {
    hoTen: string;
    gioCoLuong: number;
    caCuu: number;
    caBang: number;
    vienPhi: number;
    cuoc911: number;
    diem: number;
    trangThai: string;
  }[] = [];

  if (excelTargetNames.length > 0) {
    for (const target of excelTargetNames) {
      const found = byNorm.get(normText(target));
      if (found) {
        orderedRows.push({
          hoTen: target,
          gioCoLuong: found.gioCoLuong,
          caCuu: found.caCuu,
          caBang: found.caBang,
          vienPhi: found.vienPhi,
          cuoc911: found.cuoc911,
          diem: found.diem,
          trangThai: 'Đã khớp từ video/ảnh',
        });
      } else {
        orderedRows.push({
          hoTen: target,
          gioCoLuong: 0,
          caCuu: 0,
          caBang: 0,
          vienPhi: 0,
          cuoc911: 0,
          diem: 0,
          trangThai: 'Chưa thấy trong video',
        });
      }
    }
  } else {
    const sorted = [...staff].sort((a, b) => {
      if (mode === 'ca-cuu') return b.caCuu - a.caCuu;
      if (mode === 'bang-gac') return b.caBang - a.caBang;
      return b.diem - a.diem;
    });
    for (const s of sorted) {
      orderedRows.push({
        hoTen: s.hoTen,
        gioCoLuong: s.gioCoLuong,
        caCuu: s.caCuu,
        caBang: s.caBang,
        vienPhi: s.vienPhi,
        cuoc911: s.cuoc911,
        diem: s.diem,
        trangThai: 'Đã trích xuất',
      });
    }
  }

  let sheetRows: Record<string, string | number>[];
  let sheetTitle: string;

  if (mode === 'ca-cuu') {
    sheetTitle = 'Luot ra - Ca cuu';
    sheetRows = orderedRows.map((r, i) => ({
      STT: i + 1,
      'Họ tên': r.hoTen,
      'Ca cứu': r.caCuu,
      'Cuộc 911': r.cuoc911,
      'Giờ có lương': r.gioCoLuong,
      'Viện phí ($)': r.vienPhi,
      'Trạng thái': r.trangThai,
    }));
  } else if (mode === 'bang-gac') {
    sheetTitle = 'Luot ra - Bang gac';
    sheetRows = orderedRows.map((r, i) => ({
      STT: i + 1,
      'Họ tên': r.hoTen,
      'Băng gạc (Ca băng)': r.caBang,
      'Ca cứu': r.caCuu,
      'Tổng ca': r.caCuu + r.caBang,
      'Giờ có lương': r.gioCoLuong,
      Điểm: r.diem,
      'Trạng thái': r.trangThai,
    }));
  } else {
    sheetTitle = 'Hieu suat EMS';
    sheetRows = orderedRows.map((r, i) => ({
      STT: i + 1,
      'Họ tên': r.hoTen,
      'Giờ có lương': r.gioCoLuong,
      'Ca cứu': r.caCuu,
      'Băng gạc (Ca băng)': r.caBang,
      'Viện phí ($)': r.vienPhi,
      'Cuộc 911': r.cuoc911,
      Điểm: r.diem,
      'Trạng thái': r.trangThai,
    }));
  }

  const ws = XLSX.utils.json_to_sheet(sheetRows);
  ws['!cols'] = [
    { wch: 6 },
    { wch: 24 },
    { wch: 14 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 12 },
    { wch: 12 },
    { wch: 22 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetTitle);
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function buildExcelTsvCopy(params: {
  mode: 'hieu-suat' | 'ca-cuu' | 'bang-gac';
  staff: (StaffRecord | AIExtractedStaff)[];
  excelTargetNames?: string[];
  includeHeader?: boolean;
}): string {
  const { mode, staff, excelTargetNames = [], includeHeader = true } = params;
  const byNorm = new Map(staff.map((s) => [normText(s.hoTen), s]));

  const rows: {
    stt: number;
    hoTen: string;
    gioCoLuong: number;
    caCuu: number;
    caBang: number;
    vienPhi: number;
    cuoc911: number;
    diem: number;
  }[] = [];

  if (excelTargetNames.length > 0) {
    excelTargetNames.forEach((target, idx) => {
      const found = byNorm.get(normText(target));
      rows.push({
        stt: idx + 1,
        hoTen: target,
        gioCoLuong: found?.gioCoLuong ?? 0,
        caCuu: found?.caCuu ?? 0,
        caBang: found?.caBang ?? 0,
        vienPhi: found?.vienPhi ?? 0,
        cuoc911: found?.cuoc911 ?? 0,
        diem: found?.diem ?? 0,
      });
    });
  } else {
    staff.forEach((s, idx) => {
      rows.push({
        stt: idx + 1,
        hoTen: s.hoTen,
        gioCoLuong: s.gioCoLuong,
        caCuu: s.caCuu,
        caBang: s.caBang,
        vienPhi: s.vienPhi,
        cuoc911: s.cuoc911,
        diem: s.diem,
      });
    });
  }

  const lines: string[] = [];
  if (mode === 'ca-cuu') {
    if (includeHeader) lines.push(['STT', 'Họ tên', 'Ca cứu', 'Cuộc 911', 'Giờ có lương', 'Viện phí'].join('\t'));
    for (const r of rows) {
      lines.push([r.stt, r.hoTen, r.caCuu, r.cuoc911, r.gioCoLuong, r.vienPhi].join('\t'));
    }
  } else if (mode === 'bang-gac') {
    if (includeHeader) lines.push(['STT', 'Họ tên', 'Băng gạc', 'Ca cứu', 'Giờ có lương', 'Điểm'].join('\t'));
    for (const r of rows) {
      lines.push([r.stt, r.hoTen, r.caBang, r.caCuu, r.gioCoLuong, r.diem].join('\t'));
    }
  } else {
    if (includeHeader) {
      lines.push(['STT', 'Họ tên', 'Giờ có lương', 'Ca cứu', 'Băng gạc', 'Viện phí', 'Cuộc 911', 'Điểm'].join('\t'));
    }
    for (const r of rows) {
      lines.push([r.stt, r.hoTen, r.gioCoLuong, r.caCuu, r.caBang, r.vienPhi, r.cuoc911, r.diem].join('\t'));
    }
  }
  return lines.join('\n');
}

export function downloadSampleExcelTemplate() {
  const sample = [
    { STT: 1, 'Họ tên': 'Phuoc Cubin' },
    { STT: 2, 'Họ tên': 'Ponie Sweetie' },
    { STT: 3, 'Họ tên': 'Phuc Gucci' },
    { STT: 4, 'Họ tên': 'Tzuonq Luve' },
    { STT: 5, 'Họ tên': 'Im Darwinn' },
  ];
  const ws = XLSX.utils.json_to_sheet(sample);
  ws['!cols'] = [{ wch: 6 }, { wch: 24 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'DanhSachTenEMS');
  XLSX.writeFile(wb, 'danh-sach-ten-ems-mau.xlsx');
}
