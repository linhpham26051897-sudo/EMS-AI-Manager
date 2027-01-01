import type {
  AccessKeyItem,
  AccessKeyStats,
  AdminAuditLogsResponse,
  AdminNotificationItem,
  AdminVideosResponse,
  AIAnalysisResult,
  ArchivedVideoItem,
  AvailableModelInfo,
  CloudStatus,
  DayDutySchedule,
  DutySchedulesResponse,
  EmsDatabase,
  ExcelFilterConfig,
  HealthStatus,
  KeyVisualEffect,
  KeyWallpaperId,
  KpiTargets,
  NotificationPriority,
  OndutyAnalyzeResult,
  OndutyEntry,
  OndutyStoreResponse,
  OverviewMetrics,
  StaffRecord,
  UserAccessStatus,
  UserNotificationItem,
  WorkspaceRoleColor,
  WorkspaceRoleItem,
} from '../types/ems';

const API_BASE = '/api';
const LS_ADMIN_ACTIVE_ROLE = 'ems_admin_active_role_id';

export function getStoredAdminRoleId(): string {
  try {
    return localStorage.getItem(LS_ADMIN_ACTIVE_ROLE) || '';
  } catch {
    return '';
  }
}

export function setStoredAdminRoleId(roleId: string): void {
  try {
    if (roleId) localStorage.setItem(LS_ADMIN_ACTIVE_ROLE, roleId);
    else localStorage.removeItem(LS_ADMIN_ACTIVE_ROLE);
  } catch {
    // ignore storage errors
  }
}

function withRoleHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const roleId = getStoredAdminRoleId();
  return roleId ? { ...extra, 'x-active-role-id': roleId } : extra;
}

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

// ================= ADMIN WORKSPACE ROLES APIs =================
export async function adminFetchRolesApi(
  refresh = false
): Promise<{ ok: boolean; roles: WorkspaceRoleItem[] }> {
  const res = await fetch(`${API_BASE}/admin/roles${refresh ? '?refresh=1' : ''}`, {
    credentials: 'same-origin',
  });
  return handleResponse(res);
}

