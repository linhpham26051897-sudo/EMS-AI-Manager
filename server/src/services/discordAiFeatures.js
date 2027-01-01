import fs from 'fs';
import os from 'os';
import path from 'path';
import XLSX from 'xlsx';
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
} from 'discord.js';
import { GoogleGenAI } from '@google/genai';
import {
  DUTY_SHIFT_SLOTS,
  getDutySchedulesStore,
} from '../data/dutySchedules.js';
import {
  ensureDay,
  formatDateVn,
  makeId,
  normalizeName,
  readDbForRoleAsync,
  saveRoleDbToCloudAsync,
  writeDb,
} from '../data/store.js';
import { DEFAULT_ROLE_ID } from '../data/roles.js';
import {
  insertScanToSupabase,
  syncDayToSupabase,
  syncSettingToSupabase,
} from '../data/supabaseStorage.js';
import {
  formatSecondsToHms,
  getOndutyStore,
  syncOndutyFromStaffList,
} from '../data/ondutyStore.js';
import { logAuditEvent } from '../data/auditLogs.js';
import {
  analyzeImageBatch,
  analyzeUploadedVideoUri,
  formatFriendlyError,
} from './geminiService.js';

function stripAccents(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function formatMoney(n) {
  return `$${Math.round(Number(n) || 0).toLocaleString('en-US')}`;
}

function formatInt(n) {
  return Math.round(Number(n) || 0).toLocaleString('en-US');
}

function getTodayVnDateStr(nowMs = Date.now()) {
  const vn = new Date(nowMs + 7 * 60 * 60 * 1000);
  const y = vn.getUTCFullYear();
  const m = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const d = String(vn.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysDateStr(dateStr, days) {
  const [y, m, d] = String(dateStr || getTodayVnDateStr())
    .split('-')
    .map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + Number(days || 0)));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function extractDateFromFileName(fileName = '') {
  const m1 = String(fileName).match(/(20\d{2})[-_.](\d{2})[-_.](\d{2})/);
  if (m1) {
    const mm = Number(m1[2]);
    const dd = Number(m1[3]);
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
      return `${m1[1]}-${m1[2]}-${m1[3]}`;
    }
  }
  const m2 = String(fileName).match(/(\d{2})[-_.](\d{2})[-_.](20\d{2})/);
  if (m2) {
    const dd = Number(m2[1]);
    const mm = Number(m2[2]);
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
      return `${m2[3]}-${m2[2]}-${m2[1]}`;
    }
  }
  return '';
}

// ============================================================================
// 1. EXACT WEB-FORMAT DUTY SCHEDULE FORM EXPORTERS (!xuatbv / !xuatbar)
// ============================================================================
export function buildExactWebDutyFormText(kind, dateStr, slotsMap = {}, onlyFilled = false) {
  const header =
    kind === 'hospital'
      ? `DANH SÁCH TRỰC BỆNH VIỆN THÀNH PHỐ NGÀY ${formatDateVn(dateStr)}`
      : `DANH SÁCH TRỰC TRẠM QUÁN BAR NGÀY ${formatDateVn(dateStr)}`;
  const divider = '--------------------';
  const lines = [header, divider];

  const list = onlyFilled
    ? DUTY_SHIFT_SLOTS.filter((s) => (slotsMap?.[s.id]?.length || 0) > 0)
    : DUTY_SHIFT_SLOTS;

  for (const shift of list) {
    lines.push(shift.label);
    const names = Array.isArray(slotsMap?.[shift.id]) ? slotsMap[shift.id] : [];
    for (const name of names) {
      // Strictly NO leading dash, NO slot notes leaked into the official form text!
      lines.push(String(name).trim());
    }
    lines.push(divider);
  }

  return lines.join('\n');
}

export async function generateDutyFormExport({
  roleId,
  roleName,
  kind = 'hospital',
  dateKey,
  onlyFilled = false,
}) {
  const store = await getDutySchedulesStore(true, roleId);
  let effectiveSlots = {};
  let originNote = '';

  if (kind === 'hospital') {
    effectiveSlots = store.hospital?.[dateKey]?.slots || {};
    originNote = `Lịch trực Bệnh viện • ${roleName}`;
  } else {
    const sourceHospitalDate = addDaysDateStr(dateKey, -7);
    const override = store.barOverrides?.[dateKey];
    const inherited = store.hospital?.[sourceHospitalDate];
    effectiveSlots = (override || inherited)?.slots || {};
    originNote = override
      ? `Lịch Quán Bar (đã chỉnh riêng) • ${roleName}`
      : `Tự động từ Lịch Bệnh viện ngày ${formatDateVn(sourceHospitalDate)} (+7 ngày) • ${roleName}`;
  }

  const filledCount = DUTY_SHIFT_SLOTS.filter(
    (s) => Array.isArray(effectiveSlots[s.id]) && effectiveSlots[s.id].length > 0
  ).length;

  const formText = buildExactWebDutyFormText(kind, dateKey, effectiveSlots, onlyFilled);
  return {
    formText,
    filledCount,
    originNote,
    dateVn: formatDateVn(dateKey),
  };
}

// ============================================================================
// 2. DEDICATED BXH ĐIỂM & BXH TIME ONLINE (!bxhdiem / !bxhtime / !bxh)
// ============================================================================
function isRankEligibleForTimeRanking(chucVu) {
  const n = stripAccents(chucVu);
  return n === 'bac si' || n === 'thuc tap';
}

function inferHistoricalYear(mm, todayStr) {
  const vnYear = Number(todayStr.slice(0, 4));
  const vnMonth = Number(todayStr.slice(5, 7));
  // If today is Jan-Feb 2027 and user asks for 25/12 or 30/12 without year -> clearly Dec 2026!
  if (vnMonth <= 2 && mm >= 11) return vnYear - 1;
  if (vnMonth >= 11 && mm <= 2) return vnYear + 1;
  return vnYear;
}

/**
 * Extracts either a custom date range (e.g. "25/12-31/12", "từ 25/12 đến 01/01", "25/12/2026 - 01/01/2027"),
 * a single explicit date ("30/12", "hôm qua", "hôm nay"), or a preset range ("7ngay", "30ngay", "tatca", "latest").
 */
export function extractRankDateSelection(argText = '', nowMs = Date.now()) {
  const today = getTodayVnDateStr(nowMs);
  const raw = String(argText || '').trim();
  const dateMatches = [];
  const tokenRegex = /\b(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](20\d{2}))?\b/g;
  let m;
  while ((m = tokenRegex.exec(raw)) !== null) {
    const dd = Number(m[1]);
    const mm = Number(m[2]);
    if (dd < 1 || dd > 31 || mm < 1 || mm > 12) continue;
    const yyyy = m[3] ? Number(m[3]) : inferHistoricalYear(mm, today);
    dateMatches.push(`${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`);
  }

  if (dateMatches.length >= 2) {
    const [a, b] = [dateMatches[0], dateMatches[1]].sort();
    return { mode: 'custom', fromDate: a, toDate: b, explicitDate: '' };
  }
  if (dateMatches.length === 1) {
    // Support "từ 25/12 đến hôm nay"
    if (/\b(?:h[oô]m\s+nay|nay)\b/i.test(raw)) {
      const [a, b] = [dateMatches[0], today].sort();
      return { mode: 'custom', fromDate: a, toDate: b, explicitDate: '' };
    }
    if (/\b(?:h[oô]m\s+qua|qua)\b/i.test(raw)) {
      const [a, b] = [dateMatches[0], addDaysDateStr(today, -1)].sort();
      return { mode: 'custom', fromDate: a, toDate: b, explicitDate: '' };
    }
    return { mode: 'day', fromDate: '', toDate: '', explicitDate: dateMatches[0] };
  }

  if (/\b(?:h[oô]m\s+qua)\b/i.test(raw)) {
    return { mode: 'day', fromDate: '', toDate: '', explicitDate: addDaysDateStr(today, -1) };
  }
  if (/\b(?:h[oô]m\s+nay)\b/i.test(raw)) {
    return { mode: 'day', fromDate: '', toDate: '', explicitDate: today };
  }

  const low = stripAccents(raw);
  if (/\b(?:tat\s*ca|all|tong)\b/.test(low)) return { mode: 'all', fromDate: '', toDate: '', explicitDate: '' };
  if (/\b(?:30\s*ngay|30d|thang)\b/.test(low)) return { mode: '30d', fromDate: '', toDate: '', explicitDate: '' };
  if (/\b(?:7\s*ngay|7d|tuan)\b/.test(low)) return { mode: '7d', fromDate: '', toDate: '', explicitDate: '' };
  return { mode: 'latest', fromDate: '', toDate: '', explicitDate: '' };
}

function resolveRankingDates(availableDates = [], sel = { mode: 'latest' }) {
  const sortedDesc = Array.from(new Set(availableDates)).filter(Boolean).sort().reverse();
  if (sortedDesc.length === 0) return { dates: [], label: 'Chưa có dữ liệu' };

  if (sel.mode === 'custom' && sel.fromDate && sel.toDate) {
    const picked = sortedDesc.filter((d) => d >= sel.fromDate && d <= sel.toDate);
    return {
      dates: picked,
      label: `Từ ${formatDateVn(sel.fromDate)} đến ${formatDateVn(sel.toDate)}`,
    };
  }

  if (sel.explicitDate) {
    return {
      dates: sortedDesc.includes(sel.explicitDate) ? [sel.explicitDate] : [],
      label: `Ngày ${formatDateVn(sel.explicitDate)}`,
    };
  }

  if (sel.mode === '7d') {
    const latest = sortedDesc[0];
    const cutoff = addDaysDateStr(latest, -6);
    const picked = sortedDesc.filter((d) => d >= cutoff && d <= latest);
    const oldest = picked[picked.length - 1] || latest;
    return {
      dates: picked,
      label: `7 ngày (${formatDateVn(oldest)} – ${formatDateVn(latest)})`,
    };
  }

  if (sel.mode === '30d' || sel.mode === 'month') {
    const latest = sortedDesc[0];
    const cutoff = addDaysDateStr(latest, -29);
    const picked = sortedDesc.filter((d) => d >= cutoff && d <= latest);
    const oldest = picked[picked.length - 1] || latest;
    return {
      dates: picked,
      label: `30 ngày (${formatDateVn(oldest)} – ${formatDateVn(latest)})`,
    };
  }

  if (sel.mode === 'all') {
    const latest = sortedDesc[0];
    const oldest = sortedDesc[sortedDesc.length - 1];
    return {
      dates: sortedDesc,
      label: `Toàn bộ (${formatDateVn(oldest)} – ${formatDateVn(latest)})`,
    };
  }

  const latest = sortedDesc[0];
  return {
    dates: [latest],
    label: `Ngày ${formatDateVn(latest)}`,
  };
}

