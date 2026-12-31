import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Trophy,
  UploadCloud,
  Sparkles,
  FileSpreadsheet,
  ClipboardPaste,
  Save,
  Trash2,
  Plus,
  Copy,
  Send,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Loader2,
  Search,
  AlertCircle,
  CheckCircle2,
  X,
  Users,
  CalendarRange,
  Medal,
} from 'lucide-react';
import { useEmsData } from '../context/EmsDataContext';
import type { OndutyDayRecord, OndutyEntry } from '../types/ems';
import {
  analyzeOndutyImagesApi,
  analyzeOndutyVideoApi,
  deleteOndutyDayApi,
  fetchOndutyApi,
  saveOndutyDayApi,
  sendDiscordReportApi,
  syncOndutyFromPerformanceApi,
} from '../services/api';
import {
  buildOndutyRankingDiscordText,
  exportOndutyRankingExcel,
  exportOndutyTableExcel,
  formatDurationShortVn,
  formatSecondsHms,
  normOndutyName,
  parseOndutyExcelFile,
  parseOndutyPastedText,
  parseOndutyTime,
  type RankedOndutyRow,
} from '../utils/ondutyTime';
import {
  formatDateVn,
  getAvatarGradient,
  getInitials,
  getTodayDateStr,
  shiftDateStr,
} from '../utils/format';

type ViewMode = 'both' | 'table' | 'ranking';
type RankRange = 'day' | '7d' | 'month' | 'all' | 'custom';

const PRESET_EMS_RANKS = [
  'Giám Đốc',
  'Phó Giám Đốc',
  'Trưởng Khoa',
  'Phó Khoa',
  'Đội Trưởng',
  'Đội Phó',
  'Bác Sĩ',
  'Y Tá',
  'Thực Tập',
] as const;

const CUSTOM_RANK_SENTINEL = '__custom_rank__';

function isRankEligibleForTimeRanking(chucVu: string): boolean {
  const n = normOndutyName(chucVu);
  return n === 'bac si' || n === 'thuc tap';
}