export async function adminCreateRoleApi(params: {
  name: string;
  description?: string;
  color?: WorkspaceRoleColor;
  discordWebhookUrl?: string;
  discordTimeWebhookUrl?: string;
  discordPointsWebhookUrl?: string;
  discordDutyChannelId?: string;
  discordScanInputChannelId?: string;
  discordScanResultChannelId?: string;
  discordRankChannelId?: string;
  discordPointsChannelId?: string;
}): Promise<{ ok: boolean; role: WorkspaceRoleItem }> {
  const res = await fetch(`${API_BASE}/admin/roles`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return handleResponse(res);
}

export async function adminUpdateRoleApi(
  id: string,
  updates: {
    name?: string;
    description?: string;
    color?: WorkspaceRoleColor;
    discordWebhookUrl?: string;
    discordTimeWebhookUrl?: string;
    discordPointsWebhookUrl?: string;
    discordDutyChannelId?: string;
    discordScanInputChannelId?: string;
    discordScanResultChannelId?: string;
    discordRankChannelId?: string;
    discordPointsChannelId?: string;
  }
): Promise<{ ok: boolean; role: WorkspaceRoleItem }> {
  const res = await fetch(`${API_BASE}/admin/roles/${encodeURIComponent(id)}`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  return handleResponse(res);
}

export async function adminDeleteRoleApi(
  id: string
): Promise<{ ok: boolean; movedKeys: number }> {
  const res = await fetch(`${API_BASE}/admin/roles/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  });
  return handleResponse(res);
}

// ================= MASTER ADMIN ONLY: DISCORD DUTY BOT AI =================
export async function adminFetchDiscordBotApi(refresh = false): Promise<{
  ok: boolean;
  config: {
    enabled: boolean;
    hasToken: boolean;
    tokenMasked: string;
    hasBotGeminiKey: boolean;
    botGeminiKeyMasked: string;
    hasEnvGeminiKey: boolean;
    mode: 'free_chat' | 'prefix_only';
    managerDiscordIds: string[];
    updatedAt: string;
  };
  status: {
    status: 'stopped' | 'connecting' | 'online' | 'error';
    botTag: string;
    botId: string;
    guildCount: number;
    lastError: string;
    connectedAt: string;
    messagesHandled: number;
    lastEventSummary: string;
  };
  linkedChannels: {
    roleId: string;
    roleName: string;
    channelId: string;
    scanInputChannelId?: string;
    scanResultChannelId?: string;
    rankChannelId?: string;
    pointsChannelId?: string;
  }[];
}> {
  const res = await fetch(`${API_BASE}/admin/discord-bot${refresh ? '?refresh=1' : ''}`, {
    credentials: 'same-origin',
  });
  return handleResponse(res);
}

export async function adminSaveDiscordBotApi(payload: {
  enabled?: boolean;
  botToken?: string;
  clearToken?: boolean;
  geminiApiKey?: string;
  clearGeminiApiKey?: boolean;
  mode?: 'free_chat' | 'prefix_only';
  managerDiscordIds?: string | string[];
}): Promise<{
  ok: boolean;
  config: {
    enabled: boolean;
    hasToken: boolean;
    tokenMasked: string;
    hasBotGeminiKey: boolean;
    botGeminiKeyMasked: string;
    hasEnvGeminiKey: boolean;
    mode: 'free_chat' | 'prefix_only';
    managerDiscordIds: string[];
    updatedAt: string;
  };
  status: {
    status: 'stopped' | 'connecting' | 'online' | 'error';
    botTag: string;
    botId: string;
    guildCount: number;
    lastError: string;
    connectedAt: string;
    messagesHandled: number;
    lastEventSummary: string;
  };
  linkedChannels: {
    roleId: string;
    roleName: string;
    channelId: string;
    scanInputChannelId?: string;
    scanResultChannelId?: string;
    rankChannelId?: string;
    pointsChannelId?: string;
  }[];
}> {
  const res = await fetch(`${API_BASE}/admin/discord-bot`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleResponse(res);
}

export async function adminReconnectDiscordBotApi(): Promise<{
  ok: boolean;
  status: {
    status: 'stopped' | 'connecting' | 'online' | 'error';
    botTag: string;
    botId: string;
    guildCount: number;
    lastError: string;
    connectedAt: string;
    messagesHandled: number;
    lastEventSummary: string;
  };
}> {
  const res = await fetch(`${API_BASE}/admin/discord-bot/reconnect`, {
    method: 'POST',
    credentials: 'same-origin',
  });
  return handleResponse(res);
}

export async function adminTestDiscordBotParseApi(params: {
  message: string;
  roleId?: string;
}): Promise<{
  ok: boolean;
  rosterCount: number;
  parsed: {
    action: string;
    dateKey?: string;
    slots?: string[];
    staffName?: string;
    note?: string;
    needsAi?: boolean;
  };
}> {
  const res = await fetch(`${API_BASE}/admin/discord-bot/test-parse`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return handleResponse(res);
}

// ================= VIDEO ARCHIVE BY ROLE APIs =================
export async function archiveVideoApi(params: {
  file: File;
  recordDate: string;
  scanSummary?: string;
  staffCount?: number;
  roleId?: string;
  onProgress?: (pct: number) => void;
}): Promise<ArchivedVideoItem> {
  const startRes = await fetch(`${API_BASE}/videos/archive/start`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: withRoleHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      fileName: params.file.name || 'ems-video.mp4',
      mimeType: params.file.type || 'video/mp4',
      fileSize: params.file.size,
      recordDate: params.recordDate,
      scanSummary: params.scanSummary || '',
      staffCount: params.staffCount || 0,
      roleId: params.roleId || '',
    }),
  });
  const startData = await handleResponse<{
    ok: boolean;
    videoId: string;
    chunkSize: number;
    storageType: 'supabase' | 'local';
  }>(startRes);

  const videoId = startData.videoId;
  const chunkSize = Math.max(1024 * 1024, Number(startData.chunkSize) || 8 * 1024 * 1024);
  const totalBytes = params.file.size;
  let offset = 0;
  let partIndex = 0;

  while (offset < totalBytes) {
    const end = Math.min(offset + chunkSize, totalBytes);
    const blob = params.file.slice(offset, end);

    let uploaded = false;
    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await new Promise<void>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open('POST', `${API_BASE}/videos/archive/chunk`, true);
          xhr.withCredentials = true;
          xhr.timeout = 120000;
          const roleHeaders = withRoleHeaders({
            'Content-Type': 'application/octet-stream',
            'x-archive-video-id': videoId,
            'x-archive-part-index': String(partIndex),
          });
          for (const [k, v] of Object.entries(roleHeaders)) {
            xhr.setRequestHeader(k, v);
          }
          xhr.upload.onprogress = (ev) => {
            if (ev.lengthComputable && totalBytes > 0) {
              const doneBytes = Math.min(totalBytes, offset + ev.loaded);
              params.onProgress?.(Math.min(98, Math.round((doneBytes / totalBytes) * 98)));
            }
          };
          xhr.onerror = () => reject(new Error('Mất kết nối khi lưu gói video.'));
          xhr.ontimeout = () => reject(new Error('Quá thời gian lưu gói video.'));
          xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
              resolve();
            } else {
              try {
                const body = JSON.parse(xhr.responseText || '{}');
                reject(new Error(body.error || `Lỗi lưu gói video (${xhr.status})`));
              } catch {
                reject(new Error(`Lỗi lưu gói video (${xhr.status})`));
              }
            }
          };
          xhr.send(blob);
        });
        uploaded = true;
        break;
      } catch (err) {
        lastErr = err;
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
        }
      }
    }

    if (!uploaded) {
      throw lastErr instanceof Error ? lastErr : new Error('Không thể lưu gói video vào kho.');
    }

    offset = end;
    partIndex++;
  }

  const finishRes = await fetch(`${API_BASE}/videos/archive/finish`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: withRoleHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      videoId,
      recordDate: params.recordDate,
      scanSummary: params.scanSummary || '',
      staffCount: params.staffCount || 0,
    }),
  });
  const finishData = await handleResponse<{ ok: boolean; video: ArchivedVideoItem }>(finishRes);
  params.onProgress?.(100);
  return finishData.video;
}

export async function adminFetchVideosApi(refresh = false): Promise<AdminVideosResponse> {
  const res = await fetch(`${API_BASE}/admin/videos${refresh ? '?refresh=1' : ''}`, {
    credentials: 'same-origin',
  });
  return handleResponse(res);
}

export async function adminMoveVideoRoleApi(
  id: string,
  roleId: string
): Promise<{ ok: boolean; video: ArchivedVideoItem }> {
  const res = await fetch(`${API_BASE}/admin/videos/${encodeURIComponent(id)}`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ roleId }),
  });
  return handleResponse(res);
}

export async function adminDeleteVideoApi(id: string): Promise<{ ok: boolean }> {
  const res = await fetch(`${API_BASE}/admin/videos/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  });
  return handleResponse(res);
}

export function getAdminVideoStreamUrl(id: string, download = false): string {
  return `${API_BASE}/admin/videos/${encodeURIComponent(id)}/stream${download ? '?download=1' : ''}`;
}

export async function adminUpdateVideoSettingsApi(retentionDays: number): Promise<{
  ok: boolean;
  retentionDays: number;
  pruned: { removedCount: number; freedBytes: number };
}> {
  const res = await fetch(`${API_BASE}/admin/videos/settings`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ retentionDays }),
  });
  return handleResponse(res);
}

