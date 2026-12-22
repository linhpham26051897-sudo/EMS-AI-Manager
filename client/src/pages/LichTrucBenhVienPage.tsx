import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Building2,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Copy,
  Plus,
  X,
  Save,
  Trash2,
  ArrowRight,
  RefreshCw,
  CheckCircle2,
  Users,
  Clock,
  Wine,
  Loader2,
  Eye,
  ClipboardList,
  StickyNote,
  Send,
} from 'lucide-react';
import { useEmsData } from '../context/EmsDataContext';
import type { DayDutySchedule } from '../types/ems';
import { fetchDutySchedulesApi, saveHospitalDutyApi, sendDiscordReportApi } from '../services/api';
import {
  addDaysToDateStr,
  buildDutyDiscordText,
  countDutyStats,
  DUTY_SHIFTS,
  getVietnameseWeekday,
} from '../utils/duty';
import { formatDateVn, getTodayDateStr } from '../utils/format';

export function LichTrucBenhVienPage() {
  const { db, activeRole, showToast } = useEmsData();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialDate = searchParams.get('date') || getTodayDateStr();
  const [activeDate, setActiveDate] = useState<string>(initialDate);
  const [hospitalMap, setHospitalMap] = useState<Record<string, DayDutySchedule>>({});
  const [slots, setSlots] = useState<Record<string, string[]>>({});
  const [slotNotes, setSlotNotes] = useState<Record<string, string>>({});
  const [slotInputs, setSlotInputs] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sendingDiscord, setSendingDiscord] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [showDiscordPreview, setShowDiscordPreview] = useState(false);

  const excelNames = useMemo(() => db?.excelFilter?.names || [], [db?.excelFilter]);

  const loadSchedules = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    try {
      const res = await fetchDutySchedulesApi(forceRefresh);
      setHospitalMap(res.hospital || {});
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSchedules(true);
  }, [loadSchedules, activeRole?.id]);

  // Sync URL query param -> activeDate
  useEffect(() => {
    const qDate = searchParams.get('date');
    if (qDate && /^\d{4}-\d{2}-\d{2}$/.test(qDate) && qDate !== activeDate) {
      setActiveDate(qDate);
    }
  }, [searchParams, activeDate]);

  // Sync activeDate -> current slots & private per-shift notes
  useEffect(() => {
    const day = hospitalMap[activeDate];
    setSlots(day?.slots ? { ...day.slots } : {});
    setSlotNotes(day?.slotNotes ? { ...day.slotNotes } : {});
    setLastSavedAt(day?.updatedAt || null);
  }, [activeDate, hospitalMap]);

  const changeDate = (nextDate: string) => {
    setActiveDate(nextDate);
    setSearchParams({ date: nextDate }, { replace: true });
  };

  const mergePendingInputsIntoSlots = (
    baseSlots: Record<string, string[]>,
    pendingInputs: Record<string, string>
  ): Record<string, string[]> => {
    const merged: Record<string, string[]> = {};
    for (const [k, list] of Object.entries(baseSlots)) {
      if (list.length > 0) merged[k] = [...list];
    }
    for (const [shiftId, raw] of Object.entries(pendingInputs)) {
      const parts = String(raw || '')
        .split(/[,;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (!parts.length) continue;
      const cur = merged[shiftId] ? [...merged[shiftId]] : [];
      for (const p of parts) {
        if (!cur.some((n) => n.toLowerCase() === p.toLowerCase())) {
          cur.push(p);
        }
      }
      if (cur.length > 0) merged[shiftId] = cur;
    }
    return merged;
  };

  const persistSlots = async (
    nextSlots: Record<string, string[]>,
    silentToast?: string,
    overrideNotes?: Record<string, string>
  ) => {
    const notesToSave = overrideNotes !== undefined ? overrideNotes : slotNotes;
    setSlots(nextSlots);
    if (overrideNotes !== undefined) setSlotNotes(overrideNotes);
    setSaving(true);
    try {
      const res = await saveHospitalDutyApi(activeDate, nextSlots, '', notesToSave);
      setHospitalMap(res.hospital || {});
      setLastSavedAt(res.hospital?.[activeDate]?.updatedAt || new Date().toISOString());
      if (silentToast) showToast(silentToast);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể lưu lịch trực.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveShiftNote = async (shiftId: string, rawVal?: string) => {
    const nextVal = String(rawVal !== undefined ? rawVal : slotNotes[shiftId] || '').trim();
    const savedVal = String(hospitalMap[activeDate]?.slotNotes?.[shiftId] || '').trim();
    if (nextVal === savedVal) return;
    const nextNotes = { ...slotNotes };
    if (nextVal) nextNotes[shiftId] = nextVal;
    else delete nextNotes[shiftId];
    await persistSlots(
      slots,
      nextVal ? `Đã lưu note cho ${DUTY_SHIFTS.find((s) => s.id === shiftId)?.label}` : 'Đã xóa note ca trực.',
      nextNotes
    );
  };

  const handleSaveFullDay = async () => {
    const merged = mergePendingInputsIntoSlots(slots, slotInputs);
    const st = countDutyStats(merged);
    if (st.filledShifts === 0) {
      showToast('Hãy điền ít nhất 1 nhân sự vào ca trực trước khi bấm Lưu danh sách!');
      return;
    }
    setSlotInputs({});
    await persistSlots(
      merged,
      `Đã lưu danh sách trực Bệnh viện ngày ${formatDateVn(activeDate)} (${st.filledShifts} ca, ${st.totalRegistrations} lượt) vào Lịch sử trực!`
    );
  };

  const handleAddPersonToShift = async (shiftId: string, rawName?: string) => {
    const clean = String(rawName ?? slotInputs[shiftId] ?? '').trim();
    if (!clean) return;
    const current = slots[shiftId] || [];
    if (current.some((n) => n.toLowerCase() === clean.toLowerCase())) {
      showToast(`"${clean}" đã đăng ký ở ca này rồi.`);
      return;
    }
    const nextSlots = {
      ...slots,
      [shiftId]: [...current, clean],
    };
    setSlotInputs((prev) => ({ ...prev, [shiftId]: '' }));
    await persistSlots(nextSlots, `Đã đăng ký "${clean}" vào ${DUTY_SHIFTS.find((s) => s.id === shiftId)?.label}!`);
  };

  const handleRemovePersonFromShift = async (shiftId: string, nameToRemove: string) => {
    const current = slots[shiftId] || [];
    const filtered = current.filter((n) => n !== nameToRemove);
    const nextSlots = { ...slots };
    if (filtered.length > 0) {
      nextSlots[shiftId] = filtered;
    } else {
      delete nextSlots[shiftId];
    }
    await persistSlots(nextSlots, `Đã gỡ "${nameToRemove}" khỏi ca trực.`);
  };

  const handleClearDay = async () => {
    if (
      !window.confirm(
        `Xóa toàn bộ danh sách đăng ký trực Bệnh viện ngày ${formatDateVn(activeDate)}?`
      )
    ) {
      return;
    }
    await persistSlots({}, `Đã xóa lịch trực ngày ${formatDateVn(activeDate)}.`, {});
  };

  const handleCopyDiscord = () => {
    const text = buildDutyDiscordText('hospital', activeDate, slots, false);
    navigator.clipboard.writeText(text);
    showToast(`Đã sao chép mẫu danh sách trực Bệnh viện ngày ${formatDateVn(activeDate)}!`);
  };

  const handleSendDiscord = async () => {
    setSendingDiscord(true);
    try {
      const plainText = buildDutyDiscordText('hospital', activeDate, slots, false);
      await sendDiscordReportApi({
        title: `Lịch trực Bệnh viện ngày ${formatDateVn(activeDate)}`,
        plainText,
      });
      showToast(`Đã gửi danh sách trực Bệnh viện ngày ${formatDateVn(activeDate)} lên Discord!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể gửi lên Discord.');
    } finally {
      setSendingDiscord(false);
    }
  };

  const stats = useMemo(() => countDutyStats(slots), [slots]);
  const nextWeekBarDate = useMemo(() => addDaysToDateStr(activeDate, 7), [activeDate]);
  const weekdayLabel = useMemo(() => getVietnameseWeekday(activeDate), [activeDate]);
  const nextWeekWeekday = useMemo(() => getVietnameseWeekday(nextWeekBarDate), [nextWeekBarDate]);

  const scheduledDates = useMemo(() => {
    return Object.keys(hospitalMap)
      .filter((d) => countDutyStats(hospitalMap[d]?.slots).filledShifts > 0)
      .sort()
      .reverse();
  }, [hospitalMap]);

  const previewText = useMemo(
    () => buildDutyDiscordText('hospital', activeDate, slots, false),
    [activeDate, slots]
  );

  return (
    <div className="space-y-6">
      {/* Top Header & Date Controls */}
      <section className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#2563EB] to-[#0EA5E9] text-white flex items-center justify-center shadow-md shadow-blue-600/20">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl sm:text-2xl font-extrabold text-[#0F1B33] tracking-tight">
                  Đăng ký lịch trực Bệnh viện
                </h2>
                <span className="px-2.5 py-0.5 rounded-full bg-[#EEF4FF] border border-[#C8DCFF] text-[#1D4ED8] text-xs font-extrabold">
                  {weekdayLabel} • {formatDateVn(activeDate)}
                </span>
              </div>
              <p className="text-xs text-[#64748B] mt-0.5">
                Đủ 16 ca trực từ 8h-9h đến 23h-24h theo mẫu — tự động đồng bộ đám mây Supabase
              </p>
            </div>
          </div>

          {/* Date Navigation */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-xl bg-[#F4F8FE] border border-[#CBD8EC] p-1">
              <button
                type="button"
                onClick={() => changeDate(addDaysToDateStr(activeDate, -1))}
                className="p-1.5 rounded-lg hover:bg-white text-[#475569] hover:text-[#0F1B33] transition cursor-pointer"
                title="Ngày hôm trước"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-extrabold text-[#0F1B33] cursor-pointer">
                <CalendarDays className="w-3.5 h-3.5 text-[#2563EB]" />
                <input
                  type="date"
                  value={activeDate}
                  onChange={(e) => e.target.value && changeDate(e.target.value)}
                  className="bg-transparent outline-none tabular-nums cursor-pointer"
                />
              </label>
              <button
                type="button"
                onClick={() => changeDate(addDaysToDateStr(activeDate, 1))}
                className="p-1.5 rounded-lg hover:bg-white text-[#475569] hover:text-[#0F1B33] transition cursor-pointer"
                title="Ngày hôm sau"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => changeDate(getTodayDateStr())}
              className="px-3 py-2 rounded-xl bg-white border border-[#CBD8EC] hover:border-[#2563EB] text-xs font-bold text-[#334155] cursor-pointer"
            >
              Hôm nay
            </button>

            <button
              type="button"
              onClick={() => navigate('/lich-su-truc')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-teal-50 border border-teal-200 hover:bg-teal-100 text-xs font-bold text-teal-800 cursor-pointer"
            >
              <ClipboardList className="w-3.5 h-3.5" />
              Lịch sử trực
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={() => loadSchedules(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#CBD8EC] hover:border-[#2563EB] text-xs font-bold text-[#334155] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Đồng bộ
            </button>
          </div>
        </div>

        {/* Auto-Link Info Banner: Hospital Today -> Bar Next Week Same Weekday (+7 days) */}
        <div className="rounded-2xl bg-gradient-to-r from-violet-50 via-indigo-50 to-sky-50 border border-indigo-200 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
              <Wine className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-extrabold text-indigo-950">
                Liên kết tự động sang Lịch trực Quán Bar tuần sau (+7 ngày)
              </p>
              <p className="text-xs text-indigo-800/90 mt-0.5">
                Mọi ca trực Bệnh viện ngày <strong>{weekdayLabel} ({formatDateVn(activeDate)})</strong> sẽ{' '}
                <strong>tự động tạo ca trực Quán Bar</strong> vào đúng ngày{' '}
                <strong>
                  {nextWeekWeekday} tuần sau ({formatDateVn(nextWeekBarDate)})
                </strong>
                !
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => navigate(`/lich-truc-quan-bar?date=${nextWeekBarDate}`)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs transition cursor-pointer shrink-0"
          >
            Xem lịch Quán Bar {formatDateVn(nextWeekBarDate)}
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Summary Stats & Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EEF4FF] text-[#1D4ED8] font-extrabold tabular-nums">
              <Clock className="w-3.5 h-3.5" />
              Đã đăng ký: {stats.filledShifts} / 16 ca
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 font-extrabold tabular-nums">
              <Users className="w-3.5 h-3.5" />
              {stats.totalRegistrations} lượt trực ({stats.uniqueStaffCount} người)
            </span>
            {saving && (
              <span className="inline-flex items-center gap-1.5 text-[#2563EB] font-bold">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Đang lưu...
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveFullDay}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-extrabold shadow-sm transition cursor-pointer"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Lưu danh sách ngày {formatDateVn(activeDate)}
            </button>
            <button
              type="button"
              onClick={() => setShowDiscordPreview((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F4F8FE] border border-[#CBD8EC] hover:border-[#2563EB] text-xs font-bold text-[#0F1B33] cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5 text-[#2563EB]" />
              {showDiscordPreview ? 'Ẩn bản xem mẫu' : 'Xem đúng mẫu form'}
            </button>
            <button
              type="button"
              onClick={handleCopyDiscord}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0B1528] hover:bg-[#162747] text-white text-xs font-bold shadow-xs transition cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              Copy mẫu gửi Discord
            </button>
            <button
              type="button"
              disabled={sendingDiscord}
              onClick={handleSendDiscord}
              title={
                activeRole?.hasDiscordWebhook
                  ? `Gửi thẳng danh sách trực lên kênh Discord của Role "${activeRole.name}"`
                  : 'Cần gắn link Discord Webhook cho Role này trong /admin'
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-55 text-white text-xs font-bold shadow-xs transition cursor-pointer"
            >
              {sendingDiscord ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              Gửi Discord
            </button>
            {stats.totalRegistrations > 0 && (
              <button
                type="button"
                onClick={handleClearDay}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-bold cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> Xóa ngày này
              </button>
            )}
          </div>
        </div>

        {/* Quick Date Pills of Existing Hospital Schedules */}
        {scheduledDates.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#EAF0FA]">
            <span className="text-[11px] font-bold text-[#64748B] mr-1">Ngày đã có lịch:</span>
            {scheduledDates.slice(0, 10).map((d) => {
              const st = countDutyStats(hospitalMap[d]?.slots);
              const isCurrent = d === activeDate;
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => changeDate(d)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                    isCurrent
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-[#F1F5FD] text-[#334155] hover:bg-[#E2ECFB]'
                  }`}
                >
                  {getVietnameseWeekday(d)} {formatDateVn(d)} ({st.filledShifts} ca)
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Optional Exact Form Preview (Styled like user's reference screenshot) */}
      {showDiscordPreview && (
        <section className="rounded-3xl bg-gradient-to-br from-[#1C0B38] via-[#2B0F4E] to-[#3B174A] text-white p-6 shadow-lg border border-purple-500/30 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-purple-200 uppercase tracking-wider">
              Bản xem trước đúng định dạng mẫu (sẵn sàng Copy dán Discord)
            </span>
            <button
              type="button"
              onClick={handleCopyDiscord}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" /> Sao chép ngay
            </button>
          </div>
          <pre className="text-xs sm:text-sm font-mono leading-relaxed text-purple-50 whitespace-pre-wrap overflow-x-auto max-h-[480px] overflow-y-auto pr-2">
            {previewText}
          </pre>
        </section>
      )}

      {/* Autocomplete datalist from 21 Excel staff names */}
      <datalist id="ems-hospital-staff-suggestions">
        {excelNames.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>

      {/* Exact 16-Shift Registration Form (Ca 1: 8h-9h -> Ca 16: 23h-24h) */}
      <section className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs overflow-hidden">
        <div className="px-6 py-4 bg-gradient-to-r from-[#0B1528] via-[#142342] to-[#1D4ED8] text-white flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-extrabold tracking-wide uppercase">
              DANH SÁCH TRỰC BỆNH VIỆN THÀNH PHỐ NGÀY {formatDateVn(activeDate)}
            </h3>
            <p className="text-xs text-slate-300 mt-0.5">
              Điền tên nhân sự vào từng ca (có gợi ý sẵn từ danh sách Excel) — bấm Enter hoặc nút + Đăng ký để lưu ngay
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-200 text-xs font-bold">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Tự động lưu
          </span>
        </div>

        <div className="divide-y divide-dashed divide-[#CBD8EC]">
          {DUTY_SHIFTS.map((shift) => {
            const registered = slots[shift.id] || [];
            const inputVal = slotInputs[shift.id] || '';
            return (
              <div
                key={shift.id}
                className={`px-5 sm:px-6 py-3.5 flex flex-col md:flex-row md:items-center gap-3 transition ${
                  registered.length > 0 ? 'bg-[#F8FBFF]' : 'bg-white hover:bg-[#FAFBFD]'
                }`}
              >
                {/* Shift Label matching exact screenshot format */}
                <div className="md:w-44 shrink-0 flex items-center gap-2.5">
                  <span
                    className={`w-7 h-7 rounded-lg text-xs font-extrabold flex items-center justify-center tabular-nums shrink-0 ${
                      registered.length > 0
                        ? 'bg-[#2563EB] text-white'
                        : 'bg-[#EEF4FF] text-[#1D4ED8]'
                    }`}
                  >
                    {shift.number}
                  </span>
                  <span className="text-sm font-extrabold text-[#0F1B33] tabular-nums">
                    {shift.label}
                  </span>
                </div>

                {/* Registered Staff Chips */}
                <div className="flex-1 flex flex-wrap items-center gap-2">
                  {registered.map((person) => (
                    <span
                      key={person}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EEF4FF] border border-[#C8DCFF] text-[#0F1B33] text-xs font-bold"
                    >
                      <span>{person}</span>
                      <button
                        type="button"
                        onClick={() => handleRemovePersonFromShift(shift.id, person)}
                        className="text-[#64748B] hover:text-rose-600 transition cursor-pointer"
                        title={`Xóa ${person} khỏi ${shift.label}`}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  ))}

                  {/* Inline Register Input */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleAddPersonToShift(shift.id);
                    }}
                    className="flex items-center gap-1.5 flex-1 min-w-[200px] max-w-sm"
                  >
                    <input
                      type="text"
                      list="ems-hospital-staff-suggestions"
                      value={inputVal}
                      onChange={(e) =>
                        setSlotInputs((prev) => ({ ...prev, [shift.id]: e.target.value }))
                      }
                      placeholder={
                        registered.length > 0
                          ? 'Thêm người trực cùng ca...'
                          : `Nhập tên đăng ký ${shift.label}...`
                      }
                      className="flex-1 px-3 py-1.5 rounded-xl border border-[#CBD8EC] bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 outline-none text-xs font-medium"
                    />
                    <button
                      type="submit"
                      disabled={!inputVal.trim() || saving}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-40 text-white text-xs font-bold transition cursor-pointer shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Đăng ký
                    </button>
                  </form>
                </div>

                {/* Private Per-Shift Note (UI-only, NEVER included in Discord copy form) */}
                <div className="md:w-64 lg:w-72 shrink-0">
                  <div
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border transition ${
                      slotNotes[shift.id]?.trim()
                        ? 'bg-amber-50/90 border-amber-300 text-amber-950'
                        : 'bg-white border-[#E2EAF5] text-[#475569] focus-within:border-amber-400 focus-within:bg-amber-50/40'
                    }`}
                    title="Ghi chú riêng cho ca này (chỉ hiển thị trên web, không đưa vào form chữ Discord)"
                  >
                    <StickyNote
                      className={`w-3.5 h-3.5 shrink-0 ${
                        slotNotes[shift.id]?.trim() ? 'text-amber-600' : 'text-[#94A3B8]'
                      }`}
                    />
                    <input
                      type="text"
                      maxLength={200}
                      value={slotNotes[shift.id] || ''}
                      onChange={(e) =>
                        setSlotNotes((prev) => ({ ...prev, [shift.id]: e.target.value }))
                      }
                      onBlur={() => handleSaveShiftNote(shift.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          (e.currentTarget as HTMLInputElement).blur();
                        }
                      }}
                      placeholder="Note ca này (chỉ hiện trên web)..."
                      className="flex-1 min-w-0 bg-transparent outline-none text-xs font-medium placeholder:text-[#94A3B8]"
                    />
                    {slotNotes[shift.id]?.trim() && (
                      <button
                        type="button"
                        onClick={() => handleSaveShiftNote(shift.id, '')}
                        className="text-amber-600/70 hover:text-rose-600 transition cursor-pointer shrink-0"
                        title="Xóa note ca này"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Bottom Footer Save & Jump */}
        <div className="px-6 py-4 bg-[#F8FBFF] border-t border-[#EAF0FA] flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-[#334155]">
              <CheckCircle2 className="w-3.5 h-3.5 inline mr-1 text-emerald-600" />
              {lastSavedAt && stats.filledShifts > 0
                ? `Đã lưu danh sách ngày ${formatDateVn(activeDate)} lúc ${new Date(lastSavedAt).toLocaleTimeString('vi-VN')} vào Lịch sử trực.`
                : `Điền tên các ca rồi bấm "Lưu danh sách ngày ${formatDateVn(activeDate)}" để lưu vào Lịch sử trực.`}
            </p>
            <p className="text-[11px] text-[#64748B]">
              Đồng thời tự động chuyển ca sang{' '}
              <strong>Lịch trực Trạm Quán Bar {nextWeekWeekday} ({formatDateVn(nextWeekBarDate)})</strong>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveFullDay}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-extrabold shadow-sm cursor-pointer"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Lưu danh sách ngày {formatDateVn(activeDate)}
            </button>
            <button
              type="button"
              onClick={handleCopyDiscord}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              Copy mẫu ({stats.filledShifts}/16 ca)
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
