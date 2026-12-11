import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bandage,
  HeartPulse,
  Search,
  Copy,
  UserPlus,
  Pencil,
  Trash2,
  Sparkles,
  Trophy,
  Activity,
  FileSpreadsheet,
} from 'lucide-react';
import { useEmsData } from '../context/EmsDataContext';
import { DateSelector } from '../components/DateSelector';
import { StaffModal } from '../components/StaffModal';
import type { StaffRecord } from '../types/ems';
import { buildExcelTsvCopy, exportStaffToExcel } from '../utils/excel';
import {
  buildDiscordReport,
  formatDateVn,
  formatNumber,
  getAvatarGradient,
  getInitials,
} from '../utils/format';

export function BangGacPage() {
  const { db, selectedDate, currentDayData, addStaff, updateStaff, deleteStaff, showToast } = useEmsData();
  const [search, setSearch] = useState('');
  const [onlyExcelNames, setOnlyExcelNames] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffRecord | null>(null);

  const staff = currentDayData.staff || [];
  const overviewCaBang = currentDayData.overview.caBang ?? 0;
  const excelNames = db?.excelFilter?.names || [];

  const sortedByCaBang = useMemo(() => {
    const q = search.trim().toLowerCase();
    const excelOrderMap = new Map(excelNames.map((n, idx) => [n.trim().toLowerCase(), idx]));
    const filtered = [...staff].filter((s) => {
      if (q && !s.hoTen.toLowerCase().includes(q)) return false;
      if (onlyExcelNames && excelOrderMap.size > 0 && !excelOrderMap.has(s.hoTen.trim().toLowerCase())) {
        return false;
      }
      return true;
    });
    if (onlyExcelNames && excelOrderMap.size > 0) {
      return filtered.sort(
        (a, b) =>
          (excelOrderMap.get(a.hoTen.trim().toLowerCase()) ?? 9999) -
          (excelOrderMap.get(b.hoTen.trim().toLowerCase()) ?? 9999)
      );
    }
    return filtered.sort((a, b) => b.caBang - a.caBang || b.diem - a.diem);
  }, [staff, search, onlyExcelNames, excelNames]);

  const totalListedCaBang = useMemo(() => staff.reduce((sum, s) => sum + s.caBang, 0), [staff]);
  const totalAllCases = useMemo(() => staff.reduce((sum, s) => sum + s.caCuu + s.caBang, 0), [staff]);
  const maxCaBang = useMemo(() => Math.max(1, ...staff.map((s) => s.caBang)), [staff]);
  const avgCaBang = staff.length ? Math.round(totalListedCaBang / staff.length) : 0;
  const topBandager = [...staff].sort((a, b) => b.caBang - a.caBang)[0];
  const bandageRatio = totalAllCases ? ((totalListedCaBang / totalAllCases) * 100).toFixed(1) : '0.0';

  const handleExportExcel = () => {
    exportStaffToExcel({
      filename: `ems-luot-ra-bang-gac-${selectedDate}.xlsx`,
      mode: 'bang-gac',
      staff: sortedByCaBang,
      excelTargetNames: onlyExcelNames ? excelNames : [],
    });
    showToast(`Đã xuất Excel Băng gạc ngày ${formatDateVn(selectedDate)}!`);
  };

  const handleCopyTsv = () => {
    const tsv = buildExcelTsvCopy({
      mode: 'bang-gac',
      staff: sortedByCaBang,
      excelTargetNames: onlyExcelNames ? excelNames : [],
    });
    navigator.clipboard.writeText(tsv);
    showToast(`Đã copy Băng gạc ngày ${formatDateVn(selectedDate)} theo STT!`);
  };

  const handleCopyDiscord = () => {
    const text = buildDiscordReport('bang-gac', selectedDate, sortedByCaBang);
    navigator.clipboard.writeText(text);
    showToast(`Đã sao chép danh sách Băng gạc ngày ${formatDateVn(selectedDate)}!`);
  };

  return (
    <div className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs p-5 sm:p-6 space-y-6">
      {/* Header + Sub-switcher for Lượt ra */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-100">
            <Bandage className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-2xl font-extrabold text-[#0F1B33] tracking-tight">
              Băng gạc ({formatDateVn(selectedDate)})
            </h2>
            <p className="text-xs text-[#64748B]">
              Đầy đủ lượt ca băng theo từng tên trong ngày {formatDateVn(selectedDate)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center p-1 rounded-2xl bg-[#F1F5FB] border border-[#E2EAF5]">
            <Link
              to="/ca-cuu"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-[#475569] hover:text-rose-600 text-xs font-bold transition"
            >
              <HeartPulse className="w-3.5 h-3.5" /> Ca cứu
            </Link>
            <Link
              to="/bang-gac"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold shadow-xs"
            >
              <Bandage className="w-3.5 h-3.5" /> Băng gạc
            </Link>
          </div>
          <DateSelector />
        </div>
      </div>

      {/* Empty State when no AI scan exists for this date */}
      {staff.length === 0 ? (
        <div className="rounded-3xl border-2 border-dashed border-emerald-200 bg-emerald-50/30 py-16 px-6 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
            <Bandage className="w-7 h-7" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-extrabold text-[#0F1B33]">
              Chưa có dữ liệu Băng gạc cho Ngày {formatDateVn(selectedDate)}
            </h3>
            <p className="text-xs sm:text-sm text-[#64748B] max-w-md mx-auto">
              Danh sách đang để trống — sẽ tự động hiển thị đầy đủ lượt băng gạc theo từng tên ngay sau khi bạn chạy AI quét video/ảnh.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <Link
              to="/"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-md shadow-emerald-600/20 transition"
            >
              <Sparkles className="w-4 h-4" /> Đi tới Trạm AI quét ngay
            </Link>
          </div>
        </div>
      ) : (
      <>
      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200/80 px-5 py-4">
          <p className="text-xs font-semibold text-emerald-700">Tổng Ca băng toàn ngành</p>
          <p className="text-2xl sm:text-3xl font-extrabold text-[#0F1B33] tabular-nums mt-1">
            {formatNumber(overviewCaBang)}
          </p>
          <p className="text-[11px] text-emerald-700 font-medium mt-1">
            Tổng theo {staff.length} tên đã quét: {formatNumber(totalListedCaBang)} ca
          </p>
        </div>

        <div className="rounded-2xl bg-[#F6F9FD] border border-[#E6EEF8] px-5 py-4">
          <p className="text-xs font-semibold text-[#64748B]">Trung bình / nhân sự</p>
          <p className="text-2xl sm:text-3xl font-extrabold text-[#0F1B33] tabular-nums mt-1">
            {formatNumber(avgCaBang)} ca
          </p>
          <p className="text-[11px] text-[#64748B] mt-1">Trên tổng {staff.length} nhân sự</p>
        </div>

        <div className="rounded-2xl bg-[#F6F9FD] border border-[#E6EEF8] px-5 py-4">
          <p className="text-xs font-semibold text-[#64748B] inline-flex items-center gap-1">
            <Activity className="w-3.5 h-3.5 text-emerald-600" /> Tỷ trọng Băng / Tổng ca
          </p>
          <p className="text-2xl sm:text-3xl font-extrabold text-[#0F1B33] tabular-nums mt-1">
            {bandageRatio}%
          </p>
          <p className="text-[11px] text-[#64748B] mt-1">So với tổng ca cứu + ca băng</p>
        </div>

        <div className="rounded-2xl bg-[#F6F9FD] border border-[#E6EEF8] px-5 py-4">
          <p className="text-xs font-semibold text-[#64748B] inline-flex items-center gap-1">
            <Trophy className="w-3.5 h-3.5 text-amber-500" /> Dẫn đầu Băng gạc
          </p>
          <p className="text-lg sm:text-xl font-extrabold text-[#0F1B33] truncate mt-1">
            {topBandager ? topBandager.hoTen : '—'}
          </p>
          <p className="text-xs font-bold text-emerald-600 tabular-nums mt-0.5">
            {topBandager ? `${formatNumber(topBandager.caBang)} ca băng` : 'Chưa có dữ liệu'}
          </p>
        </div>
      </div>

      {/* Search & Export Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-56 max-w-sm">
          <Search className="w-4 h-4 text-[#7A8DA8] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Lọc nhanh theo Họ tên..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#DCE6F5] bg-[#F8FBFF] focus:bg-white focus:border-emerald-500 outline-none text-sm"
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
              {onlyExcelNames ? `Đang lọc ${excelNames.length} tên Excel` : `Lọc Excel (${excelNames.length})`}
            </button>
          )}
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#EEF4FF] text-[#1D63ED] text-xs font-bold hover:bg-[#E1ECFF] transition"
          >
            <Sparkles className="w-3.5 h-3.5" /> Quét Video/Ảnh mới
          </Link>
          <button
            type="button"
            onClick={() => {
              setEditingStaff(null);
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" /> Thêm tên
          </button>
          <button
            type="button"
            onClick={handleCopyDiscord}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#DCE6F5] bg-white hover:bg-[#F4F8FD] text-[#334155] text-xs font-bold transition cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" /> Copy theo tên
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

      {/* Full Name-by-Name Băng Gạc Table */}
      <div className="overflow-x-auto rounded-2xl border border-[#E5EDF8]">
        <table className="w-full text-sm text-left">
          <thead className="bg-[#F2FBF7] border-b border-emerald-100 text-xs font-bold text-[#64748B]">
            <tr>
              <th className="px-4 py-3.5 w-14 text-center">#</th>
              <th className="px-4 py-3.5">Họ tên nhân sự</th>
              <th className="px-4 py-3.5 min-w-52 text-emerald-700">Lượt Băng gạc (Ca băng)</th>
              <th className="px-3 py-3.5 text-center">Tỷ lệ</th>
              <th className="px-3 py-3.5 text-center">Băng / Tổng ca</th>
              <th className="px-3 py-3.5 text-center">Giờ trực</th>
              <th className="px-3 py-3.5 text-center">Điểm</th>
              <th className="px-3 py-3.5 text-right w-20">Sửa</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EDF2FA]">
            {sortedByCaBang.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-sm text-[#64748B]">
                  Chưa có nhân sự nào khớp từ khóa tìm kiếm.
                </td>
              </tr>
            ) : (
              sortedByCaBang.map((row, idx) => {
                const barPct = Math.min(100, Math.round((row.caBang / maxCaBang) * 100));
                const sharePct = totalListedCaBang
                  ? ((row.caBang / totalListedCaBang) * 100).toFixed(1)
                  : '0.0';
                const rowSum = row.caCuu + row.caBang;
                const rowBandagePct = rowSum ? ((row.caBang / rowSum) * 100).toFixed(1) : '0.0';
                return (
                  <tr key={row.id} className="hover:bg-emerald-50/35 transition">
                    <td className="px-4 py-3.5 text-center">
                      <span
                        className={`inline-flex w-6 h-6 rounded-full text-xs font-extrabold items-center justify-center ${
                          idx < 3 ? 'bg-emerald-600 text-white' : 'bg-[#EEF3FA] text-[#475569]'
                        }`}
                      >
                        {idx + 1}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-3">
                        <div
                          className={`w-9 h-9 rounded-full bg-gradient-to-br ${getAvatarGradient(
                            row.hoTen
                          )} text-white text-xs font-extrabold flex items-center justify-center shrink-0`}
                        >
                          {getInitials(row.hoTen)}
                        </div>
                        <div>
                          <p className="font-bold text-[#0F1B33]">{row.hoTen}</p>
                          <p className="text-[11px] text-[#64748B]">{row.nguon || 'Dữ liệu EMS'}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-baseline justify-between mb-1.5">
                        <span className="text-base font-extrabold text-emerald-700 tabular-nums">
                          {formatNumber(row.caBang)} ca
                        </span>
                        <span className="text-[11px] text-[#64748B] tabular-nums">
                          Ca cứu: {formatNumber(row.caCuu)}
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-emerald-100 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 transition-all duration-300"
                          style={{ width: `${barPct}%` }}
                        />
                      </div>
                    </td>
                    <td className="px-3 py-3.5 text-center">
                      <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-bold tabular-nums">
                        {sharePct}%
                      </span>
                    </td>
                    <td className="px-3 py-3.5 text-center font-semibold text-[#334155] tabular-nums">
                      {rowBandagePct}%
                    </td>
                    <td className="px-3 py-3.5 text-center font-medium text-[#475569] tabular-nums">
                      {row.gioCoLuong} giờ
                    </td>
                    <td className="px-3 py-3.5 text-center font-extrabold text-[#1D63ED] tabular-nums">
                      {formatNumber(row.diem)}
                    </td>
                    <td className="px-3 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1">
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
    </div>
  );
}
