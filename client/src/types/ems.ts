export interface StaffRecord {
  id: string;
  hoTen: string;
  gioCoLuong: number;
  phutHomNay?: number | null;
  gioOnduty?: string;
  caCuu: number;
  caBang: number;
  vienPhi: number;
  cuoc911: number;
  diem: number;
  ghiChu?: string;
  nguon?: string;
  updatedAt?: string;
}

export interface OverviewMetrics {
  caCuu: number;
  caBang: number;
  vienPhi: number;
  gioTruc: number;
}

export interface DayData {
  date: string; // YYYY-MM-DD
  overview: OverviewMetrics;
  staff: StaffRecord[];
  updatedAt?: string;
}

export interface ScanHistoryItem {
  id: string;
  createdAt: string;
  recordDate: string; // YYYY-MM-DD
  mediaType: 'image' | 'video';
  fileName: string;
  saveMode?: 'merge' | 'replace';
  modelUsed: string;
  summary: string;
  detailedDescription: string;
  detectedItems: string[];
  overview?: OverviewMetrics;
  staffSnapshot?: AIExtractedStaff[];
  extractedCount: number;
}

export interface ExcelFilterConfig {
  enabled: boolean;
  fileName: string;
  columnName: string;
  names: string[];
}

export interface CloudStatus {
  provider: 'supabase' | 'local';
  configured: boolean;
  connected: boolean;
  url: string;
  source: 'env' | 'ui' | 'none';
  lastError: string | null;
}

export type WorkspaceRoleColor = 'blue' | 'emerald' | 'violet' | 'amber' | 'rose' | 'cyan';
export type KeyVisualEffect = 'none' | 'aurora' | 'gold' | 'sakura' | 'neon' | 'snow' | 'flame';
export type KeyWallpaperId =
  | 'none'
  | 'crystal-hearts'
  | 'cyber-horizon'
  | 'deep-galaxy'
  | 'black-hole'
  | 'diamond-prism'
  | 'neon-butterfly'
  | 'quantum-ocean'
  | 'sakura-moon'
  | 'royal-armillary'
  | 'phoenix-wings'
  | 'arctic-aurora'
  | 'jellyfish-abyss'
  | 'emerald-matrix'
  | 'crimson-helix';

export interface KpiTargets {
  dailyCases: number;
  weeklyCases: number;
  dailyPoints: number;
  weeklyPoints: number;
}

export interface WorkspaceRoleMember {
  id: string;
  label: string;
  code: string;
  role: 'user' | 'admin';
  effectiveStatus: 'active' | 'revoked' | 'expired';
  isOnline: boolean;
}

export interface WorkspaceRoleItem {
  id: string;
  name: string;
  description: string;
  color: WorkspaceRoleColor;
  isDefault: boolean;
  discordWebhookUrl?: string;
  hasDiscordWebhook?: boolean;
  discordTimeWebhookUrl?: string;
  hasDiscordTimeWebhook?: boolean;
  discordPointsWebhookUrl?: string;
  hasDiscordPointsWebhook?: boolean;
  discordDutyChannelId?: string;
  hasDiscordDutyChannel?: boolean;
  discordScanInputChannelId?: string;
  hasDiscordScanInputChannel?: boolean;
  discordScanResultChannelId?: string;
  hasDiscordScanResultChannel?: boolean;
  discordRankChannelId?: string;
  hasDiscordRankChannel?: boolean;
  discordPointsChannelId?: string;
  hasDiscordPointsChannel?: boolean;
  createdAt: string;
  keyCount?: number;
  onlineCount?: number;
  members?: WorkspaceRoleMember[];
  daysCount?: number;
  scansCount?: number;
}

export interface EmsDatabase {
  organization: {
    agency: string;
    department: string;
    lastUpdated: string;
  };
  excelFilter: ExcelFilterConfig;
  kpiTargets?: KpiTargets;
  leaveRecords?: Record<string, Record<string, string>>;
  staffNotes?: Record<string, string>;
  days: Record<string, DayData>;
  scanHistory: ScanHistoryItem[];
  activeRole?: WorkspaceRoleItem;
  availableRoles?: WorkspaceRoleItem[];
  isAdmin?: boolean;
  cloud?: CloudStatus;
}