function sanitizeFileSlug(str = '') {
  return stripAccents(str)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'EMS';
}

function buildDateRangeFileSlug(dates = []) {
  if (!Array.isArray(dates) || dates.length === 0) return getTodayVnDateStr();
  const sorted = [...dates].sort();
  if (sorted.length === 1) return sorted[0];
  return `${sorted[0]}_den_${sorted[sorted.length - 1]}`;
}

function buildStyledXlsxBuffer(sheetName, aoaRows, colWidths = []) {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(aoaRows);
  if (colWidths.length > 0) {
    ws['!cols'] = colWidths.map((wch) => ({ wch }));
  }
  XLSX.utils.book_append_sheet(wb, ws, String(sheetName || 'Sheet1').slice(0, 31));
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

function escapeCsvCell(val) {
  const s = String(val ?? '');
  return `"${s.replace(/"/g, '""')}"`;
}

async function computePointsCheckExcelOrder({
  roleId,
  argText = '',
  explicitDate = '',
}) {
  const [db, ondutyStore] = await Promise.all([
    readDbForRoleAsync(roleId, true),
    getOndutyStore(true, roleId),
  ]);

  const savedDates = Object.keys(db.days || {}).filter(
    (d) => Array.isArray(db.days[d]?.staff) && db.days[d].staff.length > 0
  );
  const sel = explicitDate
    ? { mode: 'day', fromDate: '', toDate: '', explicitDate }
    : extractRankDateSelection(argText);
  const { dates, label } = resolveRankingDates(savedDates, sel);

  if (dates.length === 0) {
    return { dates: [], label, rows: [], totalPoints: 0, activeCount: 0 };
  }

  const excelNames = Array.isArray(db?.excelFilter?.names) ? db.excelFilter.names : [];
  const profiles = ondutyStore?.profiles || {};
  const acc = new Map();

  const ensureRow = (hoTen) => {
    const clean = String(hoTen || '').trim();
    const k = stripAccents(clean);
    if (!k) return null;
    if (!acc.has(k)) {
      const prof = profiles[k] || {};
      acc.set(k, {
        hoTen: clean,
        maHieu: prof.maHieu || '',
        chucVu: prof.chucVu || '',
        diem: 0,
        caCuu: 0,
        caBang: 0,
        cuoc911: 0,
        vienPhi: 0,
        activeDays: 0,
      });
    }
    return acc.get(k);
  };

  // Seed strictly in exact Excel STT order FIRST!
  for (const name of excelNames) ensureRow(name);

  for (const d of dates) {
    for (const s of db.days?.[d]?.staff || []) {
      const cur = ensureRow(s?.hoTen);
      if (!cur) continue;
      const diem = Number(s.diem) || 0;
      const caCuu = Number(s.caCuu) || 0;
      const caBang = Number(s.caBang) || 0;
      cur.diem += diem;
      cur.caCuu += caCuu;
      cur.caBang += caBang;
      cur.cuoc911 += Number(s.cuoc911) || 0;
      cur.vienPhi += Number(s.vienPhi) || 0;
      if (diem > 0 || caCuu > 0 || caBang > 0) cur.activeDays += 1;
    }
  }

  const rows = Array.from(acc.values());
  const totalPoints = rows.reduce((s, r) => s + r.diem, 0);
  const activeCount = rows.filter((r) => r.diem > 0).length;
  return { dates, label, rows, totalPoints, activeCount };
}

function buildPointsCheckCsvAttachment({ roleName, dates, rows }) {
  const csvLines = [
    '\uFEFFSTT,MaHieu,HoTen,ChucVu,Diem',
    ...rows.map(
      (r, i) =>
        `${i + 1},${escapeCsvCell(r.maHieu)},${escapeCsvCell(r.hoTen)},${escapeCsvCell(r.chucVu)},${Math.round(r.diem)}`
    ),
  ];
  const fileName = `kiem-tra-diem-${sanitizeFileSlug(roleName)}-${buildDateRangeFileSlug(dates)}.csv`;
  return {
    fileName,
    attachment: new AttachmentBuilder(Buffer.from(csvLines.join('\n'), 'utf-8'), {
      name: fileName,
    }),
  };
}

export async function buildPointsCheckEmbed({
  roleId,
  roleName,
  argText = '',
  explicitDate = '',
  includeCsv = false,
}) {
  const { dates, label, rows, totalPoints, activeCount } = await computePointsCheckExcelOrder({
    roleId,
    argText,
    explicitDate,
  });

  if (dates.length === 0 || rows.length === 0) {
    return {
      embed: new EmbedBuilder()
        .setColor(0xf59e0b)
        .setAuthor({ name: `KIỂM TRA ĐIỂM • ${roleName.toUpperCase()}` })
        .setTitle(`📋 KIỂM TRA ĐIỂM (THEO STT EXCEL) • ${label}`)
        .setDescription(
          `⚠️ Chưa có dữ liệu Hiệu suất cho **${label}**.\nHãy quét video bằng lệnh \`!quet\` hoặc trên Web trước nhé!`
        )
        .setTimestamp(),
      attachment: null,
    };
  }

  const lines = rows.map((r, i) => {
    const stt = `\`${String(i + 1).padStart(2, '0')}.\``;
    const meta = [r.maHieu, r.chucVu].filter(Boolean).join(' • ');
    const metaStr = meta ? ` *(${meta})*` : '';
    const ptsText = r.diem > 0 ? `**${formatInt(r.diem)} điểm**` : '`0`';
    return `${stt} **${r.hoTen}**${metaStr} — ${ptsText}`;
  });

  const csvOut = includeCsv ? buildPointsCheckCsvAttachment({ roleName, dates, rows }) : null;

  const embed = new EmbedBuilder()
    .setColor(0xf59e0b)
    .setAuthor({ name: `KIỂM TRA ĐIỂM (STT EXCEL) • ${roleName.toUpperCase()}` })
    .setTitle(`📋 KIỂM TRA ĐIỂM • ${label}`)
    .setDescription(
      [
        `👥 Danh sách: **${rows.length} nhân sự** (${activeCount} có điểm) • ⭐ Tổng điểm: **${formatInt(totalPoints)} điểm**`,
        '',
        ...lines,
      ].join('\n').slice(0, 4050)
    )
    .setFooter({
      text: includeCsv
        ? `Đã đính kèm file CSV để copy • Hệ thống EMS AI • ${roleName}`
        : `Đúng thứ tự STT Excel • Gõ !csv (hoặc !csv 28/12-3/1) khi cần xuất CSV để copy`,
    })
    .setTimestamp();

  return { embed, attachment: csvOut?.attachment || null };
}

export async function buildPointsCsvExport({
  roleId,
  roleName,
  argText = '',
  explicitDate = '',
}) {
  const { dates, label, rows, totalPoints, activeCount } = await computePointsCheckExcelOrder({
    roleId,
    argText,
    explicitDate,
  });

  if (dates.length === 0 || rows.length === 0) {
    return {
      embed: new EmbedBuilder()
        .setColor(0xf59e0b)
        .setAuthor({ name: `XUẤT CSV ĐIỂM • ${roleName.toUpperCase()}` })
        .setTitle(`📋 Không có dữ liệu để xuất CSV`)
        .setDescription(
          `⚠️ Chưa có dữ liệu điểm nào cho **${label}**.\nThử lại với khoảng ngày khác (VD: \`!csv 28/12-3/1\` hoặc \`!csv 7ngay\`).`
        )
        .setTimestamp(),
      attachment: null,
    };
  }

  const { fileName, attachment } = buildPointsCheckCsvAttachment({ roleName, dates, rows });
  const embed = new EmbedBuilder()
    .setColor(0xf59e0b)
    .setAuthor({ name: `XUẤT CSV ĐIỂM (THEO STT EXCEL) • ${roleName.toUpperCase()}` })
    .setTitle(`📥 FILE CSV KIỂM TRA ĐIỂM • ${label}`)
    .setDescription(
      [
        `✅ File **\`${fileName}\`** — giữ nguyên **đúng thứ tự STT trong Excel** (${rows.length} nhân sự).`,
        `👥 Có điểm: **${activeCount}/${rows.length}** • 📅 **${dates.length} ngày** • ⭐ Tổng điểm: **${formatInt(totalPoints)} điểm**`,
      ].join('\n')
    )
    .setFooter({ text: `Copy trực tiếp khung CSV bên dưới hoặc tải file về • EMS AI` })
    .setTimestamp();

  return { embed, attachment };
}

async function computeTimeCheckExcelOrder({
  roleId,
  argText = '',
  explicitDate = '',
}) {
  const [db, ondutyStore] = await Promise.all([
    readDbForRoleAsync(roleId, true),
    getOndutyStore(true, roleId),
  ]);

  const daysMap = ondutyStore?.days || {};
  const savedDates = Object.keys(daysMap).filter(
    (d) =>
      Array.isArray(daysMap[d]?.entries) &&
      daysMap[d].entries.some((e) => Number(e.seconds) > 0)
  );
  const sel = explicitDate
    ? { mode: 'day', fromDate: '', toDate: '', explicitDate }
    : extractRankDateSelection(argText);
  const { dates, label } = resolveRankingDates(savedDates, sel);

  if (dates.length === 0) {
    return { dates: [], label, rows: [], totalSecs: 0, activeCount: 0 };
  }

  const excelNames = Array.isArray(db?.excelFilter?.names) ? db.excelFilter.names : [];
  const profiles = ondutyStore?.profiles || {};
  const acc = new Map();

  const ensureRow = (hoTen) => {
    const clean = String(hoTen || '').trim();
    const k = stripAccents(clean);
    if (!k) return null;
    if (!acc.has(k)) {
      const prof = profiles[k] || {};
      acc.set(k, {
        hoTen: clean,
        maHieu: prof.maHieu || '',
        chucVu: prof.chucVu || '',
        totalSeconds: 0,
        activeDays: 0,
      });
    }
    return acc.get(k);
  };

  // Seed strictly in exact Excel STT order FIRST!
  for (const name of excelNames) ensureRow(name);

  for (const d of dates) {
    for (const e of daysMap[d]?.entries || []) {
      const cur = ensureRow(e?.hoTen);
      if (!cur) continue;
      if (!cur.maHieu && e.maHieu) cur.maHieu = String(e.maHieu).trim();
      if (!cur.chucVu && e.chucVu) cur.chucVu = String(e.chucVu).trim();
      const secs = Number(e?.seconds) || 0;
      cur.totalSeconds += secs;
      if (secs > 0) cur.activeDays += 1;
    }
  }

  const rows = Array.from(acc.values());
  const totalSecs = rows.reduce((s, r) => s + r.totalSeconds, 0);
  const activeCount = rows.filter((r) => r.totalSeconds > 0).length;
  return { dates, label, rows, totalSecs, activeCount };
}

function buildTimeCheckCsvAttachment({ roleName, dates, rows }) {
  const csvLines = [
    '\uFEFFSTT,MaHieu,HoTen,ChucVu,TimeOnline',
    ...rows.map(
      (r, i) =>
        `${i + 1},${escapeCsvCell(r.maHieu)},${escapeCsvCell(r.hoTen)},${escapeCsvCell(r.chucVu)},${escapeCsvCell(r.totalSeconds > 0 ? formatSecondsToHms(r.totalSeconds, false) : 'x')}`
    ),
  ];
  const fileName = `kiem-tra-time-${sanitizeFileSlug(roleName)}-${buildDateRangeFileSlug(dates)}.csv`;
  return {
    fileName,
    attachment: new AttachmentBuilder(Buffer.from(csvLines.join('\n'), 'utf-8'), {
      name: fileName,
    }),
  };
}

export async function buildTimeCheckEmbed({
  roleId,
  roleName,
  argText = '',
  explicitDate = '',
  includeCsv = false,
}) {
  const { dates, label, rows, totalSecs, activeCount } = await computeTimeCheckExcelOrder({
    roleId,
    argText,
    explicitDate,
  });

  if (dates.length === 0 || rows.length === 0) {
    return {
      embed: new EmbedBuilder()
        .setColor(0x0ea5e9)
        .setAuthor({ name: `KIỂM TRA TIME ONLINE • ${roleName.toUpperCase()}` })
        .setTitle(`⏱️ KIỂM TRA TIME ONLINE (THEO STT EXCEL) • ${label}`)
        .setDescription(
          `⚠️ Chưa có dữ liệu Time Online (Phút hôm nay) cho **${label}**.\nHãy quét video có cột **Phút hôm nay** bằng lệnh \`!quet\` hoặc trên Web trước nhé!`
        )
        .setTimestamp(),
      attachment: null,
    };
  }

  const lines = rows.map((r, i) => {
    const stt = `\`${String(i + 1).padStart(2, '0')}.\``;
    const meta = [r.maHieu, r.chucVu].filter(Boolean).join(' • ');
    const metaStr = meta ? ` *(${meta})*` : '';
    const timeText =
      r.totalSeconds > 0 ? `**${formatSecondsToHms(r.totalSeconds, false)}**` : '`x`';
    return `${stt} **${r.hoTen}**${metaStr} — ${timeText}`;
  });

  const csvOut = includeCsv ? buildTimeCheckCsvAttachment({ roleName, dates, rows }) : null;

  const embed = new EmbedBuilder()
    .setColor(0x0ea5e9)
    .setAuthor({ name: `KIỂM TRA TIME ONLINE (STT EXCEL) • ${roleName.toUpperCase()}` })
    .setTitle(`⏱️ KIỂM TRA TIME ONLINE • ${label}`)
    .setDescription(
      [
        `👥 Danh sách: **${rows.length} nhân sự** (${activeCount} có giờ) • ⏱️ Tổng: **${formatSecondsToHms(totalSecs, false)}**`,
        '',
        ...lines,
      ].join('\n').slice(0, 4050)
    )
    .setFooter({
      text: includeCsv
        ? `Đã đính kèm file CSV để copy • Hệ thống EMS AI • ${roleName}`
        : `Đúng thứ tự STT Excel • Gõ !csv (hoặc !csv 28/12-3/1) khi cần xuất CSV để copy`,
    })
    .setTimestamp();

  return { embed, attachment: csvOut?.attachment || null };
}

export async function buildTimeCsvExport({
  roleId,
  roleName,
  argText = '',
  explicitDate = '',
}) {
  const { dates, label, rows, totalSecs, activeCount } = await computeTimeCheckExcelOrder({
    roleId,
    argText,
    explicitDate,
  });

  if (dates.length === 0 || rows.length === 0) {
    return {
      embed: new EmbedBuilder()
        .setColor(0x0ea5e9)
        .setAuthor({ name: `XUẤT CSV TIME ONLINE • ${roleName.toUpperCase()}` })
        .setTitle(`📋 Không có dữ liệu để xuất CSV`)
        .setDescription(
          `⚠️ Chưa có dữ liệu Time Online nào cho **${label}**.\nThử lại với khoảng ngày khác (VD: \`!csv 28/12-3/1\` hoặc \`!csv 7ngay\`).`
        )
        .setTimestamp(),
      attachment: null,
    };
  }

  const { fileName, attachment } = buildTimeCheckCsvAttachment({ roleName, dates, rows });
  const embed = new EmbedBuilder()
    .setColor(0x0ea5e9)
    .setAuthor({ name: `XUẤT CSV TIME ONLINE (THEO STT EXCEL) • ${roleName.toUpperCase()}` })
    .setTitle(`📥 FILE CSV KIỂM TRA TIME • ${label}`)
    .setDescription(
      [
        `✅ File **\`${fileName}\`** — giữ nguyên **đúng thứ tự STT trong Excel** (${rows.length} nhân sự).`,
        `👥 Có giờ: **${activeCount}/${rows.length}** • 📅 **${dates.length} ngày** • ⏱️ Tổng: **${formatSecondsToHms(totalSecs, false)}**`,
      ].join('\n')
    )
    .setFooter({ text: `Copy trực tiếp khung CSV bên dưới hoặc tải file về • EMS AI` })
    .setTimestamp();

  return { embed, attachment };
}

async function computePointsRankingData({
  roleId,
  argText = '',
  explicitDate = '',
}) {
  const [db, ondutyStore] = await Promise.all([
    readDbForRoleAsync(roleId, true),
    getOndutyStore(true, roleId),
  ]);

  const savedDates = Object.keys(db.days || {}).filter(
    (d) => Array.isArray(db.days[d]?.staff) && db.days[d].staff.length > 0
  );
  const sel = explicitDate
    ? { mode: 'day', fromDate: '', toDate: '', explicitDate }
    : extractRankDateSelection(argText);
  const onlyDoctorIntern = /\b(?:bac\s*si|bs|thuc\s*tap|tt)\b/.test(stripAccents(argText));
  const { dates, label } = resolveRankingDates(savedDates, sel);

  if (dates.length === 0) {
    return { dates: [], label, rows: [], totalPoints: 0, onlyDoctorIntern };
  }

  const profiles = ondutyStore?.profiles || {};
  const acc = new Map();
  for (const d of dates) {
    const list = db.days[d]?.staff || [];
    for (const s of list) {
      const name = String(s?.hoTen || '').trim();
      if (!name) continue;
      const k = stripAccents(name);
      const prof = profiles[k] || {};
      const cur = acc.get(k) || {
        hoTen: name,
        maHieu: prof.maHieu || '',
        chucVu: prof.chucVu || '',
        diem: 0,
        caCuu: 0,
        caBang: 0,
        cuoc911: 0,
        vienPhi: 0,
        activeDays: 0,
      };
      const diem = Number(s.diem) || 0;
      const caCuu = Number(s.caCuu) || 0;
      const caBang = Number(s.caBang) || 0;
      cur.diem += diem;
      cur.caCuu += caCuu;
      cur.caBang += caBang;
      cur.cuoc911 += Number(s.cuoc911) || 0;
      cur.vienPhi += Number(s.vienPhi) || 0;
      if (diem > 0 || caCuu > 0 || caBang > 0) cur.activeDays += 1;
      acc.set(k, cur);
    }
  }

  let rows = Array.from(acc.values()).filter((r) => r.diem > 0 || r.caCuu > 0 || r.caBang > 0);
  if (onlyDoctorIntern) {
    rows = rows.filter((r) => isRankEligibleForTimeRanking(r.chucVu));
  }
  rows.sort((a, b) => b.diem - a.diem || b.caCuu - a.caCuu || b.vienPhi - a.vienPhi);
  const totalPoints = rows.reduce((s, r) => s + r.diem, 0);

  return { dates, label, rows, totalPoints, onlyDoctorIntern };
}

export async function buildPointsRankingEmbed({
  roleId,
  roleName,
  argText = '',
  explicitDate = '',
  includeExcel = false,
}) {
  const { dates, label, rows, totalPoints, onlyDoctorIntern } = await computePointsRankingData({
    roleId,
    argText,
    explicitDate,
  });

  if (dates.length === 0) {
    return {
      embed: new EmbedBuilder()
        .setColor(0xf59e0b)
        .setAuthor({ name: `KIỂM TRA ĐIỂM • ${roleName.toUpperCase()}` })
        .setTitle(`🏆 BẢNG XẾP HẠNG ĐIỂM • ${label}`)
        .setDescription(
          `⚠️ Chưa có dữ liệu Hiệu suất cho **${label}**.\nHãy quét video bằng lệnh \`!quet\` hoặc trên Web trước nhé!`
        )
        .setTimestamp(),
      attachment: null,
    };
  }

  const medals = ['🥇', '🥈', '🥉'];
  const lines = rows.slice(0, 35).map((r, i) => {
    const badge = i < 3 ? medals[i] : `**#${i + 1}**`;
    const meta = [r.maHieu, r.chucVu].filter(Boolean).join(' • ');
    const metaStr = meta ? ` (${meta})` : '';
    const daysHint = dates.length > 1 ? ` *(${r.activeDays} ngày)*` : '';
    return `${badge} **${r.hoTen}**${metaStr} — **${formatInt(r.diem)} điểm**${daysHint}`;
  });

  let attachment = null;
  if (includeExcel && rows.length > 0) {
    const csvLines = [
      '\uFEFFHang,MaHieu,HoTen,ChucVu,Diem',
      ...rows.map(
        (r, i) =>
          `${i + 1},${escapeCsvCell(r.maHieu)},${escapeCsvCell(r.hoTen)},${escapeCsvCell(r.chucVu)},${Math.round(r.diem)}`
      ),
    ];
    const fileName = `bxh-diem-${sanitizeFileSlug(roleName)}-${buildDateRangeFileSlug(dates)}.csv`;
    attachment = new AttachmentBuilder(Buffer.from(csvLines.join('\n'), 'utf-8'), {
      name: fileName,
    });
  }

  const embed = new EmbedBuilder()
    .setColor(0xf59e0b)
    .setAuthor({ name: `BẢNG XẾP HẠNG ĐIỂM • ${roleName.toUpperCase()}` })
    .setTitle(`🏆 BẢNG XẾP HẠNG ĐIỂM • ${label}`)
    .setDescription(
      [
        `👥 Có điểm: **${rows.length} nhân sự** • ⭐ Tổng điểm: **${formatInt(totalPoints)} điểm**${onlyDoctorIntern ? ' *(Chỉ Bác Sĩ & Thực Tập)*' : ''}`,
        '',
        ...(lines.length ? lines : ['*(Chưa có nhân sự nào có điểm trong khoảng thời gian này)*']),
      ].join('\n')
    )
    .setFooter({
      text: includeExcel
        ? `Đã đính kèm file CSV • Hệ thống EMS AI • ${roleName}`
        : `Hệ thống EMS AI • ${roleName} • Gõ !diem xem theo STT Excel • !csv xuất file copy`,
    })
    .setTimestamp();

  return { embed, attachment };
}

export async function buildPointsExcelExport({
  roleId,
  roleName,
  argText = '',
  explicitDate = '',
}) {
  const { dates, label, rows, totalPoints, onlyDoctorIntern } = await computePointsRankingData({
    roleId,
    argText,
    explicitDate,
  });

  if (dates.length === 0 || rows.length === 0) {
    return {
      embed: new EmbedBuilder()
        .setColor(0xf59e0b)
        .setAuthor({ name: `XUẤT EXCEL ĐIỂM • ${roleName.toUpperCase()}` })
        .setTitle(`📊 Không có dữ liệu để xuất Excel`)
        .setDescription(
          `⚠️ Chưa có dữ liệu điểm nào cho **${label}**.\nThử lại với khoảng ngày khác (VD: \`!excel 28/12-3/1\` hoặc \`!excel 7ngay\`).`
        )
        .setTimestamp(),
      attachment: null,
    };
  }

  const totalCuu = rows.reduce((s, r) => s + r.caCuu, 0);
  const totalBang = rows.reduce((s, r) => s + r.caBang, 0);
  const total911 = rows.reduce((s, r) => s + r.cuoc911, 0);
  const totalVp = rows.reduce((s, r) => s + r.vienPhi, 0);

  const aoa = [
    [`BẢNG XẾP HẠNG ĐIỂM EMS • ${roleName.toUpperCase()}`],
    [`Phạm vi: ${label} (${dates.length} ngày có dữ liệu) • Tổng: ${rows.length} nhân sự`],
    [],
    ['Hạng', 'Mã hiệu', 'Họ và tên', 'Chức vụ', 'Tổng điểm', 'Ca cứu', 'Băng gạc', 'Cuộc gọi 911', 'Viện phí ($)', 'Số ngày'],
    ...rows.map((r, i) => [
      i + 1,
      r.maHieu || '',
      r.hoTen,
      r.chucVu || '',
      r.diem,
      r.caCuu,
      r.caBang,
      r.cuoc911,
      r.vienPhi,
      r.activeDays,
    ]),
    [],
    ['', '', 'TỔNG CỘNG', `${rows.length} nhân sự`, totalPoints, totalCuu, totalBang, total911, totalVp, dates.length],
  ];

  const buf = buildStyledXlsxBuffer('BXH Diem', aoa, [8, 13, 24, 15, 13, 11, 11, 14, 16, 10]);
  const fileName = `BXH-Diem-${sanitizeFileSlug(roleName)}-${buildDateRangeFileSlug(dates)}.xlsx`;
  const attachment = new AttachmentBuilder(buf, { name: fileName });

  const top3 = rows.slice(0, 3);
  const medals = ['🥇', '🥈', '🥉'];
  const embed = new EmbedBuilder()
    .setColor(0xf59e0b)
    .setAuthor({ name: `XUẤT EXCEL ĐIỂM • ${roleName.toUpperCase()}` })
    .setTitle(`📥 FILE EXCEL BXH ĐIỂM • ${label}`)
    .setDescription(
      [
        `✅ Đã tạo file **\`${fileName}\`** chuẩn Excel (.xlsx)`,
        `👥 Nhân sự: **${rows.length}** • 📅 **${dates.length} ngày** • ⭐ Tổng điểm: **${formatInt(totalPoints)} điểm**${onlyDoctorIntern ? ' *(Chỉ Bác Sĩ & Thực Tập)*' : ''}`,
        ...(top3.length
          ? [
              '',
              '**Top 3 dẫn đầu:**',
              ...top3.map((r, i) => `${medals[i]} **${r.hoTen}** — **${formatInt(r.diem)} điểm**`),
            ]
          : []),
      ].join('\n')
    )
    .setFooter({ text: `Tải file .xlsx đính kèm bên dưới • Hệ thống EMS AI` })
    .setTimestamp();

  return { embed, attachment };
}

async function computeTimeOnlineRankingData({
  roleId,
  argText = '',
  explicitDate = '',
}) {
  const ondutyStore = await getOndutyStore(true, roleId);
  const daysMap = ondutyStore?.days || {};
  const savedDates = Object.keys(daysMap).filter(
    (d) =>
      Array.isArray(daysMap[d]?.entries) &&
      daysMap[d].entries.some((e) => Number(e.seconds) > 0)
  );
  const sel = explicitDate
    ? { mode: 'day', fromDate: '', toDate: '', explicitDate }
    : extractRankDateSelection(argText);
  const { dates, label } = resolveRankingDates(savedDates, sel);

  if (dates.length === 0) {
    return { dates: [], label, rows: [], totalSecs: 0 };
  }

  const acc = new Map();
  for (const d of dates) {
    for (const e of daysMap[d]?.entries || []) {
      const name = String(e?.hoTen || '').trim();
      if (!name) continue;
      const k = stripAccents(name);
      const chucVu = String(e?.chucVu || ondutyStore.profiles?.[k]?.chucVu || '').trim();
      // STRICT WEB RULE: ONLY rank Bác Sĩ & Thực Tập!
      if (!isRankEligibleForTimeRanking(chucVu)) {
        continue;
      }
      const cur = acc.get(k) || {
        hoTen: name,
        maHieu: String(e?.maHieu || ondutyStore.profiles?.[k]?.maHieu || '').trim(),
        chucVu,
        totalSeconds: 0,
        activeDays: 0,
      };
      const secs = Number(e?.seconds) || 0;
      cur.totalSeconds += secs;
      if (secs > 0) cur.activeDays += 1;
      acc.set(k, cur);
    }
  }

  const rows = Array.from(acc.values())
    .filter((r) => r.totalSeconds > 0)
    .sort((a, b) => b.totalSeconds - a.totalSeconds);
  const totalSecs = rows.reduce((s, r) => s + r.totalSeconds, 0);

  return { dates, label, rows, totalSecs };
}

export async function buildTimeOnlineRankingEmbed({
  roleId,
  roleName,
  argText = '',
  explicitDate = '',
  includeExcel = false,
}) {
  const { dates, label, rows, totalSecs } = await computeTimeOnlineRankingData({
    roleId,
    argText,
    explicitDate,
  });

  if (dates.length === 0) {
    return {
      embed: new EmbedBuilder()
        .setColor(0x0ea5e9)
        .setAuthor({ name: `KIỂM TRA TIME ONLINE • ${roleName.toUpperCase()}` })
        .setTitle(`⏱️ BẢNG XẾP HẠNG TIME ONLINE • ${label}`)
        .setDescription(
          `⚠️ Chưa có dữ liệu Time Online (Phút hôm nay) cho **${label}**.\nHãy quét video có cột **Phút hôm nay** bằng lệnh \`!quet\` hoặc trên Web trước nhé!`
        )
        .setTimestamp(),
      attachment: null,
    };
  }

  const medals = ['🥇', '🥈', '🥉'];
  const lines = rows.slice(0, 35).map((r, i) => {
    const badge = i < 3 ? medals[i] : `**#${i + 1}**`;
    const meta = [r.maHieu, r.chucVu].filter(Boolean).join(' • ');
    const metaStr = meta ? ` (${meta})` : '';
    const daysHint = dates.length > 1 ? ` *(${r.activeDays} ngày)*` : '';
    return `${badge} **${r.hoTen}**${metaStr} — **${formatSecondsToHms(r.totalSeconds, false)}**${daysHint}`;
  });

  let attachment = null;
  if (includeExcel && rows.length > 0) {
    const csvLines = [
      '\uFEFFHang,MaHieu,HoTen,ChucVu,TimeOnline',
      ...rows.map(
        (r, i) =>
          `${i + 1},${escapeCsvCell(r.maHieu)},${escapeCsvCell(r.hoTen)},${escapeCsvCell(r.chucVu)},${escapeCsvCell(formatSecondsToHms(r.totalSeconds, false))}`
      ),
    ];
    const fileName = `bxh-time-${sanitizeFileSlug(roleName)}-${buildDateRangeFileSlug(dates)}.csv`;
    attachment = new AttachmentBuilder(Buffer.from(csvLines.join('\n'), 'utf-8'), {
      name: fileName,
    });
  }

  const embed = new EmbedBuilder()
    .setColor(0x0ea5e9)
    .setAuthor({ name: `BẢNG XẾP HẠNG TIME ONLINE • ${roleName.toUpperCase()}` })
    .setTitle(`⏱️ BẢNG XẾP HẠNG TIME ONLINE • ${label}`)
    .setDescription(
      [
        `👥 Có giờ onduty: **${rows.length} nhân sự** • ⏱️ Tổng: **${formatSecondsToHms(totalSecs, false)}** *(Chỉ Bác Sĩ & Thực Tập)*`,
        '',
        ...(lines.length ? lines : ['*(Chưa có Bác Sĩ / Thực Tập nào ghi nhận giờ online)*']),
      ].join('\n')
    )
    .setFooter({
      text: includeExcel
        ? `Đã đính kèm file CSV • Hệ thống EMS AI • ${roleName}`
        : `Hệ thống EMS AI • ${roleName} • Gõ !time xem theo STT Excel • !csv xuất file copy`,
    })
    .setTimestamp();

  return { embed, attachment };
}

export async function buildTimeOnlineExcelExport({
  roleId,
  roleName,
  argText = '',
  explicitDate = '',
}) {
  const { dates, label, rows, totalSecs } = await computeTimeOnlineRankingData({
    roleId,
    argText,
    explicitDate,
  });

  if (dates.length === 0 || rows.length === 0) {
    return {
      embed: new EmbedBuilder()
        .setColor(0x0ea5e9)
        .setAuthor({ name: `XUẤT EXCEL TIME ONLINE • ${roleName.toUpperCase()}` })
        .setTitle(`📊 Không có dữ liệu để xuất Excel`)
        .setDescription(
          `⚠️ Chưa có dữ liệu Time Online nào cho **${label}**.\nThử lại với khoảng ngày khác (VD: \`!excel 28/12-3/1\` hoặc \`!excel 7ngay\`).`
        )
        .setTimestamp(),
      attachment: null,
    };
  }

  const aoa = [
    [`BẢNG XẾP HẠNG TIME ONLINE (GIỜ ONDUTY) • ${roleName.toUpperCase()}`],
    [`Phạm vi: ${label} (${dates.length} ngày có dữ liệu) • Chỉ tính Bác Sĩ & Thực Tập`],
    [],
    ['Hạng', 'Mã hiệu', 'Họ và tên', 'Chức vụ', 'Tổng giờ (HH:MM:SS)', 'Tổng phút', 'Số ngày online'],
    ...rows.map((r, i) => [
      i + 1,
      r.maHieu || '',
      r.hoTen,
      r.chucVu || '',
      formatSecondsToHms(r.totalSeconds, false),
      Math.round(r.totalSeconds / 60),
      r.activeDays,
    ]),
    [],
    ['', '', 'TỔNG CỘNG', `${rows.length} nhân sự`, formatSecondsToHms(totalSecs, false), Math.round(totalSecs / 60), dates.length],
  ];

  const buf = buildStyledXlsxBuffer('BXH Time Online', aoa, [8, 13, 24, 15, 22, 13, 16]);
  const fileName = `BXH-Time-Online-${sanitizeFileSlug(roleName)}-${buildDateRangeFileSlug(dates)}.xlsx`;
  const attachment = new AttachmentBuilder(buf, { name: fileName });

  const top3 = rows.slice(0, 3);
  const medals = ['🥇', '🥈', '🥉'];
  const embed = new EmbedBuilder()
    .setColor(0x0ea5e9)
    .setAuthor({ name: `XUẤT EXCEL TIME ONLINE • ${roleName.toUpperCase()}` })
    .setTitle(`📥 FILE EXCEL BXH TIME ONLINE • ${label}`)
    .setDescription(
      [
        `✅ Đã tạo file **\`${fileName}\`** chuẩn Excel (.xlsx)`,
        `👥 Bác Sĩ & Thực Tập: **${rows.length} nhân sự** • 📅 **${dates.length} ngày** • ⏱️ Tổng: **${formatSecondsToHms(totalSecs, false)}**`,
        ...(top3.length
          ? [
              '',
              '**Top 3 dẫn đầu:**',
              ...top3.map(
                (r, i) => `${medals[i]} **${r.hoTen}** — **${formatSecondsToHms(r.totalSeconds, false)}**`
              ),
            ]
          : []),
      ].join('\n')
    )
    .setFooter({ text: `Tải file .xlsx đính kèm bên dưới • Hệ thống EMS AI` })
    .setTimestamp();

  return { embed, attachment };
}

export function buildTimeChannelHelpEmbed({ roleName }) {
  return new EmbedBuilder()
    .setColor(0x0ea5e9)
    .setAuthor({ name: `KÊNH KIỂM TRA TIME ONLINE • ${roleName.toUpperCase()}` })
    .setTitle('⏱️ HƯỚNG DẪN LỆNH KIỂM TRA TIME ONLINE')
    .setDescription(
      [
        '**1. Kiểm tra Time theo đúng STT Excel** *(không xếp top, không tự xuất file)*:',
        '• **`!time`** — Xem ngày mới nhất',
        '• **`!time 31/12`** — Xem đúng 1 ngày',
        '• **`!time 28/12-3/1`** hoặc **`!time từ 25/12 đến 01/01`** — Cộng dồn theo khoảng ngày',
        '• **`!time 7ngay`** • **`!time 30ngay`** • **`!time tatca`**',
        '',
        '**2. Xuất file CSV để copy (đúng STT Excel)** *(chỉ xuất khi gõ lệnh)*:',
        '• **`!csv`** *(hoặc `!excel`)* — Xuất CSV ngày mới nhất',
        '• **`!csv 28/12-3/1`** • **`!csv 7ngay`** • **`!csv tatca`**',
        '',
        '**3. Xem BXH Top cao → thấp** *(chỉ Bác Sĩ & Thực Tập)*:',
        '• **`!bxhtime`** • **`!bxhtime 28/12-3/1`** • **`!bxhtime 7ngay`**',
      ].join('\n')
    )
    .setFooter({ text: `Hệ thống Quản lý EMS AI • ${roleName}` })
    .setTimestamp();
}

export function buildPointsChannelHelpEmbed({ roleName }) {
  return new EmbedBuilder()
    .setColor(0xf59e0b)
    .setAuthor({ name: `KÊNH KIỂM TRA ĐIỂM • ${roleName.toUpperCase()}` })
    .setTitle('📋 HƯỚNG DẪN LỆNH KIỂM TRA ĐIỂM')
    .setDescription(
      [
        '**1. Kiểm tra Điểm theo đúng STT Excel** *(không xếp top, không tự xuất file)*:',
        '• **`!diem`** — Xem ngày mới nhất',
        '• **`!diem 31/12`** — Xem đúng 1 ngày',
        '• **`!diem 28/12-3/1`** hoặc **`!diem từ 25/12 đến 01/01`** — Cộng dồn theo khoảng ngày',
        '• **`!diem 7ngay`** • **`!diem 30ngay`** • **`!diem tatca`**',
        '',
        '**2. Xuất file CSV để copy (đúng STT Excel)** *(chỉ xuất khi gõ lệnh)*:',
        '• **`!csv`** *(hoặc `!excel`)* — Xuất CSV ngày mới nhất',
        '• **`!csv 28/12-3/1`** • **`!csv 7ngay`** • **`!csv tatca`**',
        '',
        '**3. Xem BXH Top cao → thấp**:',
        '• **`!bxhdiem`** • **`!bxhdiem 28/12-3/1`** • **`!bxhdiem 7ngay`**',
      ].join('\n')
    )
    .setFooter({ text: `Hệ thống Quản lý EMS AI • ${roleName}` })
    .setTimestamp();
}

export function buildRankQuickMenuPayload({ roleId, roleName }) {
  const embed = new EmbedBuilder()
    .setColor(0x6366f1)
    .setAuthor({ name: `TRUNG TÂM XẾP HẠNG EMS • ${roleName.toUpperCase()}` })
    .setTitle('🏆 TRA CỨU BXH ĐIỂM & BXH TIME ONLINE')
    .setDescription(
      [
        'Bấm nhanh các nút bên dưới hoặc gõ lệnh trực tiếp trong kênh này:',
        '• **`!bxhdiem`** • **`!bxhdiem 7ngay`** • **`!bxhdiem 25/12-31/12`** • **`!bxhdiem từ 25/12 đến 01/01`**',
        '• **`!bxhtime`** • **`!bxhtime 7ngay`** • **`!bxhtime 25/12-31/12`** • **`!bxhtime từ 25/12 đến 01/01`** *(Chỉ tính Bác Sĩ & Thực Tập)*',
      ].join('\n')
    )
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`edp_rk|${roleId}|pts|latest`)
      .setLabel('BXH Điểm (Mới nhất)')
      .setEmoji('🏆')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`edp_rk|${roleId}|pts|7d`)
      .setLabel('BXH Điểm (7 ngày)')
      .setEmoji('📈')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`edp_rk|${roleId}|time|latest`)
      .setLabel('BXH Time (Mới nhất)')
      .setEmoji('⏱️')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`edp_rk|${roleId}|time|7d`)
      .setLabel('BXH Time (7 ngày)')
      .setEmoji('🔥')
      .setStyle(ButtonStyle.Secondary)
  );

  return { embeds: [embed], components: [row] };
}