export async function adminPruneVideosApi(days?: number): Promise<{
  ok: boolean;
  removedCount: number;
  freedBytes: number;
}> {
  const res = await fetch(`${API_BASE}/admin/videos/prune`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(days !== undefined ? { days } : {}),
  });
  return handleResponse(res);
}

// ================= MASTER-ONLY AUDIT LOGS & ANTI-TAMPER APIs =================
export async function adminFetchAuditLogsApi(refresh = false): Promise<AdminAuditLogsResponse> {
  const res = await fetch(`${API_BASE}/admin/audit-logs${refresh ? '?refresh=1' : ''}`, {
    credentials: 'same-origin',
  });
  return handleResponse(res);
}

export async function adminClearAuditLogsApi(): Promise<{ ok: boolean }> {
  const res = await fetch(`${API_BASE}/admin/audit-logs`, {
    method: 'DELETE',
    credentials: 'same-origin',
  });
  return handleResponse(res);
}

export async function adminRestoreAuditSnapshotApi(
  id: string
): Promise<{ ok: boolean; message: string }> {
  const res = await fetch(`${API_BASE}/admin/audit-logs/${encodeURIComponent(id)}/restore`, {
    method: 'POST',
    credentials: 'same-origin',
  });
  return handleResponse(res);
}

// ================= ADMIN KEY MANAGEMENT & TRACKING APIs =================
export async function adminFetchKeysApi(refresh = false): Promise<{
  ok: boolean;
  requireKeyForUsers: boolean;
  keys: AccessKeyItem[];
  roles?: WorkspaceRoleItem[];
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
  effect?: KeyVisualEffect;
  wallpaper?: KeyWallpaperId;
  workspaceRoleId?: string;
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
    effect?: KeyVisualEffect;
    wallpaper?: KeyWallpaperId;
    workspaceRoleId?: string;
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
    headers: withRoleHeaders(),
  });
  return handleResponse(res);
}

export async function saveHospitalDutyApi(
  date: string,
  slots: Record<string, string[]>,
  note = '',
  slotNotes?: Record<string, string>
): Promise<DutySchedulesResponse> {
  const res = await fetch(`${API_BASE}/duty/hospital/${encodeURIComponent(date)}`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: withRoleHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ slots, note, ...(slotNotes !== undefined ? { slotNotes } : {}) }),
  });
  return handleResponse(res);
}