export interface AIExtractedStaff {
  hoTen: string;
  videoName?: string;
  matchType?: 'exact' | 'fuzzy';
  gioCoLuong: number;
  phutHomNay?: number | null;
  gioOnduty?: string;
  caCuu: number;
  caBang: number;
  vienPhi: number;
  cuoc911: number;
  diem: number;
  ghiChu?: string;
  verified?: boolean;
  verifyNote?: string;
}

export interface AIAnalysisResult {
  modelUsed: string;
  framesAnalyzed: number | null;
  summary: string;
  detailedDescription: string;
  detectedItems: string[];
  screenTab?: 'today' | 'payroll_daily' | 'salary_duty' | 'week' | 'month' | 'unknown';
  detectedDate?: string; // YYYY-MM-DD if found on screen
  overview: {
    caCuu: number | null;
    caBang: number | null;
    vienPhi: number | null;
    gioTruc: number | null;
  };
  staff: AIExtractedStaff[];
  excelFilterApplied?: boolean;
  missingTargetNames?: string[];
  unmatchedCandidates?: AIExtractedStaff[];
  ignoredCount?: number;
  cachedVideoRef?: {
    fileUri: string;
    fileName: string;
    mimeType: string;
    durationSec: number;
  };
}

export interface HealthStatus {
  ok: boolean;
  hasServerApiKey: boolean;
  defaultModel: string;
  todayDate?: string;
  cloud?: CloudStatus;
}

export interface AvailableModelInfo {
  id: string;
  displayName: string;
}

export interface AccessKeyLogItem {
  at: string;
  action: string;
  ip: string;
  device: string;
}

export interface AccessKeyItem {
  id: string;
  code: string;
  label: string;
  role: 'user' | 'admin';
  effect?: KeyVisualEffect;
  wallpaper?: KeyWallpaperId;
  workspaceRoleId?: string;
  workspaceRole?: { id: string; name: string; color: WorkspaceRoleColor };
  status: 'active' | 'revoked';
  effectiveStatus: 'active' | 'revoked' | 'expired';
  isOnline: boolean;
  expiresAt: string | null;
  maxDevices: number;
  devices: string[];
  createdAt: string;
  lastUsedAt: string | null;
  lastActivePath: string;
  lastIp: string;
  lastUserAgent: string;
  loginCount: number;
  aiScanCount: number;
  recentLogs: AccessKeyLogItem[];
}

export interface AccessKeyStats {
  total: number;
  active: number;
  online: number;
  admins?: number;
  revokedOrExpired: number;
  totalAiScans: number;
  totalLogins: number;
}

export interface UserAccessStatus {
  ok: boolean;
  allowed: boolean;
  role: 'admin' | 'key' | 'open' | 'guest';
  requireKeyForUsers: boolean;
  keyInfo?: {
    id: string;
    code: string;
    label: string;
    role?: 'user' | 'admin';
    effect?: KeyVisualEffect;
    wallpaper?: KeyWallpaperId;
    workspaceRoleId?: string;
    workspaceRole?: WorkspaceRoleItem;
    expiresAt: string | null;
  } | null;
  workspaceRole?: WorkspaceRoleItem;
  availableRoles?: WorkspaceRoleItem[];
  reason?: string;
  error?: string;
}

export type NotificationPriority = 'normal' | 'important' | 'urgent';

export interface UserNotificationItem {
  id: string;
  title: string;
  message: string;
  priority: NotificationPriority;
  targetType: 'all' | 'keys';
  senderLabel: string;
  createdAt: string;
  isRead: boolean;
  readAt: string | null;
}

export interface AdminNotificationReadEntry {
  readerId: string;
  label: string;
  readAt: string;
}

export interface AdminNotificationItem {
  id: string;
  title: string;
  message: string;
  priority: NotificationPriority;
  targetType: 'all' | 'keys';
  targetKeyIds: string[];
  targetLabels: string[];
  senderLabel: string;
  createdAt: string;
  readCount: number;
  readList: AdminNotificationReadEntry[];
}

