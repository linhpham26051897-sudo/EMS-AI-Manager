import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ShieldAlert,
  Lock,
  Unlock,
  Cloud,
  CloudOff,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
  Database,
  AlertCircle,
  Unplug,
  Trash2,
  LogOut,
  KeyRound,
  ArrowLeft,
  PlusCircle,
  Activity,
  MonitorSmartphone,
  Clock,
  Search,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Sparkles,
  Wifi,
  ShieldCheck,
  Ban,
  Globe,
  UserCheck,
  Shield,
  User,
  ArrowUpCircle,
  ArrowDownCircle,
  Bell,
  Send,
  Users,
  Eye,
  Megaphone,
  Layers,
  Pencil,
  Check,
  X,
  CalendarDays,
  History,
  Film,
  Play,
  Download,
  UploadCloud,
  HardDrive,
  ScrollText,
  AlertTriangle,
  Image as ImageIcon,
  Bot,
  MessageSquare,
  Zap,
} from 'lucide-react';
import { useEmsData } from '../context/EmsDataContext';
import type {
  AccessKeyItem,
  AccessKeyStats,
  AdminNotificationItem,
  ArchivedVideoItem,
  AuditLogItem,
  CloudStatus,
  KeyVisualEffect,
  KeyWallpaperId,
  NotificationPriority,
  VideoBucketStatus,
  WorkspaceRoleColor,
  WorkspaceRoleItem,
} from '../types/ems';
import {
  accessKeyLogoutApi,
  adminChangePasswordApi,
  adminClearAuditLogsApi,
  adminCreateKeyApi,
  adminCreateRoleApi,
  adminDeleteKeyApi,
  adminDeleteNotificationApi,
  adminDeleteRoleApi,
  adminDeleteVideoApi,
  adminFetchAuditLogsApi,
  adminFetchDiscordBotApi,
  adminFetchKeysApi,
  adminFetchNotificationsApi,
  adminFetchRolesApi,
  adminFetchVideosApi,
  adminLoginApi,
  adminLogoutApi,
  adminMoveVideoRoleApi,
  adminPruneVideosApi,
  adminReconnectDiscordBotApi,
  adminRestoreAuditSnapshotApi,
  adminRestoreBackupApi,
  adminSaveDiscordBotApi,
  adminSendNotificationApi,
  adminSessionApi,
  adminTestDiscordBotParseApi,
  adminUpdateKeyApi,
  adminUpdateKeySettingsApi,
  adminUpdateRoleApi,
  adminUpdateVideoSettingsApi,
  archiveVideoApi,
  connectCloudApi,
  disconnectCloudApi,
  getAdminBackupDownloadUrl,
  getAdminVideoStreamUrl,
  pushLocalToCloudApi,
  resetSampleApi,
} from '../services/api';
import { getRoleSparkleStyle, getRoleTheme, ROLE_COLOR_LIST } from '../utils/roleColors';
import { getKeyEffectTheme, KEY_EFFECT_LIST } from '../utils/keyEffects';
import { getKeyWallpaperTheme, KEY_WALLPAPER_LIST } from '../utils/keyWallpapers';
import { KeyEffectOverlay } from '../components/KeyEffectOverlay';
import { KeyWallpaperLayer } from '../components/KeyWallpaperLayer';

type AdminTab =
  | 'roles'
  | 'videos'
  | 'create-keys'
  | 'wallpapers'
  | 'track-keys'
  | 'audit-logs'
  | 'notifications'
  | 'discord-bot'
  | 'cloud'
  | 'security';
type TrackFilter = 'all' | 'online' | 'active' | 'blocked';
type AuditFilter = 'all' | 'alerts' | 'warnings' | 'data' | 'duty' | 'auth' | 'admin';

const PATH_LABELS: Record<string, string> = {
  '/': 'AI Xem Video & Ảnh',
  '/hieu-suat': 'Hiệu suất',
  '/tong-ket': 'Tổng kết & KPI',
  '/time-online': 'Time Online & BXH',
  '/bxh-diem': 'BXH Điểm',
  '/ca-cuu': 'Ca cứu',
  '/bang-gac': 'Băng gạc',
  '/lich-su': 'Lịch sử',
  '/lich-truc-benh-vien': 'Trực bệnh viện',
  '/lich-truc-quan-bar': 'Trực quán bar',
  '/lich-su-truc': 'Lịch sử trực',
  '/cai-dat': 'Cài đặt',
};

function formatFriendlyPath(p: string): string {
  if (!p) return 'Chưa có hoạt động';
  return PATH_LABELS[p] ? `${PATH_LABELS[p]} (${p})` : p;
}

function formatDateTimeVn(iso: string | null): string {
  if (!iso) return 'Chưa sử dụng';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function formatRelativeTime(iso: string | null): string {
  if (!iso) return 'Chưa vào lần nào';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'Vừa xong';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} phút trước`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} giờ trước`;
  const days = Math.floor(hours / 24);
  return `${days} ngày trước`;
}

