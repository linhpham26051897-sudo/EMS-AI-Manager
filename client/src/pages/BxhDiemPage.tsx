import { useCallback, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Award,
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileSpreadsheet,
  Filter,
  Loader2,
  Medal,
  RefreshCw,
  Search,
  Send,
  Trophy,
} from 'lucide-react';
import { useEmsData } from '../context/EmsDataContext';
import type { OndutyDayRecord } from '../types/ems';
import { fetchOndutyApi, sendDiscordReportApi } from '../services/api';
import { normOndutyName } from '../utils/ondutyTime';
import {
  formatDateVn,
  formatMoney,
  formatNumber,
  getAvatarGradient,
  getInitials,
  getTodayDateStr,
  shiftDateStr,
} from '../utils/format';

type RankRange = 'day' | '7d' | 'month' | 'all' | 'custom';
type RankFilterMode = 'all' | 'doctor_intern';

interface RankedPointsRow {
  rank: number;
  stt: number;
  maHieu: string;
  hoTen: string;
  chucVu: string;
  diem: number;
  caCuu: number;
  caBang: number;
  vienPhi: number;
  cuoc911: number;
  gioCoLuong: number;
  activeDays: number;
}

const RANK_FILTER_LS = 'ems_bxh_diem_rank_filter';

function isDoctorOrIntern(chucVu: string): boolean {
  const n = normOndutyName(chucVu);
  return n === 'bac si' || n === 'thuc tap';
}

function buildPointsRankingDiscordText(
  periodLabel: string,
  rows: RankedPointsRow[],
  filterNote: string
): string {
  const medals = ['🥇', '🥈', '🥉'];
  const totalPoints = rows.reduce((s, r) => s + r.diem, 0);
  const lines: string[] = [
    `🏆 **BẢNG XẾP HẠNG ĐIỂM HIỆU SUẤT EMS (${periodLabel})**`,
    `📌 *${filterNote}* • Tổng nhân sự: **${rows.length}** • Tổng điểm: **${formatNumber(totalPoints)}**`,
    '',
  ];
  rows.forEach((r, idx) => {
    const prefix = idx < 3 ? medals[idx] : `**#${r.rank}**`;
    const metaParts = [r.maHieu, r.chucVu].filter(Boolean).join(' • ');
    const metaStr = metaParts ? ` (${metaParts})` : '';
    lines.push(
      `${prefix} **${r.hoTen}**${metaStr} — **${formatNumber(r.diem)} điểm** • Cứu: ${formatNumber(r.caCuu)} | Băng: ${formatNumber(r.caBang)} | 911: ${formatNumber(r.cuoc911)}${
        r.activeDays > 1 ? ` (${r.activeDays} ngày)` : ''
      }`
    );
  });
  return lines.join('\n');
}

