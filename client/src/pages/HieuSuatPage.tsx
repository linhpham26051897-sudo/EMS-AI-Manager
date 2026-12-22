import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Search,
  Copy,
  UserPlus,
  Pencil,
  Trash2,
  ArrowDown,
  ArrowUp,
  Sparkles,
  Check,
  X,
  FileSpreadsheet,
  Send,
  CalendarOff,
  Loader2,
  StickyNote,
} from 'lucide-react';
import { useEmsData } from '../context/EmsDataContext';
import { DateSelector } from '../components/DateSelector';
import { StaffModal } from '../components/StaffModal';
import { StaffProfileModal } from '../components/StaffProfileModal';
import { sendDiscordReportApi } from '../services/api';
import type { StaffRecord } from '../types/ems';
import { buildExcelTsvCopy, exportStaffToExcel } from '../utils/excel';
import {
  buildDiscordReport,
  formatDateVn,
  formatMoney,
  formatNumber,
  getAvatarGradient,
  getInitials,
} from '../utils/format';

type SortField = 'diem' | 'caCuu' | 'caBang' | 'vienPhi' | 'cuoc911' | 'gioCoLuong' | 'hoTen';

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

export function HieuSuatPage() {
  const {
    db,
    activeRole,
    selectedDate,
    currentDayData,
    addStaff,
    updateStaff,
    deleteStaff,
    updateOverview,
    deleteDay,
    toggleLeave,
    showToast,
  } = useEmsData();
  const [search, setSearch] = useState('');
  const [sortField, setSortField] = useState<SortField>('diem');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffRecord | null>(null);
  const [profileStaffName, setProfileStaffName] = useState<string | null>(null);
  const [sendingDiscord, setSendingDiscord] = useState(false);

  // Inline overview editor state
  const [editingOverview, setEditingOverview] = useState(false);
  const [ovCaCuu, setOvCaCuu] = useState('');
  const [ovCaBang, setOvCaBang] = useState('');
  const [ovVienPhi, setOvVienPhi] = useState('');
  const [ovGioTruc, setOvGioTruc] = useState('');
  const [onlyExcelNames, setOnlyExcelNames] = useState(false);

  const staff = currentDayData.staff || [];
  const overview = currentDayData.overview || { caCuu: 0, caBang: 0, vienPhi: 0, gioTruc: 0 };
  const excelNames = db?.excelFilter?.names || [];
  const dayLeaveMap = db?.leaveRecords?.[selectedDate] || {};
  const staffNotes = db?.staffNotes || {};

  const top3 = useMemo(() => {
    return [...staff].sort((a, b) => b.diem - a.diem || b.caCuu - a.caCuu).slice(0, 3);
  }, [staff]);

  const maxScore = useMemo(() => {
    return Math.max(1, ...staff.map((s) => s.diem));
  }, [staff]);

  const filteredStaff = useMemo(() => {
    const q = search.trim().toLowerCase();
    const excelOrderMap = new Map(excelNames.map((n, idx) => [n.trim().toLowerCase(), idx]));
    const list = staff.filter((s) => {
      if (q && !s.hoTen.toLowerCase().includes(q)) return false;
      if (onlyExcelNames && excelOrderMap.size > 0 && !excelOrderMap.has(s.hoTen.trim().toLowerCase())) {
        return false;
      }
      return true;
    });
    if (onlyExcelNames && excelOrderMap.size > 0) {
      list.sort(
        (a, b) =>
          (excelOrderMap.get(a.hoTen.trim().toLowerCase()) ?? 9999) -
          (excelOrderMap.get(b.hoTen.trim().toLowerCase()) ?? 9999)
      );
      return list;
    }
    list.sort((a, b) => {
      if (sortField === 'hoTen') {
        return sortDir === 'asc'
          ? a.hoTen.localeCompare(b.hoTen)
          : b.hoTen.localeCompare(a.hoTen);
      }
      const diff = (a[sortField] as number) - (b[sortField] as number);
      return sortDir === 'asc' ? diff : -diff;
    });
    return list;
  }, [staff, search, sortField, sortDir, onlyExcelNames, excelNames]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortField(field);
      setSortDir(field === 'hoTen' ? 'asc' : 'desc');
    }
  };

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) return null;
    return sortDir === 'desc' ? (
      <ArrowDown className="w-3.5 h-3.5 inline ml-1 text-[#1D63ED]" />
    ) : (
      <ArrowUp className="w-3.5 h-3.5 inline ml-1 text-[#1D63ED]" />
    );
  };

  const startEditOverview = () => {
    setOvCaCuu(String(overview.caCuu));
    setOvCaBang(String(overview.caBang));
    setOvVienPhi(String(overview.vienPhi));
    setOvGioTruc(String(overview.gioTruc));
    setEditingOverview(true);
  };

  const saveOverviewEdit = async () => {
    await updateOverview({
      caCuu: Number(ovCaCuu) || 0,
      caBang: Number(ovCaBang) || 0,
      vienPhi: Number(ovVienPhi) || 0,
      gioTruc: Number(ovGioTruc) || 0,
    });
    setEditingOverview(false);
  };

  const handleExportExcel = () => {
    exportStaffToExcel({
      filename: `ems-hieu-suat-${selectedDate}.xlsx`,
      mode: 'hieu-suat',
      staff: filteredStaff,
      excelTargetNames: onlyExcelNames ? excelNames : [],
    });
    showToast(`Đã xuất tệp Excel (.xlsx) ngày ${formatDateVn(selectedDate)}!`);
  };

  const handleCopyTsv = () => {
    const tsv = buildExcelTsvCopy({
      mode: 'hieu-suat',
      staff: filteredStaff,
      excelTargetNames: onlyExcelNames ? excelNames : [],
    });
    navigator.clipboard.writeText(tsv);
    showToast(`Đã copy bảng ngày ${formatDateVn(selectedDate)} theo STT — bấm Ctrl+V vào Excel!`);
  };

  const handleCopyDiscord = () => {
    const text = buildDiscordReport('hieu-suat', selectedDate, filteredStaff);
    navigator.clipboard.writeText(text);
    showToast(`Đã sao chép báo cáo Hiệu suất ngày ${formatDateVn(selectedDate)}!`);
  };

  const handleSendDiscord = async () => {
    if (filteredStaff.length === 0) return;
    setSendingDiscord(true);
    try {
      const content = buildDiscordReport('hieu-suat', selectedDate, filteredStaff);
      await sendDiscordReportApi({
        title: `📊 BÁO CÁO HIỆU SUẤT NGÀNH EMS • Ngày ${formatDateVn(selectedDate)}`,
        content,
        color: 0x2563eb,
      });
      showToast(`Đã gửi báo cáo Hiệu suất ngày ${formatDateVn(selectedDate)} lên Discord!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể gửi lên Discord.');
    } finally {
      setSendingDiscord(false);
    }
  };

  return (
    <div className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs p-5 sm:p-6 space-y-6">
      {/* Header Row — exact look from EMS tablet screenshot */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-[#0F1B33] tracking-tight">
            Hiệu suất ngành • Ngày {formatDateVn(selectedDate)}
          </h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            Thống kê hiệu suất chính xác theo từng ngày
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <DateSelector />
          {staff.length > 0 && (
            <>
              {!editingOverview ? (
                <button
                  type="button"
                  onClick={startEditOverview}
                  className="p-2 rounded-xl border border-[#DCE6F5] text-[#64748B] hover:text-[#1D63ED] hover:border-[#1D63ED] transition cursor-pointer"
                  title="Sửa chỉ số tổng quan"
                >
                  <Pencil className="w-4 h-4" />
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={saveOverviewEdit}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#1D63ED] text-white text-xs font-bold cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" /> Lưu
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingOverview(false)}
                    className="p-1.5 rounded-xl bg-[#F1F5FB] text-[#64748B] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => {
                  if (window.confirm(`Xóa trắng dữ liệu ngày ${formatDateVn(selectedDate)}?`)) {
                    deleteDay(selectedDate);
                  }
                }}
                className="p-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                title="Xóa dữ liệu ngày này"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Empty State when no AI scan has been run for this date yet */}
      {staff.length === 0 ? (
        <div className="rounded-3xl border-2 border-dashed border-[#CBD8EC] bg-[#F8FBFF] py-16 px-6 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-[#EEF4FF] text-[#2563EB] flex items-center justify-center">
            <Sparkles className="w-7 h-7" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-extrabold text-[#0F1B33]">
              Chưa có dữ liệu hiệu suất cho Ngày {formatDateVn(selectedDate)}
            </h3>
            <p className="text-xs sm:text-sm text-[#64748B] max-w-md mx-auto">
              Trang được để trống hoàn toàn — chỉ hiển thị dữ liệu thật do AI vừa quét từ video hoặc hình ảnh của bạn.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <Link
              to="/"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-bold shadow-md shadow-blue-600/20 transition"
            >
              <Sparkles className="w-4 h-4" /> Mở Trạm AI quét Video / Ảnh ngay
            </Link>
            <button
              type="button"
              onClick={() => {
                setEditingStaff(null);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white border border-[#CBD8EC] hover:border-[#2563EB] text-[#1E293B] text-sm font-bold transition cursor-pointer"
            >
              <UserPlus className="w-4 h-4" /> Nhập tay 1 người
            </button>
          </div>
        </div>
      ) : (
      <>

      {/* 4 Summary KPI Cards — matching Ca cứu, Ca băng, Viện phí, Giờ trực */}
      {editingOverview ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 p-4 rounded-2xl bg-[#F6F9FE] border border-[#C8DCFF]">
          <div>
            <label className="text-[11px] font-bold text-[#64748B]">Ca cứu</label>
            <input
              type="number"
              value={ovCaCuu}
              onChange={(e) => setOvCaCuu(e.target.value)}
              className="mt-1 w-full px-3 py-2 rounded-xl bg-white border border-[#CBD8EC] font-bold tabular-nums"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold text-[#64748B]">Ca băng</label>
            <input
              type="number"
              value={ovCaBang}
              onChange={(e) => setOvCaBang(e.target.value)}
              className="mt-1 w-full px-3 py-2 rounded-xl bg-white border border-[#CBD8EC] font-bold tabular-nums"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold text-[#64748B]">Viện phí ($)</label>
            <input
              type="number"
              value={ovVienPhi}
              onChange={(e) => setOvVienPhi(e.target.value)}
              className="mt-1 w-full px-3 py-2 rounded-xl bg-white border border-[#CBD8EC] font-bold tabular-nums"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold text-[#64748B]">Giờ trực</label>
            <input
              type="number"
              value={ovGioTruc}
              onChange={(e) => setOvGioTruc(e.target.value)}
              className="mt-1 w-full px-3 py-2 rounded-xl bg-white border border-[#CBD8EC] font-bold tabular-nums"
            />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <Link
            to="/ca-cuu"
            className="rounded-2xl bg-[#F6F9FD] hover:bg-[#EFF5FE] border border-[#E6EEF8] hover:border-rose-300 px-5 py-4 transition group"
          >
            <p className="text-xs font-semibold text-[#64748B] group-hover:text-rose-600 transition">Ca cứu</p>
            <p className="text-2xl sm:text-3xl font-extrabold text-[#0F1B33] tabular-nums mt-1">
              {formatNumber(overview.caCuu)}
            </p>
          </Link>

          <Link
            to="/bang-gac"
            className="rounded-2xl bg-[#F6F9FD] hover:bg-[#EFF5FE] border border-[#E6EEF8] hover:border-emerald-300 px-5 py-4 transition group"
          >
            <p className="text-xs font-semibold text-[#64748B] group-hover:text-emerald-700 transition">Ca băng</p>
            <p className="text-2xl sm:text-3xl font-extrabold text-[#0F1B33] tabular-nums mt-1">
              {formatNumber(overview.caBang)}
            </p>
          </Link>

          <div className="rounded-2xl bg-[#F6F9FD] border border-[#E6EEF8] px-5 py-4">
            <p className="text-xs font-semibold text-[#64748B]">Viện phí</p>
            <p className="text-2xl sm:text-3xl font-extrabold text-[#0F1B33] tabular-nums mt-1">
              {formatMoney(overview.vienPhi)}
            </p>
          </div>

          <div className="rounded-2xl bg-[#F6F9FD] border border-[#E6EEF8] px-5 py-4">
            <p className="text-xs font-semibold text-[#64748B]">Giờ trực</p>
            <p className="text-2xl sm:text-3xl font-extrabold text-[#0F1B33] tabular-nums mt-1">
              {formatNumber(overview.gioTruc)} giờ
            </p>
          </div>
        </div>
      )}

      {/* Nhân viên ưu tú — Top 3 Leaderboard */}
      <div className="rounded-2xl border border-[#E5EDF8] bg-[#FCFDFE] p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#1E293B]">Nhân viên ưu tú</h3>
          <span className="text-xs text-[#64748B]">Top 3 theo điểm hiệu suất</span>
        </div>

        {top3.length === 0 ? (
          <p className="text-sm text-[#64748B] py-4 text-center">Chưa có dữ liệu nhân sự.</p>
        ) : (
          <div className="space-y-2.5">
            {top3.map((person, index) => (
              <div
                key={person.id}
                className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-white border border-[#E6EEF8] hover:border-[#C5D8F6] transition"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="w-7 h-7 rounded-full bg-[#0F2140] text-white text-xs font-extrabold flex items-center justify-center shrink-0">
                    {index + 1}
                  </span>
                  <div
                    className={`w-10 h-10 rounded-full bg-gradient-to-br ${getAvatarGradient(
                      person.hoTen
                    )} text-white text-xs font-extrabold flex items-center justify-center shrink-0 shadow-xs`}
                  >
                    {getInitials(person.hoTen)}
                  </div>
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => setProfileStaffName(person.hoTen)}
                      className="font-bold text-[#0F1B33] hover:text-[#2563EB] text-sm sm:text-base truncate block transition cursor-pointer"
                      title="Xem Hồ sơ cá nhân & biểu đồ phong độ"
                    >
                      {person.hoTen}
                    </button>
                    <p className="text-xs text-[#64748B] tabular-nums">
                      {formatNumber(person.caCuu + person.caBang)} ca • {person.gioCoLuong} giờ
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm sm:text-base font-extrabold text-[#0F1B33] tabular-nums">
                    {formatNumber(person.diem)} điểm
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-56 max-w-sm">
          <Search className="w-4 h-4 text-[#7A8DA8] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo Họ tên nhân sự..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#DCE6F5] bg-[#F8FBFF] focus:bg-white focus:border-[#1D63ED] outline-none text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {excelNames.length > 0 && (
            <button
              type="button"
              onClick={() => setOnlyExcelNames((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                onlyExcelNames
                  ? 'bg-emerald-600 border-emerald-600 text-white'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              {onlyExcelNames ? `Đang lọc ${excelNames.length} tên Excel` : `Lọc theo Excel (${excelNames.length})`}
            </button>
          )}
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#EEF4FF] text-[#1D63ED] text-xs font-bold hover:bg-[#E1ECFF] transition"
          >
            <Sparkles className="w-3.5 h-3.5" /> Quét thêm Video/Ảnh
          </Link>
          <button
            type="button"
            onClick={() => {
              setEditingStaff(null);
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1D63ED] hover:bg-[#1754CC] text-white text-xs font-bold transition cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" /> Thêm nhân sự
          </button>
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
                ? `Gửi thẳng lên kênh Discord của Role "${activeRole.name}"`
                : 'Cần gắn link Discord Webhook cho Role này trong /admin'
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-55 text-white text-xs font-bold transition cursor-pointer"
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

      {/* Main Performance Table — Matching all columns in screenshot */}
      <div className="overflow-x-auto rounded-2xl border border-[#E5EDF8]">
        <table className="w-full text-sm text-left">
          <thead className="bg-[#F6F9FD] border-b border-[#E5EDF8] text-xs font-bold text-[#64748B]">
            <tr>
              <th className="px-3 py-3.5 text-center w-12">STT</th>
              <th
                onClick={() => toggleSort('hoTen')}
                className="px-4 py-3.5 cursor-pointer hover:text-[#0F1B33] select-none"
              >
                Họ tên {renderSortIcon('hoTen')}
              </th>
              <th
                onClick={() => toggleSort('gioCoLuong')}
                className="px-3 py-3.5 text-center cursor-pointer hover:text-[#0F1B33] select-none"
              >
                Giờ có lương {renderSortIcon('gioCoLuong')}
              </th>
              <th
                onClick={() => toggleSort('caCuu')}
                className="px-3 py-3.5 text-center cursor-pointer hover:text-[#0F1B33] select-none"
              >
                Ca cứu {renderSortIcon('caCuu')}
              </th>
              <th
                onClick={() => toggleSort('caBang')}
                className="px-3 py-3.5 text-center cursor-pointer hover:text-[#0F1B33] select-none"
              >
                Ca băng {renderSortIcon('caBang')}
              </th>
              <th
                onClick={() => toggleSort('vienPhi')}
                className="px-4 py-3.5 text-right cursor-pointer hover:text-[#0F1B33] select-none"
              >
                Viện phí {renderSortIcon('vienPhi')}
              </th>
              <th
                onClick={() => toggleSort('cuoc911')}
                className="px-3 py-3.5 text-center cursor-pointer hover:text-[#0F1B33] select-none"
              >
                Cuộc 911 {renderSortIcon('cuoc911')}
              </th>
              <th
                onClick={() => toggleSort('diem')}
                className="px-4 py-3.5 min-w-44 cursor-pointer hover:text-[#0F1B33] select-none"
              >
                Điểm {renderSortIcon('diem')}
              </th>
              <th className="px-3 py-3.5 text-right w-20">Sửa</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EDF2FA]">
            {filteredStaff.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-10 text-center text-sm text-[#64748B]">
                  Không tìm thấy nhân sự nào phù hợp.
                </td>
              </tr>
            ) : (
              filteredStaff.map((row, idx) => {
                const pct = Math.min(100, Math.round((row.diem / maxScore) * 100));
                const excelStt = onlyExcelNames
                  ? excelNames.findIndex((n) => n.trim().toLowerCase() === row.hoTen.trim().toLowerCase()) + 1
                  : idx + 1;
                return (
                  <tr key={row.id} className="hover:bg-[#F8FBFF] transition">
                    <td className="px-3 py-3.5 text-center text-xs font-extrabold text-[#1D4ED8] tabular-nums">
                      {excelStt > 0 ? excelStt : idx + 1}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => setProfileStaffName(row.hoTen)}
                          className="font-bold text-[#0F1B33] hover:text-[#2563EB] transition cursor-pointer text-left"
                          title="Bấm xem Hồ sơ phong độ 7–30 ngày & Ghi chú nội bộ"
                        >
                          {row.hoTen}
                        </button>
                        {Boolean(dayLeaveMap[normName(row.hoTen)]) && (
                          <span
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-extrabold"
                            title={dayLeaveMap[normName(row.hoTen)]}
                          >
                            <CalendarOff className="w-2.5 h-2.5" /> Nghỉ phép
                          </span>
                        )}
                        {Boolean(staffNotes[normName(row.hoTen)]) && (
                          <span title="Có ghi chú nội bộ">
                            <StickyNote className="w-3 h-3 text-amber-500 shrink-0" />
                          </span>
                        )}
                      </div>
                      {row.ghiChu && (
                        <div className="text-[11px] text-[#64748B] truncate max-w-52">{row.ghiChu}</div>
                      )}
                    </td>
                    <td className="px-3 py-3.5 text-center font-medium text-[#334155] tabular-nums">
                      {row.gioCoLuong}
                    </td>
                    <td className="px-3 py-3.5 text-center font-semibold text-[#1E293B] tabular-nums">
                      {formatNumber(row.caCuu)}
                    </td>
                    <td className="px-3 py-3.5 text-center font-semibold text-[#1E293B] tabular-nums">
                      {formatNumber(row.caBang)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-semibold text-[#1E293B] tabular-nums">
                      {formatMoney(row.vienPhi)}
                    </td>
                    <td className="px-3 py-3.5 text-center font-medium text-[#334155] tabular-nums">
                      {formatNumber(row.cuoc911)}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-extrabold text-[#0F1B33] tabular-nums text-sm mb-1.5">
                        {formatNumber(row.diem)}
                      </div>
                      <div className="h-2 w-full rounded-full bg-[#E8EFF9] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#1D63ED] transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </td>
                    <td className="px-3 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            toggleLeave({
                              recordDate: selectedDate,
                              hoTen: row.hoTen,
                              onLeave: !dayLeaveMap[normName(row.hoTen)],
                            })
                          }
                          className={`p-1.5 rounded-lg transition cursor-pointer ${
                            dayLeaveMap[normName(row.hoTen)]
                              ? 'text-amber-600 bg-amber-50 hover:bg-amber-100'
                              : 'text-[#64748B] hover:text-amber-600 hover:bg-amber-50'
                          }`}
                          title={
                            dayLeaveMap[normName(row.hoTen)]
                              ? 'Bỏ đánh dấu Nghỉ phép ngày này'
                              : 'Đánh dấu Nghỉ phép ngày này'
                          }
                        >
                          <CalendarOff className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingStaff(row);
                            setModalOpen(true);
                          }}
                          className="p-1.5 rounded-lg text-[#64748B] hover:text-[#1D63ED] hover:bg-[#EEF4FF] cursor-pointer"
                          title="Chỉnh sửa"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(`Xóa nhân sự "${row.hoTen}"?`)) {
                              deleteStaff(row.id);
                            }
                          }}
                          className="p-1.5 rounded-lg text-[#64748B] hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="Xóa"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      </>
      )}

      <StaffModal
        open={modalOpen}
        initial={editingStaff}
        onClose={() => setModalOpen(false)}
        onSave={async (data) => {
          if (editingStaff) {
            await updateStaff(editingStaff.id, data);
          } else {
            await addStaff(data);
          }
        }}
      />

      <StaffProfileModal
        staffName={profileStaffName}
        focusDate={selectedDate}
        onClose={() => setProfileStaffName(null)}
      />
    </div>
  );
}