/**
 * Full Comprehensive Report (!tong / !tongket / !full / !baocao) for #log-ai (and BXH channel).
 * Supports single day, custom date range (e.g. "28/12-3/1", "từ 25/12 đến 01/01"), 7ngay, 30ngay, tatca!
 * Combines Hiệu suất (Ca cứu, Băng gạc, Viện phí, 911, Điểm) + Time Online (H:MM:00) in exact Excel STT order!
 */
export async function buildFullSummaryReport({ roleId, roleName, argText = '' }) {
  const [db, ondutyStore] = await Promise.all([
    readDbForRoleAsync(roleId, true),
    getOndutyStore(true, roleId),
  ]);

  const perfDates = Object.keys(db.days || {}).filter(
    (d) => Array.isArray(db.days[d]?.staff) && db.days[d].staff.length > 0
  );
  const timeDates = Object.keys(ondutyStore?.days || {}).filter(
    (d) => Array.isArray(ondutyStore.days[d]?.entries) && ondutyStore.days[d].entries.length > 0
  );
  const allSavedDates = Array.from(new Set([...perfDates, ...timeDates])).sort().reverse();

  const sel = extractRankDateSelection(argText);
  const { dates, label } = resolveRankingDates(allSavedDates, sel);
  const wantExcelFile = /\b(?:excel|csv|file)\b/i.test(stripAccents(argText));

  if (dates.length === 0) {
    return {
      embeds: [
        new EmbedBuilder()
          .setColor(0xf59e0b)
          .setTitle(`📊 BÁO CÁO TỔNG HỢP FULL • ${roleName}`)
          .setDescription(
            `⚠️ Chưa có dữ liệu nào cho **${label}**.\nHãy quét video bằng lệnh \`!quet\` hoặc gõ \`!tong tatca\` để xem toàn bộ các ngày đã lưu!`
          )
          .setTimestamp(),
      ],
      files: [],
      components: [],
    };
  }

  const excelNames = Array.isArray(db?.excelFilter?.names) ? db.excelFilter.names : [];
  const profiles = ondutyStore?.profiles || {};
  const acc = new Map();

  const ensurePerson = (hoTen) => {
    const clean = String(hoTen || '').trim();
    const k = stripAccents(clean);
    if (!k) return null;
    if (!acc.has(k)) {
      const prof = profiles[k] || {};
      acc.set(k, {
        hoTen: clean,
        maHieu: prof.maHieu || '',
        chucVu: prof.chucVu || '',
        gioCoLuong: 0,
        caCuu: 0,
        caBang: 0,
        vienPhi: 0,
        cuoc911: 0,
        diem: 0,
        totalSeconds: 0,
        activeDays: 0,
      });
    }
    return acc.get(k);
  };

  // Seed in exact Excel STT order first!
  for (const name of excelNames) ensurePerson(name);

  // Aggregate Hiệu suất across selected dates
  for (const d of dates) {
    for (const s of db.days?.[d]?.staff || []) {
      const p = ensurePerson(s?.hoTen);
      if (!p) continue;
      const cuu = Number(s.caCuu) || 0;
      const bang = Number(s.caBang) || 0;
      const diem = Number(s.diem) || 0;
      p.gioCoLuong += Number(s.gioCoLuong) || 0;
      p.caCuu += cuu;
      p.caBang += bang;
      p.vienPhi += Number(s.vienPhi) || 0;
      p.cuoc911 += Number(s.cuoc911) || 0;
      p.diem += diem;
      if (cuu > 0 || bang > 0 || diem > 0) p.activeDays += 1;
    }
  }

  // Aggregate Time Online across selected dates
  for (const d of dates) {
    for (const e of ondutyStore?.days?.[d]?.entries || []) {
      const p = ensurePerson(e?.hoTen);
      if (!p) continue;
      if (!p.maHieu && e.maHieu) p.maHieu = String(e.maHieu).trim();
      if (!p.chucVu && e.chucVu) p.chucVu = String(e.chucVu).trim();
      p.totalSeconds += Number(e.seconds) || 0;
    }
  }

  const orderedList = Array.from(acc.values());
  const totalCuu = orderedList.reduce((s, r) => s + r.caCuu, 0);
  const totalBang = orderedList.reduce((s, r) => s + r.caBang, 0);
  const totalVp = orderedList.reduce((s, r) => s + r.vienPhi, 0);
  const total911 = orderedList.reduce((s, r) => s + r.cuoc911, 0);
  const totalDiem = orderedList.reduce((s, r) => s + r.diem, 0);
  const totalSecs = orderedList.reduce((s, r) => s + r.totalSeconds, 0);

  const top3 = [...orderedList]
    .filter((r) => r.diem > 0)
    .sort((a, b) => b.diem - a.diem)
    .slice(0, 3);
  const medals = ['🥇', '🥈', '🥉'];

  const headerLines = [
    `📅 Phạm vi: **${label}** (${dates.length} ngày có dữ liệu) • **${orderedList.length} nhân sự**`,
    `🚑 Cứu: **${formatInt(totalCuu)}** • 🩹 Băng: **${formatInt(totalBang)}** • 💰 Viện phí: **${formatMoney(totalVp)}**`,
    `📞 911: **${formatInt(total911)}** • ⭐ Tổng điểm: **${formatInt(totalDiem)}** • ⏱️ Tổng Time: **${formatSecondsToHms(totalSecs, false)}**`,
    ...(top3.length
      ? [
          '',
          '**🏆 Top 3 xuất sắc:**',
          ...top3.map((r, i) => `${medals[i]} **${r.hoTen}** — **${formatInt(r.diem)} điểm**`),
        ]
      : []),
    '',
    '**📋 Chi tiết FULL toàn bộ danh sách:**',
  ];

  const rowLines = orderedList.map((r, idx) => {
    const timeStr = r.totalSeconds > 0 ? formatSecondsToHms(r.totalSeconds, false) : 'x';
    return `\`${String(idx + 1).padStart(2, '0')}.\` **${r.hoTen}** — Cứu **${formatInt(r.caCuu)}** | Băng **${formatInt(r.caBang)}** | ${formatMoney(r.vienPhi)} | 911: ${formatInt(r.cuoc911)} | **${formatInt(r.diem)}đ** | ⏱️ ${timeStr}`;
  });

  // Safely split into 1 or 2 embeds if character length approaches Discord's 4096-char limit
  const embeds = [];
  let currentChunk = [...headerLines];
  let currentLen = currentChunk.join('\n').length;

  for (const line of rowLines) {
    if (currentLen + line.length + 2 > 3850 && currentChunk.length > 0) {
      embeds.push(
        new EmbedBuilder()
          .setColor(0x10b981)
          .setAuthor(
            embeds.length === 0 ? { name: `EMS AI • ${roleName.toUpperCase()}` } : null
          )
          .setTitle(
            embeds.length === 0
              ? `📊 BÁO CÁO TỔNG HỢP FULL • ${label}`
              : `📊 Chi tiết tiếp theo (${roleName})`
          )
          .setDescription(currentChunk.join('\n'))
      );
      currentChunk = [line];
      currentLen = line.length;
    } else {
      currentChunk.push(line);
      currentLen += line.length + 1;
    }
  }

  if (currentChunk.length > 0) {
    const finalEmbed = new EmbedBuilder()
      .setColor(0x10b981)
      .setTitle(
        embeds.length === 0
          ? `📊 BÁO CÁO TỔNG HỢP FULL • ${label}`
          : `📊 Chi tiết tiếp theo (${roleName})`
      )
      .setDescription(currentChunk.join('\n'))
      .setFooter({
        text: `Hệ thống Quản lý EMS AI • ${roleName} • VD: !tong 28/12-3/1 • !tong 7ngay • !tong tatca`,
      })
      .setTimestamp();
    if (embeds.length === 0) {
      finalEmbed.setAuthor({ name: `EMS AI • ${roleName.toUpperCase()}` });
    }
    embeds.push(finalEmbed);
  }

  const files = [];
  if (wantExcelFile && orderedList.length > 0) {
    const csvLines = [
      '\uFEFFSTT,MaHieu,HoTen,ChucVu,CaCuu,BangGac,VienPhi,Cuoc911,Diem,TimeOnline,SoNgay',
      ...orderedList.map(
        (r, i) =>
          `${i + 1},${escapeCsvCell(r.maHieu)},${escapeCsvCell(r.hoTen)},${escapeCsvCell(r.chucVu)},${r.caCuu},${r.caBang},${r.vienPhi},${r.cuoc911},${r.diem},${escapeCsvCell(r.totalSeconds > 0 ? formatSecondsToHms(r.totalSeconds, false) : 'x')},${r.activeDays}`
      ),
    ];
    files.push(
      new AttachmentBuilder(Buffer.from(csvLines.join('\n'), 'utf-8'), {
        name: `tong-hop-ems-${sanitizeFileSlug(roleName)}-${buildDateRangeFileSlug(dates)}.csv`,
      })
    );
  }

  const rangeBtnToken =
    sel.mode === 'day' && sel.explicitDate
      ? sel.explicitDate
      : sel.mode === '7d' || sel.mode === '30d' || sel.mode === 'all'
        ? sel.mode
        : 'latest';
  const components =
    sel.mode !== 'custom'
      ? [
          new ActionRowBuilder().addComponents(
            new ButtonBuilder()
              .setCustomId(`edp_rk|${roleId}|pts|${rangeBtnToken}`)
              .setLabel('Xem BXH Điểm')
              .setEmoji('🏆')
              .setStyle(ButtonStyle.Primary),
            new ButtonBuilder()
              .setCustomId(`edp_rk|${roleId}|time|${rangeBtnToken}`)
              .setLabel('Xem BXH Time')
              .setEmoji('⏱️')
              .setStyle(ButtonStyle.Success)
          ),
        ]
      : [];

  return { embeds, files, components };
}