function exportPointsRankingExcel(
  fileName: string,
  periodLabel: string,
  rows: RankedPointsRow[]
) {
  const wsData = [
    [`BẢNG XẾP HẠNG ĐIỂM HIỆU SUẤT EMS (${periodLabel})`],
    ['Hạng', 'MÃ HIỆU', 'TÊN INGAME', 'CHỨC VỤ', 'Tổng Điểm', 'Ca cứu', 'Băng gạc', 'Cuộc 911', 'Viện phí ($)', 'Giờ trực', 'Số ngày'],
    ...rows.map((r) => [
      r.rank,
      r.maHieu,
      r.hoTen,
      r.chucVu,
      r.diem,
      r.caCuu,
      r.caBang,
      r.cuoc911,
      r.vienPhi,
      r.gioCoLuong,
      r.activeDays,
    ]),
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(wsData);
  ws['!cols'] = [
    { wch: 7 },
    { wch: 13 },
    { wch: 22 },
    { wch: 16 },
    { wch: 12 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 15 },
    { wch: 10 },
    { wch: 9 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'BXH Diem');
  XLSX.writeFile(wb, fileName);
}

export function BxhDiemPage() {
  const { db, selectedDate, setSelectedDate, activeRole, refresh, showToast } = useEmsData();

  const today = getTodayDateStr();
  const [rankRange, setRankRange] = useState<RankRange>('day');
  const [customFrom, setCustomFrom] = useState<string>(() => shiftDateStr(today, -6));
  const [customTo, setCustomTo] = useState<string>(today);
  const [rankFilter, setRankFilter] = useState<RankFilterMode>(() => {
    const saved = localStorage.getItem(RANK_FILTER_LS);
    return saved === 'doctor_intern' ? 'doctor_intern' : 'all';
  });
  const [search, setSearch] = useState('');
  const [ondutyDays, setOndutyDays] = useState<Record<string, OndutyDayRecord>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [sendingDiscord, setSendingDiscord] = useState(false);

  const loadProfiles = useCallback(async (force = false) => {
    try {
      const res = await fetchOndutyApi(force);
      setOndutyDays(res.days || {});
    } catch {
      // ignore — profiles optional
    }
  }, []);

  useEffect(() => {
    loadProfiles(false);
  }, [loadProfiles, activeRole?.id]);

  const handleToggleRankFilter = (next: RankFilterMode) => {
    setRankFilter(next);
    try {
      localStorage.setItem(RANK_FILTER_LS, next);
    } catch {
      // ignore
    }
  };

  const handleRefreshAll = async () => {
    setRefreshing(true);
    try {
      await Promise.all([refresh(), loadProfiles(true)]);
      showToast('Đã đồng bộ dữ liệu BXH Điểm mới nhất!');
    } finally {
      setRefreshing(false);
    }
  };

  // Build Mã hiệu & Chức vụ lookup from Time Online profiles (newest saved day wins)
  const profileByName = useMemo(() => {
    const map = new Map<string, { maHieu: string; chucVu: string }>();
    const sorted = Object.keys(ondutyDays).sort();
    for (const d of sorted) {
      for (const e of ondutyDays[d]?.entries || []) {
        const k = normOndutyName(e.hoTen);
        if (!k) continue;
        const cur = map.get(k) || { maHieu: '', chucVu: '' };
        if (e.maHieu) cur.maHieu = e.maHieu;
        if (e.chucVu) cur.chucVu = e.chucVu;
        map.set(k, cur);
      }
    }
    return map;
  }, [ondutyDays]);

  const excelOrderMap = useMemo(() => {
    const names = db?.excelFilter?.names || [];
    return new Map(names.map((n, idx) => [normOndutyName(n), idx + 1]));
  }, [db?.excelFilter?.names]);

  const savedDates = useMemo(() => {
    const days = db?.days || {};
    return Object.keys(days)
      .filter((d) => (days[d]?.staff?.length || 0) > 0)
      .sort()
      .reverse();
  }, [db?.days]);

  const { rankingDates, rankingPeriodLabel } = useMemo(() => {
    const days = db?.days || {};
    const allKeys = Object.keys(days)
      .filter((d) => (days[d]?.staff?.length || 0) > 0)
      .sort();

    if (rankRange === 'day') {
      return {
        rankingDates: [selectedDate],
        rankingPeriodLabel: `Ngày ${formatDateVn(selectedDate)}`,
      };
    }
    if (rankRange === '7d') {
      const from = shiftDateStr(selectedDate, -6);
      return {
        rankingDates: allKeys.filter((d) => d >= from && d <= selectedDate),
        rankingPeriodLabel: `7 ngày (${formatDateVn(from)} → ${formatDateVn(selectedDate)})`,
      };
    }
    if (rankRange === 'month') {
      const ym = selectedDate.slice(0, 7);
      return {
        rankingDates: allKeys.filter((d) => d.startsWith(ym)),
        rankingPeriodLabel: `Tháng ${selectedDate.slice(5, 7)}/${selectedDate.slice(0, 4)}`,
      };
    }
    if (rankRange === 'custom') {
      const s = customFrom <= customTo ? customFrom : customTo;
      const e = customFrom <= customTo ? customTo : customFrom;
      return {
        rankingDates: allKeys.filter((d) => d >= s && d <= e),
        rankingPeriodLabel: `${formatDateVn(s)} → ${formatDateVn(e)}`,
      };
    }
    return {
      rankingDates: allKeys,
      rankingPeriodLabel:
        allKeys.length > 0
          ? `Tất cả ${allKeys.length} ngày (${formatDateVn(allKeys[0])} → ${formatDateVn(allKeys[allKeys.length - 1])})`
          : 'Tất cả ngày đã lưu',
    };
  }, [db?.days, rankRange, selectedDate, customFrom, customTo]);

  // Aggregate & Rank by Điểm from HIGH to LOW!
  const { rankedRows, excludedCount } = useMemo(() => {
    const days = db?.days || {};
    const acc = new Map<
      string,
      {
        stt: number;
        maHieu: string;
        hoTen: string;
        chucVu: string;
        diem: number;
        caCuu: number;
        caBang: number;
        vienPhi: number;
        cuoc911: number;
        gioCoLuong: number;
        activeDays: number;
      }
    >();

    for (const d of rankingDates) {
      const staff = days[d]?.staff || [];
      const seenInDay = new Set<string>();
      for (const s of staff) {
        const cleanName = String(s.hoTen || '').trim();
        if (!cleanName) continue;
        const k = normOndutyName(cleanName);
        const prof = profileByName.get(k);
        let item = acc.get(k);
        if (!item) {
          item = {
            stt: excelOrderMap.get(k) || 999,
            maHieu: prof?.maHieu || '',
            hoTen: cleanName,
            chucVu: prof?.chucVu || '',
            diem: 0,
            caCuu: 0,
            caBang: 0,
            vienPhi: 0,
            cuoc911: 0,
            gioCoLuong: 0,
            activeDays: 0,
          };
          acc.set(k, item);
        }
        const diem = Number(s.diem) || 0;
        const caCuu = Number(s.caCuu) || 0;
        const caBang = Number(s.caBang) || 0;
        const vienPhi = Number(s.vienPhi) || 0;
        const cuoc911 = Number(s.cuoc911) || 0;
        const gioCoLuong = Number(s.gioCoLuong) || 0;

        item.diem += diem;
        item.caCuu += caCuu;
        item.caBang += caBang;
        item.vienPhi += vienPhi;
        item.cuoc911 += cuoc911;
        item.gioCoLuong += gioCoLuong;
        if (!seenInDay.has(k) && (diem > 0 || caCuu > 0 || caBang > 0 || gioCoLuong > 0)) {
          seenInDay.add(k);
          item.activeDays++;
        }
      }
    }

    const allList = Array.from(acc.values());
    const eligible =
      rankFilter === 'doctor_intern'
        ? allList.filter((item) => isDoctorOrIntern(item.chucVu))
        : allList;
    const hidden = allList.length - eligible.length;

    const sorted = eligible.sort(
      (a, b) => b.diem - a.diem || b.caCuu - a.caCuu || b.caBang - a.caBang || a.stt - b.stt
    );

    return {
      rankedRows: sorted.map((item, idx) => ({ ...item, rank: idx + 1 })),
      excludedCount: hidden,
    };
  }, [db?.days, rankingDates, profileByName, excelOrderMap, rankFilter]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rankedRows;
    return rankedRows.filter(
      (r) =>
        r.hoTen.toLowerCase().includes(q) ||
        r.maHieu.toLowerCase().includes(q) ||
        r.chucVu.toLowerCase().includes(q)
    );
  }, [rankedRows, search]);

  const totalPoints = useMemo(() => rankedRows.reduce((s, r) => s + r.diem, 0), [rankedRows]);
  const totalCaCuu = useMemo(() => rankedRows.reduce((s, r) => s + r.caCuu, 0), [rankedRows]);
  const totalCaBang = useMemo(() => rankedRows.reduce((s, r) => s + r.caBang, 0), [rankedRows]);
  const top1Points = Math.max(1, rankedRows[0]?.diem || 1);
  const top3 = useMemo(() => rankedRows.filter((r) => r.diem > 0).slice(0, 3), [rankedRows]);

  const filterNote =
    rankFilter === 'doctor_intern' ? 'Chỉ tính Bác Sĩ & Thực Tập' : 'Tất cả chức vụ';

  const handleCopyTsv = () => {
    const header = [
      'Hạng',
      'MÃ HIỆU',
      'TÊN INGAME',
      'CHỨC VỤ',
      'Tổng Điểm',
      'Ca cứu',
      'Băng gạc',
      '911',
      'Viện phí',
      'Số ngày',
    ].join('\t');
    const body = rankedRows.map((r) =>
      [r.rank, r.maHieu, r.hoTen, r.chucVu, r.diem, r.caCuu, r.caBang, r.cuoc911, r.vienPhi, r.activeDays].join('\t')
    );
    navigator.clipboard.writeText([header, ...body].join('\n'));
    showToast('Đã copy BXH Điểm từ cao xuống thấp — bấm Ctrl+V dán vào Excel!');
  };

  const handleCopyDiscord = () => {
    const text = buildPointsRankingDiscordText(rankingPeriodLabel, rankedRows, filterNote);
    navigator.clipboard.writeText(text);
    showToast(`Đã sao chép BXH Điểm (${rankingPeriodLabel}) gửi Discord!`);
  };

  const handleSendDiscord = async () => {
    if (!rankedRows.length) return;
    setSendingDiscord(true);
    try {
      const content = buildPointsRankingDiscordText(rankingPeriodLabel, rankedRows, filterNote);
      await sendDiscordReportApi({
        title: `🏆 BẢNG XẾP HẠNG ĐIỂM EMS • ${rankingPeriodLabel}`,
        content,
        color: 0xf59e0b,
        channel: 'points',
      });
      showToast(`Đã gửi BXH Điểm (${rankingPeriodLabel}) vào kênh Discord BXH Điểm riêng thành công!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể gửi lên Discord.');
    } finally {
      setSendingDiscord(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <section className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-amber-400 via-orange-500 to-rose-500 text-white flex items-center justify-center shadow-md shadow-amber-500/25 shrink-0">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-[#0F1B33] tracking-tight">
                Bảng Xếp Hạng Điểm (Cao → Thấp)
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Xếp hạng riêng theo Điểm hiệu suất từ kết quả quét AI • Kênh gửi Discord tách riêng hoàn toàn với Lịch trực &amp; BXH Time
              </p>
            </div>
          </div>

          {/* Date Picker & Refresh */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-xl bg-[#F4F8FE] border border-[#CBD8EC] p-1">
              <button
                type="button"
                onClick={() => setSelectedDate(shiftDateStr(selectedDate, -1))}
                className="p-1.5 rounded-lg hover:bg-white text-[#475569] transition cursor-pointer"
                title="Ngày hôm trước"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-extrabold text-[#0F1B33] cursor-pointer">
                <CalendarDays className="w-3.5 h-3.5 text-[#2563EB]" />
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                  className="bg-transparent outline-none tabular-nums cursor-pointer"
                />
              </label>
              <button
                type="button"
                onClick={() => setSelectedDate(shiftDateStr(selectedDate, 1))}
                className="p-1.5 rounded-lg hover:bg-white text-[#475569] transition cursor-pointer"
                title="Ngày hôm sau"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setSelectedDate(getTodayDateStr())}
              className="px-3 py-2 rounded-xl bg-white border border-[#CBD8EC] hover:border-[#2563EB] text-xs font-bold text-[#334155] cursor-pointer"
            >
              Hôm nay
            </button>
            <button
              type="button"
              disabled={refreshing}
              onClick={handleRefreshAll}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#CBD8EC] hover:border-[#2563EB] text-xs font-bold text-[#334155] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Đồng bộ
            </button>
          </div>
        </div>

        {/* Range & Rank Filter Bar */}
        <div className="rounded-2xl bg-[#F8FBFF] border border-[#DCE6F5] p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex flex-wrap rounded-xl bg-white border border-[#CBD8EC] p-1">
              {(
                [
                  { id: 'day', label: 'Ngày này' },
                  { id: '7d', label: '7 ngày' },
                  { id: 'month', label: 'Tháng này' },
                  { id: 'all', label: 'Tất cả' },
                  { id: 'custom', label: 'Tùy chọn' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setRankRange(opt.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                    rankRange === opt.id
                      ? 'bg-[#2563EB] text-white shadow-xs'
                      : 'text-[#475569] hover:text-[#0F1B33]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {rankRange === 'custom' && (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white border border-[#CBD8EC] text-xs font-bold text-[#0F1B33]">
                <CalendarRange className="w-3.5 h-3.5 text-[#2563EB]" />
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => e.target.value && setCustomFrom(e.target.value)}
                  className="bg-transparent outline-none tabular-nums cursor-pointer"
                />
                <span className="text-[#94A3B8]">→</span>
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => e.target.value && setCustomTo(e.target.value)}
                  className="bg-transparent outline-none tabular-nums cursor-pointer"
                />
              </div>
            )}
          </div>

          {/* Rank Filter Toggle */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold text-[#64748B] inline-flex items-center gap-1">
              <Filter className="w-3.5 h-3.5" /> Lọc chức vụ:
            </span>
            <div className="inline-flex rounded-xl bg-white border border-[#CBD8EC] p-1">
              <button
                type="button"
                onClick={() => handleToggleRankFilter('all')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                  rankFilter === 'all'
                    ? 'bg-[#0B1528] text-white shadow-xs'
                    : 'text-[#475569] hover:text-[#0F1B33]'
                }`}
              >
                Tất cả
              </button>
              <button
                type="button"
                onClick={() => handleToggleRankFilter('doctor_intern')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                  rankFilter === 'doctor_intern'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-[#475569] hover:text-[#0F1B33]'
                }`}
              >
                Chỉ Bác Sĩ &amp; Thực Tập
              </button>
            </div>
          </div>
        </div>

        {/* Saved Date Chips */}
        {savedDates.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-[#64748B] mr-1">Ngày đã quét AI:</span>
            {savedDates.slice(0, 10).map((d) => {
              const cnt = db?.days?.[d]?.staff?.length || 0;
              const active = d === selectedDate;
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => {
                    setSelectedDate(d);
                    setRankRange('day');
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer tabular-nums ${
                    active
                      ? 'bg-[#2563EB] text-white border-[#2563EB]'
                      : 'bg-white text-[#475569] border-[#DCE6F5] hover:border-[#2563EB]'
                  }`}
                >
                  {formatDateVn(d)} ({cnt})
                </button>
              );
            })}
          </div>
        )}

        {/* 4 Summary Stat Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="rounded-2xl bg-[#F6F9FD] border border-[#E6EEF8] px-4 py-3.5">
            <p className="text-xs font-semibold text-[#64748B]">Tổng Điểm ({rankingPeriodLabel})</p>
            <p className="text-2xl font-extrabold text-amber-600 tabular-nums mt-1">
              {formatNumber(totalPoints)}
            </p>
          </div>
          <div className="rounded-2xl bg-[#F6F9FD] border border-[#E6EEF8] px-4 py-3.5">
            <p className="text-xs font-semibold text-[#64748B]">Tổng Ca cứu</p>
            <p className="text-2xl font-extrabold text-rose-600 tabular-nums mt-1">
              {formatNumber(totalCaCuu)}
            </p>
          </div>
          <div className="rounded-2xl bg-[#F6F9FD] border border-[#E6EEF8] px-4 py-3.5">
            <p className="text-xs font-semibold text-[#64748B]">Tổng Băng gạc</p>
            <p className="text-2xl font-extrabold text-emerald-600 tabular-nums mt-1">
              {formatNumber(totalCaBang)}
            </p>
          </div>
          <div className="rounded-2xl bg-[#F6F9FD] border border-[#E6EEF8] px-4 py-3.5">
            <p className="text-xs font-semibold text-[#64748B]">Top 1 Điểm</p>
            <p className="text-base font-extrabold text-[#0F1B33] truncate mt-1">
              {top3[0] ? top3[0].hoTen : '—'}
            </p>
            <p className="text-xs font-bold text-amber-600 tabular-nums">
              {top3[0] ? `${formatNumber(top3[0].diem)} điểm` : 'Chưa có dữ liệu'}
            </p>
          </div>
        </div>
      </section>

      {/* Main Points Ranking Card */}
      <section className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-[#EAF0FA]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-amber-400 via-orange-500 to-rose-500 text-white flex items-center justify-center shadow-sm shrink-0">
              <Trophy className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-extrabold text-[#0F1B33]">
                BXH Điểm Hiệu Suất • {rankingPeriodLabel}
              </h3>
              <p className="text-xs text-[#64748B]">
                {rankedRows.length} nhân sự •{' '}
                <span className="font-bold text-amber-600">{filterNote}</span>
                {excludedCount > 0 && (
                  <span className="text-[#94A3B8] ml-1.5">
                    (đã ẩn {excludedCount} chức vụ khác)
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-48">
              <Search className="w-3.5 h-3.5 text-[#7A8DA8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm tên, mã hiệu..."
                className="w-full pl-8 pr-3 py-2 rounded-xl border border-[#DCE6F5] bg-[#F8FBFF] focus:bg-white focus:border-[#2563EB] outline-none text-xs"
              />
            </div>

            {rankedRows.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleCopyTsv}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 text-xs font-bold cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy Excel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    exportPointsRankingExcel(
                      `ems-bxh-diem-${selectedDate}.xlsx`,
                      rankingPeriodLabel,
                      rankedRows
                    );
                    showToast(`Đã xuất Excel BXH Điểm (${rankingPeriodLabel})!`);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" /> Xuất Excel
                </button>
                <button
                  type="button"
                  onClick={handleCopyDiscord}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 text-xs font-bold cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy Discord
                </button>
                <button
                  type="button"
                  disabled={sendingDiscord}
                  onClick={handleSendDiscord}
                  title="Gửi vào kênh Discord riêng dành cho BXH Điểm (cài đặt trong /admin → Quản lý Role)"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 disabled:opacity-60 text-white text-xs font-extrabold shadow-xs cursor-pointer"
                >
                  {sendingDiscord ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  Gửi Discord (Kênh Điểm)
                </button>
              </>
            )}
          </div>
        </div>

        {/* Top 3 Podium Cards */}
        {top3.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {top3.map((person, idx) => {
              const badgeStyle = [
                'from-amber-400 via-yellow-500 to-orange-500 text-amber-950',
                'from-slate-300 via-slate-400 to-slate-500 text-slate-900',
                'from-orange-300 via-amber-600 to-amber-700 text-white',
              ][idx];
              const title = ['Hạng 1 • Dẫn đầu Điểm', 'Hạng 2 • Á quân', 'Hạng 3 • Top 3'][idx];
              return (
                <div
                  key={person.hoTen}
                  className="rounded-2xl bg-[#F8FBFF] border border-[#DCE6F5] p-4 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-gradient-to-r ${badgeStyle}`}
                    >
                      <Medal className="w-3 h-3" /> {title}
                    </span>
                    {person.maHieu && (
                      <span className="text-[11px] font-mono font-bold text-[#64748B]">
                        {person.maHieu}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-11 h-11 rounded-2xl bg-gradient-to-br ${getAvatarGradient(person.hoTen)} text-white font-extrabold text-sm flex items-center justify-center shadow-sm shrink-0`}
                    >
                      {getInitials(person.hoTen)}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-extrabold text-[#0F1B33] truncate">
                        {person.hoTen}
                      </p>
                      <p className="text-xs font-semibold text-[#64748B]">
                        {person.chucVu || 'Nhân sự EMS'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-end justify-between pt-2 border-t border-[#E6EEF8]">
                    <div>
                      <p className="text-[10px] font-bold uppercase text-[#64748B]">Tổng Điểm</p>
                      <p className="text-xl font-black text-amber-600 tabular-nums">
                        {formatNumber(person.diem)}
                      </p>
                    </div>
                    <div className="text-right text-[11px] font-semibold text-[#475569] tabular-nums">
                      <p>
                        Cứu <strong className="text-rose-600">{formatNumber(person.caCuu)}</strong> • Băng{' '}
                        <strong className="text-emerald-600">{formatNumber(person.caBang)}</strong>
                      </p>
                      <p className="text-[#64748B]">
                        911: {formatNumber(person.cuoc911)} • {person.activeDays} ngày
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Full High -> Low Points Table */}
        {filteredRows.length === 0 ? (
          <div className="rounded-2xl border-2 border-dashed border-[#CBD8EC] bg-[#F8FBFF] py-12 px-6 text-center space-y-2">
            <Award className="w-10 h-10 text-amber-500 mx-auto opacity-80" />
            <p className="text-sm font-extrabold text-[#0F1B33]">
              Chưa có dữ liệu điểm cho {rankingPeriodLabel}
            </p>
            <p className="text-xs text-[#64748B]">
              {rankFilter === 'doctor_intern' && excludedCount > 0
                ? 'Đang bật lọc "Chỉ Bác Sĩ & Thực Tập" — hãy gắn chức vụ ở trang Time Online hoặc chuyển sang "Tất cả".'
                : 'Hãy quét video/ảnh AI ở Trang chủ để hệ thống tự tổng hợp & xếp hạng Điểm tại đây!'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-[#E5EDF8]">
            <table className="w-full text-sm text-left">
              <thead className="bg-[#F6F9FD] border-b border-[#E5EDF8] text-xs font-bold text-[#64748B]">
                <tr>
                  <th className="px-3 py-3 text-center w-16">Hạng</th>
                  <th className="px-3 py-3 w-28">MÃ HIỆU</th>
                  <th className="px-3 py-3 min-w-44">TÊN INGAME</th>
                  <th className="px-3 py-3 w-32">CHỨC VỤ</th>
                  <th className="px-3 py-3 min-w-44">Tổng Điểm</th>
                  <th className="px-3 py-3 text-center w-24">Ca cứu</th>
                  <th className="px-3 py-3 text-center w-24">Băng gạc</th>
                  <th className="px-3 py-3 text-center w-20">911</th>
                  <th className="px-3 py-3 text-right w-32">Viện phí</th>
                  <th className="px-3 py-3 text-center w-20">Ngày</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF2FA]">
                {filteredRows.map((row) => {
                  const pct = Math.min(100, Math.round((row.diem / top1Points) * 100));
                  const rankBadge =
                    row.rank === 1
                      ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-amber-950'
                      : row.rank === 2
                        ? 'bg-gradient-to-r from-slate-300 to-slate-400 text-slate-900'
                        : row.rank === 3
                          ? 'bg-gradient-to-r from-orange-400 to-amber-600 text-white'
                          : 'bg-[#EEF4FF] text-[#1D4ED8]';

                  return (
                    <tr key={row.hoTen} className="hover:bg-[#F8FBFF] transition">
                      <td className="px-3 py-2.5 text-center">
                        <span
                          className={`inline-flex items-center justify-center w-7 h-7 rounded-xl text-xs font-black tabular-nums ${rankBadge}`}
                        >
                          {row.rank}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs font-bold text-[#475569]">
                        {row.maHieu || '—'}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`w-8 h-8 rounded-xl bg-gradient-to-br ${getAvatarGradient(row.hoTen)} text-white text-[11px] font-extrabold flex items-center justify-center shrink-0`}
                          >
                            {getInitials(row.hoTen)}
                          </div>
                          <span className="font-extrabold text-[#0F1B33] text-xs sm:text-sm">
                            {row.hoTen}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-xs font-semibold text-[#475569]">
                        {row.chucVu || '—'}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-black text-amber-600 tabular-nums text-sm">
                              {formatNumber(row.diem)}
                            </span>
                            <span className="text-[10px] font-bold text-[#94A3B8] tabular-nums">
                              {pct}%
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-[#E6EEF8] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-amber-400 via-orange-500 to-rose-500"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-center font-bold text-rose-600 tabular-nums">
                        {formatNumber(row.caCuu)}
                      </td>
                      <td className="px-3 py-2.5 text-center font-bold text-emerald-600 tabular-nums">
                        {formatNumber(row.caBang)}
                      </td>
                      <td className="px-3 py-2.5 text-center font-semibold text-[#475569] tabular-nums">
                        {formatNumber(row.cuoc911)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-xs font-bold text-[#334155] tabular-nums">
                        {formatMoney(row.vienPhi)}
                      </td>
                      <td className="px-3 py-2.5 text-center text-xs font-bold text-[#64748B] tabular-nums">
                        {row.activeDays}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
