import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Sparkles,
  UploadCloud,
  Film,
  Image as ImageIcon,
  Play,
  Loader2,
  CheckCircle2,
  AlertCircle,
  BarChart3,
  HeartPulse,
  Bandage,
  ArrowRight,
  Copy,
  Trash2,
  Save,
  Clock,
  FileText,
  Layers,
  Settings,
  Plus,
  FileSpreadsheet,
  AlertTriangle,
  Zap,
  ScanSearch,
  ShieldCheck,
  TableProperties,
  MessageSquareText,
  Crop,
  CalendarDays,
  X,
} from 'lucide-react';
import { useEmsData } from '../context/EmsDataContext';
import type { AIAnalysisResult, AIExtractedStaff } from '../types/ems';
import {
  analyzeDemoApi,
  analyzeFramesApi,
  analyzeNativeVideoApi,
  archiveVideoApi,
  deepHuntVideoUriApi,
  type ChatVerifiedPerson,
} from '../services/api';
import {
  CROP_PRESETS,
  extractFramesFromVideo,
  type CropRect,
  type ExtractedFrame,
} from '../services/videoFrameExtractor';
import { ExcelFilterPanel } from '../components/ExcelFilterPanel';
import { AiVerifyChat } from '../components/AiVerifyChat';
import { buildExcelTsvCopy, exportStaffToExcel } from '../utils/excel';
import {
  detectDateFromFilename,
  formatDateVn,
  formatMoney,
  formatNumber,
  getTodayDateStr,
} from '../utils/format';

function scoreEmsRow(row: AIExtractedStaff): { quality: number; verified: boolean; verifyNote: string } {
  const expectedFee = row.caCuu * 8000 + row.caBang * 4000;
  const expectedScore = row.caCuu * 2 + row.caBang * 2 + row.cuoc911 + row.gioCoLuong;
  const isZeroSalary = row.caCuu === 0 && row.caBang === 0 && row.vienPhi === 0 && (row.gioCoLuong > 0 || row.cuoc911 > 0);
  const feeExact = (expectedFee > 0 && row.vienPhi === expectedFee) || isZeroSalary;
  const feeNear = expectedFee > 0 && Math.abs(row.vienPhi - expectedFee) <= 8000;
  const scoreExact = expectedScore > 0 && row.diem === expectedScore;
  const scoreNear = expectedScore > 0 && row.diem >= expectedScore && row.diem - expectedScore <= 4;

  let quality = 0;
  if (feeExact) quality += 55;
  else if (feeNear) quality += 35;
  if (scoreExact) quality += 55;
  else if (scoreNear) quality += 35;
  if (row.vienPhi > 0) quality += 5;
  if (row.diem > 0) quality += 5;
  if (row.caCuu > 0 || row.caBang > 0) quality += 5;
  if (row.gioCoLuong > 0) quality += 3;

  const verified = feeExact || scoreExact || (feeNear && scoreNear);
  const verifyNote =
    feeExact && scoreExact
      ? 'Chuẩn 100%'
      : feeExact && scoreNear
      ? 'Chuẩn game'
      : feeExact
      ? 'Khớp Viện phí'
      : scoreExact
      ? 'Khớp Điểm'
      : feeNear && scoreNear
      ? 'Chuẩn game'
      : row.caCuu > 0 || row.caBang > 0 || row.vienPhi > 0 || row.diem > 0
      ? 'Cần kiểm tra'
      : '';
  // Exact match always wins over fuzzy match when merging across batches!
  const matchBonus = row.matchType === 'fuzzy' ? 0 : 200;
  return { quality: quality + matchBonus, verified, verifyNote };
}

