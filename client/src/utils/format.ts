import type { StaffRecord } from '../types/ems';

export function formatMoney(amount: number | null | undefined): string {
  const num = Number(amount) || 0;
  return '$' + num.toLocaleString('vi-VN');
}

export function formatNumber(amount: number | null | undefined): string {
  const num = Number(amount) || 0;
  return num.toLocaleString('vi-VN');
}

export function getTodayDateStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shiftDateStr(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + deltaDays);
  const ny = dt.getFullYear();
  const nm = String(dt.getMonth() + 1).padStart(2, '0');
  const nd = String(dt.getDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

export function formatDateVn(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-');
  return `${d}/${m}/${y}`;
}

export function getDateBadgeLabel(dateStr: string): string {
  const today = getTodayDateStr();
  const yesterday = shiftDateStr(today, -1);
  if (dateStr === today) return `Hôm nay (${formatDateVn(dateStr)})`;
  if (dateStr === yesterday) return `Hôm qua (${formatDateVn(dateStr)})`;
  return `Ngày ${formatDateVn(dateStr)}`;
}

/**
 * Automatically detects YYYY-MM-DD from common screen-recording filenames like:
 * - "Desktop GTA5VN.exe 2026.12.11 - 18.35.14.01.mp4" -> "2026-12-11"
 * - "ems_2026-12-11.png" -> "2026-12-11"
 * - "11-12-2026.mp4" -> "2026-12-11"
 */
export function detectDateFromFilename(filename: string): string | null {
  const str = String(filename || '');
  // Pattern 1: YYYY[.-_]MM[.-_]DD
  const ymd = str.match(/(20\d{2})[.\-_](\d{1,2})[.\-_](\d{1,2})/);
  if (ymd) {
    const y = Number(ymd[1]);
    const m = Number(ymd[2]);
    const d = Number(ymd[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }
  // Pattern 2: DD[.-_]MM[.-_]YYYY
  const dmy = str.match(/(?<!\d)(\d{1,2})[.\-_](\d{1,2})[.\-_](20\d{2})(?!\d)/);
  if (dmy) {
    const d = Number(dmy[1]);
    const m = Number(dmy[2]);
    const y = Number(dmy[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }
  return null;
}

export function getInitials(name: string): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'EM';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function getAvatarGradient(name: string): string {
  const palette = [
    'from-blue-600 to-indigo-600',
    'from-emerald-500 to-teal-600',
    'from-rose-500 to-pink-600',
    'from-amber-500 to-orange-600',
    'from-violet-500 to-purple-600',
    'from-cyan-500 to-sky-600',
  ];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return palette[Math.abs(hash) % palette.length];
}

export function buildDiscordReport(
  mode: 'hieu-suat' | 'ca-cuu' | 'bang-gac',
  dateStr: string,
  staff: StaffRecord[]
): string {
  const dateTitle = `Ngày ${formatDateVn(dateStr)}`;

  if (mode === 'ca-cuu') {
    const sorted = [...staff].sort((a, b) => b.caCuu - a.caCuu);
    const total = sorted.reduce((acc, s) => acc + s.caCuu, 0);
    const lines = sorted.map(
      (s, i) => `${i + 1}. **${s.hoTen}** — ${formatNumber(s.caCuu)} ca cứu (${s.cuoc911} cuộc 911 | ${s.gioCoLuong}h)`
    );
    return `🚑 **BÁO CÁO LƯỢT RA • CA CỨU (${dateTitle})**\nTổng ca cứu theo danh sách (${sorted.length} nhân sự): **${formatNumber(total)} ca**\n\n${lines.join('\n')}`;
  }

  if (mode === 'bang-gac') {
    const sorted = [...staff].sort((a, b) => b.caBang - a.caBang);
    const total = sorted.reduce((acc, s) => acc + s.caBang, 0);
    const lines = sorted.map(
      (s, i) => `${i + 1}. **${s.hoTen}** — ${formatNumber(s.caBang)} ca băng gạc (Tổng ${formatNumber(s.caCuu + s.caBang)} ca)`
    );
    return `🩹 **BÁO CÁO LƯỢT RA • BĂNG GẠC (${dateTitle})**\nTổng ca băng gạc theo danh sách (${sorted.length} nhân sự): **${formatNumber(total)} ca**\n\n${lines.join('\n')}`;
  }

  const sorted = [...staff].sort((a, b) => b.diem - a.diem);
  const lines = sorted.map(
    (s, i) =>
      `${i + 1}. **${s.hoTen}** | Giờ: ${s.gioCoLuong}h | Ca cứu: ${s.caCuu} | Ca băng: ${s.caBang} | Viện phí: ${formatMoney(s.vienPhi)} | 911: ${s.cuoc911} | Điểm: **${s.diem}**`
  );
  return `📊 **BÁO CÁO HIỆU SUẤT NGÀNH EMS (${dateTitle})**\nTổng nhân sự ghi nhận: **${sorted.length}**\n\n${lines.join('\n')}`;
}
