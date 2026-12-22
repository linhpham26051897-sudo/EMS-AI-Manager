import { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Trophy,
  CalendarRange,
  FileSpreadsheet,
  Copy,
  Send,
  Search,
  SlidersHorizontal,
  Check,
  X,
  CalendarOff,
  StickyNote,
  Loader2,
  Sparkles,
} from 'lucide-react';
import { useEmsData } from '../context/EmsDataContext';
import { StaffProfileModal } from '../components/StaffProfileModal';
import { sendDiscordReportApi } from '../services/api';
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

type RangePreset = '7d' | 'month' | '30d' | 'custom';

interface AggregatedRow {
  stt: number;
  hoTen: string;
  nameKey: string;
  inExcel: boolean;
  workDays: number;
  leaveDays: number;
  gioCoLuong: number;
  caCuu: number;
  caBang: number;
  vienPhi: number;
  cuoc911: number;
  diem: number;
  kpiStatus: 'exceed' | 'pass' | 'below' | 'leave';
  hasNote: boolean;
}

export function TongKetPage() {
  const { db, activeRole, updateKpiTargets, showToast } = useEmsData();
  const today = getTodayDateStr();
  const [preset, setPreset] = useState<RangePreset>('7d');
  const [fromDate, setFromDate] = useState<string>(() => shiftDateStr(today, -6));
  const [toDate, setToDate] = useState<string>(today);
  const [search, setSearch] = useState('');
  const [includeExtraStaff, setIncludeExtraStaff] = useState(false);
  const [profileStaffName, setProfileStaffName] = useState<string | null>(null);
  const [sendingDiscord, setSendingDiscord] = useState(false);

  // KPI inline editor
  const kpi = db?.kpiTargets || {
    dailyCases: 20,
    dailyPoints: 50,
    weeklyCases: 100,
    weeklyPoints: 250,
  };
  const [editingKpi, setEditingKpi] = useState(false);
  const [kpiForm, setKpiForm] = useState(kpi);
  const [savingKpi, setSavingKpi] = useState(false);

  const applyPreset = (p: RangePreset) => {
    setPreset(p);
    const now = getTodayDateStr();
    if (p === '7d') {
      setFromDate(shiftDateStr(now, -6));
      setToDate(now);
    } else if (p === '30d') {
      setFromDate(shiftDateStr(now, -29));
      setToDate(now);
    } else if (p === 'month') {
      const [y, m] = now.split('-');
      setFromDate(`${y}-${m}-01`);
      setToDate(now);
    }
  };

  const rangeDates = useMemo(() => {
    const start = fromDate <= toDate ? fromDate : toDate;
    const end = fromDate <= toDate ? toDate : fromDate;
    const dates: string[] = [];
    let cur = start;
    let guard = 0;
    while (cur <= end && guard < 120) {
      dates.push(cur);
      cur = shiftDateStr(cur, 1);
      guard++;
    }
    return dates;
  }, [fromDate, toDate]);

  const savedDatesInRange = useMemo(() => {
    const days = db?.days || {};
    return rangeDates.filter((d) => (days[d]?.staff?.length || 0) > 0);
  }, [db?.days, rangeDates]);

  const excelNames = useMemo(() => db?.excelFilter?.names || [], [db?.excelFilter?.names]);

  // Period target calculation:
  // - If range <= 1 day: daily target
  // - If range <= 8 days: weekly target (or proportional to saved days if fewer than 5)
  // - Otherwise: proportional daily target * max(1, savedDays - leaveDays)
  const periodTargetCases = useMemo(() => {
    const totalDays = rangeDates.length;
    if (totalDays <= 1) return kpi.dailyCases;
    if (totalDays >= 6 && totalDays <= 8) return kpi.weeklyCases;
    const activeDataDays = Math.max(1, savedDatesInRange.length);
    return Math.round(kpi.dailyCases * activeDataDays);
  }, [rangeDates.length, savedDatesInRange.length, kpi.dailyCases, kpi.weeklyCases]);

  const periodTargetPoints = useMemo(() => {
    const totalDays = rangeDates.length;
    if (totalDays <= 1) return kpi.dailyPoints;
    if (totalDays >= 6 && totalDays <= 8) return kpi.weeklyPoints;
    const activeDataDays = Math.max(1, savedDatesInRange.length);
    return Math.round(kpi.dailyPoints * activeDataDays);
  }, [rangeDates.length, savedDatesInRange.length, kpi.dailyPoints, kpi.weeklyPoints]);

  const rows: AggregatedRow[] = useMemo(() => {
    const days = db?.days || {};
    const leaveRecords = db?.leaveRecords || {};
    const staffNotes = db?.staffNotes || {};

    const accMap = new Map<
      string,
      {
        hoTen: string;
        workDays: number;
        leaveDays: number;
        gioCoLuong: number;
        caCuu: number;
        caBang: number;
        vienPhi: number;
        cuoc911: number;
        diem: number;
      }
    >();

    for (const d of rangeDates) {
      const dayStaff = days[d]?.staff || [];
      const seenInDay = new Set<string>();
      for (const s of dayStaff) {
        const nk = normName(s.hoTen);
        if (!nk) continue;
        let entry = accMap.get(nk);
        if (!entry) {
          entry = {
            hoTen: s.hoTen,
            workDays: 0,
            leaveDays: 0,
            gioCoLuong: 0,
            caCuu: 0,
            caBang: 0,
            vienPhi: 0,
            cuoc911: 0,
            diem: 0,
          };
          accMap.set(nk, entry);
        }
        entry.gioCoLuong += Number(s.gioCoLuong) || 0;
        entry.caCuu += Number(s.caCuu) || 0;
        entry.caBang += Number(s.caBang) || 0;
        entry.vienPhi += Number(s.vienPhi) || 0;
        entry.cuoc911 += Number(s.cuoc911) || 0;
        entry.diem += Number(s.diem) || 0;
        if (!seenInDay.has(nk) && (s.caCuu > 0 || s.caBang > 0 || s.diem > 0)) {
          entry.workDays++;
          seenInDay.add(nk);
        }
      }

      const dayLeaves = leaveRecords[d] || {};
      for (const nk of Object.keys(dayLeaves)) {
        const entry = accMap.get(nk);
        if (entry) entry.leaveDays++;
      }
    }

    const computeKpi = (
      caCuu: number,
      caBang: number,
      diem: number,
      leaveDays: number
    ): AggregatedRow['kpiStatus'] => {
      const totalCases = caCuu + caBang;
      const totalDataDays = Math.max(1, savedDatesInRange.length);
      if (totalCases === 0 && diem === 0 && leaveDays > 0) return 'leave';
      // Fairly discount target by leave days taken in the period
      const factor = Math.max(0.25, (totalDataDays - leaveDays) / totalDataDays);
      const adjCases = periodTargetCases * factor;
      const adjPoints = periodTargetPoints * factor;
      if (
        (adjCases > 0 && totalCases >= adjCases * 1.4) ||
        (adjPoints > 0 && diem >= adjPoints * 1.4)
      ) {
        return 'exceed';
      }
      if (
        (adjCases > 0 && totalCases >= adjCases) ||
        (adjPoints > 0 && diem >= adjPoints) ||
        (adjCases === 0 && adjPoints === 0 && totalCases > 0)
      ) {
        return 'pass';
      }
      return 'below';
    };

    const result: AggregatedRow[] = [];
    const usedKeys = new Set<string>();

    // First: exact Excel STT order
    excelNames.forEach((name, idx) => {
      const nk = normName(name);
      usedKeys.add(nk);
      const data = accMap.get(nk);
      // Count leave days for Excel staff even if they had 0 scanned rows
      let leaveDays = 0;
      for (const d of rangeDates) {
        if (leaveRecords[d]?.[nk]) leaveDays++;
      }
      const caCuu = data?.caCuu || 0;
      const caBang = data?.caBang || 0;
      const diem = data?.diem || 0;
      result.push({
        stt: idx + 1,
        hoTen: name,
        nameKey: nk,
        inExcel: true,
        workDays: data?.workDays || 0,
        leaveDays,
        gioCoLuong: data?.gioCoLuong || 0,
        caCuu,
        caBang,
        vienPhi: data?.vienPhi || 0,
        cuoc911: data?.cuoc911 || 0,
        diem,
        kpiStatus: computeKpi(caCuu, caBang, diem, leaveDays),
        hasNote: Boolean(staffNotes[nk]),
      });
    });

    // Extra staff outside Excel (always shown if no Excel roster, or if toggle checked)
    if (excelNames.length === 0 || includeExtraStaff) {
      const extras = Array.from(accMap.entries())
        .filter(([nk]) => !usedKeys.has(nk))
        .sort((a, b) => b[1].diem - a[1].diem);
      extras.forEach(([nk, data]) => {
        result.push({
          stt: result.length + 1,
          hoTen: data.hoTen,
          nameKey: nk,
          inExcel: false,
          workDays: data.workDays,
          leaveDays: data.leaveDays,
          gioCoLuong: data.gioCoLuong,
          caCuu: data.caCuu,
          caBang: data.caBang,
          vienPhi: data.vienPhi,
          cuoc911: data.cuoc911,
          diem: data.diem,
          kpiStatus: computeKpi(data.caCuu, data.caBang, data.diem, data.leaveDays),
          hasNote: Boolean(staffNotes[nk]),
        });
      });
    }

    return result;
  }, [
    db?.days,
    db?.leaveRecords,
    db?.staffNotes,
    rangeDates,
    excelNames,
    includeExtraStaff,
    savedDatesInRange.length,
    periodTargetCases,
    periodTargetPoints,
  ]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => r.hoTen.toLowerCase().includes(q));
  }, [rows, search]);

  const summary = useMemo(() => {
    let caCuu = 0;
    let caBang = 0;
    let vienPhi = 0;
    let gioCoLuong = 0;
    let passCount = 0;
    let leaveCount = 0;
    for (const r of rows) {
      caCuu += r.caCuu;
      caBang += r.caBang;
      vienPhi += r.vienPhi;
      gioCoLuong += r.gioCoLuong;
      if (r.kpiStatus === 'exceed' || r.kpiStatus === 'pass') passCount++;
      if (r.kpiStatus === 'leave') leaveCount++;
    }
    return { caCuu, caBang, vienPhi, gioCoLuong, passCount, leaveCount };
  }, [rows]);

  const top3 = useMemo(() => {
    return [...rows]
      .filter((r) => r.diem > 0 || r.caCuu + r.caBang > 0)
      .sort((a, b) => b.diem - a.diem || b.caCuu + b.caBang - (a.caCuu + a.caBang))
      .slice(0, 3);
  }, [rows]);

  const kpiLabel = (status: AggregatedRow['kpiStatus']) => {
    if (status === 'exceed') return 'Vượt KPI';
    if (status === 'pass') return 'Đạt KPI';
    if (status === 'leave') return 'Nghỉ phép';
    return 'Chưa đạt';
  };

  const handleExportExcel = () => {
    const sheetRows = filteredRows.map((r) => ({
      STT: r.stt,
      'Họ tên': r.hoTen,
      'Ngày đi làm': r.workDays,
      'Ngày nghỉ phép': r.leaveDays,
      'Giờ có lương': r.gioCoLuong,
      'Ca cứu': r.caCuu,
      'Băng gạc': r.caBang,
      'Tổng ca': r.caCuu + r.caBang,
      'Viện phí ($)': r.vienPhi,
      'Cuộc 911': r.cuoc911,
      Điểm: r.diem,
      'Đánh giá KPI': kpiLabel(r.kpiStatus),
    }));
    const ws = XLSX.utils.json_to_sheet(sheetRows);
    ws['!cols'] = [
      { wch: 6 },
      { wch: 24 },
      { wch: 12 },
      { wch: 14 },
      { wch: 13 },
      { wch: 10 },
      { wch: 11 },
      { wch: 10 },
      { wch: 15 },
      { wch: 10 },
      { wch: 11 },
      { wch: 14 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'TongKetKPI');
    XLSX.writeFile(wb, `ems-tong-ket-${fromDate}_den_${toDate}.xlsx`);
    showToast(`Đã xuất file Excel Tổng kết (${formatDateVn(fromDate)} → ${formatDateVn(toDate)})!`);
  };

  const handleCopyTsv = () => {
    const header = [
      'STT',
      'Họ tên',
      'Ngày làm',
      'Nghỉ phép',
      'Giờ có lương',
      'Ca cứu',
      'Băng gạc',
      'Viện phí',
      'Cuộc 911',
      'Điểm',
      'KPI',
    ].join('\t');
    const body = filteredRows.map((r) =>
      [
        r.stt,
        r.hoTen,
        r.workDays,
        r.leaveDays,
        r.gioCoLuong,
        r.caCuu,
        r.caBang,
        r.vienPhi,
        r.cuoc911,
        r.diem,
        kpiLabel(r.kpiStatus),
      ].join('\t')
    );
    navigator.clipboard.writeText([header, ...body].join('\n'));
    showToast('Đã copy bảng Tổng kết theo STT — bấm Ctrl+V dán thẳng vào Excel!');
  };

  const buildDiscordSummaryText = () => {
    const medal = ['🥇', '🥈', '🥉'];
    const topLines = top3.map(
      (p, i) =>
        `${medal[i]} **${p.hoTen}** — **${formatNumber(p.diem)} điểm** (${formatNumber(p.caCuu)} ca cứu • ${formatNumber(p.caBang)} băng gạc • ${p.gioCoLuong}h)`
    );
    const fullLines = [...rows]
      .sort((a, b) => b.diem - a.diem)
      .slice(0, 25)
      .map(
        (r, i) =>
          `${i + 1}. **${r.hoTen}** | ${r.caCuu} cứu • ${r.caBang} băng | **${formatNumber(r.diem)}đ** [${kpiLabel(r.kpiStatus)}]`
      );

    return [
      `📅 **Khoảng thời gian:** ${formatDateVn(fromDate)} → ${formatDateVn(toDate)} (${savedDatesInRange.length} ngày có dữ liệu)`,
      `📊 **Tổng toàn đội:** ${formatNumber(summary.caCuu)} ca cứu • ${formatNumber(summary.caBang)} băng gạc • ${formatMoney(summary.vienPhi)} viện phí • ${formatNumber(summary.gioCoLuong)} giờ trực`,
      `🎯 **Chỉ tiêu KPI kỳ này:** ${periodTargetCases} ca hoặc ${periodTargetPoints} điểm (${summary.passCount}/${rows.length} nhân sự đạt)`,
      '',
      topLines.length > 0 ? `🏆 **TOP 3 NHÂN VIÊN XUẤT SẮC**\n${topLines.join('\n')}` : '',
      '',
      `📋 **BẢNG TỔNG KẾT CHI TIẾT**\n${fullLines.join('\n')}`,
    ]
      .filter(Boolean)
      .join('\n');
  };

  const handleCopyDiscord = () => {
    const text = `🏆 **TỔNG KẾT HIỆU SUẤT & KPI EMS (${formatDateVn(fromDate)} → ${formatDateVn(toDate)})**\n\n${buildDiscordSummaryText()}`;
    navigator.clipboard.writeText(text);
    showToast('Đã sao chép bảng Tổng kết & Top 3 gửi Discord!');
  };

  const handleSendDiscord = async () => {
    setSendingDiscord(true);
    try {
      await sendDiscordReportApi({
        title: `🏆 TỔNG KẾT HIỆU SUẤT & KPI EMS (${formatDateVn(fromDate)} → ${formatDateVn(toDate)})`,
        content: buildDiscordSummaryText(),
        color: 0x2563eb,
      });
      showToast('Đã gửi báo cáo Tổng kết & KPI lên Discord thành công!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể gửi lên Discord.');
    } finally {
      setSendingDiscord(false);
    }
  };

  const handleSaveKpi = async () => {
    setSavingKpi(true);
    try {
      await updateKpiTargets(kpiForm);
      setEditingKpi(false);
    } finally {
      setSavingKpi(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header + Range Selector */}
      <section className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-amber-500 via-orange-500 to-rose-500 text-white flex items-center justify-center shadow-md shadow-amber-500/25">
              <Trophy className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-[#0F1B33] tracking-tight">
                Tổng kết hiệu suất &amp; Chấm KPI
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Cộng dồn từ <strong>{formatDateVn(fromDate)}</strong> đến{' '}
                <strong>{formatDateVn(toDate)}</strong> • {savedDatesInRange.length}/{rangeDates.length} ngày có dữ liệu AI
              </p>
            </div>
          </div>

          {/* Preset Pills */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl bg-[#F4F8FE] border border-[#CBD8EC] p-1">
              {(
                [
                  { id: '7d', label: '7 ngày' },
                  { id: 'month', label: 'Tháng này' },
                  { id: '30d', label: '30 ngày' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => applyPreset(item.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                    preset === item.id
                      ? 'bg-[#2563EB] text-white shadow-xs'
                      : 'text-[#475569] hover:text-[#0F1B33]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F4F8FE] border border-[#CBD8EC] text-xs font-bold text-[#0F1B33]">
              <CalendarRange className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
              <input
                type="date"
                value={fromDate}
                onChange={(e) => {
                  if (e.target.value) {
                    setPreset('custom');
                    setFromDate(e.target.value);
                  }
                }}
                className="bg-transparent outline-none tabular-nums cursor-pointer"
              />
              <span className="text-[#94A3B8]">→</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => {
                  if (e.target.value) {
                    setPreset('custom');
                    setToDate(e.target.value);
                  }
                }}
                className="bg-transparent outline-none tabular-nums cursor-pointer"
              />
            </div>
          </div>
        </div>

        {/* KPI Target Bar */}
        <div className="rounded-2xl bg-[#F8FBFF] border border-[#DCE6F5] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          {!editingKpi ? (
            <>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="inline-flex items-center gap-1.5 font-extrabold text-[#1D4ED8]">
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  Chỉ tiêu KPI kỳ này:
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-white border border-[#DCE6F5] font-bold text-[#0F1B33] tabular-nums">
                  ≥ {periodTargetCases} ca <span className="text-[#94A3B8] font-normal">hoặc</span> ≥ {periodTargetPoints} điểm
                </span>
                <span className="text-[#64748B]">
                  (Ngày: {kpi.dailyCases} ca / {kpi.dailyPoints}đ • Tuần: {kpi.weeklyCases} ca / {kpi.weeklyPoints}đ)
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setKpiForm(kpi);
                  setEditingKpi(true);
                }}
                className="px-3 py-1.5 rounded-xl bg-white border border-[#CBD8EC] hover:border-[#2563EB] text-xs font-bold text-[#1D4ED8] transition cursor-pointer"
              >
                Chỉnh chỉ tiêu KPI
              </button>
            </>
          ) : (
            <div className="w-full flex flex-wrap items-end gap-3">
              <div>
                <label className="text-[11px] font-bold text-[#64748B]">Ca / ngày</label>
                <input
                  type="number"
                  min={0}
                  value={kpiForm.dailyCases}
                  onChange={(e) => setKpiForm((f) => ({ ...f, dailyCases: Number(e.target.value) || 0 }))}
                  className="mt-1 w-24 px-2.5 py-1.5 rounded-xl bg-white border border-[#CBD8EC] text-xs font-bold"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-[#64748B]">Điểm / ngày</label>
                <input
                  type="number"
                  min={0}
                  value={kpiForm.dailyPoints}
                  onChange={(e) => setKpiForm((f) => ({ ...f, dailyPoints: Number(e.target.value) || 0 }))}
                  className="mt-1 w-24 px-2.5 py-1.5 rounded-xl bg-white border border-[#CBD8EC] text-xs font-bold"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-[#64748B]">Ca / tuần</label>
                <input
                  type="number"
                  min={0}
                  value={kpiForm.weeklyCases}
                  onChange={(e) => setKpiForm((f) => ({ ...f, weeklyCases: Number(e.target.value) || 0 }))}
                  className="mt-1 w-24 px-2.5 py-1.5 rounded-xl bg-white border border-[#CBD8EC] text-xs font-bold"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-[#64748B]">Điểm / tuần</label>
                <input
                  type="number"
                  min={0}
                  value={kpiForm.weeklyPoints}
                  onChange={(e) => setKpiForm((f) => ({ ...f, weeklyPoints: Number(e.target.value) || 0 }))}
                  className="mt-1 w-24 px-2.5 py-1.5 rounded-xl bg-white border border-[#CBD8EC] text-xs font-bold"
                />
              </div>
              <div className="flex items-center gap-1.5 ml-auto">
                <button
                  type="button"
                  disabled={savingKpi}
                  onClick={handleSaveKpi}
                  className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold cursor-pointer"
                >
                  {savingKpi ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  Lưu KPI
                </button>
                <button
                  type="button"
                  onClick={() => setEditingKpi(false)}
                  className="p-2 rounded-xl bg-white border border-[#CBD8EC] text-[#64748B] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 4 Summary Metric Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="rounded-2xl bg-[#F6F9FD] border border-[#E6EEF8] px-5 py-4">
            <p className="text-xs font-semibold text-[#64748B]">Tổng Ca cứu</p>
            <p className="text-2xl sm:text-3xl font-extrabold text-[#0F1B33] tabular-nums mt-1">
              {formatNumber(summary.caCuu)}
            </p>
          </div>
          <div className="rounded-2xl bg-[#F6F9FD] border border-[#E6EEF8] px-5 py-4">
            <p className="text-xs font-semibold text-[#64748B]">Tổng Băng gạc</p>
            <p className="text-2xl sm:text-3xl font-extrabold text-[#0F1B33] tabular-nums mt-1">
              {formatNumber(summary.caBang)}
            </p>
          </div>
          <div className="rounded-2xl bg-[#F6F9FD] border border-[#E6EEF8] px-5 py-4">
            <p className="text-xs font-semibold text-[#64748B]">Tổng Viện phí</p>
            <p className="text-2xl sm:text-3xl font-extrabold text-[#0F1B33] tabular-nums mt-1">
              {formatMoney(summary.vienPhi)}
            </p>
          </div>
          <div className="rounded-2xl bg-[#F6F9FD] border border-[#E6EEF8] px-5 py-4">
            <p className="text-xs font-semibold text-[#64748B]">Đạt KPI / Tổng nhân sự</p>
            <p className="text-2xl sm:text-3xl font-extrabold text-emerald-600 tabular-nums mt-1">
              {summary.passCount}
              <span className="text-base font-bold text-[#64748B]"> / {rows.length}</span>
            </p>
          </div>
        </div>
      </section>

      {/* Top 3 Podium */}
      {top3.length > 0 && (
        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {top3.map((person, idx) => {
            const rankStyles = [
              'from-amber-400 via-yellow-500 to-orange-500 text-amber-950 ring-amber-300/60',
              'from-slate-300 via-slate-400 to-slate-500 text-slate-900 ring-slate-300/60',
              'from-orange-300 via-amber-600 to-amber-700 text-white ring-orange-300/60',
            ][idx];
            const crown = ['Hạng 1 • Xuất sắc', 'Hạng 2 • Nổi bật', 'Hạng 3 • Ưu tú'][idx];
            return (
              <button
                key={person.nameKey}
                type="button"
                onClick={() => setProfileStaffName(person.hoTen)}
                className="text-left rounded-3xl bg-white border border-[#DCE6F5] hover:border-[#2563EB] shadow-xs hover:shadow-md p-5 transition cursor-pointer group"
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-gradient-to-r ${rankStyles}`}
                  >
                    <Sparkles className="w-3 h-3" /> {crown}
                  </span>
                  <span className="text-xs font-bold text-[#64748B] tabular-nums">
                    {person.workDays} ngày làm
                  </span>
                </div>
                <div className="flex items-center gap-3.5">
                  <div
                    className={`w-12 h-12 rounded-2xl bg-gradient-to-br ${getAvatarGradient(
                      person.hoTen
                    )} text-white text-sm font-extrabold flex items-center justify-center shrink-0 shadow-sm`}
                  >
                    {getInitials(person.hoTen)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-base font-extrabold text-[#0F1B33] group-hover:text-[#2563EB] truncate transition">
                      {person.hoTen}
                    </p>
                    <p className="text-xs text-[#64748B] tabular-nums mt-0.5">
                      {formatNumber(person.caCuu)} cứu • {formatNumber(person.caBang)} băng • {person.gioCoLuong}h
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xl font-extrabold text-[#1D4ED8] tabular-nums">
                      {formatNumber(person.diem)}
                    </p>
                    <p className="text-[10px] font-bold uppercase text-[#64748B]">điểm</p>
                  </div>
                </div>
              </button>
            );
          })}
        </section>
      )}

      {/* Main Aggregated Table */}
      <section className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-56 max-w-sm">
            <Search className="w-4 h-4 text-[#7A8DA8] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm nhân sự trong bảng tổng kết..."
              className="w-full pl-10 pr-4 py-2 rounded-xl border border-[#DCE6F5] bg-[#F8FBFF] focus:bg-white focus:border-[#1D63ED] outline-none text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {excelNames.length > 0 && (
              <button
                type="button"
                onClick={() => setIncludeExtraStaff((v) => !v)}
                className={`px-3 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                  includeExtraStaff
                    ? 'bg-[#2563EB] border-[#2563EB] text-white'
                    : 'bg-white border-[#CBD8EC] text-[#475569] hover:border-[#2563EB]'
                }`}
              >
                {includeExtraStaff ? 'Đang hiện cả tên ngoài Excel' : `Chuẩn ${excelNames.length} STT Excel`}
              </button>
            )}
            <button
              type="button"
              onClick={handleCopyDiscord}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#DCE6F5] bg-white hover:bg-[#F4F8FD] text-[#334155] text-xs font-bold transition cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" /> Copy Discord
            </button>
            <button
              type="button"
              disabled={sendingDiscord}
              onClick={handleSendDiscord}
              title={
                activeRole?.hasDiscordWebhook
                  ? `Gửi thẳng lên Discord kênh của Role "${activeRole.name}"`
                  : 'Cần gắn link Discord Webhook cho Role này trong /admin'
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-55 text-white text-xs font-bold shadow-xs transition cursor-pointer"
            >
              {sendingDiscord ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              Gửi Discord
            </button>
            <button
              type="button"
              onClick={handleCopyTsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold transition cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" /> Copy dán Excel
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> Xuất Excel
            </button>
          </div>
        </div>

        <p className="text-[11px] text-[#64748B]">
          Mẹo: Bấm trực tiếp vào <strong>Họ tên</strong> bất kỳ để xem <strong>Hồ sơ phong độ 7–30 ngày</strong>, số ca trực Bệnh viện/Quán Bar, đánh dấu <strong>Nghỉ phép</strong> hoặc ghi chú nội bộ!
        </p>

        <div className="overflow-x-auto rounded-2xl border border-[#E5EDF8]">
          <table className="w-full text-sm text-left">
            <thead className="bg-[#F6F9FD] border-b border-[#E5EDF8] text-xs font-bold text-[#64748B]">
              <tr>
                <th className="px-3 py-3.5 text-center w-12">STT</th>
                <th className="px-4 py-3.5">Họ tên</th>
                <th className="px-3 py-3.5 text-center">Ngày làm</th>
                <th className="px-3 py-3.5 text-center">Nghỉ phép</th>
                <th className="px-3 py-3.5 text-center">Giờ</th>
                <th className="px-3 py-3.5 text-center">Ca cứu</th>
                <th className="px-3 py-3.5 text-center">Băng gạc</th>
                <th className="px-4 py-3.5 text-right">Viện phí</th>
                <th className="px-3 py-3.5 text-center">Điểm</th>
                <th className="px-4 py-3.5 text-center">Đánh giá KPI</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF2FA]">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-12 text-center text-sm text-[#64748B]">
                    Chưa có dữ liệu hiệu suất nào trong khoảng thời gian này.
                  </td>
                </tr>
              ) : (
                filteredRows.map((r) => (
                  <tr key={r.nameKey} className="hover:bg-[#F8FBFF] transition">
                    <td className="px-3 py-3 text-center text-xs font-extrabold text-[#1D4ED8] tabular-nums">
                      {r.stt}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => setProfileStaffName(r.hoTen)}
                        className="inline-flex items-center gap-2 font-bold text-[#0F1B33] hover:text-[#2563EB] transition cursor-pointer text-left"
                        title="Xem Hồ sơ cá nhân, biểu đồ 7–30 ngày & đánh dấu Nghỉ phép"
                      >
                        <span>{r.hoTen}</span>
                        {r.hasNote && (
                          <span title="Có ghi chú nội bộ">
                            <StickyNote className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                          </span>
                        )}
                      </button>
                    </td>
                    <td className="px-3 py-3 text-center text-xs font-bold text-[#334155] tabular-nums">
                      {r.workDays}
                    </td>
                    <td className="px-3 py-3 text-center">
                      {r.leaveDays > 0 ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold tabular-nums">
                          <CalendarOff className="w-3 h-3" /> {r.leaveDays}
                        </span>
                      ) : (
                        <span className="text-xs text-[#94A3B8]">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-center text-xs font-medium text-[#334155] tabular-nums">
                      {r.gioCoLuong}
                    </td>
                    <td className="px-3 py-3 text-center font-semibold text-[#0F1B33] tabular-nums">
                      {formatNumber(r.caCuu)}
                    </td>
                    <td className="px-3 py-3 text-center font-semibold text-[#0F1B33] tabular-nums">
                      {formatNumber(r.caBang)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-[#0F1B33] tabular-nums">
                      {formatMoney(r.vienPhi)}
                    </td>
                    <td className="px-3 py-3 text-center font-extrabold text-[#1D4ED8] tabular-nums">
                      {formatNumber(r.diem)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      {r.kpiStatus === 'exceed' && (
                        <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-violet-50 border border-violet-200 text-violet-700 text-[11px] font-extrabold">
                          ★ Vượt KPI
                        </span>
                      )}
                      {r.kpiStatus === 'pass' && (
                        <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-extrabold">
                          ✓ Đạt KPI
                        </span>
                      )}
                      {r.kpiStatus === 'leave' && (
                        <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-extrabold">
                          Nghỉ phép
                        </span>
                      )}
                      {r.kpiStatus === 'below' && (
                        <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-extrabold">
                          Chưa đạt
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <StaffProfileModal
        staffName={profileStaffName}
        focusDate={toDate}
        onClose={() => setProfileStaffName(null)}
      />
    </div>
  );
}