export async function saveBarDutyApi(
  date: string,
  params: {
    slots?: Record<string, string[]>;
    slotNotes?: Record<string, string>;
    note?: string;
    resetOverride?: boolean;
  }
): Promise<DutySchedulesResponse> {
  const res = await fetch(`${API_BASE}/duty/bar/${encodeURIComponent(date)}`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: withRoleHeaders({ 'Content-Type': 'application/json' }),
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
      headers: withRoleHeaders(),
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
  const res = await fetch(`${API_BASE}/data`, {
    credentials: 'same-origin',
    headers: withRoleHeaders(),
  });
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

function uploadVideoDirectToGoogle(
  video: File,
  apiKey: string,
  onProgress?: (pct: number, message: string) => void
): Promise<{ name: string; uri: string; mimeType?: string; state?: string }> {
  const totalBytes = video.size;
  const totalMb = (totalBytes / (1024 * 1024)).toFixed(1);
  const startedAt = Date.now();

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(
      'POST',
      'https://generativelanguage.googleapis.com/upload/v1beta/files?uploadType=media',
      true
    );
    xhr.setRequestHeader('x-goog-api-key', apiKey.trim());
    xhr.setRequestHeader('Content-Type', video.type || 'video/mp4');

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        const ratio = ev.loaded / ev.total;
        const pct = Math.min(44, Math.max(3, Math.round(3 + ratio * 41)));
        const doneMb = (ev.loaded / (1024 * 1024)).toFixed(1);
        const elapsedSec = Math.max(0.2, (Date.now() - startedAt) / 1000);
        const speedMb = (ev.loaded / (1024 * 1024) / elapsedSec).toFixed(1);
        onProgress?.(
          pct,
          `Bước 1/3 • Tải trực tiếp lên Google AI: ${Math.round(ratio * 100)}% (${doneMb} / ${totalMb} MB • ${speedMb} MB/s)`
        );
      }
    };

    xhr.onerror = () => reject(new Error('DIRECT_UPLOAD_NETWORK_ERROR'));
    xhr.ontimeout = () => reject(new Error('DIRECT_UPLOAD_TIMEOUT'));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const parsed = JSON.parse(xhr.responseText || '{}');
          const fileObj = parsed.file || parsed;
          if (!fileObj?.uri || !fileObj?.name) {
            reject(new Error('DIRECT_UPLOAD_INVALID_RESPONSE'));
            return;
          }
          resolve(fileObj);
        } catch {
          reject(new Error('DIRECT_UPLOAD_PARSE_ERROR'));
        }
      } else if (xhr.status === 401 || xhr.status === 403) {
        reject(
          new Error(
            'Gemini API Key không hợp lệ hoặc bị từ chối quyền. Vui lòng kiểm tra lại Key trong mục Cài đặt AI.'
          )
        );
      } else {
        reject(new Error(`DIRECT_UPLOAD_HTTP_${xhr.status}`));
      }
    };

    xhr.send(video);
  });
}

