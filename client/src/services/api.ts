import type {
  AccessKeyItem,
  AccessKeyStats,
  AdminNotificationItem,
  AIAnalysisResult,
  AvailableModelInfo,
  CloudStatus,
  DayDutySchedule,
  DutySchedulesResponse,
  EmsDatabase,
  ExcelFilterConfig,
  HealthStatus,
  NotificationPriority,
  OverviewMetrics,
  StaffRecord,
  UserAccessStatus,
  UserNotificationItem,
} from '../types/ems';

const API_BASE = '/api';

async function handleResponse<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Lỗi máy chủ (${res.status})`);
  }
  return data as T;
}

export async function fetchHealth(): Promise<HealthStatus> {
  const res = await fetch(`${API_BASE}/health`);
  return handleResponse<HealthStatus>(res);
}

export async function adminSessionApi(): Promise<{
  ok: boolean;
  authenticated: boolean;
  authType?: 'master' | 'key';
  keyInfo?: { id: string; code: string; label: string; role: 'admin'; expiresAt: string | null } | null;
  cloud?: CloudStatus;
  schemaSql?: string;
}> {
  const res = await fetch(`${API_BASE}/admin/session`, { credentials: 'same-origin' });
  return handleResponse(res);
}

export async function adminLoginApi(
  password: string
): Promise<{ ok: boolean; cloud: CloudStatus; schemaSql: string }> {
  const res = await fetch(`${API_BASE}/admin/login`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  return handleResponse(res);
}

export async function adminLogoutApi(): Promise<{ ok: boolean }> {
  const res = await fetch(`${API_BASE}/admin/logout`, {
    method: 'POST',
    credentials: 'same-origin',
  });
  return handleResponse(res);
}

export async function adminChangePasswordApi(
  currentPassword: string,
  newPassword: string
): Promise<{ ok: boolean }> {
  const res = await fetch(`${API_BASE}/admin/change-password`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  return handleResponse(res);
}

// ================= USER ACCESS KEY APIs =================
export async function fetchAccessStatusApi(): Promise<UserAccessStatus> {
  const res = await fetch(`${API_BASE}/access/status`, { credentials: 'same-origin' });
  return handleResponse(res);
}

export async function accessKeyLoginApi(
  code: string,
  deviceId: string
): Promise<{ ok: boolean; keyInfo: { id: string; code: string; label: string; expiresAt: string | null } }> {
  const res = await fetch(`${API_BASE}/access/login`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, deviceId }),
  });
  return handleResponse(res);
}

export async function accessKeyLogoutApi(): Promise<{ ok: boolean }> {
  const res = await fetch(`${API_BASE}/access/logout`, {
    method: 'POST',
    credentials: 'same-origin',
  });
  return handleResponse(res);
}

export async function pingAccessActivityApi(path: string): Promise<void> {
  await fetch(`${API_BASE}/access/ping`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path }),
  }).catch(() => {});
}

// ================= ADMIN KEY MANAGEMENT & TRACKING APIs =================
export async function adminFetchKeysApi(refresh = false): Promise<{
  ok: boolean;
  requireKeyForUsers: boolean;
  keys: AccessKeyItem[];
  stats: AccessKeyStats;
}> {
  const res = await fetch(`${API_BASE}/admin/keys${refresh ? '?refresh=1' : ''}`, {
    credentials: 'same-origin',
  });
  return handleResponse(res);
}

export async function adminUpdateKeySettingsApi(
  requireKeyForUsers: boolean
): Promise<{ ok: boolean; requireKeyForUsers: boolean }> {
  const res = await fetch(`${API_BASE}/admin/keys/settings`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requireKeyForUsers }),
  });
  return handleResponse(res);
}

export async function adminCreateKeyApi(params: {
  label: string;
  role?: 'user' | 'admin';
  customCode?: string;
  prefix?: string;
  expiresAt?: string;
  maxDevices?: number;
}): Promise<{ ok: boolean; key: AccessKeyItem }> {
  const res = await fetch(`${API_BASE}/admin/keys`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return handleResponse(res);
}

export async function adminUpdateKeyApi(
  id: string,
  updates: {
    label?: string;
    role?: 'user' | 'admin';
    status?: 'active' | 'revoked';
    expiresAt?: string | null;
    maxDevices?: number;
    resetDevices?: boolean;
  }
): Promise<{ ok: boolean; key: AccessKeyItem }> {
  const res = await fetch(`${API_BASE}/admin/keys/${encodeURIComponent(id)}`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  return handleResponse(res);
}

export async function adminDeleteKeyApi(id: string): Promise<{ ok: boolean }> {
  const res = await fetch(`${API_BASE}/admin/keys/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  });
  return handleResponse(res);
}

