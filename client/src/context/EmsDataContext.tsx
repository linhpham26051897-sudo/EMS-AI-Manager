import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type {
  AIAnalysisResult,
  CloudStatus,
  DayData,
  EmsDatabase,
  ExcelFilterConfig,
  HealthStatus,
  KpiTargets,
  OverviewMetrics,
  StaffRecord,
  WorkspaceRoleItem,
} from '../types/ems';
import {
  addStaffApi,
  applyAnalysisResultApi,
  deleteDayApi,
  deleteScanApi,
  deleteStaffApi,
  fetchDatabase,
  fetchHealth,
  setStoredAdminRoleId,
  toggleLeaveApi,
  updateExcelFilterApi,
  updateKpiTargetsApi,
  updateOverviewApi,
  updateStaffApi,
  updateStaffProfileNoteApi,
} from '../services/api';
import { formatDateVn, getTodayDateStr } from '../utils/format';

interface EmsContextValue {
  db: EmsDatabase | null;
  loading: boolean;
  error: string | null;
  selectedDate: string; // YYYY-MM-DD
  setSelectedDate: (date: string) => void;
  currentDayData: DayData;
  availableDates: { date: string; staffCount: number }[];
  health: HealthStatus | null;
  apiKey: string;
  setApiKey: (key: string) => void;
  model: string;
  setModel: (model: string) => void;
  isSettingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
  cloudStatus: CloudStatus | null;
  activeRole: WorkspaceRoleItem | null;
  availableRoles: WorkspaceRoleItem[];
  isAdmin: boolean;
  switchActiveRole: (roleId: string) => Promise<void>;
  setDbDirect: (db: EmsDatabase) => void;
  refresh: () => Promise<void>;
  applyAnalysis: (params: {
    recordDate: string;
    mode: 'merge' | 'replace';
    fileName: string;
    mediaType: 'image' | 'video';
    scanId?: string | null;
    result: AIAnalysisResult;
  }) => Promise<string | null>;
  addStaff: (staff: Omit<StaffRecord, 'id'>) => Promise<void>;
  updateStaff: (id: string, updates: Partial<StaffRecord>) => Promise<void>;
  deleteStaff: (id: string) => Promise<void>;
  updateOverview: (overview: Partial<OverviewMetrics>) => Promise<void>;
  deleteDay: (date: string) => Promise<void>;
  updateExcelFilter: (config: ExcelFilterConfig) => Promise<void>;
  deleteScan: (id: string) => Promise<void>;
  updateKpiTargets: (targets: Partial<KpiTargets>) => Promise<void>;
  toggleLeave: (params: {
    recordDate: string;
    hoTen: string;
    onLeave: boolean;
    reason?: string;
  }) => Promise<void>;
  updateStaffProfileNote: (hoTen: string, note: string) => Promise<void>;
  darkMode: boolean;
  toggleDarkMode: () => void;
  toast: string | null;
  showToast: (msg: string) => void;
}

const EmsDataContext = createContext<EmsContextValue | null>(null);

const LS_API_KEY = 'ems_ai_gemini_api_key';
const LS_MODEL = 'ems_ai_gemini_model';
const LS_THEME = 'ems_theme';
const DEFAULT_GEMINI_MODEL = 'gemini-3.6-flash';
const UPGRADE_FROM_MODELS = new Set([
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'gemini-2.0-flash',
  'gemini-1.5-flash',
  'gemini-4-argon',
  'gemini-4-hydrogen',
  'gemini-3.1-pro-preview',
  'gemini-helium',
]);

function readInitialModel(): string {
  const saved = localStorage.getItem(LS_MODEL);
  if (!saved || UPGRADE_FROM_MODELS.has(saved)) {
    localStorage.setItem(LS_MODEL, DEFAULT_GEMINI_MODEL);
    return DEFAULT_GEMINI_MODEL;
  }
  return saved;
}

