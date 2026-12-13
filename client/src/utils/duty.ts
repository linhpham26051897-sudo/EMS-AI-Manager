import { formatDateVn } from './format';

export interface DutyShiftDef {
  id: string;
  number: number;
  label: string;
  timeRange: string;
}

export const DUTY_SHIFTS: DutyShiftDef[] = Array.from({ length: 16 }, (_, idx) => {
  const num = idx + 1;
  const start = 8 + idx;
  const end = 9 + idx;
  return {
    id: `ca-${num}`,
    number: num,
    label: `Ca ${num}: ${start}h-${end}h`,
    timeRange: `${start}h-${end}h`,
  };
});

/**
 * Pure calendar date shift on YYYY-MM-DD (avoids local timezone / DST bugs)
 */
export function addDaysToDateStr(dateStr: string, deltaDays: number): string {
  const m = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return dateStr;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  d.setUTCDate(d.getUTCDate() + deltaDays);
  const y = d.getUTCFullYear();
  const mon = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${mon}-${day}`;
}

const WEEKDAYS_VN = [
  'Chủ Nhật',
  'Thứ Hai',
  'Thứ Ba',
  'Thứ Tư',
  'Thứ Năm',
  'Thứ Sáu',
  'Thứ Bảy',
];

export function getVietnameseWeekday(dateStr: string): string {
  const m = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return WEEKDAYS_VN[d.getUTCDay()] || '';
}

export function countDutyStats(slots: Record<string, string[]> | undefined): {
  filledShifts: number;
  totalRegistrations: number;
  uniqueStaffCount: number;
} {
  if (!slots) return { filledShifts: 0, totalRegistrations: 0, uniqueStaffCount: 0 };
  let filledShifts = 0;
  let totalRegistrations = 0;
  const uniq = new Set<string>();
  for (const shift of DUTY_SHIFTS) {
    const names = slots[shift.id] || [];
    if (names.length > 0) {
      filledShifts++;
      totalRegistrations += names.length;
      for (const n of names) {
        uniq.add(n.trim().toLowerCase());
      }
    }
  }
  return {
    filledShifts,
    totalRegistrations,
    uniqueStaffCount: uniq.size,
  };
}

export function buildDutyDiscordText(
  kind: 'hospital' | 'bar',
  dateStr: string,
  slots: Record<string, string[]>,
  onlyFilled = false
): string {
  const header =
    kind === 'hospital'
      ? `DANH SÁCH TRỰC BỆNH VIỆN THÀNH PHỐ NGÀY ${formatDateVn(dateStr)}`
      : `DANH SÁCH TRỰC TRẠM QUÁN BAR NGÀY ${formatDateVn(dateStr)}`;
  const divider = '--------------------';
  const lines: string[] = [header, divider];

  const list = onlyFilled
    ? DUTY_SHIFTS.filter((s) => (slots[s.id]?.length || 0) > 0)
    : DUTY_SHIFTS;

  for (const shift of list) {
    lines.push(shift.label);
    const names = slots[shift.id] || [];
    for (const name of names) {
      lines.push(`- ${name}`);
    }
    lines.push(divider);
  }

  return lines.join('\n');
}
