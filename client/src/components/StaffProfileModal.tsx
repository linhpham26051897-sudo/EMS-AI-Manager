import { useEffect, useMemo, useState } from 'react';
import {
  X,
  Building2,
  Wine,
  CalendarOff,
  Save,
  StickyNote,
  BarChart3,
  HeartPulse,
  Bandage,
  Award,
  Check,
  Loader2,
} from 'lucide-react';
import { useEmsData } from '../context/EmsDataContext';
import { fetchDutySchedulesApi } from '../services/api';
import type { DutySchedulesResponse } from '../types/ems';
import {
  formatDateVn,
  formatMoney,
  formatNumber,
  getAvatarGradient,
  getInitials,
  getTodayDateStr,
  shiftDateStr,
} from '../utils/format';

function normName(name: string): string {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

interface StaffProfileModalProps {
  staffName: string | null;
  focusDate?: string;
  onClose: () => void;
}

export function StaffProfileModal({ staffName, focusDate, onClose }: StaffProfileModalProps) {
  const { db, selectedDate, toggleLeave, updateStaffProfileNote } = useEmsData();
  const [rangeDays, setRangeDays] = useState<7 | 14 | 30>(14);
  const [dutyData, setDutyData] = useState<DutySchedulesResponse | null>(null);
  const [leaveDate, setLeaveDate] = useState<string>(focusDate || selectedDate || getTodayDateStr());
  const [leaveReason, setLeaveReason] = useState('Nghỉ có phép');
  const [savingLeave, setSavingLeave] = useState(false);

  const nameKey = useMemo(() => (staffName ? normName(staffName) : ''), [staffName]);
  const savedNote = (nameKey && db?.staffNotes?.[nameKey]) || '';
  const [noteInput, setNoteInput] = useState(savedNote);
  const [savingNote, setSavingNote] = useState(false);

  useEffect(() => {
    setNoteInput(savedNote);
  }, [savedNote, staffName]);

  useEffect(() => {
    setLeaveDate(focusDate || selectedDate || getTodayDateStr());
  }, [focusDate, selectedDate, staffName]);

  useEffect(() => {
    if (!staffName) return;
    fetchDutySchedulesApi(false)
      .then((res) => setDutyData(res))
      .catch(() => setDutyData(null));
  }, [staffName]);

  const excelStt = useMemo(() => {
    if (!staffName || !db?.excelFilter?.names) return 0;
    const idx = db.excelFilter.names.findIndex((n) => normName(n) === nameKey);
    return idx >= 0 ? idx + 1 : 0;
  }, [staffName, db?.excelFilter?.names, nameKey]);

  const dailySeries = useMemo(() => {
    if (!staffName || !db) return [];
    const anchor = focusDate || selectedDate || getTodayDateStr();
    const list: {
      date: string;
      shortDate: string;
      caCuu: number;
      caBang: number;
      vienPhi: number;
      gioCoLuong: number;
      diem: number;
      onLeave: boolean;
      leaveReason: string;
    }[] = [];

    for (let i = rangeDays - 1; i >= 0; i--) {
      const d = shiftDateStr(anchor, -i);
      const dayBucket = db.days?.[d];
      const rec = dayBucket?.staff?.find((s) => normName(s.hoTen) === nameKey);
      const leaveText = db.leaveRecords?.[d]?.[nameKey] || '';
      const [, mm, dd] = d.split('-');
      list.push({
        date: d,
        shortDate: `${dd}/${mm}`,
        caCuu: rec?.caCuu || 0,
        caBang: rec?.caBang || 0,
        vienPhi: rec?.vienPhi || 0,
        gioCoLuong: rec?.gioCoLuong || 0,
        diem: rec?.diem || 0,
        onLeave: Boolean(leaveText),
        leaveReason: leaveText,
      });
    }
    return list;
  }, [staffName, db, rangeDays, focusDate, selectedDate, nameKey]);

  const totals = useMemo(() => {
    let caCuu = 0;
    let caBang = 0;
    let vienPhi = 0;
    let gioCoLuong = 0;
    let diem = 0;
    let activeDays = 0;
    let leaveDays = 0;
    for (const d of dailySeries) {
      caCuu += d.caCuu;
      caBang += d.caBang;
      vienPhi += d.vienPhi;
      gioCoLuong += d.gioCoLuong;
      diem += d.diem;
      if (d.caCuu + d.caBang + d.diem > 0) activeDays++;
      if (d.onLeave) leaveDays++;
    }
    return { caCuu, caBang, vienPhi, gioCoLuong, diem, activeDays, leaveDays };
  }, [dailySeries]);

  const dutyCounts = useMemo(() => {
    if (!dutyData || !nameKey) return { hospitalShifts: 0, barShifts: 0 };
    let hospitalShifts = 0;
    let barShifts = 0;

    const countInMap = (map: Record<string, { slots?: Record<string, string[]> }> | undefined) => {
      if (!map) return 0;
      let cnt = 0;
      for (const sched of Object.values(map)) {
        for (const people of Object.values(sched?.slots || {})) {
          if (Array.isArray(people) && people.some((p) => normName(p) === nameKey)) {
            cnt++;
          }
        }
      }
      return cnt;
    };

    hospitalShifts = countInMap(dutyData.hospital);
    // Bar shifts count both custom overrides and inherited from hospital
    const barDates = new Set<string>(Object.keys(dutyData.barOverrides || {}));
    for (const hDate of Object.keys(dutyData.hospital || {})) {
      barDates.add(shiftDateStr(hDate, 7));
    }
    for (const bDate of barDates) {
      const override = dutyData.barOverrides?.[bDate];
      const slots = override ? override.slots : dutyData.hospital?.[shiftDateStr(bDate, -7)]?.slots;
      if (!slots) continue;
      for (const people of Object.values(slots)) {
        if (Array.isArray(people) && people.some((p) => normName(p) === nameKey)) {
          barShifts++;
        }
      }
    }
    return { hospitalShifts, barShifts };
  }, [dutyData, nameKey]);

  const allLeaveDates = useMemo(() => {
    if (!db?.leaveRecords || !nameKey) return [];
    return Object.entries(db.leaveRecords)
      .filter(([, map]) => Boolean(map?.[nameKey]))
      .map(([date, map]) => ({ date, reason: map[nameKey] }))
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [db?.leaveRecords, nameKey]);

  const isSelectedDateOnLeave = Boolean(db?.leaveRecords?.[leaveDate]?.[nameKey]);

  if (!staffName) return null;

  const maxDailyTotal = Math.max(1, ...dailySeries.map((d) => d.caCuu + d.caBang));

  const handleToggleLeave = async (targetDate: string, nextOnLeave: boolean) => {
    setSavingLeave(true);
    try {
      await toggleLeave({
        recordDate: targetDate,
        hoTen: staffName,
        onLeave: nextOnLeave,
        reason: leaveReason,
      });
    } finally {
      setSavingLeave(false);
    }
  };

  const handleSaveNote = async () => {
    setSavingNote(true);
    try {
      await updateStaffProfileNote(staffName, noteInput);
    } finally {
      setSavingNote(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl rounded-3xl bg-white border border-[#DCE6F5] shadow-2xl overflow-hidden my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Executive Profile Banner */}
        <div className="px-6 py-5 bg-gradient-to-r from-[#0B1528] via-[#132548] to-[#1D4ED8] text-white flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className={`w-12 h-12 rounded-2xl bg-gradient-to-br ${getAvatarGradient(
                staffName
              )} text-white text-base font-extrabold flex items-center justify-center shrink-0 shadow-lg ring-2 ring-white/25`}
            >
              {getInitials(staffName)}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg sm:text-xl font-extrabold truncate">{staffName}</h3>
                {excelStt > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-white/15 border border-white/25 text-[11px] font-extrabold">
                    STT Excel #{excelStt}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3 mt-1 text-xs text-slate-300">
                <span className="inline-flex items-center gap-1">
                  <Building2 className="w-3.5 h-3.5 text-sky-300" />
                  Trực Bệnh viện: <strong className="text-white">{dutyCounts.hospitalShifts} ca</strong>
                </span>
                <span className="inline-flex items-center gap-1">
                  <Wine className="w-3.5 h-3.5 text-fuchsia-300" />
                  Trực Quán Bar: <strong className="text-white">{dutyCounts.barShifts} ca</strong>
                </span>
                <span className="inline-flex items-center gap-1">
                  <CalendarOff className="w-3.5 h-3.5 text-amber-300" />
                  Nghỉ phép: <strong className="text-white">{allLeaveDates.length} ngày</strong>
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {/* Period Summary Cards */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-extrabold uppercase tracking-wider text-[#64748B] flex items-center gap-1.5">
              <BarChart3 className="w-3.5 h-3.5 text-[#2563EB]" />
              Phong độ {rangeDays} ngày gần nhất ({totals.activeDays} ngày có ca)
            </span>
            <div className="inline-flex rounded-xl bg-[#F1F5FB] p-1 border border-[#DCE6F5]">
              {([7, 14, 30] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setRangeDays(d)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                    rangeDays === d
                      ? 'bg-[#2563EB] text-white shadow-xs'
                      : 'text-[#64748B] hover:text-[#0F1B33]'
                  }`}
                >
                  {d} ngày
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-[#F6F9FD] border border-[#E5EDF8] p-3.5">
              <p className="text-[11px] font-bold text-[#64748B] flex items-center gap-1">
                <HeartPulse className="w-3.5 h-3.5 text-rose-500" /> Ca cứu
              </p>
              <p className="text-xl font-extrabold text-[#0F1B33] tabular-nums mt-0.5">
                {formatNumber(totals.caCuu)}
              </p>
            </div>
            <div className="rounded-2xl bg-[#F6F9FD] border border-[#E5EDF8] p-3.5">
              <p className="text-[11px] font-bold text-[#64748B] flex items-center gap-1">
                <Bandage className="w-3.5 h-3.5 text-emerald-500" /> Băng gạc
              </p>
              <p className="text-xl font-extrabold text-[#0F1B33] tabular-nums mt-0.5">
                {formatNumber(totals.caBang)}
              </p>
            </div>
            <div className="rounded-2xl bg-[#F6F9FD] border border-[#E5EDF8] p-3.5">
              <p className="text-[11px] font-bold text-[#64748B] flex items-center gap-1">
                <Award className="w-3.5 h-3.5 text-amber-500" /> Tổng điểm
              </p>
              <p className="text-xl font-extrabold text-[#1D4ED8] tabular-nums mt-0.5">
                {formatNumber(totals.diem)}
              </p>
            </div>
            <div className="rounded-2xl bg-[#F6F9FD] border border-[#E5EDF8] p-3.5">
              <p className="text-[11px] font-bold text-[#64748B]">Viện phí</p>
              <p className="text-lg font-extrabold text-[#0F1B33] tabular-nums mt-0.5">
                {formatMoney(totals.vienPhi)}
              </p>
            </div>
          </div>

          {/* Crisp SVG Stacked Bar Chart */}
          <div className="rounded-2xl border border-[#E5EDF8] bg-[#FAFBFD] p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-[#0F1B33]">Biểu đồ ca làm từng ngày</span>
              <div className="flex items-center gap-3 text-[11px] font-semibold text-[#64748B]">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#2563EB]" /> Ca cứu
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500" /> Băng gạc
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-xs bg-amber-400" /> Nghỉ phép
                </span>
              </div>
            </div>

            <div className="w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${Math.max(520, dailySeries.length * 36)} 155`}
                className="w-full h-40 min-w-[420px]"
              >
                {[0, 0.5, 1].map((ratio, idx) => {
                  const y = 122 - ratio * 96;
                  return (
                    <line
                      key={idx}
                      x1="8"
                      x2={Math.max(520, dailySeries.length * 36) - 8}
                      y1={y}
                      y2={y}
                      stroke="#E2EAF5"
                      strokeDasharray={ratio === 0 ? undefined : '3 3'}
                    />
                  );
                })}
                {dailySeries.map((item, idx) => {
                  const slotW = Math.max(520, dailySeries.length * 36) / dailySeries.length;
                  const barW = Math.min(22, Math.max(10, slotW * 0.56));
                  const cx = idx * slotW + slotW / 2;
                  const total = item.caCuu + item.caBang;
                  const totalH = total > 0 ? Math.max(6, (total / maxDailyTotal) * 96) : 0;
                  const caCuuH = total > 0 ? (item.caCuu / total) * totalH : 0;
                  const caBangH = totalH - caCuuH;

                  return (
                    <g key={item.date}>
                      <title>
                        {`${formatDateVn(item.date)}: ${item.caCuu} ca cứu, ${item.caBang} băng gạc, ${item.diem} điểm${
                          item.onLeave ? ` • Nghỉ phép (${item.leaveReason})` : ''
                        }`}
                      </title>
                      {item.onLeave && total === 0 ? (
                        <rect
                          x={cx - barW / 2}
                          y={104}
                          width={barW}
                          height={18}
                          rx={4}
                          fill="#FBBF24"
                          opacity={0.85}
                        />
                      ) : (
                        <>
                          {caBangH > 0 && (
                            <rect
                              x={cx - barW / 2}
                              y={122 - totalH}
                              width={barW}
                              height={caBangH}
                              rx={3}
                              fill="#10B981"
                            />
                          )}
                          {caCuuH > 0 && (
                            <rect
                              x={cx - barW / 2}
                              y={122 - caCuuH}
                              width={barW}
                              height={caCuuH}
                              rx={3}
                              fill="#2563EB"
                            />
                          )}
                        </>
                      )}
                      {total > 0 && (
                        <text
                          x={cx}
                          y={Math.max(14, 117 - totalH)}
                          textAnchor="middle"
                          fontSize="9.5"
                          fontWeight="700"
                          fill="#334155"
                        >
                          {total}
                        </text>
                      )}
                      {item.onLeave && total === 0 && (
                        <text
                          x={cx}
                          y={99}
                          textAnchor="middle"
                          fontSize="9"
                          fontWeight="800"
                          fill="#B45309"
                        >
                          LOA
                        </text>
                      )}
                      {(rangeDays <= 14 || idx % 2 === 0 || idx === dailySeries.length - 1) && (
                        <text
                          x={cx}
                          y={140}
                          textAnchor="middle"
                          fontSize="9.5"
                          fontWeight="600"
                          fill="#64748B"
                        >
                          {item.shortDate}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          {/* Leave (LOA) Management & Internal Manager Note */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Leave (Nghỉ phép) */}
            <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-amber-950 flex items-center gap-1.5">
                  <CalendarOff className="w-4 h-4 text-amber-600" />
                  Đánh dấu Nghỉ phép (LOA)
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  value={leaveDate}
                  onChange={(e) => e.target.value && setLeaveDate(e.target.value)}
                  className="px-2.5 py-1.5 rounded-xl bg-white border border-amber-200 text-xs font-bold text-[#0F1B33] outline-none"
                />
                <input
                  type="text"
                  value={leaveReason}
                  onChange={(e) => setLeaveReason(e.target.value)}
                  placeholder="Lý do (VD: Nghỉ có phép)..."
                  className="flex-1 min-w-[120px] px-2.5 py-1.5 rounded-xl bg-white border border-amber-200 text-xs font-medium outline-none"
                />
              </div>

              <button
                type="button"
                disabled={savingLeave}
                onClick={() => handleToggleLeave(leaveDate, !isSelectedDateOnLeave)}
                className={`w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold transition cursor-pointer ${
                  isSelectedDateOnLeave
                    ? 'bg-white border border-amber-300 text-amber-800 hover:bg-amber-100'
                    : 'bg-amber-500 hover:bg-amber-600 text-white'
                }`}
              >
                {savingLeave ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                {isSelectedDateOnLeave
                  ? `Bỏ Nghỉ phép ngày ${formatDateVn(leaveDate)}`
                  : `Đánh dấu Nghỉ phép ngày ${formatDateVn(leaveDate)}`}
              </button>

              {allLeaveDates.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {allLeaveDates.slice(0, 8).map((lv) => (
                    <span
                      key={lv.date}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-amber-200 text-[11px] font-bold text-amber-900"
                      title={lv.reason}
                    >
                      {formatDateVn(lv.date)}
                      <button
                        type="button"
                        onClick={() => handleToggleLeave(lv.date, false)}
                        className="text-amber-600 hover:text-rose-600 cursor-pointer"
                        title="Xóa ngày nghỉ phép này"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Internal Manager Note */}
            <div className="rounded-2xl border border-[#DCE6F5] bg-[#F8FBFF] p-4 space-y-2.5 flex flex-col">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-[#0F1B33] flex items-center gap-1.5">
                  <StickyNote className="w-4 h-4 text-[#2563EB]" />
                  Ghi chú nội bộ nhân sự
                </span>
                <span className="text-[10px] font-bold text-[#64748B]">Lưu riêng theo Role</span>
              </div>
              <textarea
                rows={3}
                maxLength={500}
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="Ghi chú đánh giá, nhắc nhở, ca hay trực, thông tin riêng của nhân sự này..."
                className="flex-1 w-full px-3 py-2 rounded-xl bg-white border border-[#CBD8EC] focus:border-[#2563EB] outline-none text-xs leading-relaxed resize-none"
              />
              <button
                type="button"
                disabled={savingNote || noteInput.trim() === savedNote.trim()}
                onClick={handleSaveNote}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-45 text-white text-xs font-extrabold transition cursor-pointer"
              >
                {savingNote ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                Lưu ghi chú nội bộ
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