// ============================================================================
// 3. DISCORD !quet VIDEO / IMAGE AI SCANNER (Kênh Gửi -> Kênh Trả Kết Quả + Auto-Save Web!)
// ============================================================================
function extractExternalMediaUrl(text = '') {
  const clean = String(text || '');
  // Google Drive share URL: https://drive.google.com/file/d/<ID>/view...
  const driveMatch = clean.match(/https?:\/\/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]{10,})/i);
  if (driveMatch) {
    return {
      url: `https://drive.google.com/uc?export=download&confirm=t&id=${driveMatch[1]}`,
      fileName: `gdrive-${driveMatch[1].slice(0, 8)}.mp4`,
      isVideo: true,
    };
  }
  const driveOpenMatch = clean.match(/https?:\/\/drive\.google\.com\/open\?id=([a-zA-Z0-9_-]{10,})/i);
  if (driveOpenMatch) {
    return {
      url: `https://drive.google.com/uc?export=download&confirm=t&id=${driveOpenMatch[1]}`,
      fileName: `gdrive-${driveOpenMatch[1].slice(0, 8)}.mp4`,
      isVideo: true,
    };
  }
  // Direct MP4/WebM/MOV/Image link
  const directMatch = clean.match(/https?:\/\/\S+\.(mp4|mov|webm|mkv|png|jpe?g|webp)(?:\?\S*)?/i);
  if (directMatch) {
    const ext = directMatch[1].toLowerCase();
    const isVideo = ['mp4', 'mov', 'webm', 'mkv'].includes(ext);
    return {
      url: directMatch[0],
      fileName: `link-media.${ext}`,
      isVideo,
    };
  }
  return null;
}