function uploadChunkWithXhr(
  chunkBlob: Blob,
  headers: Record<string, string>,
  onBytesProgress: (loadedBytes: number) => void
): Promise<{
  ok: boolean;
  done: boolean;
  file?: { name: string; uri: string; mimeType?: string; state?: string };
}> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_BASE}/analyze/video/upload-chunk`, true);
    xhr.withCredentials = true;
    xhr.timeout = 90000;
    for (const [k, v] of Object.entries(headers)) {
      xhr.setRequestHeader(k, v);
    }
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) onBytesProgress(ev.loaded);
    };
    xhr.onerror = () => reject(new Error('Lỗi kết nối khi tải gói video lên máy chủ.'));
    xhr.ontimeout = () => reject(new Error('Gói tải video bị quá thời gian chờ, đang thử lại...'));
    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(data);
        } else {
          reject(new Error(data.error || `Lỗi máy chủ (${xhr.status})`));
        }
      } catch {
        reject(new Error(`Lỗi máy chủ (${xhr.status})`));
      }
    };
    xhr.send(chunkBlob);
  });
}

function readVideoDurationSec(file: File): Promise<number> {
  return new Promise((resolve) => {
    try {
      const url = URL.createObjectURL(file);
      const vid = document.createElement('video');
      vid.preload = 'metadata';
      const cleanup = (dur: number) => {
        URL.revokeObjectURL(url);
        resolve(Number.isFinite(dur) && dur > 0 ? Math.floor(dur) : 0);
      };
      vid.onloadedmetadata = () => cleanup(vid.duration);
      vid.onerror = () => cleanup(0);
      setTimeout(() => cleanup(0), 2500);
      vid.src = url;
    } catch {
      resolve(0);
    }
  });
}

export async function analyzeNativeVideoApi(params: {
  video: File;
  apiKey: string;
  model: string;
  customPrompt: string;
  targetNames?: string[];
  recordDate: string;
  onProgress?: (pct: number, message: string) => void;
}): Promise<AIAnalysisResult> {
  const jsonHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const cleanApiKey = params.apiKey.trim();
  if (cleanApiKey) {
    jsonHeaders['x-gemini-api-key'] = cleanApiKey;
  }

  const totalBytes = params.video.size;
  const totalMb = (totalBytes / (1024 * 1024)).toFixed(1);
  const videoDurationSec = await readVideoDurationSec(params.video);
  let uploadedFile: { name: string; uri: string; mimeType?: string; state?: string } | null = null;

  // FAST PATH (10x-30x faster!): Direct Browser -> Google Vietnam Edge via uploadType=media (0 bytes through Render!)
  if (cleanApiKey) {
    params.onProgress?.(2, `Bước 1/3 • Đang kết nối trực tiếp tới Google AI (${totalMb} MB)...`);
    try {
      uploadedFile = await uploadVideoDirectToGoogle(params.video, cleanApiKey, params.onProgress);
    } catch (directErr) {
      const msg = directErr instanceof Error ? directErr.message : '';
      // Propagate real auth errors immediately
      if (msg.includes('API Key')) throw directErr;
      // Otherwise fall back cleanly to 8MB server-proxied chunks
      uploadedFile = null;
    }
  }

  // FALLBACK PATH: 8MB server-proxied chunks with live XHR byte progress
  if (!uploadedFile) {
    params.onProgress?.(3, `Bước 1/3 • Khởi tạo tải video theo gói 8MB (${totalMb} MB)...`);
    const startRes = await fetch(`${API_BASE}/analyze/video/start-upload`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: jsonHeaders,
      body: JSON.stringify({
        fileName: params.video.name || 'ems-video.mp4',
        mimeType: params.video.type || 'video/mp4',
        fileSize: totalBytes,
      }),
    });
    const startData = await handleResponse<{ ok: boolean; sessionId: string; chunkSize: number }>(
      startRes
    );
    const sessionId = startData.sessionId;
    const chunkSize = Math.max(1024 * 1024, Number(startData.chunkSize) || 8 * 1024 * 1024);

    let offset = 0;
    const totalChunks = Math.max(1, Math.ceil(totalBytes / chunkSize));
    let chunkIndex = 0;

    while (offset < totalBytes) {
      const end = Math.min(offset + chunkSize, totalBytes);
      const isFinal = end >= totalBytes;
      const chunkBlob = params.video.slice(offset, end);
      chunkIndex++;

      let lastErr: unknown = null;
      let chunkResult: {
        ok: boolean;
        done: boolean;
        file?: { name: string; uri: string; mimeType?: string; state?: string };
      } | null = null;

      for (let retry = 0; retry < 3; retry++) {
        try {
          const baseOffset = offset;
          chunkResult = await uploadChunkWithXhr(
            chunkBlob,
            {
              'Content-Type': 'application/octet-stream',
              'x-upload-session-id': sessionId,
              'x-upload-offset': String(baseOffset),
              'x-upload-final': isFinal ? '1' : '0',
            },
            (loadedInChunk) => {
              const soFar = Math.min(totalBytes, baseOffset + loadedInChunk);
              const pct = Math.min(44, Math.max(4, Math.round(4 + (soFar / totalBytes) * 40)));
              const mbNow = (soFar / (1024 * 1024)).toFixed(1);
              params.onProgress?.(
                pct,
                `Bước 1/3 • Tải gói ${chunkIndex}/${totalChunks}: ${Math.round((soFar / totalBytes) * 100)}% (${mbNow} / ${totalMb} MB)...`
              );
            }
          );
          break;
        } catch (err) {
          lastErr = err;
          if (retry < 2) {
            await new Promise((r) => setTimeout(r, 1200 * (retry + 1)));
          }
        }
      }

      if (!chunkResult) {
        throw lastErr instanceof Error
          ? lastErr
          : new Error(`Lỗi tải gói dữ liệu ${chunkIndex}/${totalChunks}. Vui lòng bấm Thử lại.`);
      }

      offset = end;
      if (chunkResult.done && chunkResult.file) {
        uploadedFile = chunkResult.file;
      }
    }
  }

  if (!uploadedFile?.uri || !uploadedFile?.name) {
    throw new Error('Không nhận được thông tin video từ Google Gemini sau khi tải lên.');
  }

  // Step 2 (45% -> 55%): Fast-poll until Google finishes indexing the video (Direct Browser -> Google every 900ms!)
  let currentFile = uploadedFile;
  let attempts = 0;
  const pollStart = Date.now();
  while ((currentFile.state || 'PROCESSING') === 'PROCESSING' && attempts < 100) {
    const elapsedPoll = Math.max(1, Math.round((Date.now() - pollStart) / 1000));
    const pct = Math.min(54, 46 + Math.round((attempts / 10) * 8));
    params.onProgress?.(
      pct,
      `Bước 2/3 • Google AI đang giải mã video (${totalMb} MB)... (${elapsedPoll}s)`
    );
    await new Promise((r) => setTimeout(r, attempts === 0 ? 400 : 700));

    let polled: { name: string; uri: string; mimeType?: string; state: string } | null = null;
    if (cleanApiKey) {
      try {
        const cleanName = String(currentFile.name || '').replace(/^\/+/, '');
        const directRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/${cleanName}`,
          {
            method: 'GET',
            headers: { 'x-goog-api-key': cleanApiKey },
          }
        );
        if (directRes.ok) {
          const directJson = await directRes.json();
          const fObj = directJson.file || directJson;
          if (fObj?.name && fObj?.uri) {
            polled = {
              name: fObj.name,
              uri: fObj.uri,
              mimeType: fObj.mimeType || currentFile.mimeType || 'video/mp4',
              state: fObj.state || 'PROCESSING',
            };
          }
        }
      } catch {
        polled = null;
      }
    }

    if (!polled) {
      const stRes = await fetch(`${API_BASE}/analyze/video/status`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: jsonHeaders,
        body: JSON.stringify({ fileName: currentFile.name }),
      });
      const stData = await handleResponse<{
        ok: boolean;
        file: { name: string; uri: string; mimeType?: string; state: string };
      }>(stRes);
      polled = stData.file;
    }

    currentFile = polled;
    attempts++;
  }

  if (currentFile.state === 'FAILED') {
    throw new Error('Google Gemini không thể giải mã định dạng video này. Hãy thử xuất lại MP4 chuẩn H.264.');
  }

  // Step 3 (55% -> 100%): Stream real-time AI reading progress (NDJSON) as Gemini reads every staff row!
  params.onProgress?.(
    56,
    'Bước 3/3 • AI đang xem video HD siêu tốc (chỉ đọc tab Hôm nay)...'
  );
  const analyzeRes = await fetch(`${API_BASE}/analyze/video/analyze-uri`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      ...jsonHeaders,
      'x-stream-progress': '1',
    },
    body: JSON.stringify({
      fileUri: currentFile.uri,
      fileName: currentFile.name,
      mimeType: currentFile.mimeType || params.video.type || 'video/mp4',
      model: params.model,
      customPrompt: params.customPrompt,
      targetNames: params.targetNames || [],
      recordDate: params.recordDate,
      videoDurationSec,
    }),
  });

  if (!analyzeRes.ok) {
    const errBody = await analyzeRes.json().catch(() => ({}));
    throw new Error(errBody.error || `Lỗi máy chủ (${analyzeRes.status})`);
  }

  // Read live NDJSON progress events from stream
  if (analyzeRes.body) {
    const reader = analyzeRes.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finalResult: AIAnalysisResult | null = null;

    while (true) {
      const { value, done } = await reader.read();
      if (value) {
        buffer += decoder.decode(value, { stream: !done });
        let nlIdx = buffer.indexOf('\n');
        while (nlIdx !== -1) {
          const line = buffer.slice(0, nlIdx).trim();
          buffer = buffer.slice(nlIdx + 1);
          if (line) {
            const ev = JSON.parse(line);
            if (ev.type === 'progress') {
              params.onProgress?.(
                Number(ev.pct) || 60,
                `Bước 3/3 • ${ev.message || 'AI đang quét dữ liệu...'}`
              );
            } else if (ev.type === 'error') {
              throw new Error(ev.error || 'Lỗi khi AI phân tích video.');
            } else if (ev.type === 'result' && ev.result) {
              finalResult = ev.result as AIAnalysisResult;
            }
          }
          nlIdx = buffer.indexOf('\n');
        }
      }
      if (done) break;
    }

    if (buffer.trim()) {
      const ev = JSON.parse(buffer.trim());
      if (ev.type === 'error') throw new Error(ev.error || 'Lỗi khi AI phân tích video.');
      if (ev.type === 'result' && ev.result) finalResult = ev.result as AIAnalysisResult;
    }

    if (!finalResult) {
      throw new Error('Kết nối phân tích bị ngắt trước khi nhận kết quả cuối cùng. Hãy bấm Thử lại!');
    }

    params.onProgress?.(100, 'Hoàn tất quét toàn bộ nguyên file video!');
    return finalResult;
  }

  const data = await handleResponse<{ ok: boolean; result: AIAnalysisResult }>(analyzeRes);
  params.onProgress?.(100, 'Hoàn tất quét toàn bộ nguyên file video!');
  return data.result;
}