export function EmsDataProvider({ children }: { children: React.ReactNode }) {
  const [db, setDb] = useState<EmsDatabase | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(getTodayDateStr);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [apiKey, setApiKeyState] = useState<string>(() => localStorage.getItem(LS_API_KEY) || '');
  const [model, setModelState] = useState<string>(readInitialModel);
  const [isSettingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(LS_THEME) === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem(LS_THEME, darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  const toggleDarkMode = useCallback(() => {
    setDarkMode((prev) => !prev);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3400);
  }, []);

  const setApiKey = useCallback((key: string) => {
    const clean = key.trim();
    setApiKeyState(clean);
    if (clean) localStorage.setItem(LS_API_KEY, clean);
    else localStorage.removeItem(LS_API_KEY);
  }, []);

  const setModel = useCallback((m: string) => {
    const clean = m.trim() || DEFAULT_GEMINI_MODEL;
    setModelState(clean);
    localStorage.setItem(LS_MODEL, clean);
  }, []);

  const refresh = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const h = await fetchHealth();
      setHealth(h);
      try {
        const data = await fetchDatabase();
        setDb(data);
        // If selectedDate has no data yet but db has a latest saved date, jump to it on initial load
        const keys = Object.keys(data.days || {}).sort().reverse();
        if (keys.length > 0 && !data.days[getTodayDateStr()]) {
          setSelectedDate(keys[0]);
        }
      } catch (dbErr) {
        const msg = dbErr instanceof Error ? dbErr.message : '';
        // When user has not entered Access Key yet (403), stay quiet so AccessKeyGate handles login
        if (msg.includes('Key truy cập') || msg.includes('403')) {
          setDb(null);
        } else {
          throw dbErr;
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể kết nối tới máy chủ EMS.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const currentDayData: DayData = useMemo(() => {
    const found = db?.days?.[selectedDate];
    if (found) return found;
    return {
      date: selectedDate,
      overview: { caCuu: 0, caBang: 0, vienPhi: 0, gioTruc: 0 },
      staff: [],
    };
  }, [db, selectedDate]);

  const availableDates = useMemo(() => {
    const days = db?.days || {};
    return Object.keys(days)
      .sort()
      .reverse()
      .map((d) => ({
        date: d,
        staffCount: days[d]?.staff?.length ?? 0,
      }));
  }, [db]);

  const applyAnalysis = useCallback(
    async (params: {
      recordDate: string;
      mode: 'merge' | 'replace';
      fileName: string;
      mediaType: 'image' | 'video';
      scanId?: string | null;
      result: AIAnalysisResult;
    }) => {
      const { db: updated, scanId, ondutySynced } = await applyAnalysisResultApi(params);
      setDb(updated);
      setSelectedDate(params.recordDate);
      const scopeLabel = ondutySynced ? 'Hiệu suất + Time Online' : 'Hiệu suất';
      showToast(
        params.scanId
          ? `Đã cập nhật ${params.result.staff.length} nhân sự (${scopeLabel}) cho Ngày ${formatDateVn(params.recordDate)}!`
          : `Đã lưu ${params.result.staff.length} nhân sự (${scopeLabel}) cho Ngày ${formatDateVn(params.recordDate)}!`
      );
      return scanId;
    },
    [showToast]
  );

  const addStaff = useCallback(
    async (staff: Omit<StaffRecord, 'id'>) => {
      const updated = await addStaffApi(selectedDate, staff);
      setDb(updated);
      showToast(`Đã thêm "${staff.hoTen}" vào ngày ${formatDateVn(selectedDate)}!`);
    },
    [selectedDate, showToast]
  );

  const updateStaff = useCallback(
    async (id: string, updates: Partial<StaffRecord>) => {
      const updated = await updateStaffApi(id, selectedDate, updates);
      setDb(updated);
      showToast(`Đã cập nhật dữ liệu ngày ${formatDateVn(selectedDate)}.`);
    },
    [selectedDate, showToast]
  );

  const deleteStaff = useCallback(
    async (id: string) => {
      const updated = await deleteStaffApi(id, selectedDate);
      setDb(updated);
      showToast('Đã xóa nhân sự khỏi ngày này.');
    },
    [selectedDate, showToast]
  );

  const updateOverview = useCallback(
    async (overview: Partial<OverviewMetrics>) => {
      const updated = await updateOverviewApi(selectedDate, overview);
      setDb(updated);
      showToast(`Đã cập nhật tổng quan ngày ${formatDateVn(selectedDate)}.`);
    },
    [selectedDate, showToast]
  );

  const deleteDay = useCallback(
    async (date: string) => {
      const updated = await deleteDayApi(date);
      setDb(updated);
      showToast(`Đã xóa dữ liệu ngày ${formatDateVn(date)}.`);
    },
    [showToast]
  );

  const updateExcelFilter = useCallback(
    async (config: ExcelFilterConfig) => {
      const updated = await updateExcelFilterApi(config);
      setDb(updated);
      showToast(
        config.enabled && config.names.length > 0
          ? `Đã bật lọc Excel (${config.names.length} STT).`
          : 'Đã cập nhật bảng tên Excel.'
      );
    },
    [showToast]
  );

  const deleteScan = useCallback(
    async (id: string) => {
      const updated = await deleteScanApi(id);
      setDb(updated);
      showToast('Đã xóa lịch sử phân tích.');
    },
    [showToast]
  );

  const updateKpiTargets = useCallback(
    async (targets: Partial<KpiTargets>) => {
      const updated = await updateKpiTargetsApi(targets);
      setDb(updated);
      showToast('Đã cập nhật chỉ tiêu KPI.');
    },
    [showToast]
  );

  const toggleLeave = useCallback(
    async (params: { recordDate: string; hoTen: string; onLeave: boolean; reason?: string }) => {
      const updated = await toggleLeaveApi(params);
      setDb(updated);
      showToast(
        params.onLeave
          ? `Đã đánh dấu Nghỉ phép cho "${params.hoTen}" (${formatDateVn(params.recordDate)}).`
          : `Đã bỏ Nghỉ phép cho "${params.hoTen}" (${formatDateVn(params.recordDate)}).`
      );
    },
    [showToast]
  );

  const updateStaffProfileNote = useCallback(
    async (hoTen: string, note: string) => {
      const updated = await updateStaffProfileNoteApi({ hoTen, note });
      setDb(updated);
      showToast(`Đã lưu ghi chú nội bộ cho "${hoTen}".`);
    },
    [showToast]
  );

  const switchActiveRole = useCallback(
    async (roleId: string) => {
      setStoredAdminRoleId(roleId);
      setLoading(true);
      try {
        const data = await fetchDatabase();
        setDb(data);
        const keys = Object.keys(data.days || {}).sort().reverse();
        if (keys.length > 0 && !data.days[getTodayDateStr()]) {
          setSelectedDate(keys[0]);
        } else {
          setSelectedDate(getTodayDateStr());
        }
        if (data.activeRole?.name) {
          showToast(`Đã chuyển sang Role: ${data.activeRole.name}`);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Không thể chuyển Role.');
      } finally {
        setLoading(false);
      }
    },
    [showToast]
  );

  return (
    <EmsDataContext.Provider
      value={{
        db,
        loading,
        error,
        selectedDate,
        setSelectedDate,
        currentDayData,
        availableDates,
        health,
        apiKey,
        setApiKey,
        model,
        setModel,
        isSettingsOpen,
        setSettingsOpen,
        cloudStatus: db?.cloud || health?.cloud || null,
        activeRole: db?.activeRole || null,
        availableRoles: db?.availableRoles || (db?.activeRole ? [db.activeRole] : []),
        isAdmin: Boolean(db?.isAdmin),
        switchActiveRole,
        setDbDirect: setDb,
        refresh,
        applyAnalysis,
        addStaff,
        updateStaff,
        deleteStaff,
        updateOverview,
        deleteDay,
        updateExcelFilter,
        deleteScan,
        updateKpiTargets,
        toggleLeave,
        updateStaffProfileNote,
        darkMode,
        toggleDarkMode,
        toast,
        showToast,
      }}
    >
      {children}
    </EmsDataContext.Provider>
  );
}

export function useEmsData() {
  const ctx = useContext(EmsDataContext);
  if (!ctx) throw new Error('useEmsData phải nằm trong EmsDataProvider');
  return ctx;
}