async function downloadUrlToTempFile(url, extHint = '.mp4', maxBytes = 250 * 1024 * 1024) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`Không tải được tệp media từ liên kết (HTTP ${res.status}).`);
  }
  const ct = String(res.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('text/html')) {
    throw new Error(
      'Link Google Drive chưa mở quyền "Bất kỳ ai có đường liên kết đều xem được" hoặc tệp quá lớn cần xác nhận tải. Hãy bật chia sẻ công khai hoặc gửi trực tiếp file MP4!'
    );
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length === 0) throw new Error('Tệp tải về bị rỗng (0 byte).');
  if (buf.length > maxBytes) {
    throw new Error(`Tệp vượt quá giới hạn ${Math.round(maxBytes / (1024 * 1024))} MB.`);
  }
  const tmpPath = path.join(os.tmpdir(), `ems-dc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}${extHint}`);
  fs.writeFileSync(tmpPath, buf);
  return { tmpPath, sizeBytes: buf.length, contentType: ct || 'video/mp4' };
}

async function persistDiscordScanToRole({
  roleId,
  roleName,
  dateKey,
  fileName,
  mediaType,
  result,
  actorLabel,
  actorDiscordId,
}) {
  const db = await readDbForRoleAsync(roleId, true);
  const incomingStaff = Array.isArray(result?.staff) ? result.staff : [];
  if (incomingStaff.length === 0) {
    return { saved: false, ondutySynced: false, ondutyCount: 0, dayBucket: null };
  }

  const now = new Date().toISOString();
  const dayBucket = ensureDay(db, dateKey);
  const hasRealPerfRows = incomingStaff.some(
    (s) =>
      (Number(s.caCuu) || 0) > 0 ||
      (Number(s.caBang) || 0) > 0 ||
      (Number(s.vienPhi) || 0) > 0 ||
      (Number(s.cuoc911) || 0) > 0 ||
      (Number(s.diem) || 0) > 0
  );
  const isOndutyOnlyScan = result.screenTab === 'salary_duty' && !hasRealPerfRows;

  if (!isOndutyOnlyScan) {
    if (result.overview) {
      const ov = result.overview;
      dayBucket.overview = {
        caCuu: ov.caCuu !== null && ov.caCuu !== undefined ? Number(ov.caCuu) : dayBucket.overview.caCuu,
        caBang: ov.caBang !== null && ov.caBang !== undefined ? Number(ov.caBang) : dayBucket.overview.caBang,
        vienPhi: ov.vienPhi !== null && ov.vienPhi !== undefined ? Number(ov.vienPhi) : dayBucket.overview.vienPhi,
        gioTruc: ov.gioTruc !== null && ov.gioTruc !== undefined ? Number(ov.gioTruc) : dayBucket.overview.gioTruc,
      };
    }

    const prevMap = new Map((dayBucket.staff || []).map((s) => [normalizeName(s.hoTen), s]));
    const nextStaff = incomingStaff.map((s) => {
      const cleanName = String(s.hoTen || '').trim();
      const prev = prevMap.get(normalizeName(cleanName));
      const nextPhut =
        s.phutHomNay !== undefined && s.phutHomNay !== null && Number(s.phutHomNay) >= 0
          ? Math.round(Number(s.phutHomNay))
          : prev?.phutHomNay ?? null;
      return {
        id: prev?.id || makeId('staff'),
        hoTen: cleanName,
        gioCoLuong: Number(s.gioCoLuong) || 0,
        phutHomNay: nextPhut,
        gioOnduty:
          nextPhut !== null
            ? formatSecondsToHms(nextPhut * 60, nextPhut === 0)
            : String(s.gioOnduty || prev?.gioOnduty || '').trim(),
        caCuu: Number(s.caCuu) || 0,
        caBang: Number(s.caBang) || 0,
        vienPhi: Number(s.vienPhi) || 0,
        cuoc911: Number(s.cuoc911) || 0,
        diem: Number(s.diem) || 0,
        ghiChu: String(s.ghiChu || ''),
        nguon: `Discord AI (${fileName})`,
        updatedAt: now,
      };
    });
    nextStaff.sort((a, b) => b.diem - a.diem || b.caCuu - a.caCuu);
    dayBucket.staff = nextStaff;
  }

  const scanEntry = {
    id: makeId('scan'),
    createdAt: now,
    recordDate: dateKey,
    mediaType,
    fileName,
    saveMode: 'replace',
    modelUsed: result.modelUsed || 'Gemini Vision (Discord)',
    summary: result.summary || `Quét từ Discord ngày ${formatDateVn(dateKey)}`,
    detailedDescription: result.detailedDescription || '',
    detectedItems: result.detectedItems || [],
    overview: {
      caCuu: dayBucket.overview?.caCuu ?? null,
      caBang: dayBucket.overview?.caBang ?? null,
      vienPhi: dayBucket.overview?.vienPhi ?? null,
      gioTruc: dayBucket.overview?.gioTruc ?? null,
    },
    staffSnapshot: incomingStaff.map((s) => ({
      hoTen: String(s.hoTen || '').trim(),
      gioCoLuong: Number(s.gioCoLuong) || 0,
      phutHomNay:
        s.phutHomNay !== undefined && s.phutHomNay !== null && Number(s.phutHomNay) >= 0
          ? Math.round(Number(s.phutHomNay))
          : null,
      gioOnduty: String(s.gioOnduty || '').trim(),
      caCuu: Number(s.caCuu) || 0,
      caBang: Number(s.caBang) || 0,
      vienPhi: Number(s.vienPhi) || 0,
      cuoc911: Number(s.cuoc911) || 0,
      diem: Number(s.diem) || 0,
      ghiChu: String(s.ghiChu || ''),
    })),
    extractedCount: incomingStaff.length,
  };

  db.scanHistory = [scanEntry, ...(db.scanHistory || [])].slice(0, 100);
  db.organization = {
    ...(db.organization || {}),
    lastUpdated: now,
  };

  if (roleId === DEFAULT_ROLE_ID) {
    writeDb(db);
    await Promise.all([
      syncDayToSupabase(dayBucket),
      insertScanToSupabase(scanEntry),
      syncSettingToSupabase('organization', db.organization),
    ]).catch(() => {});
  } else {
    await saveRoleDbToCloudAsync(roleId, db).catch(() => {});
  }

  const ondutyRes = await syncOndutyFromStaffList({
    roleId,
    dateKey,
    staffList: isOndutyOnlyScan ? incomingStaff : dayBucket.staff,
    excelNames: db.excelFilter?.names || [],
    actorLabel,
  }).catch(() => ({ synced: false, count: 0 }));

  logAuditEvent({
    category: 'data',
    severity: 'info',
    actorName: actorLabel,
    actorType: 'discord_bot',
    actorCode: actorDiscordId,
    roleId,
    roleName,
    action: `Discord !quet AI ngày ${formatDateVn(dateKey)}`,
    details: `${incomingStaff.length} nhân sự${ondutyRes?.synced ? ` • Tự tính Time Online (${ondutyRes.count} người)` : ''} • Tệp: ${fileName}`,
  });

  return {
    saved: true,
    ondutySynced: Boolean(ondutyRes?.synced),
    ondutyCount: Number(ondutyRes?.count) || 0,
    dayBucket,
  };
}