export async function deepHuntVideoUriApi(params: {
  fileUri: string;
  fileName: string;
  mimeType: string;
  videoDurationSec: number;
  missingNames: string[];
  recordDate: string;
  apiKey: string;
  model: string;
}): Promise<{ modelUsed: string; staff: AIAnalysisResult['staff'] }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (params.apiKey.trim()) {
    headers['x-gemini-api-key'] = params.apiKey.trim();
  }
  const res = await fetch(`${API_BASE}/analyze/video/deep-hunt-uri`, {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify({
      fileUri: params.fileUri,
      fileName: params.fileName,
      mimeType: params.mimeType,
      videoDurationSec: params.videoDurationSec,
      missingNames: params.missingNames,
      recordDate: params.recordDate,
      model: params.model,
    }),
  });
  const data = await handleResponse<{
    ok: boolean;
    result: { modelUsed: string; staff: AIAnalysisResult['staff'] };
  }>(res);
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
    credentials: 'same-origin',
    headers: withRoleHeaders({ 'Content-Type': 'application/json' }),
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
}): Promise<{ db: EmsDatabase; scanId: string | null; ondutySynced: boolean }> {
  const res = await fetch(`${API_BASE}/records/apply`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: withRoleHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  const data = await handleResponse<{
    ok: boolean;
    db: EmsDatabase;
    scanEntry?: { id?: string };
    ondutySynced?: boolean;
  }>(res);
  return {
    db: data.db,
    scanId: data.scanEntry?.id || null,
    ondutySynced: Boolean(data.ondutySynced),
  };
}

export async function addStaffApi(
  recordDate: string,
  staff: Omit<StaffRecord, 'id'>
): Promise<EmsDatabase> {
  const res = await fetch(`${API_BASE}/staff`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: withRoleHeaders({ 'Content-Type': 'application/json' }),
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
    credentials: 'same-origin',
    headers: withRoleHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ recordDate, updates }),
  });
  const data = await handleResponse<{ ok: boolean; db: EmsDatabase }>(res);
  return data.db;
}

