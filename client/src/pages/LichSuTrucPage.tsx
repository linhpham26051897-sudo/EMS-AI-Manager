import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ClipboardList,
  Building2,
  Wine,
  CalendarDays,
  Search,
  RefreshCw,
  Copy,
  ChevronDown,
  ChevronUp,
  ArrowUpRight,
  Trash2,
  Clock,
  Users,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useEmsData } from '../context/EmsDataContext';
import type { DayDutySchedule } from '../types/ems';
import {
  deleteDutyHistoryApi,
  fetchDutySchedulesApi,
} from '../services/api';
import {
  addDaysToDateStr,
  buildDutyDiscordText,
  countDutyStats,
  DUTY_SHIFTS,
  getVietnameseWeekday,
} from '../utils/duty';
import { formatDateVn } from '../utils/format';

type DutyHistoryTab = 'hospital' | 'bar';

interface DutyHistoryEntry {
  kind: DutyHistoryTab;
  date: string;
  slots: Record<string, string[]>;
  updatedAt?: string;
  updatedBy?: string;
  // For hospital -> next week bar date; for bar -> source hospital date
  linkedDate: string;
  isBarOverride?: boolean;
}

function formatDateTimeVn(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function LichSuTrucPage() {
  const { activeRole, showToast } = useEmsData();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<DutyHistoryTab>('hospital');
  const [hospitalMap, setHospitalMap] = useState<Record<string, DayDutySchedule>>({});
  const [barOverrides, setBarOverrides] = useState<Record<string, DayDutySchedule>>({});
  const [hospitalHistoryMap, setHospitalHistoryMap] = useState<Record<string, DayDutySchedule>>({});
  const [barHistoryMap, setBarHistoryMap] = useState<Record<string, DayDutySchedule>>({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterDate, setFilterDate] = useState('');
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [showAll16ByKey, setShowAll16ByKey] = useState<Record<string, boolean>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const loadSchedules = useCallback(async (forceRefresh = true) => {
    setLoading(true);
    try {
      const res = await fetchDutySchedulesApi(forceRefresh);
      setHospitalMap(res.hospital || {});
      setBarOverrides(res.barOverrides || {});
      setHospitalHistoryMap(res.hospitalHistory || {});
      setBarHistoryMap(res.barHistory || {});
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSchedules(true);
  }, [loadSchedules, activeRole?.id]);

  // Build Hospital history list (merged from saved hospitalHistory + active hospital schedules, newest first)
  const hospitalEntries = useMemo<DutyHistoryEntry[]>(() => {
    const merged: Record<string, DayDutySchedule> = {
      ...hospitalHistoryMap,
      ...hospitalMap,
    };
    return Object.entries(merged)
      .filter(([, sched]) => countDutyStats(sched?.slots).filledShifts > 0)
      .map(([date, sched]) => ({
        kind: 'hospital' as const,
        date,
        slots: sched.slots || {},
        updatedAt: sched.updatedAt,
        updatedBy: sched.updatedBy,
        linkedDate: addDaysToDateStr(date, 7),
      }))
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [hospitalMap, hospitalHistoryMap]);

  // Build Bar history list (auto-generated from Hospital +7 days merged with saved barHistory & custom overrides, newest first)
  const barEntries = useMemo<DutyHistoryEntry[]>(() => {
    const byDate = new Map<string, DutyHistoryEntry>();

    for (const h of hospitalEntries) {
      const barDate = h.linkedDate;
      byDate.set(barDate, {
        kind: 'bar',
        date: barDate,
        slots: h.slots,
        updatedAt: h.updatedAt,
        updatedBy: h.updatedBy,
        linkedDate: h.date,
        isBarOverride: false,
      });
    }

    for (const [barDate, sched] of Object.entries(barHistoryMap)) {
      if (countDutyStats(sched?.slots).filledShifts === 0) continue;
      byDate.set(barDate, {
        kind: 'bar',
        date: barDate,
        slots: sched.slots || {},
        updatedAt: sched.updatedAt,
        updatedBy: sched.updatedBy,
        linkedDate: addDaysToDateStr(barDate, -7),
        isBarOverride: true,
      });
    }

    for (const [barDate, sched] of Object.entries(barOverrides)) {
      const st = countDutyStats(sched?.slots);
      if (st.filledShifts === 0) {
        byDate.delete(barDate);
        continue;
      }
      byDate.set(barDate, {
        kind: 'bar',
        date: barDate,
        slots: sched.slots || {},
        updatedAt: sched.updatedAt,
        updatedBy: sched.updatedBy,
        linkedDate: addDaysToDateStr(barDate, -7),
        isBarOverride: true,
      });
    }

    return Array.from(byDate.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [hospitalEntries, barOverrides, barHistoryMap]);

  const totalRegistrations = useMemo(() => {
    const hSum = hospitalEntries.reduce(
      (acc, e) => acc + countDutyStats(e.slots).totalRegistrations,
      0
    );
    const bSum = barEntries.reduce(
      (acc, e) => acc + countDutyStats(e.slots).totalRegistrations,
      0
    );
    return { hSum, bSum };
  }, [hospitalEntries, barEntries]);

  const currentList = activeTab === 'hospital' ? hospitalEntries : barEntries;

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return currentList.filter((entry) => {
      if (filterDate && entry.date !== filterDate) return false;
      if (!q) return true;
      const dateText = `${formatDateVn(entry.date)} ${getVietnameseWeekday(entry.date)} ${entry.date}`.toLowerCase();
      if (dateText.includes(q)) return true;
      for (const names of Object.values(entry.slots)) {
        if (names.some((n) => n.toLowerCase().includes(q))) return true;
      }
      return false;
    });
  }, [currentList, filterDate, search]);

  const isExpanded = (key: string, idx: number) => {
    if (expandedKeys[key] !== undefined) return expandedKeys[key];
    return idx === 0;
  };

  const handleCopyDiscord = (entry: DutyHistoryEntry, onlyFilled = false) => {
    const text = buildDutyDiscordText(entry.kind, entry.date, entry.slots, onlyFilled);
    navigator.clipboard.writeText(text);
    showToast(
      entry.kind === 'hospital'
        ? `Đã sao chép lịch trực Bệnh viện ngày ${formatDateVn(entry.date)}!`
        : `Đã sao chép lịch trực Trạm Quán Bar ngày ${formatDateVn(entry.date)}!`
    );
  };

  const handleDeleteEntry = async (entry: DutyHistoryEntry) => {
    const key = `${entry.kind}-${entry.date}`;
    const confirmText =
      entry.kind === 'hospital'
        ? `Xóa lịch sử trực Bệnh viện ngày ${formatDateVn(entry.date)}?`
        : `Xóa lịch sử trực Trạm Quán Bar ngày ${formatDateVn(entry.date)}?`;
    if (!window.confirm(confirmText)) return;

    setBusyKey(key);
    try {
      const res = await deleteDutyHistoryApi(entry.kind, entry.date);
      setHospitalMap(res.hospital || {});
      setBarOverrides(res.barOverrides || {});
      setHospitalHistoryMap(res.hospitalHistory || {});
      setBarHistoryMap(res.barHistory || {});
      showToast(
        entry.kind === 'hospital'
          ? `Đã xóa lịch sử trực Bệnh viện ngày ${formatDateVn(entry.date)}.`
          : `Đã xóa lịch sử trực Trạm Quán Bar ngày ${formatDateVn(entry.date)}.`
      );
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & KPI Card */}
      <section className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-cyan-600 via-blue-600 to-purple-600 text-white flex items-center justify-center shadow-md shadow-blue-600/20">
              <ClipboardList className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-[#0F1B33] tracking-tight">
                Lịch sử trực Bệnh viện &amp; Trạm Quán Bar
              </h2>
              <p className="text-xs text-[#64748B] flex flex-wrap items-center gap-2 mt-0.5">
                <span>Lưu trữ riêng biệt hoàn toàn với lịch sử Hiệu suất AI</span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
                  <ShieldCheck className="w-3 h-3" /> Tự động lưu an toàn trên đám mây
                </span>
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => loadSchedules(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-[#CBD8EC] hover:border-[#2563EB] text-xs font-bold text-[#334155] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Làm mới
          </button>
        </div>

        {/* 3 KPI Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div className="rounded-2xl bg-[#F4F8FE] border border-[#DCE6F5] px-5 py-4">
            <p className="text-xs font-semibold text-[#64748B] flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-[#2563EB]" />
              Lịch sử trực Bệnh viện
            </p>
            <p className="text-2xl font-extrabold text-[#1D4ED8] tabular-nums mt-1">
              {hospitalEntries.length} ngày
            </p>
            <p className="text-[11px] text-[#64748B] mt-0.5">
              Tổng {totalRegistrations.hSum} lượt đăng ký ca
            </p>
          </div>

          <div className="rounded-2xl bg-[#FAF5FF] border border-purple-200 px-5 py-4">
            <p className="text-xs font-semibold text-purple-700 flex items-center gap-1.5">
              <Wine className="w-3.5 h-3.5 text-purple-600" />
              Lịch sử trực Trạm Quán Bar
            </p>
            <p className="text-2xl font-extrabold text-purple-700 tabular-nums mt-1">
              {barEntries.length} ngày
            </p>
            <p className="text-[11px] text-purple-600/80 mt-0.5">
              Tổng {totalRegistrations.bSum} lượt ca Quán Bar
            </p>
          </div>

          <div className="rounded-2xl bg-[#F6F9FD] border border-[#E6EEF8] px-5 py-4 flex flex-col justify-between gap-2">
            <p className="text-xs font-semibold text-[#64748B]">Thao tác nhanh</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => navigate('/lich-truc-benh-vien')}
                className="px-3 py-1.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold cursor-pointer"
              >
                + Trực Bệnh viện
              </button>
              <button
                type="button"
                onClick={() => navigate('/lich-truc-quan-bar')}
                className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold cursor-pointer"
              >
                + Trực Quán Bar
              </button>
            </div>
          </div>
        </div>

        {/* Dedicated Tabs: Hospital vs Bar + Search & Date Filter */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="inline-flex items-center p-1 rounded-2xl bg-[#F1F5FB] border border-[#DCE6F5]">
            <button
              type="button"
              onClick={() => setActiveTab('hospital')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
                activeTab === 'hospital'
                  ? 'bg-[#2563EB] text-white shadow-xs'
                  : 'text-[#475569] hover:text-[#0F1B33]'
              }`}
            >
              <Building2 className="w-4 h-4" />
              Lịch sử Bệnh viện ({hospitalEntries.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('bar')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
                activeTab === 'bar'
                  ? 'bg-purple-600 text-white shadow-xs'
                  : 'text-[#475569] hover:text-[#0F1B33]'
              }`}
            >
              <Wine className="w-4 h-4" />
              Lịch sử Trạm Quán Bar ({barEntries.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#7A8DA8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm theo tên người trực hoặc ngày..."
                className="pl-8 pr-3 py-2 rounded-xl border border-[#DCE6F5] bg-[#F8FBFF] focus:bg-white focus:border-[#2563EB] outline-none text-xs w-56"
              />
            </div>

            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-[#CBD8EC] text-xs font-bold text-[#0F1B33]">
              <CalendarDays className="w-3.5 h-3.5 text-[#2563EB]" />
              <input
                type="date"
                value={filterDate}
                onChange={(e) => setFilterDate(e.target.value)}
                className="bg-transparent outline-none tabular-nums cursor-pointer"
              />
              {filterDate && (
                <button
                  type="button"
                  onClick={() => setFilterDate('')}
                  className="text-[#64748B] hover:text-rose-600 cursor-pointer"
                  title="Bỏ lọc ngày"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* History Entries List */}
      <div className="space-y-4">
        {filteredList.length === 0 ? (
          <div className="rounded-3xl bg-white border border-[#DCE6F5] p-12 text-center space-y-3">
            <div
              className={`w-12 h-12 mx-auto rounded-2xl flex items-center justify-center ${
                activeTab === 'hospital'
                  ? 'bg-[#EEF4FF] text-[#2563EB]'
                  : 'bg-purple-50 text-purple-600'
              }`}
            >
              {activeTab === 'hospital' ? (
                <Building2 className="w-6 h-6" />
              ) : (
                <Wine className="w-6 h-6" />
              )}
            </div>
            <p className="text-sm font-bold text-[#0F1B33]">
              {activeTab === 'hospital'
                ? 'Chưa có lịch sử trực Bệnh viện nào phù hợp.'
                : 'Chưa có lịch sử trực Trạm Quán Bar nào phù hợp.'}
            </p>
            <button
              type="button"
              onClick={() =>
                navigate(
                  activeTab === 'hospital' ? '/lich-truc-benh-vien' : '/lich-truc-quan-bar'
                )
              }
              className={`px-4 py-2 rounded-xl text-white text-xs font-bold cursor-pointer ${
                activeTab === 'hospital'
                  ? 'bg-[#2563EB] hover:bg-[#1D4ED8]'
                  : 'bg-purple-600 hover:bg-purple-700'
              }`}
            >
              {activeTab === 'hospital'
                ? 'Đi đăng ký Lịch trực Bệnh viện'
                : 'Mở trang Lịch trực Quán Bar'}
            </button>
          </div>
        ) : (
          filteredList.map((entry, idx) => {
            const cardKey = `${entry.kind}-${entry.date}`;
            const expanded = isExpanded(cardKey, idx);
            const showAll16 = Boolean(showAll16ByKey[cardKey]);
            const stats = countDutyStats(entry.slots);
            const weekday = getVietnameseWeekday(entry.date);
            const isHospital = entry.kind === 'hospital';
            const shiftsToRender = showAll16
              ? DUTY_SHIFTS
              : DUTY_SHIFTS.filter((s) => (entry.slots[s.id]?.length || 0) > 0);

            return (
              <article
                key={cardKey}
                className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs overflow-hidden"
              >
                {/* Card Header */}
                <div
                  className={`px-5 py-4 border-b flex flex-wrap items-center justify-between gap-3 ${
                    isHospital
                      ? 'bg-[#F8FBFF] border-[#EAF0FA]'
                      : 'bg-[#FAF5FF] border-purple-100'
                  }`}
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-white text-xs font-extrabold tabular-nums ${
                          isHospital ? 'bg-[#2563EB]' : 'bg-purple-600'
                        }`}
                      >
                        <CalendarDays className="w-3.5 h-3.5" />
                        {weekday} • {formatDateVn(entry.date)}
                      </span>

                      <span className="text-sm font-extrabold text-[#0F1B33]">
                        {isHospital
                          ? `DANH SÁCH TRỰC BỆNH VIỆN THÀNH PHỐ NGÀY ${formatDateVn(entry.date)}`
                          : `DANH SÁCH TRỰC TRẠM QUÁN BAR NGÀY ${formatDateVn(entry.date)}`}
                      </span>

                      {!isHospital && (
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                            entry.isBarOverride
                              ? 'bg-amber-50 border-amber-200 text-amber-800'
                              : 'bg-purple-100 border-purple-200 text-purple-800'
                          }`}
                        >
                          <Sparkles className="w-3 h-3" />
                          {entry.isBarOverride
                            ? 'Đã chỉnh riêng'
                            : `Tự động từ BV ${formatDateVn(entry.linkedDate)}`}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs text-[#64748B]">
                      <span className="inline-flex items-center gap-1 font-bold text-[#0F1B33] tabular-nums">
                        <Clock className="w-3.5 h-3.5 text-[#2563EB]" />
                        {stats.filledShifts} / 16 ca
                      </span>
                      <span className="inline-flex items-center gap-1 font-semibold text-[#0F1B33] tabular-nums">
                        <Users className="w-3.5 h-3.5 text-emerald-600" />
                        {stats.totalRegistrations} lượt ({stats.uniqueStaffCount} người)
                      </span>
                      {entry.updatedAt && (
                        <span>
                          Lưu lúc {formatDateTimeVn(entry.updatedAt)}
                          {entry.updatedBy ? ` bởi ${entry.updatedBy}` : ''}
                        </span>
                      )}
                      {isHospital && (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveTab('bar');
                            setFilterDate(entry.linkedDate);
                          }}
                          className="text-purple-700 font-bold hover:underline cursor-pointer"
                        >
                          → Quán Bar {formatDateVn(entry.linkedDate)}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Card Actions */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        navigate(
                          isHospital
                            ? `/lich-truc-benh-vien?date=${entry.date}`
                            : `/lich-truc-quan-bar?date=${entry.date}`
                        )
                      }
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                        isHospital
                          ? 'bg-[#EEF4FF] hover:bg-[#DCE9FF] text-[#1D4ED8]'
                          : 'bg-purple-100 hover:bg-purple-200 text-purple-800'
                      }`}
                    >
                      Mở chỉnh sửa <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCopyDiscord(entry, false)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#0B1528] hover:bg-[#162747] text-white text-xs font-bold transition cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" /> Copy mẫu
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedKeys((prev) => ({ ...prev, [cardKey]: !expanded }))
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-[#CBD8EC] hover:border-[#2563EB] text-xs font-bold text-[#334155] cursor-pointer"
                    >
                      {expanded ? (
                        <>
                          Thu gọn <ChevronUp className="w-3.5 h-3.5" />
                        </>
                      ) : (
                        <>
                          Xem các ca <ChevronDown className="w-3.5 h-3.5" />
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={busyKey === cardKey}
                      onClick={() => handleDeleteEntry(entry)}
                      className="p-2 rounded-xl text-[#94A3B8] hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer disabled:opacity-50"
                      title="Xóa lịch trực ngày này"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Expanded Shift Breakdown */}
                {expanded && (
                  <div className="p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#64748B]">
                        Chi tiết danh sách ca trực ngày {formatDateVn(entry.date)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setShowAll16ByKey((prev) => ({ ...prev, [cardKey]: !showAll16 }))
                        }
                        className="text-xs font-bold text-[#2563EB] hover:underline cursor-pointer"
                      >
                        {showAll16
                          ? `Chỉ hiện ${stats.filledShifts} ca có người`
                          : 'Hiện đủ cả 16 ca (8h-24h)'}
                      </button>
                    </div>

                    <div className="overflow-x-auto rounded-2xl border border-[#E5EDF8]">
                      <table className="w-full text-sm text-left">
                        <thead className="bg-[#F4F8FD] text-xs font-bold text-[#5E7290]">
                          <tr>
                            <th className="px-4 py-2.5 w-44">Ca trực</th>
                            <th className="px-4 py-2.5">Nhân sự đăng ký</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EDF2FA]">
                          {shiftsToRender.map((shift) => {
                            const names = entry.slots[shift.id] || [];
                            const q = search.trim().toLowerCase();
                            return (
                              <tr key={shift.id} className="hover:bg-[#F8FBFF]">
                                <td className="px-4 py-2.5 font-extrabold text-[#0F1B33] tabular-nums whitespace-nowrap">
                                  {shift.label}
                                </td>
                                <td className="px-4 py-2.5">
                                  {names.length === 0 ? (
                                    <span className="text-xs text-[#94A3B8] italic">Trống</span>
                                  ) : (
                                    <div className="flex flex-wrap gap-1.5">
                                      {names.map((person) => {
                                        const matchSearch =
                                          q && person.toLowerCase().includes(q);
                                        return (
                                          <span
                                            key={person}
                                            className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${
                                              matchSearch
                                                ? 'bg-amber-100 border-amber-400 text-amber-950'
                                                : isHospital
                                                  ? 'bg-[#EEF4FF] border-[#C8DCFF] text-[#0F1B33]'
                                                  : 'bg-purple-50 border-purple-200 text-purple-950'
                                            }`}
                                          >
                                            {person}
                                          </span>
                                        );
                                      })}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}
