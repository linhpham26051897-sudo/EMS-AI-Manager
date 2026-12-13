import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  History,
  Film,
  Image as ImageIcon,
  Search,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  Copy,
  Trash2,
  ArrowUpRight,
  RotateCcw,
  Users,
  Clock,
  FileText,
  ShieldCheck,
} from 'lucide-react';
import { useEmsData } from '../context/EmsDataContext';
import type { AIExtractedStaff, ScanHistoryItem } from '../types/ems';
import { buildExcelTsvCopy, exportStaffToExcel } from '../utils/excel';
import { formatDateVn, formatMoney, formatNumber, getTodayDateStr } from '../utils/format';

function normalizeKey(s: string): string {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

interface AlignedHistoryRow {
  stt: number;
  missing: boolean;
  row: AIExtractedStaff;
}

function buildAlignedHistoryRows(
  snapshot: AIExtractedStaff[],
  excelNames: string[]
): AlignedHistoryRow[] {
  if (!snapshot.length) return [];
  if (!excelNames.length) {
    return snapshot.map((row, idx) => ({
      stt: idx + 1,
      missing:
        row.caCuu === 0 &&
        row.caBang === 0 &&
        row.gioCoLuong === 0 &&
        row.vienPhi === 0 &&
        row.cuoc911 === 0 &&
        row.diem === 0 &&
        Boolean(row.ghiChu?.includes('Chưa thấy')),
      row,
    }));
  }

  const byKey = new Map(snapshot.map((r) => [normalizeKey(r.hoTen), r]));
  const usedKeys = new Set<string>();
  const rows: AlignedHistoryRow[] = excelNames.map((targetName, idx) => {
    const k = normalizeKey(targetName);
    const found = byKey.get(k);
    if (found) {
      usedKeys.add(k);
      const isZeroMissing =
        found.caCuu === 0 &&
        found.caBang === 0 &&
        found.gioCoLuong === 0 &&
        found.vienPhi === 0 &&
        found.cuoc911 === 0 &&
        found.diem === 0 &&
        Boolean(found.ghiChu?.includes('Chưa thấy'));
      return {
        stt: idx + 1,
        missing: isZeroMissing,
        row: { ...found, hoTen: targetName },
      };
    }
    return {
      stt: idx + 1,
      missing: true,
      row: {
        hoTen: targetName,
        gioCoLuong: 0,
        caCuu: 0,
        caBang: 0,
        vienPhi: 0,
        cuoc911: 0,
        diem: 0,
        ghiChu: 'Chưa thấy trên video (0)',
      },
    };
  });

  for (const extra of snapshot) {
    const k = normalizeKey(extra.hoTen);
    if (!usedKeys.has(k)) {
      rows.push({ stt: rows.length + 1, missing: false, row: extra });
    }
  }

  return rows;
}

export function LichSuPage() {
  const { db, availableDates, setSelectedDate, applyAnalysis, deleteScan, showToast } = useEmsData();
  const navigate = useNavigate();

  const today = getTodayDateStr();
  const [filterMode, setFilterMode] = useState<'today' | 'all' | 'date'>('today');
  const [filterDate, setFilterDate] = useState<string>(today);
  const [search, setSearch] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const history = db?.scanHistory || [];
  const activeExcelNames = useMemo(
    () => (db?.excelFilter?.enabled && db.excelFilter.names.length > 0 ? db.excelFilter.names : []),
    [db?.excelFilter]
  );

  const todayCount = useMemo(
    () => history.filter((item) => item.recordDate === today).length,
    [history, today]
  );

  const filteredHistory = useMemo(() => {
    const q = search.trim().toLowerCase();
    return history.filter((item) => {
      if (filterMode === 'today' && item.recordDate !== today) return false;
      if (filterMode === 'date' && item.recordDate !== filterDate) return false;
      if (!q) return true;
      const inFile = item.fileName.toLowerCase().includes(q);
      const inSummary = item.summary.toLowerCase().includes(q);
      const inStaff = (item.staffSnapshot || []).some((s) => s.hoTen.toLowerCase().includes(q));
      return inFile || inSummary || inStaff;
    });
  }, [history, filterMode, filterDate, today, search]);

  const isExpanded = (item: ScanHistoryItem, idx: number) => {
    if (expandedIds[item.id] !== undefined) return expandedIds[item.id];
    // Auto-expand the newest entry so the user sees today's performance immediately
    return idx === 0;
  };

  const toggleExpand = (id: string, current: boolean) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !current }));
  };

  const handleOpenInHieuSuat = (dateStr: string) => {
    setSelectedDate(dateStr);
    navigate('/hieu-suat');
  };

  const handleRestoreSnapshot = async (item: ScanHistoryItem) => {
    const rawSnapshot = item.staffSnapshot || [];
    if (!rawSnapshot.length) {
      showToast('Bản ghi cũ này chưa lưu chi tiết bảng nhân sự để khôi phục.');
      return;
    }
    const aligned = buildAlignedHistoryRows(rawSnapshot, activeExcelNames).map((x) => x.row);
    if (
      !window.confirm(
        `Khôi phục lại bảng hiệu suất gồm ${aligned.length} nhân sự từ lần chạy "${item.fileName}" về Ngày ${formatDateVn(
          item.recordDate
        )}?`
      )
    ) {
      return;
    }
    setRestoringId(item.id);
    try {
      await applyAnalysis({
        recordDate: item.recordDate,
        mode: 'replace',
        fileName: `Khôi phục: ${item.fileName}`,
        mediaType: item.mediaType,
        result: {
          modelUsed: item.modelUsed,
          framesAnalyzed: null,
          summary: item.summary,
          detailedDescription: item.detailedDescription,
          detectedItems: item.detectedItems || [],
          overview: item.overview || { caCuu: null, caBang: null, vienPhi: null, gioTruc: null },
          staff: aligned,
        },
      });
    } finally {
      setRestoringId(null);
    }
  };

  const handleExportRunExcel = (item: ScanHistoryItem) => {
    const rows = item.staffSnapshot || db?.days?.[item.recordDate]?.staff || [];
    if (!rows.length) {
      showToast('Không có dữ liệu bảng trong bản ghi này để xuất Excel.');
      return;
    }
    exportStaffToExcel({
      filename: `ems-lich-su-${item.recordDate}-${item.id.slice(-4)}.xlsx`,
      mode: 'hieu-suat',
      staff: rows,
      excelTargetNames: activeExcelNames,
    });
    showToast(`Đã xuất Excel lần chạy ngày ${formatDateVn(item.recordDate)} đủ ${activeExcelNames.length || rows.length} STT!`);
  };

  const handleCopyRunTsv = (item: ScanHistoryItem) => {
    const rows = item.staffSnapshot || db?.days?.[item.recordDate]?.staff || [];
    if (!rows.length) {
      showToast('Không có dữ liệu bảng trong bản ghi này.');
      return;
    }
    const tsv = buildExcelTsvCopy({
      mode: 'hieu-suat',
      staff: rows,
      excelTargetNames: activeExcelNames,
      includeHeader: true,
    });
    navigator.clipboard.writeText(tsv);
    showToast('Đã copy bảng theo đúng STT — mở Excel và nhấn Ctrl+V!');
  };

  return (
    <div className="space-y-6">
      {/* Summary Header Card */}
      <section className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-indigo-600 to-blue-600 text-white flex items-center justify-center shadow-md shadow-indigo-500/20">
              <History className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-2xl font-extrabold text-[#0F1B33] tracking-tight">
                Lịch sử chạy hiệu suất AI
              </h2>
              <p className="text-xs text-[#64748B] flex flex-wrap items-center gap-2 mt-0.5">
                <span>Lưu lại toàn bộ kết quả hiệu suất mỗi lần AI quét theo từng ngày</span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
                  <ShieldCheck className="w-3 h-3" /> Tự động lưu an toàn, không bị mất
                </span>
              </p>
            </div>
          </div>

          {/* Filter Pills: Today | All | Specific Date */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center p-1 rounded-2xl bg-[#F1F5FB] border border-[#DCE6F5]">
              <button
                type="button"
                onClick={() => setFilterMode('today')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  filterMode === 'today'
                    ? 'bg-[#2563EB] text-white shadow-xs'
                    : 'text-[#475569] hover:text-[#0F1B33]'
                }`}
              >
                Hôm nay ({todayCount})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('all')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  filterMode === 'all'
                    ? 'bg-[#2563EB] text-white shadow-xs'
                    : 'text-[#475569] hover:text-[#0F1B33]'
                }`}
              >
                Tất cả ({history.length})
              </button>
            </div>

            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white border border-[#CBD8EC] hover:border-[#2563EB] text-xs font-bold text-[#0F1B33] cursor-pointer">
              <CalendarDays className="w-3.5 h-3.5 text-[#2563EB]" />
              <input
                type="date"
                value={filterDate}
                onChange={(e) => {
                  if (e.target.value) {
                    setFilterDate(e.target.value);
                    setFilterMode('date');
                  }
                }}
                className="bg-transparent outline-none tabular-nums cursor-pointer"
              />
            </label>
          </div>
        </div>

        {/* 3 Quick Stats */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div className="rounded-2xl bg-[#F4F8FE] border border-[#DCE6F5] px-5 py-4">
            <p className="text-xs font-semibold text-[#64748B]">Lần chạy hôm nay ({formatDateVn(today)})</p>
            <p className="text-2xl font-extrabold text-[#1D4ED8] tabular-nums mt-1">{todayCount} lần</p>
          </div>
          <div className="rounded-2xl bg-[#F6F9FD] border border-[#E6EEF8] px-5 py-4">
            <p className="text-xs font-semibold text-[#64748B]">Tổng số lần đã lưu lịch sử</p>
            <p className="text-2xl font-extrabold text-[#0F1B33] tabular-nums mt-1">{history.length} lần</p>
          </div>
          <div className="rounded-2xl bg-[#F6F9FD] border border-[#E6EEF8] px-5 py-4">
            <p className="text-xs font-semibold text-[#64748B]">Số ngày đã có dữ liệu EMS</p>
            <p className="text-2xl font-extrabold text-emerald-700 tabular-nums mt-1">
              {availableDates.length} ngày
            </p>
          </div>
        </div>

        {/* Search bar */}
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-[#7A8DA8] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo tên nhân sự, tên video/ảnh hoặc nội dung..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#DCE6F5] bg-[#F8FBFF] focus:bg-white focus:border-[#2563EB] outline-none text-sm"
          />
        </div>
      </section>

      {/* History List */}
      <div className="space-y-4">
        {filteredHistory.length === 0 ? (
          <div className="rounded-3xl bg-white border border-[#DCE6F5] p-12 text-center space-y-3">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-[#EEF4FF] text-[#2563EB] flex items-center justify-center">
              <History className="w-6 h-6" />
            </div>
            <p className="text-sm font-bold text-[#0F1B33]">
              {filterMode === 'today'
                ? `Hôm nay (${formatDateVn(today)}) chưa có lần chạy hiệu suất nào được lưu.`
                : 'Không có bản ghi lịch sử nào phù hợp bộ lọc.'}
            </p>
            {filterMode === 'today' && history.length > 0 && (
              <button
                type="button"
                onClick={() => setFilterMode('all')}
                className="px-4 py-2 rounded-xl bg-[#EEF4FF] text-[#1D4ED8] text-xs font-bold hover:bg-[#E1ECFF] cursor-pointer"
              >
                Xem tất cả {history.length} bản ghi của các ngày khác
              </button>
            )}
          </div>
        ) : (
          filteredHistory.map((item, idx) => {
            const expanded = isExpanded(item, idx);
            const snapshot = item.staffSnapshot || [];
            const alignedRows = buildAlignedHistoryRows(snapshot, activeExcelNames);
            const displayCount = alignedRows.length || item.extractedCount;
            return (
              <article
                key={item.id}
                className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs overflow-hidden"
              >
                {/* Card Header */}
                <div className="px-5 py-4 bg-[#F8FBFF] border-b border-[#EAF0FA] flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#2563EB] text-white text-xs font-extrabold tabular-nums">
                        <CalendarDays className="w-3.5 h-3.5" />
                        Ngày {formatDateVn(item.recordDate)}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                          item.mediaType === 'video'
                            ? 'bg-rose-50 text-rose-600 border border-rose-200'
                            : 'bg-[#EEF4FF] text-[#1D4ED8] border border-[#C8DCFF]'
                        }`}
                      >
                        {item.mediaType === 'video' ? (
                          <Film className="w-3 h-3" />
                        ) : (
                          <ImageIcon className="w-3 h-3" />
                        )}
                        {item.mediaType === 'video' ? 'Video' : 'Hình ảnh'}
                      </span>
                      <span className="text-sm font-extrabold text-[#0F1B33] truncate max-w-xs sm:max-w-md">
                        {item.fileName}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs text-[#64748B]">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        Lưu lúc {new Date(item.createdAt).toLocaleTimeString('vi-VN')}
                      </span>
                      <span className="inline-flex items-center gap-1 font-semibold text-[#0F1B33]">
                        <Users className="w-3.5 h-3.5 text-[#2563EB]" />
                        {displayCount} nhân sự
                      </span>
                      <span className="text-[11px] px-2 py-0.5 rounded bg-white border border-[#DCE6F5] font-semibold">
                        {item.modelUsed}
                      </span>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleOpenInHieuSuat(item.recordDate)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#EEF4FF] hover:bg-[#E1ECFF] text-[#1D4ED8] text-xs font-bold transition cursor-pointer"
                    >
                      Mở Hiệu suất <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                    {snapshot.length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleCopyRunTsv(item)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 text-xs font-bold transition cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" /> Copy Excel
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExportRunExcel(item)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition cursor-pointer"
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5" /> .xlsx
                        </button>
                        <button
                          type="button"
                          disabled={restoringId === item.id}
                          onClick={() => handleRestoreSnapshot(item)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white hover:bg-amber-50 border border-[#CBD8EC] hover:border-amber-300 text-[#334155] hover:text-amber-800 text-xs font-bold transition cursor-pointer"
                          title="Khôi phục lại đúng bảng nhân sự từ lần chạy này"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          {restoringId === item.id ? 'Đang khôi phục...' : 'Khôi phục'}
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => toggleExpand(item.id, expanded)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-[#CBD8EC] hover:border-[#2563EB] text-xs font-bold text-[#334155] cursor-pointer"
                    >
                      {expanded ? (
                        <>
                          Thu gọn <ChevronUp className="w-3.5 h-3.5" />
                        </>
                      ) : (
                        <>
                          Xem bảng <ChevronDown className="w-3.5 h-3.5" />
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm(`Xóa bản ghi lịch sử "${item.fileName}"?`)) {
                          deleteScan(item.id);
                        }
                      }}
                      className="p-2 rounded-xl text-[#94A3B8] hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                      title="Xóa bản ghi lịch sử"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Expanded Body: Description + Overview + Full Staff Performance Table */}
                {expanded && (
                  <div className="p-5 space-y-4">
                    <div className="rounded-2xl bg-[#F7FAFF] border border-[#E5EDF8] p-4 space-y-1.5">
                      <p className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#1D4ED8]">
                        <FileText className="w-3.5 h-3.5" /> Tóm tắt AI đã ghi nhận
                      </p>
                      <p className="text-sm font-semibold text-[#0F1B33]">{item.summary}</p>
                      {item.detailedDescription && (
                        <p className="text-xs text-[#475569] leading-relaxed whitespace-pre-line">
                          {item.detailedDescription}
                        </p>
                      )}
                    </div>

                    {item.overview && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="rounded-xl bg-rose-50/70 border border-rose-200/70 px-4 py-2.5">
                          <p className="text-[11px] font-semibold text-rose-600">Ca cứu</p>
                          <p className="text-base font-extrabold text-[#0F1B33] tabular-nums">
                            {formatNumber(item.overview.caCuu)}
                          </p>
                        </div>
                        <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/70 px-4 py-2.5">
                          <p className="text-[11px] font-semibold text-emerald-700">Ca băng</p>
                          <p className="text-base font-extrabold text-[#0F1B33] tabular-nums">
                            {formatNumber(item.overview.caBang)}
                          </p>
                        </div>
                        <div className="rounded-xl bg-[#F6F9FD] border border-[#E5EDF8] px-4 py-2.5">
                          <p className="text-[11px] font-semibold text-[#64748B]">Viện phí</p>
                          <p className="text-base font-extrabold text-[#0F1B33] tabular-nums">
                            {formatMoney(item.overview.vienPhi)}
                          </p>
                        </div>
                        <div className="rounded-xl bg-[#F6F9FD] border border-[#E5EDF8] px-4 py-2.5">
                          <p className="text-[11px] font-semibold text-[#64748B]">Giờ trực</p>
                          <p className="text-base font-extrabold text-[#0F1B33] tabular-nums">
                            {formatNumber(item.overview.gioTruc)} giờ
                          </p>
                        </div>
                      </div>
                    )}

                    {alignedRows.length > 0 ? (
                      <div className="overflow-x-auto rounded-2xl border border-[#E5EDF8]">
                        <table className="w-full text-sm text-left">
                          <thead className="bg-[#F4F8FD] text-xs font-bold text-[#5E7290]">
                            <tr>
                              <th className="px-3 py-2.5 text-center w-12">STT</th>
                              <th className="px-4 py-2.5">Họ tên</th>
                              <th className="px-3 py-2.5 text-center">Giờ có lương</th>
                              <th className="px-3 py-2.5 text-center text-rose-600">Ca cứu</th>
                              <th className="px-3 py-2.5 text-center text-emerald-700">Băng gạc</th>
                              <th className="px-4 py-2.5 text-right">Viện phí</th>
                              <th className="px-3 py-2.5 text-center">Cuộc 911</th>
                              <th className="px-4 py-2.5 text-center text-[#1D4ED8]">Điểm</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#EDF2FA]">
                            {alignedRows.map((entry) => (
                              <tr
                                key={`${entry.row.hoTen}-${entry.stt}`}
                                className={
                                  entry.missing
                                    ? 'bg-amber-50/60 hover:bg-amber-50'
                                    : 'hover:bg-[#F8FBFF]'
                                }
                              >
                                <td className="px-3 py-2.5 text-center text-xs font-extrabold text-[#1D4ED8] tabular-nums">
                                  {entry.stt}
                                </td>
                                <td className="px-4 py-2.5 font-bold text-[#0F1B33]">
                                  <span className="inline-flex items-center gap-2">
                                    <span>{entry.row.hoTen}</span>
                                    {entry.missing && (
                                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                                        Chưa thấy
                                      </span>
                                    )}
                                  </span>
                                </td>
                                <td className="px-3 py-2.5 text-center tabular-nums text-[#334155]">
                                  {entry.row.gioCoLuong}
                                </td>
                                <td className="px-3 py-2.5 text-center font-bold text-rose-600 tabular-nums">
                                  {formatNumber(entry.row.caCuu)}
                                </td>
                                <td className="px-3 py-2.5 text-center font-bold text-emerald-700 tabular-nums">
                                  {formatNumber(entry.row.caBang)}
                                </td>
                                <td className="px-4 py-2.5 text-right font-semibold text-[#0F1B33] tabular-nums">
                                  {formatMoney(entry.row.vienPhi)}
                                </td>
                                <td className="px-3 py-2.5 text-center tabular-nums text-[#334155]">
                                  {formatNumber(entry.row.cuoc911)}
                                </td>
                                <td className="px-4 py-2.5 text-center font-extrabold text-[#1D4ED8] tabular-nums">
                                  {formatNumber(entry.row.diem)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="text-xs text-[#64748B] italic">
                        Bản ghi cũ này chỉ lưu phần tóm tắt — các lần lưu từ bây giờ sẽ lưu đầy đủ bảng hiệu suất chi tiết tại đây.
                      </p>
                    )}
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
