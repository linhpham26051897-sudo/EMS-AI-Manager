import React, { useEffect, useState } from 'react';
import { X, UserPlus, Save } from 'lucide-react';
import type { StaffRecord } from '../types/ems';

interface StaffModalProps {
  open: boolean;
  initial?: StaffRecord | null;
  onClose: () => void;
  onSave: (data: Omit<StaffRecord, 'id'>) => Promise<void>;
}

export function StaffModal({ open, initial, onClose, onSave }: StaffModalProps) {
  const [hoTen, setHoTen] = useState('');
  const [gioCoLuong, setGioCoLuong] = useState('0');
  const [caCuu, setCaCuu] = useState('0');
  const [caBang, setCaBang] = useState('0');
  const [vienPhi, setVienPhi] = useState('0');
  const [cuoc911, setCuoc911] = useState('0');
  const [diem, setDiem] = useState('0');
  const [ghiChu, setGhiChu] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setHoTen(initial?.hoTen || '');
      setGioCoLuong(String(initial?.gioCoLuong ?? 0));
      setCaCuu(String(initial?.caCuu ?? 0));
      setCaBang(String(initial?.caBang ?? 0));
      setVienPhi(String(initial?.vienPhi ?? 0));
      setCuoc911(String(initial?.cuoc911 ?? 0));
      setDiem(String(initial?.diem ?? 0));
      setGhiChu(initial?.ghiChu || '');
    }
  }, [open, initial]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hoTen.trim()) return;
    setSaving(true);
    try {
      await onSave({
        hoTen: hoTen.trim(),
        gioCoLuong: Number(gioCoLuong) || 0,
        caCuu: Number(caCuu) || 0,
        caBang: Number(caBang) || 0,
        vienPhi: Number(vienPhi) || 0,
        cuoc911: Number(cuoc911) || 0,
        diem: Number(diem) || 0,
        ghiChu: ghiChu.trim(),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F1B33]/45 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-3xl bg-white border border-[#DCE6F5] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#EAF0FA] bg-[#F7FAFF]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#1D63ED] text-white flex items-center justify-center">
              <UserPlus className="w-4 h-4" />
            </div>
            <h2 className="font-bold text-[#0F1B33] text-base">
              {initial ? 'Chỉnh sửa nhân sự EMS' : 'Thêm nhân sự EMS mới'}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full hover:bg-[#E7EFFC] flex items-center justify-center text-[#475569]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#475569] mb-1">Họ tên nhân sự *</label>
            <input
              type="text"
              required
              value={hoTen}
              onChange={(e) => setHoTen(e.target.value)}
              placeholder="Ví dụ: Phuoc Cubin"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#1D63ED] outline-none text-sm font-medium"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#475569] mb-1">Giờ có lương</label>
              <input
                type="number"
                min={0}
                value={gioCoLuong}
                onChange={(e) => setGioCoLuong(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#1D63ED] outline-none text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-rose-600 mb-1">Ca cứu</label>
              <input
                type="number"
                min={0}
                value={caCuu}
                onChange={(e) => setCaCuu(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#1D63ED] outline-none text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-emerald-600 mb-1">Ca băng (Băng gạc)</label>
              <input
                type="number"
                min={0}
                value={caBang}
                onChange={(e) => setCaBang(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#1D63ED] outline-none text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#475569] mb-1">Viện phí ($)</label>
              <input
                type="number"
                min={0}
                value={vienPhi}
                onChange={(e) => setVienPhi(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#1D63ED] outline-none text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#475569] mb-1">Cuộc 911</label>
              <input
                type="number"
                min={0}
                value={cuoc911}
                onChange={(e) => setCuoc911(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#1D63ED] outline-none text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1D63ED] mb-1">Điểm hiệu suất</label>
              <input
                type="number"
                min={0}
                value={diem}
                onChange={(e) => setDiem(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#1D63ED] outline-none text-sm tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#475569] mb-1">Ghi chú</label>
            <input
              type="text"
              value={ghiChu}
              onChange={(e) => setGhiChu(e.target.value)}
              placeholder="Ví dụ: Top 1 ca tối, trực khu trung tâm..."
              className="w-full px-3.5 py-2 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#1D63ED] outline-none text-sm"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-[#D4DFEE] text-sm font-semibold text-[#475569] hover:bg-[#F3F7FD]"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#1D63ED] hover:bg-[#1754CC] disabled:opacity-60 text-white text-sm font-semibold shadow-sm"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Đang lưu...' : 'Lưu thông tin'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
