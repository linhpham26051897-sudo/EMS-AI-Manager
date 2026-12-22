import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Wine,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Copy,
  Plus,
  X,
  RefreshCw,
  RotateCcw,
  Building2,
  Users,
  Clock,
  Sparkles,
  Loader2,
  Eye,
  ArrowLeft,
  ClipboardList,
  Save,
  StickyNote,
  Send,
} from 'lucide-react';
import { useEmsData } from '../context/EmsDataContext';
import type { DayDutySchedule } from '../types/ems';
import { fetchDutySchedulesApi, saveBarDutyApi, sendDiscordReportApi } from '../services/api';
import {
  addDaysToDateStr,
  buildDutyDiscordText,
  countDutyStats,
  DUTY_SHIFTS,
  getVietnameseWeekday,
} from '../utils/duty';
import { formatDateVn, getTodayDateStr } from '../utils/format';

export function LichTrucQuanBarPage() {
  const { db, activeRole, showToast } = useEmsData();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialDate = searchParams.get('date') || getTodayDateStr();
  const [activeDate, setActiveDate] = useState<string>(initialDate);
  const [hospitalMap, setHospitalMap] = useState<Record<string, DayDutySchedule>>({});
  const [barOverrides, setBarOverrides] = useState<Record<string, DayDutySchedule>>({});
  const [slotNotes, setSlotNotes] = useState<Record<string, string>>({});
  const [slotInputs, setSlotInputs] = useState<Record<string, string>>({});
  const [onlyFilled, setOnlyFilled] = useState<boolean>(false);
  const [showDiscordPreview, setShowDiscordPreview] = useState<boolean>(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sendingDiscord, setSendingDiscord] = useState(false);

  const excelNames = useMemo(() => db?.excelFilter?.names || [], [db?.excelFilter]);

  const loadSchedules = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    try {
      const res = await fetchDutySchedulesApi(forceRefresh);
      setHospitalMap(res.hospital || {});
      setBarOverrides(res.barOverrides || {});
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSchedules(true);
  }, [loadSchedules, activeRole?.id]);

  useEffect(() => {
    const qDate = searchParams.get('date');
    if (qDate && /^\d{4}-\d{2}-\d{2}$/.test(qDate) && qDate !== activeDate) {
      setActiveDate(qDate);
    }
  }, [searchParams, activeDate]);

  const changeDate = (nextDate: string) => {
    setActiveDate(nextDate);
    setSearchParams({ date: nextDate }, { replace: true });
  };

  // Core rule: Bar schedule on date D automatically inherits from Hospital schedule on D - 7 days (same weekday last week)
  const sourceHospitalDate = useMemo(() => addDaysToDateStr(activeDate, -7), [activeDate]);
  const weekdayLabel = useMemo(() => getVietnameseWeekday(activeDate), [activeDate]);
  const sourceWeekdayLabel = useMemo(
    () => getVietnameseWeekday(sourceHospitalDate),
    [sourceHospitalDate]
  );

  const inheritedSlots = useMemo(
    () => hospitalMap[sourceHospitalDate]?.slots || {},
    [hospitalMap, sourceHospitalDate]
  );
  const hasOverride = Boolean(barOverrides[activeDate]);
  const effectiveSlots = useMemo(
    () => (hasOverride ? barOverrides[activeDate]?.slots || {} : inheritedSlots),
    [hasOverride, barOverrides, activeDate, inheritedSlots]
  );

  const stats = useMemo(() => countDutyStats(effectiveSlots), [effectiveSlots]);
  const inheritedStats = useMemo(() => countDutyStats(inheritedSlots), [inheritedSlots]);

  // All Bar dates that have shifts (either auto-generated from Hospital +7 days OR custom bar overrides)
  const availableBarDates = useMemo(() => {
    const map = new Map<
      string,
      { barDate: string; sourceDate: string | null; filledShifts: number; isOverride: boolean }
    >();

    for (const [hospDate, sched] of Object.entries(hospitalMap)) {
      const st = countDutyStats(sched?.slots);
      if (st.filledShifts === 0) continue;
      const targetBarDate = addDaysToDateStr(hospDate, 7);
      map.set(targetBarDate, {
        barDate: targetBarDate,
        sourceDate: hospDate,
        filledShifts: st.filledShifts,
        isOverride: false,
      });
    }

    for (const [barDate, sched] of Object.entries(barOverrides)) {
      const st = countDutyStats(sched?.slots);
      const prev = map.get(barDate);
      map.set(barDate, {
        barDate,
        sourceDate: prev?.sourceDate || addDaysToDateStr(barDate, -7),
        filledShifts: st.filledShifts,
        isOverride: true,
      });
    }

    return Array.from(map.values())
      .filter((x) => x.filledShifts > 0)
      .sort((a, b) => b.barDate.localeCompare(a.barDate));
  }, [hospitalMap, barOverrides]);

  useEffect(() => {
    const overrideNotes = barOverrides[activeDate]?.slotNotes;
    setSlotNotes(overrideNotes ? { ...overrideNotes } : {});
  }, [activeDate, barOverrides]);

  const persistBarSlots = async (
    nextSlots: Record<string, string[]>,
    toastText?: string,
    overrideNotes?: Record<string, string>
  ) => {
    const notesToSave = overrideNotes !== undefined ? overrideNotes : slotNotes;
    if (overrideNotes !== undefined) setSlotNotes(overrideNotes);
    setSaving(true);
    try {
      const res = await saveBarDutyApi(activeDate, { slots: nextSlots, slotNotes: notesToSave });
      setHospitalMap(res.hospital || {});
      setBarOverrides(res.barOverrides || {});
      if (toastText) showToast(toastText);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể lưu lịch trực Quán Bar.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBarShiftNote = async (shiftId: string, rawVal?: string) => {
    const nextVal = String(rawVal !== undefined ? rawVal : slotNotes[shiftId] || '').trim();
    const savedVal = String(barOverrides[activeDate]?.slotNotes?.[shiftId] || '').trim();
    if (nextVal === savedVal) return;
    const nextNotes = { ...slotNotes };
    if (nextVal) nextNotes[shiftId] = nextVal;
    else delete nextNotes[shiftId];
    await persistBarSlots(
      effectiveSlots,
      nextVal ? `Đã lưu note cho ${DUTY_SHIFTS.find((s) => s.id === shiftId)?.label}` : 'Đã xóa note ca trực.',
      nextNotes
    );
  };

  const handleAddPerson = async (shiftId: string, rawName?: string) => {
    const clean = String(rawName ?? slotInputs[shiftId] ?? '').trim();
    if (!clean) return;
    const current = effectiveSlots[shiftId] || [];
    if (current.some((n) => n.toLowerCase() === clean.toLowerCase())) {
      showToast(`"${clean}" đã có trong ca Quán Bar này rồi.`);
      return;
    }
    const nextSlots = {
      ...effectiveSlots,
      [shiftId]: [...current, clean],
    };
    setSlotInputs((prev) => ({ ...prev, [shiftId]: '' }));
    await persistBarSlots(
      nextSlots,
      `Đã thêm "${clean}" vào ca Quán Bar ${DUTY_SHIFTS.find((s) => s.id === shiftId)?.label}!`
    );
  };

  const handleRemovePerson = async (shiftId: string, person: string) => {
    const current = effectiveSlots[shiftId] || [];
    const filtered = current.filter((n) => n !== person);
    const nextSlots = { ...effectiveSlots };
    if (filtered.length > 0) {
      nextSlots[shiftId] = filtered;
    } else {
      delete nextSlots[shiftId];
    }
    await persistBarSlots(nextSlots, `Đã gỡ "${person}" khỏi ca Quán Bar.`);
  };

  const handleResetToHospitalSync = async () => {
    if (
      !window.confirm(
        `Đồng bộ lại hoàn toàn Lịch trực Quán Bar ngày ${formatDateVn(activeDate)} theo đúng Lịch trực Bệnh viện ngày ${formatDateVn(sourceHospitalDate)}?`
      )
    ) {
      return;
    }
    setSaving(true);
    try {
      const res = await saveBarDutyApi(activeDate, { resetOverride: true });
      setHospitalMap(res.hospital || {});
      setBarOverrides(res.barOverrides || {});
      showToast(`Đã đồng bộ lại từ Lịch trực Bệnh viện ngày ${formatDateVn(sourceHospitalDate)}!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể đồng bộ lại.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveFullBarDay = async () => {
    const merged: Record<string, string[]> = {};
    for (const [k, list] of Object.entries(effectiveSlots)) {
      if (list.length > 0) merged[k] = [...list];
    }
    for (const [shiftId, raw] of Object.entries(slotInputs)) {
      const parts = String(raw || '')
        .split(/[,;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (!parts.length) continue;
      const cur = merged[shiftId] ? [...merged[shiftId]] : [];
      for (const p of parts) {
        if (!cur.some((n) => n.toLowerCase() === p.toLowerCase())) cur.push(p);
      }
      if (cur.length > 0) merged[shiftId] = cur;
    }
    const st = countDutyStats(merged);
    if (st.filledShifts === 0) {
      showToast('Chưa có nhân sự nào trong lịch trực Trạm Quán Bar ngày này để lưu.');
      return;
    }
    setSlotInputs({});
    await persistBarSlots(
      merged,
      `Đã lưu danh sách trực Trạm Quán Bar ngày ${formatDateVn(activeDate)} (${st.filledShifts} ca) vào Lịch sử trực!`
    );
  };

  const handleCopyDiscord = () => {
    const text = buildDutyDiscordText('bar', activeDate, effectiveSlots, onlyFilled);
    navigator.clipboard.writeText(text);
    showToast(`Đã sao chép danh sách trực Quán Bar ngày ${formatDateVn(activeDate)}!`);
  };

  const handleSendDiscord = async () => {
    setSendingDiscord(true);
    try {
      const plainText = buildDutyDiscordText('bar', activeDate, effectiveSlots, onlyFilled);
      await sendDiscordReportApi({
        title: `Lịch trực Trạm Quán Bar ngày ${formatDateVn(activeDate)}`,
        plainText,
      });
      showToast(`Đã gửi danh sách trực Trạm Quán Bar ngày ${formatDateVn(activeDate)} lên Discord!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể gửi lên Discord.');
    } finally {
      setSendingDiscord(false);
    }
  };

  const displayedShifts = useMemo(() => {
    if (!onlyFilled) return DUTY_SHIFTS;
    return DUTY_SHIFTS.filter((s) => (effectiveSlots[s.id]?.length || 0) > 0);
  }, [onlyFilled, effectiveSlots]);

  const previewText = useMemo(
    () => buildDutyDiscordText('bar', activeDate, effectiveSlots, onlyFilled),
    [activeDate, effectiveSlots, onlyFilled]
  );

  return (
    <div className="space-y-6">
      {/* Top Header & Date Selector */}
      <section className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-purple-600 via-fuchsia-600 to-rose-500 text-white flex items-center justify-center shadow-md shadow-purple-600/25">
              <Wine className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl sm:text-2xl font-extrabold text-[#0F1B33] tracking-tight">
                  Lịch trực Quán Bar
                </h2>
                <span className="px-2.5 py-0.5 rounded-full bg-purple-50 border border-purple-200 text-purple-700 text-xs font-extrabold">
                  {weekdayLabel} • {formatDateVn(activeDate)}
                </span>
              </div>
              <p className="text-xs text-[#64748B] mt-0.5">
                Tự động nhận lịch trực Quán Bar từ ca trực Bệnh viện của đúng thứ tuần trước (-7 ngày)
              </p>
            </div>
          </div>

          {/* Date Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-xl bg-[#FAF5FF] border border-purple-200 p-1">
              <button
                type="button"
                onClick={() => changeDate(addDaysToDateStr(activeDate, -1))}
                className="p-1.5 rounded-lg hover:bg-white text-purple-700 transition cursor-pointer"
                title="Ngày hôm trước"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-extrabold text-[#0F1B33] cursor-pointer">
                <CalendarDays className="w-3.5 h-3.5 text-purple-600" />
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
                className="p-1.5 rounded-lg hover:bg-white text-purple-700 transition cursor-pointer"
                title="Ngày hôm sau"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => changeDate(getTodayDateStr())}
              className="px-3 py-2 rounded-xl bg-white border border-[#CBD8EC] hover:border-purple-500 text-xs font-bold text-[#334155] cursor-pointer"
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
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#CBD8EC] hover:border-purple-500 text-xs font-bold text-[#334155] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Đồng bộ
            </button>
          </div>
        </div>

        {/* Source Mapping Banner */}
        <div
          className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
            hasOverride
              ? 'bg-amber-50/80 border-amber-200'
              : inheritedStats.filledShifts > 0
                ? 'bg-gradient-to-r from-purple-50 via-fuchsia-50 to-rose-50 border-purple-200'
                : 'bg-[#F8FBFF] border-[#DCE6F5]'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                hasOverride
                  ? 'bg-amber-500 text-white'
                  : inheritedStats.filledShifts > 0
                    ? 'bg-purple-600 text-white'
                    : 'bg-slate-200 text-slate-600'
              }`}
            >
              {hasOverride ? <Sparkles className="w-4 h-4" /> : <Building2 className="w-4 h-4" />}
            </div>
            <div>
              {hasOverride ? (
                <>
                  <p className="text-xs font-extrabold text-amber-900">
                    Đang dùng bản chỉnh sửa riêng cho Quán Bar ngày {weekdayLabel} ({formatDateVn(activeDate)})
                  </p>
                  <p className="text-xs text-amber-800/90 mt-0.5">
                    Nguồn gốc từ Lịch trực Bệnh viện {sourceWeekdayLabel} ({formatDateVn(sourceHospitalDate)}) có{' '}
                    <strong>{inheritedStats.filledShifts} ca</strong>. Bạn có thể bấm nút bên phải để đồng bộ lại theo Bệnh viện bất cứ lúc nào.
                  </p>
                </>
              ) : inheritedStats.filledShifts > 0 ? (
                <>
                  <p className="text-xs font-extrabold text-purple-950">
                    Đã tự động chuyển {inheritedStats.filledShifts} ca trực Quán Bar từ Bệnh viện tuần trước!
                  </p>
                  <p className="text-xs text-purple-800/90 mt-0.5">
                    Lịch trực Quán Bar <strong>{weekdayLabel} ({formatDateVn(activeDate)})</strong> được lấy tự động từ{' '}
                    <strong>Lịch trực Bệnh viện {sourceWeekdayLabel} ({formatDateVn(sourceHospitalDate)})</strong>.
                  </p>
                </>
              ) : (
                <>
                  <p className="text-xs font-extrabold text-[#0F1B33]">
                    Chưa có ca Quán Bar tự động cho {weekdayLabel} ({formatDateVn(activeDate)})
                  </p>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    Vì Lịch trực Bệnh viện ngày <strong>{sourceWeekdayLabel} tuần trước ({formatDateVn(sourceHospitalDate)})</strong> chưa có ca đăng ký. Bạn có thể chọn ngày có lịch ở thanh bên dưới hoặc điền trực tiếp!
                  </p>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {hasOverride && (
              <button
                type="button"
                disabled={saving}
                onClick={handleResetToHospitalSync}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Đồng bộ lại từ BV {formatDateVn(sourceHospitalDate)}
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate(`/lich-truc-benh-vien?date=${sourceHospitalDate}`)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-purple-200 hover:border-purple-400 text-purple-700 text-xs font-bold cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Mở Bệnh viện {formatDateVn(sourceHospitalDate)}
            </button>
          </div>
        </div>

        {/* Upcoming / Available Bar Dates Strip */}
        {availableBarDates.length > 0 && (
          <div className="rounded-2xl bg-[#FAF5FF] border border-purple-200/80 p-3.5 space-y-2">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-purple-800 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              Các ngày có ca trực Quán Bar (tự động từ Bệnh viện +7 ngày):
            </p>
            <div className="flex flex-wrap gap-2">
              {availableBarDates.map((item) => {
                const isCurrent = item.barDate === activeDate;
                return (
                  <button
                    key={item.barDate}
                    type="button"
                    onClick={() => changeDate(item.barDate)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                      isCurrent
                        ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                        : 'bg-white text-[#334155] border-purple-200 hover:border-purple-400 hover:bg-purple-50'
                    }`}
                  >
                    <span>
                      {getVietnameseWeekday(item.barDate)} {formatDateVn(item.barDate)}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                        isCurrent ? 'bg-white/20 text-white' : 'bg-purple-100 text-purple-700'
                      }`}
                    >
                      {item.filledShifts} ca
                    </span>
                    {item.sourceDate && (
                      <span
                        className={`text-[10px] ${isCurrent ? 'text-purple-100' : 'text-[#64748B]'}`}
                      >
                        (từ BV {formatDateVn(item.sourceDate)})
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Stats & Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-purple-50 text-purple-700 font-extrabold tabular-nums">
              <Clock className="w-3.5 h-3.5" />
              Ca Quán Bar: {stats.filledShifts} / 16 ca
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 font-extrabold tabular-nums">
              <Users className="w-3.5 h-3.5" />
              {stats.totalRegistrations} lượt trực ({stats.uniqueStaffCount} người)
            </span>
            {saving && (
              <span className="inline-flex items-center gap-1.5 text-purple-600 font-bold">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Đang lưu...
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveFullBarDay}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-extrabold shadow-sm transition cursor-pointer"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Lưu danh sách ngày {formatDateVn(activeDate)}
            </button>
            <button
              type="button"
              onClick={() => setOnlyFilled((v) => !v)}
              className={`px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                onlyFilled
                  ? 'bg-purple-600 text-white border-purple-600'
                  : 'bg-white text-[#334155] border-[#CBD8EC] hover:border-purple-400'
              }`}
            >
              {onlyFilled ? 'Đang lọc: Chỉ ca có người' : 'Hiện đủ 16 ca (8h-24h)'}
            </button>
            <button
              type="button"
              onClick={() => setShowDiscordPreview((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#FAF5FF] border border-purple-200 hover:border-purple-400 text-xs font-bold text-purple-800 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              {showDiscordPreview ? 'Ẩn xem mẫu' : 'Xem mẫu Discord'}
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
                  ? `Gửi thẳng danh sách trực Quán Bar lên kênh Discord của Role "${activeRole.name}"`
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
          </div>
        </div>
      </section>

      {/* Discord Preview */}
      {showDiscordPreview && (
        <section className="rounded-3xl bg-gradient-to-br from-[#1C0B38] via-[#2B0F4E] to-[#3B174A] text-white p-6 shadow-lg border border-purple-500/30 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-purple-200 uppercase tracking-wider">
              Mẫu danh sách trực Quán Bar (dán trực tiếp lên Discord)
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

      <datalist id="ems-bar-staff-suggestions">
        {excelNames.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>

      {/* 16-Shift Bar Duty List */}
      <section className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs overflow-hidden">
        <div className="px-6 py-4 bg-gradient-to-r from-[#1E103C] via-[#4C1D95] to-[#9D174D] text-white flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-extrabold tracking-wide uppercase">
              DANH SÁCH TRỰC TRẠM QUÁN BAR NGÀY {formatDateVn(activeDate)} ({weekdayLabel})
            </h3>
            <p className="text-xs text-purple-200 mt-0.5">
              {hasOverride
                ? 'Đã có điều chỉnh riêng — bạn vẫn có thể thêm/bớt người hoặc đồng bộ lại từ Bệnh viện tuần trước'
                : `Tự động chuyển từ Lịch trực Bệnh viện ngày ${formatDateVn(sourceHospitalDate)} — có thể chỉnh sửa thêm nếu đổi ca`}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 border border-white/25 text-white text-xs font-bold">
            <Wine className="w-3.5 h-3.5" />
            {stats.filledShifts} ca có trực
          </span>
        </div>

        {displayedShifts.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Wine className="w-8 h-8 text-purple-300 mx-auto" />
            <p className="text-sm font-bold text-[#334155]">
              Không có ca Quán Bar nào có người trực trong ngày {formatDateVn(activeDate)}
            </p>
            <button
              type="button"
              onClick={() => setOnlyFilled(false)}
              className="px-4 py-2 rounded-xl bg-purple-50 text-purple-700 text-xs font-bold hover:bg-purple-100 cursor-pointer"
            >
              Hiện đủ 16 ca để điền thủ công
            </button>
          </div>
        ) : (
          <div className="divide-y divide-dashed divide-purple-200/80">
            {displayedShifts.map((shift) => {
              const registered = effectiveSlots[shift.id] || [];
              const inheritedNames = new Set(
                (inheritedSlots[shift.id] || []).map((n) => n.toLowerCase())
              );
              const inputVal = slotInputs[shift.id] || '';
              return (
                <div
                  key={shift.id}
                  className={`px-5 sm:px-6 py-3.5 flex flex-col md:flex-row md:items-center gap-3 transition ${
                    registered.length > 0 ? 'bg-purple-50/40' : 'bg-white hover:bg-[#FAFBFD]'
                  }`}
                >
                  <div className="md:w-44 shrink-0 flex items-center gap-2.5">
                    <span
                      className={`w-7 h-7 rounded-lg text-xs font-extrabold flex items-center justify-center tabular-nums shrink-0 ${
                        registered.length > 0
                          ? 'bg-purple-600 text-white'
                          : 'bg-purple-50 text-purple-700'
                      }`}
                    >
                      {shift.number}
                    </span>
                    <span className="text-sm font-extrabold text-[#0F1B33] tabular-nums">
                      {shift.label}
                    </span>
                  </div>

                  <div className="flex-1 flex flex-wrap items-center gap-2">
                    {registered.map((person) => {
                      const fromHosp = inheritedNames.has(person.toLowerCase());
                      return (
                        <span
                          key={person}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold ${
                            fromHosp
                              ? 'bg-purple-100/80 border-purple-300 text-purple-950'
                              : 'bg-amber-50 border-amber-200 text-amber-900'
                          }`}
                        >
                          <span>{person}</span>
                          {fromHosp && (
                            <span
                              className="px-1.5 py-0.5 rounded bg-white/80 text-purple-700 text-[9px] font-extrabold"
                              title={`Tự động từ ca Bệnh viện ngày ${formatDateVn(sourceHospitalDate)}`}
                            >
                              Từ BV
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemovePerson(shift.id, person)}
                            className="text-purple-500 hover:text-rose-600 transition cursor-pointer"
                            title={`Gỡ ${person} khỏi ca Quán Bar`}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </span>
                      );
                    })}

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleAddPerson(shift.id);
                      }}
                      className="flex items-center gap-1.5 flex-1 min-w-[200px] max-w-sm"
                    >
                      <input
                        type="text"
                        list="ems-bar-staff-suggestions"
                        value={inputVal}
                        onChange={(e) =>
                          setSlotInputs((prev) => ({ ...prev, [shift.id]: e.target.value }))
                        }
                        placeholder={
                          registered.length > 0
                            ? 'Bổ sung/đổi người trực Bar...'
                            : `Thêm người trực Bar ${shift.label}...`
                        }
                        className="flex-1 px-3 py-1.5 rounded-xl border border-[#CBD8EC] bg-white focus:border-purple-600 focus:ring-2 focus:ring-purple-500/15 outline-none text-xs font-medium"
                      />
                      <button
                        type="submit"
                        disabled={!inputVal.trim() || saving}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-40 text-white text-xs font-bold transition cursor-pointer shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Thêm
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
                        onBlur={() => handleSaveBarShiftNote(shift.id)}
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
                          onClick={() => handleSaveBarShiftNote(shift.id, '')}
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
        )}
      </section>
    </div>
  );
}