export async function deleteStaffApi(id: string, recordDate: string): Promise<EmsDatabase> {
  const res = await fetch(`${API_BASE}/staff/${encodeURIComponent(id)}?date=${encodeURIComponent(recordDate)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
    headers: withRoleHeaders(),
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
    credentials: 'same-origin',
    headers: withRoleHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ overview }),
  });
  const data = await handleResponse<{ ok: boolean; db: EmsDatabase }>(res);
  return data.db;
}

export async function deleteDayApi(recordDate: string): Promise<EmsDatabase> {
  const res = await fetch(`${API_BASE}/days/${encodeURIComponent(recordDate)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
    headers: withRoleHeaders(),
  });
  const data = await handleResponse<{ ok: boolean; db: EmsDatabase }>(res);
  return data.db;
}

export async function deleteScanApi(id: string): Promise<EmsDatabase> {
  const res = await fetch(`${API_BASE}/scans/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
    headers: withRoleHeaders(),
  });
  const data = await handleResponse<{ ok: boolean; db: EmsDatabase }>(res);
  return data.db;
}

export async function resetSampleApi(): Promise<EmsDatabase> {
  const res = await fetch(`${API_BASE}/reset-sample`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: withRoleHeaders(),
  });
  const data = await handleResponse<{ ok: boolean; db: EmsDatabase }>(res);
  return data.db;
}

// ================= KPI TARGETS, LEAVE (LOA) & STAFF PROFILE NOTES =================
export async function updateKpiTargetsApi(targets: Partial<KpiTargets>): Promise<EmsDatabase> {
  const res = await fetch(`${API_BASE}/kpi-targets`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: withRoleHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(targets),
  });
  const data = await handleResponse<{ ok: boolean; db: EmsDatabase }>(res);
  return data.db;
}

export async function toggleLeaveApi(params: {
  recordDate: string;
  hoTen: string;
  onLeave: boolean;
  reason?: string;
}): Promise<EmsDatabase> {
  const res = await fetch(`${API_BASE}/leave`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: withRoleHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  const data = await handleResponse<{ ok: boolean; db: EmsDatabase }>(res);
  return data.db;
}

export async function updateStaffProfileNoteApi(params: {
  hoTen: string;
  note: string;
}): Promise<EmsDatabase> {
  const res = await fetch(`${API_BASE}/staff-profile-note`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: withRoleHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  const data = await handleResponse<{ ok: boolean; db: EmsDatabase }>(res);
  return data.db;
}

// ================= DISCORD WEBHOOK SENDER (PER ROLE) =================
export async function sendDiscordReportApi(params: {
  title?: string;
  content?: string;
  color?: number;
  plainText?: string;
  channel?: 'duty' | 'time' | 'points';
}): Promise<{ ok: boolean }> {
  const res = await fetch(`${API_BASE}/discord/send`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: withRoleHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  return handleResponse(res);
}

// ================= MASTER-ONLY FULL SYSTEM BACKUP & RESTORE =================
export function getAdminBackupDownloadUrl(): string {
  return `${API_BASE}/admin/backup`;
}

export async function adminRestoreBackupApi(
  backupJson: unknown
): Promise<{ ok: boolean; restoredRoles: number }> {
  const res = await fetch(`${API_BASE}/admin/restore`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(backupJson),
  });
  return handleResponse(res);
}

// ================= ONDUTY / TIME ONLINE TRACKING & RANKING =================
export async function fetchOndutyApi(refresh = false): Promise<OndutyStoreResponse> {
  const res = await fetch(`${API_BASE}/onduty${refresh ? '?refresh=1' : ''}`, {
    credentials: 'same-origin',
    headers: withRoleHeaders(),
  });
  return handleResponse(res);
}

export async function analyzeOndutyImagesApi(params: {
  files: File[];
  recordDate: string;
  apiKey: string;
  model: string;
}): Promise<OndutyAnalyzeResult> {
  const form = new FormData();
  for (const f of params.files) {
    form.append('files', f);
  }
  form.append('recordDate', params.recordDate);
  form.append('model', params.model);

  const headers: Record<string, string> = withRoleHeaders();
  if (params.apiKey.trim()) {
    headers['x-gemini-api-key'] = params.apiKey.trim();
  }

  const res = await fetch(`${API_BASE}/onduty/analyze`, {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: form,
  });
  const data = await handleResponse<{ ok: boolean; result: OndutyAnalyzeResult }>(res);
  return data.result;
}

export async function saveOndutyDayApi(
  date: string,
  entries: OndutyEntry[],
  note = ''
): Promise<OndutyStoreResponse> {
  const res = await fetch(`${API_BASE}/onduty/${encodeURIComponent(date)}`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: withRoleHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ entries, note }),
  });
  return handleResponse(res);
}

export async function deleteOndutyDayApi(date: string): Promise<OndutyStoreResponse> {
  const res = await fetch(`${API_BASE}/onduty/${encodeURIComponent(date)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
    headers: withRoleHeaders(),
  });
  return handleResponse(res);
}