// ================= NOTIFICATIONS (ADMIN -> USER INBOX) =================
export async function fetchUserNotificationsApi(
  readerId = '',
  refresh = false
): Promise<{ ok: boolean; notifications: UserNotificationItem[]; unreadCount: number }> {
  const qs = new URLSearchParams();
  if (readerId) qs.set('readerId', readerId);
  if (refresh) qs.set('refresh', '1');
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await fetch(`${API_BASE}/notifications${suffix}`, { credentials: 'same-origin' });
  return handleResponse(res);
}

export async function markNotificationReadApi(id: string, readerId = ''): Promise<{ ok: boolean }> {
  const res = await fetch(`${API_BASE}/notifications/${encodeURIComponent(id)}/read`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ readerId }),
  });
  return handleResponse(res);
}

export async function markAllNotificationsReadApi(readerId = ''): Promise<{ ok: boolean }> {
  const res = await fetch(`${API_BASE}/notifications/read-all`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ readerId }),
  });
  return handleResponse(res);
}

export async function adminFetchNotificationsApi(
  refresh = false
): Promise<{ ok: boolean; notifications: AdminNotificationItem[] }> {
  const res = await fetch(`${API_BASE}/admin/notifications${refresh ? '?refresh=1' : ''}`, {
    credentials: 'same-origin',
  });
  return handleResponse(res);
}

