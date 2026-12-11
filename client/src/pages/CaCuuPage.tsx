import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  HeartPulse,
  Bandage,
  Search,
  Copy,
  UserPlus,
  Pencil,
  Trash2,
  Sparkles,
  Trophy,
  PhoneCall,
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
  formatMoney,
  formatNumber,
  getAvatarGradient,
  getInitials,
} from '../utils/format';

export function CaCuuPage() {
  const { db, selectedDate, currentDayData, addStaff, updateStaff, deleteStaff, showToast } = useEmsData();
  const [search, setSearch] = useState('');
  const [onlyExcelNames, setOnlyExcelNames] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffRecord | null>(null);

  const staff = currentDayData.staff || [];
  const overviewCaCuu = currentDayData.overview.caCuu ?? 0;
  const excelNames = db?.excelFilter?.names || [];

  const sortedByCaCuu = useMemo(() => {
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
    return filtered.sort((a, b) => b.caCuu - a.caCuu || b.cuoc911 - a.cuoc911);
  }, [staff, search, onlyExcelNames, excelNames]);

  const totalListedCaCuu = useMemo(() => staff.reduce((sum, s) => sum + s.caCuu, 0), [staff]);
  const total911 = useMemo(() => staff.reduce((sum, s) => sum + s.cuoc911, 0), [staff]);
  const maxCaCuu = useMemo(() => Math.max(1, ...staff.map((s) => s.caCuu)), [staff]);
  const avgCaCuu = staff.length ? Math.round(totalListedCaCuu / staff.length) : 0;
  const topRescuer = [...staff].sort((a, b) => b.caCuu - a.caCuu)[0];

  const handleExportExcel = () => {
    exportStaffToExcel({
      filename: `ems-luot-ra-ca-cuu-${selectedDate}.xlsx`,
      mode: 'ca-cuu',
      staff: sortedByCaCuu,
      excelTargetNames: onlyExcelNames ? excelNames : [],
    });
    showToast(`Đã xuất Excel Ca cứu ngày ${formatDateVn(selectedDate)}!`);
  };

  const handleCopyTsv = () => {
    const tsv = buildExcelTsvCopy({
      mode: 'ca-cuu',
      staff: sortedByCaCuu,
      excelTargetNames: onlyExcelNames ? excelNames : [],
    });
    navigator.clipboard.writeText(tsv);
    showToast(`Đã copy Ca cứu ngày ${formatDateVn(selectedDate)} theo STT!`);
  };

  const handleCopyDiscord = () => {
    const text = buildDiscordReport('ca-cuu', selectedDate, sortedByCaCuu);
    navigator.clipboard.writeText(text);
    showToast(`Đã sao chép danh sách Ca cứu ngày ${formatDateVn(selectedDate)}!`);
  };

  return (
    <div className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs p-5 sm:p-6 space-y-6">
      {/* Header + Sub-switcher for Lượt ra (/ca-cuu & /bang-gac) */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center border border-rose-100">
            <HeartPulse className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-2xl font-extrabold text-[#0F1B33] tracking-tight">
              Ca cứu ({formatDateVn(selectedDate)})
            </h2>
            <p className="text-xs text-[#64748B]">
              Đầy đủ lượt ca cứu theo từng tên trong ngày {formatDateVn(selectedDate)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Quick switch between Ca cứu & Băng gạc */}
          <div className="inline-flex items-center p-1 rounded-2xl bg-[#F1F5FB] border border-[#E2EAF5]">
            <Link
              to="/ca-cuu"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-bold shadow-xs"
            >
              <HeartPulse className="w-3.5 h-3.5" /> Ca cứu
            </Link>
            <Link
              to="/bang-gac"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-[#475569] hover:text-emerald-700 text-xs font-bold transition"
            >
              <Bandage className="w-3.5 h-3.5" /> Băng gạc
            </Link>
          </div>
          <DateSelector />
        </div>
      </div>

      {/* Empty State when no AI scan exists for this date */}
      {staff.length === 0 ? (
        <div className="rounded-3xl border-2 border-dashed border-rose-200 bg-rose-50/30 py-16 px-6 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center">
            <HeartPulse className="w-7 h-7" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-extrabold text-[#0F1B33]">
              Chưa có dữ liệu Ca cứu cho Ngày {formatDateVn(selectedDate)}
            </h3>
            <p className="text-xs sm:text-sm text-[#64748B] max-w-md mx-auto">
              Danh sách đang để trống — sẽ tự động hiển thị đầy đủ lượt ca cứu theo từng tên ngay sau khi bạn chạy AI quét video/ảnh.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <Link
              to="/"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold shadow-md shadow-rose-600/20 transition"
            >
              <Sparkles className="w-4 h-4" /> Đi tới Trạm AI quét ngay
            </Link>
          </div>
        </div>
      ) : (
      <>
      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl bg-rose-50/70 border border-rose-200/80 px-5 py-4">
          <p className="text-xs font-semibold text-rose-700">Tổng Ca cứu toàn ngành</p>
          <p className="text-2xl sm:text-3xl font-extrabold text-[#0F1B33] tabular-nums mt-1">
            {formatNumber(overviewCaCuu)}
          </p>
          <p className="text-[11px] text-rose-600 font-medium mt-1">
            Tổng theo {staff.length} tên đã quét: {formatNumber(totalListedCaCuu)} ca
          </p>
        </div>

        <div className="rounded-2xl bg-[#F6F9FD] border border-[#E6EEF8] px-5 py-4">
          <p className="text-xs font-semibold text-[#64748B]">Trung bình / nhân sự</p>
          <p className="text-2xl sm:text-3xl font-extrabold text-[#0F1B33] tabular-nums mt-1">
            {formatNumber(avgCaCuu)} ca
          </p>
          <p className="text-[11px] text-[#64748B] mt-1">Trên tổng {staff.length} nhân sự</p>
        </div>

        <div className="rounded-2xl bg-[#F6F9FD] border border-[#E6EEF8] px-5 py-4">
          <p className="text-xs font-semibold text-[#64748B] inline-flex items-center gap-1">
            <PhoneCall className="w-3.5 h-3.5 text-[#1D63ED]" /> Tổng cuộc 911
          </p>
          <p className="text-2xl sm:text-3xl font-extrabold text-[#0F1B33] tabular-nums mt-1">
            {formatNumber(total911)}
          </p>
          <p className="text-[11px] text-[#64748B] mt-1">Cuộc gọi khẩn cấp đã nhận</p>
        </div>

        <div className="rounded-2xl bg-[#F6F9FD] border border-[#E6EEF8] px-5 py-4">
          <p className="text-xs font-semibold text-[#64748B] inline-flex items-center gap-1">
            <Trophy className="w-3.5 h-3.5 text-amber-500" /> Dẫn đầu Ca cứu
          </p>
          <p className="text-lg sm:text-xl font-extrabold text-[#0F1B33] truncate mt-1">
            {topRescuer ? topRescuer.hoTen : '—'}
          </p>
          <p className="text-xs font-bold text-rose-600 tabular-nums mt-0.5">
            {topRescuer ? `${formatNumber(topRescuer.caCuu)} ca cứu` : 'Chưa có dữ liệu'}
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
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#DCE6F5] bg-[#F8FBFF] focus:bg-white focus:border-rose-500 outline-none text-sm"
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
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition cursor-pointer"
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

      {/* Full Name-by-Name Ca Cứu Table */}
      <div className="overflow-x-auto rounded-2xl border border-[#E5EDF8]">
        <table className="w-full text-sm text-left">
          <thead className="bg-[#FDF4F5] border-b border-rose-100 text-xs font-bold text-[#64748B]">
            <tr>
              <th className="px-4 py-3.5 w-14 text-center">#</th>
              <th className="px-4 py-3.5">Họ tên nhân sự</th>
              <th className="px-4 py-3.5 min-w-52 text-rose-700">Lượt Ca cứu</th>
              <th className="px-3 py-3.5 text-center">Tỷ lệ</th>
              <th className="px-3 py-3.5 text-center">Cuộc 911</th>
              <th className="px-3 py-3.5 text-center">Giờ trực</th>
              <th className="px-4 py-3.5 text-right">Viện phí</th>
              <th className="px-3 py-3.5 text-right w-20">Sửa</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EDF2FA]">
            {sortedByCaCuu.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-sm text-[#64748B]">
                  Chưa có nhân sự nào khớp từ khóa tìm kiếm.
                </td>
              </tr>
            ) : (
              sortedByCaCuu.map((row, idx) => {
                const barPct = Math.min(100, Math.round((row.caCuu / maxCaCuu) * 100));
                const sharePct = totalListedCaCuu
                  ? ((row.caCuu / totalListedCaCuu) * 100).toFixed(1)
                  : '0.0';
                return (
                  <tr key={row.id} className="hover:bg-rose-50/30 transition">
                    <td className="px-4 py-3.5 text-center">
                      <span
                        className={`inline-flex w-6 h-6 rounded-full text-xs font-extrabold items-center justify-center ${
                          idx < 3 ? 'bg-rose-600 text-white' : 'bg-[#EEF3FA] text-[#475569]'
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
                        <span className="text-base font-extrabold text-rose-600 tabular-nums">
                          {formatNumber(row.caCuu)} ca
                        </span>
                        <span className="text-[11px] text-[#64748B] tabular-nums">
                          Tổng {formatNumber(row.caCuu + row.caBang)} ca
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-rose-100 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-rose-500 to-pink-500 transition-all duration-300"
                          style={{ width: `${barPct}%` }}
                        />
                      </div>
                    </td>
                    <td className="px-3 py-3.5 text-center">
                      <span className="px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 text-xs font-bold tabular-nums">
                        {sharePct}%
                      </span>
                    </td>
                    <td className="px-3 py-3.5 text-center font-semibold text-[#1E293B] tabular-nums">
                      {formatNumber(row.cuoc911)}
                    </td>
                    <td className="px-3 py-3.5 text-center font-medium text-[#475569] tabular-nums">
                      {row.gioCoLuong} giờ
                    </td>
                    <td className="px-4 py-3.5 text-right font-semibold text-[#0F1B33] tabular-nums">
                      {formatMoney(row.vienPhi)}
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