export function TimeOnlinePage() {
  const { selectedDate, activeRole, apiKey, model, setSettingsOpen, showToast } = useEmsData();

  const today = getTodayDateStr();
  const [activeDate, setActiveDate] = useState<string>(selectedDate || today);
  const [daysMap, setDaysMap] = useState<Record<string, OndutyDayRecord>>({});
  const [entries, setEntries] = useState<OndutyEntry[]>([]);
  const [dirty, setDirty] = useState(false);

  const [viewMode, setViewMode] = useState<ViewMode>('both');
  const [rankRange, setRankRange] = useState<RankRange>('day');
  const [customFrom, setCustomFrom] = useState<string>(() => shiftDateStr(today, -6));
  const [customTo, setCustomTo] = useState<string>(today);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanStatusText, setScanStatusText] = useState<string>('');
  const [syncingPerf, setSyncingPerf] = useState(false);
  const [sendingDiscord, setSendingDiscord] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastAiInfo, setLastAiInfo] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  // Paste modal/panel
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [customRankRowId, setCustomRankRowId] = useState<string | null>(null);

  const imgInputRef = useRef<HTMLInputElement | null>(null);
  const excelInputRef = useRef<HTMLInputElement | null>(null);

  const loadData = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetchOndutyApi(forceRefresh);
      const loadedDays = res.days || {};
      setDaysMap(loadedDays);
      // On initial load, prioritize the exact date currently selected/scanned in HomePage, then today, then latest saved date!
      if (!forceRefresh) {
        const keys = Object.keys(loadedDays).sort().reverse();
        if (selectedDate && loadedDays[selectedDate]) {
          setActiveDate(selectedDate);
        } else if (loadedDays[getTodayDateStr()]) {
          setActiveDate(getTodayDateStr());
        } else if (keys.length > 0) {
          setActiveDate(keys[0]);
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể tải dữ liệu Time Online.');
    } finally {
      setLoading(false);
    }
  }, [selectedDate]);

  useEffect(() => {
    loadData(false);
  }, [loadData, activeRole?.id]);

  // Sync activeDate -> editable entries
  useEffect(() => {
    const rec = daysMap[activeDate];
    setEntries(rec?.entries ? rec.entries.map((e) => ({ ...e })) : []);
    setDirty(false);
  }, [activeDate, daysMap]);

  // Global Ctrl+V paste image handler + supports BOTH Images & Videos (MP4/WebM/MOV)!
  const handleScanMedia = useCallback(
    async (fileList: File[]) => {
      const videos = fileList.filter(
        (f) => f.type.startsWith('video/') || /\.(mp4|webm|mov|mkv)$/i.test(f.name)
      );
      const imgs = fileList.filter((f) => f.type.startsWith('image/'));
      if (!videos.length && !imgs.length) {
        setErrorMsg(
          'Vui lòng chọn Ảnh (PNG, JPG, WebP hoặc bấm Ctrl+V) hoặc Video (MP4, WebM, MOV) quay cột Phút hôm nay / Giờ onduty.'
        );
        return;
      }
      setErrorMsg(null);
      setScanning(true);
      setScanStatusText(
        videos.length
          ? 'Đang tải video cột "Phút hôm nay" lên AI...'
          : 'AI đang đọc ảnh cột "Phút hôm nay" / Giờ onduty...'
      );
      try {
        const res = videos.length
          ? await analyzeOndutyVideoApi({
              video: videos[0],
              recordDate: activeDate,
              apiKey,
              model,
              onProgress: (_pct, msg) => setScanStatusText(msg),
            })
          : await analyzeOndutyImagesApi({
              files: imgs.slice(0, 6),
              recordDate: activeDate,
              apiKey,
              model,
            });
        const targetDate = res.detectedDate || activeDate;
        if (res.detectedDate && res.detectedDate !== activeDate) {
          setActiveDate(res.detectedDate);
        }
        setEntries(res.entries || []);
        setDirty(true);
        setLastAiInfo(`${res.modelUsed} • Đọc được ${res.entries.length} nhân sự`);

        // Auto-save cleanly to Cloud so data isn't lost if user switches tabs
        if (res.entries.length > 0) {
          const saved = await saveOndutyDayApi(targetDate, res.entries);
          setDaysMap(saved.days || {});
          setDirty(false);
          showToast(
            `AI đã đọc & quy đổi chuẩn ${res.entries.length} nhân sự (Phút hôm nay → Giờ onduty) cho ngày ${formatDateVn(targetDate)}!`
          );
        } else {
          showToast('AI không thấy dòng dữ liệu nào — hãy thử ảnh/video rõ tên & cột Phút hôm nay!');
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Lỗi khi AI đọc bảng Phút hôm nay / Giờ onduty.';
        setErrorMsg(msg);
        if (msg.includes('API Key')) setSettingsOpen(true);
      } finally {
        setScanning(false);
        setScanStatusText('');
        if (imgInputRef.current) imgInputRef.current.value = '';
      }
    },
    [activeDate, apiKey, model, setSettingsOpen, showToast]
  );

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const items = Array.from(e.clipboardData?.items || []);
      const imgFiles: File[] = [];
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) imgFiles.push(f);
        }
      }
      if (imgFiles.length > 0) {
        e.preventDefault();
        handleScanMedia(imgFiles);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleScanMedia]);

  const handleImportExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    try {
      const parsed = await parseOndutyExcelFile(file);
      setEntries(parsed);
      setDirty(true);
      setLastAiInfo(`Nhập từ Excel "${file.name}" • ${parsed.length} dòng`);
      const saved = await saveOndutyDayApi(activeDate, parsed);
      setDaysMap(saved.days || {});
      setDirty(false);
      showToast(`Đã đọc & lưu ${parsed.length} nhân sự từ file Excel "${file.name}"!`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể đọc file Excel.');
    } finally {
      if (excelInputRef.current) excelInputRef.current.value = '';
    }
  };

  const handleImportPasted = async () => {
    setErrorMsg(null);
    const parsed = parseOndutyPastedText(pasteText);
    if (!parsed.length) {
      setErrorMsg(
        'Không nhận diện được dòng nào. Hãy copy nguyên các cột (STT, Mã hiệu, Tên Ingame, Chức vụ, Giờ onduty) từ Excel/Sheets rồi dán vào đây.'
      );
      return;
    }
    setEntries(parsed);
    setShowPasteBox(false);
    setPasteText('');
    setLastAiInfo(`Dán từ Excel/Sheets • ${parsed.length} dòng`);
    try {
      const saved = await saveOndutyDayApi(activeDate, parsed);
      setDaysMap(saved.days || {});
      setDirty(false);
      showToast(`Đã nhập & lưu ${parsed.length} nhân sự cho ngày ${formatDateVn(activeDate)}!`);
    } catch (err) {
      setDirty(true);
      setErrorMsg(err instanceof Error ? err.message : 'Không thể lưu dữ liệu.');
    }
  };

  const handleSaveDay = async () => {
    setSaving(true);
    setErrorMsg(null);
    try {
      const normalized = entries
        .filter((e) => e.hoTen.trim().length > 0)
        .map((e, i) => {
          const parsed = parseOndutyTime(e.absent && !e.timeStr ? 'x' : e.timeStr);
          return {
            ...e,
            stt: e.stt || i + 1,
            seconds: parsed.seconds,
            absent: parsed.absent,
            timeStr: parsed.timeStr,
          };
        });
      const saved = await saveOndutyDayApi(activeDate, normalized);
      setDaysMap(saved.days || {});
      setDirty(false);
      showToast(
        `Đã lưu ngày ${formatDateVn(activeDate)} (${normalized.length} nhân sự) & tự đồng bộ Mã hiệu / Chức vụ sang tất cả các ngày khác!`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể lưu bảng Time Online.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteDay = async () => {
    if (!window.confirm(`Xóa toàn bộ dữ liệu Time Online ngày ${formatDateVn(activeDate)}?`)) return;
    setSaving(true);
    try {
      const res = await deleteOndutyDayApi(activeDate);
      setDaysMap(res.days || {});
      setEntries([]);
      setDirty(false);
      showToast(`Đã xóa dữ liệu Time Online ngày ${formatDateVn(activeDate)}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể xóa ngày này.');
    } finally {
      setSaving(false);
    }
  };

  const handleSyncFromPerformance = async () => {
    setSyncingPerf(true);
    setErrorMsg(null);
    try {
      const res = await syncOndutyFromPerformanceApi();
      setDaysMap(res.days || {});
      const keys = Object.keys(res.days || {}).sort().reverse();
      if (keys.length > 0 && !(res.days || {})[activeDate]) {
        setActiveDate(keys[0]);
      }
      if (res.syncedDays > 0) {
        setLastAiInfo(`Đã đồng bộ ${res.syncedDays} ngày từ cột Phút hôm nay (AI)`);
        showToast(
          `Đã đồng bộ ${res.syncedDays} ngày có dữ liệu "Phút hôm nay" từ AI sang Time Online & BXH!`
        );
      } else {
        showToast(
          'Các ngày trong Hiệu suất chưa có cột "Phút hôm nay" — hãy quay kèm tab có cột "Phút hôm nay" hoặc dán/quét ảnh trực tiếp tại đây!'
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể đồng bộ từ Hiệu suất.');
    } finally {
      setSyncingPerf(false);
    }
  };

  const updateRow = (idx: number, field: keyof OndutyEntry, val: string) => {
    setDirty(true);
    setEntries((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        if (field === 'timeStr') {
          const parsed = parseOndutyTime(val);
          return {
            ...row,
            timeStr: val,
            seconds: parsed.seconds,
            absent: parsed.absent,
          };
        }
        if (field === 'stt') {
          return { ...row, stt: Number(val) || i + 1 };
        }
        return { ...row, [field]: val };
      })
    );
  };

  const normalizeRowTimeOnBlur = (idx: number) => {
    setEntries((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const parsed = parseOndutyTime(row.timeStr);
        return {
          ...row,
          seconds: parsed.seconds,
          absent: parsed.absent,
          timeStr: parsed.timeStr,
        };
      })
    );
  };

  const updateRowMinutes = (idx: number, rawVal: string) => {
    setDirty(true);
    setEntries((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const clean = rawVal.trim();
        if (!clean || clean.toLowerCase() === 'x') {
          return { ...row, seconds: 0, absent: true, timeStr: 'x' };
        }
        const mins = Math.max(0, Math.round(Number(clean) || 0));
        const sec = mins * 60;
        const absent = mins === 0;
        return {
          ...row,
          seconds: sec,
          absent,
          timeStr: formatSecondsHms(sec, absent),
        };
      })
    );
  };

  const addNewRow = () => {
    setDirty(true);
    setEntries((prev) => [
      ...prev,
      {
        id: `od-${Date.now().toString(36)}-${prev.length}`,
        stt: prev.length + 1,
        maHieu: '',
        hoTen: '',
        chucVu: '',
        seconds: 0,
        absent: false,
        timeStr: '0:00:00',
      },
    ]);
  };

  const removeRow = (idx: number) => {
    setDirty(true);
    setEntries((prev) => prev.filter((_, i) => i !== idx));
  };

  const savedDates = useMemo(() => {
    return Object.keys(daysMap)
      .filter((d) => (daysMap[d]?.entries?.length || 0) > 0)
      .sort()
      .reverse();
  }, [daysMap]);

  // Preset EMS ranks + any custom rank already entered across saved days or current table
  const rankOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    const pushUnique = (raw: string) => {
      const clean = String(raw || '').trim();
      if (!clean) return;
      const key = normOndutyName(clean);
      if (seen.has(key)) return;
      seen.add(key);
      list.push(clean);
    };
    PRESET_EMS_RANKS.forEach(pushUnique);
    Object.values(daysMap).forEach((day) => {
      (day?.entries || []).forEach((e) => pushUnique(e.chucVu));
    });
    entries.forEach((e) => pushUnique(e.chucVu));
    return list;
  }, [daysMap, entries]);

  // Effective daysMap including any unsaved edits on activeDate AND live Mã hiệu / Chức vụ sync across ALL days!
  const effectiveDaysMap = useMemo(() => {
    const next: Record<string, OndutyDayRecord> = {};
    const liveMeta = new Map<string, { maHieu: string; chucVu: string }>();
    for (const e of entries) {
      const k = normOndutyName(e.hoTen);
      if (!k) continue;
      liveMeta.set(k, { maHieu: e.maHieu, chucVu: e.chucVu });
    }
    for (const [d, rec] of Object.entries(daysMap)) {
      if (d === activeDate) continue;
      if (!rec?.entries?.length || liveMeta.size === 0) {
        next[d] = rec;
        continue;
      }
      next[d] = {
        ...rec,
        entries: rec.entries.map((row) => {
          const override = liveMeta.get(normOndutyName(row.hoTen));
          if (!override) return row;
          return {
            ...row,
            maHieu: override.maHieu,
            chucVu: override.chucVu,
          };
        }),
      };
    }
    if (entries.length > 0) {
      next[activeDate] = {
        date: activeDate,
        entries,
      };
    }
    return next;
  }, [daysMap, activeDate, entries]);

  // Compute Ranking dates & label
  const { rankingDates, rankingPeriodLabel } = useMemo(() => {
    const allKeys = Object.keys(effectiveDaysMap)
      .filter((d) => (effectiveDaysMap[d]?.entries?.length || 0) > 0)
      .sort();

    if (rankRange === 'day') {
      return {
        rankingDates: [activeDate],
        rankingPeriodLabel: `Ngày ${formatDateVn(activeDate)}`,
      };
    }
    if (rankRange === '7d') {
      const from = shiftDateStr(activeDate, -6);
      return {
        rankingDates: allKeys.filter((d) => d >= from && d <= activeDate),
        rankingPeriodLabel: `7 ngày (${formatDateVn(from)} → ${formatDateVn(activeDate)})`,
      };
    }
    if (rankRange === 'month') {
      const ym = activeDate.slice(0, 7);
      return {
        rankingDates: allKeys.filter((d) => d.startsWith(ym)),
        rankingPeriodLabel: `Tháng ${activeDate.slice(5, 7)}/${activeDate.slice(0, 4)}`,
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
  }, [effectiveDaysMap, rankRange, activeDate, customFrom, customTo]);

  // Aggregate & Rank from HIGH to LOW (STRICTLY ONLY "Bác Sĩ" & "Thực Tập")!
  const { rankedRows, excludedRankCount } = useMemo(() => {
    const acc = new Map<
      string,
      {
        stt: number;
        maHieu: string;
        hoTen: string;
        chucVu: string;
        totalSeconds: number;
        activeDays: number;
        absentDays: number;
      }
    >();

    for (const d of rankingDates) {
      const dayEntries = effectiveDaysMap[d]?.entries || [];
      const seenInDay = new Set<string>();
      for (const e of dayEntries) {
        const cleanName = e.hoTen.trim();
        if (!cleanName) continue;
        const key = normOndutyName(cleanName);
        let item = acc.get(key);
        if (!item) {
          item = {
            stt: e.stt || 999,
            maHieu: e.maHieu || '',
            hoTen: cleanName,
            chucVu: e.chucVu || '',
            totalSeconds: 0,
            activeDays: 0,
            absentDays: 0,
          };
          acc.set(key, item);
        } else {
          if (e.maHieu) item.maHieu = e.maHieu;
          if (e.chucVu) item.chucVu = e.chucVu;
          if (e.stt && e.stt < item.stt) item.stt = e.stt;
        }
        const parsed = parseOndutyTime(e.timeStr);
        const sec = parsed.seconds > 0 ? parsed.seconds : e.seconds || 0;
        item.totalSeconds += sec;
        if (!seenInDay.has(key)) {
          seenInDay.add(key);
          if (sec > 0) item.activeDays++;
          else item.absentDays++;
        }
      }
    }

    const allAggregated = Array.from(acc.values());
    const eligible = allAggregated.filter((item) => isRankEligibleForTimeRanking(item.chucVu));
    const excludedCount = allAggregated.length - eligible.length;

    const sorted = eligible.sort(
      (a, b) => b.totalSeconds - a.totalSeconds || b.activeDays - a.activeDays || a.stt - b.stt
    );

    const rows: RankedOndutyRow[] = sorted.map((item, idx) => ({
      rank: idx + 1,
      stt: item.stt,
      maHieu: item.maHieu,
      hoTen: item.hoTen,
      chucVu: item.chucVu,
      totalSeconds: item.totalSeconds,
      activeDays: item.activeDays,
      absentDays: item.absentDays,
      avgSecondsPerDay: item.activeDays > 0 ? Math.round(item.totalSeconds / item.activeDays) : 0,
      timeStr: formatSecondsHms(item.totalSeconds, item.totalSeconds === 0),
    }));

    return { rankedRows: rows, excludedRankCount: excludedCount };
  }, [rankingDates, effectiveDaysMap]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (e) =>
        e.hoTen.toLowerCase().includes(q) ||
        e.maHieu.toLowerCase().includes(q) ||
        e.chucVu.toLowerCase().includes(q)
    );
  }, [entries, search]);

  const filteredRanked = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rankedRows;
    return rankedRows.filter(
      (r) =>
        r.hoTen.toLowerCase().includes(q) ||
        r.maHieu.toLowerCase().includes(q) ||
        r.chucVu.toLowerCase().includes(q)
    );
  }, [rankedRows, search]);

  const dayTotalSeconds = useMemo(
    () => entries.reduce((sum, e) => sum + (e.seconds || 0), 0),
    [entries]
  );
  const dayActiveStaff = useMemo(() => entries.filter((e) => (e.seconds || 0) > 0).length, [entries]);
  const dayAbsentStaff = useMemo(() => entries.filter((e) => (e.seconds || 0) === 0).length, [entries]);
  const top1Seconds = Math.max(1, rankedRows[0]?.totalSeconds || 1);
  const top3 = useMemo(() => rankedRows.filter((r) => r.totalSeconds > 0).slice(0, 3), [rankedRows]);

  const handleCopyTableTsv = () => {
    const header = ['STT', 'MÃ HIỆU', 'TÊN INGAME', 'CHỨC VỤ', 'Giờ onduty'].join('\t');
    const body = entries.map((e, i) =>
      [e.stt || i + 1, e.maHieu, e.hoTen, e.chucVu, e.seconds > 0 ? formatSecondsHms(e.seconds, false) : 'x'].join(
        '\t'
      )
    );
    navigator.clipboard.writeText([header, ...body].join('\n'));
    showToast('Đã copy bảng Time Online theo STT — bấm Ctrl+V dán vào Excel!');
  };

  const handleCopyRankingTsv = () => {
    const header = ['Hạng', 'MÃ HIỆU', 'TÊN INGAME', 'CHỨC VỤ', 'Tổng Giờ Online', 'Số ngày'].join('\t');
    const body = rankedRows.map((r) =>
      [
        r.rank,
        r.maHieu,
        r.hoTen,
        r.chucVu,
        r.totalSeconds > 0 ? formatSecondsHms(r.totalSeconds, false) : 'x',
        r.activeDays,
      ].join('\t')
    );
    navigator.clipboard.writeText([header, ...body].join('\n'));
    showToast('Đã copy Bảng Xếp Hạng từ cao xuống thấp — bấm Ctrl+V dán vào Excel!');
  };

  const handleCopyRankingDiscord = () => {
    const text = buildOndutyRankingDiscordText(rankingPeriodLabel, rankedRows);
    navigator.clipboard.writeText(text);
    showToast(`Đã sao chép BXH Time Online (${rankingPeriodLabel}) gửi Discord!`);
  };

  const handleSendRankingDiscord = async () => {
    if (!rankedRows.length) return;
    setSendingDiscord(true);
    try {
      const content = buildOndutyRankingDiscordText(rankingPeriodLabel, rankedRows);
      await sendDiscordReportApi({
        title: `⏱️ BẢNG XẾP HẠNG TIME ONLINE • ${rankingPeriodLabel}`,
        content,
        color: 0x0ea5e9,
        channel: 'time',
      });
      showToast(`Đã gửi BXH Time Online (${rankingPeriodLabel}) vào kênh Discord Time Online thành công!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể gửi lên Discord.');
    } finally {
      setSendingDiscord(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Control & Input Header */}
      <section className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-sky-500 via-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-sky-500/25 shrink-0">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-[#0F1B33] tracking-tight">
                Time Online &amp; Bảng Xếp Hạng
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Tự quy đổi chuẩn từ cột <strong>Phút hôm nay</strong> (VD: <code className="font-mono font-bold">175</code> phút → <code className="font-mono font-bold text-[#1D4ED8]">2:55:00</code>, <code className="font-mono font-bold">304</code> → <code className="font-mono font-bold text-[#1D4ED8]">5:04:00</code>) • Quét ảnh AI (Ctrl+V), quay kèm trong video AI Trang chủ hoặc nhập trực tiếp
              </p>
            </div>
          </div>

          {/* Date Selector & Sync */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-xl bg-[#F4F8FE] border border-[#CBD8EC] p-1">
              <button
                type="button"
                onClick={() => setActiveDate(shiftDateStr(activeDate, -1))}
                className="p-1.5 rounded-lg hover:bg-white text-[#475569] transition cursor-pointer"
                title="Ngày hôm trước"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-extrabold text-[#0F1B33] cursor-pointer">
                <CalendarDays className="w-3.5 h-3.5 text-[#2563EB]" />
                <input
                  type="date"
                  value={activeDate}
                  onChange={(e) => e.target.value && setActiveDate(e.target.value)}
                  className="bg-transparent outline-none tabular-nums cursor-pointer"
                />
              </label>
              <button
                type="button"
                onClick={() => setActiveDate(shiftDateStr(activeDate, 1))}
                className="p-1.5 rounded-lg hover:bg-white text-[#475569] transition cursor-pointer"
                title="Ngày hôm sau"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setActiveDate(getTodayDateStr())}
              className="px-3 py-2 rounded-xl bg-white border border-[#CBD8EC] hover:border-[#2563EB] text-xs font-bold text-[#334155] cursor-pointer"
            >
              Hôm nay
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => loadData(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#CBD8EC] hover:border-[#2563EB] text-xs font-bold text-[#334155] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Đồng bộ
            </button>
          </div>
        </div>

        {/* 3 Fast Input Actions (AI Image Scan / Excel File / Paste from Excel) */}
        <div className="rounded-2xl bg-[#F8FBFF] border border-[#DCE6F5] p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={imgInputRef}
              type="file"
              accept="image/*,video/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) handleScanMedia(Array.from(e.target.files));
              }}
            />
            <button
              type="button"
              disabled={scanning}
              onClick={() => imgInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] hover:from-[#1D4ED8] hover:to-[#1E40AF] disabled:opacity-60 text-white text-xs font-extrabold shadow-sm transition cursor-pointer"
            >
              {scanning ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> {scanStatusText || 'AI đang đọc Phút hôm nay...'}
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" /> Quét Video / Ảnh bằng AI (hoặc Ctrl + V)
                </>
              )}
            </button>

            <input
              ref={excelInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={handleImportExcel}
            />
            <button
              type="button"
              onClick={() => excelInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 text-xs font-bold transition cursor-pointer"
            >
              <UploadCloud className="w-4 h-4" /> Tải file Excel (.xlsx)
            </button>

            <button
              type="button"
              onClick={() => setShowPasteBox((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white hover:bg-[#EEF4FF] border border-[#CBD8EC] text-[#1E293B] text-xs font-bold transition cursor-pointer"
            >
              <ClipboardPaste className="w-4 h-4 text-[#2563EB]" /> Dán từ Excel / Sheets
            </button>

            <button
              type="button"
              disabled={syncingPerf}
              onClick={handleSyncFromPerformance}
              title="Lấy giờ từ tất cả các ngày đã quét AI Ca cứu & Băng gạc đổ sang Time Online & BXH (không ghi đè giờ chi tiết phút:giây đã nhập)"
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-violet-50 hover:bg-violet-100 disabled:opacity-60 border border-violet-200 text-violet-700 text-xs font-bold transition cursor-pointer"
            >
              {syncingPerf ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
              Lấy giờ từ AI Hiệu suất
            </button>
          </div>

          {/* View Switcher */}
          <div className="inline-flex rounded-xl bg-white border border-[#CBD8EC] p-1">
            {(
              [
                { id: 'both', label: 'Cả 2 bảng' },
                { id: 'table', label: 'Bảng đọc Time' },
                { id: 'ranking', label: 'BXH Cao → Thấp' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setViewMode(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  viewMode === tab.id
                    ? 'bg-[#0B1528] text-white shadow-xs'
                    : 'text-[#475569] hover:text-[#0F1B33]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Optional Paste Textarea */}
        {showPasteBox && (
          <div className="rounded-2xl bg-[#F4F8FE] border border-[#C8DCFF] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-extrabold text-[#0F1B33]">
                Dán nguyên bảng từ Excel / Google Sheets (STT | MÃ HIỆU | TÊN INGAME | CHỨC VỤ | Giờ onduty)
              </p>
              <button
                type="button"
                onClick={() => setShowPasteBox(false)}
                className="p-1 rounded-lg hover:bg-white text-[#64748B] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              rows={5}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={`1\tEMS-0008\tEms Pon\tTrưởng Khoa\t2:22:00\n2\tEMS-0012\tPonie Sweetie\tPhó Khoa\t6:00:00\n3\tEMS-0035\tFam Linhzz\tPhó Khoa\t7:46:00`}
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#CBD8EC] focus:border-[#2563EB] outline-none text-xs font-mono"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPasteBox(false)}
                className="px-3.5 py-2 rounded-xl bg-white border border-[#CBD8EC] text-xs font-bold text-[#475569] cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleImportPasted}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-extrabold cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Đọc &amp; Lưu ngày {formatDateVn(activeDate)}
              </button>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="flex items-center gap-2 rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-bold text-rose-700">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Saved Date Pills */}
        {savedDates.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#EAF0FA]">
            <span className="text-[11px] font-bold text-[#64748B] mr-1">Ngày đã lưu Time Online:</span>
            {savedDates.slice(0, 12).map((d) => {
              const cnt = daysMap[d]?.entries?.length || 0;
              const isCur = d === activeDate;
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => setActiveDate(d)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                    isCur
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-[#F1F5FD] text-[#334155] hover:bg-[#E2ECFB]'
                  }`}
                >
                  {formatDateVn(d)} ({cnt})
                </button>
              );
            })}
          </div>
        )}

        {/* 4 Summary Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="rounded-2xl bg-[#F6F9FD] border border-[#E6EEF8] px-4 py-3.5">
            <p className="text-xs font-semibold text-[#64748B]">Tổng Giờ Onduty ({formatDateVn(activeDate)})</p>
            <p className="text-2xl font-extrabold text-[#1D4ED8] tabular-nums mt-1">
              {formatSecondsHms(dayTotalSeconds, false)}
            </p>
          </div>
          <div className="rounded-2xl bg-[#F6F9FD] border border-[#E6EEF8] px-4 py-3.5">
            <p className="text-xs font-semibold text-[#64748B]">Nhân sự có giờ online</p>
            <p className="text-2xl font-extrabold text-emerald-600 tabular-nums mt-1">
              {dayActiveStaff}
              <span className="text-sm font-bold text-[#64748B]"> / {entries.length}</span>
            </p>
          </div>
          <div className="rounded-2xl bg-[#F6F9FD] border border-[#E6EEF8] px-4 py-3.5">
            <p className="text-xs font-semibold text-[#64748B]">Nghỉ / Không onduty (x)</p>
            <p className="text-2xl font-extrabold text-rose-600 tabular-nums mt-1">{dayAbsentStaff}</p>
          </div>
          <div className="rounded-2xl bg-[#F6F9FD] border border-[#E6EEF8] px-4 py-3.5">
            <p className="text-xs font-semibold text-[#64748B]">Top 1 Time Online</p>
            <p className="text-base font-extrabold text-[#0F1B33] truncate mt-1">
              {top3[0] ? `${top3[0].hoTen}` : '—'}
            </p>
            <p className="text-xs font-bold text-amber-600 tabular-nums">
              {top3[0] ? formatSecondsHms(top3[0].totalSeconds, false) : 'Chưa có dữ liệu'}
            </p>
          </div>
        </div>
      </section>

      {/* Search bar shared cleanly across both tables */}
      {(entries.length > 0 || rankedRows.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-56 max-w-sm">
            <Search className="w-4 h-4 text-[#7A8DA8] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm theo Tên Ingame, Mã hiệu, Chức vụ..."
              className="w-full pl-10 pr-4 py-2 rounded-xl border border-[#DCE6F5] bg-white focus:border-[#2563EB] outline-none text-sm"
            />
          </div>
          {lastAiInfo && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold">
              <CheckCircle2 className="w-3.5 h-3.5" /> {lastAiInfo}
            </span>
          )}
        </div>
      )}

      {/* ==================== SECTION 1: BẢNG ĐỌC TIME ONLINE (THEO ĐÚNG STT) ==================== */}
      {(viewMode === 'both' || viewMode === 'table') && (
        <section className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EAF0FA]">
            <div>
              <h3 className="text-base sm:text-lg font-extrabold text-[#0F1B33] flex items-center gap-2">
                <Users className="w-4 h-4 text-[#2563EB]" />
                Bảng Đọc Time Online • Ngày {formatDateVn(activeDate)} ({entries.length} nhân sự)
              </h3>
              <p className="text-xs text-[#64748B] mt-0.5">
                Nhập số ở cột <strong>Phút hôm nay</strong> (VD: <code className="font-mono font-bold">175</code> → tự tính <code className="font-mono font-bold text-[#1D4ED8]">2:55:00</code>) hoặc nhập trực tiếp <code className="font-mono font-bold">H:MM:SS</code> / <code className="font-mono font-bold text-rose-600">x</code>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={addNewRow}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#EEF4FF] hover:bg-[#DCE9FF] text-[#1D4ED8] text-xs font-bold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Thêm dòng
              </button>
              {entries.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={handleCopyTableTsv}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 text-xs font-bold cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" /> Copy Excel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      exportOndutyTableExcel(`ems-time-online-${activeDate}.xlsx`, entries);
                      showToast(`Đã xuất Excel Time Online ngày ${formatDateVn(activeDate)}!`);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" /> Xuất Excel
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSaveDay}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-xs font-extrabold shadow-xs transition cursor-pointer disabled:opacity-60 ${
                      dirty
                        ? 'bg-[#2563EB] hover:bg-[#1D4ED8] ring-2 ring-blue-400/40'
                        : 'bg-[#0B1528] hover:bg-[#162747]'
                    }`}
                  >
                    {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    {dirty ? 'Lưu thay đổi' : 'Lưu ngày này'}
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleDeleteDay}
                    className="p-2 rounded-xl bg-white border border-rose-200 hover:bg-rose-50 text-rose-600 cursor-pointer"
                    title="Xóa dữ liệu ngày này"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>

          {entries.length === 0 ? (
            <div className="rounded-2xl border-2 border-dashed border-[#CBD8EC] bg-[#F8FBFF] py-12 px-6 text-center space-y-3">
              <Clock className="w-10 h-10 text-[#2563EB] mx-auto opacity-80" />
              <p className="text-sm font-extrabold text-[#0F1B33]">
                Chưa có dữ liệu Time Online cho ngày {formatDateVn(activeDate)}
              </p>
              <p className="text-xs text-[#64748B] max-w-md mx-auto">
                Hãy bấm <strong>Ctrl + V</strong> để dán thẳng ảnh chụp bảng Excel Giờ onduty, hoặc bấm nút <strong>Quét ảnh bằng AI</strong> / <strong>Tải file Excel</strong> ở phía trên!
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-[#E5EDF8]">
              <table className="w-full text-sm text-left">
                <thead className="bg-[#F6F9FD] border-b border-[#E5EDF8] text-xs font-bold text-[#64748B]">
                  <tr>
                    <th className="px-3 py-3 text-center w-14">STT</th>
                    <th className="px-3 py-3 w-36">MÃ HIỆU</th>
                    <th className="px-3 py-3 min-w-44">TÊN INGAME</th>
                    <th className="px-3 py-3 w-40">CHỨC VỤ</th>
                    <th className="px-3 py-3 text-center w-28">Phút hôm nay</th>
                    <th className="px-3 py-3 text-center w-36">Giờ onduty</th>
                    <th className="px-3 py-3 text-right w-14">Xóa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF2FA]">
                  {filteredEntries.map((row) => {
                    const realIdx = entries.findIndex((x) => x.id === row.id);
                    const isAbsent = row.seconds === 0 && (row.absent || row.timeStr.trim().toLowerCase() === 'x');
                    const totalMinutes = row.seconds > 0 ? Math.round(row.seconds / 60) : 0;
                    return (
                      <tr key={row.id} className="hover:bg-[#F8FBFF] transition">
                        <td className="px-3 py-2 text-center">
                          <input
                            type="number"
                            value={row.stt}
                            onChange={(e) => updateRow(realIdx, 'stt', e.target.value)}
                            className="w-11 text-center py-1 rounded-lg bg-transparent hover:bg-white focus:bg-white border border-transparent focus:border-[#2563EB] outline-none text-xs font-extrabold text-[#1D4ED8] tabular-nums"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="text"
                            value={row.maHieu}
                            onChange={(e) => updateRow(realIdx, 'maHieu', e.target.value)}
                            placeholder="EMS-0000"
                            className="w-full px-2 py-1 rounded-lg bg-transparent hover:bg-white focus:bg-white border border-transparent focus:border-[#2563EB] outline-none text-xs font-mono font-bold text-[#334155]"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="text"
                            value={row.hoTen}
                            onChange={(e) => updateRow(realIdx, 'hoTen', e.target.value)}
                            placeholder="Tên Ingame..."
                            className="w-full px-2 py-1 rounded-lg bg-transparent hover:bg-white focus:bg-white border border-transparent focus:border-[#2563EB] outline-none text-xs sm:text-sm font-bold text-[#0F1B33]"
                          />
                        </td>
                        <td className="px-3 py-2">
                          {customRankRowId === row.id ? (
                            <input
                              type="text"
                              autoFocus
                              value={row.chucVu}
                              onChange={(e) => updateRow(realIdx, 'chucVu', e.target.value)}
                              onBlur={() => setCustomRankRowId(null)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === 'Escape') {
                                  setCustomRankRowId(null);
                                }
                              }}
                              placeholder="Nhập chức vụ rồi Enter..."
                              className="w-full px-2 py-1 rounded-lg bg-white border border-[#2563EB] outline-none text-xs font-semibold text-[#0F1B33]"
                            />
                          ) : (
                            <select
                              value={
                                rankOptions.find(
                                  (opt) => normOndutyName(opt) === normOndutyName(row.chucVu)
                                ) || ''
                              }
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val === CUSTOM_RANK_SENTINEL) {
                                  setCustomRankRowId(row.id);
                                  return;
                                }
                                updateRow(realIdx, 'chucVu', val);
                              }}
                              className="w-full px-2 py-1.5 rounded-lg bg-[#F8FBFF] hover:bg-white focus:bg-white border border-[#DCE6F5] focus:border-[#2563EB] outline-none text-xs font-bold text-[#1E293B] cursor-pointer transition"
                            >
                              <option value="">— Chọn chức vụ —</option>
                              {rankOptions.map((rank) => (
                                <option key={rank} value={rank}>
                                  {rank}
                                </option>
                              ))}
                              <option value={CUSTOM_RANK_SENTINEL}>+ Tự nhập chức vụ khác...</option>
                            </select>
                          )}
                        </td>
                        <td className="px-3 py-2 text-center">
                          <input
                            type="number"
                            min={0}
                            value={isAbsent ? '' : totalMinutes}
                            onChange={(e) => updateRowMinutes(realIdx, e.target.value)}
                            placeholder="0"
                            title="Nhập số phút hôm nay (VD: 175 -> tự đổi thành 2:55:00)"
                            className="w-20 text-center px-2 py-1 rounded-lg bg-[#F4F8FE] border border-[#DCE6F5] focus:border-[#2563EB] outline-none text-xs font-mono font-extrabold text-[#1D4ED8] tabular-nums"
                          />
                        </td>
                        <td className="px-3 py-2 text-center">
                          <input
                            type="text"
                            value={row.timeStr}
                            onChange={(e) => updateRow(realIdx, 'timeStr', e.target.value)}
                            onBlur={() => normalizeRowTimeOnBlur(realIdx)}
                            placeholder="0:00:00 hoặc x"
                            className={`w-28 text-center px-2 py-1 rounded-lg border outline-none text-xs font-mono font-extrabold tabular-nums transition ${
                              isAbsent
                                ? 'bg-rose-50 border-rose-200 text-rose-600'
                                : 'bg-[#F8FBFF] border-[#DCE6F5] focus:border-[#2563EB] text-[#0F1B33]'
                            }`}
                          />
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => removeRow(realIdx)}
                            className="p-1.5 rounded-lg text-[#94A3B8] hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                            title="Xóa dòng"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ==================== SECTION 2: BẢNG XẾP HẠNG TIME ONLINE TỪ CAO XUỐNG THẤP ==================== */}
      {(viewMode === 'both' || viewMode === 'ranking') && (
        <section className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-[#EAF0FA]">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-amber-400 via-orange-500 to-rose-500 text-white flex items-center justify-center shadow-sm shrink-0">
                <Trophy className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-extrabold text-[#0F1B33]">
                  Bảng Xếp Hạng Time Online (Từ Cao → Thấp)
                </h3>
                <p className="text-xs text-[#64748B]">
                  Phạm vi: <strong>{rankingPeriodLabel}</strong> • {rankedRows.length} nhân sự{' '}
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 font-bold ml-1">
                    Chỉ tính Bác Sĩ &amp; Thực Tập
                  </span>
                  {excludedRankCount > 0 && (
                    <span className="text-[#94A3B8] ml-1.5">
                      (đã ẩn {excludedRankCount} chức vụ cao hơn / khác)
                    </span>
                  )}
                </p>
              </div>
            </div>

            {/* Range Selector for Ranking */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex flex-wrap rounded-xl bg-[#F4F8FE] border border-[#CBD8EC] p-1">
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
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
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
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#F4F8FE] border border-[#CBD8EC] text-xs font-bold text-[#0F1B33]">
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
                const title = ['Hạng 1 • Dẫn đầu', 'Hạng 2 • Á quân', 'Hạng 3 • Top 3'][idx];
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
                        className={`w-11 h-11 rounded-2xl bg-gradient-to-br ${getAvatarGradient(
                          person.hoTen
                        )} text-white text-xs font-extrabold flex items-center justify-center shrink-0 shadow-xs`}
                      >
                        {getInitials(person.hoTen)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm sm:text-base font-extrabold text-[#0F1B33] truncate">
                          {person.hoTen}
                        </p>
                        <p className="text-xs text-[#64748B] truncate">
                          {person.chucVu || 'Nhân sự EMS'}
                          {rankRange !== 'day' ? ` • ${person.activeDays} ngày` : ''}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-base sm:text-lg font-black font-mono text-[#1D4ED8] tabular-nums">
                          {formatSecondsHms(person.totalSeconds, false)}
                        </p>
                        <p className="text-[10px] font-semibold text-[#64748B]">
                          {formatDurationShortVn(person.totalSeconds)}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Export / Share Actions for Ranking */}
          {rankedRows.length > 0 && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleCopyRankingDiscord}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#DCE6F5] bg-white hover:bg-[#F4F8FD] text-[#334155] text-xs font-bold cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" /> Copy Discord
              </button>
              <button
                type="button"
                disabled={sendingDiscord}
                onClick={handleSendRankingDiscord}
                title={
                  activeRole?.hasDiscordWebhook
                    ? `Gửi thẳng BXH lên kênh Discord của Role "${activeRole.name}"`
                    : 'Cần gắn link Discord Webhook cho Role này trong /admin'
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-55 text-white text-xs font-bold shadow-xs cursor-pointer"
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
                onClick={handleCopyRankingTsv}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" /> Copy dán Excel
              </button>
              <button
                type="button"
                onClick={() => {
                  exportOndutyRankingExcel(`ems-bxh-time-online-${activeDate}.xlsx`, rankedRows);
                  showToast('Đã xuất file Excel Bảng Xếp Hạng Time Online!');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> Xuất Excel BXH
              </button>
            </div>
          )}

          {/* Full Ranked Table (High -> Low) */}
          {filteredRanked.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#CBD8EC] bg-[#F8FBFF] py-10 text-center text-xs text-[#64748B]">
              Chưa có dữ liệu Time Online trong khoảng thời gian đã chọn để xếp hạng.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-[#E5EDF8]">
              <table className="w-full text-sm text-left">
                <thead className="bg-[#F6F9FD] border-b border-[#E5EDF8] text-xs font-bold text-[#64748B]">
                  <tr>
                    <th className="px-3 py-3 text-center w-16">Hạng</th>
                    <th className="px-3 py-3 w-32">MÃ HIỆU</th>
                    <th className="px-4 py-3">TÊN INGAME</th>
                    <th className="px-3 py-3">CHỨC VỤ</th>
                    {rankRange !== 'day' && (
                      <th className="px-3 py-3 text-center">Ngày làm</th>
                    )}
                    <th className="px-4 py-3 min-w-52">Tổng Giờ Online (Cao → Thấp)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF2FA]">
                  {filteredRanked.map((r) => {
                    const pct =
                      r.totalSeconds > 0
                        ? Math.max(4, Math.min(100, Math.round((r.totalSeconds / top1Seconds) * 100)))
                        : 0;
                    const rankBadgeClass =
                      r.rank === 1 && r.totalSeconds > 0
                        ? 'bg-amber-400 text-amber-950'
                        : r.rank === 2 && r.totalSeconds > 0
                          ? 'bg-slate-300 text-slate-900'
                          : r.rank === 3 && r.totalSeconds > 0
                            ? 'bg-orange-400 text-white'
                            : 'bg-[#EEF4FF] text-[#1D4ED8]';
                    return (
                      <tr key={`${r.hoTen}-${r.rank}`} className="hover:bg-[#F8FBFF] transition">
                        <td className="px-3 py-3 text-center">
                          <span
                            className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-xs font-black tabular-nums ${rankBadgeClass}`}
                          >
                            {r.rank}
                          </span>
                        </td>
                        <td className="px-3 py-3 font-mono text-xs font-bold text-[#475569]">
                          {r.maHieu || '—'}
                        </td>
                        <td className="px-4 py-3 font-extrabold text-[#0F1B33]">{r.hoTen}</td>
                        <td className="px-3 py-3 text-xs font-semibold text-[#475569]">
                          {r.chucVu || '—'}
                        </td>
                        {rankRange !== 'day' && (
                          <td className="px-3 py-3 text-center text-xs font-bold text-[#334155] tabular-nums">
                            {r.activeDays}
                            {r.absentDays > 0 && (
                              <span className="text-rose-600 ml-1">({r.absentDays}x)</span>
                            )}
                          </td>
                        )}
                        <td className="px-4 py-3">
                          {r.totalSeconds > 0 ? (
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono font-black text-sm text-[#1D4ED8] tabular-nums">
                                  {formatSecondsHms(r.totalSeconds, false)}
                                </span>
                                <span className="text-[11px] font-semibold text-[#64748B]">
                                  {formatDurationShortVn(r.totalSeconds)}
                                </span>
                              </div>
                              <div className="h-2 rounded-full bg-[#E8EFF9] overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${
                                    r.rank === 1
                                      ? 'bg-gradient-to-r from-amber-400 to-orange-500'
                                      : r.rank === 2
                                        ? 'bg-gradient-to-r from-sky-400 to-blue-600'
                                        : 'bg-[#2563EB]'
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-rose-600 text-xs font-extrabold">
                              x (Nghỉ / 0:00:00)
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