export async function adminSendNotificationApi(params: {
  title: string;
  message: string;
  priority: NotificationPriority;
  targetType: 'all' | 'keys';
  targetKeyIds?: string[];
}): Promise<{ ok: boolean; notification: AdminNotificationItem }> {
  const res = await fetch(`${API_BASE}/admin/notifications`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return handleResponse(res);
}

export async function adminDeleteNotificationApi(id: string): Promise<{ ok: boolean }> {
  const res = await fetch(`${API_BASE}/admin/notifications/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  });
  return handleResponse(res);
}

// ================= DUTY SCHEDULES (HOSPITAL & BAR) =================
export async function fetchDutySchedulesApi(refresh = false): Promise<DutySchedulesResponse> {
  const res = await fetch(`${API_BASE}/duty/schedules${refresh ? '?refresh=1' : ''}`, {
    credentials: 'same-origin',
  });
  return handleResponse(res);
}

export async function saveHospitalDutyApi(
  date: string,
  slots: Record<string, string[]>,
  note = ''
): Promise<DutySchedulesResponse> {
  const res = await fetch(`${API_BASE}/duty/hospital/${encodeURIComponent(date)}`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ slots, note }),
  });
  return handleResponse(res);
}

export async function saveBarDutyApi(
  date: string,
  params: { slots?: Record<string, string[]>; note?: string; resetOverride?: boolean }
): Promise<DutySchedulesResponse> {
  const res = await fetch(`${API_BASE}/duty/bar/${encodeURIComponent(date)}`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return handleResponse(res);
}

export async function deleteDutyHistoryApi(
  kind: 'hospital' | 'bar',
  date: string
): Promise<DutySchedulesResponse> {
  const res = await fetch(
    `${API_BASE}/duty/history/${encodeURIComponent(kind)}/${encodeURIComponent(date)}`,
    {
      method: 'DELETE',
      credentials: 'same-origin',
    }
  );
  return handleResponse(res);
}

export async function connectCloudApi(params: {
  url: string;
  key: string;
  pushLocal?: boolean;
}): Promise<{
  ok: boolean;
  cloud: CloudStatus;
  pushed: { pushedDays: number; pushedScans: number; pushedExcelNames: number } | null;
  db: EmsDatabase;
}> {
  const res = await fetch(`${API_BASE}/cloud/connect`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: params.url, key: params.key, pushLocal: params.pushLocal }),
  });
  return handleResponse(res);
}

export async function pushLocalToCloudApi(): Promise<{
  ok: boolean;
  pushed: { pushedDays: number; pushedScans: number; pushedExcelNames: number };
  cloud: CloudStatus;
  db: EmsDatabase;
}> {
  const res = await fetch(`${API_BASE}/cloud/sync-push`, {
    method: 'POST',
    credentials: 'same-origin',
  });
  return handleResponse(res);
}

export async function disconnectCloudApi(): Promise<{ ok: boolean; cloud: CloudStatus }> {
  const res = await fetch(`${API_BASE}/cloud/disconnect`, {
    method: 'POST',
    credentials: 'same-origin',
  });
  return handleResponse(res);
}

export async function fetchAvailableModelsApi(apiKey: string): Promise<AvailableModelInfo[]> {
  const headers: Record<string, string> = {};
  if (apiKey.trim()) {
    headers['x-gemini-api-key'] = apiKey.trim();
  }
  const res = await fetch(`${API_BASE}/models`, { headers });
  const data = await handleResponse<{ ok: boolean; models: AvailableModelInfo[] }>(res);
  return data.models || [];
}

export async function fetchDatabase(): Promise<EmsDatabase> {
  const res = await fetch(`${API_BASE}/data`);
  return handleResponse<EmsDatabase>(res);
}

export async function analyzeFramesApi(params: {
  files: File[];
  apiKey: string;
  model: string;
  customPrompt: string;
  sourceType: 'image' | 'video';
  targetNames?: string[];
  deepHunt?: boolean;
  recordDate: string;
}): Promise<AIAnalysisResult> {
  const form = new FormData();
  for (const f of params.files) {
    form.append('files', f);
  }
  form.append('model', params.model);
  form.append('customPrompt', params.customPrompt);
  form.append('sourceType', params.sourceType);
  form.append('recordDate', params.recordDate);
  if (params.targetNames && params.targetNames.length > 0) {
    form.append('targetNames', JSON.stringify(params.targetNames));
  }
  if (params.deepHunt) {
    form.append('deepHunt', 'true');
  }

  const headers: Record<string, string> = {};
  if (params.apiKey.trim()) {
    headers['x-gemini-api-key'] = params.apiKey.trim();
  }

  const res = await fetch(`${API_BASE}/analyze/frames`, {
    method: 'POST',
    headers,
    body: form,
  });
  const data = await handleResponse<{ ok: boolean; result: AIAnalysisResult }>(res);
  return data.result;
}

export async function analyzeNativeVideoApi(params: {
  video: File;
  apiKey: string;
  model: string;
  customPrompt: string;
  targetNames?: string[];
  recordDate: string;
}): Promise<AIAnalysisResult> {
  const form = new FormData();
  form.append('video', params.video);
  form.append('model', params.model);
  form.append('customPrompt', params.customPrompt);
  form.append('recordDate', params.recordDate);
  if (params.targetNames && params.targetNames.length > 0) {
    form.append('targetNames', JSON.stringify(params.targetNames));
  }

  const headers: Record<string, string> = {};
  if (params.apiKey.trim()) {
    headers['x-gemini-api-key'] = params.apiKey.trim();
  }

  const res = await fetch(`${API_BASE}/analyze/video`, {
    method: 'POST',
    headers,
    body: form,
  });
  const data = await handleResponse<{ ok: boolean; result: AIAnalysisResult }>(res);
  return data.result;
}

export async function analyzeDemoApi(params: {
  fileName: string;
  mediaType: 'image' | 'video';
  targetNames?: string[];
  recordDate: string;
}): Promise<AIAnalysisResult> {
  const res = await fetch(`${API_BASE}/analyze/demo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await handleResponse<{ ok: boolean; result: AIAnalysisResult }>(res);
  return data.result;
}

export async function updateExcelFilterApi(config: ExcelFilterConfig): Promise<EmsDatabase> {
  const res = await fetch(`${API_BASE}/excel-filter`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(config),
  });
  const data = await handleResponse<{ ok: boolean; db: EmsDatabase }>(res);
  return data.db;
}

export async function extractNamesFromImageApi(params: {
  files: File[];
  apiKey: string;
  model: string;
}): Promise<{ names: string[]; notes: string; modelUsed: string }> {
  const form = new FormData();
  for (const f of params.files) {
    form.append('files', f);
  }
  form.append('model', params.model);

  const headers: Record<string, string> = {};
  if (params.apiKey.trim()) {
    headers['x-gemini-api-key'] = params.apiKey.trim();
  }

  const res = await fetch(`${API_BASE}/excel-filter/extract-names`, {
    method: 'POST',
    headers,
    body: form,
  });
  return handleResponse<{ ok: boolean; names: string[]; notes: string; modelUsed: string }>(res);
}

export interface ChatVerifiedPerson {
  hoTen: string;
  videoName: string;
  gioCoLuong: number;
  caCuu: number;
  caBang: number;
  vienPhi: number;
  cuoc911: number;
  diem: number;
  frameNumber?: number | null;
  frameHint?: string;
  verified?: boolean;
  verifyNote?: string;
}

export interface ChatVerifyResponse {
  reply: string;
  foundPeople: ChatVerifiedPerson[];
  framesChecked: number;
  modelUsed: string;
}

export async function chatVerifyApi(params: {
  files: File[];
  frameIndices: number[];
  question: string;
  history: { role: 'user' | 'assistant'; content: string }[];
  excelNames: string[];
  apiKey: string;
  model: string;
}): Promise<ChatVerifyResponse> {
  const form = new FormData();
  for (const f of params.files) {
    form.append('files', f);
  }
  form.append('frameIndices', JSON.stringify(params.frameIndices));
  form.append('question', params.question);
  form.append('history', JSON.stringify(params.history));
  form.append('excelNames', JSON.stringify(params.excelNames));
  form.append('model', params.model);

  const headers: Record<string, string> = {};
  if (params.apiKey.trim()) {
    headers['x-gemini-api-key'] = params.apiKey.trim();
  }

  const res = await fetch(`${API_BASE}/chat/verify`, {
    method: 'POST',
    headers,
    body: form,
  });
  const data = await handleResponse<{ ok: boolean; result: ChatVerifyResponse }>(res);
  return data.result;
}

export async function applyAnalysisResultApi(params: {
  recordDate: string;
  mode: 'merge' | 'replace';
  fileName: string;
  mediaType: 'image' | 'video';
  scanId?: string | null;
  result: AIAnalysisResult;
}): Promise<{ db: EmsDatabase; scanId: string | null }> {
  const res = await fetch(`${API_BASE}/records/apply`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await handleResponse<{ ok: boolean; db: EmsDatabase; scanEntry?: { id?: string } }>(res);
  return { db: data.db, scanId: data.scanEntry?.id || null };
}

export async function addStaffApi(
  recordDate: string,
  staff: Omit<StaffRecord, 'id'>
): Promise<EmsDatabase> {
  const res = await fetch(`${API_BASE}/staff`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recordDate, staff }),
  });
  const data = await handleResponse<{ ok: boolean; db: EmsDatabase }>(res);
  return data.db;
}