export interface DayDutySchedule {
  date: string; // YYYY-MM-DD
  slots: Record<string, string[]>; // 'ca-1' .. 'ca-16' -> array of staff names
  slotNotes?: Record<string, string>; // 'ca-1' .. 'ca-16' -> private UI-only shift note (not in Discord text)
  note?: string;
  updatedBy?: string;
  updatedAt?: string;
}

export interface DutySchedulesResponse {
  ok: boolean;
  hospital: Record<string, DayDutySchedule>;
  barOverrides: Record<string, DayDutySchedule>;
  hospitalHistory?: Record<string, DayDutySchedule>;
  barHistory?: Record<string, DayDutySchedule>;
  updatedAt?: string;
}

export interface ArchivedVideoItem {
  id: string;
  roleId: string;
  roleName: string;
  roleColor: WorkspaceRoleColor;
  fileName: string;
  mimeType: string;
  fileSize: number;
  recordDate: string;
  uploadedBy: string;
  uploadedByKeyId?: string | null;
  uploadedAt: string;
  scanSummary?: string;
  staffCount?: number;
  storageType: 'supabase' | 'local';
  partsCount?: number;
}

export interface VideoBucketStatus {
  configured: boolean;
  ready: boolean;
  needsBucketSql: boolean;
  error: string | null;
  bucketSql: string;
}

export interface AdminVideosResponse {
  ok: boolean;
  videos: ArchivedVideoItem[];
  roles: WorkspaceRoleItem[];
  bucketStatus: VideoBucketStatus;
  retentionDays?: number;
  quotaBytes?: number;
  stats: {
    totalCount: number;
    totalBytes: number;
    cloudCount: number;
    localCount: number;
    byRole: Record<string, { count: number; bytes: number }>;
  };
}

export type AuditLogCategory = 'security' | 'data' | 'duty' | 'admin' | 'auth';
export type AuditLogSeverity = 'info' | 'warning' | 'alert';

export interface AuditSnapshot {
  kind: 'scan' | 'day' | 'staff' | 'duty' | 'excel' | 'reset_all';
  recordDate?: string;
  date?: string;
  dutyKind?: 'hospital' | 'bar';
  scan?: ScanHistoryItem;
  day?: DayData;
  staff?: StaffRecord;
  schedule?: DayDutySchedule;
  excelFilter?: ExcelFilterConfig;
  daysCount?: number;
  scansCount?: number;
  days?: Record<string, DayData>;
  scanHistory?: ScanHistoryItem[];
}

export interface AuditLogItem {
  id: string;
  at: string;
  category: AuditLogCategory;
  severity: AuditLogSeverity;
  action: string;
  details: string;
  actorName: string;
  actorType: 'master' | 'admin_key' | 'user_key' | 'guest';
  actorKeyCode: string;
  roleId: string;
  roleName: string;
  ip: string;
  device: string;
  path: string;
  snapshot?: AuditSnapshot | null;
  restoredAt?: string | null;
}

export interface AdminAuditLogsResponse {
  ok: boolean;
  logs: AuditLogItem[];
  stats: {
    total: number;
    alerts: number;
    warnings: number;
    dataChanges: number;
    adminActions: number;
  };
  roles: WorkspaceRoleItem[];
}

export interface OndutyEntry {
  id: string;
  stt: number;
  maHieu: string;
  hoTen: string;
  chucVu: string;
  seconds: number;
  absent: boolean;
  timeStr: string;
}

export interface OndutyDayRecord {
  date: string; // YYYY-MM-DD
  entries: OndutyEntry[];
  note?: string;
  updatedBy?: string;
  updatedAt?: string;
}

export interface OndutyStoreResponse {
  ok: boolean;
  roleId: string;
  days: Record<string, OndutyDayRecord>;
  updatedAt: string;
}

export interface OndutyAnalyzeResult {
  modelUsed: string;
  detectedDate: string;
  notes: string;
  entries: OndutyEntry[];
}