export async function handleDiscordScanCommand({
  message,
  role,
  explicitDate = '',
  botConfig,
  discordClient,
}) {
  const apiKey = String(botConfig?.geminiApiKey || process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    await message.reply(
      '⚠️ Chưa cấu hình **Gemini API Key** cho Bot! Admin hãy vào Web `/admin` → tab **Bot Discord AI** dán Gemini API Key (hoặc cấu hình `GEMINI_API_KEY` trên Render) rồi thử lại nhé.'
    );
    return;
  }

  // Collect attachments from current message, replied-to message, OR recent message in this dedicated scan channel!
  let sourceAttachments = Array.from(message.attachments?.values() || []);
  let sourceTextForUrl = message.content || '';
  if (sourceAttachments.length === 0 && message.reference?.messageId) {
    const refMsg = await message.channel.messages.fetch(message.reference.messageId).catch(() => null);
    if (refMsg) {
      sourceAttachments = Array.from(refMsg.attachments?.values() || []);
      sourceTextForUrl = `${sourceTextForUrl} ${refMsg.content || ''}`;
    }
  }
  // If user dropped a video and then typed "!quet" in the next message without clicking Reply, auto-pick the latest media within 15 min!
  if (sourceAttachments.length === 0 && !extractExternalMediaUrl(sourceTextForUrl)) {
    const recent = await message.channel.messages.fetch({ limit: 6 }).catch(() => null);
    if (recent) {
      const cutoffMs = Date.now() - 15 * 60 * 1000;
      for (const m of recent.values()) {
        if (m.id === message.id || m.author?.bot) continue;
        if (m.createdTimestamp < cutoffMs) continue;
        const atts = Array.from(m.attachments?.values() || []);
        if (atts.length > 0) {
          sourceAttachments = atts;
          sourceTextForUrl = `${sourceTextForUrl} ${m.content || ''}`;
          break;
        }
        if (extractExternalMediaUrl(m.content || '')) {
          sourceTextForUrl = `${sourceTextForUrl} ${m.content || ''}`;
          break;
        }
      }
    }
  }

  const videoAtt = sourceAttachments.find((a) => {
    const ct = String(a.contentType || '').toLowerCase();
    const nm = String(a.name || '').toLowerCase();
    return ct.startsWith('video/') || /\.(mp4|mov|webm|mkv)$/i.test(nm);
  });
  const imageAtts = sourceAttachments.filter((a) => {
    const ct = String(a.contentType || '').toLowerCase();
    const nm = String(a.name || '').toLowerCase();
    return ct.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(nm);
  });
  const externalMedia = !videoAtt && imageAtts.length === 0 ? extractExternalMediaUrl(sourceTextForUrl) : null;

  if (!videoAtt && imageAtts.length === 0 && !externalMedia) {
    await message.reply(
      '📎 Hãy **đính kèm Video MP4 / Ảnh chụp bảng EMS** (hoặc **Reply `!quet`** vào tin nhắn đã gửi video, hoặc dán **link Google Drive**) cùng lệnh `!quet` *(VD: `!quet` hoặc `!quet 30/12`)*!'
    );
    return;
  }

  const startedAt = Date.now();
  await message.react('⏳').catch(() => {});
  const statusMsg = await message
    .reply({
      content: `⏳ **Đang tiếp nhận media từ Discord** cho **${role.name}**... Vui lòng chờ 20–40 giây!`,
      allowedMentions: { repliedUser: false },
    })
    .catch(() => null);

  let tmpVideoPath = '';
  let uploadedFileName = '';
  try {
    const roleDb = await readDbForRoleAsync(role.id, true);
    const excelNames =
      roleDb?.excelFilter?.enabled && Array.isArray(roleDb.excelFilter.names)
        ? roleDb.excelFilter.names
        : Array.isArray(roleDb?.excelFilter?.names)
          ? roleDb.excelFilter.names
          : [];

    let result = null;
    let mediaType = 'video';
    let fileName = videoAtt?.name || externalMedia?.fileName || imageAtts[0]?.name || 'discord-media';
    let detectedDate = explicitDate || extractDateFromFileName(fileName) || getTodayVnDateStr();

    if (videoAtt || externalMedia?.isVideo) {
      mediaType = 'video';
      const downloadUrl = videoAtt ? videoAtt.url : externalMedia.url;
      const ext = path.extname(fileName) || '.mp4';
      await statusMsg?.edit(`⏳ **Bước 1/3** • Đang tải video \`${fileName}\` sang Google AI...`).catch(() => {});
      const dl = await downloadUrlToTempFile(downloadUrl, ext);
      tmpVideoPath = dl.tmpPath;

      const ai = new GoogleGenAI({ apiKey });
      const uploaded = await ai.files.upload({
        file: tmpVideoPath,
        config: { mimeType: videoAtt?.contentType || dl.contentType || 'video/mp4' },
      });
      uploadedFileName = uploaded.name || '';

      await statusMsg?.edit(`⏳ **Bước 2/3** • Google AI đang giải mã video (${(dl.sizeBytes / (1024 * 1024)).toFixed(1)} MB)...`).catch(() => {});
      let fileState = uploaded;
      let tries = 0;
      while ((fileState.state || 'PROCESSING') === 'PROCESSING' && tries < 60) {
        await new Promise((r) => setTimeout(r, 1500));
        fileState = await ai.files.get({ name: uploaded.name });
        tries++;
      }
      if (fileState.state === 'FAILED') {
        throw new Error('Google Gemini không thể giải mã định dạng video này.');
      }

      // Read ACTUAL video duration from Google File API metadata (prevents wrong offsets on short <25s videos!)
      const rawDurStr = String(fileState.videoMetadata?.videoDuration || '').trim();
      const durMatch = rawDurStr.match(/(\d+(?:\.\d+)?)/);
      const actualDurationSec = durMatch ? Math.max(5, Math.round(Number(durMatch[1]))) : 25;

      await statusMsg
        ?.edit(
          `⏳ **Bước 3/3** • AI Engine v7.3 đang đọc video (${actualDurationSec}s • ${excelNames.length || 'tất cả'} nhân sự)...`
        )
        .catch(() => {});

      let lastStatusEditAt = Date.now();
      result = await analyzeUploadedVideoUri({
        fileUri: fileState.uri,
        fileName: fileState.name,
        mimeType: fileState.mimeType || 'video/mp4',
        apiKey,
        model: 'gemini-3.6-flash',
        targetNames: excelNames,
        recordDate: detectedDate,
        videoDurationSec: actualDurationSec,
        onProgress: (ev) => {
          const now = Date.now();
          if (now - lastStatusEditAt < 4000) return;
          lastStatusEditAt = now;
          if (ev.stage === 'streaming_staff') {
            statusMsg
              ?.edit(
                `⏳ **Bước 3/3** • \`${ev.model}\` đang đọc: đã thấy **${ev.count} nhân sự**${ev.latestName ? ` (${ev.latestName})` : ''}...`
              )
              .catch(() => {});
          } else if (ev.stage === 'pass2_start') {
            statusMsg
              ?.edit(
                `🔍 **Bước 3/3 (Soi bù HD)** • Đang bổ sung ${ev.missingPreview || `${ev.missingCount} tên`}...`
              )
              .catch(() => {});
          }
        },
      });
    } else {
      mediaType = 'image';
      const targets = imageAtts.length > 0 ? imageAtts.slice(0, 12) : [{ url: externalMedia.url, name: fileName, contentType: 'image/jpeg' }];
      await statusMsg?.edit(`⏳ Đang tải ${targets.length} ảnh & phân tích AI HD...`).catch(() => {});
      const files = [];
      for (const img of targets) {
        const resp = await fetch(img.url);
        if (!resp.ok) continue;
        const buf = Buffer.from(await resp.arrayBuffer());
        files.push({
          originalname: img.name || 'image.png',
          mimetype: img.contentType || 'image/png',
          buffer: buf,
        });
      }
      if (files.length === 0) throw new Error('Không tải được hình ảnh đính kèm.');
      result = await analyzeImageBatch({
        files,
        apiKey,
        model: 'gemini-3.6-flash',
        sourceType: 'image',
        targetNames: excelNames,
        recordDate: detectedDate,
      });
    }

    const finalDate =
      explicitDate ||
      (result.screenTab === 'payroll_daily' && result.detectedDate) ||
      extractDateFromFileName(fileName) ||
      result.detectedDate ||
      getTodayVnDateStr();
    const dateVn = formatDateVn(finalDate);
    const staffList = Array.isArray(result?.staff) ? result.staff : [];

    if (staffList.length === 0) {
      await message.react('⚠️').catch(() => {});
      await statusMsg
        ?.edit(`⚠️ AI đã xem xong \`${fileName}\` nhưng không tìm thấy dòng nhân sự hợp lệ nào (kiểm tra lại xem video có đang ở tab **Hôm nay** không nhé).`)
        .catch(() => {});
      return;
    }

    const authorDisplay =
      message.member?.displayName || message.author?.globalName || message.author?.username || 'Discord';
    const saveInfo = await persistDiscordScanToRole({
      roleId: role.id,
      roleName: role.name,
      dateKey: finalDate,
      fileName,
      mediaType,
      result,
      actorLabel: `Discord: ${authorDisplay}`,
      actorDiscordId: message.author?.id || '',
    });

    // Build clean Excel-ordered result table & CSV attachment
    const totalCuu = staffList.reduce((s, r) => s + (Number(r.caCuu) || 0), 0);
    const totalBang = staffList.reduce((s, r) => s + (Number(r.caBang) || 0), 0);
    const totalVp = staffList.reduce((s, r) => s + (Number(r.vienPhi) || 0), 0);
    const elapsedSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));

    const sortedTop = [...staffList]
      .filter((r) => (Number(r.diem) || 0) > 0)
      .sort((a, b) => (Number(b.diem) || 0) - (Number(a.diem) || 0));
    const top3Lines = sortedTop.slice(0, 3).map((r, i) => {
      const m = ['🥇', '🥈', '🥉'][i];
      return `${m} **${r.hoTen}** — **${formatInt(r.diem)} điểm** (${formatInt(r.caCuu)} cứu • ${formatInt(r.caBang)} băng)`;
    });

    const detailLines = staffList.slice(0, 25).map((r, idx) => {
      const timePart =
        typeof r.phutHomNay === 'number' && r.phutHomNay >= 0
          ? ` • ⏱️ ${formatSecondsToHms(r.phutHomNay * 60, r.phutHomNay === 0)}`
          : '';
      return `\`${String(idx + 1).padStart(2, '0')}.\` **${r.hoTen}** — ${formatInt(r.caCuu)} cứu | ${formatInt(r.caBang)} băng | ${formatMoney(r.vienPhi)} | **${formatInt(r.diem)}đ**${timePart}`;
    });

    const resultEmbed = new EmbedBuilder()
      .setColor(0x10b981)
      .setAuthor({ name: `KẾT QUẢ AI PHÂN TÍCH • ${role.name.toUpperCase()}` })
      .setTitle(`📊 HIỆU SUẤT & TIME ONLINE NGÀY ${dateVn}`)
      .setDescription(
        [
          `📁 Tệp: \`${fileName}\` • ⚡ Hoàn tất trong **${elapsedSec}s** • 🤖 \`${result.modelUsed}\``,
          `✅ Đã tự lưu lên **Web + Supabase** (${staffList.length} nhân sự${saveInfo.ondutySynced ? ` • Đã đồng bộ Time Online ${saveInfo.ondutyCount} người` : ''})`,
          `📌 Tổng hợp: **${formatInt(totalCuu)}** Ca cứu • **${formatInt(totalBang)}** Băng gạc • **${formatMoney(totalVp)}** Viện phí`,
          ...(top3Lines.length ? ['', '**🏆 Top 3 Hiệu suất ngày:**', ...top3Lines] : []),
          '',
          '**📋 Chi tiết theo danh sách Excel:**',
          ...detailLines,
          ...(result.missingTargetNames?.length
            ? [`\n⚠️ *Chưa thấy trong video (${result.missingTargetNames.length}):* ${result.missingTargetNames.join(', ')}`]
            : []),
        ].join('\n')
      )
      .setFooter({ text: `Yêu cầu bởi ${authorDisplay} • Tải file .csv đính kèm để mở thẳng Excel` })
      .setTimestamp();

    const csvLines = [
      '\uFEFFSTT,HoTen,GioCoLuong,CaCuu,CaBang,VienPhi,Cuoc911,Diem,PhutHomNay,TimeOnline',
      ...staffList.map((r, i) => {
        const phut = typeof r.phutHomNay === 'number' && r.phutHomNay >= 0 ? r.phutHomNay : '';
        const hms = phut !== '' ? formatSecondsToHms(phut * 60, phut === 0) : '';
        return `${i + 1},"${r.hoTen}",${Number(r.gioCoLuong) || 0},${Number(r.caCuu) || 0},${Number(r.caBang) || 0},${Number(r.vienPhi) || 0},${Number(r.cuoc911) || 0},${Number(r.diem) || 0},${phut},"${hms}"`;
      }),
    ];
    const csvAttachment = new AttachmentBuilder(Buffer.from(csvLines.join('\n'), 'utf-8'), {
      name: `ems-hieu-suat-${finalDate}.csv`,
    });

    const quickRankRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`edp_rk|${role.id}|pts|${finalDate}`)
        .setLabel(`BXH Điểm ${dateVn}`)
        .setEmoji('🏆')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`edp_rk|${role.id}|time|${finalDate}`)
        .setLabel(`BXH Time ${dateVn}`)
        .setEmoji('⏱️')
        .setStyle(ButtonStyle.Success)
    );

    // Send full report to dedicated Result Channel if configured, otherwise current channel!
    let targetChannel = message.channel;
    const resultChannelId = String(role.discordScanResultChannelId || '').trim();
    let sentToSeparateChannel = false;
    if (resultChannelId && resultChannelId !== message.channelId && discordClient) {
      const ch = await discordClient.channels.fetch(resultChannelId).catch(() => null);
      if (ch && ch.isTextBased()) {
        targetChannel = ch;
        sentToSeparateChannel = true;
      }
    }

    await targetChannel.send({
      embeds: [resultEmbed],
      files: [csvAttachment],
      components: [quickRankRow],
    });

    await message.react('✅').catch(() => {});
    if (sentToSeparateChannel) {
      await statusMsg
        ?.edit(
          `✅ **Đã quét xong ngày ${dateVn}** (${staffList.length} nhân sự • **${elapsedSec}s**) và tự lưu lên Web!\n👉 Xem đầy đủ bảng kết quả & file Excel tại <#${resultChannelId}>`
        )
        .catch(() => {});
    } else {
      await statusMsg
        ?.edit(`✅ **Đã quét xong ngày ${dateVn}** (${staffList.length} nhân sự • **${elapsedSec}s**) và tự lưu lên Web!`)
        .catch(() => {});
    }
  } catch (err) {
    await message.react('❌').catch(() => {});
    const friendly = formatFriendlyError(err);
    await statusMsg?.edit(`❌ **Quét AI thất bại:** ${friendly}`).catch(() => {});
  } finally {
    if (tmpVideoPath && fs.existsSync(tmpVideoPath)) {
      try {
        fs.unlinkSync(tmpVideoPath);
      } catch {
        // ignore
      }
    }
    if (uploadedFileName) {
      try {
        const ai = new GoogleGenAI({ apiKey });
        await ai.files.delete({ name: uploadedFileName });
      } catch {
        // ignore
      }
    }
  }
}