export async function updateStaffApi(
  id: string,
  recordDate: string,
  updates: Partial<StaffRecord>
): Promise<EmsDatabase> {
  const res = await fetch(`${API_BASE}/staff/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recordDate, updates }),
  });
  const data = await handleResponse<{ ok: boolean; db: EmsDatabase }>(res);
  return data.db;
}

export async function deleteStaffApi(id: string, recordDate: string): Promise<EmsDatabase> {
  const res = await fetch(`${API_BASE}/staff/${encodeURIComponent(id)}?date=${encodeURIComponent(recordDate)}`, {
    method: 'DELETE',
  });
  const data = await handleResponse<{ ok: boolean; db: EmsDatabase }>(res);
  return data.db;
}

export async function updateOverviewApi(
  recordDate: string,
  overview: Partial<OverviewMetrics>
): Promise<EmsDatabase> {
  const res = await fetch(`${API_BASE}/overview/${encodeURIComponent(recordDate)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ overview }),
  });
  const data = await handleResponse<{ ok: boolean; db: EmsDatabase }>(res);
  return data.db;
}

export async function deleteDayApi(recordDate: string): Promise<EmsDatabase> {
  const res = await fetch(`${API_BASE}/days/${encodeURIComponent(recordDate)}`, {
    method: 'DELETE',
  });
  const data = await handleResponse<{ ok: boolean; db: EmsDatabase }>(res);
  return data.db;
}

export async function deleteScanApi(id: string): Promise<EmsDatabase> {
  const res = await fetch(`${API_BASE}/scans/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  const data = await handleResponse<{ ok: boolean; db: EmsDatabase }>(res);
  return data.db;
}

export async function resetSampleApi(): Promise<EmsDatabase> {
  const res = await fetch(`${API_BASE}/reset-sample`, {
    method: 'POST',
    credentials: 'same-origin',
  });
  const data = await handleResponse<{ ok: boolean; db: EmsDatabase }>(res);
  return data.db;
}