function formatExpiryDate(iso: string | null): string {
  if (!iso) return 'Vĩnh viễn';
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function parseShortUserAgent(ua: string): string {
  if (!ua) return 'Chưa rõ trình duyệt';
  if (ua.includes('•')) return ua;
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome\//i.test(ua)
      ? 'Chrome'
      : /Firefox\//i.test(ua)
        ? 'Firefox'
        : /Safari\//i.test(ua)
          ? 'Safari'
          : /PowerShell|curl/i.test(ua)
            ? 'API Client'
            : 'Trình duyệt khác';
  const os = /Windows/i.test(ua)
    ? 'Windows'
    : /Android/i.test(ua)
      ? 'Android'
      : /iPhone|iPad/i.test(ua)
        ? 'iOS'
        : /Mac OS/i.test(ua)
          ? 'macOS'
          : /Linux/i.test(ua)
            ? 'Linux'
            : '';
  return os ? `${browser} • ${os}` : browser;
}

function addDaysToToday(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function AdminPage() {
  const { db, availableDates, activeRole, switchActiveRole, setDbDirect, refresh, showToast } =
    useEmsData();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<AdminTab>('roles');

  // Auth states
  const [passwordInput, setPasswordInput] = useState('');
  const [authenticated, setAuthenticated] = useState(false);
  const [authType, setAuthType] = useState<'master' | 'key'>('master');
  const [adminKeyLabel, setAdminKeyLabel] = useState<string | null>(null);
  const [adminKeyId, setAdminKeyId] = useState<string | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [loggingIn, setLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Access Keys states
  const [requireKeyForUsers, setRequireKeyForUsers] = useState(true);
  const [keysList, setKeysList] = useState<AccessKeyItem[]>([]);
  const [keyStats, setKeyStats] = useState<AccessKeyStats>({
    total: 0,
    active: 0,
    online: 0,
    admins: 0,
    revokedOrExpired: 0,
    totalAiScans: 0,
    totalLogins: 0,
  });
  const [loadingKeys, setLoadingKeys] = useState(false);
  const [togglingGate, setTogglingGate] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);

  // Create key form states
  const [newKeyLabel, setNewKeyLabel] = useState('');
  const [newKeyRole, setNewKeyRole] = useState<'user' | 'admin'>('user');
  const [newKeyEffect, setNewKeyEffect] = useState<KeyVisualEffect>('none');
  const [newKeyWallpaper, setNewKeyWallpaper] = useState<KeyWallpaperId>('none');
  const [newKeyWorkspaceRoleId, setNewKeyWorkspaceRoleId] = useState<string>('default');
  const [newKeyCustomCode, setNewKeyCustomCode] = useState('');
  const [newKeyExpiresDate, setNewKeyExpiresDate] = useState(''); // YYYY-MM-DD or '' for forever
  const [newKeyMaxDevices, setNewKeyMaxDevices] = useState<number>(1);
  const [creatingKey, setCreatingKey] = useState(false);
  const [justCreatedKey, setJustCreatedKey] = useState<AccessKeyItem | null>(null);
  const [previewEffect, setPreviewEffect] = useState<KeyVisualEffect | null>(null);
  const [previewWallpaper, setPreviewWallpaper] = useState<KeyWallpaperId | null>(null);
  const [studioSelectedWallpaper, setStudioSelectedWallpaper] =
    useState<KeyWallpaperId>('cyber-horizon');

  // Workspace Roles states
  const [rolesList, setRolesList] = useState<WorkspaceRoleItem[]>([]);
  const [loadingRoles, setLoadingRoles] = useState(false);
  const [roleError, setRoleError] = useState<string | null>(null);
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleDesc, setNewRoleDesc] = useState('');
  const [newRoleColor, setNewRoleColor] = useState<WorkspaceRoleColor>('emerald');
  const [newRoleWebhook, setNewRoleWebhook] = useState('');
  const [newRoleTimeWebhook, setNewRoleTimeWebhook] = useState('');
  const [newRolePointsWebhook, setNewRolePointsWebhook] = useState('');
  const [newRoleDutyChannelId, setNewRoleDutyChannelId] = useState('');
  const [newRoleScanInputChannelId, setNewRoleScanInputChannelId] = useState('');
  const [newRoleScanResultChannelId, setNewRoleScanResultChannelId] = useState('');
  const [newRoleRankChannelId, setNewRoleRankChannelId] = useState('');
  const [newRolePointsChannelId, setNewRolePointsChannelId] = useState('');
  const [creatingRole, setCreatingRole] = useState(false);
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [editRoleName, setEditRoleName] = useState('');
  const [editRoleDesc, setEditRoleDesc] = useState('');
  const [editRoleColor, setEditRoleColor] = useState<WorkspaceRoleColor>('blue');
  const [editRoleWebhook, setEditRoleWebhook] = useState('');
  const [editRoleTimeWebhook, setEditRoleTimeWebhook] = useState('');
  const [editRolePointsWebhook, setEditRolePointsWebhook] = useState('');
  const [editRoleDutyChannelId, setEditRoleDutyChannelId] = useState('');
  const [editRoleScanInputChannelId, setEditRoleScanInputChannelId] = useState('');
  const [editRoleScanResultChannelId, setEditRoleScanResultChannelId] = useState('');
  const [editRoleRankChannelId, setEditRoleRankChannelId] = useState('');
  const [editRolePointsChannelId, setEditRolePointsChannelId] = useState('');
  const [busyRoleId, setBusyRoleId] = useState<string | null>(null);

  // Master-Only Discord Duty Bot AI states
  const [botLoading, setBotLoading] = useState(false);
  const [botSaving, setBotSaving] = useState(false);
  const [botReconnecting, setBotReconnecting] = useState(false);
  const [botError, setBotError] = useState<string | null>(null);
  const [botEnabled, setBotEnabled] = useState(false);
  const [botHasToken, setBotHasToken] = useState(false);
  const [botTokenMasked, setBotTokenMasked] = useState('');
  const [botTokenInput, setBotTokenInput] = useState('');
  const [botHasGeminiKey, setBotHasGeminiKey] = useState(false);
  const [botGeminiKeyMasked, setBotGeminiKeyMasked] = useState('');
  const [botGeminiKeyInput, setBotGeminiKeyInput] = useState('');
  const [botHasEnvGeminiKey, setBotHasEnvGeminiKey] = useState(false);
  const [botMode, setBotMode] = useState<'free_chat' | 'prefix_only'>('free_chat');
  const [botManagerIdsText, setBotManagerIdsText] = useState('');
  const [botStatus, setBotStatus] = useState<{
    status: 'stopped' | 'connecting' | 'online' | 'error';
    botTag: string;
    botId: string;
    guildCount: number;
    lastError: string;
    connectedAt: string;
    messagesHandled: number;
    lastEventSummary: string;
  }>({
    status: 'stopped',
    botTag: '',
    botId: '',
    guildCount: 0,
    lastError: '',
    connectedAt: '',
    messagesHandled: 0,
    lastEventSummary: '',
  });
  const [botLinkedChannels, setBotLinkedChannels] = useState<
    {
      roleId: string;
      roleName: string;
      channelId: string;
      scanInputChannelId?: string;
      scanResultChannelId?: string;
      rankChannelId?: string;
      pointsChannelId?: string;
    }[]
  >([]);
  const [botTestMsg, setBotTestMsg] = useState('Ponie Sweetie 20h-22h (vô trễ 5p)');
  const [botTestRoleId, setBotTestRoleId] = useState('default');
  const [botTestBusy, setBotTestBusy] = useState(false);
  const [botTestResult, setBotTestResult] = useState<{
    action: string;
    dateKey?: string;
    slots?: string[];
    staffName?: string;
    note?: string;
    needsAi?: boolean;
  } | null>(null);

  // Admin Video Vault states (organized by Role)
  const [videosList, setVideosList] = useState<ArchivedVideoItem[]>([]);
  const [videoBucketStatus, setVideoBucketStatus] = useState<VideoBucketStatus | null>(null);
  const [videoRetentionDays, setVideoRetentionDays] = useState<number>(0);
  const [videoQuotaBytes, setVideoQuotaBytes] = useState<number>(1024 * 1024 * 1024);
  const [updatingRetention, setUpdatingRetention] = useState(false);
  const [pruningVideos, setPruningVideos] = useState(false);
  const [videoStats, setVideoStats] = useState<{
    totalCount: number;
    totalBytes: number;
    cloudCount: number;
    localCount: number;
    byRole: Record<string, { count: number; bytes: number }>;
  }>({ totalCount: 0, totalBytes: 0, cloudCount: 0, localCount: 0, byRole: {} });
  const [loadingVideos, setLoadingVideos] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [videoRoleFilter, setVideoRoleFilter] = useState<string>('all');
  const [videoSearch, setVideoSearch] = useState('');
  const [playingVideo, setPlayingVideo] = useState<ArchivedVideoItem | null>(null);
  const [busyVideoId, setBusyVideoId] = useState<string | null>(null);
  const [showBucketSql, setShowBucketSql] = useState(false);
  const [manualUploadRoleId, setManualUploadRoleId] = useState<string>('default');
  const [manualUploadingPct, setManualUploadingPct] = useState<number | null>(null);
  const manualVideoInputRef = React.useRef<HTMLInputElement | null>(null);

  // Key tracking filter states
  const [trackFilter, setTrackFilter] = useState<TrackFilter>('all');
  const [trackRoleFilter, setTrackRoleFilter] = useState<string>('all');
  const [trackSearch, setTrackSearch] = useState('');
  const [expandedLogIds, setExpandedLogIds] = useState<Record<string, boolean>>({});
  const [busyKeyId, setBusyKeyId] = useState<string | null>(null);

  // Admin Notifications states
  const [notificationsList, setNotificationsList] = useState<AdminNotificationItem[]>([]);

  // Master-Only Audit Logs & Anti-Tamper states
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [auditStats, setAuditStats] = useState({
    total: 0,
    alerts: 0,
    warnings: 0,
    dataChanges: 0,
    adminActions: 0,
  });
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [clearingAudit, setClearingAudit] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditFilter, setAuditFilter] = useState<AuditFilter>('all');
  const [auditRoleFilter, setAuditRoleFilter] = useState<string>('all');
  const [auditSearch, setAuditSearch] = useState('');
  const [expandedAuditIds, setExpandedAuditIds] = useState<Record<string, boolean>>({});
  const [restoringAuditId, setRestoringAuditId] = useState<string | null>(null);
  const [loadingNotifs, setLoadingNotifs] = useState(false);
  const [notifTitle, setNotifTitle] = useState('');
  const [notifMessage, setNotifMessage] = useState('');
  const [notifPriority, setNotifPriority] = useState<NotificationPriority>('normal');
  const [notifTargetType, setNotifTargetType] = useState<'all' | 'keys'>('all');
  const [notifSelectedKeyIds, setNotifSelectedKeyIds] = useState<string[]>([]);
  const [sendingNotif, setSendingNotif] = useState(false);
  const [notifError, setNotifError] = useState<string | null>(null);
  const [busyNotifId, setBusyNotifId] = useState<string | null>(null);

  // Cloud states
  const [adminCloud, setAdminCloud] = useState<CloudStatus | null>(null);
  const [schemaSql, setSchemaSql] = useState('');
  const [showSql, setShowSql] = useState(false);
  const [url, setUrl] = useState('');
  const [key, setKey] = useState('');
  const [pushLocal, setPushLocal] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);

  // Change password states
  const [currentPass, setCurrentPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [changingPass, setChangingPass] = useState(false);
  const [passMsg, setPassMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Master-only Backup & Restore states
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [restoreMsg, setRestoreMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const backupFileInputRef = React.useRef<HTMLInputElement | null>(null);

  const loadRoles = useCallback(async (forceRefresh = false) => {
    setLoadingRoles(true);
    setRoleError(null);
    try {
      const res = await adminFetchRolesApi(forceRefresh);
      setRolesList(res.roles || []);
    } catch (err) {
      setRoleError(err instanceof Error ? err.message : 'Không thể tải danh sách Role.');
    } finally {
      setLoadingRoles(false);
    }
  }, []);

  const loadVideos = useCallback(async (forceRefresh = false) => {
    setLoadingVideos(true);
    setVideoError(null);
    try {
      const res = await adminFetchVideosApi(forceRefresh);
      setVideosList(res.videos || []);
      setVideoBucketStatus(res.bucketStatus || null);
      setVideoRetentionDays(Number(res.retentionDays) || 0);
      setVideoQuotaBytes(Number(res.quotaBytes) || 1024 * 1024 * 1024);
      setVideoStats(
        res.stats || {
          totalCount: 0,
          totalBytes: 0,
          cloudCount: 0,
          localCount: 0,
          byRole: {},
        }
      );
      if (Array.isArray(res.roles) && res.roles.length > 0) {
        setRolesList((prev) => (prev.length > 0 ? prev : res.roles));
      }
    } catch (err) {
      setVideoError(err instanceof Error ? err.message : 'Không thể tải kho lưu trữ video.');
    } finally {
      setLoadingVideos(false);
    }
  }, []);

  const loadKeys = useCallback(async (forceRefresh = false) => {
    setLoadingKeys(true);
    setKeyError(null);
    try {
      const res = await adminFetchKeysApi(forceRefresh);
      setRequireKeyForUsers(res.requireKeyForUsers);
      setKeysList(res.keys || []);
      if (Array.isArray(res.roles) && res.roles.length > 0) {
        setRolesList((prev) => (prev.length > 0 ? prev : res.roles || []));
      }
      setKeyStats(
        res.stats || {
          total: 0,
          active: 0,
          online: 0,
          revokedOrExpired: 0,
          totalAiScans: 0,
          totalLogins: 0,
        }
      );
    } catch (err) {
      setKeyError(err instanceof Error ? err.message : 'Không thể tải danh sách Key.');
    } finally {
      setLoadingKeys(false);
    }
  }, []);

  const loadNotifications = useCallback(async (forceRefresh = false) => {
    setLoadingNotifs(true);
    setNotifError(null);
    try {
      const res = await adminFetchNotificationsApi(forceRefresh);
      setNotificationsList(res.notifications || []);
    } catch (err) {
      setNotifError(err instanceof Error ? err.message : 'Không thể tải danh sách thông báo.');
    } finally {
      setLoadingNotifs(false);
    }
  }, []);

  const loadAuditLogs = useCallback(async (forceRefresh = false) => {
    setLoadingAudit(true);
    setAuditError(null);
    try {
      const res = await adminFetchAuditLogsApi(forceRefresh);
      setAuditLogs(res.logs || []);
      setAuditStats(
        res.stats || {
          total: 0,
          alerts: 0,
          warnings: 0,
          dataChanges: 0,
          adminActions: 0,
        }
      );
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Không thể tải nhật ký hoạt động.');
    } finally {
      setLoadingAudit(false);
    }
  }, []);

  const loadDiscordBot = useCallback(async (forceRefresh = false) => {
    setBotLoading(true);
    setBotError(null);
    try {
      const res = await adminFetchDiscordBotApi(forceRefresh);
      setBotEnabled(res.config.enabled);
      setBotHasToken(res.config.hasToken);
      setBotTokenMasked(res.config.tokenMasked);
      setBotHasGeminiKey(res.config.hasBotGeminiKey);
      setBotGeminiKeyMasked(res.config.botGeminiKeyMasked);
      setBotHasEnvGeminiKey(res.config.hasEnvGeminiKey);
      setBotMode(res.config.mode);
      setBotManagerIdsText((res.config.managerDiscordIds || []).join(', '));
      setBotStatus(res.status);
      setBotLinkedChannels(res.linkedChannels || []);
    } catch (err) {
      setBotError(err instanceof Error ? err.message : 'Không thể tải cấu hình Bot Discord.');
    } finally {
      setBotLoading(false);
    }
  }, []);

  useEffect(() => {
    adminSessionApi()
      .then((res) => {
        if (res.authenticated) {
          const isMaster = res.authType !== 'key';
          setAuthenticated(true);
          setAuthType(isMaster ? 'master' : 'key');
          setAdminKeyLabel(res.keyInfo?.label || null);
          setAdminKeyId(res.keyInfo?.id || null);
          setAdminCloud(res.cloud || null);
          setSchemaSql(res.schemaSql || '');
          if (res.cloud?.url) setUrl(res.cloud.url);
          loadRoles(false);
          loadVideos(false);
          loadKeys(false);
          loadNotifications(false);
          if (isMaster) {
            loadAuditLogs(false);
            loadDiscordBot(false);
          }
          refresh();
        }
      })
      .catch(() => {})
      .finally(() => setCheckingSession(false));
  }, [loadRoles, loadVideos, loadKeys, loadNotifications, loadAuditLogs, loadDiscordBot, refresh]);

  // Auto-refresh master-only tracking / audit tabs every 15 seconds while viewing them
  useEffect(() => {
    if (!authenticated || authType !== 'master') return;
    if (activeTab === 'track-keys') {
      const timer = setInterval(() => loadKeys(false), 15000);
      return () => clearInterval(timer);
    }
    if (activeTab === 'audit-logs') {
      const timer = setInterval(() => loadAuditLogs(false), 15000);
      return () => clearInterval(timer);
    }
  }, [authenticated, authType, activeTab, loadKeys, loadAuditLogs]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoggingIn(true);
    try {
      const res = await adminLoginApi(passwordInput);
      setAdminCloud(res.cloud);
      setSchemaSql(res.schemaSql || '');
      if (res.cloud?.url) setUrl(res.cloud.url);
      setAuthType('master');
      setAdminKeyLabel(null);
      setAdminKeyId(null);
      setAuthenticated(true);
      setPasswordInput('');
      await Promise.all([
        loadRoles(true),
        loadVideos(true),
        loadKeys(true),
        loadNotifications(true),
        loadAuditLogs(true),
        loadDiscordBot(true),
        refresh(),
      ]);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Mật khẩu không đúng.');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await adminLogoutApi().catch(() => {});
    if (authType === 'key') {
      await accessKeyLogoutApi().catch(() => {});
    }
    setAuthenticated(false);
    setAuthType('master');
    setAdminKeyLabel(null);
    setAdminKeyId(null);
    setAdminCloud(null);
    setKey('');
    setKeysList([]);
    setRolesList([]);
    setVideosList([]);
    setPlayingVideo(null);
    setAuditLogs([]);
    setNotificationsList([]);
    setJustCreatedKey(null);
  };

  const handleClearAuditLogs = async () => {
    if (!window.confirm('Xóa toàn bộ nhật ký hoạt động cũ để bắt đầu ghi mới từ bây giờ?')) return;
    setClearingAudit(true);
    setAuditError(null);
    try {
      await adminClearAuditLogsApi();
      showToast('Đã làm sạch nhật ký hoạt động.');
      await loadAuditLogs(true);
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Không thể xóa nhật ký.');
    } finally {
      setClearingAudit(false);
    }
  };

  const handleRestoreAuditSnapshot = async (log: AuditLogItem) => {
    if (
      !window.confirm(
        `Khôi phục lại dữ liệu đã xóa từ sự kiện "${log.action}" về Role "${log.roleName || 'Mặc định'}"?`
      )
    ) {
      return;
    }
    setRestoringAuditId(log.id);
    setAuditError(null);
    try {
      const res = await adminRestoreAuditSnapshotApi(log.id);
      showToast(res.message || 'Đã khôi phục dữ liệu đã xóa thành công!');
      await Promise.all([loadAuditLogs(true), loadRoles(false), refresh()]);
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Không thể khôi phục dữ liệu.');
    } finally {
      setRestoringAuditId(null);
    }
  };

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((item) => {
      if (auditFilter === 'alerts' && item.severity !== 'alert') return false;
      if (auditFilter === 'warnings' && item.severity !== 'warning' && item.severity !== 'alert') {
        return false;
      }
      if (auditFilter === 'data' && item.category !== 'data') return false;
      if (auditFilter === 'duty' && item.category !== 'duty') return false;
      if (auditFilter === 'auth' && item.category !== 'auth' && item.category !== 'security') {
        return false;
      }
      if (auditFilter === 'admin' && item.category !== 'admin') return false;
      if (auditRoleFilter !== 'all' && (item.roleId || '') !== auditRoleFilter) return false;
      if (q) {
        const hay = `${item.action} ${item.details} ${item.actorName} ${item.actorKeyCode} ${item.roleName} ${item.ip} ${item.device}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [auditLogs, auditFilter, auditRoleFilter, auditSearch]);

  // ==================== ADMIN VIDEO VAULT HANDLERS ====================
  const handleManualVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setVideoError(null);
    setManualUploadingPct(2);
    try {
      const todayStr = new Date().toISOString().slice(0, 10);
      await archiveVideoApi({
        file,
        recordDate: todayStr,
        roleId: manualUploadRoleId || 'default',
        scanSummary: 'Tải lên trực tiếp bởi Admin',
        staffCount: 0,
        onProgress: (pct) => setManualUploadingPct(pct),
      });
      showToast(`Đã lưu video "${file.name}" vào kho lưu trữ!`);
      await loadVideos(true);
    } catch (err) {
      setVideoError(err instanceof Error ? err.message : 'Không thể tải video lên kho.');
    } finally {
      setManualUploadingPct(null);
      if (manualVideoInputRef.current) manualVideoInputRef.current.value = '';
    }
  };

  const handleMoveVideoRole = async (video: ArchivedVideoItem, nextRoleId: string) => {
    setBusyVideoId(video.id);
    setVideoError(null);
    try {
      await adminMoveVideoRoleApi(video.id, nextRoleId);
      showToast(`Đã chuyển video "${video.fileName}" sang Role mới!`);
      await loadVideos(false);
    } catch (err) {
      setVideoError(err instanceof Error ? err.message : 'Không thể chuyển Role cho video.');
    } finally {
      setBusyVideoId(null);
    }
  };

  const handleDeleteVideo = async (video: ArchivedVideoItem) => {
    if (!window.confirm(`Xóa vĩnh viễn video "${video.fileName}" khỏi kho lưu trữ?`)) return;
    setBusyVideoId(video.id);
    setVideoError(null);
    try {
      await adminDeleteVideoApi(video.id);
      if (playingVideo?.id === video.id) setPlayingVideo(null);
      showToast(`Đã xóa video "${video.fileName}" khỏi kho.`);
      await loadVideos(false);
    } catch (err) {
      setVideoError(err instanceof Error ? err.message : 'Không thể xóa video.');
    } finally {
      setBusyVideoId(null);
    }
  };

  const handleChangeVideoRetention = async (nextDays: number) => {
    setUpdatingRetention(true);
    setVideoError(null);
    try {
      const res = await adminUpdateVideoSettingsApi(nextDays);
      setVideoRetentionDays(res.retentionDays);
      showToast(
        res.retentionDays > 0
          ? `Đã bật tự động dọn video quá ${res.retentionDays} ngày${
              res.pruned?.removedCount ? ` (đã dọn ${res.pruned.removedCount} video)` : ''
            }.`
          : 'Đã tắt tự động dọn video (giữ vĩnh viễn).'
      );
      await loadVideos(false);
    } catch (err) {
      setVideoError(err instanceof Error ? err.message : 'Không thể lưu cấu hình dọn video.');
    } finally {
      setUpdatingRetention(false);
    }
  };

  const handlePruneExpiredVideos = async () => {
    const days = videoRetentionDays > 0 ? videoRetentionDays : 14;
    if (
      !window.confirm(
        `Dọn sạch tất cả video đã lưu quá ${days} ngày để giải phóng dung lượng Kho Video?`
      )
    ) {
      return;
    }
    setPruningVideos(true);
    setVideoError(null);
    try {
      const res = await adminPruneVideosApi(days);
      showToast(
        res.removedCount > 0
          ? `Đã dọn ${res.removedCount} video cũ, giải phóng ${(res.freedBytes / (1024 * 1024)).toFixed(1)} MB!`
          : `Không có video nào quá ${days} ngày cần dọn.`
      );
      await loadVideos(true);
    } catch (err) {
      setVideoError(err instanceof Error ? err.message : 'Không thể dọn video quá hạn.');
    } finally {
      setPruningVideos(false);
    }
  };

  const filteredVideos = useMemo(() => {
    const q = videoSearch.trim().toLowerCase();
    return videosList.filter((v) => {
      if (videoRoleFilter !== 'all' && v.roleId !== videoRoleFilter) return false;
      if (q) {
        const hay = `${v.fileName} ${v.uploadedBy} ${v.recordDate} ${v.roleName} ${v.scanSummary || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [videosList, videoRoleFilter, videoSearch]);

  // ==================== WORKSPACE ROLE HANDLERS ====================
  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    setRoleError(null);
    setCreatingRole(true);
    try {
      const res = await adminCreateRoleApi({
        name: newRoleName.trim(),
        description: newRoleDesc.trim(),
        color: newRoleColor,
        discordWebhookUrl: newRoleWebhook.trim(),
        discordTimeWebhookUrl: newRoleTimeWebhook.trim(),
        discordPointsWebhookUrl: newRolePointsWebhook.trim(),
        discordDutyChannelId: newRoleDutyChannelId.trim(),
        discordScanInputChannelId: newRoleScanInputChannelId.trim(),
        discordScanResultChannelId: newRoleScanResultChannelId.trim(),
        discordRankChannelId: newRoleRankChannelId.trim(),
        discordPointsChannelId: newRolePointsChannelId.trim(),
      });
      setNewRoleName('');
      setNewRoleDesc('');
      setNewRoleWebhook('');
      setNewRoleTimeWebhook('');
      setNewRolePointsWebhook('');
      setNewRoleDutyChannelId('');
      setNewRoleScanInputChannelId('');
      setNewRoleScanResultChannelId('');
      setNewRoleRankChannelId('');
      setNewRolePointsChannelId('');
      showToast(`Đã tạo Role "${res.role.name}" thành công!`);
      await Promise.all([
        loadRoles(false),
        authType === 'master' ? loadDiscordBot(false) : Promise.resolve(),
        refresh(),
      ]);
    } catch (err) {
      setRoleError(err instanceof Error ? err.message : 'Không thể tạo Role mới.');
    } finally {
      setCreatingRole(false);
    }
  };

  const handleStartEditRole = (role: WorkspaceRoleItem) => {
    setEditingRoleId(role.id);
    setEditRoleName(role.name);
    setEditRoleDesc(role.description || '');
    setEditRoleColor(role.color || 'blue');
    setEditRoleWebhook(role.discordWebhookUrl || '');
    setEditRoleTimeWebhook(role.discordTimeWebhookUrl || '');
    setEditRolePointsWebhook(role.discordPointsWebhookUrl || '');
    setEditRoleDutyChannelId(role.discordDutyChannelId || '');
    setEditRoleScanInputChannelId(role.discordScanInputChannelId || '');
    setEditRoleScanResultChannelId(role.discordScanResultChannelId || '');
    setEditRoleRankChannelId(role.discordRankChannelId || '');
    setEditRolePointsChannelId(role.discordPointsChannelId || '');
    setRoleError(null);
  };

  const handleSaveEditRole = async (roleId: string) => {
    setBusyRoleId(roleId);
    setRoleError(null);
    try {
      await adminUpdateRoleApi(roleId, {
        name: editRoleName.trim(),
        description: editRoleDesc.trim(),
        color: editRoleColor,
        discordWebhookUrl: editRoleWebhook.trim(),
        discordTimeWebhookUrl: editRoleTimeWebhook.trim(),
        discordPointsWebhookUrl: editRolePointsWebhook.trim(),
        discordDutyChannelId: editRoleDutyChannelId.trim(),
        discordScanInputChannelId: editRoleScanInputChannelId.trim(),
        discordScanResultChannelId: editRoleScanResultChannelId.trim(),
        discordRankChannelId: editRoleRankChannelId.trim(),
        discordPointsChannelId: editRolePointsChannelId.trim(),
      });
      setEditingRoleId(null);
      showToast('Đã cập nhật thông tin Role!');
      await Promise.all([
        loadRoles(false),
        loadKeys(false),
        authType === 'master' ? loadDiscordBot(false) : Promise.resolve(),
        refresh(),
      ]);
    } catch (err) {
      setRoleError(err instanceof Error ? err.message : 'Không thể cập nhật Role.');
    } finally {
      setBusyRoleId(null);
    }
  };

  const handleSaveDiscordBot = async (e: React.FormEvent) => {
    e.preventDefault();
    setBotSaving(true);
    setBotError(null);
    try {
      const res = await adminSaveDiscordBotApi({
        enabled: botEnabled,
        botToken: botTokenInput.trim() || undefined,
        geminiApiKey: botGeminiKeyInput.trim() || undefined,
        mode: botMode,
        managerDiscordIds: botManagerIdsText,
      });
      setBotEnabled(res.config.enabled);
      setBotHasToken(res.config.hasToken);
      setBotTokenMasked(res.config.tokenMasked);
      setBotTokenInput('');
      setBotHasGeminiKey(res.config.hasBotGeminiKey);
      setBotGeminiKeyMasked(res.config.botGeminiKeyMasked);
      setBotGeminiKeyInput('');
      setBotMode(res.config.mode);
      setBotManagerIdsText((res.config.managerDiscordIds || []).join(', '));
      setBotStatus(res.status);
      setBotLinkedChannels(res.linkedChannels || []);
      if (res.status.status === 'online') {
        showToast(`Bot Discord AI đã kết nối Online (${res.status.botTag})!`);
      } else if (res.status.status === 'error') {
        setBotError(res.status.lastError || 'Không thể kết nối Bot Discord.');
      } else {
        showToast('Đã lưu cấu hình Bot Discord AI!');
      }
    } catch (err) {
      setBotError(err instanceof Error ? err.message : 'Không thể lưu cấu hình Bot Discord.');
    } finally {
      setBotSaving(false);
    }
  };

  const handleClearDiscordBotToken = async () => {
    if (!window.confirm('Ngắt kết nối và xóa Discord Bot Token hiện tại khỏi hệ thống?')) return;
    setBotSaving(true);
    setBotError(null);
    try {
      const res = await adminSaveDiscordBotApi({ clearToken: true, enabled: false });
      setBotEnabled(false);
      setBotHasToken(false);
      setBotTokenMasked('');
      setBotTokenInput('');
      setBotStatus(res.status);
      showToast('Đã ngắt kết nối và xóa Discord Bot Token.');
    } catch (err) {
      setBotError(err instanceof Error ? err.message : 'Không thể xóa Bot Token.');
    } finally {
      setBotSaving(false);
    }
  };

  const handleReconnectDiscordBot = async () => {
    setBotReconnecting(true);
    setBotError(null);
    try {
      const res = await adminReconnectDiscordBotApi();
      setBotStatus(res.status);
      if (res.status.status === 'online') {
        showToast(`Đã kết nối lại Bot (${res.status.botTag})!`);
      } else if (res.status.lastError) {
        setBotError(res.status.lastError);
      }
    } catch (err) {
      setBotError(err instanceof Error ? err.message : 'Không thể kết nối lại Bot.');
    } finally {
      setBotReconnecting(false);
    }
  };

  const handleTestDiscordBotParse = async () => {
    if (!botTestMsg.trim()) return;
    setBotTestBusy(true);
    setBotTestResult(null);
    try {
      const res = await adminTestDiscordBotParseApi({
        message: botTestMsg.trim(),
        roleId: botTestRoleId,
      });
      setBotTestResult(res.parsed);
    } catch (err) {
      setBotError(err instanceof Error ? err.message : 'Không thể chạy thử phân tích.');
    } finally {
      setBotTestBusy(false);
    }
  };

  const handleDeleteRole = async (role: WorkspaceRoleItem) => {
    if (role.isDefault) return;
    const memberNotice =
      (role.keyCount || 0) > 0
        ? ` Hiện có ${role.keyCount} Key thuộc Role này sẽ tự động chuyển về Role "Mặc định".`
        : '';
    if (
      !window.confirm(
        `Xóa vĩnh viễn Role "${role.name}" cùng toàn bộ dữ liệu hiệu suất/lịch sử riêng của Role này?${memberNotice}`
      )
    ) {
      return;
    }
    setBusyRoleId(role.id);
    setRoleError(null);
    try {
      await adminDeleteRoleApi(role.id);
      if (newKeyWorkspaceRoleId === role.id) {
        setNewKeyWorkspaceRoleId('default');
      }
      if (activeRole?.id === role.id) {
        await switchActiveRole('default');
      }
      showToast(`Đã xóa Role "${role.name}".`);
      await Promise.all([loadRoles(false), loadKeys(false), refresh()]);
    } catch (err) {
      setRoleError(err instanceof Error ? err.message : 'Không thể xóa Role.');
    } finally {
      setBusyRoleId(null);
    }
  };

  const handleInspectRoleData = async (role: WorkspaceRoleItem) => {
    await switchActiveRole(role.id);
    navigate('/');
  };

  const handleChangeKeyWorkspaceRole = async (item: AccessKeyItem, nextRoleId: string) => {
    setBusyKeyId(item.id);
    setKeyError(null);
    try {
      const res = await adminUpdateKeyApi(item.id, { workspaceRoleId: nextRoleId });
      showToast(
        `Đã chuyển "${item.label}" sang Role: ${res.key.workspaceRole?.name || nextRoleId}!`
      );
      await Promise.all([loadKeys(false), loadRoles(false)]);
    } catch (err) {
      setKeyError(err instanceof Error ? err.message : 'Không thể đổi Role cho Key.');
    } finally {
      setBusyKeyId(null);
    }
  };

  const handleChangeKeyEffect = async (item: AccessKeyItem, nextEffect: KeyVisualEffect) => {
    setBusyKeyId(item.id);
    setKeyError(null);
    try {
      await adminUpdateKeyApi(item.id, { effect: nextEffect });
      const fx = getKeyEffectTheme(nextEffect);
      showToast(`Đã gắn hiệu ứng "${fx.shortLabel}" cho Key "${item.label}"!`);
      await loadKeys(false);
    } catch (err) {
      setKeyError(err instanceof Error ? err.message : 'Không thể đổi hiệu ứng cho Key.');
    } finally {
      setBusyKeyId(null);
    }
  };

  const handleChangeKeyWallpaper = async (item: AccessKeyItem, nextWallpaper: KeyWallpaperId) => {
    if (authType !== 'master') return;
    setBusyKeyId(item.id);
    setKeyError(null);
    try {
      await adminUpdateKeyApi(item.id, { wallpaper: nextWallpaper });
      const wp = getKeyWallpaperTheme(nextWallpaper);
      showToast(
        nextWallpaper === 'none'
          ? `Đã gỡ hình nền 3D khỏi Key "${item.label}".`
          : `Đã cấp hình nền 3D "${wp.shortLabel}" cho Key "${item.label}"!`
      );
      await loadKeys(false);
    } catch (err) {
      setKeyError(err instanceof Error ? err.message : 'Không thể cấp hình nền 3D cho Key.');
    } finally {
      setBusyKeyId(null);
    }
  };

  // ==================== NOTIFICATION HANDLERS ====================
  const handleToggleNotifTargetKey = (id: string) => {
    setNotifSelectedKeyIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSendNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotifError(null);
    if (notifTargetType === 'keys' && notifSelectedKeyIds.length === 0) {
      setNotifError('Vui lòng chọn ít nhất 1 người dùng (Key) nhận thông báo.');
      return;
    }
    setSendingNotif(true);
    try {
      await adminSendNotificationApi({
        title: notifTitle.trim(),
        message: notifMessage.trim(),
        priority: notifPriority,
        targetType: notifTargetType,
        targetKeyIds: notifTargetType === 'keys' ? notifSelectedKeyIds : [],
      });
      setNotifTitle('');
      setNotifMessage('');
      setNotifPriority('normal');
      setNotifSelectedKeyIds([]);
      showToast('Đã gửi thông báo vào hộp thư người dùng thành công!');
      await loadNotifications(false);
    } catch (err) {
      setNotifError(err instanceof Error ? err.message : 'Không thể gửi thông báo.');
    } finally {
      setSendingNotif(false);
    }
  };

  const handleDeleteNotification = async (item: AdminNotificationItem) => {
    if (!window.confirm(`Thu hồi và xóa thông báo "${item.title}" khỏi hộp thư người dùng?`)) return;
    setBusyNotifId(item.id);
    try {
      await adminDeleteNotificationApi(item.id);
      showToast('Đã thu hồi thông báo khỏi hộp thư người dùng.');
      await loadNotifications(false);
    } catch (err) {
      setNotifError(err instanceof Error ? err.message : 'Không thể xóa thông báo.');
    } finally {
      setBusyNotifId(null);
    }
  };

  // ==================== ACCESS KEY HANDLERS ====================
  const handleToggleRequireKey = async () => {
    setTogglingGate(true);
    setKeyError(null);
    try {
      const next = !requireKeyForUsers;
      const res = await adminUpdateKeySettingsApi(next);
      setRequireKeyForUsers(res.requireKeyForUsers);
      showToast(
        res.requireKeyForUsers
          ? 'Đã BẬT yêu cầu nhập Key đối với người dùng thường.'
          : 'Đã TẮT yêu cầu Key (mở truy cập tự do cho người dùng).'
      );
    } catch (err) {
      setKeyError(err instanceof Error ? err.message : 'Không thể thay đổi chế độ khóa Key.');
    } finally {
      setTogglingGate(false);
    }
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setKeyError(null);
    setCreatingKey(true);
    try {
      const res = await adminCreateKeyApi({
        label: newKeyLabel.trim(),
        role: newKeyRole,
        effect: newKeyEffect,
        ...(authType === 'master' ? { wallpaper: newKeyWallpaper } : {}),
        workspaceRoleId: newKeyWorkspaceRoleId || 'default',
        customCode: newKeyCustomCode.trim() || undefined,
        expiresAt: newKeyExpiresDate.trim() || undefined,
        maxDevices: newKeyMaxDevices,
      });
      setJustCreatedKey(res.key);
      setNewKeyLabel('');
      setNewKeyRole('user');
      setNewKeyEffect('none');
      setNewKeyWallpaper('none');
      setNewKeyCustomCode('');
      showToast(`Đã tạo Key "${res.key.code}" cho ${res.key.label}!`);
      await Promise.all([loadKeys(false), loadRoles(false)]);
    } catch (err) {
      setKeyError(err instanceof Error ? err.message : 'Không thể tạo Key mới.');
    } finally {
      setCreatingKey(false);
    }
  };

  const handleCopyCode = (code: string, withInviteText = false) => {
    const text = withInviteText
      ? `Mã Key truy cập hệ thống EMS AI của bạn: ${code}`
      : code;
    navigator.clipboard.writeText(text);
    showToast(withInviteText ? 'Đã sao chép tin nhắn gửi Key!' : `Đã sao chép mã Key ${code}!`);
  };

  const handleToggleKeyRole = async (item: AccessKeyItem) => {
    const nextRole = item.role === 'admin' ? 'user' : 'admin';
    const confirmMsg =
      nextRole === 'admin'
        ? `Đưa "${item.label}" (${item.code}) lên quyền Admin? Người dùng Key này sẽ thấy nút "Chuyển sang Admin" và có quyền vào trang /admin.`
        : `Hạ "${item.label}" (${item.code}) xuống làm Người dùng thường? Quyền vào trang /admin của Key này sẽ bị gỡ ngay lập tức.`;
    if (!window.confirm(confirmMsg)) return;

    setBusyKeyId(item.id);
    setKeyError(null);
    try {
      await adminUpdateKeyApi(item.id, { role: nextRole });
      showToast(
        nextRole === 'admin'
          ? `Đã đưa "${item.label}" lên quyền Admin!`
          : `Đã hạ "${item.label}" xuống làm Người dùng thường.`
      );
      if (authType === 'key' && adminKeyId === item.id && nextRole === 'user') {
        setAuthenticated(false);
        return;
      }
      await loadKeys(false);
    } catch (err) {
      setKeyError(err instanceof Error ? err.message : 'Không thể thay đổi vai trò của Key.');
    } finally {
      setBusyKeyId(null);
    }
  };

  const handleToggleKeyStatus = async (item: AccessKeyItem) => {
    setBusyKeyId(item.id);
    setKeyError(null);
    try {
      const nextStatus = item.status === 'active' ? 'revoked' : 'active';
      await adminUpdateKeyApi(item.id, { status: nextStatus });
      showToast(
        nextStatus === 'revoked'
          ? `Đã khóa Key "${item.label}" (${item.code}).`
          : `Đã mở khóa lại Key "${item.label}" (${item.code}).`
      );
      await loadKeys(false);
    } catch (err) {
      setKeyError(err instanceof Error ? err.message : 'Không thể cập nhật trạng thái Key.');
    } finally {
      setBusyKeyId(null);
    }
  };

  const handleResetKeyDevices = async (item: AccessKeyItem) => {
    if (
      !window.confirm(
        `Đặt lại danh sách thiết bị đã đăng nhập của Key "${item.label}"? Thiết bị cũ có thể phải nhập lại hoặc thiết bị mới sẽ được đăng nhập.`
      )
    ) {
      return;
    }
    setBusyKeyId(item.id);
    setKeyError(null);
    try {
      await adminUpdateKeyApi(item.id, { resetDevices: true });
      showToast(`Đã đặt lại danh sách thiết bị cho Key ${item.code}.`);
      await loadKeys(false);
    } catch (err) {
      setKeyError(err instanceof Error ? err.message : 'Không thể reset thiết bị.');
    } finally {
      setBusyKeyId(null);
    }
  };

  const handleDeleteKey = async (item: AccessKeyItem) => {
    if (
      !window.confirm(
        `Xóa vĩnh viễn Key "${item.label}" (${item.code})? Người đang dùng Key này sẽ bị ngắt quyền truy cập ngay lập tức.`
      )
    ) {
      return;
    }
    setBusyKeyId(item.id);
    setKeyError(null);
    try {
      await adminDeleteKeyApi(item.id);
      if (justCreatedKey?.id === item.id) setJustCreatedKey(null);
      showToast(`Đã xóa Key ${item.code}.`);
      await loadKeys(false);
    } catch (err) {
      setKeyError(err instanceof Error ? err.message : 'Không thể xóa Key.');
    } finally {
      setBusyKeyId(null);
    }
  };

  const filteredTrackedKeys = useMemo(() => {
    const q = trackSearch.trim().toLowerCase();
    return keysList.filter((k) => {
      if (trackFilter === 'online' && !k.isOnline) return false;
      if (trackFilter === 'active' && k.effectiveStatus !== 'active') return false;
      if (trackFilter === 'blocked' && k.effectiveStatus === 'active') return false;
      if (trackRoleFilter !== 'all' && (k.workspaceRoleId || 'default') !== trackRoleFilter) {
        return false;
      }
      if (q) {
        const hay = `${k.label} ${k.code} ${k.lastIp} ${k.lastActivePath} ${k.workspaceRole?.name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [keysList, trackFilter, trackRoleFilter, trackSearch]);

  // ==================== CLOUD & SECURITY HANDLERS ====================
  const handleCopySql = () => {
    if (!schemaSql) return;
    navigator.clipboard.writeText(schemaSql);
    showToast('Đã sao chép mã SQL tạo bảng + Policy!');
  };

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setCloudError(null);
    setConnecting(true);
    try {
      let cleanUrl = url.trim();
      try {
        cleanUrl = new URL(cleanUrl).origin;
      } catch {
        cleanUrl = cleanUrl.replace(/\/rest\/v1\/?.*$/i, '').replace(/\/+$/, '');
      }
      setUrl(cleanUrl);
      const res = await connectCloudApi({
        url: cleanUrl,
        key,
        pushLocal,
      });
      setAdminCloud(res.cloud);
      setDbDirect(res.db);
      setKey('');
      showToast('Đã kết nối và đồng bộ Supabase Cloud thành công!');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể kết nối Supabase.';
      setCloudError(msg);
      if (msg.includes('SQL') || msg.includes('row-level security')) {
        setShowSql(true);
      }
    } finally {
      setConnecting(false);
    }
  };

  const handlePushNow = async () => {
    setCloudError(null);
    setSyncing(true);
    try {
      const res = await pushLocalToCloudApi();
      setAdminCloud(res.cloud);
      setDbDirect(res.db);
      showToast(
        `Đã đẩy lên Cloud: ${res.pushed.pushedDays} ngày, ${res.pushed.pushedScans} lịch sử, ${res.pushed.pushedExcelNames} tên Excel!`
      );
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : 'Lỗi đồng bộ.');
    } finally {
      setSyncing(false);
    }
  };

  const handleDisconnect = async () => {
    if (!window.confirm('Ngắt kết nối đám mây Supabase và quay về lưu cục bộ?')) return;
    const res = await disconnectCloudApi();
    setAdminCloud(res.cloud);
    await refresh();
    showToast('Đã ngắt kết nối Supabase.');
  };

  const handleResetAllData = async () => {
    if (
      !window.confirm(
        'CẢNH BÁO: Thao tác này sẽ xóa trắng toàn bộ dữ liệu hiệu suất các ngày và lịch sử (cả trên Supabase lẫn máy, chỉ giữ lại danh sách Excel). Bạn chắc chắn muốn xóa?'
      )
    ) {
      return;
    }
    setClearing(true);
    try {
      const updated = await resetSampleApi();
      setDbDirect(updated);
      showToast('Đã xóa trắng toàn bộ dữ liệu các ngày & lịch sử (giữ nguyên danh sách Excel).');
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : 'Không thể xóa dữ liệu.');
    } finally {
      setClearing(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPassMsg(null);
    if (newPass.trim().length < 4) {
      setPassMsg({ ok: false, text: 'Mật khẩu mới phải dài ít nhất 4 ký tự.' });
      return;
    }
    if (newPass.trim() !== confirmPass.trim()) {
      setPassMsg({ ok: false, text: 'Nhập lại mật khẩu mới không khớp.' });
      return;
    }
    setChangingPass(true);
    try {
      await adminChangePasswordApi(currentPass.trim(), newPass.trim());
      setCurrentPass('');
      setNewPass('');
      setConfirmPass('');
      setPassMsg({
        ok: true,
        text: 'Đã đổi mật khẩu Admin thành công! Lần đăng nhập sau dùng mật khẩu mới.',
      });
      showToast('Đã đổi mật khẩu Admin thành công!');
    } catch (err) {
      setPassMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Không thể đổi mật khẩu.',
      });
    } finally {
      setChangingPass(false);
    }
  };

  const handleRestoreBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (
      !window.confirm(
        `Khôi phục toàn bộ hệ thống từ file "${file.name}"? Dữ liệu Role, Key, Lịch sử và Lịch trực hiện tại sẽ được thay thế bằng bản sao lưu này.`
      )
    ) {
      if (backupFileInputRef.current) backupFileInputRef.current.value = '';
      return;
    }
    setRestoringBackup(true);
    setRestoreMsg(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await adminRestoreBackupApi(parsed);
      setRestoreMsg({
        ok: true,
        text: `Đã khôi phục thành công ${res.restoredRoles} Role từ bản sao lưu "${file.name}"!`,
      });
      showToast(`Đã khôi phục toàn hệ thống (${res.restoredRoles} Role)!`);
      await Promise.all([loadRoles(true), loadKeys(true), loadNotifications(true), refresh()]);
    } catch (err) {
      setRestoreMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'File sao lưu không hợp lệ.',
      });
    } finally {
      setRestoringBackup(false);
      if (backupFileInputRef.current) backupFileInputRef.current.value = '';
    }
  };

  if (checkingSession) {
    return (
      <div className="min-h-screen bg-[#070E1C] flex items-center justify-center p-4">
        <div className="inline-flex items-center gap-2.5 text-sm font-semibold text-slate-300">
          <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
          Đang kiểm tra phiên quản trị...
        </div>
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-[#070E1C] via-[#0B1528] to-[#112242] flex items-center justify-center p-4">
        <div className="w-full max-w-md space-y-4">
          <div className="rounded-3xl bg-white border border-[#DCE6F5] shadow-2xl overflow-hidden">
            <div className="px-6 py-5 bg-[#0B1528] text-white flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-amber-500/20 border border-amber-400/30 flex items-center justify-center text-amber-400">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold">Đăng nhập Quản trị (Admin)</h2>
                <p className="text-xs text-slate-300">
                  Xác thực bảo mật phía máy chủ — Vui lòng đăng nhập để mở bảng quản trị
                </p>
              </div>
            </div>

            <form onSubmit={handleLogin} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#334155] mb-1.5">
                  Mật khẩu quản trị
                </label>
                <input
                  type="password"
                  required
                  autoFocus
                  autoComplete="current-password"
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="Nhập mật khẩu quản trị..."
                  className="w-full px-4 py-2.5 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#2563EB] outline-none text-sm"
                />
              </div>

              {loginError && (
                <div className="flex items-center gap-2 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-bold text-rose-700">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{loginError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loggingIn}
                className="w-full py-2.5 rounded-xl bg-[#0B1528] hover:bg-[#162747] disabled:opacity-60 text-white text-sm font-bold shadow-sm transition cursor-pointer"
              >
                {loggingIn ? 'Đang xác thực...' : 'Đăng nhập Quản trị'}
              </button>
            </form>
          </div>

          <div className="text-center">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-white transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Quay lại trang chính
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const isConnected = Boolean(adminCloud?.connected);
  const previewRoleObj =
    rolesList.find((r) => r.id === newKeyWorkspaceRoleId) || activeRole || rolesList[0] || null;

  return (
    <div
      className={`min-h-screen p-4 sm:p-6 lg:p-8 relative ${
        previewWallpaper ? 'ems-wallpaper-active' : 'bg-[#EEF3FA]'
      }`}
    >
      {authType === 'master' && previewWallpaper && (
        <>
          <KeyWallpaperLayer wallpaper={previewWallpaper} />
          <div className="fixed bottom-5 right-5 z-[75] flex items-center gap-2.5 px-4 py-2.5 rounded-2xl bg-[#0B1528]/95 text-white border border-sky-400/35 shadow-2xl text-xs font-bold backdrop-blur-md">
            <ImageIcon className="w-4 h-4 text-sky-400 shrink-0" />
            <span>
              Đang xem thử Hình nền 3D:{' '}
              <strong className="text-sky-300">
                {getKeyWallpaperTheme(previewWallpaper).shortLabel}
              </strong>
            </span>
            <button
              type="button"
              onClick={() => setPreviewWallpaper(null)}
              className="ml-1 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-extrabold cursor-pointer"
            >
              Tắt xem thử
            </button>
          </div>
        </>
      )}
      {previewEffect && (
        <>
          <KeyEffectOverlay
            effect={previewEffect}
            roleColor={previewRoleObj?.color || 'blue'}
            showRoleFrame
          />
          <div className="fixed bottom-5 left-5 z-[70] flex items-center gap-2.5 px-4 py-2.5 rounded-2xl bg-[#0B1528]/95 text-white border border-white/15 shadow-2xl text-xs font-bold">
            <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              Đang xem thử 3D: <strong>{getKeyEffectTheme(previewEffect).shortLabel}</strong> • Khung Role:{' '}
              <strong>{previewRoleObj?.name || 'Mặc định'}</strong>
            </span>
            <button
              type="button"
              onClick={() => setPreviewEffect(null)}
              className="ml-1 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-extrabold cursor-pointer"
            >
              Tắt xem thử
            </button>
          </div>
        </>
      )}
      <div className="relative z-10 max-w-6xl mx-auto space-y-6">
        {/* Admin Banner */}
        <section className="rounded-3xl bg-[#0B1528] text-white p-6 flex flex-wrap items-center justify-between gap-4 shadow-md">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center text-emerald-400">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-extrabold">Bảng điều khiển Quản trị viên (/admin)</h2>
                {authType === 'key' && adminKeyLabel && (
                  <span className="px-2.5 py-0.5 rounded-full bg-violet-500/25 border border-violet-400/40 text-violet-200 text-[11px] font-bold">
                    Key Admin: {adminKeyLabel}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-300">
                Tạo &amp; cấp Key truy cập, phân quyền Admin/Người dùng, theo dõi hoạt động trực tiếp, quản lý Supabase &amp; bảo mật
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Về trang chính
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/30 text-rose-200 text-xs font-bold transition cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" /> Khóa &amp; Đăng xuất
            </button>
          </div>
        </section>

        {/* Admin Navigation Tabs */}
        <nav className="flex flex-wrap items-center gap-2 bg-white border border-[#DCE6F5] rounded-2xl p-2 shadow-xs">
          <button
            type="button"
            onClick={() => {
              setActiveTab('roles');
              loadRoles(false);
            }}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
              activeTab === 'roles'
                ? 'bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] text-white shadow-sm'
                : 'text-[#475569] hover:bg-[#F1F5FD] hover:text-[#0F1B33]'
            }`}
          >
            <Layers className="w-4 h-4" />
            Quản lý Role
            <span
              className={`px-1.5 py-0.5 rounded-md text-[11px] tabular-nums ${
                activeTab === 'roles' ? 'bg-white/20 text-white' : 'bg-[#E8F0FD] text-[#1D4ED8]'
              }`}
            >
              {rolesList.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('videos');
              loadVideos(true);
            }}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
              activeTab === 'videos'
                ? 'bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] text-white shadow-sm'
                : 'text-[#475569] hover:bg-[#F1F5FD] hover:text-[#0F1B33]'
            }`}
          >
            <Film className="w-4 h-4" />
            Kho Video
            <span
              className={`px-1.5 py-0.5 rounded-md text-[11px] tabular-nums ${
                activeTab === 'videos' ? 'bg-white/20 text-white' : 'bg-sky-50 text-sky-700'
              }`}
            >
              {videoStats.totalCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('create-keys')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
              activeTab === 'create-keys'
                ? 'bg-[#2563EB] text-white shadow-sm'
                : 'text-[#475569] hover:bg-[#F1F5FD] hover:text-[#0F1B33]'
            }`}
          >
            <KeyRound className="w-4 h-4" />
            Tạo &amp; Cấp Key
            <span
              className={`px-1.5 py-0.5 rounded-md text-[11px] tabular-nums ${
                activeTab === 'create-keys' ? 'bg-white/20 text-white' : 'bg-[#E8F0FD] text-[#1D4ED8]'
              }`}
            >
              {keyStats.total}
            </span>
          </button>

          {authType === 'master' && (
            <button
              type="button"
              onClick={() => {
                setActiveTab('wallpapers');
                loadKeys(false);
              }}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
                activeTab === 'wallpapers'
                  ? 'bg-gradient-to-r from-[#0EA5E9] via-[#2563EB] to-[#6366F1] text-white shadow-sm'
                  : 'text-[#475569] hover:bg-[#F1F5FD] hover:text-[#0F1B33]'
              }`}
            >
              <ImageIcon className="w-4 h-4" />
              Hình nền 3D
              <span
                className={`px-1.5 py-0.5 rounded-md text-[11px] tabular-nums ${
                  activeTab === 'wallpapers' ? 'bg-white/20 text-white' : 'bg-indigo-50 text-indigo-700'
                }`}
              >
                {KEY_WALLPAPER_LIST.length - 1}
              </span>
            </button>
          )}

          {authType === 'master' && (
            <button
              type="button"
              onClick={() => {
                setActiveTab('track-keys');
                loadKeys(false);
              }}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
                activeTab === 'track-keys'
                  ? 'bg-[#0B1528] text-white shadow-sm'
                  : 'text-[#475569] hover:bg-[#F1F5FD] hover:text-[#0F1B33]'
              }`}
            >
              <Activity className="w-4 h-4" />
              Theo dõi Key
              {keyStats.online > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-emerald-500 text-white font-extrabold">
                  <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                  {keyStats.online} online
                </span>
              )}
            </button>
          )}

          {authType === 'master' && (
            <button
              type="button"
              onClick={() => {
                setActiveTab('audit-logs');
                loadAuditLogs(true);
              }}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
                activeTab === 'audit-logs'
                  ? 'bg-rose-600 text-white shadow-sm'
                  : 'text-[#475569] hover:bg-[#F1F5FD] hover:text-[#0F1B33]'
              }`}
            >
              <ScrollText className="w-4 h-4" />
              Nhật ký &amp; Chống phá
              {auditStats.alerts > 0 ? (
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-extrabold tabular-nums ${
                    activeTab === 'audit-logs'
                      ? 'bg-white/25 text-white'
                      : 'bg-rose-600 text-white animate-pulse'
                  }`}
                >
                  {auditStats.alerts} cảnh báo
                </span>
              ) : (
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[11px] tabular-nums ${
                    activeTab === 'audit-logs'
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {auditStats.total}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setActiveTab('notifications');
              loadNotifications(true);
            }}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
              activeTab === 'notifications'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-[#475569] hover:bg-[#F1F5FD] hover:text-[#0F1B33]'
            }`}
          >
            <Bell className="w-4 h-4" />
            Thông báo
            <span
              className={`px-1.5 py-0.5 rounded-md text-[11px] tabular-nums ${
                activeTab === 'notifications'
                  ? 'bg-white/20 text-white'
                  : 'bg-indigo-50 text-indigo-700'
              }`}
            >
              {notificationsList.length}
            </span>
          </button>

          {authType === 'master' && (
            <button
              type="button"
              onClick={() => {
                setActiveTab('discord-bot');
                loadDiscordBot(false);
              }}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
                activeTab === 'discord-bot'
                  ? 'bg-[#5865F2] text-white shadow-sm'
                  : 'text-[#475569] hover:bg-[#F1F5FD] hover:text-[#0F1B33]'
              }`}
            >
              <Bot className="w-4 h-4" />
              Bot Discord AI
              {botStatus.status === 'online' && (
                <span
                  className={`w-2 h-2 rounded-full animate-pulse ${
                    activeTab === 'discord-bot' ? 'bg-emerald-300' : 'bg-emerald-500'
                  }`}
                />
              )}
            </button>
          )}

          {authType === 'master' && (
            <button
              type="button"
              onClick={() => setActiveTab('cloud')}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
                activeTab === 'cloud'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-[#475569] hover:bg-[#F1F5FD] hover:text-[#0F1B33]'
              }`}
            >
              <Cloud className="w-4 h-4" />
              Đám mây Supabase
              {isConnected && (
                <span
                  className={`w-2 h-2 rounded-full ${
                    activeTab === 'cloud' ? 'bg-emerald-200' : 'bg-emerald-500'
                  }`}
                />
              )}
            </button>
          )}

          {authType === 'master' && (
            <button
              type="button"
              onClick={() => setActiveTab('security')}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
                activeTab === 'security'
                  ? 'bg-[#0B1528] text-white shadow-sm'
                  : 'text-[#475569] hover:bg-[#F1F5FD] hover:text-[#0F1B33]'
              }`}
            >
              <Lock className="w-4 h-4" />
              Bảo mật &amp; Dữ liệu
            </button>
          )}
        </nav>

        {/* ==================== TAB 0: QUẢN LÝ ROLE (NHÓM DỮ LIỆU RIÊNG BIỆT) ==================== */}
        {activeTab === 'roles' && (
          <div className="space-y-6">
            {/* Clean Info Banner */}
            <section className="rounded-3xl bg-white border border-[#DCE6F5] p-5 flex flex-wrap items-center justify-between gap-4 shadow-xs">
              <div className="flex items-start gap-3.5 max-w-3xl">
                <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#2563EB] to-[#0EA5E9] text-white flex items-center justify-center shrink-0 shadow-sm">
                  <Layers className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-[#0F1B33]">
                    Phân tách không gian dữ liệu theo Role (Nhóm dùng chung)
                  </h3>
                  <p className="text-xs text-[#475569] mt-1 leading-relaxed">
                    Những người giữ <strong>cùng 1 Role</strong> sẽ thấy và dùng chung toàn bộ <strong>Hiệu suất, Ca cứu, Băng gạc, Lịch sử ngày, Danh sách Excel &amp; Lịch trực</strong> của Role đó. Người giữ <strong>Role khác</strong> sẽ hoàn toàn không thấy dữ liệu của Role này.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={loadingRoles}
                onClick={() => loadRoles(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F1F5FD] hover:bg-[#E2EBFA] text-xs font-bold text-[#1D4ED8] cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingRoles ? 'animate-spin' : ''}`} />
                Làm mới
              </button>
            </section>

            {/* 2-Column Clean Layout: Create Role Form + Role Cards */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left: Create Role Form (4 cols) */}
              <section className="lg:col-span-4 rounded-3xl bg-white border border-[#DCE6F5] shadow-xs p-6 space-y-5">
                <div className="flex items-center gap-3 pb-3.5 border-b border-[#EAF0FA]">
                  <div className="w-9 h-9 rounded-xl bg-[#2563EB] text-white flex items-center justify-center shrink-0">
                    <PlusCircle className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-[#0F1B33]">Tạo Role riêng mới</h3>
                    <p className="text-[11px] text-[#64748B]">Tạo nhóm độc lập rồi gắn Key vào dùng chung</p>
                  </div>
                </div>

                <form onSubmit={handleCreateRole} className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-[#1E293B] mb-1.5">
                      Tên Role (Nhóm) *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={60}
                      value={newRoleName}
                      onChange={(e) => setNewRoleName(e.target.value)}
                      placeholder="VD: Đội 1, Ca Tối, Bệnh viện A..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#2563EB] outline-none text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#1E293B] mb-1.5">
                      Mô tả ngắn (tùy chọn)
                    </label>
                    <input
                      type="text"
                      maxLength={200}
                      value={newRoleDesc}
                      onChange={(e) => setNewRoleDesc(e.target.value)}
                      placeholder="VD: Dùng chung lịch sử ca trực cho tổ 1..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#2563EB] outline-none text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#1E293B] mb-1.5">
                      Discord Webhook — Kênh Lịch trực (Bệnh viện / Bar / KPI)
                    </label>
                    <input
                      type="url"
                      value={newRoleWebhook}
                      onChange={(e) => setNewRoleWebhook(e.target.value)}
                      placeholder="https://discord.com/api/webhooks/..."
                      className="w-full px-3.5 py-2 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-indigo-500 outline-none text-xs font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#1E293B] mb-1.5">
                      Discord Webhook — Kênh Time Online &amp; BXH (Tách riêng)
                    </label>
                    <input
                      type="url"
                      value={newRoleTimeWebhook}
                      onChange={(e) => setNewRoleTimeWebhook(e.target.value)}
                      placeholder="https://discord.com/api/webhooks/... (kênh riêng Time Online)"
                      className="w-full px-3.5 py-2 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-sky-500 outline-none text-xs font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#1E293B] mb-1.5">
                      Discord Webhook — Kênh BXH Điểm (Tách riêng)
                    </label>
                    <input
                      type="url"
                      value={newRolePointsWebhook}
                      onChange={(e) => setNewRolePointsWebhook(e.target.value)}
                      placeholder="https://discord.com/api/webhooks/... (kênh riêng BXH Điểm)"
                      className="w-full px-3.5 py-2 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-amber-500 outline-none text-xs font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#5865F2] mb-1.5">
                      ID Kênh Bot — Đăng ký Lịch trực (!lich / !xuatbv / !xuatbar)
                    </label>
                    <input
                      type="text"
                      value={newRoleDutyChannelId}
                      onChange={(e) => setNewRoleDutyChannelId(e.target.value)}
                      placeholder="Dán ID kênh hoặc link kênh Discord đăng ký trực..."
                      className="w-full px-3.5 py-2 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#5865F2] outline-none text-xs font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-emerald-700 mb-1.5">
                      ID Kênh Bot — Gửi Video/Ảnh Quét AI (!quet)
                    </label>
                    <input
                      type="text"
                      value={newRoleScanInputChannelId}
                      onChange={(e) => setNewRoleScanInputChannelId(e.target.value)}
                      placeholder="Kênh thả video/ảnh + !quet (dán ID hoặc link kênh)..."
                      className="w-full px-3.5 py-2 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-emerald-500 outline-none text-xs font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-teal-700 mb-1.5">
                      ID Kênh Bot — Trả Kết Quả Quét AI (Tách riêng)
                    </label>
                    <input
                      type="text"
                      value={newRoleScanResultChannelId}
                      onChange={(e) => setNewRoleScanResultChannelId(e.target.value)}
                      placeholder="Kênh nhận bảng kết quả + file Excel sau khi !quet..."
                      className="w-full px-3.5 py-2 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-teal-500 outline-none text-xs font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-sky-700 mb-1.5">
                      ID Kênh Bot — Kiểm tra Time Online (!time / !excel)
                    </label>
                    <input
                      type="text"
                      value={newRoleRankChannelId}
                      onChange={(e) => setNewRoleRankChannelId(e.target.value)}
                      placeholder="Kênh riêng kiểm tra Time Online (#top-online)..."
                      className="w-full px-3.5 py-2 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-sky-500 outline-none text-xs font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-amber-700 mb-1.5">
                      ID Kênh Bot — Kiểm tra Điểm (!diem / !excel)
                    </label>
                    <input
                      type="text"
                      value={newRolePointsChannelId}
                      onChange={(e) => setNewRolePointsChannelId(e.target.value)}
                      placeholder="Kênh riêng kiểm tra Điểm (#điểm)..."
                      className="w-full px-3.5 py-2 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-amber-500 outline-none text-xs font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#1E293B] mb-2">
                      Màu nhận diện Role
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      {ROLE_COLOR_LIST.map((c) => {
                        const selected = newRoleColor === c.id;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => setNewRoleColor(c.id)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                              selected
                                ? `${c.badge} ring-2 ring-offset-1 ring-[#2563EB]`
                                : 'bg-white border-[#DCE6F5] text-[#475569] hover:bg-[#F8FBFF]'
                            }`}
                          >
                            <span className={`w-2.5 h-2.5 rounded-full ${c.swatch}`} />
                            {c.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {roleError && (
                    <div className="flex items-center gap-2 rounded-xl bg-rose-50 border border-rose-200 px-3 py-2.5 text-xs font-bold text-rose-700">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{roleError}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={creatingRole}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-bold shadow-sm transition cursor-pointer"
                  >
                    {creatingRole ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" /> Đang tạo Role...
                      </>
                    ) : (
                      <>
                        <Layers className="w-4 h-4" /> Tạo Role mới
                      </>
                    )}
                  </button>
                </form>
              </section>

              {/* Right: Role Cards Grid (8 cols) */}
              <section className="lg:col-span-8 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-extrabold text-[#0F1B33]">
                    Danh sách Role đang hoạt động ({rolesList.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => setActiveTab('create-keys')}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2563EB] hover:underline cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5" /> Gắn Role cho Key người dùng →
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {rolesList.map((role) => {
                    const theme = getRoleTheme(role.color);
                    const isEditing = editingRoleId === role.id;
                    const busy = busyRoleId === role.id;
                    const isViewing = activeRole?.id === role.id;

                    return (
                      <div
                        key={role.id}
                        className="ems-role-card-sparkle"
                        style={getRoleSparkleStyle(role.color) as React.CSSProperties}
                      >
                        <div
                          className={`ems-role-card-sparkle-inner bg-white h-full p-5 flex flex-col justify-between gap-4 relative transition ${
                            isViewing ? 'ring-2 ring-[#2563EB]/25' : ''
                          }`}
                        >
                        <span
                          className="ems-star-twinkle absolute top-3.5 right-3.5 text-sm leading-none pointer-events-none select-none"
                          style={{ color: theme.c1, textShadow: `0 0 8px rgba(${theme.glowRgb}, 0.85)` }}
                        >
                          ✦
                        </span>
                        {isEditing ? (
                          <div className="space-y-3">
                            <input
                              type="text"
                              value={editRoleName}
                              onChange={(e) => setEditRoleName(e.target.value)}
                              className="w-full px-3 py-2 rounded-xl border border-[#CBD8EC] text-sm font-bold text-[#0F1B33] outline-none focus:border-[#2563EB]"
                              placeholder="Tên Role..."
                            />
                            <input
                              type="text"
                              value={editRoleDesc}
                              onChange={(e) => setEditRoleDesc(e.target.value)}
                              className="w-full px-3 py-2 rounded-xl border border-[#CBD8EC] text-xs text-[#475569] outline-none focus:border-[#2563EB]"
                              placeholder="Mô tả ngắn..."
                            />
                            <div>
                              <label className="block text-[10px] font-bold text-[#64748B] mb-1">
                                Webhook Kênh Lịch trực (Bệnh viện / Bar / KPI)
                              </label>
                              <input
                                type="url"
                                value={editRoleWebhook}
                                onChange={(e) => setEditRoleWebhook(e.target.value)}
                                className="w-full px-3 py-2 rounded-xl border border-[#CBD8EC] text-xs font-mono text-[#334155] outline-none focus:border-indigo-500"
                                placeholder="https://discord.com/api/webhooks/..."
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-sky-600 mb-1">
                                Webhook Kênh Time Online &amp; BXH (Tách riêng)
                              </label>
                              <input
                                type="url"
                                value={editRoleTimeWebhook}
                                onChange={(e) => setEditRoleTimeWebhook(e.target.value)}
                                className="w-full px-3 py-2 rounded-xl border border-[#CBD8EC] text-xs font-mono text-[#334155] outline-none focus:border-sky-500"
                                placeholder="https://discord.com/api/webhooks/... (kênh riêng Time)"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-amber-600 mb-1">
                                Webhook Kênh BXH Điểm (Tách riêng)
                              </label>
                              <input
                                type="url"
                                value={editRolePointsWebhook}
                                onChange={(e) => setEditRolePointsWebhook(e.target.value)}
                                className="w-full px-3 py-2 rounded-xl border border-[#CBD8EC] text-xs font-mono text-[#334155] outline-none focus:border-amber-500"
                                placeholder="https://discord.com/api/webhooks/... (kênh riêng BXH Điểm)"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-[#5865F2] mb-1">
                                ID Kênh Bot — Đăng ký Lịch trực (!lich / !xuatbv / !xuatbar)
                              </label>
                              <input
                                type="text"
                                value={editRoleDutyChannelId}
                                onChange={(e) => setEditRoleDutyChannelId(e.target.value)}
                                className="w-full px-3 py-2 rounded-xl border border-[#CBD8EC] text-xs font-mono text-[#334155] outline-none focus:border-[#5865F2]"
                                placeholder="Dán ID kênh hoặc link kênh Discord đăng ký trực..."
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-emerald-700 mb-1">
                                ID Kênh Bot — Gửi Video/Ảnh Quét AI (!quet)
                              </label>
                              <input
                                type="text"
                                value={editRoleScanInputChannelId}
                                onChange={(e) => setEditRoleScanInputChannelId(e.target.value)}
                                className="w-full px-3 py-2 rounded-xl border border-[#CBD8EC] text-xs font-mono text-[#334155] outline-none focus:border-emerald-500"
                                placeholder="Kênh thả video/ảnh + !quet (ID hoặc link kênh)..."
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-teal-700 mb-1">
                                ID Kênh Bot — Trả Kết Quả Quét AI (Tách riêng)
                              </label>
                              <input
                                type="text"
                                value={editRoleScanResultChannelId}
                                onChange={(e) => setEditRoleScanResultChannelId(e.target.value)}
                                className="w-full px-3 py-2 rounded-xl border border-[#CBD8EC] text-xs font-mono text-[#334155] outline-none focus:border-teal-500"
                                placeholder="Kênh nhận bảng kết quả + file Excel sau !quet..."
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-sky-700 mb-1">
                                ID Kênh Bot — Kiểm tra Time Online (!time / !excel)
                              </label>
                              <input
                                type="text"
                                value={editRoleRankChannelId}
                                onChange={(e) => setEditRoleRankChannelId(e.target.value)}
                                className="w-full px-3 py-2 rounded-xl border border-[#CBD8EC] text-xs font-mono text-[#334155] outline-none focus:border-sky-500"
                                placeholder="Kênh riêng kiểm tra Time Online (#top-online)..."
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-amber-700 mb-1">
                                ID Kênh Bot — Kiểm tra Điểm (!diem / !excel)
                              </label>
                              <input
                                type="text"
                                value={editRolePointsChannelId}
                                onChange={(e) => setEditRolePointsChannelId(e.target.value)}
                                className="w-full px-3 py-2 rounded-xl border border-[#CBD8EC] text-xs font-mono text-[#334155] outline-none focus:border-amber-500"
                                placeholder="Kênh riêng kiểm tra Điểm (#điểm)..."
                              />
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {ROLE_COLOR_LIST.map((c) => (
                                <button
                                  key={c.id}
                                  type="button"
                                  onClick={() => setEditRoleColor(c.id)}
                                  className={`w-6 h-6 rounded-full ${c.swatch} flex items-center justify-center cursor-pointer transition ${
                                    editRoleColor === c.id ? 'ring-2 ring-offset-2 ring-[#0F1B33]' : 'opacity-70 hover:opacity-100'
                                  }`}
                                  title={c.label}
                                >
                                  {editRoleColor === c.id && <Check className="w-3.5 h-3.5 text-white" />}
                                </button>
                              ))}
                            </div>
                            <div className="flex items-center gap-2 pt-1">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleSaveEditRole(role.id)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                              >
                                <Check className="w-3.5 h-3.5" /> Lưu
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingRoleId(null)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" /> Hủy
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="space-y-3">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span
                                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-extrabold border ${theme.badge}`}
                                    >
                                      <span className={`w-2 h-2 rounded-full ${theme.dot}`} />
                                      {role.name}
                                    </span>
                                    {role.isDefault && (
                                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold">
                                        Gốc
                                      </span>
                                    )}
                                    {isViewing && (
                                      <span className="px-2 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-bold">
                                        Đang xem
                                      </span>
                                    )}
                                    {(role.discordWebhookUrl || role.hasDiscordWebhook) && (
                                      <span
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 text-[10px] font-extrabold"
                                        title="Role này đã gắn Discord Webhook kênh Lịch trực"
                                      >
                                        <Send className="w-2.5 h-2.5" /> Lịch trực
                                      </span>
                                    )}
                                    {(role.discordTimeWebhookUrl || role.hasDiscordTimeWebhook) && (
                                      <span
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-sky-700 text-[10px] font-extrabold"
                                        title="Role này đã gắn Discord Webhook kênh riêng Time Online & BXH"
                                      >
                                        <Send className="w-2.5 h-2.5" /> Time Online
                                      </span>
                                    )}
                                    {(role.discordPointsWebhookUrl || role.hasDiscordPointsWebhook) && (
                                      <span
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-700 text-[10px] font-extrabold"
                                        title="Role này đã gắn Discord Webhook kênh riêng BXH Điểm"
                                      >
                                        <Send className="w-2.5 h-2.5" /> BXH Điểm
                                      </span>
                                    )}
                                    {(role.discordDutyChannelId || role.hasDiscordDutyChannel) && (
                                      <span
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EEF2FF] border border-[#C7D2FE] text-[#4338CA] text-[10px] font-extrabold"
                                        title={`Kênh Bot Đăng ký trực: ${role.discordDutyChannelId}`}
                                      >
                                        <Bot className="w-2.5 h-2.5" /> Bot Trực
                                      </span>
                                    )}
                                    {(role.discordScanInputChannelId || role.hasDiscordScanInputChannel) && (
                                      <span
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-extrabold"
                                        title={`Kênh Gửi AI: ${role.discordScanInputChannelId}${role.discordScanResultChannelId ? ` → Trả về: ${role.discordScanResultChannelId}` : ''}`}
                                      >
                                        <Sparkles className="w-2.5 h-2.5" /> Quét AI
                                      </span>
                                    )}
                                    {(role.discordRankChannelId || role.hasDiscordRankChannel) && (
                                      <span
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-sky-700 text-[10px] font-extrabold"
                                        title={`Kênh Kiểm tra Time Online: ${role.discordRankChannelId}`}
                                      >
                                        <Bot className="w-2.5 h-2.5" /> Kênh Time
                                      </span>
                                    )}
                                    {(role.discordPointsChannelId || role.hasDiscordPointsChannel) && (
                                      <span
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-700 text-[10px] font-extrabold"
                                        title={`Kênh Kiểm tra Điểm: ${role.discordPointsChannelId}`}
                                      >
                                        <Bot className="w-2.5 h-2.5" /> Kênh Điểm
                                      </span>
                                    )}
                                  </div>
                                  {role.description && (
                                    <p className="text-xs text-[#64748B] mt-1.5">{role.description}</p>
                                  )}
                                </div>
                              </div>

                              {/* Clean Role Metrics */}
                              <div className="grid grid-cols-3 gap-2">
                                <div className="rounded-xl bg-[#F8FBFF] border border-[#EAF0FA] px-2.5 py-2 text-center">
                                  <p className="text-[10px] font-bold text-[#64748B] flex items-center justify-center gap-1">
                                    <Users className="w-3 h-3 text-[#2563EB]" /> Key chung
                                  </p>
                                  <p className="text-sm font-black text-[#0F1B33] tabular-nums mt-0.5">
                                    {role.keyCount ?? 0}
                                  </p>
                                </div>
                                <div className="rounded-xl bg-[#F8FBFF] border border-[#EAF0FA] px-2.5 py-2 text-center">
                                  <p className="text-[10px] font-bold text-[#64748B] flex items-center justify-center gap-1">
                                    <CalendarDays className="w-3 h-3 text-emerald-600" /> Ngày lưu
                                  </p>
                                  <p className="text-sm font-black text-[#0F1B33] tabular-nums mt-0.5">
                                    {role.daysCount ?? 0}
                                  </p>
                                </div>
                                <div className="rounded-xl bg-[#F8FBFF] border border-[#EAF0FA] px-2.5 py-2 text-center">
                                  <p className="text-[10px] font-bold text-[#64748B] flex items-center justify-center gap-1">
                                    <History className="w-3 h-3 text-violet-600" /> Lịch sử
                                  </p>
                                  <p className="text-sm font-black text-[#0F1B33] tabular-nums mt-0.5">
                                    {role.scansCount ?? 0}
                                  </p>
                                </div>
                              </div>

                              {/* Members sharing this Role */}
                              <div className="space-y-1.5">
                                <p className="text-[11px] font-bold text-[#64748B]">
                                  Thành viên dùng chung Role này:
                                </p>
                                {role.members && role.members.length > 0 ? (
                                  <div className="flex flex-wrap gap-1.5">
                                    {role.members.slice(0, 6).map((m) => (
                                      <span
                                        key={m.id}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#F1F5FD] border border-[#DCE6F5] text-[11px] font-semibold text-[#1E293B]"
                                      >
                                        {m.isOnline && (
                                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                        )}
                                        {m.label}
                                      </span>
                                    ))}
                                    {role.members.length > 6 && (
                                      <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-[11px] font-bold text-slate-600">
                                        +{role.members.length - 6} khác
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <p className="text-[11px] italic text-[#94A3B8]">
                                    Chưa gắn Key nào (vào tab &quot;Tạo &amp; Cấp Key&quot; để gắn Key vào Role này)
                                  </p>
                                )}
                              </div>
                            </div>

                            {/* Actions */}
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#F1F5F9]">
                              <button
                                type="button"
                                onClick={() => handleInspectRoleData(role)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EEF4FF] hover:bg-[#DCE9FF] text-[#1D4ED8] text-xs font-bold transition cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" /> Xem dữ liệu Role này
                              </button>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleStartEditRole(role)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-[#CBD8EC] hover:bg-[#F8FBFF] text-[#334155] text-xs font-bold cursor-pointer disabled:opacity-50"
                                >
                                  <Pencil className="w-3 h-3" /> Sửa
                                </button>
                                {!role.isDefault && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleDeleteRole(role)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-rose-200 hover:bg-rose-50 text-rose-600 text-xs font-bold cursor-pointer disabled:opacity-50"
                                  >
                                    <Trash2 className="w-3 h-3" /> Xóa
                                  </button>
                                )}
                              </div>
                            </div>
                          </>
                        )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          </div>
        )}

        {/* ==================== TAB: KHO LƯU TRỮ VIDEO THEO ROLE ==================== */}
        {activeTab === 'videos' && (
          <div className="space-y-6">
            {/* Cloud Storage Status / 1-Click SQL Unlock Card (Master /admin only) */}
            {authType === 'master' && videoBucketStatus && !videoBucketStatus.ready && videoBucketStatus.configured && (
              <section className="rounded-3xl bg-amber-50/90 border border-amber-200 p-5 space-y-3 shadow-xs">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3 max-w-3xl">
                    <div className="w-10 h-10 rounded-2xl bg-amber-500 text-white flex items-center justify-center shrink-0">
                      <HardDrive className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-extrabold text-amber-950">
                        Kích hoạt lưu Video vĩnh viễn trên Đám mây Supabase (1 lần duy nhất)
                      </h3>
                      <p className="text-xs text-amber-900/85 mt-1 leading-relaxed">
                        {videoBucketStatus.error ||
                          'Hiện video đang lưu tạm trên máy chủ. Chạy 1 lần đoạn SQL bên dưới trong Supabase → SQL Editor để mọi video của từng Role được lưu vĩnh viễn trên Supabase Storage!'}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(videoBucketStatus.bucketSql);
                        showToast('Đã sao chép SQL mở Kho Video! Dán vào Supabase → SQL Editor → Run nhé.');
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-xs cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" /> Sao chép SQL mở Kho Video
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowBucketSql((v) => !v)}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white border border-amber-300 text-amber-900 text-xs font-bold hover:bg-amber-100 cursor-pointer"
                    >
                      {showBucketSql ? 'Ẩn SQL' : 'Xem SQL'}
                    </button>
                    <button
                      type="button"
                      disabled={loadingVideos}
                      onClick={() => loadVideos(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0B1528] hover:bg-[#162747] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${loadingVideos ? 'animate-spin' : ''}`} />
                      Kiểm tra lại
                    </button>
                  </div>
                </div>
                {showBucketSql && (
                  <pre className="rounded-2xl bg-[#0B1528] text-sky-200 p-4 text-[11px] font-mono overflow-x-auto leading-relaxed">
                    {videoBucketStatus.bucketSql}
                  </pre>
                )}
              </section>
            )}

            {/* Header Stats + Manual Role Upload */}
            <section className="rounded-3xl bg-white border border-[#DCE6F5] p-5 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#0EA5E9] to-[#2563EB] text-white flex items-center justify-center shadow-sm shrink-0">
                    <Film className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-extrabold text-[#0F1B33]">
                        Kho lưu trữ Video theo Role
                      </h3>
                      {videoBucketStatus?.ready ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
                          <Cloud className="w-3 h-3" /> Cloud Supabase
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-600 text-[11px] font-bold">
                          <HardDrive className="w-3 h-3" /> Lưu tạm máy chủ
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#64748B] mt-0.5">
                      Mọi video người dùng tải lên quét AI sẽ tự động lưu lại theo đúng Role của họ để Admin xem lại hoặc tải về bất cứ lúc nào.
                    </p>
                  </div>
                </div>

                {/* Manual Upload into chosen Role */}
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={manualUploadRoleId}
                    onChange={(e) => setManualUploadRoleId(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] text-xs font-bold text-[#1E293B] outline-none cursor-pointer"
                    title="Chọn Role để lưu video tải lên"
                  >
                    {(rolesList.length > 0
                      ? rolesList
                      : [{ id: 'default', name: 'Mặc định (Chính)' }]
                    ).map((r) => (
                      <option key={r.id} value={r.id}>
                        Lưu vào: {r.name}
                      </option>
                    ))}
                  </select>
                  <input
                    ref={manualVideoInputRef}
                    type="file"
                    accept="video/*"
                    className="hidden"
                    onChange={handleManualVideoUpload}
                  />
                  <button
                    type="button"
                    disabled={manualUploadingPct !== null}
                    onClick={() => manualVideoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-xs font-bold shadow-xs cursor-pointer"
                  >
                    {manualUploadingPct !== null ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Đang lưu {manualUploadingPct}%
                      </>
                    ) : (
                      <>
                        <UploadCloud className="w-3.5 h-3.5" /> Tải video lên kho
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={loadingVideos}
                    onClick={() => loadVideos(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#F1F5FD] hover:bg-[#E2EBFA] text-[#1D4ED8] text-xs font-bold cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingVideos ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>

              {/* Compact Summary Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[#F1F5F9]">
                <div className="rounded-2xl bg-[#F8FBFF] border border-[#EAF0FA] px-3.5 py-2.5">
                  <p className="text-[11px] font-bold text-[#64748B]">Tổng video đã lưu</p>
                  <p className="text-lg font-black text-[#0F1B33] tabular-nums mt-0.5">
                    {videoStats.totalCount}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#F8FBFF] border border-[#EAF0FA] px-3.5 py-2.5">
                  <p className="text-[11px] font-bold text-[#64748B]">Tổng dung lượng</p>
                  <p className="text-lg font-black text-[#1D4ED8] tabular-nums mt-0.5">
                    {(videoStats.totalBytes / (1024 * 1024)).toFixed(1)} MB
                  </p>
                </div>
                <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200/80 px-3.5 py-2.5">
                  <p className="text-[11px] font-bold text-emerald-700">Trên Cloud Supabase</p>
                  <p className="text-lg font-black text-emerald-800 tabular-nums mt-0.5">
                    {videoStats.cloudCount}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#F8FBFF] border border-[#EAF0FA] px-3.5 py-2.5">
                  <p className="text-[11px] font-bold text-[#64748B]">Số Role có video</p>
                  <p className="text-lg font-black text-[#0F1B33] tabular-nums mt-0.5">
                    {Object.values(videoStats.byRole || {}).filter((x) => x.count > 0).length} /{' '}
                    {Math.max(1, rolesList.length)}
                  </p>
                </div>
              </div>

              {/* Storage Quota Bar (1 GB) & Auto-Prune Old Videos */}
              {(() => {
                const quotaPct = Math.min(
                  100,
                  Math.round((videoStats.totalBytes / Math.max(1, videoQuotaBytes)) * 100)
                );
                const usedMb = (videoStats.totalBytes / (1024 * 1024)).toFixed(1);
                const quotaMb = Math.round(videoQuotaBytes / (1024 * 1024));
                const barColor =
                  quotaPct >= 85
                    ? 'bg-rose-500'
                    : quotaPct >= 65
                      ? 'bg-amber-500'
                      : 'bg-gradient-to-r from-[#2563EB] to-[#0EA5E9]';
                return (
                  <div className="rounded-2xl bg-[#F8FBFF] border border-[#DCE6F5] p-3.5 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex-1 min-w-[220px] space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-[#0F1B33] flex items-center gap-1.5">
                          <HardDrive className="w-3.5 h-3.5 text-[#2563EB]" />
                          Dung lượng Kho Video (Supabase 1 GB)
                        </span>
                        <span className="font-extrabold text-[#1D4ED8] tabular-nums">
                          {usedMb} MB / {quotaMb} MB ({quotaPct}%)
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-[#E2EAF5] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                          style={{ width: `${Math.max(quotaPct, videoStats.totalCount > 0 ? 2 : 0)}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[#334155]">
                        <span>Tự dọn video cũ:</span>
                        <select
                          disabled={updatingRetention}
                          value={videoRetentionDays}
                          onChange={(e) => handleChangeVideoRetention(Number(e.target.value))}
                          className="px-2.5 py-1.5 rounded-xl bg-white border border-[#CBD8EC] text-xs font-bold text-[#0F1B33] outline-none cursor-pointer"
                        >
                          <option value={0}>Không tự xóa</option>
                          <option value={7}>Quá 7 ngày</option>
                          <option value={14}>Quá 14 ngày</option>
                          <option value={30}>Quá 30 ngày</option>
                        </select>
                      </label>
                      <button
                        type="button"
                        disabled={pruningVideos}
                        onClick={handlePruneExpiredVideos}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-rose-200 hover:bg-rose-50 text-rose-600 text-xs font-bold transition cursor-pointer disabled:opacity-50"
                      >
                        {pruningVideos ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                        Dọn quá hạn
                      </button>
                    </div>
                  </div>
                );
              })()}

              {/* Role Filter Pills + Search */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setVideoRoleFilter('all')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                      videoRoleFilter === 'all'
                        ? 'bg-[#0B1528] text-white border-[#0B1528]'
                        : 'bg-[#F1F5FD] text-[#475569] border-transparent hover:bg-[#E2EBFA]'
                    }`}
                  >
                    Tất cả Role ({videoStats.totalCount})
                  </button>
                  {rolesList.map((r) => {
                    const theme = getRoleTheme(r.color);
                    const count = videoStats.byRole?.[r.id]?.count ?? 0;
                    const active = videoRoleFilter === r.id;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setVideoRoleFilter(r.id)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                          active
                            ? `${theme.badge} ring-2 ring-[#2563EB]/30`
                            : 'bg-white border-[#DCE6F5] text-[#475569] hover:bg-[#F8FBFF]'
                        }`}
                      >
                        <span className={`w-2 h-2 rounded-full ${theme.dot}`} />
                        {r.name}
                        <span className="opacity-75 tabular-nums">({count})</span>
                      </button>
                    );
                  })}
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={videoSearch}
                    onChange={(e) => setVideoSearch(e.target.value)}
                    placeholder="Tìm tên video, người tải, ngày..."
                    className="pl-8 pr-3 py-1.5 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#2563EB] outline-none text-xs w-56"
                  />
                </div>
              </div>

              {videoError && (
                <div className="flex items-center gap-2 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-bold text-rose-700">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{videoError}</span>
                </div>
              )}

              {/* Inline Video Player Modal / Card when Admin clicks "Xem trực tiếp" */}
              {playingVideo && (
                <div className="rounded-2xl bg-[#0B1528] text-white p-4 space-y-3 border border-slate-700 shadow-lg">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <Film className="w-4 h-4 text-sky-400 shrink-0" />
                      <span className="text-sm font-extrabold truncate">{playingVideo.fileName}</span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-bold ${
                          getRoleTheme(playingVideo.roleColor).darkBadge
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            getRoleTheme(playingVideo.roleColor).dot
                          }`}
                        />
                        {playingVideo.roleName}
                      </span>
                      <span className="text-xs text-slate-400">
                        • {(playingVideo.fileSize / (1024 * 1024)).toFixed(1)} MB • Người tải:{' '}
                        {playingVideo.uploadedBy}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <a
                        href={getAdminVideoStreamUrl(playingVideo.id, true)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 text-emerald-200 text-xs font-bold transition"
                      >
                        <Download className="w-3.5 h-3.5" /> Tải về máy
                      </a>
                      <button
                        type="button"
                        onClick={() => setPlayingVideo(null)}
                        className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                        title="Đóng trình phát"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <div className="rounded-xl overflow-hidden bg-black">
                    <video
                      key={playingVideo.id}
                      src={getAdminVideoStreamUrl(playingVideo.id, false)}
                      controls
                      autoPlay
                      className="w-full max-h-[460px] mx-auto"
                    />
                  </div>
                </div>
              )}

              {/* Video List */}
              {filteredVideos.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#CBD8EC] bg-[#F8FBFF] p-10 text-center">
                  <Film className="w-9 h-9 text-[#94A3B8] mx-auto mb-2" />
                  <p className="text-sm font-bold text-[#334155]">
                    {videosList.length === 0
                      ? 'Chưa có video nào được lưu trong kho'
                      : 'Không có video nào khớp bộ lọc Role / từ khóa'}
                  </p>
                  <p className="text-xs text-[#64748B] mt-1">
                    Khi người dùng hoặc Admin quét video ở trang chính, video sẽ tự động được lưu gọn theo đúng Role vào đây.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {filteredVideos.map((v) => {
                    const theme = getRoleTheme(v.roleColor);
                    const busy = busyVideoId === v.id;
                    const isPlaying = playingVideo?.id === v.id;
                    return (
                      <div
                        key={v.id}
                        className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 transition ${
                          isPlaying
                            ? 'bg-sky-50/60 border-[#2563EB] ring-2 ring-[#2563EB]/15'
                            : 'bg-[#F8FBFF]/70 border-[#DCE6F5] hover:bg-white'
                        }`}
                      >
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-extrabold ${theme.badge}`}
                              >
                                <span className={`w-1.5 h-1.5 rounded-full ${theme.dot}`} />
                                {v.roleName}
                              </span>
                              {v.recordDate && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-[#DCE6F5] text-[11px] font-bold text-[#334155] tabular-nums">
                                  <CalendarDays className="w-3 h-3 text-[#2563EB]" />
                                  {formatExpiryDate(v.recordDate)}
                                </span>
                              )}
                            </div>
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                v.storageType === 'supabase'
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-slate-100 text-slate-600 border border-slate-200'
                              }`}
                            >
                              {v.storageType === 'supabase' ? (
                                <>
                                  <Cloud className="w-3 h-3" /> Cloud
                                </>
                              ) : (
                                <>
                                  <HardDrive className="w-3 h-3" /> Tạm
                                </>
                              )}
                            </span>
                          </div>

                          <div className="min-w-0">
                            <p
                              className="text-sm font-extrabold text-[#0F1B33] truncate"
                              title={v.fileName}
                            >
                              {v.fileName}
                            </p>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#64748B] mt-1">
                              <span className="font-bold text-[#1D4ED8] tabular-nums">
                                {(v.fileSize / (1024 * 1024)).toFixed(1)} MB
                              </span>
                              <span>Người tải: <strong>{v.uploadedBy}</strong></span>
                              <span>{formatDateTimeVn(v.uploadedAt)}</span>
                              {Number(v.staffCount) > 0 && (
                                <span className="text-emerald-700 font-bold">
                                  {v.staffCount} nhân sự
                                </span>
                              )}
                            </div>
                            {v.scanSummary && (
                              <p className="text-[11px] text-[#475569] mt-1.5 line-clamp-2">
                                {v.scanSummary}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[#EAF0FA]">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPlayingVideo(v)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold cursor-pointer shadow-xs"
                            >
                              <Play className="w-3.5 h-3.5" /> Xem trực tiếp
                            </button>
                            <a
                              href={getAdminVideoStreamUrl(v.id, true)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-[#CBD8EC] hover:bg-[#EEF4FF] text-[#1E293B] text-xs font-bold transition"
                            >
                              <Download className="w-3.5 h-3.5 text-emerald-600" /> Tải về
                            </a>
                          </div>

                          <div className="flex items-center gap-1.5">
                            {rolesList.length > 1 && (
                              <select
                                disabled={busy}
                                value={v.roleId}
                                onChange={(e) => handleMoveVideoRole(v, e.target.value)}
                                title="Chuyển video sang Role khác"
                                className="px-2 py-1.5 rounded-xl bg-white border border-[#CBD8EC] text-[11px] font-bold text-[#334155] outline-none cursor-pointer disabled:opacity-50"
                              >
                                {rolesList.map((r) => (
                                  <option key={r.id} value={r.id}>
                                    {r.name}
                                  </option>
                                ))}
                              </select>
                            )}
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleDeleteVideo(v)}
                              title="Xóa video khỏi kho"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-rose-200 hover:bg-rose-50 text-rose-600 text-xs font-bold cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* ==================== TAB 1: TẠO & CẤP KEY ==================== */}
        {activeTab === 'create-keys' && (
          <div className="space-y-6">
            {/* Gate Switch Card */}
            <section
              className={`rounded-3xl border p-5 flex flex-wrap items-center justify-between gap-4 shadow-xs ${
                requireKeyForUsers
                  ? 'bg-emerald-50/90 border-emerald-200'
                  : 'bg-amber-50/90 border-amber-200'
              }`}
            >
              <div className="flex items-start gap-3">
                <div
                  className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                    requireKeyForUsers
                      ? 'bg-emerald-600 text-white'
                      : 'bg-amber-500 text-white'
                  }`}
                >
                  {requireKeyForUsers ? <ShieldCheck className="w-5 h-5" /> : <Unlock className="w-5 h-5" />}
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-extrabold text-[#0F1B33]">
                      Cổng bảo vệ bằng Key truy cập
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold ${
                        requireKeyForUsers
                          ? 'bg-emerald-600 text-white'
                          : 'bg-amber-500 text-white'
                      }`}
                    >
                      {requireKeyForUsers ? 'ĐANG BẬT (BẮT BUỘC NHẬP KEY)' : 'ĐANG TẮT (MỞ TỰ DO)'}
                    </span>
                  </div>
                  <p className="text-xs text-[#475569] mt-1">
                    {requireKeyForUsers
                      ? 'Người dùng bình thường bắt buộc phải nhập Key hợp lệ do bạn tạo mới vào được web. Riêng Admin đang đăng nhập sẽ được vào thẳng không cần nhập Key.'
                      : 'Hiện tại ai mở link web cũng vào thẳng được. Bật lại công tắc này để yêu cầu người dùng phải có Key riêng.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={togglingGate}
                onClick={handleToggleRequireKey}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-extrabold transition cursor-pointer disabled:opacity-60 ${
                  requireKeyForUsers
                    ? 'bg-white border border-amber-300 text-amber-800 hover:bg-amber-100'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm'
                }`}
              >
                {togglingGate && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {requireKeyForUsers ? 'Tạm tắt yêu cầu Key' : 'Bật yêu cầu nhập Key'}
              </button>
            </section>

            {/* Create Key Form */}
            <section className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs p-6 space-y-5">
              <div className="flex items-center gap-3 pb-4 border-b border-[#EAF0FA]">
                <div className="w-10 h-10 rounded-2xl bg-[#2563EB] text-white flex items-center justify-center">
                  <PlusCircle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-[#0F1B33]">Tạo Key mới cấp cho người dùng</h3>
                  <p className="text-xs text-[#64748B]">
                    Mỗi Key được lưu tự động cả trên máy và đồng bộ lên Supabase Cloud để quản lý tập trung
                  </p>
                </div>
              </div>

              <form onSubmit={handleCreateKey} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-[#1E293B] mb-1.5">
                      Tên người được cấp / Ghi chú *
                    </label>
                    <input
                      type="text"
                      required
                      value={newKeyLabel}
                      onChange={(e) => setNewKeyLabel(e.target.value)}
                      placeholder="VD: Ponie, Nguyễn Văn A..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#2563EB] outline-none text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#1E293B] mb-1.5">
                      Role (Nhóm dữ liệu chung) *
                    </label>
                    <select
                      value={newKeyWorkspaceRoleId}
                      onChange={(e) => setNewKeyWorkspaceRoleId(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#2563EB] outline-none text-sm font-semibold text-[#0F1B33] cursor-pointer"
                    >
                      {rolesList.length > 0 ? (
                        rolesList.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))
                      ) : (
                        <option value="default">Mặc định (Chính)</option>
                      )}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#1E293B] mb-1.5">
                      Mã Key tùy chỉnh (trống = tự tạo)
                    </label>
                    <input
                      type="text"
                      value={newKeyCustomCode}
                      onChange={(e) => setNewKeyCustomCode(e.target.value.toUpperCase())}
                      placeholder="Tự sinh EMS-XXXX-XXXX"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#2563EB] outline-none text-sm font-mono uppercase"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#1E293B] mb-1.5">
                      Quyền hệ thống
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setNewKeyRole('user')}
                        className={`inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-bold border transition cursor-pointer ${
                          newKeyRole === 'user'
                            ? 'bg-[#0B1528] text-white border-[#0B1528]'
                            : 'bg-white text-[#475569] border-[#CBD8EC] hover:bg-[#F8FBFF]'
                        }`}
                      >
                        <User className="w-3.5 h-3.5" /> User
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewKeyRole('admin')}
                        className={`inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-bold border transition cursor-pointer ${
                          newKeyRole === 'admin'
                            ? 'bg-violet-600 text-white border-violet-600'
                            : 'bg-white text-[#475569] border-[#CBD8EC] hover:bg-[#F8FBFF]'
                        }`}
                      >
                        <Shield className="w-3.5 h-3.5" /> Admin
                      </button>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-[#1E293B] mb-1.5">
                      Hạn sử dụng Key
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="date"
                        value={newKeyExpiresDate}
                        onChange={(e) => setNewKeyExpiresDate(e.target.value)}
                        className="flex-1 min-w-[155px] px-3 py-2 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#2563EB] outline-none text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => setNewKeyExpiresDate('')}
                        className={`px-2.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                          newKeyExpiresDate === ''
                            ? 'bg-[#0B1528] text-white border-[#0B1528]'
                            : 'bg-white text-[#475569] border-[#CBD8EC] hover:bg-[#F8FBFF]'
                        }`}
                      >
                        Vĩnh viễn
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewKeyExpiresDate(addDaysToToday(7))}
                        className="px-2.5 py-2 rounded-xl text-xs font-bold bg-white text-[#475569] border border-[#CBD8EC] hover:bg-[#F8FBFF] cursor-pointer"
                      >
                        +7 ngày
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewKeyExpiresDate(addDaysToToday(30))}
                        className="px-2.5 py-2 rounded-xl text-xs font-bold bg-white text-[#475569] border border-[#CBD8EC] hover:bg-[#F8FBFF] cursor-pointer"
                      >
                        +30 ngày
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#1E293B] mb-1.5">
                      Giới hạn số thiết bị sử dụng Key này
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      {[
                        { val: 1, label: '1 thiết bị (Chống share Key)' },
                        { val: 2, label: '2 thiết bị' },
                        { val: 5, label: '5 thiết bị' },
                        { val: 0, label: 'Không giới hạn' },
                      ].map((opt) => (
                        <button
                          key={opt.val}
                          type="button"
                          onClick={() => setNewKeyMaxDevices(opt.val)}
                          className={`px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                            newKeyMaxDevices === opt.val
                              ? 'bg-[#2563EB] text-white border-[#2563EB]'
                              : 'bg-white text-[#475569] border-[#CBD8EC] hover:bg-[#F8FBFF]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* VIP Key 3D Visual Effect Picker + Live 3D Preview */}
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <label className="text-xs font-bold text-[#1E293B] flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                      Hiệu ứng 3D nổi bật VIP gắn cho Key (kèm khung lấp lánh theo màu Role)
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        if (previewEffect) {
                          setPreviewEffect(null);
                        } else {
                          const target = newKeyEffect !== 'none' ? newKeyEffect : 'gold';
                          setNewKeyEffect(target);
                          setPreviewEffect(target);
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-[11px] font-extrabold border transition cursor-pointer ${
                        previewEffect
                          ? 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100'
                          : 'bg-[#EEF4FF] border-[#C8DCFF] text-[#1D4ED8] hover:bg-[#DCE9FF]'
                      }`}
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {previewEffect ? 'Tắt xem thử 3D' : 'Xem thử 3D trực tiếp'}
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {KEY_EFFECT_LIST.map((fx) => {
                      const active = newKeyEffect === fx.id;
                      return (
                        <button
                          key={fx.id}
                          type="button"
                          onClick={() => {
                            setNewKeyEffect(fx.id);
                            if (previewEffect) {
                              setPreviewEffect(fx.id === 'none' ? null : fx.id);
                            }
                          }}
                          title={fx.description}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-extrabold border transition cursor-pointer ${
                            fx.id === 'none'
                              ? active
                                ? 'bg-[#0B1528] text-white border-[#0B1528]'
                                : 'bg-white text-[#475569] border-[#CBD8EC] hover:bg-[#F8FBFF]'
                              : `${fx.badgeClass} ${active ? 'ring-2 ring-offset-2 ring-[#2563EB] scale-[1.03]' : 'opacity-85 hover:opacity-100'}`
                          }`}
                        >
                          <span>{fx.iconEmoji}</span>
                          <span>{fx.shortLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Master-Only 3D Wallpaper Selector inside Create Key form */}
                {authType === 'master' && (
                  <div className="rounded-2xl bg-[#F8FBFF] border border-[#DCE6F5] p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-extrabold text-[#1E293B] flex items-center gap-1.5">
                        <ImageIcon className="w-3.5 h-3.5 text-sky-600" />
                        Hình nền 3D Cao Cấp cấp riêng cho Key (Chỉ /admin gốc thấy)
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          if (previewWallpaper) {
                            setPreviewWallpaper(null);
                          } else {
                            const target =
                              newKeyWallpaper !== 'none' ? newKeyWallpaper : 'cyber-horizon';
                            setNewKeyWallpaper(target);
                            setPreviewWallpaper(target);
                          }
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-[11px] font-extrabold border transition cursor-pointer ${
                          previewWallpaper
                            ? 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100'
                            : 'bg-sky-50 border-sky-200 text-sky-700 hover:bg-sky-100'
                        }`}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        {previewWallpaper ? 'Tắt xem thử nền 3D' : 'Xem thử nền 3D'}
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {KEY_WALLPAPER_LIST.map((wp) => {
                        const active = newKeyWallpaper === wp.id;
                        return (
                          <button
                            key={wp.id}
                            type="button"
                            onClick={() => {
                              setNewKeyWallpaper(wp.id);
                              if (previewWallpaper) {
                                setPreviewWallpaper(wp.id === 'none' ? null : wp.id);
                              }
                            }}
                            title={wp.subtitle}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-extrabold border transition cursor-pointer ${
                              active
                                ? 'bg-[#0B1528] text-white border-[#0B1528] ring-2 ring-offset-1 ring-sky-400'
                                : 'bg-white text-[#334155] border-[#CBD8EC] hover:border-sky-400'
                            }`}
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: wp.accentHex }}
                            />
                            <span>{wp.shortLabel}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {keyError && (
                  <div className="flex items-center gap-2 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-bold text-rose-700">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{keyError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={creatingKey}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-bold shadow-sm transition cursor-pointer"
                >
                  {creatingKey ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Đang tạo Key...
                    </>
                  ) : (
                    <>
                      <KeyRound className="w-4 h-4" /> Tạo Key ngay
                    </>
                  )}
                </button>
              </form>

              {/* Newly Created Key Banner */}
              {justCreatedKey && (
                <div className="rounded-2xl bg-gradient-to-r from-emerald-50 to-sky-50 border border-emerald-300 p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-extrabold text-emerald-800 uppercase tracking-wide flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" /> Tạo Key thành công cho: {justCreatedKey.label}
                    </p>
                    <p className="text-xl font-black font-mono text-[#0B1528] tracking-wider mt-1">
                      {justCreatedKey.code}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopyCode(justCreatedKey.code, false)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0B1528] hover:bg-[#162747] text-white text-xs font-bold cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" /> Sao chép mã Key
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopyCode(justCreatedKey.code, true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-emerald-300 text-emerald-800 hover:bg-emerald-100 text-xs font-bold cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" /> Copy kèm lời nhắn
                    </button>
                  </div>
                </div>
              )}
            </section>

            {/* Quick Management List */}
            <section className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EAF0FA]">
                <div>
                  <h3 className="text-base font-extrabold text-[#0F1B33]">
                    Danh sách Key đã cấp ({keysList.length})
                  </h3>
                  <p className="text-xs text-[#64748B]">
                    Sao chép gửi người dùng, gán Role, tạm khóa hoặc đặt lại thiết bị cho từng Key
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {authType === 'master' && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('track-keys')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#EEF4FF] text-[#1D4ED8] hover:bg-[#DCE9FF] text-xs font-bold cursor-pointer"
                    >
                      <Activity className="w-3.5 h-3.5" /> Mở bảng Theo dõi Key
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={loadingKeys}
                    onClick={() => loadKeys(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#CBD8EC] hover:bg-[#F8FBFF] text-xs font-bold text-[#334155] cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingKeys ? 'animate-spin' : ''}`} /> Làm mới
                  </button>
                </div>
              </div>

              {keysList.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#CBD8EC] bg-[#F8FBFF] p-8 text-center">
                  <KeyRound className="w-8 h-8 text-[#94A3B8] mx-auto mb-2" />
                  <p className="text-sm font-bold text-[#334155]">Chưa có Key nào được tạo</p>
                  <p className="text-xs text-[#64748B] mt-1">
                    Điền tên người dùng ở form phía trên và nhấn &quot;Tạo Key ngay&quot; để cấp mã truy cập đầu tiên.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#EAF0FA] text-[11px] font-extrabold uppercase tracking-wider text-[#64748B]">
                        <th className="py-3 pr-3">Người dùng / Ghi chú</th>
                        <th className="py-3 px-3">Mã Key</th>
                        <th className="py-3 px-3">Role (Nhóm)</th>
                        <th className="py-3 px-3">Hiệu ứng VIP</th>
                        {authType === 'master' && <th className="py-3 px-3">Hình nền 3D</th>}
                        <th className="py-3 px-3">Quyền</th>
                        <th className="py-3 px-3">Trạng thái</th>
                        <th className="py-3 px-3">Hạn dùng</th>
                        <th className="py-3 px-3">Thiết bị</th>
                        <th className="py-3 pl-3 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F5F9] text-xs">
                      {keysList.map((item) => {
                        const busy = busyKeyId === item.id;
                        const isAdminRole = item.role === 'admin';
                        const wsTheme = getRoleTheme(item.workspaceRole?.color);
                        return (
                          <tr key={item.id} className="hover:bg-[#F8FBFF]/80">
                            <td className="py-3.5 pr-3">
                              <div className="font-bold text-[#0F1B33] flex items-center gap-1.5">
                                {item.isOnline && (
                                  <span
                                    title="Đang online"
                                    className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0"
                                  />
                                )}
                                <span>{item.label}</span>
                              </div>
                              <p className="text-[11px] text-[#64748B] mt-0.5">
                                Tạo lúc {formatDateTimeVn(item.createdAt)}
                              </p>
                            </td>
                            <td className="py-3.5 px-3">
                              <div className="inline-flex items-center gap-1.5 bg-[#F1F5FD] border border-[#DCE6F5] rounded-lg px-2.5 py-1">
                                <span className="font-mono font-extrabold text-[#0B1528] tracking-wide">
                                  {item.code}
                                </span>
                                <button
                                  type="button"
                                  title="Sao chép mã Key"
                                  onClick={() => handleCopyCode(item.code)}
                                  className="text-[#2563EB] hover:text-[#1D4ED8] cursor-pointer"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                            <td className="py-3.5 px-3">
                              <select
                                disabled={busy}
                                value={item.workspaceRoleId || 'default'}
                                onChange={(e) => handleChangeKeyWorkspaceRole(item, e.target.value)}
                                title="Đổi Role (nhóm dữ liệu chung) cho Key này"
                                className={`px-2.5 py-1 rounded-xl border text-[11px] font-extrabold outline-none cursor-pointer disabled:opacity-50 ${wsTheme.badge}`}
                              >
                                {(rolesList.length > 0
                                  ? rolesList
                                  : [{ id: 'default', name: 'Mặc định (Chính)' }]
                                ).map((r) => (
                                  <option key={r.id} value={r.id} className="bg-white text-[#0F1B33]">
                                    {r.name}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="py-3.5 px-3">
                              {(() => {
                                const fxTheme = getKeyEffectTheme(item.effect);
                                return (
                                  <select
                                    disabled={busy}
                                    value={item.effect || 'none'}
                                    onChange={(e) =>
                                      handleChangeKeyEffect(item, e.target.value as KeyVisualEffect)
                                    }
                                    title={`Chọn hiệu ứng nổi bật gắn cho ${item.label}`}
                                    className={`px-2.5 py-1 rounded-xl border text-[11px] font-extrabold outline-none cursor-pointer disabled:opacity-50 ${fxTheme.badgeClass}`}
                                  >
                                    {KEY_EFFECT_LIST.map((fx) => (
                                      <option
                                        key={fx.id}
                                        value={fx.id}
                                        className="bg-white text-[#0F1B33]"
                                      >
                                        {fx.iconEmoji} {fx.shortLabel}
                                      </option>
                                    ))}
                                  </select>
                                );
                              })()}
                            </td>
                            {authType === 'master' && (
                              <td className="py-3.5 px-3">
                                {(() => {
                                  const wpTheme = getKeyWallpaperTheme(item.wallpaper);
                                  return (
                                    <select
                                      disabled={busy}
                                      value={item.wallpaper || 'none'}
                                      onChange={(e) =>
                                        handleChangeKeyWallpaper(
                                          item,
                                          e.target.value as KeyWallpaperId
                                        )
                                      }
                                      title={`Cấp hình nền 3D cho ${item.label} (chỉ /admin gốc thấy)`}
                                      className={`px-2.5 py-1 rounded-xl border text-[11px] font-extrabold outline-none cursor-pointer disabled:opacity-50 ${wpTheme.badgeClass}`}
                                    >
                                      {KEY_WALLPAPER_LIST.map((wp) => (
                                        <option
                                          key={wp.id}
                                          value={wp.id}
                                          className="bg-white text-[#0F1B33]"
                                        >
                                          {wp.shortLabel}
                                        </option>
                                      ))}
                                    </select>
                                  );
                                })()}
                              </td>
                            )}
                            <td className="py-3.5 px-3">
                              {isAdminRole ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-violet-50 border border-violet-200 text-violet-700 font-extrabold">
                                  <Shield className="w-3 h-3" /> Admin
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-700 font-bold">
                                  <User className="w-3 h-3" /> Người dùng
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-3">
                              {item.effectiveStatus === 'active' ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 font-bold">
                                  <CheckCircle2 className="w-3 h-3" /> Hoạt động
                                </span>
                              ) : item.effectiveStatus === 'expired' ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-700 font-bold">
                                  <Clock className="w-3 h-3" /> Hết hạn
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-50 border border-rose-200 text-rose-700 font-bold">
                                  <Ban className="w-3 h-3" /> Đã khóa
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-3 font-semibold text-[#334155]">
                              {formatExpiryDate(item.expiresAt)}
                            </td>
                            <td className="py-3.5 px-3 font-semibold text-[#334155] tabular-nums">
                              {item.devices.length} / {item.maxDevices > 0 ? item.maxDevices : '∞'}
                            </td>
                            <td className="py-3.5 pl-3">
                              <div className="flex flex-wrap items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleToggleKeyRole(item)}
                                  title={
                                    isAdminRole
                                      ? 'Hạ xuống làm Người dùng thường'
                                      : 'Đưa lên làm Admin'
                                  }
                                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-bold border transition cursor-pointer disabled:opacity-50 ${
                                    isAdminRole
                                      ? 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100'
                                      : 'bg-violet-50 border-violet-200 text-violet-700 hover:bg-violet-100'
                                  }`}
                                >
                                  {isAdminRole ? (
                                    <>
                                      <ArrowDownCircle className="w-3.5 h-3.5" /> Hạ xuống User
                                    </>
                                  ) : (
                                    <>
                                      <ArrowUpCircle className="w-3.5 h-3.5" /> Lên Admin
                                    </>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleToggleKeyStatus(item)}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-bold border transition cursor-pointer disabled:opacity-50 ${
                                    item.status === 'active'
                                      ? 'bg-white border-amber-200 text-amber-700 hover:bg-amber-50'
                                      : 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                                  }`}
                                >
                                  {item.status === 'active' ? (
                                    <>
                                      <Lock className="w-3 h-3" /> Khóa
                                    </>
                                  ) : (
                                    <>
                                      <Unlock className="w-3 h-3" /> Mở lại
                                    </>
                                  )}
                                </button>
                                {item.devices.length > 0 && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    title="Đặt lại danh sách thiết bị đã đăng nhập"
                                    onClick={() => handleResetKeyDevices(item)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#CBD8EC] text-[#334155] hover:bg-[#F8FBFF] font-bold cursor-pointer disabled:opacity-50"
                                  >
                                    <RotateCcw className="w-3 h-3" /> Reset máy
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={busy}
                                  title="Xóa Key"
                                  onClick={() => handleDeleteKey(item)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 font-bold cursor-pointer disabled:opacity-50"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {/* ==================== TAB 2: THEO DÕI KEY (CHỈ DÀNH CHO ADMIN GỐC /admin) ==================== */}
        {authType === 'master' && activeTab === 'track-keys' && (
          <div className="space-y-6">
            {/* 5 KPI Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
              <div className="rounded-2xl bg-white border border-[#DCE6F5] p-4 shadow-xs">
                <p className="text-[11px] font-bold text-[#64748B] flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-[#2563EB]" /> Tổng số Key
                </p>
                <p className="text-2xl font-black text-[#0F1B33] tabular-nums mt-1.5">
                  {keyStats.total}
                </p>
              </div>

              <div className="rounded-2xl bg-emerald-50/80 border border-emerald-200 p-4 shadow-xs">
                <p className="text-[11px] font-bold text-emerald-700 flex items-center gap-1.5">
                  <Wifi className="w-3.5 h-3.5" /> Đang Online (&lt;10p)
                </p>
                <p className="text-2xl font-black text-emerald-800 tabular-nums mt-1.5 flex items-center gap-2">
                  {keyStats.online}
                  {keyStats.online > 0 && (
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                  )}
                </p>
              </div>

              <div className="rounded-2xl bg-white border border-[#DCE6F5] p-4 shadow-xs">
                <p className="text-[11px] font-bold text-[#64748B] flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-sky-600" /> Đang hoạt động
                </p>
                <p className="text-2xl font-black text-[#1D4ED8] tabular-nums mt-1.5">
                  {keyStats.active}
                </p>
              </div>

              <div className="rounded-2xl bg-white border border-[#DCE6F5] p-4 shadow-xs">
                <p className="text-[11px] font-bold text-[#64748B] flex items-center gap-1.5">
                  <Ban className="w-3.5 h-3.5 text-rose-500" /> Bị khóa / Hết hạn
                </p>
                <p className="text-2xl font-black text-rose-600 tabular-nums mt-1.5">
                  {keyStats.revokedOrExpired}
                </p>
              </div>

              <div className="rounded-2xl bg-white border border-[#DCE6F5] p-4 shadow-xs col-span-2 lg:col-span-1">
                <p className="text-[11px] font-bold text-[#64748B] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-violet-600" /> Lượt quét AI
                </p>
                <p className="text-2xl font-black text-violet-700 tabular-nums mt-1.5">
                  {keyStats.totalAiScans}
                </p>
                <p className="text-[11px] text-[#64748B] mt-0.5 tabular-nums">
                  {keyStats.totalLogins} lượt đăng nhập
                </p>
              </div>
            </div>

            {/* Filter & Search Bar */}
            <section className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'all', label: `Tất cả (${keyStats.total})` },
                      { id: 'online', label: `Đang Online (${keyStats.online})` },
                      { id: 'active', label: `Hoạt động (${keyStats.active})` },
                      { id: 'blocked', label: `Khóa / Hết hạn (${keyStats.revokedOrExpired})` },
                    ] as { id: TrackFilter; label: string }[]
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setTrackFilter(f.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                        trackFilter === f.id
                          ? 'bg-[#0B1528] text-white'
                          : 'bg-[#F1F5FD] text-[#475569] hover:bg-[#E2EBFA]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {rolesList.length > 1 && (
                    <select
                      value={trackRoleFilter}
                      onChange={(e) => setTrackRoleFilter(e.target.value)}
                      className="px-3 py-1.5 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#2563EB] outline-none text-xs font-bold text-[#1E293B] cursor-pointer"
                    >
                      <option value="all">Tất cả Role</option>
                      {rolesList.map((r) => (
                        <option key={r.id} value={r.id}>
                          Role: {r.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={trackSearch}
                      onChange={(e) => setTrackSearch(e.target.value)}
                      placeholder="Tìm tên, mã Key, Role, IP..."
                      className="pl-8 pr-3 py-1.5 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#2563EB] outline-none text-xs w-52"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={loadingKeys}
                    onClick={() => loadKeys(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingKeys ? 'animate-spin' : ''}`} />
                    Cập nhật trực tiếp
                  </button>
                </div>
              </div>

              <div className="text-[11px] text-[#64748B] flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-emerald-600" />
                Bảng theo dõi tự động làm mới mỗi 15 giây — ghi nhận thời gian vào web, trang đang xem, lượt quét AI, IP và thiết bị của từng Key.
              </div>

              {filteredTrackedKeys.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#CBD8EC] bg-[#F8FBFF] p-8 text-center">
                  <Activity className="w-8 h-8 text-[#94A3B8] mx-auto mb-2" />
                  <p className="text-sm font-bold text-[#334155]">
                    Không tìm thấy Key nào phù hợp bộ lọc
                  </p>
                  <p className="text-xs text-[#64748B] mt-1">
                    {keysList.length === 0
                      ? 'Chuyển sang tab "Tạo & Cấp Key" để tạo Key đầu tiên cho người dùng.'
                      : 'Thử đổi bộ lọc trạng thái hoặc từ khóa tìm kiếm.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {filteredTrackedKeys.map((item) => {
                    const expanded = Boolean(expandedLogIds[item.id]);
                    const busy = busyKeyId === item.id;
                    return (
                      <div
                        key={item.id}
                        className={`rounded-2xl border p-4 sm:p-5 transition ${
                          item.isOnline
                            ? 'bg-emerald-50/35 border-emerald-200'
                            : item.effectiveStatus !== 'active'
                              ? 'bg-rose-50/25 border-rose-200/80'
                              : 'bg-[#F8FBFF]/60 border-[#DCE6F5]'
                        }`}
                      >
                        {/* Top row */}
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-extrabold text-[#0F1B33]">
                                {item.label}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopyCode(item.code)}
                                title="Bấm để sao chép mã Key"
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-[#CBD8EC] font-mono text-xs font-bold text-[#1D4ED8] hover:bg-[#EEF4FF] cursor-pointer"
                              >
                                {item.code}
                                <Copy className="w-3 h-3" />
                              </button>
                              {item.workspaceRole && (
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-bold ${
                                    getRoleTheme(item.workspaceRole.color).badge
                                  }`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                      getRoleTheme(item.workspaceRole.color).dot
                                    }`}
                                  />
                                  {item.workspaceRole.name}
                                </span>
                              )}
                              {item.role === 'admin' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-100 border border-violet-200 text-violet-700 text-[11px] font-extrabold">
                                  <Shield className="w-3 h-3" /> Admin
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-bold">
                                  <User className="w-3 h-3" /> Người dùng
                                </span>
                              )}
                              {item.isOnline ? (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-600 text-white text-[11px] font-extrabold">
                                  <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                                  Đang online
                                </span>
                              ) : item.effectiveStatus === 'active' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-bold">
                                  Ngoại tuyến
                                </span>
                              ) : item.effectiveStatus === 'expired' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-bold">
                                  Hết hạn
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[11px] font-bold">
                                  Đã khóa
                                </span>
                              )}
                            </div>

                            <p className="text-xs text-[#64748B]">
                              Hoạt động gần nhất:{' '}
                              <span className="font-bold text-[#0F1B33]">
                                {formatRelativeTime(item.lastUsedAt)}
                              </span>{' '}
                              {item.lastUsedAt && `(${formatDateTimeVn(item.lastUsedAt)})`}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleToggleKeyRole(item)}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer disabled:opacity-50 ${
                                item.role === 'admin'
                                  ? 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100'
                                  : 'bg-violet-50 border-violet-200 text-violet-700 hover:bg-violet-100'
                              }`}
                            >
                              {item.workspaceRole && (
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-bold ${
                                    getRoleTheme(item.workspaceRole.color).badge
                                  }`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                      getRoleTheme(item.workspaceRole.color).dot
                                    }`}
                                  />
                                  {item.workspaceRole.name}
                                </span>
                              )}
                              {item.role === 'admin' ? (
                                <>
                                  <ArrowDownCircle className="w-3.5 h-3.5" /> Hạ xuống User
                                </>
                              ) : (
                                <>
                                  <ArrowUpCircle className="w-3.5 h-3.5" /> Đưa lên Admin
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleToggleKeyStatus(item)}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer disabled:opacity-50 ${
                                item.status === 'active'
                                  ? 'bg-white border-rose-200 text-rose-600 hover:bg-rose-50'
                                  : 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
                              }`}
                            >
                              {item.status === 'active' ? (
                                <>
                                  <Lock className="w-3.5 h-3.5" /> Khóa Key ngay
                                </>
                              ) : (
                                <>
                                  <Unlock className="w-3.5 h-3.5" /> Mở khóa lại
                                </>
                              )}
                            </button>
                            {item.devices.length > 0 && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleResetKeyDevices(item)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-[#CBD8EC] text-[#334155] hover:bg-[#F8FBFF] text-xs font-bold cursor-pointer disabled:opacity-50"
                              >
                                <RotateCcw className="w-3.5 h-3.5" /> Reset thiết bị
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Telemetry metrics grid */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
                          <div className="rounded-xl bg-white border border-[#E2EBF8] px-3 py-2.5">
                            <p className="text-[11px] font-semibold text-[#64748B]">Trang đang mở / gần nhất</p>
                            <p className="text-xs font-extrabold text-[#0F1B33] mt-0.5 truncate">
                              {formatFriendlyPath(item.lastActivePath)}
                            </p>
                          </div>

                          <div className="rounded-xl bg-white border border-[#E2EBF8] px-3 py-2.5">
                            <p className="text-[11px] font-semibold text-[#64748B]">Lượt vào &amp; Quét AI</p>
                            <p className="text-xs font-extrabold text-[#1D4ED8] mt-0.5 tabular-nums">
                              {item.loginCount} lượt vào • {item.aiScanCount} lượt AI
                            </p>
                          </div>

                          <div className="rounded-xl bg-white border border-[#E2EBF8] px-3 py-2.5">
                            <p className="text-[11px] font-semibold text-[#64748B] flex items-center gap-1">
                              <MonitorSmartphone className="w-3 h-3" /> Thiết bị &amp; Hạn
                            </p>
                            <p className="text-xs font-extrabold text-[#0F1B33] mt-0.5 tabular-nums">
                              {item.devices.length}/{item.maxDevices > 0 ? item.maxDevices : '∞'} máy •{' '}
                              {formatExpiryDate(item.expiresAt)}
                            </p>
                          </div>

                          <div className="rounded-xl bg-white border border-[#E2EBF8] px-3 py-2.5">
                            <p className="text-[11px] font-semibold text-[#64748B] flex items-center gap-1">
                              <Globe className="w-3 h-3" /> IP &amp; Trình duyệt
                            </p>
                            <p className="text-xs font-bold text-[#334155] mt-0.5 truncate" title={`${item.lastIp} — ${item.lastUserAgent}`}>
                              {item.lastIp || '—'} • {parseShortUserAgent(item.lastUserAgent)}
                            </p>
                          </div>
                        </div>

                        {/* Expandable Activity Log */}
                        <div className="mt-3 pt-3 border-t border-[#E5EDF8]">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedLogIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                            }
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2563EB] hover:text-[#1D4ED8] cursor-pointer"
                          >
                            {expanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                            {expanded ? 'Ẩn nhật ký hoạt động' : `Xem nhật ký hoạt động (${item.recentLogs.length} sự kiện gần nhất)`}
                          </button>

                          {expanded && (
                            <div className="mt-2.5 rounded-xl bg-white border border-[#E2EBF8] divide-y divide-[#F1F5F9] max-h-60 overflow-y-auto">
                              {item.recentLogs.length === 0 ? (
                                <p className="p-3 text-xs text-[#64748B]">
                                  Key này chưa phát sinh sự kiện hoạt động nào.
                                </p>
                              ) : (
                                item.recentLogs.map((log, idx) => (
                                  <div
                                    key={`${log.at}-${idx}`}
                                    className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                                  >
                                    <div className="flex items-center gap-2">
                                      <span className="w-1.5 h-1.5 rounded-full bg-[#2563EB] shrink-0" />
                                      <span className="font-bold text-[#0F1B33]">{log.action}</span>
                                      {log.ip && (
                                        <span className="text-[11px] font-mono text-[#64748B] bg-[#F8FBFF] px-1.5 py-0.5 rounded">
                                          {log.ip}
                                        </span>
                                      )}
                                    </div>
                                    <span className="text-[11px] text-[#64748B] tabular-nums">
                                      {formatDateTimeVn(log.at)}
                                    </span>
                                  </div>
                                ))
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* ==================== TAB: NHẬT KÝ HOẠT ĐỘNG & CHỐNG PHÁ (CHỈ DÀNH CHO ADMIN GỐC /admin) ==================== */}
        {authType === 'master' && activeTab === 'audit-logs' && (
          <div className="space-y-6">
            {/* 4 Clean Executive KPI Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="rounded-2xl bg-white border border-[#DCE6F5] p-4 shadow-xs">
                <p className="text-[11px] font-bold text-[#64748B] flex items-center gap-1.5">
                  <ScrollText className="w-3.5 h-3.5 text-[#2563EB]" /> Tổng sự kiện ghi nhận
                </p>
                <p className="text-2xl font-black text-[#0F1B33] tabular-nums mt-1.5">
                  {auditStats.total}
                </p>
              </div>

              <div
                className={`rounded-2xl border p-4 shadow-xs ${
                  auditStats.alerts > 0
                    ? 'bg-rose-50/90 border-rose-200'
                    : 'bg-white border-[#DCE6F5]'
                }`}
              >
                <p className="text-[11px] font-bold text-rose-700 flex items-center gap-1.5">
                  <ShieldAlert className="w-3.5 h-3.5" /> Cảnh báo chống phá / Nghi vấn
                </p>
                <p className="text-2xl font-black text-rose-700 tabular-nums mt-1.5 flex items-center gap-2">
                  {auditStats.alerts}
                  {auditStats.alerts > 0 && (
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-pulse" />
                  )}
                </p>
              </div>

              <div className="rounded-2xl bg-amber-50/70 border border-amber-200 p-4 shadow-xs">
                <p className="text-[11px] font-bold text-amber-800 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" /> Hành động Xóa / Nhạy cảm
                </p>
                <p className="text-2xl font-black text-amber-900 tabular-nums mt-1.5">
                  {auditStats.warnings}
                </p>
              </div>

              <div className="rounded-2xl bg-white border border-[#DCE6F5] p-4 shadow-xs">
                <p className="text-[11px] font-bold text-[#64748B] flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5 text-emerald-600" /> Thay đổi Dữ liệu &amp; Lịch trực
                </p>
                <p className="text-2xl font-black text-[#1D4ED8] tabular-nums mt-1.5">
                  {auditStats.dataChanges}
                </p>
              </div>
            </div>

            {/* Filter & Live Audit Timeline Card */}
            <section className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EAF0FA]">
                <div>
                  <h3 className="text-base font-extrabold text-[#0F1B33] flex items-center gap-2">
                    Nhật ký hoạt động &amp; Giám sát chống phá (Chỉ /admin gốc thấy)
                  </h3>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    Tự động ghi lại ai đã sửa/xóa dữ liệu gì, đăng nhập sai mật khẩu/Key, giả mạo Role hoặc xóa hàng loạt bất thường (tự làm mới 15 giây).
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={loadingAudit}
                    onClick={() => loadAuditLogs(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingAudit ? 'animate-spin' : ''}`} />
                    Cập nhật
                  </button>
                  {auditLogs.length > 0 && (
                    <button
                      type="button"
                      disabled={clearingAudit}
                      onClick={handleClearAuditLogs}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-rose-200 hover:bg-rose-50 text-rose-600 text-xs font-bold cursor-pointer disabled:opacity-60"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Làm sạch
                    </button>
                  )}
                </div>
              </div>

              {/* Filter Pills + Role + Search */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'all', label: `Tất cả (${auditStats.total})` },
                      { id: 'alerts', label: `Chống phá (${auditStats.alerts})` },
                      { id: 'warnings', label: `Xóa & Cảnh báo` },
                      { id: 'data', label: `Hiệu suất & Excel` },
                      { id: 'duty', label: `Lịch trực` },
                      { id: 'auth', label: `Đăng nhập` },
                      { id: 'admin', label: `Quản trị` },
                    ] as { id: AuditFilter; label: string }[]
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setAuditFilter(f.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                        auditFilter === f.id
                          ? f.id === 'alerts'
                            ? 'bg-rose-600 text-white'
                            : 'bg-[#0B1528] text-white'
                          : f.id === 'alerts' && auditStats.alerts > 0
                            ? 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100'
                            : 'bg-[#F1F5FD] text-[#475569] hover:bg-[#E2EBFA]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {rolesList.length > 1 && (
                    <select
                      value={auditRoleFilter}
                      onChange={(e) => setAuditRoleFilter(e.target.value)}
                      className="px-3 py-1.5 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] text-xs font-bold text-[#1E293B] outline-none cursor-pointer"
                    >
                      <option value="all">Tất cả Role</option>
                      {rolesList.map((r) => (
                        <option key={r.id} value={r.id}>
                          Role: {r.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={auditSearch}
                      onChange={(e) => setAuditSearch(e.target.value)}
                      placeholder="Tìm người làm, hành động, IP..."
                      className="pl-8 pr-3 py-1.5 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#2563EB] outline-none text-xs w-56"
                    />
                  </div>
                </div>
              </div>

              {auditError && (
                <div className="flex items-center gap-2 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-bold text-rose-700">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{auditError}</span>
                </div>
              )}

              {/* Audit Timeline List */}
              {filteredAuditLogs.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#CBD8EC] bg-[#F8FBFF] p-10 text-center">
                  <ShieldCheck className="w-9 h-9 text-emerald-500 mx-auto mb-2" />
                  <p className="text-sm font-bold text-[#334155]">
                    {auditLogs.length === 0
                      ? 'Chưa có sự kiện nào được ghi nhận'
                      : 'Không có sự kiện nào khớp bộ lọc hiện tại'}
                  </p>
                  <p className="text-xs text-[#64748B] mt-1">
                    Mọi thay đổi dữ liệu, đăng nhập và cảnh báo chống phá trên web sẽ tự động hiển thị trực tiếp tại đây.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[#EEF3FA] rounded-2xl border border-[#E2EAF5] overflow-hidden">
                  {filteredAuditLogs.map((log) => {
                    const isAlert = log.severity === 'alert';
                    const isWarning = log.severity === 'warning';
                    const hasSnapshot = Boolean(log.snapshot);
                    const isSnapOpen = Boolean(expandedAuditIds[log.id]);
                    const isRestoring = restoringAuditId === log.id;
                    const snap = log.snapshot;

                    const snapStaffList =
                      snap?.kind === 'scan'
                        ? snap.scan?.staffSnapshot || []
                        : snap?.kind === 'day'
                          ? snap.day?.staff || []
                          : snap?.kind === 'staff' && snap.staff
                            ? [snap.staff]
                            : [];
                    const snapOverview =
                      snap?.kind === 'scan'
                        ? snap.scan?.overview || null
                        : snap?.kind === 'day'
                          ? snap.day?.overview || null
                          : null;

                    return (
                      <div
                        key={log.id}
                        className={`px-4 py-3.5 space-y-3 transition ${
                          isAlert
                            ? 'bg-rose-50/75 hover:bg-rose-50'
                            : isWarning
                              ? 'bg-amber-50/45 hover:bg-amber-50/70'
                              : 'bg-white hover:bg-[#F8FBFF]'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {isAlert ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold uppercase">
                                  <ShieldAlert className="w-3 h-3" /> Chống phá
                                </span>
                              ) : isWarning ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-extrabold uppercase">
                                  <AlertTriangle className="w-3 h-3" /> Cảnh báo
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EEF4FF] border border-[#C8DCFF] text-[#1D4ED8] text-[10px] font-bold">
                                  Hoạt động
                                </span>
                              )}

                              <span className="text-xs sm:text-sm font-extrabold text-[#0F1B33]">
                                {log.action}
                              </span>

                              {hasSnapshot && (
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                                    log.restoredAt
                                      ? 'bg-sky-50 border-sky-200 text-sky-700'
                                      : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                  }`}
                                >
                                  <CheckCircle2 className="w-3 h-3" />
                                  {log.restoredAt ? 'Đã khôi phục' : 'Đã lưu bản gốc'}
                                </span>
                              )}
                            </div>

                            {log.details && (
                              <p
                                className={`text-xs leading-relaxed ${
                                  isAlert ? 'text-rose-800 font-semibold' : 'text-[#475569]'
                                }`}
                              >
                                {log.details}
                              </p>
                            )}

                            <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] text-[#64748B]">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-bold ${
                                  log.actorType === 'master'
                                    ? 'bg-[#0B1528] text-white'
                                    : log.actorType === 'admin_key'
                                      ? 'bg-violet-50 border border-violet-200 text-violet-700'
                                      : log.actorType === 'user_key'
                                        ? 'bg-sky-50 border border-sky-200 text-sky-700'
                                        : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {log.actorType === 'master' ? (
                                  <Shield className="w-3 h-3" />
                                ) : (
                                  <User className="w-3 h-3" />
                                )}
                                {log.actorName}
                                {log.actorKeyCode ? ` (${log.actorKeyCode})` : ''}
                              </span>

                              {log.roleName && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold">
                                  <Layers className="w-3 h-3 text-[#2563EB]" />
                                  {log.roleName}
                                </span>
                              )}

                              <span className="inline-flex items-center gap-1 font-mono">
                                <Globe className="w-3 h-3" /> {log.ip}
                              </span>

                              <span className="inline-flex items-center gap-1">
                                <MonitorSmartphone className="w-3 h-3" /> {log.device}
                              </span>
                            </div>

                            {/* Action Buttons for Forensic Inspection & 1-Click Restore */}
                            {hasSnapshot && (
                              <div className="flex flex-wrap items-center gap-2 pt-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedAuditIds((prev) => ({
                                      ...prev,
                                      [log.id]: !prev[log.id],
                                    }))
                                  }
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EEF4FF] hover:bg-[#DCE9FF] border border-[#C8DCFF] text-[#1D4ED8] text-[11px] font-extrabold transition cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  {isSnapOpen ? 'Ẩn dữ liệu đã xóa' : 'Xem dữ liệu đã xóa'}
                                </button>
                                <button
                                  type="button"
                                  disabled={isRestoring}
                                  onClick={() => handleRestoreAuditSnapshot(log)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-55 text-white text-[11px] font-extrabold shadow-xs transition cursor-pointer"
                                >
                                  {isRestoring ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <RotateCcw className="w-3.5 h-3.5" />
                                  )}
                                  {log.restoredAt ? 'Khôi phục lần nữa' : 'Khôi phục lại ngay'}
                                </button>
                              </div>
                            )}
                          </div>

                          <div className="sm:text-right shrink-0">
                            <p className="text-[11px] font-bold text-[#334155] tabular-nums">
                              {formatDateTimeVn(log.at)}
                            </p>
                            <p className="text-[10px] text-[#64748B] mt-0.5">
                              {formatRelativeTime(log.at)}
                            </p>
                          </div>
                        </div>

                        {/* Expandable Forensic Deleted-Data Viewer */}
                        {hasSnapshot && isSnapOpen && snap && (
                          <div className="rounded-2xl bg-white border border-[#DCE6F5] p-4 space-y-3 shadow-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#EAF0FA]">
                              <span className="text-xs font-extrabold text-[#0F1B33] flex items-center gap-1.5">
                                <Database className="w-3.5 h-3.5 text-[#2563EB]" />
                                Bản sao dữ liệu gốc trước khi bị xóa
                              </span>
                              {log.restoredAt && (
                                <span className="text-[11px] font-bold text-emerald-700">
                                  Đã khôi phục lúc {formatDateTimeVn(log.restoredAt)}
                                </span>
                              )}
                            </div>

                            {/* Case 1: Scan / Day / Single Staff */}
                            {(snap.kind === 'scan' || snap.kind === 'day' || snap.kind === 'staff') && (
                              <div className="space-y-3">
                                {snapOverview && (
                                  <div className="flex flex-wrap gap-2 text-xs">
                                    <span className="px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-bold tabular-nums">
                                      Ca cứu: {Number(snapOverview.caCuu || 0).toLocaleString('vi-VN')}
                                    </span>
                                    <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 font-bold tabular-nums">
                                      Ca băng: {Number(snapOverview.caBang || 0).toLocaleString('vi-VN')}
                                    </span>
                                    <span className="px-2.5 py-1 rounded-lg bg-[#EEF4FF] border border-[#C8DCFF] text-[#1D4ED8] font-bold tabular-nums">
                                      Viện phí: ${Number(snapOverview.vienPhi || 0).toLocaleString('vi-VN')}
                                    </span>
                                    <span className="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-bold tabular-nums">
                                      Giờ trực: {Number(snapOverview.gioTruc || 0).toLocaleString('vi-VN')} giờ
                                    </span>
                                  </div>
                                )}

                                {snapStaffList.length > 0 ? (
                                  <div className="overflow-x-auto rounded-xl border border-[#E5EDF8] max-h-72 overflow-y-auto">
                                    <table className="w-full text-xs text-left">
                                      <thead className="bg-[#F6F9FD] border-b border-[#E5EDF8] text-[11px] font-bold text-[#64748B] sticky top-0">
                                        <tr>
                                          <th className="px-2.5 py-2 text-center w-10">STT</th>
                                          <th className="px-3 py-2">Họ tên</th>
                                          <th className="px-2 py-2 text-center">Giờ</th>
                                          <th className="px-2 py-2 text-center">Ca cứu</th>
                                          <th className="px-2 py-2 text-center">Băng gạc</th>
                                          <th className="px-3 py-2 text-right">Viện phí</th>
                                          <th className="px-2 py-2 text-center">911</th>
                                          <th className="px-2.5 py-2 text-center">Điểm</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-[#EDF2FA]">
                                        {snapStaffList.map((st, idx) => (
                                          <tr key={`${st.hoTen}-${idx}`} className="hover:bg-[#F8FBFF]">
                                            <td className="px-2.5 py-1.5 text-center font-bold text-[#1D4ED8] tabular-nums">
                                              {idx + 1}
                                            </td>
                                            <td className="px-3 py-1.5 font-bold text-[#0F1B33]">{st.hoTen}</td>
                                            <td className="px-2 py-1.5 text-center tabular-nums">{st.gioCoLuong}</td>
                                            <td className="px-2 py-1.5 text-center font-semibold text-rose-600 tabular-nums">
                                              {st.caCuu}
                                            </td>
                                            <td className="px-2 py-1.5 text-center font-semibold text-emerald-700 tabular-nums">
                                              {st.caBang}
                                            </td>
                                            <td className="px-3 py-1.5 text-right tabular-nums">
                                              ${Number(st.vienPhi || 0).toLocaleString('vi-VN')}
                                            </td>
                                            <td className="px-2 py-1.5 text-center tabular-nums">{st.cuoc911}</td>
                                            <td className="px-2.5 py-1.5 text-center font-extrabold text-[#1D4ED8] tabular-nums">
                                              {st.diem}
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                ) : (
                                  <p className="text-xs text-[#64748B]">
                                    Bản ghi này không có dòng nhân sự chi tiết (chỉ có thông tin tổng quan).
                                  </p>
                                )}
                              </div>
                            )}

                            {/* Case 2: Deleted Duty Schedule (Hospital or Bar) */}
                            {snap.kind === 'duty' && snap.schedule && (
                              <div className="space-y-2 text-xs">
                                <p className="font-bold text-[#0F1B33]">
                                  Lịch trực {snap.dutyKind === 'bar' ? 'Trạm Quán Bar' : 'Bệnh viện'} ngày{' '}
                                  {formatExpiryDate(snap.date || snap.schedule.date || null)}
                                </p>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                  {Object.entries(snap.schedule.slots || {}).map(([shiftId, names]) => (
                                    <div
                                      key={shiftId}
                                      className="rounded-xl bg-[#F8FBFF] border border-[#E5EDF8] px-3 py-1.5 flex items-center justify-between gap-2"
                                    >
                                      <span className="font-extrabold text-[#1D4ED8] uppercase">{shiftId}</span>
                                      <span className="font-semibold text-[#0F1B33] text-right">
                                        {Array.isArray(names) ? names.join(', ') : ''}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* Case 3: Deleted Excel Roster */}
                            {snap.kind === 'excel' && snap.excelFilter && (
                              <div className="space-y-2 text-xs">
                                <p className="font-bold text-[#0F1B33]">
                                  Danh sách Excel cũ ({snap.excelFilter.names?.length || 0} tên):
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                  {(snap.excelFilter.names || []).map((n, i) => (
                                    <span
                                      key={`${n}-${i}`}
                                      className="px-2 py-0.5 rounded-lg bg-[#F1F5FD] border border-[#DCE6F5] font-semibold text-[#0F1B33]"
                                    >
                                      {i + 1}. {n}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* Case 4: Reset All Role Data */}
                            {snap.kind === 'reset_all' && (
                              <div className="space-y-2 text-xs">
                                <p className="font-bold text-[#0F1B33]">
                                  Đã sao lưu trước khi xóa trắng: {snap.daysCount || 0} ngày hiệu suất &amp;{' '}
                                  {snap.scansCount || 0} bản ghi lịch sử AI.
                                </p>
                                {snap.days && Object.keys(snap.days).length > 0 && (
                                  <div className="flex flex-wrap gap-1.5">
                                    {Object.entries(snap.days).map(([dKey, dVal]) => (
                                      <span
                                        key={dKey}
                                        className="px-2.5 py-1 rounded-lg bg-[#F1F5FD] border border-[#DCE6F5] font-bold text-[#1D4ED8]"
                                      >
                                        {formatExpiryDate(dKey)} ({dVal?.staff?.length || 0} nhân sự)
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* ==================== TAB 3: GỬI THÔNG BÁO ĐẾN HỘP THƯ NGƯỜI DÙNG ==================== */}
        {activeTab === 'notifications' && (
          <div className="space-y-6">
            {/* Compose Notification Card */}
            <section className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs p-6 space-y-5">
              <div className="flex items-center gap-3 pb-4 border-b border-[#EAF0FA]">
                <div className="w-10 h-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center">
                  <Megaphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-[#0F1B33]">
                    Gửi thông báo đến Hộp thư người dùng
                  </h3>
                  <p className="text-xs text-[#64748B]">
                    Thông báo sẽ xuất hiện ngay trong biểu tượng chuông / Hộp thư của người dùng và đồng bộ qua Supabase Cloud
                  </p>
                </div>
              </div>

              <form onSubmit={handleSendNotification} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="md:col-span-2">
                    <label className="block text-xs font-bold text-[#1E293B] mb-1.5">
                      Tiêu đề thông báo *
                    </label>
                    <input
                      type="text"
                      required
                      value={notifTitle}
                      onChange={(e) => setNotifTitle(e.target.value)}
                      placeholder="VD: Thông báo chốt hiệu suất ca tối hôm nay..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-indigo-600 outline-none text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#1E293B] mb-1.5">
                      Mức độ ưu tiên
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'normal', label: 'Thường', active: 'bg-[#2563EB] text-white border-[#2563EB]' },
                          { id: 'important', label: 'Quan trọng', active: 'bg-amber-500 text-white border-amber-500' },
                          { id: 'urgent', label: 'Khẩn cấp', active: 'bg-rose-600 text-white border-rose-600' },
                        ] as { id: NotificationPriority; label: string; active: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setNotifPriority(opt.id)}
                          className={`py-2.5 px-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                            notifPriority === opt.id
                              ? opt.active
                              : 'bg-white text-[#475569] border-[#CBD8EC] hover:bg-[#F8FBFF]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1E293B] mb-1.5">
                    Nội dung chi tiết *
                  </label>
                  <textarea
                    required
                    rows={4}
                    value={notifMessage}
                    onChange={(e) => setNotifMessage(e.target.value)}
                    placeholder="Nhập nội dung thông báo gửi đến hộp thư người dùng..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-indigo-600 outline-none text-sm resize-y"
                  />
                </div>

                {/* Target Recipients */}
                <div className="space-y-2.5">
                  <label className="block text-xs font-bold text-[#1E293B]">
                    Gửi đến hộp thư của ai?
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setNotifTargetType('all')}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        notifTargetType === 'all'
                          ? 'bg-[#0B1528] text-white border-[#0B1528]'
                          : 'bg-white text-[#475569] border-[#CBD8EC] hover:bg-[#F8FBFF]'
                      }`}
                    >
                      <Users className="w-3.5 h-3.5" /> Tất cả người dùng
                    </button>
                    <button
                      type="button"
                      onClick={() => setNotifTargetType('keys')}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        notifTargetType === 'keys'
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-[#475569] border-[#CBD8EC] hover:bg-[#F8FBFF]'
                      }`}
                    >
                      <KeyRound className="w-3.5 h-3.5" /> Chọn từng người dùng (Key cụ thể)
                    </button>
                  </div>

                  {notifTargetType === 'keys' && (
                    <div className="rounded-2xl bg-[#F8FBFF] border border-[#DCE6F5] p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-[#334155]">
                          Đã chọn {notifSelectedKeyIds.length}/{keysList.length} Key
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setNotifSelectedKeyIds(keysList.map((k) => k.id))}
                            className="text-[#2563EB] font-bold hover:underline cursor-pointer"
                          >
                            Chọn tất cả
                          </button>
                          <button
                            type="button"
                            onClick={() => setNotifSelectedKeyIds([])}
                            className="text-[#64748B] font-bold hover:underline cursor-pointer"
                          >
                            Bỏ chọn
                          </button>
                        </div>
                      </div>
                      {keysList.length === 0 ? (
                        <p className="text-xs text-[#64748B]">
                          Chưa có Key nào trong hệ thống. Hãy tạo Key ở tab &quot;Tạo &amp; Cấp Key&quot; hoặc chọn gửi &quot;Tất cả người dùng&quot;.
                        </p>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {keysList.map((k) => {
                            const checked = notifSelectedKeyIds.includes(k.id);
                            return (
                              <button
                                key={k.id}
                                type="button"
                                onClick={() => handleToggleNotifTargetKey(k.id)}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                                  checked
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                    : 'bg-white text-[#334155] border-[#CBD8EC] hover:bg-[#EEF4FF]'
                                }`}
                              >
                                <span>{k.label}</span>
                                <span
                                  className={`font-mono text-[10px] ${
                                    checked ? 'text-indigo-200' : 'text-[#64748B]'
                                  }`}
                                >
                                  ({k.code})
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {notifError && (
                  <div className="flex items-center gap-2 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-bold text-rose-700">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{notifError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={sendingNotif}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-bold shadow-sm transition cursor-pointer"
                >
                  {sendingNotif ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Đang gửi thông báo...
                    </>
                  ) : (
                    <>
                      <Send className="w-4 h-4" /> Gửi thông báo vào Hộp thư
                    </>
                  )}
                </button>
              </form>
            </section>

            {/* Sent Notifications History & Read Receipts */}
            <section className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EAF0FA]">
                <div>
                  <h3 className="text-base font-extrabold text-[#0F1B33]">
                    Thông báo đã gửi ({notificationsList.length})
                  </h3>
                  <p className="text-xs text-[#64748B]">
                    Theo dõi ai đã mở đọc trong hộp thư hoặc thu hồi thông báo bất cứ lúc nào
                  </p>
                </div>
                <button
                  type="button"
                  disabled={loadingNotifs}
                  onClick={() => loadNotifications(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#CBD8EC] hover:bg-[#F8FBFF] text-xs font-bold text-[#334155] cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingNotifs ? 'animate-spin' : ''}`} /> Làm mới
                </button>
              </div>

              {notificationsList.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#CBD8EC] bg-[#F8FBFF] p-8 text-center">
                  <Bell className="w-8 h-8 text-[#94A3B8] mx-auto mb-2" />
                  <p className="text-sm font-bold text-[#334155]">Chưa gửi thông báo nào</p>
                  <p className="text-xs text-[#64748B] mt-1">
                    Soạn tiêu đề và nội dung ở khung phía trên để gửi đến hộp thư người dùng.
                  </p>
                </div>
              ) : (
                <div className="space-y-3.5">
                  {notificationsList.map((n) => (
                    <div
                      key={n.id}
                      className={`rounded-2xl border p-4 space-y-2.5 ${
                        n.priority === 'urgent'
                          ? 'bg-rose-50/40 border-rose-200'
                          : n.priority === 'important'
                            ? 'bg-amber-50/40 border-amber-200'
                            : 'bg-[#F8FBFF]/70 border-[#DCE6F5]'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {n.priority === 'urgent' ? (
                              <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold uppercase">
                                Khẩn cấp
                              </span>
                            ) : n.priority === 'important' ? (
                              <span className="px-2 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-extrabold uppercase">
                                Quan trọng
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full bg-[#2563EB] text-white text-[10px] font-extrabold uppercase">
                                Thông báo
                              </span>
                            )}
                            <span className="text-sm font-extrabold text-[#0F1B33]">{n.title}</span>
                          </div>
                          <p className="text-[11px] text-[#64748B]">
                            Gửi bởi <strong className="text-[#334155]">{n.senderLabel}</strong> lúc{' '}
                            {formatDateTimeVn(n.createdAt)} • Người nhận:{' '}
                            <strong className="text-[#1D4ED8]">
                              {n.targetType === 'all'
                                ? 'Tất cả người dùng'
                                : n.targetLabels.join(', ')}
                            </strong>
                          </p>
                        </div>

                        <button
                          type="button"
                          disabled={busyNotifId === n.id}
                          onClick={() => handleDeleteNotification(n)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Thu hồi
                        </button>
                      </div>

                      <p className="text-xs sm:text-sm text-[#1E293B] whitespace-pre-line bg-white/80 rounded-xl border border-[#E6EEF8] px-3.5 py-2.5">
                        {n.message}
                      </p>

                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#475569]">
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 font-bold">
                          <Eye className="w-3 h-3" /> Đã đọc: {n.readCount} người
                        </span>
                        {n.readList.length > 0 && (
                          <span className="text-[#64748B]">
                            ({n.readList.map((r) => `${r.label} - ${formatRelativeTime(r.readAt)}`).join(' • ')})
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* ==================== TAB 4: ĐÁM MÂY SUPABASE (CHỈ DÀNH CHO ADMIN GỐC /admin) ==================== */}
        {authType === 'master' && activeTab === 'cloud' && (
          <div className="space-y-6">
            {/* Stats Summary */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="rounded-2xl bg-white border border-[#DCE6F5] p-5">
                <p className="text-xs font-semibold text-[#64748B]">Số ngày đang lưu dữ liệu</p>
                <p className="text-2xl font-extrabold text-[#0F1B33] tabular-nums mt-1">
                  {availableDates.length} ngày
                </p>
              </div>
              <div className="rounded-2xl bg-white border border-[#DCE6F5] p-5">
                <p className="text-xs font-semibold text-[#64748B]">Bản ghi lịch sử AI</p>
                <p className="text-2xl font-extrabold text-[#1D4ED8] tabular-nums mt-1">
                  {db?.scanHistory?.length ?? 0} bản ghi
                </p>
              </div>
              <div className="rounded-2xl bg-white border border-[#DCE6F5] p-5">
                <p className="text-xs font-semibold text-[#64748B]">Danh sách Excel theo STT</p>
                <p className="text-2xl font-extrabold text-emerald-700 tabular-nums mt-1">
                  {db?.excelFilter?.names?.length ?? 0} tên
                </p>
              </div>
            </div>

            {/* Supabase Cloud Console */}
            <section className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#EAF0FA]">
                <div className="flex items-center gap-3">
                  <div
                    className={`w-10 h-10 rounded-2xl text-white flex items-center justify-center ${
                      isConnected ? 'bg-emerald-600' : 'bg-[#2563EB]'
                    }`}
                  >
                    <Cloud className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-extrabold text-[#0F1B33]">Quản lý Đám mây Supabase</h3>
                    <p className="text-xs text-[#64748B]">
                      Chỉ hiển thị trong trang /admin — người dùng thường chỉ thấy dữ liệu được lưu an toàn trong Lịch sử
                    </p>
                  </div>
                </div>
                <a
                  href="https://supabase.com/dashboard"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#2563EB] hover:underline"
                >
                  Mở Supabase Dashboard <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              {isConnected ? (
                <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-extrabold text-emerald-900">
                        Đang kết nối Đám mây Supabase
                      </p>
                      <p className="text-xs text-emerald-700 font-mono mt-0.5">{adminCloud?.url}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={syncing}
                      onClick={handlePushNow}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition cursor-pointer disabled:opacity-60"
                    >
                      {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                      Đồng bộ ngay
                    </button>
                    {adminCloud?.source !== 'env' && (
                      <button
                        type="button"
                        onClick={handleDisconnect}
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-bold transition cursor-pointer"
                      >
                        <Unplug className="w-3.5 h-3.5" /> Ngắt
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl bg-[#F6F9FE] border border-[#DCE6F5] p-4 flex items-center gap-2.5 text-xs text-[#475569]">
                  <CloudOff className="w-4 h-4 shrink-0" />
                  <span>Hiện đang lưu cục bộ trên máy (db.json). Điền thông tin Supabase bên dưới để kích hoạt lưu đám mây.</span>
                </div>
              )}

              {/* SQL Schema Helper */}
              <div className="rounded-2xl bg-[#F8FBFF] border border-[#DCE6F5] p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#0F1B33]">
                    <Database className="w-4 h-4 text-emerald-600" />
                    Mã SQL khởi tạo bảng &amp; Policy RLS trên Supabase
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopySql}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0B1528] text-white text-xs font-bold cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" /> Sao chép SQL
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowSql((v) => !v)}
                      className="px-3 py-1.5 rounded-xl bg-white border border-[#CBD8EC] text-xs font-bold text-[#334155] cursor-pointer"
                    >
                      {showSql ? 'Ẩn SQL' : 'Xem SQL'}
                    </button>
                  </div>
                </div>
                {showSql && (
                  <pre className="p-3 rounded-xl bg-[#0B1528] text-sky-100 text-[11px] font-mono overflow-x-auto max-h-52">
                    {schemaSql}
                  </pre>
                )}
              </div>

              {/* Connect Form */}
              <form onSubmit={handleConnect} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-[#1E293B] mb-1.5">
                      Supabase Project URL *
                    </label>
                    <input
                      type="url"
                      required
                      value={url}
                      onChange={(e) => setUrl(e.target.value)}
                      placeholder="https://xxxxxxxxxxxx.supabase.co"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-emerald-600 outline-none text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#1E293B] mb-1.5">
                      Supabase API Key *
                    </label>
                    <input
                      type="password"
                      required
                      value={key}
                      onChange={(e) => setKey(e.target.value)}
                      placeholder="sb_publishable_... hoặc eyJhbG..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-emerald-600 outline-none text-sm font-mono"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs font-semibold text-[#334155] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pushLocal}
                    onChange={(e) => setPushLocal(e.target.checked)}
                    className="accent-emerald-600 rounded"
                  />
                  <span>Đẩy toàn bộ dữ liệu &amp; danh sách tên Excel hiện có lên Supabase ngay khi kết nối</span>
                </label>

                {cloudError && (
                  <div className="flex items-start gap-2 rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs text-rose-700 font-semibold">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{cloudError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={connecting}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-bold shadow-sm transition cursor-pointer"
                >
                  {connecting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Đang kết nối...
                    </>
                  ) : (
                    <>
                      <Cloud className="w-4 h-4" /> Lưu cấu hình &amp; Đồng bộ Supabase
                    </>
                  )}
                </button>
              </form>
            </section>
          </div>
        )}

        {/* ==================== TAB 4: BẢO MẬT & DỮ LIỆU (CHỈ DÀNH CHO ADMIN GỐC /admin) ==================== */}
        {authType === 'master' && activeTab === 'security' && (
          <div className="space-y-6">
            {/* Change Admin Password Card (Only Master Admin) */}
            <section className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs p-6 space-y-4">
              <div className="flex items-center gap-3 pb-3 border-b border-[#EAF0FA]">
                <div className="w-10 h-10 rounded-2xl bg-[#0B1528] text-amber-400 flex items-center justify-center">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-[#0F1B33]">Đổi mật khẩu Admin</h3>
                  <p className="text-xs text-[#64748B]">
                    Đổi mật khẩu đăng nhập trang /admin (được mã hóa an toàn bằng scrypt trên máy chủ)
                  </p>
                </div>
              </div>

              <form onSubmit={handleChangePassword} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-[#1E293B] mb-1.5">
                      Mật khẩu hiện tại
                    </label>
                    <input
                      type="password"
                      required
                      value={currentPass}
                      onChange={(e) => setCurrentPass(e.target.value)}
                      placeholder="Nhập mật khẩu cũ..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#2563EB] outline-none text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#1E293B] mb-1.5">
                      Mật khẩu mới (tối thiểu 4 ký tự)
                    </label>
                    <input
                      type="password"
                      required
                      value={newPass}
                      onChange={(e) => setNewPass(e.target.value)}
                      placeholder="Nhập mật khẩu Admin mới..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#2563EB] outline-none text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#1E293B] mb-1.5">
                      Nhập lại mật khẩu mới
                    </label>
                    <input
                      type="password"
                      required
                      value={confirmPass}
                      onChange={(e) => setConfirmPass(e.target.value)}
                      placeholder="Nhập lại lần nữa để xác nhận..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#2563EB] outline-none text-sm"
                    />
                  </div>
                </div>

                {passMsg && (
                  <div
                    className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold border ${
                      passMsg.ok
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : 'bg-rose-50 border-rose-200 text-rose-700'
                    }`}
                  >
                    {passMsg.ok ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0" />
                    )}
                    <span>{passMsg.text}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={changingPass}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0B1528] hover:bg-[#162747] disabled:opacity-60 text-white text-sm font-bold shadow-sm transition cursor-pointer"
                >
                  {changingPass ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                  {changingPass ? 'Đang cập nhật...' : 'Cập nhật mật khẩu Admin'}
                </button>
              </form>
            </section>

            {/* Full System Backup & Restore Card (Master-Only) */}
            <section className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#2563EB] to-[#0EA5E9] text-white flex items-center justify-center shrink-0">
                    <Database className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-extrabold text-[#0F1B33]">
                      Sao lưu &amp; Khôi phục toàn hệ thống (.json)
                    </h3>
                    <p className="text-xs text-[#64748B]">
                      Chỉ Admin gốc (/admin) mới có quyền tải toàn bộ Role, Key, Lịch sử AI, Hiệu suất &amp; Lịch trực về 1 file dự phòng duy nhất.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <a
                    href={getAdminBackupDownloadUrl()}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-extrabold shadow-xs transition"
                  >
                    <Download className="w-4 h-4" /> Tải file Backup (.json)
                  </a>
                  <input
                    ref={backupFileInputRef}
                    type="file"
                    accept="application/json,.json"
                    className="hidden"
                    onChange={handleRestoreBackupFile}
                  />
                  <button
                    type="button"
                    disabled={restoringBackup}
                    onClick={() => backupFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white border border-[#CBD8EC] hover:border-[#2563EB] text-[#0F1B33] text-xs font-extrabold transition cursor-pointer disabled:opacity-55"
                  >
                    {restoringBackup ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#2563EB]" />
                    ) : (
                      <UploadCloud className="w-4 h-4 text-[#2563EB]" />
                    )}
                    {restoringBackup ? 'Đang khôi phục...' : 'Khôi phục từ Backup'}
                  </button>
                </div>
              </div>

              {restoreMsg && (
                <div
                  className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold border ${
                    restoreMsg.ok
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      : 'bg-rose-50 border-rose-200 text-rose-700'
                  }`}
                >
                  {restoreMsg.ok ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{restoreMsg.text}</span>
                </div>
              )}
            </section>

            {/* Danger Zone — Reset all days/history (Only Master Admin) */}
            <section className="rounded-3xl bg-white border border-rose-200 p-6 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-extrabold text-rose-700">
                  Vùng nguy hiểm (Chỉ dành cho Admin gốc /admin)
                </h3>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Xóa trắng toàn bộ dữ liệu hiệu suất các ngày và lịch sử AI của Role đang chọn (giữ nguyên danh sách tên Excel).
                </p>
              </div>
              <button
                type="button"
                disabled={clearing}
                onClick={handleResetAllData}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-bold transition cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {clearing ? 'Đang xóa...' : 'Xóa trắng dữ liệu các ngày'}
              </button>
            </section>
          </div>
        )}

        {/* ==================== TAB: MASTER-ONLY 3D WALLPAPER STUDIO ==================== */}
        {activeTab === 'wallpapers' && authType === 'master' && (
          <div className="space-y-6">
            <section className="ems-wp-glass rounded-3xl bg-white border border-[#DCE6F5] shadow-xs p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#EAF0FA]">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-sky-500 via-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-sky-500/25 shrink-0">
                    <ImageIcon className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-extrabold text-[#0F1B33]">
                      Kho Hình Nền 3D Cao Cấp (Chỉ /admin gốc thấy &amp; cấp cho Key)
                    </h3>
                    <p className="text-xs text-[#64748B]">
                      {KEY_WALLPAPER_LIST.length - 1} mẫu nền 3D chuyển động theo chiều sâu chất lượng cao • Kính mờ chuyên nghiệp giữ rõ 100% chữ &amp; số liệu ở cả Sáng và Tối
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {previewWallpaper && (
                    <button
                      type="button"
                      onClick={() => setPreviewWallpaper(null)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-extrabold cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" /> Tắt xem thử toàn màn hình
                    </button>
                  )}
                </div>
              </div>

              {/* Live 3D Animated Gallery Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {KEY_WALLPAPER_LIST.filter((wp) => wp.id !== 'none').map((wp) => {
                  const isSelected = studioSelectedWallpaper === wp.id;
                  const isPreviewing = previewWallpaper === wp.id;
                  const assignedCount = keysList.filter(
                    (k) => (k.wallpaper || 'none') === wp.id
                  ).length;

                  return (
                    <div
                      key={wp.id}
                      onClick={() => setStudioSelectedWallpaper(wp.id)}
                      className={`group rounded-2xl overflow-hidden border transition cursor-pointer flex flex-col justify-between bg-[#081022] ${
                        isSelected
                          ? 'border-sky-400 ring-2 ring-sky-400/40 shadow-lg shadow-sky-500/15'
                          : 'border-[#CBD8EC] hover:border-sky-400/70'
                      }`}
                    >
                      {/* Live 3D Mini Canvas Viewport */}
                      <div className={`relative h-36 overflow-hidden bg-gradient-to-br ${wp.previewGradient}`}>
                        <KeyWallpaperLayer wallpaper={wp.id} contained forceDark />
                        <div className="absolute inset-0 bg-gradient-to-t from-[#081022] via-transparent to-transparent pointer-events-none" />
                        <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-[10px] font-extrabold text-sky-200">
                            {wp.tag}
                          </span>
                        </div>
                        {assignedCount > 0 && (
                          <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-full bg-emerald-500/90 text-white text-[10px] font-extrabold shadow-xs">
                            {assignedCount} Key
                          </span>
                        )}
                      </div>

                      {/* Card Info & Quick Preview */}
                      <div className="p-3.5 space-y-2.5 bg-[#0B1528] text-white flex-1 flex flex-col justify-between">
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-extrabold text-white truncate">
                              {wp.shortLabel}
                            </p>
                            {isSelected && (
                              <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0" />
                            )}
                          </div>
                          <p className="text-[11px] text-slate-300 leading-relaxed mt-1 line-clamp-2">
                            {wp.subtitle}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setStudioSelectedWallpaper(wp.id);
                            setPreviewWallpaper(isPreviewing ? null : wp.id);
                          }}
                          className={`w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-xl text-[11px] font-extrabold transition cursor-pointer ${
                            isPreviewing
                              ? 'bg-rose-500/25 border border-rose-400/50 text-rose-200 hover:bg-rose-500/35'
                              : 'bg-white/10 hover:bg-sky-500/30 border border-white/15 text-sky-100'
                          }`}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          {isPreviewing ? 'Đang xem thử (Tắt)' : 'Xem thử toàn màn hình'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* 1-Click Assign Selected 3D Wallpaper to Any Key */}
            <section className="ems-wp-glass rounded-3xl bg-white border border-[#DCE6F5] shadow-xs p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EAF0FA]">
                <div>
                  <h3 className="text-base font-extrabold text-[#0F1B33] flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[#2563EB]" />
                    Cấp Hình nền 3D cho từng Key ({keysList.length} Key)
                  </h3>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    Đang chọn mẫu:{' '}
                    <strong className="text-[#1D4ED8]">
                      {getKeyWallpaperTheme(studioSelectedWallpaper).label}
                    </strong>{' '}
                    — bấm nút &quot;Cấp mẫu này&quot; hoặc chọn trực tiếp ở từng Key bên dưới
                  </p>
                </div>
                <button
                  type="button"
                  disabled={loadingKeys}
                  onClick={() => loadKeys(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#CBD8EC] hover:bg-[#F8FBFF] text-xs font-bold text-[#334155] cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingKeys ? 'animate-spin' : ''}`} /> Làm mới
                </button>
              </div>

              {keysList.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#CBD8EC] bg-[#F8FBFF] p-8 text-center text-xs text-[#64748B]">
                  Chưa có Key nào — hãy sang tab <strong>Tạo &amp; Cấp Key</strong> để tạo Key trước.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {keysList.map((item) => {
                    const busy = busyKeyId === item.id;
                    const curWp = getKeyWallpaperTheme(item.wallpaper);
                    const hasThisSelected = (item.wallpaper || 'none') === studioSelectedWallpaper;

                    return (
                      <div
                        key={item.id}
                        className="rounded-2xl border border-[#DCE6F5] bg-[#F8FBFF] p-4 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-extrabold text-[#0F1B33] truncate">
                              {item.label}
                            </span>
                            <span className="font-mono text-[11px] font-bold text-[#64748B]">
                              {item.code}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${curWp.badgeClass}`}
                            >
                              <span
                                className="w-2 h-2 rounded-full"
                                style={{ backgroundColor: curWp.accentHex }}
                              />
                              {curWp.shortLabel}
                            </span>
                            {item.workspaceRole?.name && (
                              <span className="text-[10px] font-bold text-[#64748B]">
                                • Role: {item.workspaceRole.name}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <select
                            disabled={busy}
                            value={item.wallpaper || 'none'}
                            onChange={(e) =>
                              handleChangeKeyWallpaper(item, e.target.value as KeyWallpaperId)
                            }
                            className="px-2.5 py-1.5 rounded-xl bg-white border border-[#CBD8EC] text-xs font-bold text-[#0F1B33] outline-none cursor-pointer disabled:opacity-50"
                          >
                            {KEY_WALLPAPER_LIST.map((wp) => (
                              <option key={wp.id} value={wp.id}>
                                {wp.shortLabel}
                              </option>
                            ))}
                          </select>

                          <button
                            type="button"
                            disabled={busy || hasThisSelected}
                            onClick={() => handleChangeKeyWallpaper(item, studioSelectedWallpaper)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-extrabold transition cursor-pointer disabled:opacity-50 ${
                              hasThisSelected
                                ? 'bg-emerald-50 border border-emerald-200 text-emerald-700'
                                : 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white'
                            }`}
                          >
                            {hasThisSelected ? 'Đang dùng' : 'Cấp mẫu này'}
                          </button>

                          {(item.wallpaper || 'none') !== 'none' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleChangeKeyWallpaper(item, 'none')}
                              title="Gỡ hình nền 3D về mặc định"
                              className="p-1.5 rounded-xl bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer disabled:opacity-50"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* ==================== MASTER-ONLY TAB: DISCORD DUTY BOT AI ==================== */}
        {authType === 'master' && activeTab === 'discord-bot' && (
          <div className="space-y-6">
            {/* Live Status Header */}
            <section className="rounded-3xl bg-gradient-to-r from-[#0F172A] via-[#1E1B4B] to-[#312E81] text-white p-6 shadow-md flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-4 max-w-2xl">
                <div className="w-12 h-12 rounded-2xl bg-[#5865F2] text-white flex items-center justify-center shrink-0 shadow-lg shadow-[#5865F2]/30">
                  <Bot className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg sm:text-xl font-extrabold tracking-tight">
                      Bot AI Đăng ký Lịch trực Discord
                    </h2>
                    {botStatus.status === 'online' ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-xs font-extrabold">
                        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                        Online • {botStatus.botTag} ({botStatus.guildCount} server)
                      </span>
                    ) : botStatus.status === 'connecting' ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-200 text-xs font-extrabold">
                        <Loader2 className="w-3 h-3 animate-spin" /> Đang kết nối...
                      </span>
                    ) : botStatus.status === 'error' ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-500/20 border border-rose-400/40 text-rose-200 text-xs font-extrabold">
                        <AlertCircle className="w-3 h-3" /> Lỗi kết nối
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/10 border border-white/20 text-slate-300 text-xs font-bold">
                        Đang tắt
                      </span>
                    )}
                  </div>
                  <p className="text-xs sm:text-sm text-slate-300">
                    Bác sĩ nhắn tên + giờ lên kênh Discord của Khoa → Bot AI tự nhận diện, giữ ca theo luật{' '}
                    <strong className="text-white">ai đăng ký trước là của người đó</strong>, hỗ trợ{' '}
                    <code className="px-1.5 py-0.5 rounded bg-white/10 text-sky-200">!thay</code> và{' '}
                    <code className="px-1.5 py-0.5 rounded bg-white/10 text-rose-200">!huy</code>, tự đồng bộ thẳng lên Web &amp; Lịch Quán Bar (+7 ngày).
                  </p>
                  {botStatus.messagesHandled > 0 && (
                    <p className="text-[11px] text-emerald-300/90 pt-0.5">
                      Đã xử lý {botStatus.messagesHandled} lượt • Gần nhất: {botStatus.lastEventSummary}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={botLoading}
                  onClick={() => loadDiscordBot(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-bold text-white transition cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${botLoading ? 'animate-spin' : ''}`} />
                  Làm mới
                </button>
                {botHasToken && botEnabled && (
                  <button
                    type="button"
                    disabled={botReconnecting}
                    onClick={handleReconnectDiscordBot}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] text-xs font-extrabold text-white shadow-sm transition cursor-pointer disabled:opacity-50"
                  >
                    {botReconnecting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Zap className="w-3.5 h-3.5" />
                    )}
                    Kết nối lại Bot
                  </button>
                )}
              </div>
            </section>

            {(botError || botStatus.lastError) && (
              <div className="flex items-start gap-2.5 rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-bold text-rose-700">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{botError || botStatus.lastError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left (7 cols): Config Form */}
              <form
                onSubmit={handleSaveDiscordBot}
                className="lg:col-span-7 rounded-3xl bg-white border border-[#DCE6F5] p-6 shadow-xs space-y-5"
              >
                <div className="flex items-center justify-between gap-3 border-b border-[#EAF0FA] pb-4">
                  <div>
                    <h3 className="text-base font-extrabold text-[#0F1B33]">
                      Cấu hình kết nối Bot Discord (Chỉ /admin gốc)
                    </h3>
                    <p className="text-xs text-[#64748B] mt-0.5">
                      Lưu bảo mật trên Supabase Cloud — tự động khởi động lại khi máy chủ bật
                    </p>
                  </div>

                  <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                    <span className="text-xs font-extrabold text-[#1E293B]">
                      {botEnabled ? 'Đang BẬT' : 'Đang TẮT'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setBotEnabled((v) => !v)}
                      className={`relative w-12 h-6 rounded-full transition cursor-pointer ${
                        botEnabled ? 'bg-emerald-500' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                          botEnabled ? 'translate-x-6' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </label>
                </div>

                {/* Bot Token */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-extrabold text-[#1E293B]">
                      Discord Bot Token *
                    </label>
                    {botHasToken && (
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-mono font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-lg">
                          Đã lưu: {botTokenMasked}
                        </span>
                        <button
                          type="button"
                          onClick={handleClearDiscordBotToken}
                          className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                        >
                          Xóa Token
                        </button>
                      </div>
                    )}
                  </div>
                  <input
                    type="password"
                    value={botTokenInput}
                    onChange={(e) => setBotTokenInput(e.target.value)}
                    placeholder={
                      botHasToken
                        ? 'Để trống để giữ nguyên Token hiện tại, hoặc dán Token mới để thay...'
                        : 'Dán Discord Bot Token từ discord.com/developers/applications...'
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#5865F2] outline-none text-xs font-mono"
                  />
                </div>

                {/* Listening Mode */}
                <div className="space-y-2">
                  <label className="block text-xs font-extrabold text-[#1E293B]">
                    Chế độ nhận tin nhắn trong kênh trực
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setBotMode('free_chat')}
                      className={`text-left p-3.5 rounded-2xl border transition cursor-pointer ${
                        botMode === 'free_chat'
                          ? 'bg-[#5865F2]/15 border-[#5865F2] ring-2 ring-[#5865F2]/25'
                          : 'bg-[#F8FBFF] border-[#DCE6F5] hover:bg-white'
                      }`}
                    >
                      <p className="text-xs font-extrabold text-[#0F1B33]">
                        ✨ Nhắn tự do + Lệnh AI (Khuyên dùng)
                      </p>
                      <p className="text-[11px] text-[#64748B] mt-1">
                        Chỉ cần nhắn <code>Ponie Sweetie 20h-22h</code> là Bot tự hiểu &amp; điền ngay, vẫn hỗ trợ đầy đủ <code>!thay</code>, <code>!huy</code>, <code>!lich</code>.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setBotMode('prefix_only')}
                      className={`text-left p-3.5 rounded-2xl border transition cursor-pointer ${
                        botMode === 'prefix_only'
                          ? 'bg-[#5865F2]/15 border-[#5865F2] ring-2 ring-[#5865F2]/25'
                          : 'bg-[#F8FBFF] border-[#DCE6F5] hover:bg-white'
                      }`}
                    >
                      <p className="text-xs font-extrabold text-[#0F1B33]">
                        ⌨️ Chỉ nhận theo đầu lệnh (!truc / !thay / !huy)
                      </p>
                      <p className="text-[11px] text-[#64748B] mt-1">
                        Dùng khi kênh trực hay có người trò chuyện qua lại và bạn chỉ muốn Bot phản hồi khi gõ dấu <code>!</code>.
                      </p>
                    </button>
                  </div>
                </div>

                {/* Optional Manager Allowlist */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-extrabold text-[#1E293B]">
                    Giới hạn ID Role / ID User Discord được dùng lệnh <code>!thay</code> &amp; <code>!huy</code> (tùy chọn)
                  </label>
                  <input
                    type="text"
                    value={botManagerIdsText}
                    onChange={(e) => setBotManagerIdsText(e.target.value)}
                    placeholder="Để trống = Ai trong kênh trực cũng dùng được !thay & !huy • Hoặc dán ID cách nhau dấu phẩy"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#5865F2] outline-none text-xs font-mono"
                  />
                </div>

                {/* Optional Gemini API Key for Bot AI */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-extrabold text-[#1E293B]">
                      Gemini API Key riêng cho Bot hiểu câu tự nhiên (tùy chọn)
                    </label>
                    {botHasGeminiKey ? (
                      <span className="text-[11px] font-mono font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-lg">
                        Đã lưu: {botGeminiKeyMasked}
                      </span>
                    ) : botHasEnvGeminiKey ? (
                      <span className="text-[11px] font-bold text-sky-700 bg-sky-50 border border-sky-200 px-2 py-0.5 rounded-lg">
                        Đang dùng Key máy chủ sẵn có
                      </span>
                    ) : null}
                  </div>
                  <input
                    type="password"
                    value={botGeminiKeyInput}
                    onChange={(e) => setBotGeminiKeyInput(e.target.value)}
                    placeholder="Để trống nếu máy chủ đã có sẵn GEMINI_API_KEY (các lệnh chuẩn vẫn chạy 0ms không cần AI)"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#5865F2] outline-none text-xs font-mono"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <p className="text-[11px] text-[#64748B]">
                    Mỗi Role gắn 1 kênh riêng ở tab{' '}
                    <button
                      type="button"
                      onClick={() => setActiveTab('roles')}
                      className="font-extrabold text-[#2563EB] hover:underline cursor-pointer"
                    >
                      Quản lý Role
                    </button>
                    .
                  </p>
                  <button
                    type="submit"
                    disabled={botSaving}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-60 text-white text-xs sm:text-sm font-extrabold shadow-sm transition cursor-pointer"
                  >
                    {botSaving ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" /> Đang lưu &amp; kết nối...
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" /> Lưu &amp; Áp dụng Bot
                      </>
                    )}
                  </button>
                </div>
              </form>

              {/* Right (5 cols): Linked Channels + Interactive Test Sandbox */}
              <div className="lg:col-span-5 space-y-5">
                {/* Linked Role Channels */}
                <section className="rounded-3xl bg-white border border-[#DCE6F5] p-5 shadow-xs space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-extrabold text-[#0F1B33] flex items-center gap-2">
                      <Layers className="w-4 h-4 text-[#5865F2]" />
                      Kênh Discord đã gắn theo Role ({botLinkedChannels.length})
                    </h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('roles')}
                      className="text-xs font-bold text-[#2563EB] hover:underline cursor-pointer"
                    >
                      Gắn thêm kênh →
                    </button>
                  </div>
                  {botLinkedChannels.length === 0 ? (
                    <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-800">
                      Chưa có Role nào gắn <strong>ID Kênh Discord đăng ký trực</strong>. Hãy sang tab{' '}
                      <strong>Quản lý Role</strong> → bấm <strong>Sửa</strong> ở Khoa bạn muốn → dán ID kênh Discord vào là xong!
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {botLinkedChannels.map((ch) => (
                        <div
                          key={ch.roleId}
                          className="rounded-xl bg-[#F8FBFF] border border-[#DCE6F5] px-3.5 py-2.5 space-y-1.5"
                        >
                          <p className="text-xs font-extrabold text-[#0F1B33]">{ch.roleName}</p>
                          <div className="flex flex-wrap gap-1.5 text-[10px] font-mono font-bold">
                            {ch.channelId && (
                              <span className="text-[#4338CA] bg-[#EEF2FF] px-2 py-0.5 rounded-md">
                                Lịch trực: #{ch.channelId}
                              </span>
                            )}
                            {ch.scanInputChannelId && (
                              <span className="text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">
                                Gửi AI (!quet): #{ch.scanInputChannelId}
                              </span>
                            )}
                            {ch.scanResultChannelId && (
                              <span className="text-teal-700 bg-teal-50 px-2 py-0.5 rounded-md">
                                Trả kết quả: #{ch.scanResultChannelId}
                              </span>
                            )}
                            {ch.rankChannelId && (
                              <span className="text-sky-700 bg-sky-50 px-2 py-0.5 rounded-md">
                                Kênh Time: #{ch.rankChannelId}
                              </span>
                            )}
                            {ch.pointsChannelId && (
                              <span className="text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md">
                                Kênh Điểm: #{ch.pointsChannelId}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Interactive Test Parser Sandbox */}
                <section className="rounded-3xl bg-white border border-[#DCE6F5] p-5 shadow-xs space-y-3">
                  <h3 className="text-sm font-extrabold text-[#0F1B33] flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-emerald-600" />
                    Chạy thử nhận diện tin nhắn (Không làm đổi lịch thật)
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      'Ponie Sweetie 20h-22h (vô trễ 5p)',
                      '!thay 20h-21h Fam Linhzz',
                      '!huy ca 13 ngày mai',
                      '!lich ngày mai',
                    ].map((sample) => (
                      <button
                        key={sample}
                        type="button"
                        onClick={() => setBotTestMsg(sample)}
                        className="px-2 py-1 rounded-lg bg-[#F1F5FD] hover:bg-[#E2ECFC] text-[11px] font-semibold text-[#1E293B] transition cursor-pointer"
                      >
                        {sample}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <select
                      value={botTestRoleId}
                      onChange={(e) => setBotTestRoleId(e.target.value)}
                      className="px-2.5 py-2 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] text-xs font-bold text-[#0F1B33] outline-none"
                    >
                      {rolesList.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={botTestMsg}
                      onChange={(e) => setBotTestMsg(e.target.value)}
                      placeholder="Nhập thử tin nhắn Discord..."
                      className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] text-xs outline-none focus:border-[#5865F2]"
                    />
                    <button
                      type="button"
                      disabled={botTestBusy}
                      onClick={handleTestDiscordBotParse}
                      className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
                    >
                      {botTestBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Thử'}
                    </button>
                  </div>
                  {botTestResult && (
                    <div className="rounded-2xl bg-[#0F172A] text-slate-100 p-3.5 text-xs space-y-1 font-mono">
                      <p>
                        Hành động:{' '}
                        <span className="text-emerald-400 font-bold">{botTestResult.action}</span>
                        {botTestResult.needsAi ? ' (sẽ gọi Gemini AI phân tích câu tự nhiên)' : ' (0ms tức thì)'}
                      </p>
                      {botTestResult.dateKey && (
                        <p>
                          Ngày: <span className="text-sky-300">{botTestResult.dateKey}</span>
                        </p>
                      )}
                      {botTestResult.staffName && (
                        <p>
                          Tên khớp Excel:{' '}
                          <span className="text-amber-300 font-bold">{botTestResult.staffName}</span>
                        </p>
                      )}
                      {botTestResult.slots && botTestResult.slots.length > 0 && (
                        <p>
                          Ca trực:{' '}
                          <span className="text-violet-300">{botTestResult.slots.join(', ')}</span>
                        </p>
                      )}
                      {botTestResult.note && (
                        <p>
                          Ghi chú riêng ca: <span className="text-pink-300">{botTestResult.note}</span>
                        </p>
                      )}
                    </div>
                  )}
                </section>
              </div>
            </div>

            {/* Clean Setup Guide & Command Cheatsheet */}
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="rounded-3xl bg-white border border-[#DCE6F5] p-5 shadow-xs space-y-3">
                <h3 className="text-sm font-extrabold text-[#0F1B33]">
                  🚀 Hướng dẫn tạo Bot Discord miễn phí trong 2 phút
                </h3>
                <ol className="list-decimal list-inside space-y-2 text-xs text-[#334155] leading-relaxed">
                  <li>
                    Vào{' '}
                    <a
                      href="https://discord.com/developers/applications"
                      target="_blank"
                      rel="noreferrer"
                      className="font-bold text-[#5865F2] hover:underline"
                    >
                      discord.com/developers/applications
                    </a>{' '}
                    → bấm <strong>New Application</strong> → đặt tên (VD: <em>EMS AI Lịch Trực</em>).
                  </li>
                  <li>
                    Vào mục <strong>Bot</strong> bên trái → kéo xuống bật công tắc{' '}
                    <strong className="text-rose-600">MESSAGE CONTENT INTENT</strong> → bấm <strong>Save Changes</strong> → bấm <strong>Reset Token</strong> để copy Token dán vào ô trên.
                  </li>
                  <li>
                    Vào mục <strong>OAuth2 → URL Generator</strong> → tích chọn <code>bot</code> → bên dưới tích <code>View Channels</code>, <code>Send Messages</code>, <code>Embed Links</code>, <code>Add Reactions</code>, <code>Read Message History</code> → mở link vừa tạo để mời Bot vào Server.
                  </li>
                  <li>
                    Trên Discord bật <em>Developer Mode</em> (Cài đặt → Nâng cao) → chuột phải kênh đăng ký trực của Khoa → <strong>Copy Channel ID</strong> → dán vào tab <strong>Quản lý Role</strong> là chạy ngay!
                  </li>
                </ol>
              </div>

              <div className="rounded-3xl bg-white border border-[#DCE6F5] p-5 shadow-xs space-y-3">
                <h3 className="text-sm font-extrabold text-[#0F1B33]">
                  📋 Bộ lệnh chuẩn trên kênh Discord của Khoa
                </h3>
                <div className="space-y-2 text-xs text-[#334155]">
                  <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 px-3 py-2">
                    <p className="font-extrabold text-emerald-800">🎬 Kênh Gửi Video/Ảnh Quét AI → Trả Kênh Kết Quả</p>
                    <p className="font-mono text-[11px] mt-0.5 text-emerald-900">
                      !quet • !quet 30/12 (đính kèm video/ảnh, reply tin nhắn có video, hoặc dán link Google Drive)
                    </p>
                  </div>
                  <div className="rounded-xl bg-violet-50/70 border border-violet-200 px-3 py-2">
                    <p className="font-extrabold text-violet-800">🏆 Kênh BXH Điểm &amp; BXH Time Online</p>
                    <p className="font-mono text-[11px] mt-0.5 text-violet-900">
                      !bxh • !bxhdiem • !bxhdiem 7ngay • !bxhtime • !bxhtime 7ngay • !bxhtime 30/12
                    </p>
                  </div>
                  <div className="rounded-xl bg-blue-50/70 border border-blue-200 px-3 py-2">
                    <p className="font-extrabold text-blue-800">🏥 Kênh Lịch trực 24h + Thay/Hủy ca</p>
                    <p className="font-mono text-[11px] mt-0.5 text-blue-900">
                      !lich • !lich ngày mai • !thay 20h-21h TênMới • !huy 20h-21h • !bar
                    </p>
                  </div>
                  <div className="rounded-xl bg-amber-50/70 border border-amber-200 px-3 py-2">
                    <p className="font-extrabold text-amber-800">📋 Xuất khung Lịch trực y hệt Web (không dấu gạch)</p>
                    <p className="font-mono text-[11px] mt-0.5 text-amber-900">
                      !xuatbv • !xuatbv ngày mai • !xuatbar • !xuatbar ngày mai • !xuatbv chi
                    </p>
                  </div>
                </div>
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