export async function syncOndutyFromPerformanceApi(
  date?: string
): Promise<OndutyStoreResponse & { syncedDays: number }> {
  const res = await fetch(`${API_BASE}/onduty/sync-from-performance`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: withRoleHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(date ? { date } : {}),
  });
  return handleResponse(res);
}

export async function analyzeOndutyVideoApi(params: {
  video: File;
  recordDate: string;
  apiKey: string;
  model: string;
  onProgress?: (pct: number, message: string) => void;
}): Promise<OndutyAnalyzeResult> {
  const cleanApiKey = params.apiKey.trim();
  const totalBytes = params.video.size;
  const totalMb = (totalBytes / (1024 * 1024)).toFixed(1);
  const videoDurationSec = await readVideoDurationSec(params.video);
  let uploadedFile: { name: string; uri: string; mimeType?: string; state?: string } | null = null;

  const jsonHeaders: Record<string, string> = withRoleHeaders({
    'Content-Type': 'application/json',
  });
  if (cleanApiKey) {
    jsonHeaders['x-gemini-api-key'] = cleanApiKey;
  }

  if (cleanApiKey) {
    params.onProgress?.(5, `Bước 1/3 • Tải trực tiếp video Phút hôm nay lên Google AI (${totalMb} MB)...`);
    try {
      uploadedFile = await uploadVideoDirectToGoogle(params.video, cleanApiKey, params.onProgress);
    } catch (directErr) {
      const msg = directErr instanceof Error ? directErr.message : '';
      if (msg.includes('API Key')) throw directErr;
      uploadedFile = null;
    }
  }

  if (!uploadedFile) {
    params.onProgress?.(5, `Bước 1/3 • Đang tải video lên máy chủ (${totalMb} MB)...`);
    const startRes = await fetch(`${API_BASE}/analyze/video/start-upload`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: jsonHeaders,
      body: JSON.stringify({
        fileName: params.video.name || 'onduty-video.mp4',
        mimeType: params.video.type || 'video/mp4',
        fileSize: totalBytes,
      }),
    });
    const startData = await handleResponse<{ ok: boolean; sessionId: string; chunkSize: number }>(
      startRes
    );
    const chunkSize = Math.max(1024 * 1024, Number(startData.chunkSize) || 8 * 1024 * 1024);
    let offset = 0;
    while (offset < totalBytes) {
      const end = Math.min(offset + chunkSize, totalBytes);
      const isFinal = end >= totalBytes;
      const chunkRes = await uploadChunkWithXhr(
        params.video.slice(offset, end),
        {
          'Content-Type': 'application/octet-stream',
          'x-upload-session-id': startData.sessionId,
          'x-upload-offset': String(offset),
          'x-upload-final': isFinal ? '1' : '0',
        },
        (loaded) => {
          const pct = Math.min(44, Math.round(5 + ((offset + loaded) / Math.max(1, totalBytes)) * 39));
          params.onProgress?.(pct, `Bước 1/3 • Đang tải video: ${Math.round(((offset + loaded) / Math.max(1, totalBytes)) * 100)}%`);
        }
      );
      offset = end;
      if (chunkRes.done && chunkRes.file) uploadedFile = chunkRes.file;
    }
  }

  if (!uploadedFile?.uri) {
    throw new Error('Không thể tải video lên Google AI.');
  }

  // Wait until Google finishes indexing the video (ACTIVE)
  params.onProgress?.(50, 'Bước 2/3 • Google AI đang chuẩn bị khung hình HD...');
  let state = uploadedFile.state || 'PROCESSING';
  for (let i = 0; i < 45 && state !== 'ACTIVE'; i++) {
    await new Promise((r) => setTimeout(r, 1200));
    const stRes = await fetch(
      `${API_BASE}/analyze/video/file-status?name=${encodeURIComponent(uploadedFile.name)}`,
      { credentials: 'same-origin', headers: jsonHeaders }
    );
    if (stRes.ok) {
      const stData = await stRes.json().catch(() => ({}));
      state = stData?.file?.state || state;
      if (state === 'FAILED') throw new Error('Google AI không thể xử lý tệp video này.');
    }
  }

  params.onProgress?.(68, 'Bước 3/3 • AI đang đọc cột "Phút hôm nay" và tự quy đổi H:MM:00...');
  const analyzeRes = await fetch(`${API_BASE}/onduty/analyze-video-uri`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: jsonHeaders,
    body: JSON.stringify({
      fileUri: uploadedFile.uri,
      fileName: uploadedFile.name,
      mimeType: uploadedFile.mimeType || params.video.type || 'video/mp4',
      model: params.model,
      recordDate: params.recordDate,
      videoDurationSec,
    }),
  });
  const data = await handleResponse<{ ok: boolean; result: OndutyAnalyzeResult }>(analyzeRes);
  params.onProgress?.(100, 'Hoàn tất!');
  return data.result;
}