function normalizeKey(name: string): string {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function mergeBatchAnalysisResults(
  batches: AIAnalysisResult[],
  totalFrames: number,
  targetNames: string[]
): AIAnalysisResult {
  const staffMap = new Map<string, AIExtractedStaff & { _quality: number }>();

  for (const b of batches) {
    for (const row of b.staff || []) {
      const cleanName = String(row.hoTen || '').trim();
      if (!cleanName) continue;
      const key = normalizeKey(cleanName);
      const ev = scoreEmsRow(row);
      const enriched = {
        ...row,
        hoTen: cleanName,
        verified: ev.verified,
        verifyNote: ev.verifyNote,
        _quality: ev.quality,
      };
      const prev = staffMap.get(key);
      if (!prev || enriched._quality > prev._quality) {
        staffMap.set(key, {
          ...enriched,
          hoTen: prev && prev.hoTen.length >= cleanName.length ? prev.hoTen : cleanName,
          phutHomNay:
            typeof enriched.phutHomNay === 'number' && enriched.phutHomNay >= 0
              ? enriched.phutHomNay
              : prev?.phutHomNay ?? null,
          gioOnduty: enriched.gioOnduty || prev?.gioOnduty || '',
          ghiChu: enriched.ghiChu || prev?.ghiChu || '',
        });
      } else if (prev) {
        if (
          (prev.phutHomNay === undefined || prev.phutHomNay === null) &&
          typeof enriched.phutHomNay === 'number' &&
          enriched.phutHomNay >= 0
        ) {
          prev.phutHomNay = enriched.phutHomNay;
        }
        if (!prev.gioOnduty && enriched.gioOnduty) {
          prev.gioOnduty = enriched.gioOnduty;
        }
      }
    }
  }

  let mergedStaff: AIExtractedStaff[] = Array.from(staffMap.values()).map(({ _quality, ...rest }) => rest);
  let missingTargetNames: string[] = [];
  if (targetNames.length > 0) {
    const orderMap = new Map(targetNames.map((n, idx) => [normalizeKey(n), idx]));
    mergedStaff.sort((a, b) => {
      const ia = orderMap.get(normalizeKey(a.hoTen)) ?? 9999;
      const ib = orderMap.get(normalizeKey(b.hoTen)) ?? 9999;
      return ia - ib;
    });
    const foundKeys = new Set(mergedStaff.map((s) => normalizeKey(s.hoTen)));
    missingTargetNames = targetNames.filter((t) => !foundKeys.has(normalizeKey(t)));
  } else {
    mergedStaff.sort((a, b) => b.diem - a.diem || b.caCuu - a.caCuu);
  }

  const firstWithOverview =
    batches.find(
      (b) =>
        b.overview.caCuu !== null ||
        b.overview.caBang !== null ||
        b.overview.vienPhi !== null ||
        b.overview.gioTruc !== null
    ) || batches[0];

  const firstWithTab = batches.find((b) => b.screenTab && b.screenTab !== 'unknown') || batches[0];
  const firstWithDate = batches.find((b) => b.detectedDate)?.detectedDate || '';
  const uniqueItems = Array.from(new Set(batches.flatMap((b) => b.detectedItems || []))).slice(0, 14);
  const ignoredCount = batches.reduce((acc, b) => acc + (b.ignoredCount || 0), 0);

  const unmatchedMap = new Map<string, AIExtractedStaff>();
  for (const b of batches) {
    for (const u of b.unmatchedCandidates || []) {
      const k = normalizeKey(u.hoTen);
      if (!k || staffMap.has(k)) continue;
      if (!unmatchedMap.has(k)) unmatchedMap.set(k, u);
    }
  }

  return {
    modelUsed: batches[batches.length - 1]?.modelUsed || batches[0]?.modelUsed || 'Gemini AI',
    framesAnalyzed: totalFrames,
    summary: batches[0]?.summary || 'Đã hoàn tất phân tích video/hình ảnh theo ngày.',
    detailedDescription: batches
      .map((b, i) => (batches.length > 1 ? `Đoạn ${i + 1}: ${b.detailedDescription}` : b.detailedDescription))
      .filter(Boolean)
      .join('\n\n'),
    detectedItems: uniqueItems,
    screenTab: firstWithTab?.screenTab || 'today',
    detectedDate: firstWithDate,
    overview: firstWithOverview?.overview || {
      caCuu: null,
      caBang: null,
      vienPhi: null,
      gioTruc: null,
    },
    staff: mergedStaff,
    excelFilterApplied: targetNames.length > 0,
    missingTargetNames,
    unmatchedCandidates: Array.from(unmatchedMap.values()),
    ignoredCount,
  };
}

const HOME_WORKSPACE_SS_KEY = 'ems_ai_home_workspace_v1';

interface SavedHomeWorkspace {
  analysisResult: AIAnalysisResult | null;
  editableStaff: AIExtractedStaff[];
  recordDate: string;
  dateAutoDetectedFrom: string | null;
  saveMode: 'merge' | 'replace';
  lastSavedScanId: string | null;
  lastFileName: string;
  lastMediaType: 'image' | 'video';
}

function loadSavedWorkspace(): SavedHomeWorkspace | null {
  try {
    const raw = sessionStorage.getItem(HOME_WORKSPACE_SS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as SavedHomeWorkspace;
  } catch {
    return null;
  }
}

function buildFullStaffForSave(
  staffList: AIExtractedStaff[],
  excelTargetNames: string[]
): AIExtractedStaff[] {
  const cleanStaff = staffList.filter((s) => s.hoTen.trim().length > 0);
  if (!excelTargetNames.length) return cleanStaff;

  const byKey = new Map(cleanStaff.map((s) => [normalizeKey(s.hoTen), s]));
  const usedKeys = new Set<string>();

  const ordered: AIExtractedStaff[] = excelTargetNames.map((targetName) => {
    const k = normalizeKey(targetName);
    const found = byKey.get(k);
    if (found) {
      usedKeys.add(k);
      return { ...found, hoTen: targetName };
    }
    return {
      hoTen: targetName,
      gioCoLuong: 0,
      caCuu: 0,
      caBang: 0,
      vienPhi: 0,
      cuoc911: 0,
      diem: 0,
      ghiChu: 'Chưa thấy trên video (0)',
    };
  });

  // Preserve any extra manually-added rows not in Excel list
  for (const extra of cleanStaff) {
    const k = normalizeKey(extra.hoTen);
    if (!usedKeys.has(k)) {
      ordered.push(extra);
    }
  }

  return ordered;
}

export function HomePage() {
  const {
    db,
    selectedDate,
    setSelectedDate,
    currentDayData,
    apiKey,
    model,
    health,
    activeRole,
    setSettingsOpen,
    applyAnalysis,
    deleteScan,
    showToast,
  } = useEmsData();
  const navigate = useNavigate();

  const initialSaved = useRef<SavedHomeWorkspace | null>(loadSavedWorkspace()).current;
  const prevRoleIdRef = useRef<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [mediaType, setMediaType] = useState<'image' | 'video' | null>(null);
  const [lastFileName, setLastFileName] = useState<string>(initialSaved?.lastFileName || '');
  const [lastMediaType, setLastMediaType] = useState<'image' | 'video'>(
    initialSaved?.lastMediaType || 'image'
  );
  const [previewUrls, setPreviewUrls] = useState<string[]>([]);
  const [videoMode, setVideoMode] = useState<'frames' | 'native'>('native');
  const [frameInterval, setFrameInterval] = useState<number>(1.0);
  const [skipDuplicates, setSkipDuplicates] = useState<boolean>(true);
  const [cropRect, setCropRect] = useState<CropRect>(CROP_PRESETS.tableZoom.rect);
  const [showCropTune, setShowCropTune] = useState<boolean>(false);
  const [autoDeepVerify, setAutoDeepVerify] = useState<boolean>(false);
  const [showFullExcelStt, setShowFullExcelStt] = useState<boolean>(true);
  const [extractedFrames, setExtractedFrames] = useState<ExtractedFrame[]>([]);
  const [skippedFrameCount, setSkippedFrameCount] = useState<number>(0);
  const [progressPct, setProgressPct] = useState<number>(0);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [deepHunting, setDeepHunting] = useState<boolean>(false);

  const [customPrompt, setCustomPrompt] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [analysisResult, setAnalysisResult] = useState<AIAnalysisResult | null>(
    initialSaved?.analysisResult || null
  );
  const [editableStaff, setEditableStaff] = useState<AIExtractedStaff[]>(
    initialSaved?.editableStaff || []
  );
  const [recordDate, setRecordDate] = useState<string>(initialSaved?.recordDate || selectedDate);
  const [dateAutoDetectedFrom, setDateAutoDetectedFrom] = useState<string | null>(
    initialSaved?.dateAutoDetectedFrom || null
  );
  const [saveMode, setSaveMode] = useState<'merge' | 'replace'>(
    initialSaved?.saveMode || 'replace'
  );
  const [autoSaveAfterScan, setAutoSaveAfterScan] = useState<boolean>(true);
  const [lastSavedScanId, setLastSavedScanId] = useState<string | null>(
    initialSaved?.lastSavedScanId || null
  );
  const [saving, setSaving] = useState(false);

  const [dragActive, setDragActive] = useState(false);
  const [chatExternalPrompt, setChatExternalPrompt] = useState<{ id: number; text: string } | null>(null);
  const [archiveState, setArchiveState] = useState<{
    status: 'idle' | 'saving' | 'saved' | 'error';
    pct: number;
    note?: string;
  }>({ status: 'idle', pct: 0 });
  const lastArchivedSigRef = useRef<string>('');

  const archiveVideoSilently = (
    videoFile: File,
    dateStr: string,
    summaryText: string,
    staffCount: number
  ) => {
    const sig = `${activeRole?.id || 'default'}|${videoFile.name}|${videoFile.size}|${dateStr}`;
    if (lastArchivedSigRef.current === sig) return;
    lastArchivedSigRef.current = sig;
    setArchiveState({ status: 'saving', pct: 2 });
    archiveVideoApi({
      file: videoFile,
      recordDate: dateStr,
      scanSummary: summaryText,
      staffCount,
      onProgress: (pct) => {
        setArchiveState((prev) =>
          prev.status === 'saving' ? { status: 'saving', pct } : prev
        );
      },
    })
      .then((saved) => {
        setArchiveState({
          status: 'saved',
          pct: 100,
          note: saved.storageType === 'supabase' ? 'Đã lưu Cloud' : 'Đã lưu tạm máy chủ',
        });
      })
      .catch(() => {
        lastArchivedSigRef.current = '';
        setArchiveState({ status: 'error', pct: 0 });
      });
  };

  // Reset unsaved AI result panel if Admin switches to a different Role
  useEffect(() => {
    const nextRoleId = activeRole?.id || null;
    if (!nextRoleId) return;
    if (prevRoleIdRef.current && prevRoleIdRef.current !== nextRoleId) {
      setAnalysisResult(null);
      setEditableStaff([]);
      setLastSavedScanId(null);
      try {
        sessionStorage.removeItem(HOME_WORKSPACE_SS_KEY);
      } catch {
        // ignore
      }
    }
    prevRoleIdRef.current = nextRoleId;
  }, [activeRole?.id]);

  const askAiChatToVerifyName = (name: string) => {
    const clean = name.trim();
    if (!clean) return;
    setChatExternalPrompt({
      id: Date.now(),
      text: `Hãy soi thật kỹ lại toàn bộ khung hình video/ảnh để kiểm tra chính xác nhân sự "${clean}": có xuất hiện không, tên gốc trên màn hình là gì, và đọc chuẩn đủ 7 cột (Giờ có lương, Ca cứu, Ca băng, Viện phí, Cuộc 911, Điểm).`,
    });
    setTimeout(() => {
      document.getElementById('ai-verify-chat')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const handleApplyPersonFromChat = (person: ChatVerifiedPerson) => {
    const normalizedNew = normalizeKey(person.hoTen);
    const updatedRow: AIExtractedStaff = {
      hoTen: person.hoTen,
      videoName: person.videoName,
      matchType: normalizeKey(person.videoName) === normalizedNew ? 'exact' : 'fuzzy',
      gioCoLuong: person.gioCoLuong,
      caCuu: person.caCuu,
      caBang: person.caBang,
      vienPhi: person.vienPhi,
      cuoc911: person.cuoc911,
      diem: person.diem,
      ghiChu: person.frameHint ? `Kiểm chứng qua Chat (${person.frameHint})` : 'Kiểm chứng qua Chat AI',
      verified: person.verified,
      verifyNote: person.verifyNote,
    };

    setEditableStaff((prev) => {
      const idx = prev.findIndex((s) => normalizeKey(s.hoTen) === normalizedNew);
      if (idx !== -1) {
        return prev.map((s, i) => (i === idx ? updatedRow : s));
      }
      const next = [...prev, updatedRow];
      if (activeTargetNames.length > 0) {
        const orderMap = new Map(activeTargetNames.map((n, i) => [normalizeKey(n), i]));
        next.sort((a, b) => (orderMap.get(normalizeKey(a.hoTen)) ?? 9999) - (orderMap.get(normalizeKey(b.hoTen)) ?? 9999));
      }
      return next;
    });

    setAnalysisResult((prev) => {
      if (!prev) {
        return {
          modelUsed: 'Chat AI Kiểm Định',
          framesAnalyzed: extractedFrames.length || selectedFiles.length,
          summary: `Dữ liệu ngày ${formatDateVn(recordDate)} — Đã cập nhật nhân sự ${person.hoTen} từ Chat AI.`,
          detailedDescription: '',
          detectedItems: [],
          screenTab: 'today',
          detectedDate: recordDate,
          overview: { caCuu: null, caBang: null, vienPhi: null, gioTruc: null },
          staff: [updatedRow],
          excelFilterApplied: activeTargetNames.length > 0,
          missingTargetNames: activeTargetNames.filter((t) => normalizeKey(t) !== normalizedNew),
        };
      }
      return {
        ...prev,
        missingTargetNames: (prev.missingTargetNames || []).filter(
          (t) => normalizeKey(t) !== normalizedNew
        ),
      };
    });
  };

  const excelFilter = db?.excelFilter;
  const activeTargetNames =
    excelFilter?.enabled && excelFilter.names.length > 0 ? excelFilter.names : [];

  // Persist AI result workspace in sessionStorage so even switching to /admin or refreshing keeps the table intact
  useEffect(() => {
    try {
      if (!analysisResult) {
        sessionStorage.removeItem(HOME_WORKSPACE_SS_KEY);
        return;
      }
      const payload: SavedHomeWorkspace = {
        analysisResult,
        editableStaff,
        recordDate,
        dateAutoDetectedFrom,
        saveMode,
        lastSavedScanId,
        lastFileName: selectedFiles[0]?.name || lastFileName || 'AI Scan',
        lastMediaType: mediaType || lastMediaType || 'image',
      };
      sessionStorage.setItem(HOME_WORKSPACE_SS_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }, [
    analysisResult,
    editableStaff,
    recordDate,
    dateAutoDetectedFrom,
    saveMode,
    lastSavedScanId,
    selectedFiles,
    mediaType,
    lastFileName,
    lastMediaType,
  ]);

  // Only sync selectedDate when no active AI scan/result is open on HomePage
  useEffect(() => {
    if (!analysisResult && selectedFiles.length === 0) {
      setRecordDate(selectedDate);
    }
  }, [selectedDate, analysisResult, selectedFiles.length]);

  useEffect(() => {
    return () => {
      previewUrls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [previewUrls]);

  useEffect(() => {
    return () => {
      extractedFrames.forEach((f) => URL.revokeObjectURL(f.previewUrl));
    };
  }, [extractedFrames]);

  const handleFilesSelected = (fileList: FileList | File[]) => {
    const arr = Array.from(fileList).filter(
      (f) => f.type.startsWith('image/') || f.type.startsWith('video/')
    );
    if (!arr.length) {
      setErrorMsg('Vui lòng chọn tệp hình ảnh (JPG, PNG, WebP) hoặc video (MP4, WebM, MOV).');
      return;
    }

    setErrorMsg(null);
    setAnalysisResult(null);
    setLastSavedScanId(null);
    setExtractedFrames([]);
    setSkippedFrameCount(0);
    setProgressPct(0);
    setArchiveState({ status: 'idle', pct: 0 });

    const firstVideo = arr.find((f) => f.type.startsWith('video/'));
    const primaryFile = firstVideo || arr[0];
    const autoDate = detectDateFromFilename(primaryFile.name);
    if (autoDate) {
      setRecordDate(autoDate);
      setDateAutoDetectedFrom(`Tự nhận ngày ${formatDateVn(autoDate)} từ tên tệp`);
    } else {
      setDateAutoDetectedFrom(null);
    }

    if (firstVideo) {
      setMediaType('video');
      setSelectedFiles([firstVideo]);
      setPreviewUrls([URL.createObjectURL(firstVideo)]);
    } else {
      setMediaType('image');
      const imgs = arr.slice(0, 20);
      setSelectedFiles(imgs);
      setPreviewUrls(imgs.map((f) => URL.createObjectURL(f)));
    }
  };

  const clearSelected = () => {
    setSelectedFiles([]);
    setMediaType(null);
    setPreviewUrls([]);
    setExtractedFrames([]);
    setSkippedFrameCount(0);
    setProgressPct(0);
    setArchiveState({ status: 'idle', pct: 0 });
    setErrorMsg(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  useEffect(() => {
    if (!analyzing) return;
    const start = Date.now();
    setElapsedSec(0);
    const timer = setInterval(() => {
      setElapsedSec(Math.round((Date.now() - start) / 100) / 10);
    }, 200);
    return () => clearInterval(timer);
  }, [analyzing]);

  const runBatchedImageAnalysis = async (
    filesToScan: File[],
    sourceType: 'image' | 'video',
    overrideTargetNames?: string[],
    deepHunt = false
  ) => {
    const targets = overrideTargetNames ?? activeTargetNames;
    // High-accuracy 3-frame batches running 2 in parallel
    const CLIENT_BATCH_SIZE = 3;
    const CONCURRENCY = 2;
    const slices: File[][] = [];
    for (let i = 0; i < filesToScan.length; i += CLIENT_BATCH_SIZE) {
      slices.push(filesToScan.slice(i, i + CLIENT_BATCH_SIZE));
    }

    const totalBatches = slices.length;
    const completedBatches: AIAnalysisResult[] = new Array(totalBatches);
    let completedCount = 0;
    let nextIdx = 0;

    setStatusMessage(
      `${deepHunt ? '🔍 Quét sâu' : '⚡ AI cao cấp đang soi'} ngày ${formatDateVn(recordDate)} (${filesToScan.length} khung HD / ${totalBatches} đợt song song)...`
    );

    const worker = async () => {
      while (nextIdx < totalBatches) {
        const idx = nextIdx++;
        const slice = slices[idx];
        const batchRes = await analyzeFramesApi({
          files: slice,
          apiKey,
          model,
          customPrompt,
          sourceType,
          targetNames: targets,
          deepHunt,
          recordDate,
        });
        completedBatches[idx] = batchRes;
        completedCount++;
        setProgressPct(Math.round(25 + (completedCount / totalBatches) * 75));
        setStatusMessage(
          `${deepHunt ? '🔍 Quét sâu' : '⚡ Quét ngày ' + formatDateVn(recordDate)}: xong ${completedCount}/${totalBatches} đợt (${filesToScan.length} khung HD)...`
        );

        if (!deepHunt) {
          const validSoFar = completedBatches.filter(Boolean);
          const liveMerged = mergeBatchAnalysisResults(validSoFar, filesToScan.length, targets);
          setAnalysisResult(liveMerged);
          setEditableStaff(liveMerged.staff || []);
        }
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, totalBatches) }, () => worker())
    );

    return mergeBatchAnalysisResults(completedBatches.filter(Boolean), filesToScan.length, targets);
  };

  const handleDeepHuntMissing = async () => {
    if (!analysisResult?.missingTargetNames?.length || !selectedFiles.length || !mediaType) return;
    const missingList = analysisResult.missingTargetNames;
    setErrorMsg(null);
    setDeepHunting(true);
    setAnalyzing(true);
    setProgressPct(5);

    try {
      let huntedStaff: AIExtractedStaff[] = [];
      let framesCountUsed: number | null = analysisResult.framesAnalyzed;

      // FAST PATH (~4-6s!): If video is already cached on Google AI, deep-hunt at 3fps HD with ZERO re-upload!
      if (mediaType === 'video' && analysisResult.cachedVideoRef?.fileUri) {
        setProgressPct(35);
        setStatusMessage(
          `Đang soi sâu trực tiếp 3fps HD trên video đã tải (chỉ ~5 giây) để tìm ${missingList.length} tên: ${missingList.slice(0, 3).join(', ')}...`
        );
        try {
          const directHunt = await deepHuntVideoUriApi({
            fileUri: analysisResult.cachedVideoRef.fileUri,
            fileName: analysisResult.cachedVideoRef.fileName,
            mimeType: analysisResult.cachedVideoRef.mimeType,
            videoDurationSec: analysisResult.cachedVideoRef.durationSec,
            missingNames: missingList,
            recordDate,
            apiKey,
            model,
          });
          huntedStaff = directHunt.staff || [];
          setProgressPct(95);
        } catch {
          // If the 10-min Google File cache expired, fall back gracefully to local HD frames
          huntedStaff = [];
          const extracted = await extractFramesFromVideo(selectedFiles[0], {
            intervalSec: 0.6,
            maxFrames: 36,
            skipDuplicates: true,
            cropRect: CROP_PRESETS.tableZoom.rect,
            onProgress: (pct) => setProgressPct(Math.round(pct * 0.25)),
          });
          setExtractedFrames(extracted.frames);
          setSkippedFrameCount(extracted.skippedDuplicates);
          framesCountUsed = extracted.frames.length;
          const huntRes = await runBatchedImageAnalysis(
            extracted.frames.map((f) => f.file),
            'video',
            missingList,
            true
          );
          huntedStaff = huntRes.staff || [];
        }
      } else {
        let framesToHunt: File[];
        if (mediaType === 'video') {
          setStatusMessage(
            `Đang trích xuất khung hình rõ cả tab "Hôm nay" + bảng EMS để truy tìm đúng ${missingList.length} tên còn thiếu...`
          );
          const extracted = await extractFramesFromVideo(selectedFiles[0], {
            intervalSec: 0.6,
            maxFrames: 36,
            skipDuplicates: true,
            cropRect: CROP_PRESETS.tableZoom.rect,
            onProgress: (pct) => setProgressPct(Math.round(pct * 0.25)),
          });
          setExtractedFrames(extracted.frames);
          setSkippedFrameCount(extracted.skippedDuplicates);
          framesToHunt = extracted.frames.map((f) => f.file);
        } else {
          framesToHunt = selectedFiles;
        }
        framesCountUsed = framesToHunt.length;
        const huntRes = await runBatchedImageAnalysis(framesToHunt, mediaType, missingList, true);
        huntedStaff = huntRes.staff || [];
      }

      // STRICT MERGE:
      // 1. NEVER touch or overwrite people already found in Pass 1!
      // 2. ONLY accept a hunted person if their name is in missingList AND their numbers pass EMS verification (prevents garbage/hallucinations)!
      const missingKeySet = new Set(missingList.map((n) => normalizeKey(n)));
      const combinedMap = new Map<string, AIExtractedStaff>();
      for (const s of editableStaff) {
        combinedMap.set(normalizeKey(s.hoTen), s);
      }
      let newlyFoundCount = 0;
      let rejectedInvalidCount = 0;
      for (const s of huntedStaff) {
        const k = normalizeKey(s.hoTen);
        if (!missingKeySet.has(k) || combinedMap.has(k)) continue;
        const ev = scoreEmsRow(s);
        const isZeroSalaryValid =
          s.caCuu === 0 &&
          s.caBang === 0 &&
          s.vienPhi === 0 &&
          s.gioCoLuong > 0 &&
          s.diem === s.gioCoLuong + s.cuoc911;
        if (!ev.verified && !isZeroSalaryValid) {
          rejectedInvalidCount++;
          continue;
        }
        newlyFoundCount++;
        combinedMap.set(k, {
          ...s,
          verified: true,
          verifyNote: ev.verifyNote || 'Chuẩn 100%',
        });
      }

      const orderMap = new Map(activeTargetNames.map((n, idx) => [normalizeKey(n), idx]));
      const mergedList = Array.from(combinedMap.values()).sort((a, b) => {
        const ia = orderMap.get(normalizeKey(a.hoTen)) ?? 9999;
        const ib = orderMap.get(normalizeKey(b.hoTen)) ?? 9999;
        return ia - ib;
      });

      const foundKeys = new Set(mergedList.map((s) => normalizeKey(s.hoTen)));
      const stillMissing = activeTargetNames.filter((t) => !foundKeys.has(normalizeKey(t)));

      setEditableStaff(mergedList);
      setAnalysisResult({
        ...analysisResult,
        modelUsed: `${analysisResult.modelUsed}${newlyFoundCount > 0 ? ` + Soi sâu (+${newlyFoundCount})` : ''}`,
        framesAnalyzed: framesCountUsed,
        staff: mergedList,
        missingTargetNames: stillMissing,
      });

      showToast(
        newlyFoundCount > 0
          ? `Quét sâu đã tìm chuẩn xác thêm ${newlyFoundCount}/${missingList.length} tên còn thiếu (đã khớp công thức 100%)!`
          : rejectedInvalidCount > 0
            ? 'Đã quét sâu nhưng loại bỏ kết quả không khớp công thức để tránh sai số — bạn có thể dùng Chat AI soi 1 khung hình cụ thể!'
            : 'Đã rà kỹ toàn video (chỉ tab Hôm nay) nhưng các tên này không xuất hiện trong video!'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi khi quét sâu tìm tên còn thiếu.');
    } finally {
      setDeepHunting(false);
      setAnalyzing(false);
      setStatusMessage('');
    }
  };

  const handleAnalyze = async () => {
    if (!selectedFiles.length || !mediaType) {
      setErrorMsg('Hãy tải lên hình ảnh hoặc video trước khi bấm Phân tích.');
      return;
    }

    setErrorMsg(null);
    setLastSavedScanId(null);
    setAnalyzing(true);
    setProgressPct(5);

    try {
      let finalResult: AIAnalysisResult;

      const runHdFrameScan = async () => {
        setStatusMessage('Đang tách nhanh khung hình HD theo vùng cắt bảng EMS...');
        const extracted = await extractFramesFromVideo(selectedFiles[0], {
          intervalSec: frameInterval,
          maxFrames: 18,
          skipDuplicates,
          cropRect,
          onProgress: (pct) => setProgressPct(Math.round(pct * 0.25)),
        });
        setExtractedFrames(extracted.frames);
        setSkippedFrameCount(extracted.skippedDuplicates);

        if (!extracted.frames.length) {
          throw new Error('Không tách được khung hình nào từ video này.');
        }

        return runBatchedImageAnalysis(
          extracted.frames.map((f) => f.file),
          'video'
        );
      };

      if (mediaType === 'image') {
        finalResult = await runBatchedImageAnalysis(selectedFiles, 'image');
      } else if (videoMode === 'frames') {
        finalResult = await runHdFrameScan();
      } else {
        // Pure Native Video scanning via direct Browser -> Google Gemini File API (supports up to 2 GB, never falls back to frames!)
        finalResult = await analyzeNativeVideoApi({
          video: selectedFiles[0],
          apiKey,
          model,
          customPrompt,
          targetNames: activeTargetNames,
          recordDate,
          onProgress: (pct, msg) => {
            setProgressPct(pct);
            setStatusMessage(msg);
          },
        });
        setProgressPct(100);
      }

      // Automatic Pass 2 Deep Verification if any Excel STT names are still missing!
      if (
        autoDeepVerify &&
        activeTargetNames.length > 0 &&
        finalResult.missingTargetNames &&
        finalResult.missingTargetNames.length > 0 &&
        mediaType === 'video'
      ) {
        setDeepHunting(true);
        const missingList = finalResult.missingTargetNames;
        setStatusMessage(
          `🔍 Tự động kích hoạt Vòng 2 (0.45s HD + Zoom bảng) để kiểm tra kỹ ${missingList.length} tên còn thiếu...`
        );
        const denseExtracted = await extractFramesFromVideo(selectedFiles[0], {
          intervalSec: 0.45,
          maxFrames: 45,
          skipDuplicates: true,
          cropRect,
          onProgress: (pct) => setProgressPct(Math.round(pct * 0.25)),
        });
        setExtractedFrames(denseExtracted.frames);
        setSkippedFrameCount(denseExtracted.skippedDuplicates);

        const pass2 = await runBatchedImageAnalysis(
          denseExtracted.frames.map((f) => f.file),
          'video',
          missingList,
          true
        );

        const combinedMap = new Map<string, AIExtractedStaff & { _quality: number }>();
        for (const row of [...(finalResult.staff || []), ...(pass2.staff || [])]) {
          const k = normalizeKey(row.hoTen);
          const ev = scoreEmsRow(row);
          const prev = combinedMap.get(k);
          if (!prev || ev.quality > prev._quality) {
            combinedMap.set(k, { ...row, verified: ev.verified, verifyNote: ev.verifyNote, _quality: ev.quality });
          }
        }
        const orderMap = new Map(activeTargetNames.map((n, idx) => [normalizeKey(n), idx]));
        const mergedFinal: AIExtractedStaff[] = Array.from(combinedMap.values())
          .map(({ _quality, ...rest }) => rest)
          .sort((a, b) => (orderMap.get(normalizeKey(a.hoTen)) ?? 9999) - (orderMap.get(normalizeKey(b.hoTen)) ?? 9999));

        const foundSet = new Set(mergedFinal.map((s) => normalizeKey(s.hoTen)));
        const stillMissing = activeTargetNames.filter((t) => !foundSet.has(normalizeKey(t)));
        const extraUnmatched = Array.from(
          new Map(
            [...(finalResult.unmatchedCandidates || []), ...(pass2.unmatchedCandidates || [])]
              .filter((u) => !foundSet.has(normalizeKey(u.hoTen)))
              .map((u) => [normalizeKey(u.hoTen), u])
          ).values()
        );

        finalResult = {
          ...finalResult,
          modelUsed: `${pass2.modelUsed} • 2 vòng kiểm định`,
          framesAnalyzed: denseExtracted.frames.length,
          staff: mergedFinal,
          missingTargetNames: stillMissing,
          unmatchedCandidates: extraUnmatched,
        };
        setDeepHunting(false);
      }

      setAnalysisResult(finalResult);
      setEditableStaff(finalResult.staff || []);
      // On "Hiệu quả ngày DD/MM • Bảng lương EMS" (quay bù qua ngày mới), the date printed on the modal title is authoritative over Bandicam's recording timestamp!
      const preferModalTitleDate =
        finalResult.screenTab === 'payroll_daily' && Boolean(finalResult.detectedDate);
      const shouldUseDetectedDate =
        Boolean(finalResult.detectedDate) && (!dateAutoDetectedFrom || preferModalTitleDate);
      const finalDate = shouldUseDetectedDate ? finalResult.detectedDate! : recordDate;
      if (shouldUseDetectedDate && finalResult.detectedDate) {
        setRecordDate(finalResult.detectedDate);
        setDateAutoDetectedFrom(
          preferModalTitleDate
            ? `Tự nhận ngày ${formatDateVn(finalResult.detectedDate)} từ tiêu đề Bảng duyệt lương`
            : `AI đọc được ngày ${formatDateVn(finalResult.detectedDate)} trên màn hình`
        );
      }

      // CRITICAL SAFETY GUARD: NEVER auto-save 22 zeros over an existing day if AI extracted 0 staff!
      if (autoSaveAfterScan && (finalResult.staff?.length || 0) > 0) {
        const fullStaffToSave = buildFullStaffForSave(finalResult.staff || [], activeTargetNames);
        const fileNameToSave = selectedFiles[0]?.name || lastFileName || 'AI Scan';
        const mediaTypeToSave = mediaType || lastMediaType || 'image';
        setLastFileName(fileNameToSave);
        setLastMediaType(mediaTypeToSave);
        const savedId = await applyAnalysis({
          recordDate: finalDate,
          mode: saveMode,
          fileName: fileNameToSave,
          mediaType: mediaTypeToSave,
          result: {
            ...finalResult,
            staff: fullStaffToSave,
          },
        });
        setLastSavedScanId(savedId);
      } else if ((finalResult.staff?.length || 0) === 0) {
        setErrorMsg(
          `AI (${finalResult.modelUsed}) chưa trích xuất được dòng nhân sự nào nên hệ thống ĐÃ CHẶN TỰ ĐỘNG LƯU để tránh ghi đè 0 vào ngày ${formatDateVn(finalDate)}. Hãy thử bấm "AI Phân tích ngay" lại nhé!`
        );
      } else {
        showToast(
          activeTargetNames.length > 0
            ? `Hoàn tất ngày ${formatDateVn(finalDate)}! Khớp ${finalResult.staff.length}/${activeTargetNames.length} tên Excel.`
            : `Hoàn tất ngày ${formatDateVn(finalDate)}! AI đã trích xuất ${finalResult.staff.length} nhân sự.`
        );
      }

      // Automatically archive uploaded video into the Role's Admin Video Vault in the background (non-blocking)
      if (mediaType === 'video' && selectedFiles[0]) {
        archiveVideoSilently(
          selectedFiles[0],
          finalDate,
          finalResult.summary || '',
          finalResult.staff?.length || 0
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Phân tích thất bại.';
      setErrorMsg(msg);
      if (msg.includes('API Key')) {
        setSettingsOpen(true);
      }
    } finally {
      setAnalyzing(false);
      setStatusMessage('');
    }
  };

  const handleDemoAnalyze = async () => {
    setErrorMsg(null);
    setLastSavedScanId(null);
    setAnalyzing(true);
    setStatusMessage('Đang chạy mô phỏng AI đọc ảnh mẫu EMS...');
    try {
      const result = await analyzeDemoApi({
        fileName: selectedFiles[0]?.name || 'ems-hieu-suat-mau.jpg',
        mediaType: mediaType || 'image',
        targetNames: activeTargetNames,
        recordDate,
      });
      setAnalysisResult(result);
      setEditableStaff(result.staff || []);
      showToast(`Hoàn tất chạy thử AI Demo cho ngày ${formatDateVn(recordDate)}!`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi chạy thử demo.');
    } finally {
      setAnalyzing(false);
      setStatusMessage('');
    }
  };

  const handleUpdateExtractedRow = (
    idx: number,
    field: keyof AIExtractedStaff,
    value: string
  ) => {
    setEditableStaff((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        if (field === 'hoTen' || field === 'ghiChu') {
          return { ...row, [field]: value };
        }
        return { ...row, [field]: Number(value) || 0 };
      })
    );
  };

  const handleAddEmptyRow = () => {
    setEditableStaff((prev) => [
      ...prev,
      {
        hoTen: '',
        gioCoLuong: 0,
        caCuu: 0,
        caBang: 0,
        vienPhi: 0,
        cuoc911: 0,
        diem: 0,
        ghiChu: '',
      },
    ]);
  };

  const handleRemoveRow = (idx: number) => {
    setEditableStaff((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleRejectFuzzyMatch = (staffIdx: number) => {
    const target = editableStaff[staffIdx];
    if (!target) return;
    const rawVideoRow: AIExtractedStaff = {
      ...target,
      hoTen: target.videoName || target.hoTen,
      matchType: 'exact',
      ghiChu: '',
    };
    setEditableStaff((prev) => prev.filter((_, i) => i !== staffIdx));
    setAnalysisResult((prev) => {
      if (!prev) return prev;
      const nextMissing = Array.from(new Set([...(prev.missingTargetNames || []), target.hoTen]));
      const nextUnmatched = [rawVideoRow, ...(prev.unmatchedCandidates || [])];
      return {
        ...prev,
        missingTargetNames: nextMissing,
        unmatchedCandidates: nextUnmatched,
      };
    });
    showToast(`Đã gỡ khớp nhầm "${target.videoName || target.hoTen}" khỏi "${target.hoTen}"!`);
  };

  const handleApplyAndSave = async () => {
    if (!analysisResult) return;
    setSaving(true);
    try {
      const fullStaffToSave = buildFullStaffForSave(editableStaff, activeTargetNames);
      const savedId = await applyAnalysis({
        recordDate,
        mode: saveMode,
        fileName: selectedFiles[0]?.name || lastFileName || 'ems-hieu-suat-mau.jpg',
        mediaType: mediaType || lastMediaType || 'image',
        scanId: lastSavedScanId,
        result: {
          ...analysisResult,
          staff: fullStaffToSave,
        },
      });
      if (savedId) setLastSavedScanId(savedId);
    } finally {
      setSaving(false);
    }
  };

  const handleExportResultExcel = () => {
    exportStaffToExcel({
      filename: `ems-ngay-${recordDate}.xlsx`,
      mode: 'hieu-suat',
      staff: editableStaff,
      excelTargetNames: activeTargetNames,
    });
    showToast(`Đã xuất tệp Excel (.xlsx) ngày ${formatDateVn(recordDate)} theo đúng STT!`);
  };

  const handleCopyTsvExcel = () => {
    const tsv = buildExcelTsvCopy({
      mode: 'hieu-suat',
      staff: editableStaff,
      excelTargetNames: activeTargetNames,
      includeHeader: true,
    });
    navigator.clipboard.writeText(tsv);
    showToast('Đã sao chép bảng theo đúng STT — mở Excel và nhấn Ctrl+V để dán ngay!');
  };

  // Build ordered rows aligned with Excel STT (1, 2, 3...) when showFullExcelStt is enabled
  const sttDisplayRows: {
    stt: number;
    staffIndex: number | null;
    missing: boolean;
    row: AIExtractedStaff;
  }[] = (() => {
    if (analysisResult?.excelFilterApplied && activeTargetNames.length > 0 && showFullExcelStt) {
      const idxByKey = new Map(editableStaff.map((s, idx) => [normalizeKey(s.hoTen), idx]));
      return activeTargetNames.map((targetName, i) => {
        const staffIdx = idxByKey.get(normalizeKey(targetName));
        if (staffIdx !== undefined) {
          return { stt: i + 1, staffIndex: staffIdx, missing: false, row: editableStaff[staffIdx] };
        }
        return {
          stt: i + 1,
          staffIndex: null,
          missing: true,
          row: {
            hoTen: targetName,
            gioCoLuong: 0,
            caCuu: 0,
            caBang: 0,
            vienPhi: 0,
            cuoc911: 0,
            diem: 0,
            ghiChu: '',
          },
        };
      });
    }
    return editableStaff.map((row, idx) => ({
      stt: idx + 1,
      staffIndex: idx,
      missing: false,
      row,
    }));
  })();

  const handleEditSttCell = (
    item: { staffIndex: number | null; row: AIExtractedStaff },
    field: keyof AIExtractedStaff,
    value: string
  ) => {
    if (item.staffIndex !== null) {
      handleUpdateExtractedRow(item.staffIndex, field, value);
    } else {
      // Materialize missing STT row into editableStaff when user edits it directly
      const nextRow: AIExtractedStaff = {
        ...item.row,
        [field]: field === 'hoTen' || field === 'ghiChu' ? value : Number(value) || 0,
      };
      setEditableStaff((prev) => [...prev, nextRow]);
    }
  };

  const copyDescription = () => {
    if (!analysisResult) return;
    const text = `${analysisResult.summary}\n\n${analysisResult.detailedDescription}\n\nDanh sách nhân sự (${editableStaff.length}):\n${editableStaff
      .map(
        (s, i) =>
          `${i + 1}. ${s.hoTen} — Ca cứu: ${s.caCuu} | Băng gạc: ${s.caBang} | Giờ: ${s.gioCoLuong} | Viện phí: ${formatMoney(
            s.vienPhi
          )} | 911: ${s.cuoc911} | Điểm: ${s.diem}`
      )
      .join('\n')}`;
    navigator.clipboard.writeText(text);
    showToast('Đã sao chép toàn bộ nội dung AI phân tích!');
  };

  const hasKey = Boolean(apiKey || health?.hasServerApiKey);

  return (
    <div className="space-y-6">
      {/* Main 2-Column Studio: Left = AI Video/Image Analyzer, Right = Excel Whitelist Filter */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* Left: AI Video & Image Uploader (7 cols) */}
        <section className="xl:col-span-7 rounded-3xl bg-white border border-[#DCE6F5] shadow-xs overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-[#EAF0FA] bg-gradient-to-r from-[#F7FAFF] via-white to-[#F4F8FF] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#2563EB] to-[#1D4ED8] text-white flex items-center justify-center shadow-md shadow-blue-600/20 shrink-0">
                <Sparkles className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-extrabold text-[#0F1B33] truncate">
                  Phân tích Video &amp; Hình ảnh
                </h2>
                <p className="text-xs text-[#64748B] truncate">
                  Tải thẳng lên Google AI (tới 2GB) • Tự động lọc riêng tab Hôm nay
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {!hasKey && (
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold hover:bg-amber-100 transition cursor-pointer"
                >
                  <Settings className="w-3.5 h-3.5" />
                  Gắn AI Key
                </button>
              )}
              <button
                type="button"
                onClick={handleDemoAnalyze}
                disabled={analyzing}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EEF4FF] border border-[#C8DCFF] text-[#1D4ED8] text-xs font-bold hover:bg-[#E1ECFF] transition cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Chạy thử Demo
              </button>
            </div>
          </div>

          <div className="p-5 space-y-4 flex-1 flex flex-col">
            {/* Dropzone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                if (e.dataTransfer.files?.length) {
                  handleFilesSelected(e.dataTransfer.files);
                }
              }}
              onClick={() => !selectedFiles.length && fileInputRef.current?.click()}
              className={`rounded-2xl border-2 border-dashed transition-all p-5 ${
                dragActive
                  ? 'border-[#2563EB] bg-[#EEF4FF]'
                  : selectedFiles.length
                  ? 'border-[#CBD8EC] bg-[#F8FBFF]'
                  : 'border-[#C6D5EC] bg-[#F8FBFF] hover:border-[#2563EB] hover:bg-[#F2F7FF] cursor-pointer'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,video/*"
                multiple
                className="hidden"
                onChange={(e) => e.target.files?.length && handleFilesSelected(e.target.files)}
              />

              {!selectedFiles.length ? (
                <div className="text-center py-5 space-y-3">
                  <div className="w-13 h-13 mx-auto rounded-2xl bg-[#E8F0FE] text-[#2563EB] flex items-center justify-center">
                    <UploadCloud className="w-7 h-7" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-[#0F1B33]">
                      Kéo thả Video hoặc Hình ảnh vào đây, hoặc bấm chọn tệp
                    </p>
                    <p className="text-xs text-[#64748B] mt-1">
                      Hỗ trợ quay màn hình bảng EMS (MP4, WebM, MOV) hoặc nhiều ảnh chụp (JPG, PNG)
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#0B1528] text-white text-xs font-bold truncate max-w-xs">
                        {mediaType === 'video' ? (
                          <Film className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                        ) : (
                          <ImageIcon className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                        )}
                        <span className="truncate">
                          {mediaType === 'video'
                            ? selectedFiles[0].name
                            : `${selectedFiles.length} hình ảnh`}
                        </span>
                      </span>
                      <span className="text-xs text-[#64748B] shrink-0">
                        ({(selectedFiles.reduce((a, f) => a + f.size, 0) / (1024 * 1024)).toFixed(1)} MB)
                      </span>
                      {mediaType === 'video' && archiveState.status === 'saving' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-[10px] font-bold shrink-0 tabular-nums">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          Lưu kho {archiveState.pct}%
                        </span>
                      )}
                      {mediaType === 'video' && archiveState.status === 'saved' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold shrink-0">
                          <CheckCircle2 className="w-3 h-3" />
                          {archiveState.note || 'Đã lưu kho'}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          fileInputRef.current?.click();
                        }}
                        className="px-3 py-1.5 rounded-xl bg-white border border-[#CBD8EC] hover:border-[#2563EB] text-xs font-semibold text-[#1E293B] cursor-pointer"
                      >
                        Đổi tệp
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          clearSelected();
                        }}
                        className="px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 text-xs font-semibold hover:bg-rose-100 cursor-pointer"
                      >
                        Xóa
                      </button>
                    </div>
                  </div>

                  {mediaType === 'video' && previewUrls[0] ? (
                    <div className="space-y-3">
                      <div className="relative rounded-2xl overflow-hidden bg-slate-950 border border-[#DCE6F5] shadow-inner">
                        <video src={previewUrls[0]} controls className="w-full max-h-72 object-contain mx-auto" />
                        {/* Live Visual Crop Overlay showing exact area AI zooms into */}
                        {videoMode === 'frames' &&
                          (cropRect.left > 0 ||
                            cropRect.top > 0 ||
                            cropRect.right < 1 ||
                            cropRect.bottom < 1) && (
                            <div
                              className="pointer-events-none absolute border-2 border-emerald-400 bg-emerald-400/10 shadow-[0_0_0_9999px_rgba(11,21,40,0.45)] transition-all"
                              style={{
                                left: `${cropRect.left * 100}%`,
                                top: `${cropRect.top * 100}%`,
                                width: `${(cropRect.right - cropRect.left) * 100}%`,
                                height: `${(cropRect.bottom - cropRect.top) * 100}%`,
                              }}
                            >
                              <span className="absolute -top-5 left-0 px-1.5 py-0.5 rounded bg-emerald-500 text-white text-[9px] font-extrabold whitespace-nowrap">
                                Vùng AI sẽ phóng to để đọc chữ
                              </span>
                            </div>
                          )}
                      </div>

                      {/* Sleek 1-Line Mode Switch */}
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white border border-[#DCE6F5] px-3 py-2">
                        <div className="inline-flex items-center p-0.5 rounded-lg bg-[#F1F5F9] border border-[#E2E8F0]">
                          <button
                            type="button"
                            onClick={() => setVideoMode('native')}
                            className={`px-3 py-1.5 rounded-md text-xs font-bold transition cursor-pointer ${
                              videoMode === 'native'
                                ? 'bg-[#2563EB] text-white shadow-xs'
                                : 'text-[#475569] hover:text-[#0F1B33]'
                            }`}
                          >
                            Nguyên file Video HD (Khuyên dùng)
                          </button>
                          <button
                            type="button"
                            onClick={() => setVideoMode('frames')}
                            className={`px-3 py-1.5 rounded-md text-xs font-bold transition cursor-pointer ${
                              videoMode === 'frames'
                                ? 'bg-[#2563EB] text-white shadow-xs'
                                : 'text-[#475569] hover:text-[#0F1B33]'
                            }`}
                          >
                            Cắt khung ảnh
                          </button>
                        </div>
                        <span className="text-[11px] font-medium text-[#64748B]">
                          {videoMode === 'native'
                            ? 'Xem xuyên suốt cả video • Tải thẳng Google AI tốc độ cao'
                            : 'Cắt sát vùng bảng số liệu rồi đọc từng cụm ảnh'}
                        </span>
                      </div>

                      {/* Frame-mode controls (only visible when user switches to 'Cắt khung ảnh') */}
                      {videoMode === 'frames' && (
                        <div className="rounded-xl bg-white border border-[#DCE6F5] p-3 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#334155]">
                              <Crop className="w-3.5 h-3.5 text-emerald-600" />
                              Vùng bảng cần cắt:
                            </span>
                            <button
                              type="button"
                              onClick={() => setShowCropTune((v) => !v)}
                              className="text-[11px] font-bold text-[#2563EB] hover:underline cursor-pointer"
                            >
                              {showCropTune ? 'Ẩn chỉnh 4 cạnh' : 'Chỉnh 4 cạnh'}
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {Object.entries(CROP_PRESETS).map(([key, preset]) => {
                              const isActive =
                                Math.abs(cropRect.left - preset.rect.left) < 0.01 &&
                                Math.abs(cropRect.top - preset.rect.top) < 0.01 &&
                                Math.abs(cropRect.right - preset.rect.right) < 0.01 &&
                                Math.abs(cropRect.bottom - preset.rect.bottom) < 0.01;
                              return (
                                <button
                                  key={key}
                                  type="button"
                                  onClick={() => setCropRect(preset.rect)}
                                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                                    isActive
                                      ? 'bg-emerald-600 border-emerald-600 text-white'
                                      : 'bg-[#F8FBFF] border-[#CBD8EC] text-[#334155] hover:border-emerald-500'
                                  }`}
                                >
                                  {preset.label}
                                </button>
                              );
                            })}
                          </div>
                          {showCropTune && (
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-[10px] font-semibold text-[#475569]">
                              <label>
                                Trái: {Math.round(cropRect.left * 100)}%
                                <input
                                  type="range"
                                  min={0}
                                  max={0.75}
                                  step={0.02}
                                  value={cropRect.left}
                                  onChange={(e) => {
                                    const v = Number(e.target.value);
                                    setCropRect((r) => ({ ...r, left: Math.min(v, r.right - 0.15) }));
                                  }}
                                  className="w-full accent-emerald-600"
                                />
                              </label>
                              <label>
                                Phải: {Math.round(cropRect.right * 100)}%
                                <input
                                  type="range"
                                  min={0.25}
                                  max={1}
                                  step={0.02}
                                  value={cropRect.right}
                                  onChange={(e) => {
                                    const v = Number(e.target.value);
                                    setCropRect((r) => ({ ...r, right: Math.max(v, r.left + 0.15) }));
                                  }}
                                  className="w-full accent-emerald-600"
                                />
                              </label>
                              <label>
                                Trên: {Math.round(cropRect.top * 100)}%
                                <input
                                  type="range"
                                  min={0}
                                  max={0.75}
                                  step={0.02}
                                  value={cropRect.top}
                                  onChange={(e) => {
                                    const v = Number(e.target.value);
                                    setCropRect((r) => ({ ...r, top: Math.min(v, r.bottom - 0.15) }));
                                  }}
                                  className="w-full accent-emerald-600"
                                />
                              </label>
                              <label>
                                Dưới: {Math.round(cropRect.bottom * 100)}%
                                <input
                                  type="range"
                                  min={0.25}
                                  max={1}
                                  step={0.02}
                                  value={cropRect.bottom}
                                  onChange={(e) => {
                                    const v = Number(e.target.value);
                                    setCropRect((r) => ({ ...r, bottom: Math.max(v, r.top + 0.15) }));
                                  }}
                                  className="w-full accent-emerald-600"
                                />
                              </label>
                            </div>
                          )}
                          <div className="pt-2 border-t border-[#EDF2FA] grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-center">
                            <div>
                              <div className="flex items-center justify-between text-[11px] font-semibold text-[#334155] mb-1">
                                <span>Nhịp cắt khung</span>
                                <span className="text-[#2563EB] font-bold">{frameInterval}s / ảnh</span>
                              </div>
                              <input
                                type="range"
                                min={0.4}
                                max={2.5}
                                step={0.1}
                                value={frameInterval}
                                onChange={(e) => setFrameInterval(Number(e.target.value))}
                                className="w-full accent-[#2563EB]"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="flex items-center gap-2 text-[11px] font-semibold text-[#334155] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={autoDeepVerify}
                                  onChange={(e) => setAutoDeepVerify(e.target.checked)}
                                  className="accent-[#2563EB] rounded"
                                />
                                <span>Tự kiểm định 2 vòng nếu thiếu tên</span>
                              </label>
                              <label className="flex items-center gap-2 text-[11px] font-semibold text-[#334155] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={skipDuplicates}
                                  onChange={(e) => setSkipDuplicates(e.target.checked)}
                                  className="accent-emerald-600 rounded"
                                />
                                <span>Bỏ khung đứng yên trùng lặp</span>
                              </label>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {previewUrls.map((url, idx) => (
                        <div
                          key={url}
                          className="relative rounded-xl overflow-hidden border border-[#DCE6F5] bg-white aspect-video"
                        >
                          <img
                            src={url}
                            alt={selectedFiles[idx]?.name}
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-[#0B1528]/80 text-white text-[10px] font-semibold truncate max-w-[90%]">
                            {selectedFiles[idx]?.name}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {extractedFrames.length > 0 && (
                    <div className="pt-1">
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="font-bold text-[#334155]">
                          Khung hình HD đã lọc ({extractedFrames.length} khung khác biệt)
                        </span>
                        {skippedFrameCount > 0 && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-bold">
                            <Zap className="w-3 h-3" /> Đã lược bỏ {skippedFrameCount} khung trùng
                          </span>
                        )}
                      </div>
                      <div className="flex gap-2 overflow-x-auto pb-1">
                        {extractedFrames.map((f, idx) => (
                          <div
                            key={f.previewUrl}
                            className="shrink-0 w-24 rounded-xl overflow-hidden border border-[#DCE6F5] bg-white"
                          >
                            <img src={f.previewUrl} alt={`Frame ${idx + 1}`} className="w-full h-14 object-cover" />
                            <p className="text-[10px] text-center py-0.5 font-semibold text-[#64748B] tabular-nums">
                              {f.timestampSec.toFixed(1)}s
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Clean Unified Date & Auto-save Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-2xl bg-[#F6F9FF] border border-[#DCE6F5]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#1D4ED8]">
                  <CalendarDays className="w-4 h-4" />
                  Ngày dữ liệu:
                </span>
                <input
                  type="date"
                  value={recordDate}
                  onChange={(e) => {
                    if (e.target.value) {
                      setRecordDate(e.target.value);
                      setDateAutoDetectedFrom(null);
                    }
                  }}
                  className="px-2.5 py-1 rounded-xl bg-white border border-[#BFDBFE] text-xs font-extrabold text-[#0F1B33] outline-none tabular-nums cursor-pointer"
                />
                {recordDate !== getTodayDateStr() && (
                  <button
                    type="button"
                    onClick={() => {
                      setRecordDate(getTodayDateStr());
                      setDateAutoDetectedFrom(null);
                    }}
                    className="px-2 py-1 rounded-lg bg-white border border-[#CBD8EC] text-[11px] font-bold text-[#334155] hover:border-[#2563EB] cursor-pointer"
                  >
                    Hôm nay
                  </button>
                )}
                {dateAutoDetectedFrom && (
                  <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                    {dateAutoDetectedFrom}
                  </span>
                )}
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#334155] cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoSaveAfterScan}
                  onChange={(e) => setAutoSaveAfterScan(e.target.checked)}
                  className="accent-[#2563EB] rounded"
                />
                <span>Tự động lưu sang Hiệu suất, Time Online &amp; Lịch sử</span>
              </label>
            </div>

            {/* Prompt + Analyze Button */}
            <div className="flex flex-col sm:flex-row gap-2.5 mt-auto">
              <input
                type="text"
                value={customPrompt}
                onChange={(e) => setCustomPrompt(e.target.value)}
                placeholder="Ghi chú thêm cho AI (tùy chọn)..."
                className="flex-1 px-4 py-2.5 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#2563EB] outline-none text-sm"
              />
              <button
                type="button"
                onClick={handleAnalyze}
                disabled={analyzing || !selectedFiles.length}
                className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] hover:from-[#1D4ED8] hover:to-[#1E40AF] disabled:opacity-50 text-white text-sm font-bold shadow-lg shadow-blue-600/25 transition cursor-pointer shrink-0"
              >
                {analyzing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Đang phân tích...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    AI Phân tích ngay
                  </>
                )}
              </button>
            </div>

            {/* 3-Stage Live Progress Card */}
            {analyzing && (
              <div className="rounded-2xl bg-[#F4F8FF] border border-[#C8DCFF] px-4 py-3.5 space-y-2.5">
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { step: 1, label: '1. Tải lên Google AI', doneAt: 45, startAt: 0 },
                    { step: 2, label: '2. Giải mã Video', doneAt: 55, startAt: 45 },
                    { step: 3, label: '3. Đọc tab Hôm nay', doneAt: 100, startAt: 55 },
                  ].map((s) => {
                    const isDone = progressPct >= s.doneAt && (s.step < 3 || progressPct >= 100);
                    const isActive = !isDone && progressPct >= s.startAt && progressPct < s.doneAt;
                    return (
                      <div
                        key={s.step}
                        className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold text-center border transition ${
                          isDone
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                            : isActive
                            ? 'bg-[#2563EB] border-[#2563EB] text-white shadow-xs'
                            : 'bg-white border-[#DCE6F5] text-[#94A3B8]'
                        }`}
                      >
                        {isDone ? '✓ ' : ''}
                        {s.label}
                      </div>
                    );
                  })}
                </div>
                <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#1D4ED8]">
                  <span className="inline-flex items-center gap-2 min-w-0 truncate">
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    <span className="truncate">{statusMessage || 'Đang xử lý...'}</span>
                  </span>
                  <span className="tabular-nums shrink-0 px-2 py-0.5 rounded-full bg-white border border-[#C8DCFF] text-[11px]">
                    {elapsedSec.toFixed(1)}s • {progressPct}%
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-white overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-[#2563EB] via-[#0EA5E9] to-[#2563EB] transition-all duration-300"
                    style={{ width: `${Math.max(3, Math.min(100, progressPct))}%` }}
                  />
                </div>
              </div>
            )}

            {/* Friendly Error Box with Instant Retry */}
            {errorMsg && (
              <div className="flex items-start justify-between gap-3 rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-800">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold text-xs uppercase tracking-wide text-rose-700">
                      Thông báo từ hệ thống AI
                    </p>
                    <p className="text-xs mt-1 leading-relaxed">{errorMsg}</p>
                  </div>
                </div>
                {selectedFiles.length > 0 && !analyzing && (
                  <button
                    type="button"
                    onClick={handleAnalyze}
                    className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shrink-0 cursor-pointer"
                  >
                    Thử lại
                  </button>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Right: Dedicated Excel Whitelist Filter Panel (5 cols) */}
        <div className="xl:col-span-5 flex flex-col">
          <ExcelFilterPanel />
        </div>
      </div>

      {/* AI Result & Review Panel */}
      {analysisResult && (
        <section className="rounded-3xl bg-white border-2 border-[#2563EB]/25 shadow-lg shadow-blue-950/5 overflow-hidden">
          <div className="px-6 py-4 bg-gradient-to-r from-[#0B1528] via-[#132544] to-[#1D4ED8] text-white flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center">
                <CheckCircle2 className="w-5 h-5 text-emerald-400" />
              </div>
              <div>
                <h3 className="font-extrabold text-base">Kết quả AI phân tích Video / Hình ảnh</h3>
                <p className="text-xs text-slate-300">
                  Mô hình: <strong className="text-white">{analysisResult.modelUsed}</strong>
                  {analysisResult.framesAnalyzed ? ` • ${analysisResult.framesAnalyzed} khung hình` : ''} • Đã lấy{' '}
                  <strong className="text-emerald-300">{editableStaff.length}</strong> nhân sự
                  {analysisResult.excelFilterApplied && analysisResult.ignoredCount
                    ? ` (đã bỏ qua ${analysisResult.ignoredCount} tên ngoài Excel)`
                    : ''}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopyTsvExcel}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-xs font-bold shadow-sm transition cursor-pointer"
                title="Sao chép dạng cột Excel theo đúng STT 1, 2, 3... để Ctrl+V thẳng vào Excel"
              >
                <TableProperties className="w-3.5 h-3.5" />
                Copy dán Excel
              </button>
              <button
                type="button"
                onClick={handleExportResultExcel}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold shadow-sm transition cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Xuất Excel (.xlsx)
              </button>
              <button
                type="button"
                onClick={copyDescription}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold transition cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                Sao chép nội dung
              </button>
              <button
                type="button"
                onClick={() => {
                  setAnalysisResult(null);
                  setEditableStaff([]);
                  setLastSavedScanId(null);
                }}
                title="Đóng bảng kết quả hiện tại"
                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-white/10 hover:bg-rose-500/80 text-white text-xs font-bold transition cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="p-6 space-y-6">
            {/* Warning if video accidentally recorded "Tuần này" or "Tháng này" tab instead of daily "Hôm nay" */}
            {(analysisResult.screenTab === 'week' || analysisResult.screenTab === 'month') && (
              <div className="rounded-2xl bg-rose-50 border border-rose-300 px-4 py-3 flex items-start gap-2.5 text-xs text-rose-800">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-extrabold">
                    Cảnh báo: Trên màn hình video/ảnh đang mở tab "{analysisResult.screenTab === 'week' ? 'Tuần này' : 'Tháng này'}" (không phải tab "Hôm nay")!
                  </p>
                  <p className="mt-0.5">
                    Hệ thống hiện CHỈ lưu theo từng ngày (<strong>Ngày {formatDateVn(recordDate)}</strong>). Hãy kiểm tra lại xem bạn có quay nhầm tab trong game không trước khi bấm Lưu nhé!
                  </p>
                </div>
              </div>
            )}

            {/* Missing Excel Names Warning + 1-Click Deep Hunt */}
            {analysisResult.excelFilterApplied &&
              analysisResult.missingTargetNames &&
              analysisResult.missingTargetNames.length > 0 && (
                <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-extrabold text-amber-800">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      Có {analysisResult.missingTargetNames.length} tên trong Excel CHƯA tìm thấy ở lượt quét 1:
                    </div>
                    {selectedFiles.length > 0 && (
                      <button
                        type="button"
                        disabled={analyzing || deepHunting}
                        onClick={handleDeepHuntMissing}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-bold shadow-xs transition cursor-pointer"
                      >
                        {deepHunting ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ScanSearch className="w-3.5 h-3.5" />
                        )}
                        {deepHunting
                          ? 'Đang quét sâu 0.5s...'
                          : `Quét sâu tìm lại ${analysisResult.missingTargetNames.length} tên này (HD 0.5s)`}
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {analysisResult.missingTargetNames.map((name) => (
                      <button
                        key={name}
                        type="button"
                        onClick={() => askAiChatToVerifyName(name)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-[#EEF4FF] border border-amber-200 hover:border-[#2563EB] text-xs font-semibold text-amber-900 hover:text-[#1D4ED8] transition cursor-pointer"
                        title={`Bấm để nhờ Chat AI soi kỹ lại "${name}"`}
                      >
                        <MessageSquareText className="w-3 h-3 text-[#2563EB]" />
                        {name}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-amber-700">
                    Mẹo: Bấm trực tiếp vào từng tên ở trên để nhờ <strong>Chat AI soi kỹ 1-1</strong>, hoặc bấm nút <strong>Quét sâu</strong> để hệ thống tự rà soát lại đúng tab Hôm nay.
                  </p>
                </div>
              )}

            {/* Unmatched Candidates seen on video (in case Excel spelling differs wildly) */}
            {analysisResult.excelFilterApplied &&
              analysisResult.unmatchedCandidates &&
              analysisResult.unmatchedCandidates.length > 0 && (
                <div className="rounded-2xl bg-[#F4F8FD] border border-[#DCE6F5] p-4 space-y-2">
                  <p className="text-xs font-bold text-[#334155]">
                    Tên khác AI nhìn thấy trên video ({analysisResult.unmatchedCandidates.length} người — bấm để thêm vào bảng nếu tên Excel bị lệch chính tả):
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {analysisResult.unmatchedCandidates.map((cand, idx) => (
                      <button
                        key={`${cand.hoTen}-${idx}`}
                        type="button"
                        onClick={() => {
                          setEditableStaff((prev) => [...prev, cand]);
                          setAnalysisResult((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  unmatchedCandidates: (prev.unmatchedCandidates || []).filter(
                                    (u) => u.hoTen !== cand.hoTen
                                  ),
                                }
                              : prev
                          );
                          showToast(`Đã thêm "${cand.hoTen}" vào bảng trích xuất!`);
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white hover:bg-[#EEF4FF] border border-[#CBD8EC] hover:border-[#2563EB] text-xs font-semibold text-[#0F1B33] transition cursor-pointer"
                      >
                        <Plus className="w-3 h-3 text-[#2563EB]" />
                        <span>{cand.hoTen}</span>
                        <span className="text-[10px] text-[#64748B]">
                          ({cand.caCuu} cứu / {cand.caBang} băng)
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

            {/* AI Written Description + Detected Items */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2 rounded-2xl bg-[#F7FAFF] border border-[#DCE6F5] p-5 space-y-3">
                <div className="flex items-center gap-2 text-sm font-extrabold text-[#0F1B33]">
                  <FileText className="w-4 h-4 text-[#2563EB]" />
                  AI viết ra những gì có trong Video / Hình ảnh
                </div>
                <p className="text-sm font-semibold text-[#1E293B]">{analysisResult.summary}</p>
                <div className="text-sm text-[#475569] whitespace-pre-line leading-relaxed">
                  {analysisResult.detailedDescription}
                </div>
              </div>

              <div className="rounded-2xl bg-[#F7FAFF] border border-[#DCE6F5] p-5 space-y-2.5">
                <div className="flex items-center gap-2 text-sm font-extrabold text-[#0F1B33]">
                  <Layers className="w-4 h-4 text-[#2563EB]" />
                  Chi tiết AI nhận diện
                </div>
                <ul className="space-y-2">
                  {(analysisResult.detectedItems || []).map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2 text-xs text-[#334155]">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#2563EB] mt-1.5 shrink-0" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* 4 Overview Stats (NO Ngân sách tuần) */}
            {(analysisResult.overview.caCuu !== null ||
              analysisResult.overview.caBang !== null ||
              analysisResult.overview.vienPhi !== null ||
              analysisResult.overview.gioTruc !== null) && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-2xl bg-rose-50/70 border border-rose-200/70 p-3.5">
                  <p className="text-[11px] font-semibold text-rose-600">Tổng Ca cứu</p>
                  <p className="text-lg font-extrabold text-[#0F1B33] tabular-nums mt-0.5">
                    {analysisResult.overview.caCuu !== null ? formatNumber(analysisResult.overview.caCuu) : '—'}
                  </p>
                </div>
                <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200/70 p-3.5">
                  <p className="text-[11px] font-semibold text-emerald-700">Tổng Ca băng</p>
                  <p className="text-lg font-extrabold text-[#0F1B33] tabular-nums mt-0.5">
                    {analysisResult.overview.caBang !== null ? formatNumber(analysisResult.overview.caBang) : '—'}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#F4F8FF] border border-[#DCE6F5] p-3.5">
                  <p className="text-[11px] font-semibold text-[#64748B]">Viện phí</p>
                  <p className="text-lg font-extrabold text-[#0F1B33] tabular-nums mt-0.5">
                    {analysisResult.overview.vienPhi !== null ? formatMoney(analysisResult.overview.vienPhi) : '—'}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#F4F8FF] border border-[#DCE6F5] p-3.5">
                  <p className="text-[11px] font-semibold text-[#64748B]">Giờ trực</p>
                  <p className="text-lg font-extrabold text-[#0F1B33] tabular-nums mt-0.5">
                    {analysisResult.overview.gioTruc !== null ? `${analysisResult.overview.gioTruc} giờ` : '—'}
                  </p>
                </div>
              </div>
            )}

            {/* Editable Extracted Staff Table — Aligned by STT 1, 2, 3... */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="text-sm font-extrabold text-[#0F1B33]">
                    Bảng kết quả theo đúng STT ({editableStaff.length} đã khớp
                    {analysisResult.excelFilterApplied ? ` / ${activeTargetNames.length} STT Excel` : ''})
                  </h4>
                  {analysisResult.excelFilterApplied && activeTargetNames.length > 0 && (
                    <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showFullExcelStt}
                        onChange={(e) => setShowFullExcelStt(e.target.checked)}
                        className="accent-emerald-600 rounded"
                      />
                      Hiện đủ mọi dòng STT Excel
                    </label>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleAddEmptyRow}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#EEF4FF] text-[#1D4ED8] text-xs font-bold hover:bg-[#E1ECFF] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Thêm dòng
                </button>
              </div>

              <div className="overflow-x-auto rounded-2xl border border-[#DCE6F5]">
                <table className="w-full text-sm text-left">
                  <thead className="bg-[#F4F8FD] text-xs font-bold text-[#5E7290]">
                    <tr>
                      <th className="px-3 py-2.5 text-center w-12">STT</th>
                      <th className="px-3 py-2.5">Họ tên</th>
                      <th className="px-2 py-2.5 text-center">Giờ</th>
                      <th className="px-2 py-2.5 text-center text-rose-600">Ca cứu</th>
                      <th className="px-2 py-2.5 text-center text-emerald-700">Băng gạc</th>
                      <th className="px-2 py-2.5 text-right">Viện phí ($)</th>
                      <th className="px-2 py-2.5 text-center">911</th>
                      <th className="px-2 py-2.5 text-center text-[#1D4ED8]">Điểm</th>
                      <th className="px-3 py-2.5 text-center">Kiểm định</th>
                      <th className="px-2 py-2.5 text-center w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAF0FA]">
                    {sttDisplayRows.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="px-4 py-6 text-center text-xs text-[#64748B]">
                          Không có nhân sự nào khớp bộ lọc trong ảnh/video này.
                        </td>
                      </tr>
                    ) : (
                      sttDisplayRows.map((item) => {
                        const ev = scoreEmsRow(item.row);
                        return (
                          <tr
                            key={`${item.stt}-${item.row.hoTen}`}
                            className={item.missing ? 'bg-amber-50/45 hover:bg-amber-50/80' : 'hover:bg-[#F8FBFF]'}
                          >
                            <td className="px-2 py-2 text-center font-extrabold text-xs text-[#1D4ED8] bg-[#F7FAFF] tabular-nums">
                              {item.stt}
                            </td>
                            <td className="px-2 py-2">
                              <input
                                type="text"
                                value={item.row.hoTen}
                                onChange={(e) => handleEditSttCell(item, 'hoTen', e.target.value)}
                                className="w-full min-w-36 px-2 py-1 rounded-lg border border-transparent hover:border-[#CBD8EC] focus:border-[#2563EB] focus:bg-white bg-transparent font-semibold text-[#0F1B33] outline-none"
                              />
                              {item.row.matchType === 'fuzzy' && item.row.videoName && item.staffIndex !== null ? (
                                <div className="px-2 mt-0.5 flex flex-wrap items-center gap-1.5">
                                  <span className="text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                                    Video ghi: {item.row.videoName}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleRejectFuzzyMatch(item.staffIndex!)}
                                    className="text-[10px] font-bold text-rose-600 hover:underline cursor-pointer"
                                    title="Bấm nếu đây không phải người này"
                                  >
                                    Nhận nhầm? Gỡ
                                  </button>
                                </div>
                              ) : (
                                item.row.ghiChu && (
                                  <p className="px-2 text-[10px] text-[#64748B] truncate max-w-44">
                                    {item.row.ghiChu}
                                  </p>
                                )
                              )}
                            </td>
                            <td className="px-1.5 py-2">
                              <input
                                type="number"
                                value={item.row.gioCoLuong}
                                onChange={(e) => handleEditSttCell(item, 'gioCoLuong', e.target.value)}
                                className="w-14 mx-auto block text-center px-1.5 py-1 rounded-lg border border-transparent hover:border-[#CBD8EC] focus:border-[#2563EB] bg-transparent tabular-nums outline-none"
                              />
                              {item.row.gioOnduty && (
                                <p
                                  className="text-[10px] font-bold text-sky-600 text-center tabular-nums leading-tight mt-0.5"
                                  title="Tự tính từ cột Phút hôm nay (đã điền sang Time Online)"
                                >
                                  {item.row.gioOnduty}
                                  {typeof item.row.phutHomNay === 'number' && item.row.phutHomNay >= 0
                                    ? ` (${item.row.phutHomNay}p)`
                                    : ''}
                                </p>
                              )}
                            </td>
                            <td className="px-1.5 py-2">
                              <input
                                type="number"
                                value={item.row.caCuu}
                                onChange={(e) => handleEditSttCell(item, 'caCuu', e.target.value)}
                                className="w-16 mx-auto block text-center px-1.5 py-1 rounded-lg border border-transparent hover:border-[#CBD8EC] focus:border-rose-500 bg-transparent font-bold text-rose-600 tabular-nums outline-none"
                              />
                            </td>
                            <td className="px-1.5 py-2">
                              <input
                                type="number"
                                value={item.row.caBang}
                                onChange={(e) => handleEditSttCell(item, 'caBang', e.target.value)}
                                className="w-16 mx-auto block text-center px-1.5 py-1 rounded-lg border border-transparent hover:border-[#CBD8EC] focus:border-emerald-600 bg-transparent font-bold text-emerald-700 tabular-nums outline-none"
                              />
                            </td>
                            <td className="px-1.5 py-2">
                              <input
                                type="number"
                                value={item.row.vienPhi}
                                onChange={(e) => handleEditSttCell(item, 'vienPhi', e.target.value)}
                                className="w-26 ml-auto block text-right px-1.5 py-1 rounded-lg border border-transparent hover:border-[#CBD8EC] focus:border-[#2563EB] bg-transparent tabular-nums outline-none"
                              />
                            </td>
                            <td className="px-1.5 py-2">
                              <input
                                type="number"
                                value={item.row.cuoc911}
                                onChange={(e) => handleEditSttCell(item, 'cuoc911', e.target.value)}
                                className="w-14 mx-auto block text-center px-1.5 py-1 rounded-lg border border-transparent hover:border-[#CBD8EC] focus:border-[#2563EB] bg-transparent tabular-nums outline-none"
                              />
                            </td>
                            <td className="px-1.5 py-2">
                              <input
                                type="number"
                                value={item.row.diem}
                                onChange={(e) => handleEditSttCell(item, 'diem', e.target.value)}
                                className="w-16 mx-auto block text-center px-1.5 py-1 rounded-lg border border-transparent hover:border-[#CBD8EC] focus:border-[#2563EB] bg-transparent font-extrabold text-[#1D4ED8] tabular-nums outline-none"
                              />
                            </td>
                            <td className="px-2 py-2 text-center">
                              {item.missing ? (
                                <span className="inline-flex px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                                  Chưa thấy
                                </span>
                              ) : ev.verified ? (
                                <span
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold"
                                  title="Số liệu khớp chính xác công thức EMS"
                                >
                                  <ShieldCheck className="w-3 h-3" />
                                  {ev.verifyNote || 'Chuẩn'}
                                </span>
                              ) : (
                                <span
                                  className="inline-flex px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-semibold"
                                  title="Kiểm tra nhanh lại số liệu trên video"
                                >
                                  Kiểm tra
                                </span>
                              )}
                            </td>
                            <td className="px-2 py-2 text-center">
                              <div className="inline-flex items-center gap-0.5">
                                <button
                                  type="button"
                                  onClick={() => askAiChatToVerifyName(item.row.hoTen)}
                                  className="p-1.5 rounded-lg text-[#2563EB] hover:bg-[#EEF4FF] cursor-pointer"
                                  title={`Hỏi Chat AI kiểm tra kỹ lại "${item.row.hoTen}"`}
                                >
                                  <MessageSquareText className="w-3.5 h-3.5" />
                                </button>
                                {item.staffIndex !== null && (
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveRow(item.staffIndex!)}
                                    className="p-1.5 rounded-lg text-[#94A3B8] hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                    title="Xóa dòng"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Save & Sync Controls */}
            <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-[#EAF0FA]">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-[#475569]">Lưu vào ngày:</span>
                  <input
                    type="date"
                    value={recordDate}
                    onChange={(e) => e.target.value && setRecordDate(e.target.value)}
                    className="px-3 py-2 rounded-xl border-2 border-[#2563EB] bg-[#F8FBFF] text-xs font-extrabold text-[#0F1B33] outline-none tabular-nums cursor-pointer"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-[#475569]">Chế độ:</span>
                  <select
                    value={saveMode}
                    onChange={(e) => setSaveMode(e.target.value as 'merge' | 'replace')}
                    className="px-3 py-2 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] text-xs font-bold text-[#0F1B33] outline-none"
                  >
                    <option value="merge">Gộp &amp; cập nhật theo Họ tên</option>
                    <option value="replace">Thay thế toàn bộ ngày này</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {lastSavedScanId && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Đã tự động lưu vào Lịch sử
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleApplyAndSave}
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-bold shadow-md shadow-blue-600/20 transition cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  {saving
                    ? 'Đang lưu...'
                    : lastSavedScanId
                      ? `Cập nhật lại bản đã lưu (Ngày ${formatDateVn(recordDate)})`
                      : `Lưu dữ liệu Ngày ${formatDateVn(recordDate)} sang Hiệu suất, Ca cứu, Băng gạc`}
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/hieu-suat')}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#EEF4FF] text-[#1D4ED8] text-sm font-bold hover:bg-[#E1ECFF] transition cursor-pointer"
                >
                  Xem Hiệu suất <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Interactive AI Verification Chat */}
      <AiVerifyChat
        selectedFiles={selectedFiles}
        mediaType={mediaType}
        cropRect={cropRect}
        extractedFrames={extractedFrames}
        onFramesExtracted={(frames) => setExtractedFrames(frames)}
        excelNames={activeTargetNames}
        missingNames={analysisResult?.missingTargetNames || []}
        onApplyPerson={handleApplyPersonFromChat}
        externalPrompt={chatExternalPrompt}
      />

      {/* Scan History Log */}
      <section className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs overflow-hidden">
        <div className="px-6 py-4 border-b border-[#EAF0FA] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#2563EB]" />
            <h3 className="text-sm font-extrabold text-[#0F1B33]">
              Lịch sử AI đã lưu gần đây ({db?.scanHistory.length ?? 0})
            </h3>
          </div>
          <Link
            to="/lich-su"
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#EEF4FF] hover:bg-[#E1ECFF] text-[#1D4ED8] text-xs font-bold transition"
          >
            Mở trang Lịch sử đầy đủ <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
        <div className="divide-y divide-[#EAF0FA]">
          {(db?.scanHistory || []).length === 0 ? (
            <div className="p-8 text-center text-sm text-[#64748B]">
              Chưa có lịch sử phân tích nào.
            </div>
          ) : (
            (db?.scanHistory || []).map((scan) => (
              <div key={scan.id} className="p-5 hover:bg-[#F8FBFF] transition">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                          scan.mediaType === 'video'
                            ? 'bg-rose-50 text-rose-600'
                            : 'bg-[#EEF4FF] text-[#1D4ED8]'
                        }`}
                      >
                        {scan.mediaType === 'video' ? (
                          <Film className="w-3 h-3" />
                        ) : (
                          <ImageIcon className="w-3 h-3" />
                        )}
                        {scan.mediaType === 'video' ? 'Video' : 'Hình ảnh'}
                      </span>
                      <span className="text-xs font-bold text-[#0F1B33]">{scan.fileName}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDate(scan.recordDate);
                          navigate('/hieu-suat');
                        }}
                        className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold hover:bg-emerald-100 cursor-pointer"
                      >
                        Ngày {formatDateVn(scan.recordDate)}
                      </button>
                      <span className="text-[11px] text-[#64748B]">
                        {new Date(scan.createdAt).toLocaleString('vi-VN')} • {scan.extractedCount} nhân sự
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-[#1E293B]">{scan.summary}</p>
                    <p className="text-xs text-[#64748B] leading-relaxed whitespace-pre-line">
                      {scan.detailedDescription}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteScan(scan.id)}
                    className="p-2 rounded-xl text-[#94A3B8] hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                    title="Xóa bản ghi"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
