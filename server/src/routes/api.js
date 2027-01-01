import express from 'express';
import multer from 'multer';
import os from 'os';
import path from 'path';
import {
  readDb,
  readDbAsync,
  readDbForRoleAsync,
  saveRoleDbToCloudAsync,
  deleteRoleDbAsync,
  getRoleDbSummaryAsync,
  writeDb,
  createSeedData,
  ensureDay,
  getTodayDateStr,
  normalizeDateStr,
  formatDateVn,
  makeId,
  normalizeName,
  normalizeKpiTargets,
} from '../data/store.js';
import {
  DEFAULT_ROLE_ID,
  findRoleById,
  getRolesStore,
  normalizeWorkspaceRoleId,
  sanitizeDiscordWebhookUrl,
  sanitizeRoleColor,
  saveRolesStore,
  toPublicRole,
} from '../data/roles.js';
import {
  clearAllCloudRecords,
  deleteDayFromSupabase,
  deleteScanFromSupabase,
  disconnectCloudCredentials,
  getCloudStatus,
  getSchemaSql,
  insertScanToSupabase,
  pushFullLocalDbToSupabase,
  saveCloudCredentials,
  syncDayToSupabase,
  syncSettingToSupabase,
} from '../data/supabaseStorage.js';
import {
  checkLoginRateLimit,
  clearAdminSessionCookie,
  clearLoginFailures,
  createAdminSession,
  destroyAdminSessionFromReq,
  recordLoginFailure,
  saveNewAdminPassword,
  setAdminSessionCookie,
  verifyAdminPassword,
  verifyAdminSessionFromReq,
} from '../data/adminAuth.js';
import {
  clearAccessKeyCookie,
  generateKeyCode,
  getAccessKeyStore,
  getClientIp,
  getKeyEffectiveStatus,
  normalizeKeyEffect,
  normalizeKeyRole,
  normalizeKeyWallpaper,
  recordKeyActivity,
  saveAccessKeyStore,
  setAccessKeyCookie,
  summarizeUserAgent,
  validateAndUseKey,
  verifyAdminKeyFromReq,
  verifyUserAccessFromReq,
} from '../data/accessKeys.js';
import {
  getNotificationsStore,
  isNotificationVisibleToUser,
  normalizePriority,
  saveNotificationsStore,
} from '../data/notifications.js';
import {
  DUTY_SHIFT_SLOTS,
  deleteRoleDutyAsync,
  getDutySchedulesStore,
  sanitizeShiftSlotsMap,
  sanitizeSlotNotesMap,
  saveDutySchedulesStore,
} from '../data/dutySchedules.js';
import {
  appendVideoArchiveChunk,
  checkVideoBucketStatus,
  deleteVideoArchiveById,
  finalizeVideoArchiveSession,
  getVideoArchiveStore,
  pruneExpiredVideos,
  readVideoPartBuffer,
  reassignDeletedRoleVideosToDefault,
  saveVideoArchiveStore,
  startVideoArchiveSession,
} from '../data/videoArchive.js';
import {
  clearAuditLogsStore,
  getAuditLogsStore,
  logAuditEvent,
  markAuditEntryRestored,
} from '../data/auditLogs.js';
import {
  applyAndPropagateOndutyProfiles,
  getOndutyStore,
  sanitizeOndutyEntries,
  saveOndutyStore,
  syncOndutyFromStaffList,
} from '../data/ondutyStore.js';
import {
  analyzeImageBatch,
  analyzeNativeVideo,
  analyzeOndutyImages,
  analyzeOndutyVideoUri,
  analyzeUploadedVideoUri,
  chatVerifyMedia,
  deepHuntVideoUri,
  extractNamesFromImages,
  formatFriendlyError,
  getGeminiFileStatus,
  listAvailableVisionModels,
  runDemoAnalysis,
  startGeminiVideoUploadSession,
  uploadGeminiVideoChunk,
} from '../services/geminiService.js';
import {
  getDiscordBotConfig,
  sanitizeDiscordChannelId,
  saveDiscordBotConfig,
  toPublicDiscordBotConfig,
} from '../data/discordBotConfig.js';
import {
  ensureDiscordDutyBotHealthy,
  getDiscordBotStatus,
  getDiscordBotStatusAsync,
  parseDutyCommandDeterministic,
  pingExternalBotWorkerIfNeeded,
  startOrSyncDiscordDutyBot,
} from '../services/discordDutyBot.js';

const router = express.Router();

const memoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 20 * 1024 * 1024,
    files: 40,
  },
});

const videoUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, os.tmpdir()),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '.mp4') || '.mp4';
      cb(null, `ems-video-${Date.now()}${ext}`);
    },
  }),
  limits: {
    fileSize: 500 * 1024 * 1024,
  },
});

function parseTargetNames(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map((x) => String(x).trim()).filter(Boolean);
  try {
    const parsed = JSON.parse(String(raw));
    if (Array.isArray(parsed)) return parsed.map((x) => String(x).trim()).filter(Boolean);
  } catch {
    // Fallback newline/comma split
  }
  return String(raw)
    .split(/[\r\n,]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

async function requireAdmin(req, res, next) {
  if (verifyAdminSessionFromReq(req)) {
    req.adminAuth = { type: 'master', keyInfo: null };
    return next();
  }
  const supplied = String(req.headers['x-admin-password'] || '').trim();
  if (supplied && verifyAdminPassword(supplied)) {
    req.adminAuth = { type: 'master', keyInfo: null };
    return next();
  }
  const adminKey = await verifyAdminKeyFromReq(req);
  if (adminKey.ok) {
    req.adminAuth = { type: 'key', keyInfo: adminKey.keyInfo };
    return next();
  }
  return res.status(401).json({ error: 'Phiên quản trị không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.' });
}

async function requireUserOrAdmin(req, res, next) {
  const isMaster = verifyAdminSessionFromReq(req);
  if (isMaster) {
    const rolesStore = await getRolesStore();
    const requestedRole = String(req.headers['x-active-role-id'] || req.query?.roleId || '').trim();
    const effectiveRoleId = requestedRole
      ? normalizeWorkspaceRoleId(requestedRole, rolesStore)
      : DEFAULT_ROLE_ID;
    req.isAdminActor = true;
    req.rolesStore = rolesStore;
    req.effectiveRoleId = effectiveRoleId;
    req.effectiveRole = findRoleById(effectiveRoleId, rolesStore);
    return next();
  }
  const access = await verifyUserAccessFromReq(req);
  if (access.ok) {
    req.accessKeyInfo = access.keyInfo || null;
    const isAdminKey = access.keyInfo?.role === 'admin';
    const rolesStore = await getRolesStore();
    const keyRoleId = normalizeWorkspaceRoleId(access.keyInfo?.workspaceRoleId || DEFAULT_ROLE_ID, rolesStore);
    const rawHeaderRole = String(req.headers['x-active-role-id'] || req.query?.roleId || '').trim();
    // Anti-tamper detection: regular user explicitly spoofing a different Role header!
    if (!isAdminKey && rawHeaderRole && rawHeaderRole !== keyRoleId && rawHeaderRole !== DEFAULT_ROLE_ID) {
      logAuditEvent({
        req,
        category: 'security',
        severity: 'alert',
        action: 'Phát hiện nghi vấn giả mạo Role để xem dữ liệu Role khác',
        details: `Người dùng ở Role "${findRoleById(keyRoleId, rolesStore).name}" đã gửi mã Role lạ "${rawHeaderRole}" (đã bị máy chủ chặn).`,
        roleId: keyRoleId,
        roleName: findRoleById(keyRoleId, rolesStore).name,
      });
    }
    const requestedRole = isAdminKey ? rawHeaderRole : '';
    // Regular users are STRICTLY locked to their own Key's workspaceRoleId (headers/queries ignored!)
    const effectiveRoleId = requestedRole
      ? normalizeWorkspaceRoleId(requestedRole, rolesStore)
      : keyRoleId;
    req.isAdminActor = isAdminKey;
    req.rolesStore = rolesStore;
    req.effectiveRoleId = effectiveRoleId;
    req.effectiveRole = findRoleById(effectiveRoleId, rolesStore);
    return next();
  }
  return res.status(403).json({
    error: access.error || 'Yêu cầu nhập Key truy cập từ Admin.',
    code: 'ACCESS_KEY_REQUIRED',
    reason: access.reason || 'missing',
  });
}

function buildClientDbResponse(req, db) {
  const activeRole = toPublicRole(
    req.effectiveRole || {
      id: DEFAULT_ROLE_ID,
      name: 'Mặc định (Chính)',
      description: '',
      color: 'blue',
      isDefault: true,
      discordWebhookUrl: '',
      discordTimeWebhookUrl: '',
      discordPointsWebhookUrl: '',
    }
  );
  const rolesPublic = (req.rolesStore?.roles || [req.effectiveRole]).map(toPublicRole).filter(Boolean);
  return {
    ...db,
    activeRole,
    availableRoles: req.isAdminActor ? rolesPublic : [activeRole],
    isAdmin: Boolean(req.isAdminActor),
    cloud: getPublicCloudBadge(),
  };
}

async function persistDbMutation(roleId, db, defaultCloudSyncFn) {
  if (roleId === DEFAULT_ROLE_ID) {
    writeDb(db);
    if (typeof defaultCloudSyncFn === 'function') {
      await defaultCloudSyncFn();
    }
  } else {
    await saveRoleDbToCloudAsync(roleId, db);
  }
}

function getPublicCloudBadge() {
  const st = getCloudStatus();
  // Never expose Supabase project URL or internal config source to public users
  return {
    connected: st.connected,
  };
}

router.get('/health', (_req, res) => {
  // Self-heal local Bot OR auto-wake separate Frankfurt Bot Worker on every UptimeRobot 5-min ping!
  ensureDiscordDutyBotHealthy();
  pingExternalBotWorkerIfNeeded();
  const bot = getDiscordBotStatus();
  res.json({
    ok: true,
    hasServerApiKey: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()),
    defaultModel: process.env.GEMINI_MODEL || 'gemini-3.6-flash',
    todayDate: getTodayDateStr(),
    cloud: getPublicCloudBadge(),
    discordBot: {
      status: bot.status,
      botTag: bot.botTag || '',
      guildCount: bot.guildCount || 0,
      lastError: bot.lastError || '',
    },
  });
});

router.get('/admin/session', async (req, res) => {
  if (verifyAdminSessionFromReq(req)) {
    return res.json({
      ok: true,
      authenticated: true,
      authType: 'master',
      keyInfo: null,
      cloud: getCloudStatus(),
      schemaSql: getSchemaSql(),
    });
  }
  const adminKey = await verifyAdminKeyFromReq(req);
  if (adminKey.ok) {
    return res.json({
      ok: true,
      authenticated: true,
      authType: 'key',
      keyInfo: adminKey.keyInfo,
      // Do NOT expose Supabase URL, config source, or SQL schema to non-master Key Admins
      cloud: { connected: getCloudStatus().connected },
      schemaSql: '',
    });
  }
  return res.json({ ok: true, authenticated: false });
});

router.post('/admin/login', (req, res) => {
  const ip = req.ip || req.socket?.remoteAddress || 'local';
  const rate = checkLoginRateLimit(ip);
  if (rate.blocked) {
    logAuditEvent({
      req,
      category: 'security',
      severity: 'alert',
      action: 'Chặn IP dò mật khẩu /admin quá nhiều lần',
      details: `IP đang bị khóa tạm thời còn ${rate.remainSec}s do nhập sai mật khẩu quản trị liên tiếp.`,
    });
    return res.status(429).json({
      error: `Nhập sai quá nhiều lần. Vui lòng thử lại sau ${rate.remainSec} giây.`,
    });
  }

  const password = String(req.body?.password || '').trim();
  if (!verifyAdminPassword(password)) {
    recordLoginFailure(ip);
    logAuditEvent({
      req,
      category: 'security',
      severity: 'alert',
      action: 'Nhập sai mật khẩu đăng nhập /admin',
      details: 'Phát hiện truy cập sai mật khẩu vào trang quản trị gốc /admin.',
    });
    return res.status(401).json({ error: 'Mật khẩu quản trị không chính xác.' });
  }

  clearLoginFailures(ip);
  const token = createAdminSession();
  setAdminSessionCookie(res, token);
  logAuditEvent({
    req,
    category: 'auth',
    severity: 'info',
    action: 'Admin gốc đăng nhập /admin thành công',
    details: 'Phiên quản trị gốc đã được mở.',
    actorOverride: { actorName: 'Admin gốc (/admin)', actorType: 'master', actorKeyCode: '' },
  });
  res.json({
    ok: true,
    cloud: getCloudStatus(),
    schemaSql: getSchemaSql(),
  });
});

router.post('/admin/logout', (req, res) => {
  destroyAdminSessionFromReq(req);
  clearAdminSessionCookie(res);
  res.json({ ok: true });
});

router.post('/admin/change-password', requireAdmin, (req, res) => {
  if (req.adminAuth?.type !== 'master') {
    logAuditEvent({
      req,
      category: 'security',
      severity: 'alert',
      action: 'Chặn Key Admin cố đổi mật khẩu gốc /admin',
      details: 'Tài khoản Key Admin đã cố gửi yêu cầu đổi mật khẩu quản trị gốc (đã bị chặn 403).',
    });
    return res.status(403).json({
      error: 'Chỉ Admin gốc (đăng nhập bằng mật khẩu chính) mới có quyền đổi mật khẩu quản trị gốc.',
    });
  }
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (currentPassword !== undefined && !verifyAdminPassword(currentPassword)) {
      return res.status(401).json({ error: 'Mật khẩu hiện tại không đúng.' });
    }
    saveNewAdminPassword(newPassword);
    logAuditEvent({
      req,
      category: 'admin',
      severity: 'warning',
      action: 'Đổi mật khẩu quản trị gốc /admin',
      details: 'Admin gốc vừa cập nhật mật khẩu đăng nhập /admin mới.',
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể đổi mật khẩu.' });
  }
});

// ================= MASTER-ONLY AUDIT LOGS & ANTI-TAMPER MONITOR =================
router.get('/admin/audit-logs', requireAdmin, async (req, res) => {
  if (req.adminAuth?.type !== 'master') {
    logAuditEvent({
      req,
      category: 'security',
      severity: 'alert',
      action: 'Chặn truy cập trái phép Nhật ký & Chống phá',
      details: 'Key Admin đã cố truy cập API nhật ký bảo mật vốn chỉ dành cho /admin gốc.',
    });
    return res.status(403).json({
      error: 'Chỉ Admin gốc (đăng nhập trực tiếp tại /admin) mới được xem Nhật ký hoạt động & Chống phá.',
    });
  }
  const forceCloud = req.query.refresh === '1';
  const [store, rolesStore] = await Promise.all([
    getAuditLogsStore(forceCloud),
    getRolesStore(false),
  ]);
  const logs = store.items || [];
  const stats = {
    total: logs.length,
    alerts: logs.filter((l) => l.severity === 'alert').length,
    warnings: logs.filter((l) => l.severity === 'warning').length,
    dataChanges: logs.filter((l) => l.category === 'data' || l.category === 'duty').length,
    adminActions: logs.filter((l) => l.category === 'admin' || l.category === 'auth').length,
  };
  res.json({ ok: true, logs, stats, roles: rolesStore.roles });
});

router.delete('/admin/audit-logs', requireAdmin, async (req, res) => {
  if (req.adminAuth?.type !== 'master') {
    return res.status(403).json({
      error: 'Chỉ Admin gốc mới được xóa nhật ký hệ thống.',
    });
  }
  await clearAuditLogsStore();
  await logAuditEvent({
    req,
    category: 'admin',
    severity: 'warning',
    action: 'Làm sạch Nhật ký hoạt động cũ',
    details: 'Admin gốc đã xóa danh sách nhật ký cũ.',
  });
  res.json({ ok: true });
});

router.post('/admin/audit-logs/:id/restore', requireAdmin, async (req, res) => {
  if (req.adminAuth?.type !== 'master') {
    logAuditEvent({
      req,
      category: 'security',
      severity: 'alert',
      action: 'Chặn Key Admin cố khôi phục dữ liệu từ Nhật ký',
      details: 'Key Admin đã cố gọi API khôi phục snapshot Nhật ký vốn chỉ dành cho /admin gốc (đã chặn 403).',
    });
    return res.status(403).json({
      error: 'Chỉ Admin gốc (đăng nhập trực tiếp tại /admin) mới có quyền khôi phục dữ liệu từ Nhật ký.',
    });
  }

  try {
    const store = await getAuditLogsStore(false);
    const entry = (store.items || []).find((x) => x.id === req.params.id);
    if (!entry || !entry.snapshot) {
      return res.status(404).json({ error: 'Không tìm thấy bản sao dữ liệu đã xóa trong dòng nhật ký này.' });
    }

    const snap = entry.snapshot;
    const rolesStore = await getRolesStore();
    const roleId = normalizeWorkspaceRoleId(entry.roleId || DEFAULT_ROLE_ID, rolesStore);
    const roleObj = findRoleById(roleId, rolesStore);
    let message = 'Đã khôi phục dữ liệu thành công!';

    if (snap.kind === 'scan' && snap.scan) {
      const db = await readDbForRoleAsync(roleId);
      const scan = { ...snap.scan };
      if (!Array.isArray(db.scanHistory)) db.scanHistory = [];
      if (!db.scanHistory.some((s) => s.id === scan.id)) {
        db.scanHistory.unshift(scan);
      }
      const dateKey = normalizeDateStr(scan.recordDate);
      const scanStaff = Array.isArray(scan.staffSnapshot)
        ? scan.staffSnapshot
        : Array.isArray(scan.staff)
          ? scan.staff
          : [];
      if (scanStaff.length > 0 && !db.days?.[dateKey]?.staff?.length) {
        const dayBucket = ensureDay(db, dateKey);
        if (scan.overview) {
          for (const k of ['caCuu', 'caBang', 'vienPhi', 'gioTruc']) {
            if (scan.overview[k] !== null && scan.overview[k] !== undefined) {
              dayBucket.overview[k] = Number(scan.overview[k]) || 0;
            }
          }
        }
        dayBucket.staff = scanStaff.map((s) => ({
          id: s.id || makeId('staff'),
          hoTen: String(s.hoTen || '').trim(),
          gioCoLuong: Number(s.gioCoLuong) || 0,
          caCuu: Number(s.caCuu) || 0,
          caBang: Number(s.caBang) || 0,
          vienPhi: Number(s.vienPhi) || 0,
          cuoc911: Number(s.cuoc911) || 0,
          diem: Number(s.diem) || 0,
          ghiChu: String(s.ghiChu || ''),
          nguon: s.nguon || `Khôi phục từ Nhật ký (${scan.fileName || 'AI Scan'})`,
          updatedAt: new Date().toISOString(),
        }));
        dayBucket.updatedAt = new Date().toISOString();
      }
      await persistDbMutation(roleId, db, async () => {
        await syncScanToSupabase(scan);
        if (db.days?.[dateKey]) await syncDayToSupabase(db.days[dateKey]);
      });
      message = `Đã khôi phục bản ghi Lịch sử AI ngày ${formatDateVn(dateKey)} (${scanStaff.length || scan.extractedCount || 0} nhân sự) về Role "${roleObj.name}"!`;
    } else if (snap.kind === 'day' && snap.day) {
      const db = await readDbForRoleAsync(roleId);
      const dateKey = normalizeDateStr(snap.recordDate || snap.day.date);
      const restoredDay = {
        ...snap.day,
        date: dateKey,
        updatedAt: new Date().toISOString(),
      };
      if (!db.days) db.days = {};
      db.days[dateKey] = restoredDay;
      await persistDbMutation(roleId, db, () => syncDayToSupabase(restoredDay));
      message = `Đã khôi phục toàn bộ hiệu suất ngày ${formatDateVn(dateKey)} (${restoredDay.staff?.length || 0} nhân sự) về Role "${roleObj.name}"!`;
    } else if (snap.kind === 'staff' && snap.staff) {
      const db = await readDbForRoleAsync(roleId);
      const dateKey = normalizeDateStr(snap.recordDate);
      const dayBucket = ensureDay(db, dateKey);
      const exists = dayBucket.staff.some(
        (s) => s.id === snap.staff.id || normalizeName(s.hoTen) === normalizeName(snap.staff.hoTen)
      );
      if (!exists) {
        dayBucket.staff.push({
          ...snap.staff,
          id: snap.staff.id || makeId('staff'),
          updatedAt: new Date().toISOString(),
        });
        dayBucket.staff.sort((a, b) => b.diem - a.diem || b.caCuu - a.caCuu);
      }
      dayBucket.updatedAt = new Date().toISOString();
      await persistDbMutation(roleId, db, () => syncDayToSupabase(dayBucket));
      message = `Đã khôi phục nhân sự "${snap.staff.hoTen}" vào ngày ${formatDateVn(dateKey)} (Role "${roleObj.name}")!`;
    } else if (snap.kind === 'duty' && snap.schedule) {
      const dutyStore = await getDutySchedulesStore(false, roleId);
      const dateKey = normalizeDateStr(snap.date || snap.schedule.date);
      if (snap.dutyKind === 'bar') {
        if (!dutyStore.barOverrides) dutyStore.barOverrides = {};
        if (!dutyStore.barHistory) dutyStore.barHistory = {};
        dutyStore.barOverrides[dateKey] = snap.schedule;
        dutyStore.barHistory[dateKey] = snap.schedule;
      } else {
        if (!dutyStore.hospital) dutyStore.hospital = {};
        if (!dutyStore.hospitalHistory) dutyStore.hospitalHistory = {};
        dutyStore.hospital[dateKey] = snap.schedule;
        dutyStore.hospitalHistory[dateKey] = snap.schedule;
      }
      await saveDutySchedulesStore(dutyStore, roleId);
      message = `Đã khôi phục Lịch trực ${snap.dutyKind === 'bar' ? 'Quán Bar' : 'Bệnh viện'} ngày ${formatDateVn(dateKey)} về Role "${roleObj.name}"!`;
    } else if (snap.kind === 'excel' && snap.excelFilter) {
      const db = await readDbForRoleAsync(roleId);
      db.excelFilter = { ...snap.excelFilter };
      await persistDbMutation(roleId, db, () => syncSettingToSupabase('excel_filter', db.excelFilter));
      message = `Đã khôi phục danh sách Excel (${db.excelFilter.names?.length || 0} tên) về Role "${roleObj.name}"!`;
    } else if (snap.kind === 'reset_all') {
      const db = await readDbForRoleAsync(roleId);
      if (snap.days && typeof snap.days === 'object') {
        db.days = { ...(db.days || {}), ...snap.days };
      }
      if (Array.isArray(snap.scanHistory)) {
        const existingIds = new Set((db.scanHistory || []).map((s) => s.id));
        const toAdd = snap.scanHistory.filter((s) => !existingIds.has(s.id));
        db.scanHistory = [...toAdd, ...(db.scanHistory || [])];
      }
      await persistDbMutation(roleId, db, () => pushFullLocalDbToSupabase(db));
      message = `Đã khôi phục lại ${snap.daysCount || 0} ngày dữ liệu & ${snap.scansCount || 0} bản ghi lịch sử về Role "${roleObj.name}"!`;
    } else {
      return res.status(400).json({ error: 'Loại bản sao này không hỗ trợ khôi phục tự động.' });
    }

    await markAuditEntryRestored(entry.id);
    await logAuditEvent({
      req,
      category: 'admin',
      severity: 'info',
      action: `Khôi phục dữ liệu đã xóa (${entry.action})`,
      details: message,
      roleId: roleObj.id,
      roleName: roleObj.name,
    });

    res.json({ ok: true, message });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Không thể khôi phục dữ liệu từ Nhật ký.',
    });
  }
});

// ================= USER ACCESS KEY ENDPOINTS =================
router.get('/access/status', async (req, res) => {
  const [store, rolesStore] = await Promise.all([getAccessKeyStore(), getRolesStore()]);
  if (verifyAdminSessionFromReq(req)) {
    return res.json({
      ok: true,
      allowed: true,
      role: 'admin',
      requireKeyForUsers: store.requireKeyForUsers,
      keyInfo: null,
      workspaceRole: findRoleById(DEFAULT_ROLE_ID, rolesStore),
      availableRoles: rolesStore.roles,
    });
  }
  const access = await verifyUserAccessFromReq(req);
  if (access.ok) {
    const wsRole = findRoleById(access.keyInfo?.workspaceRoleId || DEFAULT_ROLE_ID, rolesStore);
    const isAdminKey = access.keyInfo?.role === 'admin';
    return res.json({
      ok: true,
      allowed: true,
      role: access.mode === 'open' ? 'open' : 'key',
      requireKeyForUsers: store.requireKeyForUsers,
      keyInfo: access.keyInfo
        ? {
            ...access.keyInfo,
            workspaceRoleId: wsRole.id,
            workspaceRole: wsRole,
          }
        : null,
      workspaceRole: wsRole,
      availableRoles: isAdminKey ? rolesStore.roles : [wsRole],
    });
  }
  return res.json({
    ok: true,
    allowed: false,
    role: 'guest',
    requireKeyForUsers: store.requireKeyForUsers,
    reason: access.reason,
    error: access.error,
  });
});

router.post('/access/login', async (req, res) => {
  try {
    const { code, deviceId } = req.body || {};
    const result = await validateAndUseKey({
      code,
      deviceId,
      req,
      action: 'Đăng nhập bằng Key',
    });
    if (!result.ok) {
      const isHighRisk = result.reason === 'revoked' || result.reason === 'device_limit';
      logAuditEvent({
        req,
        category: 'security',
        severity: isHighRisk ? 'alert' : 'warning',
        action:
          result.reason === 'device_limit'
            ? 'Cảnh báo chia sẻ Key vượt giới hạn thiết bị'
            : result.reason === 'revoked'
              ? 'Cố đăng nhập bằng Key đã bị khóa'
              : 'Nhập Key truy cập không hợp lệ / hết hạn',
        details: `Mã Key thử: "${String(code || '').trim().toUpperCase().slice(0, 32)}" — ${result.error || result.reason}`,
      });
      return res.status(403).json({ error: result.error, reason: result.reason });
    }
    const rolesStore = await getRolesStore();
    const wsRole = findRoleById(result.keyInfo.workspaceRoleId || DEFAULT_ROLE_ID, rolesStore);
    setAccessKeyCookie(res, result.keyInfo.code);
    logAuditEvent({
      req,
      category: 'auth',
      severity: 'info',
      action: `Đăng nhập hệ thống bằng Key`,
      details: `Người dùng "${result.keyInfo.label}" (${result.keyInfo.code}) vào Role "${wsRole.name}".`,
      roleId: wsRole.id,
      roleName: wsRole.name,
      actorOverride: {
        actorName: result.keyInfo.label || 'Người dùng',
        actorType: result.keyInfo.role === 'admin' ? 'admin_key' : 'user_key',
        actorKeyCode: result.keyInfo.code || '',
      },
    });
    res.json({
      ok: true,
      keyInfo: {
        ...result.keyInfo,
        workspaceRoleId: wsRole.id,
        workspaceRole: wsRole,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Lỗi xác thực Key.' });
  }
});

router.post('/access/logout', async (req, res) => {
  await recordKeyActivity(req, 'Đăng xuất Key').catch(() => {});
  clearAccessKeyCookie(res);
  res.json({ ok: true });
});

router.post('/access/ping', async (req, res) => {
  const pathName = String(req.body?.path || '/');
  await recordKeyActivity(req, '', { pathName }).catch(() => {});
  res.json({ ok: true });
});

// ================= ADMIN WORKSPACE ROLE MANAGEMENT =================
router.get('/admin/roles', requireAdmin, async (req, res) => {
  const forceCloud = req.query.refresh === '1';
  const [rolesStore, keysStore] = await Promise.all([
    getRolesStore(forceCloud),
    getAccessKeyStore(forceCloud),
  ]);

  const now = Date.now();
  const ONLINE_WINDOW_MS = 10 * 60 * 1000;

  const enrichedRoles = await Promise.all(
    rolesStore.roles.map(async (r) => {
      const assignedKeys = keysStore.keys.filter(
        (k) => normalizeWorkspaceRoleId(k.workspaceRoleId || DEFAULT_ROLE_ID, rolesStore) === r.id
      );
      const members = assignedKeys.map((k) => {
        const eff = getKeyEffectiveStatus(k);
        const lastMs = k.lastUsedAt ? new Date(k.lastUsedAt).getTime() : 0;
        return {
          id: k.id,
          label: k.label,
          code: k.code,
          role: normalizeKeyRole(k.role),
          effectiveStatus: eff,
          isOnline: eff === 'active' && lastMs > 0 && now - lastMs <= ONLINE_WINDOW_MS,
        };
      });
      const summary = await getRoleDbSummaryAsync(r.id);
      return {
        ...r,
        hasDiscordWebhook: Boolean(r.discordWebhookUrl),
        hasDiscordTimeWebhook: Boolean(r.discordTimeWebhookUrl),
        hasDiscordPointsWebhook: Boolean(r.discordPointsWebhookUrl),
        discordDutyChannelId: sanitizeDiscordChannelId(r.discordDutyChannelId),
        hasDiscordDutyChannel: Boolean(sanitizeDiscordChannelId(r.discordDutyChannelId)),
        discordScanInputChannelId: sanitizeDiscordChannelId(r.discordScanInputChannelId),
        hasDiscordScanInputChannel: Boolean(sanitizeDiscordChannelId(r.discordScanInputChannelId)),
        discordScanResultChannelId: sanitizeDiscordChannelId(r.discordScanResultChannelId),
        hasDiscordScanResultChannel: Boolean(sanitizeDiscordChannelId(r.discordScanResultChannelId)),
        discordRankChannelId: sanitizeDiscordChannelId(r.discordRankChannelId),
        hasDiscordRankChannel: Boolean(sanitizeDiscordChannelId(r.discordRankChannelId)),
        discordPointsChannelId: sanitizeDiscordChannelId(r.discordPointsChannelId),
        hasDiscordPointsChannel: Boolean(sanitizeDiscordChannelId(r.discordPointsChannelId)),
        keyCount: members.length,
        onlineCount: members.filter((m) => m.isOnline).length,
        members,
        daysCount: summary.daysCount,
        scansCount: summary.scansCount,
      };
    })
  );

  res.json({ ok: true, roles: enrichedRoles });
});

router.post('/admin/roles', requireAdmin, async (req, res) => {
  const {
    name = '',
    description = '',
    color = 'emerald',
    discordWebhookUrl = '',
    discordTimeWebhookUrl = '',
    discordPointsWebhookUrl = '',
    discordDutyChannelId = '',
    discordScanInputChannelId = '',
    discordScanResultChannelId = '',
    discordRankChannelId = '',
    discordPointsChannelId = '',
  } = req.body || {};
  const cleanName = String(name || '').trim().slice(0, 60);
  if (!cleanName) {
    return res.status(400).json({ error: 'Vui lòng nhập tên Role (nhóm dữ liệu).' });
  }
  const rawWebhook = String(discordWebhookUrl || '').trim();
  const cleanWebhook = sanitizeDiscordWebhookUrl(rawWebhook);
  if (rawWebhook && !cleanWebhook) {
    return res.status(400).json({
      error: 'Link Discord Webhook (Lịch trực) không hợp lệ (phải bắt đầu bằng https://discord.com/api/webhooks/...).',
    });
  }
  const rawTimeWebhook = String(discordTimeWebhookUrl || '').trim();
  const cleanTimeWebhook = sanitizeDiscordWebhookUrl(rawTimeWebhook);
  if (rawTimeWebhook && !cleanTimeWebhook) {
    return res.status(400).json({
      error: 'Link Discord Webhook (Time Online & BXH) không hợp lệ (phải bắt đầu bằng https://discord.com/api/webhooks/...).',
    });
  }
  const rawPointsWebhook = String(discordPointsWebhookUrl || '').trim();
  const cleanPointsWebhook = sanitizeDiscordWebhookUrl(rawPointsWebhook);
  if (rawPointsWebhook && !cleanPointsWebhook) {
    return res.status(400).json({
      error: 'Link Discord Webhook (BXH Điểm) không hợp lệ (phải bắt đầu bằng https://discord.com/api/webhooks/...).',
    });
  }
  const rawDutyChannel = String(discordDutyChannelId || '').trim();
  const cleanDutyChannel = sanitizeDiscordChannelId(rawDutyChannel);
  if (rawDutyChannel && !cleanDutyChannel) {
    return res.status(400).json({
      error: 'ID Kênh Discord nhận đăng ký trực không hợp lệ (hãy dán ID số 17–21 chữ số hoặc link kênh Discord).',
    });
  }
  const rawScanIn = String(discordScanInputChannelId || '').trim();
  const cleanScanIn = sanitizeDiscordChannelId(rawScanIn);
  if (rawScanIn && !cleanScanIn) {
    return res.status(400).json({ error: 'ID Kênh Discord Gửi Video Quét AI (!quet) không hợp lệ.' });
  }
  const rawScanOut = String(discordScanResultChannelId || '').trim();
  const cleanScanOut = sanitizeDiscordChannelId(rawScanOut);
  if (rawScanOut && !cleanScanOut) {
    return res.status(400).json({ error: 'ID Kênh Discord Trả Kết Quả AI không hợp lệ.' });
  }
  const rawRankCh = String(discordRankChannelId || '').trim();
  const cleanRankCh = sanitizeDiscordChannelId(rawRankCh);
  if (rawRankCh && !cleanRankCh) {
    return res.status(400).json({ error: 'ID Kênh Discord Kiểm tra Time Online không hợp lệ.' });
  }
  const rawPointsCh = String(discordPointsChannelId || '').trim();
  const cleanPointsCh = sanitizeDiscordChannelId(rawPointsCh);
  if (rawPointsCh && !cleanPointsCh) {
    return res.status(400).json({ error: 'ID Kênh Discord Kiểm tra Điểm không hợp lệ.' });
  }

  const rolesStore = await getRolesStore();
  if (rolesStore.roles.some((r) => r.name.toLowerCase() === cleanName.toLowerCase())) {
    return res.status(400).json({ error: `Role "${cleanName}" đã tồn tại. Hãy đặt tên khác!` });
  }

  const newRole = {
    id: makeId('role'),
    name: cleanName,
    description: String(description || '').trim().slice(0, 200),
    color: sanitizeRoleColor(color),
    discordWebhookUrl: cleanWebhook,
    discordTimeWebhookUrl: cleanTimeWebhook,
    discordPointsWebhookUrl: cleanPointsWebhook,
    discordDutyChannelId: cleanDutyChannel,
    discordScanInputChannelId: cleanScanIn,
    discordScanResultChannelId: cleanScanOut,
    discordRankChannelId: cleanRankCh,
    discordPointsChannelId: cleanPointsCh,
    isDefault: false,
    createdAt: new Date().toISOString(),
  };

  rolesStore.roles.push(newRole);
  await saveRolesStore(rolesStore);
  logAuditEvent({
    req,
    category: 'admin',
    severity: 'info',
    action: `Tạo Role mới "${newRole.name}"`,
    details: newRole.description || 'Tạo nhóm dữ liệu tách biệt mới.',
    roleId: newRole.id,
    roleName: newRole.name,
  });
  res.json({
    ok: true,
    role: {
      ...newRole,
      hasDiscordWebhook: Boolean(newRole.discordWebhookUrl),
      hasDiscordTimeWebhook: Boolean(newRole.discordTimeWebhookUrl),
      hasDiscordPointsWebhook: Boolean(newRole.discordPointsWebhookUrl),
      hasDiscordDutyChannel: Boolean(newRole.discordDutyChannelId),
      hasDiscordScanInputChannel: Boolean(newRole.discordScanInputChannelId),
      hasDiscordScanResultChannel: Boolean(newRole.discordScanResultChannelId),
      hasDiscordRankChannel: Boolean(newRole.discordRankChannelId),
      hasDiscordPointsChannel: Boolean(newRole.discordPointsChannelId),
      keyCount: 0,
      onlineCount: 0,
      members: [],
      daysCount: 0,
      scansCount: 0,
    },
  });
});

router.put('/admin/roles/:id', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const {
    name,
    description,
    color,
    discordWebhookUrl,
    discordTimeWebhookUrl,
    discordPointsWebhookUrl,
    discordDutyChannelId,
    discordScanInputChannelId,
    discordScanResultChannelId,
    discordRankChannelId,
    discordPointsChannelId,
  } = req.body || {};
  const rolesStore = await getRolesStore();
  const target = rolesStore.roles.find((r) => r.id === id);
  if (!target) {
    return res.status(404).json({ error: 'Không tìm thấy Role.' });
  }

  if (name !== undefined) {
    const cleanName = String(name || '').trim().slice(0, 60);
    if (!cleanName) {
      return res.status(400).json({ error: 'Tên Role không được để trống.' });
    }
    if (
      rolesStore.roles.some(
        (r) => r.id !== id && r.name.toLowerCase() === cleanName.toLowerCase()
      )
    ) {
      return res.status(400).json({ error: `Tên Role "${cleanName}" đã được dùng.` });
    }
    target.name = cleanName;
  }
  if (description !== undefined) {
    target.description = String(description || '').trim().slice(0, 200);
  }
  if (color !== undefined) {
    target.color = sanitizeRoleColor(color);
  }
  if (discordWebhookUrl !== undefined) {
    const rawWebhook = String(discordWebhookUrl || '').trim();
    const cleanWebhook = sanitizeDiscordWebhookUrl(rawWebhook);
    if (rawWebhook && !cleanWebhook) {
      return res.status(400).json({
        error: 'Link Discord Webhook (Lịch trực) không hợp lệ (phải bắt đầu bằng https://discord.com/api/webhooks/...).',
      });
    }
    target.discordWebhookUrl = cleanWebhook;
  }
  if (discordTimeWebhookUrl !== undefined) {
    const rawTimeWebhook = String(discordTimeWebhookUrl || '').trim();
    const cleanTimeWebhook = sanitizeDiscordWebhookUrl(rawTimeWebhook);
    if (rawTimeWebhook && !cleanTimeWebhook) {
      return res.status(400).json({
        error: 'Link Discord Webhook (Time Online & BXH) không hợp lệ (phải bắt đầu bằng https://discord.com/api/webhooks/...).',
      });
    }
    target.discordTimeWebhookUrl = cleanTimeWebhook;
  }
  if (discordPointsWebhookUrl !== undefined) {
    const rawPointsWebhook = String(discordPointsWebhookUrl || '').trim();
    const cleanPointsWebhook = sanitizeDiscordWebhookUrl(rawPointsWebhook);
    if (rawPointsWebhook && !cleanPointsWebhook) {
      return res.status(400).json({
        error: 'Link Discord Webhook (BXH Điểm) không hợp lệ (phải bắt đầu bằng https://discord.com/api/webhooks/...).',
      });
    }
    target.discordPointsWebhookUrl = cleanPointsWebhook;
  }
  if (discordDutyChannelId !== undefined) {
    const rawDutyChannel = String(discordDutyChannelId || '').trim();
    const cleanDutyChannel = sanitizeDiscordChannelId(rawDutyChannel);
    if (rawDutyChannel && !cleanDutyChannel) {
      return res.status(400).json({
        error: 'ID Kênh Discord nhận đăng ký trực không hợp lệ (hãy dán ID số 17–21 chữ số hoặc link kênh Discord).',
      });
    }
    // Prevent 2 different Roles from accidentally binding the exact same Discord Channel ID
    if (
      cleanDutyChannel &&
      rolesStore.roles.some(
        (r) => r.id !== id && sanitizeDiscordChannelId(r.discordDutyChannelId) === cleanDutyChannel
      )
    ) {
      return res.status(400).json({
        error: 'ID Kênh Discord này đang được gắn cho một Role khác! Mỗi Role hãy dùng 1 kênh riêng.',
      });
    }
    target.discordDutyChannelId = cleanDutyChannel;
  }
  if (discordScanInputChannelId !== undefined) {
    const raw = String(discordScanInputChannelId || '').trim();
    const clean = sanitizeDiscordChannelId(raw);
    if (raw && !clean) {
      return res.status(400).json({ error: 'ID Kênh Discord Gửi Video Quét AI (!quet) không hợp lệ.' });
    }
    if (
      clean &&
      rolesStore.roles.some(
        (r) => r.id !== id && sanitizeDiscordChannelId(r.discordScanInputChannelId) === clean
      )
    ) {
      return res.status(400).json({
        error: 'ID Kênh Gửi Video Quét AI này đang thuộc một Role khác! Mỗi Role hãy dùng 1 kênh riêng.',
      });
    }
    target.discordScanInputChannelId = clean;
  }
  if (discordScanResultChannelId !== undefined) {
    const raw = String(discordScanResultChannelId || '').trim();
    const clean = sanitizeDiscordChannelId(raw);
    if (raw && !clean) {
      return res.status(400).json({ error: 'ID Kênh Discord Trả Kết Quả AI không hợp lệ.' });
    }
    target.discordScanResultChannelId = clean;
  }
  if (discordRankChannelId !== undefined) {
    const raw = String(discordRankChannelId || '').trim();
    const clean = sanitizeDiscordChannelId(raw);
    if (raw && !clean) {
      return res.status(400).json({ error: 'ID Kênh Discord Kiểm tra Time Online không hợp lệ.' });
    }
    if (
      clean &&
      rolesStore.roles.some(
        (r) => r.id !== id && sanitizeDiscordChannelId(r.discordRankChannelId) === clean
      )
    ) {
      return res.status(400).json({
        error: 'ID Kênh Kiểm tra Time Online này đang thuộc một Role khác! Mỗi Role hãy dùng 1 kênh riêng.',
      });
    }
    target.discordRankChannelId = clean;
  }
  if (discordPointsChannelId !== undefined) {
    const raw = String(discordPointsChannelId || '').trim();
    const clean = sanitizeDiscordChannelId(raw);
    if (raw && !clean) {
      return res.status(400).json({ error: 'ID Kênh Discord Kiểm tra Điểm không hợp lệ.' });
    }
    if (
      clean &&
      rolesStore.roles.some(
        (r) => r.id !== id && sanitizeDiscordChannelId(r.discordPointsChannelId) === clean
      )
    ) {
      return res.status(400).json({
        error: 'ID Kênh Kiểm tra Điểm này đang thuộc một Role khác! Mỗi Role hãy dùng 1 kênh riêng.',
      });
    }
    target.discordPointsChannelId = clean;
  }

  await saveRolesStore(rolesStore);
  res.json({
    ok: true,
    role: {
      ...target,
      hasDiscordWebhook: Boolean(target.discordWebhookUrl),
      hasDiscordTimeWebhook: Boolean(target.discordTimeWebhookUrl),
      hasDiscordPointsWebhook: Boolean(target.discordPointsWebhookUrl),
      hasDiscordDutyChannel: Boolean(target.discordDutyChannelId),
      hasDiscordScanInputChannel: Boolean(target.discordScanInputChannelId),
      hasDiscordScanResultChannel: Boolean(target.discordScanResultChannelId),
      hasDiscordRankChannel: Boolean(target.discordRankChannelId),
      hasDiscordPointsChannel: Boolean(target.discordPointsChannelId),
    },
  });
});

// ================= MASTER ADMIN ONLY: DISCORD DUTY BOT AI =================
function buildLinkedBotChannelsList(roles = []) {
  return (roles || [])
    .filter(
      (r) =>
        Boolean(sanitizeDiscordChannelId(r.discordDutyChannelId)) ||
        Boolean(sanitizeDiscordChannelId(r.discordScanInputChannelId)) ||
        Boolean(sanitizeDiscordChannelId(r.discordScanResultChannelId)) ||
        Boolean(sanitizeDiscordChannelId(r.discordRankChannelId)) ||
        Boolean(sanitizeDiscordChannelId(r.discordPointsChannelId))
    )
    .map((r) => ({
      roleId: r.id,
      roleName: r.name,
      channelId: sanitizeDiscordChannelId(r.discordDutyChannelId),
      scanInputChannelId: sanitizeDiscordChannelId(r.discordScanInputChannelId),
      scanResultChannelId: sanitizeDiscordChannelId(r.discordScanResultChannelId),
      rankChannelId: sanitizeDiscordChannelId(r.discordRankChannelId),
      pointsChannelId: sanitizeDiscordChannelId(r.discordPointsChannelId),
    }));
}

router.get('/admin/discord-bot', requireAdmin, async (req, res) => {
  if (req.adminAuth?.type !== 'master') {
    return res.status(403).json({
      error: 'Chỉ quản trị gốc (/admin) mới có quyền cấu hình Discord Bot AI.',
    });
  }
  const [cfg, rolesStore, status] = await Promise.all([
    getDiscordBotConfig(req.query.refresh === '1'),
    getRolesStore(false),
    getDiscordBotStatusAsync(),
  ]);
  res.json({
    ok: true,
    config: toPublicDiscordBotConfig(cfg),
    status,
    linkedChannels: buildLinkedBotChannelsList(rolesStore.roles),
  });
});

router.put('/admin/discord-bot', requireAdmin, async (req, res) => {
  if (req.adminAuth?.type !== 'master') {
    return res.status(403).json({
      error: 'Chỉ quản trị gốc (/admin) mới có quyền cấu hình Discord Bot AI.',
    });
  }
  const {
    enabled,
    botToken,
    clearToken = false,
    geminiApiKey,
    clearGeminiApiKey = false,
    mode,
    managerDiscordIds,
  } = req.body || {};

  const patch = {};
  if (enabled !== undefined) patch.enabled = Boolean(enabled);
  if (clearToken) {
    patch.clearToken = true;
    patch.enabled = false;
  } else if (botToken !== undefined && String(botToken).trim()) {
    patch.botToken = String(botToken).trim();
  }
  if (clearGeminiApiKey) {
    patch.clearGeminiApiKey = true;
  } else if (geminiApiKey !== undefined && String(geminiApiKey).trim()) {
    patch.geminiApiKey = String(geminiApiKey).trim();
  }
  if (mode !== undefined) {
    patch.mode = mode === 'prefix_only' ? 'prefix_only' : 'free_chat';
  }
  if (managerDiscordIds !== undefined) {
    patch.managerDiscordIds = managerDiscordIds;
  }

  const saved = await saveDiscordBotConfig(patch);
  const status = await startOrSyncDiscordDutyBot(false);
  const rolesStore = await getRolesStore(false);
  const linkedChannels = buildLinkedBotChannelsList(rolesStore.roles);

  logAuditEvent({
    req,
    category: 'admin',
    severity: 'info',
    action: saved.enabled ? 'Cập nhật & Bật Discord Bot AI Lịch trực' : 'Cập nhật / Tắt Discord Bot AI Lịch trực',
    details: `Chế độ: ${saved.mode === 'free_chat' ? 'Nhắn tự do + Lệnh' : 'Chỉ lệnh !truc/!thay/!huy'} • Trạng thái: ${status.status}${status.botTag ? ` (${status.botTag})` : ''}`,
  });

  res.json({
    ok: true,
    config: toPublicDiscordBotConfig(saved),
    status,
    linkedChannels,
  });
});

router.post('/admin/discord-bot/reconnect', requireAdmin, async (req, res) => {
  if (req.adminAuth?.type !== 'master') {
    return res.status(403).json({
      error: 'Chỉ quản trị gốc (/admin) mới có quyền khởi động lại Discord Bot AI.',
    });
  }
  const status = await startOrSyncDiscordDutyBot(false);
  res.json({ ok: true, status });
});

router.post('/admin/discord-bot/test-parse', requireAdmin, async (req, res) => {
  if (req.adminAuth?.type !== 'master') {
    return res.status(403).json({
      error: 'Chỉ quản trị gốc (/admin) mới có quyền kiểm thử Discord Bot AI.',
    });
  }
  const { message = '', roleId = DEFAULT_ROLE_ID } = req.body || {};
  const cleanMsg = String(message || '').trim();
  if (!cleanMsg) {
    return res.status(400).json({ error: 'Hãy nhập 1 tin nhắn mẫu để thử phân tích.' });
  }
  const [cfg, roleDb] = await Promise.all([
    getDiscordBotConfig(false),
    readDbForRoleAsync(roleId, true),
  ]);
  const rosterNames = Array.isArray(roleDb?.excelFilter?.names) ? roleDb.excelFilter.names : [];
  const parsed = parseDutyCommandDeterministic(cleanMsg, {
    mode: cfg.mode,
    rosterNames,
    fallbackAuthorName: 'Bác Sĩ Mẫu',
  });
  res.json({ ok: true, parsed, rosterCount: rosterNames.length });
});

router.delete('/admin/roles/:id', requireAdmin, async (req, res) => {
  const { id } = req.params;
  if (id === DEFAULT_ROLE_ID) {
    return res.status(400).json({ error: 'Không thể xóa Role Mặc định của hệ thống.' });
  }

  const [rolesStore, keysStore] = await Promise.all([getRolesStore(), getAccessKeyStore()]);
  const exists = rolesStore.roles.some((r) => r.id === id);
  if (!exists) {
    return res.status(404).json({ error: 'Không tìm thấy Role cần xóa.' });
  }

  // Reassign any keys in the deleted role safely back to DEFAULT_ROLE_ID
  let movedKeys = 0;
  for (const k of keysStore.keys) {
    if (k.workspaceRoleId === id) {
      k.workspaceRoleId = DEFAULT_ROLE_ID;
      movedKeys++;
    }
  }
  if (movedKeys > 0) {
    await saveAccessKeyStore(keysStore);
  }

  rolesStore.roles = rolesStore.roles.filter((r) => r.id !== id);
  await Promise.all([
    saveRolesStore(rolesStore),
    deleteRoleDbAsync(id),
    deleteRoleDutyAsync(id),
    reassignDeletedRoleVideosToDefault(id),
  ]);

  logAuditEvent({
    req,
    category: 'admin',
    severity: 'warning',
    action: `Xóa Role "${id}"`,
    details: `Đã xóa Role và chuyển ${movedKeys} Key về Mặc định.`,
    isDestructive: true,
  });

  res.json({ ok: true, movedKeys });
});

// ================= VIDEO ARCHIVE BY ROLE (UPLOAD + ADMIN VAULT) =================
router.post('/videos/archive/start', requireUserOrAdmin, async (req, res) => {
  try {
    const {
      fileName = 'ems-video.mp4',
      mimeType = 'video/mp4',
      fileSize = 0,
      recordDate = '',
      scanSummary = '',
      staffCount = 0,
      roleId = '',
    } = req.body || {};

    // Regular users are strictly locked to req.effectiveRole; Admin may pick target roleId explicitly
    const targetRole =
      req.isAdminActor && roleId
        ? findRoleById(roleId, req.rolesStore)
        : req.effectiveRole;

    const actorLabel = req.accessKeyInfo?.label
      ? req.accessKeyInfo.label
      : verifyAdminSessionFromReq(req)
        ? 'Admin'
        : 'Người dùng';

    const videoId = makeId('vidarc');
    const session = await startVideoArchiveSession({
      videoId,
      roleId: targetRole.id,
      roleName: targetRole.name,
      roleColor: targetRole.color,
      fileName,
      mimeType,
      fileSize,
      recordDate: normalizeDateStr(recordDate),
      uploadedBy: actorLabel,
      uploadedByKeyId: req.accessKeyInfo?.id || null,
      scanSummary,
      staffCount,
    });

    res.json({ ok: true, ...session });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Không thể khởi tạo phiên lưu video.',
    });
  }
});

router.post(
  '/videos/archive/chunk',
  requireUserOrAdmin,
  express.raw({ type: '*/*', limit: '20mb' }),
  async (req, res) => {
    try {
      const videoId = String(req.headers['x-archive-video-id'] || '').trim();
      const partIndex = Number(req.headers['x-archive-part-index'] || 0);
      const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || '');
      if (!videoId || !buffer.length) {
        return res.status(400).json({ error: 'Thiếu dữ liệu gói video.' });
      }
      const out = await appendVideoArchiveChunk({ videoId, partIndex, buffer });
      res.json(out);
    } catch (err) {
      res.status(err.status || 500).json({
        error: err instanceof Error ? err.message : 'Không thể lưu gói video.',
      });
    }
  }
);

router.post('/videos/archive/finish', requireUserOrAdmin, async (req, res) => {
  try {
    const { videoId = '', scanSummary = '', staffCount = 0, recordDate = '' } = req.body || {};
    if (!videoId) {
      return res.status(400).json({ error: 'Thiếu mã phiên video.' });
    }
    const record = await finalizeVideoArchiveSession({
      videoId,
      scanSummary,
      staffCount,
      recordDate: recordDate ? normalizeDateStr(recordDate) : '',
    });
    res.json({ ok: true, video: record });
  } catch (err) {
    res.status(err.status || 500).json({
      error: err instanceof Error ? err.message : 'Không thể hoàn tất lưu video.',
    });
  }
});

router.get('/admin/videos', requireAdmin, async (req, res) => {
  const forceRefresh = req.query.refresh === '1';
  const [store, rolesStore, bucketStatus] = await Promise.all([
    getVideoArchiveStore(forceRefresh),
    getRolesStore(forceRefresh),
    checkVideoBucketStatus(forceRefresh),
  ]);

  const videos = (store.items || []).map((item) => {
    const liveRole = findRoleById(item.roleId || DEFAULT_ROLE_ID, rolesStore);
    return {
      ...item,
      roleId: liveRole.id,
      roleName: liveRole.name,
      roleColor: liveRole.color,
      partsCount: Array.isArray(item.parts) ? item.parts.length : 0,
    };
  });

  const byRole = {};
  for (const r of rolesStore.roles) {
    byRole[r.id] = { count: 0, bytes: 0 };
  }
  let totalBytes = 0;
  let cloudCount = 0;
  let localCount = 0;
  for (const v of videos) {
    const sz = Number(v.fileSize) || 0;
    totalBytes += sz;
    if (v.storageType === 'supabase') cloudCount++;
    else localCount++;
    if (!byRole[v.roleId]) byRole[v.roleId] = { count: 0, bytes: 0 };
    byRole[v.roleId].count++;
    byRole[v.roleId].bytes += sz;
  }

  res.json({
    ok: true,
    videos,
    roles: rolesStore.roles,
    bucketStatus,
    retentionDays: Number(store.retentionDays) || 0,
    quotaBytes: 1024 * 1024 * 1024, // 1 GB Supabase Free storage reference
    stats: {
      totalCount: videos.length,
      totalBytes,
      cloudCount,
      localCount,
      byRole,
    },
  });
});

router.put('/admin/videos/settings', requireAdmin, async (req, res) => {
  const retentionDays = Math.max(0, Math.min(365, Number(req.body?.retentionDays) || 0));
  const store = await getVideoArchiveStore();
  store.retentionDays = retentionDays;
  await saveVideoArchiveStore(store);
  const pruned = retentionDays > 0 ? await pruneExpiredVideos(retentionDays) : { removedCount: 0, freedBytes: 0 };
  logAuditEvent({
    req,
    category: 'admin',
    severity: 'info',
    action:
      retentionDays > 0
        ? `Bật tự động dọn Kho Video quá ${retentionDays} ngày`
        : 'Tắt tự động dọn Kho Video (giữ vĩnh viễn)',
    details: pruned.removedCount > 0 ? `Đã dọn ngay ${pruned.removedCount} video quá hạn.` : '',
  });
  res.json({ ok: true, retentionDays, pruned });
});

router.post('/admin/videos/prune', requireAdmin, async (req, res) => {
  const days = req.body?.days !== undefined ? Number(req.body.days) : null;
  const pruned = await pruneExpiredVideos(days);
  if (pruned.removedCount > 0) {
    logAuditEvent({
      req,
      category: 'admin',
      severity: 'warning',
      action: `Dọn ${pruned.removedCount} video quá hạn trong Kho Video`,
      details: `Giải phóng ${(pruned.freedBytes / (1024 * 1024)).toFixed(1)} MB.`,
    });
  }
  res.json({ ok: true, ...pruned });
});

router.get('/admin/videos/:id/stream', requireAdmin, async (req, res) => {
  try {
    const store = await getVideoArchiveStore();
    const video = (store.items || []).find((v) => v.id === req.params.id);
    if (!video || !Array.isArray(video.parts) || video.parts.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy video này trong kho lưu trữ.' });
    }

    const parts = video.parts;
    const totalSize = parts.reduce((sum, p) => sum + (Number(p.size) || 0), 0);
    const mimeType = video.mimeType || 'video/mp4';
    const isDownload = req.query.download === '1';
    const safeFileName = encodeURIComponent(video.fileName || `${video.id}.mp4`);

    if (isDownload) {
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Content-Length', String(totalSize));
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="ems-video.mp4"; filename*=UTF-8''${safeFileName}`
      );
      for (const part of parts) {
        const buf = await readVideoPartBuffer(video, part);
        if (!res.writableEnded) {
          res.write(buf);
        }
      }
      return res.end();
    }

    const rangeHeader = req.headers.range;
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=3600');

    if (rangeHeader && /^bytes=\d*-\d*$/.test(rangeHeader)) {
      const [rawStart, rawEnd] = rangeHeader.replace(/^bytes=/, '').split('-');
      let start = rawStart ? Number(rawStart) : 0;
      let end = rawEnd ? Number(rawEnd) : Math.min(start + 8 * 1024 * 1024 - 1, totalSize - 1);
      if (Number.isNaN(start) || start < 0) start = 0;
      if (Number.isNaN(end) || end >= totalSize) end = totalSize - 1;
      if (start > end || start >= totalSize) {
        res.setHeader('Content-Range', `bytes */${totalSize}`);
        return res.status(416).end();
      }
      // Keep each HTTP 206 window <= 8 MiB so seeking in <video> is instant & low-RAM
      end = Math.min(end, start + 8 * 1024 * 1024 - 1, totalSize - 1);

      const sliceBuffers = [];
      let cursor = 0;
      for (const part of parts) {
        const pSize = Number(part.size) || 0;
        const pStart = cursor;
        const pEnd = cursor + pSize - 1;
        cursor += pSize;
        if (pEnd < start || pStart > end) continue;
        const buf = await readVideoPartBuffer(video, part);
        const relStart = Math.max(0, start - pStart);
        const relEnd = Math.min(pSize - 1, end - pStart);
        sliceBuffers.push(buf.subarray(relStart, relEnd + 1));
      }

      const payload = Buffer.concat(sliceBuffers);
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
      res.setHeader('Content-Length', String(payload.length));
      res.setHeader('Content-Type', mimeType);
      return res.end(payload);
    }

    // No Range header: stream full file sequentially
    res.status(200);
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Length', String(totalSize));
    for (const part of parts) {
      const buf = await readVideoPartBuffer(video, part);
      if (!res.writableEnded) {
        res.write(buf);
      }
    }
    return res.end();
  } catch (err) {
    console.error('Lỗi phát/tải video kho lưu trữ:', err);
    if (!res.headersSent) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Không thể phát video này.',
      });
    } else {
      res.end();
    }
  }
});

router.put('/admin/videos/:id', requireAdmin, async (req, res) => {
  const { roleId } = req.body || {};
  const [store, rolesStore] = await Promise.all([getVideoArchiveStore(), getRolesStore()]);
  const target = (store.items || []).find((v) => v.id === req.params.id);
  if (!target) {
    return res.status(404).json({ error: 'Không tìm thấy video.' });
  }
  if (roleId) {
    const nextRole = findRoleById(roleId, rolesStore);
    target.roleId = nextRole.id;
    target.roleName = nextRole.name;
    target.roleColor = nextRole.color;
  }
  await saveVideoArchiveStore(store);
  res.json({ ok: true, video: target });
});

router.delete('/admin/videos/:id', requireAdmin, async (req, res) => {
  const ok = await deleteVideoArchiveById(req.params.id);
  if (!ok) {
    return res.status(404).json({ error: 'Không tìm thấy video cần xóa.' });
  }
  logAuditEvent({
    req,
    category: 'admin',
    severity: 'warning',
    action: 'Xóa video trong Kho lưu trữ',
    details: `Mã video đã xóa: ${req.params.id}`,
    isDestructive: true,
  });
  res.json({ ok: true });
});

// ================= ADMIN KEY MANAGEMENT & TRACKING =================
router.get('/admin/keys', requireAdmin, async (req, res) => {
  const forceCloud = req.query.refresh === '1';
  const isMaster = req.adminAuth?.type === 'master';
  const [store, rolesStore] = await Promise.all([
    getAccessKeyStore(forceCloud),
    getRolesStore(forceCloud),
  ]);
  const now = Date.now();
  const ONLINE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes

  const enrichedKeys = store.keys.map((k) => {
    const effectiveStatus = getKeyEffectiveStatus(k);
    const lastMs = k.lastUsedAt ? new Date(k.lastUsedAt).getTime() : 0;
    const isOnline = effectiveStatus === 'active' && lastMs > 0 && now - lastMs <= ONLINE_WINDOW_MS;
    const wsRole = findRoleById(k.workspaceRoleId || DEFAULT_ROLE_ID, rolesStore);
    const base = {
      ...k,
      role: normalizeKeyRole(k.role),
      effect: normalizeKeyEffect(k.effect),
      // Strictly ONLY Master /admin sees wallpaper assignments (Key Admins cannot see or assign wallpapers)
      wallpaper: isMaster ? normalizeKeyWallpaper(k.wallpaper) : 'none',
      workspaceRoleId: wsRole.id,
      workspaceRole: { id: wsRole.id, name: wsRole.name, color: wsRole.color },
      effectiveStatus,
      isOnline: isMaster ? isOnline : false,
    };
    // Strip tracking telemetry (IPs, devices, recent activity logs, online state) for non-master Key Admins
    if (!isMaster) {
      return {
        ...base,
        lastUsedAt: null,
        lastActivePath: '',
        lastIp: '',
        lastUserAgent: '',
        loginCount: 0,
        aiScanCount: 0,
        recentLogs: [],
      };
    }
    return base;
  });

  const stats = {
    total: enrichedKeys.length,
    active: enrichedKeys.filter((k) => k.effectiveStatus === 'active').length,
    online: isMaster ? enrichedKeys.filter((k) => k.isOnline).length : 0,
    admins: enrichedKeys.filter((k) => k.role === 'admin').length,
    revokedOrExpired: enrichedKeys.filter((k) => k.effectiveStatus !== 'active').length,
    totalAiScans: isMaster ? enrichedKeys.reduce((acc, k) => acc + (Number(k.aiScanCount) || 0), 0) : 0,
    totalLogins: isMaster ? enrichedKeys.reduce((acc, k) => acc + (Number(k.loginCount) || 0), 0) : 0,
  };

  res.json({
    ok: true,
    requireKeyForUsers: store.requireKeyForUsers,
    keys: enrichedKeys,
    roles: rolesStore.roles,
    stats,
  });
});

router.put('/admin/keys/settings', requireAdmin, async (req, res) => {
  const store = await getAccessKeyStore();
  store.requireKeyForUsers = Boolean(req.body?.requireKeyForUsers);
  await saveAccessKeyStore(store);
  logAuditEvent({
    req,
    category: 'admin',
    severity: 'warning',
    action: store.requireKeyForUsers
      ? 'Bật cổng bảo vệ yêu cầu nhập Key'
      : 'Tắt cổng bảo vệ yêu cầu nhập Key (mở tự do)',
    details: `requireKeyForUsers = ${store.requireKeyForUsers}`,
  });
  res.json({ ok: true, requireKeyForUsers: store.requireKeyForUsers });
});

router.post('/admin/keys', requireAdmin, async (req, res) => {
  const isMaster = req.adminAuth?.type === 'master';
  const {
    label = '',
    customCode = '',
    prefix = 'EMS',
    expiresAt = '',
    maxDevices = 1,
    role = 'user',
    effect = 'none',
    wallpaper = 'none',
    workspaceRoleId = DEFAULT_ROLE_ID,
  } = req.body || {};
  const [store, rolesStore] = await Promise.all([getAccessKeyStore(), getRolesStore()]);
  const wsRole = findRoleById(workspaceRoleId, rolesStore);

  let code = String(customCode || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '-');
  if (!code) {
    do {
      code = generateKeyCode(prefix);
    } while (store.keys.some((k) => k.code.toUpperCase() === code));
  } else if (store.keys.some((k) => k.code.toUpperCase() === code)) {
    return res.status(400).json({ error: `Mã Key "${code}" đã tồn tại. Hãy chọn mã khác!` });
  }

  const now = new Date().toISOString();
  const newKey = {
    id: makeId('key'),
    code,
    label: String(label || 'Người dùng EMS').trim(),
    role: normalizeKeyRole(role),
    effect: normalizeKeyEffect(effect),
    // Strictly Master /admin-only: non-master Key Admins cannot assign 3D wallpapers
    wallpaper: isMaster ? normalizeKeyWallpaper(wallpaper) : 'none',
    workspaceRoleId: wsRole.id,
    status: 'active',
    expiresAt: /^\d{4}-\d{2}-\d{2}$/.test(String(expiresAt || '').trim())
      ? String(expiresAt).trim()
      : null,
    maxDevices: Math.max(0, Number(maxDevices) || 0),
    devices: [],
    createdAt: now,
    lastUsedAt: null,
    lastActivePath: '',
    lastIp: '',
    lastUserAgent: '',
    loginCount: 0,
    aiScanCount: 0,
    recentLogs: [],
  };

  store.keys.unshift(newKey);
  await saveAccessKeyStore(store);
  logAuditEvent({
    req,
    category: 'admin',
    severity: newKey.role === 'admin' ? 'warning' : 'info',
    action: `Tạo Key mới cho "${newKey.label}" (${newKey.code})`,
    details: `Quyền: ${newKey.role === 'admin' ? 'Admin' : 'Người dùng'} • Role: ${wsRole.name}`,
    roleId: wsRole.id,
    roleName: wsRole.name,
  });
  res.json({
    ok: true,
    key: {
      ...newKey,
      workspaceRole: { id: wsRole.id, name: wsRole.name, color: wsRole.color },
      effectiveStatus: 'active',
      isOnline: false,
    },
  });
});

router.put('/admin/keys/:id', requireAdmin, async (req, res) => {
  const isMaster = req.adminAuth?.type === 'master';
  const { id } = req.params;
  const {
    label,
    status,
    role,
    effect,
    wallpaper,
    workspaceRoleId,
    expiresAt,
    maxDevices,
    resetDevices,
  } = req.body || {};
  if (wallpaper !== undefined && !isMaster) {
    logAuditEvent({
      req,
      category: 'security',
      severity: 'alert',
      action: 'Chặn Key Admin cố cấp Hình nền 3D cho Key',
      details: `Key Admin đã cố gọi API gắn wallpaper="${String(wallpaper)}" (đã chặn 403 — chỉ /admin gốc được phép).`,
    });
    return res.status(403).json({
      error: 'Chỉ Admin gốc (/admin) mới được xem và cấp Hình nền 3D cho Key.',
    });
  }
  const [store, rolesStore] = await Promise.all([getAccessKeyStore(), getRolesStore()]);
  const idx = store.keys.findIndex((k) => k.id === id);
  if (idx === -1) {
    return res.status(404).json({ error: 'Không tìm thấy Key.' });
  }

  const target = store.keys[idx];
  const prevRole = normalizeKeyRole(target.role);
  const prevWsRoleId = normalizeWorkspaceRoleId(target.workspaceRoleId || DEFAULT_ROLE_ID, rolesStore);
  const prevWallpaper = normalizeKeyWallpaper(target.wallpaper);
  if (label !== undefined) target.label = String(label).trim() || target.label;
  if (status === 'active' || status === 'revoked') target.status = status;
  if (effect !== undefined) target.effect = normalizeKeyEffect(effect);
  if (wallpaper !== undefined && isMaster) target.wallpaper = normalizeKeyWallpaper(wallpaper);
  if (role === 'admin' || role === 'user') {
    target.role = role;
    if (role !== prevRole) {
      if (!Array.isArray(target.recentLogs)) target.recentLogs = [];
      target.recentLogs.unshift({
        at: new Date().toISOString(),
        action: role === 'admin' ? 'Được nâng quyền lên Admin' : 'Bị hạ quyền xuống Người dùng',
        ip: getClientIp(req),
        device: summarizeUserAgent(req.headers['user-agent']),
      });
      target.recentLogs = target.recentLogs.slice(0, 20);
    }
  }
  if (workspaceRoleId !== undefined) {
    const nextWsRole = findRoleById(workspaceRoleId, rolesStore);
    target.workspaceRoleId = nextWsRole.id;
    if (nextWsRole.id !== prevWsRoleId) {
      if (!Array.isArray(target.recentLogs)) target.recentLogs = [];
      target.recentLogs.unshift({
        at: new Date().toISOString(),
        action: `Chuyển sang Role: ${nextWsRole.name}`,
        ip: getClientIp(req),
        device: summarizeUserAgent(req.headers['user-agent']),
      });
      target.recentLogs = target.recentLogs.slice(0, 20);
    }
  }
  if (expiresAt !== undefined) {
    target.expiresAt = /^\d{4}-\d{2}-\d{2}$/.test(String(expiresAt || '').trim())
      ? String(expiresAt).trim()
      : null;
  }
  if (maxDevices !== undefined) target.maxDevices = Math.max(0, Number(maxDevices) || 0);
  if (resetDevices) target.devices = [];

  await saveAccessKeyStore(store);
  const finalWsRole = findRoleById(target.workspaceRoleId || DEFAULT_ROLE_ID, rolesStore);
  const changes = [];
  if (role && role !== prevRole) changes.push(role === 'admin' ? 'Nâng lên Admin' : 'Hạ xuống User');
  if (status) changes.push(status === 'revoked' ? 'Khóa Key' : 'Mở khóa Key');
  if (workspaceRoleId && finalWsRole.id !== prevWsRoleId) changes.push(`Đổi Role → ${finalWsRole.name}`);
  if (wallpaper !== undefined && normalizeKeyWallpaper(target.wallpaper) !== prevWallpaper) {
    changes.push(`Hình nền 3D → ${normalizeKeyWallpaper(target.wallpaper)}`);
  }
  if (resetDevices) changes.push('Reset thiết bị');
  if (changes.length > 0) {
    logAuditEvent({
      req,
      category: 'admin',
      severity: status === 'revoked' || role === 'admin' ? 'warning' : 'info',
      action: `Cập nhật Key "${target.label}" (${target.code})`,
      details: changes.join(' • '),
      roleId: finalWsRole.id,
      roleName: finalWsRole.name,
    });
  }
  res.json({
    ok: true,
    key: {
      ...target,
      role: normalizeKeyRole(target.role),
      effect: normalizeKeyEffect(target.effect),
      wallpaper: isMaster ? normalizeKeyWallpaper(target.wallpaper) : 'none',
      workspaceRoleId: finalWsRole.id,
      workspaceRole: { id: finalWsRole.id, name: finalWsRole.name, color: finalWsRole.color },
      effectiveStatus: getKeyEffectiveStatus(target),
    },
  });
});

router.delete('/admin/keys/:id', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const store = await getAccessKeyStore();
  const target = store.keys.find((k) => k.id === id);
  store.keys = store.keys.filter((k) => k.id !== id);
  await saveAccessKeyStore(store);
  logAuditEvent({
    req,
    category: 'admin',
    severity: 'warning',
    action: `Xóa Key "${target?.label || id}" (${target?.code || ''})`,
    details: 'Key truy cập đã bị xóa vĩnh viễn.',
    isDestructive: true,
  });
  res.json({ ok: true });
});

// ================= ADMIN -> USER INBOX NOTIFICATIONS =================
function resolveNotificationReader(req) {
  if (req.accessKeyInfo?.id) {
    return {
      role: 'key',
      keyId: req.accessKeyInfo.id,
      readerId: req.accessKeyInfo.id,
      readerLabel: req.accessKeyInfo.label || req.accessKeyInfo.code || 'Người dùng',
    };
  }
  if (verifyAdminSessionFromReq(req)) {
    return {
      role: 'admin',
      keyId: null,
      readerId: 'master_admin',
      readerLabel: 'Admin',
    };
  }
  const clientDeviceId = String(req.query?.readerId || req.body?.readerId || '').trim().slice(0, 64);
  return {
    role: 'open',
    keyId: null,
    readerId: clientDeviceId || 'guest_reader',
    readerLabel: 'Người dùng',
  };
}

router.get('/notifications', requireUserOrAdmin, async (req, res) => {
  const reader = resolveNotificationReader(req);
  const store = await getNotificationsStore(req.query.refresh === '1');
  const visible = store.items
    .filter((n) => isNotificationVisibleToUser(n, reader))
    .map((n) => {
      const readMap = n.readBy && typeof n.readBy === 'object' ? n.readBy : {};
      const readEntry = readMap[reader.readerId] || null;
      return {
        id: n.id,
        title: n.title,
        message: n.message,
        priority: normalizePriority(n.priority),
        targetType: n.targetType === 'keys' ? 'keys' : 'all',
        senderLabel: n.senderLabel || 'Admin',
        createdAt: n.createdAt,
        isRead: Boolean(readEntry),
        readAt: readEntry?.readAt || null,
      };
    });

  const unreadCount = visible.filter((n) => !n.isRead).length;
  res.json({ ok: true, notifications: visible, unreadCount });
});

router.post('/notifications/:id/read', requireUserOrAdmin, async (req, res) => {
  const { id } = req.params;
  const reader = resolveNotificationReader(req);
  const store = await getNotificationsStore();
  const target = store.items.find((n) => n.id === id);
  if (!target) {
    return res.status(404).json({ error: 'Thông báo không tồn tại.' });
  }
  if (!target.readBy || typeof target.readBy !== 'object') {
    target.readBy = {};
  }
  if (!target.readBy[reader.readerId]) {
    target.readBy[reader.readerId] = {
      label: reader.readerLabel,
      readAt: new Date().toISOString(),
    };
    await saveNotificationsStore(store);
  }
  res.json({ ok: true });
});

router.post('/notifications/read-all', requireUserOrAdmin, async (req, res) => {
  const reader = resolveNotificationReader(req);
  const store = await getNotificationsStore();
  const now = new Date().toISOString();
  let changed = false;
  for (const n of store.items) {
    if (!isNotificationVisibleToUser(n, reader)) continue;
    if (!n.readBy || typeof n.readBy !== 'object') n.readBy = {};
    if (!n.readBy[reader.readerId]) {
      n.readBy[reader.readerId] = { label: reader.readerLabel, readAt: now };
      changed = true;
    }
  }
  if (changed) {
    await saveNotificationsStore(store);
  }
  res.json({ ok: true });
});

router.get('/admin/notifications', requireAdmin, async (req, res) => {
  const store = await getNotificationsStore(req.query.refresh === '1');
  const notifications = store.items.map((n) => {
    const readMap = n.readBy && typeof n.readBy === 'object' ? n.readBy : {};
    const readList = Object.entries(readMap)
      .map(([readerId, info]) => ({
        readerId,
        label: info?.label || readerId,
        readAt: info?.readAt || '',
      }))
      .sort((a, b) => (b.readAt || '').localeCompare(a.readAt || ''));
    return {
      ...n,
      priority: normalizePriority(n.priority),
      readCount: readList.length,
      readList,
    };
  });
  res.json({ ok: true, notifications });
});

router.post('/admin/notifications', requireAdmin, async (req, res) => {
  const {
    title = '',
    message = '',
    priority = 'normal',
    targetType = 'all',
    targetKeyIds = [],
  } = req.body || {};

  const cleanTitle = String(title || '').trim();
  const cleanMessage = String(message || '').trim();
  if (!cleanTitle) {
    return res.status(400).json({ error: 'Vui lòng nhập tiêu đề thông báo.' });
  }
  if (!cleanMessage) {
    return res.status(400).json({ error: 'Vui lòng nhập nội dung thông báo.' });
  }

  const cleanTargetType = targetType === 'keys' ? 'keys' : 'all';
  const keyStore = await getAccessKeyStore();
  let finalKeyIds = [];
  let targetLabels = [];

  if (cleanTargetType === 'keys') {
    const requested = Array.isArray(targetKeyIds) ? targetKeyIds.map(String) : [];
    const matched = keyStore.keys.filter((k) => requested.includes(k.id));
    if (matched.length === 0) {
      return res.status(400).json({ error: 'Vui lòng chọn ít nhất 1 người dùng (Key) nhận thông báo.' });
    }
    finalKeyIds = matched.map((k) => k.id);
    targetLabels = matched.map((k) => `${k.label} (${k.code})`);
  }

  const senderLabel =
    req.adminAuth?.type === 'key' && req.adminAuth?.keyInfo?.label
      ? `Admin • ${req.adminAuth.keyInfo.label}`
      : 'Admin';

  const notif = {
    id: makeId('notif'),
    title: cleanTitle,
    message: cleanMessage,
    priority: normalizePriority(priority),
    targetType: cleanTargetType,
    targetKeyIds: finalKeyIds,
    targetLabels,
    senderLabel,
    createdAt: new Date().toISOString(),
    readBy: {},
  };

  const store = await getNotificationsStore();
  store.items.unshift(notif);
  await saveNotificationsStore(store);

  res.json({
    ok: true,
    notification: {
      ...notif,
      readCount: 0,
      readList: [],
    },
  });
});

router.delete('/admin/notifications/:id', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const store = await getNotificationsStore();
  store.items = store.items.filter((n) => n.id !== id);
  await saveNotificationsStore(store);
  res.json({ ok: true });
});

// ================= DUTY SCHEDULES (HOSPITAL & BAR +7 DAYS) =================
router.get('/duty/schedules', requireUserOrAdmin, async (req, res) => {
  const store = await getDutySchedulesStore(req.query.refresh === '1', req.effectiveRoleId);
  res.json({
    ok: true,
    roleId: req.effectiveRoleId,
    hospital: store.hospital || {},
    barOverrides: store.barOverrides || {},
    hospitalHistory: store.hospitalHistory || {},
    barHistory: store.barHistory || {},
    shiftSlots: DUTY_SHIFT_SLOTS,
    updatedAt: store.updatedAt,
  });
});

router.put('/duty/hospital/:date', requireUserOrAdmin, async (req, res) => {
  const dateKey = normalizeDateStr(req.params.date);
  const { slots = {}, slotNotes, note = '' } = req.body || {};
  const cleanSlots = sanitizeShiftSlotsMap(slots);
  const cleanNote = String(note || '').trim();

  const actorLabel = req.accessKeyInfo?.label
    ? req.accessKeyInfo.label
    : verifyAdminSessionFromReq(req)
      ? 'Admin'
      : 'Người dùng';

  const store = await getDutySchedulesStore(false, req.effectiveRoleId);
  if (!store.hospitalHistory) store.hospitalHistory = {};
  const prevHospitalDay = store.hospital[dateKey] ? JSON.parse(JSON.stringify(store.hospital[dateKey])) : null;
  const prevSlotNotes = store.hospital[dateKey]?.slotNotes || {};
  const cleanSlotNotes =
    slotNotes !== undefined ? sanitizeSlotNotesMap(slotNotes) : sanitizeSlotNotesMap(prevSlotNotes);
  const now = new Date().toISOString();

  if (
    Object.keys(cleanSlots).length === 0 &&
    Object.keys(cleanSlotNotes).length === 0 &&
    !cleanNote
  ) {
    delete store.hospital[dateKey];
  } else {
    const entry = {
      date: dateKey,
      slots: cleanSlots,
      slotNotes: cleanSlotNotes,
      note: cleanNote,
      updatedBy: actorLabel,
      updatedAt: now,
    };
    store.hospital[dateKey] = entry;
    // Always preserve saved snapshot in dedicated Hospital Duty History
    store.hospitalHistory[dateKey] = entry;
  }

  await saveDutySchedulesStore(store, req.effectiveRoleId);
  await recordKeyActivity(req, `Lưu Lịch trực Bệnh viện ngày ${formatDateVn(dateKey)}`, {
    pathName: '/lich-truc-benh-vien',
  }).catch(() => {});
  const totalSlots = Object.keys(cleanSlots).length;
  const prevTotalSlots = Object.keys(prevHospitalDay?.slots || {}).length;
  logAuditEvent({
    req,
    category: 'duty',
    severity: totalSlots === 0 && prevTotalSlots > 0 ? 'warning' : 'info',
    action:
      totalSlots === 0
        ? `Xóa trống Lịch trực Bệnh viện ngày ${formatDateVn(dateKey)}`
        : `Cập nhật Lịch trực Bệnh viện ngày ${formatDateVn(dateKey)}`,
    details: `Số ca có người: ${totalSlots}/16 ca • Ghi chú ca: ${Object.keys(cleanSlotNotes).length}`,
    isDestructive: totalSlots === 0 && prevTotalSlots > 0,
    snapshot:
      totalSlots === 0 && prevTotalSlots > 0 && prevHospitalDay
        ? { kind: 'duty', dutyKind: 'hospital', date: dateKey, schedule: prevHospitalDay }
        : null,
  });

  res.json({
    ok: true,
    roleId: req.effectiveRoleId,
    hospital: store.hospital,
    barOverrides: store.barOverrides,
    hospitalHistory: store.hospitalHistory,
    barHistory: store.barHistory || {},
  });
});

router.put('/duty/bar/:date', requireUserOrAdmin, async (req, res) => {
  const dateKey = normalizeDateStr(req.params.date);
  const { slots = {}, slotNotes, note = '', resetOverride = false } = req.body || {};
  const store = await getDutySchedulesStore(false, req.effectiveRoleId);
  if (!store.barHistory) store.barHistory = {};

  const actorLabel = req.accessKeyInfo?.label
    ? req.accessKeyInfo.label
    : verifyAdminSessionFromReq(req)
      ? 'Admin'
      : 'Người dùng';
  const now = new Date().toISOString();

  if (resetOverride) {
    delete store.barOverrides[dateKey];
  } else {
    const cleanSlots = sanitizeShiftSlotsMap(slots);
    const prevSlotNotes = store.barOverrides[dateKey]?.slotNotes || {};
    const cleanSlotNotes =
      slotNotes !== undefined ? sanitizeSlotNotesMap(slotNotes) : sanitizeSlotNotesMap(prevSlotNotes);
    const cleanNote = String(note || '').trim();
    const entry = {
      date: dateKey,
      slots: cleanSlots,
      slotNotes: cleanSlotNotes,
      note: cleanNote,
      updatedBy: actorLabel,
      updatedAt: now,
    };
    store.barOverrides[dateKey] = entry;
    if (Object.keys(cleanSlots).length > 0) {
      store.barHistory[dateKey] = entry;
    }
  }

  await saveDutySchedulesStore(store, req.effectiveRoleId);
  await recordKeyActivity(req, `Lưu Lịch trực Trạm Quán Bar ngày ${formatDateVn(dateKey)}`, {
    pathName: '/lich-truc-quan-bar',
  }).catch(() => {});
  logAuditEvent({
    req,
    category: 'duty',
    severity: 'info',
    action: resetOverride
      ? `Đồng bộ lại Lịch trực Quán Bar ngày ${formatDateVn(dateKey)} từ Bệnh viện`
      : `Cập nhật Lịch trực Quán Bar ngày ${formatDateVn(dateKey)}`,
    details: resetOverride ? 'Khôi phục lịch tự động theo Bệnh viện +7 ngày.' : 'Đã lưu thay đổi ca trực Quán Bar.',
  });

  res.json({
    ok: true,
    roleId: req.effectiveRoleId,
    hospital: store.hospital,
    barOverrides: store.barOverrides,
    hospitalHistory: store.hospitalHistory || {},
    barHistory: store.barHistory,
  });
});

router.delete('/duty/history/:kind/:date', requireUserOrAdmin, async (req, res) => {
  const kind = req.params.kind === 'bar' ? 'bar' : 'hospital';
  const dateKey = normalizeDateStr(req.params.date);
  const store = await getDutySchedulesStore(false, req.effectiveRoleId);
  if (!store.hospitalHistory) store.hospitalHistory = {};
  if (!store.barHistory) store.barHistory = {};

  const removedSchedule =
    kind === 'hospital'
      ? store.hospital[dateKey] || store.hospitalHistory[dateKey] || null
      : store.barHistory[dateKey] || store.barOverrides?.[dateKey] || null;

  if (kind === 'hospital') {
    delete store.hospital[dateKey];
    delete store.hospitalHistory[dateKey];
  } else {
    delete store.barHistory[dateKey];
    store.barOverrides[dateKey] = {
      date: dateKey,
      slots: {},
      note: '',
      updatedAt: new Date().toISOString(),
    };
  }

  await saveDutySchedulesStore(store, req.effectiveRoleId);
  const removedShiftCount = Object.keys(removedSchedule?.slots || {}).length;
  logAuditEvent({
    req,
    category: 'duty',
    severity: 'warning',
    action: `Xóa Lịch sử trực ${kind === 'hospital' ? 'Bệnh viện' : 'Quán Bar'} ngày ${formatDateVn(dateKey)}`,
    details: `Đã xóa dữ liệu trực ngày ${formatDateVn(dateKey)} (${removedShiftCount} ca có người).`,
    isDestructive: true,
    snapshot: removedSchedule
      ? { kind: 'duty', dutyKind: kind, date: dateKey, schedule: removedSchedule }
      : null,
  });
  res.json({
    ok: true,
    roleId: req.effectiveRoleId,
    hospital: store.hospital,
    barOverrides: store.barOverrides,
    hospitalHistory: store.hospitalHistory,
    barHistory: store.barHistory,
  });
});

router.get('/cloud/status', requireAdmin, (req, res) => {
  if (req.adminAuth?.type !== 'master') {
    logAuditEvent({
      req,
      category: 'security',
      severity: 'alert',
      action: 'Chặn Key Admin xem cấu hình Đám mây Supabase',
      details: 'Key Admin đã cố gọi API xem cấu hình Đám mây Supabase (đã bị chặn 403).',
    });
    return res.status(403).json({
      error: 'Chỉ Admin gốc (đăng nhập trực tiếp tại /admin) mới có quyền xem cấu hình Đám mây Supabase.',
    });
  }
  res.json({
    ok: true,
    cloud: getCloudStatus(),
    schemaSql: getSchemaSql(),
  });
});

router.post('/cloud/connect', requireAdmin, async (req, res) => {
  if (req.adminAuth?.type !== 'master') {
    logAuditEvent({
      req,
      category: 'security',
      severity: 'alert',
      action: 'Chặn Key Admin cố kết nối/đổi Đám mây Supabase',
      details: 'Key Admin đã cố gửi yêu cầu thay đổi kết nối Supabase (đã bị chặn 403).',
    });
    return res.status(403).json({
      error: 'Chỉ Admin gốc (đăng nhập trực tiếp tại /admin) mới có quyền cấu hình Đám mây Supabase.',
    });
  }
  try {
    const { url, key, pushLocal = true } = req.body || {};
    const saveRes = await saveCloudCredentials({ url, key });
    if (!saveRes.ok) {
      return res.status(400).json({
        error: saveRes.error,
        needsSchema: Boolean(saveRes.needsSchema),
        cloud: getCloudStatus(),
      });
    }

    let pushed = null;
    if (pushLocal) {
      const localDb = readDb();
      pushed = await pushFullLocalDbToSupabase(localDb);
    }

    const db = await readDbAsync();
    logAuditEvent({
      req,
      category: 'admin',
      severity: 'warning',
      action: 'Cập nhật kết nối Đám mây Supabase',
      details: `Đã kết nối thành công tới ${getCloudStatus().url}.`,
    });
    res.json({
      ok: true,
      cloud: getCloudStatus(),
      pushed,
      db: { ...db, cloud: getPublicCloudBadge() },
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Không thể kết nối tới Supabase.',
      cloud: getCloudStatus(),
    });
  }
});

router.post('/cloud/sync-push', requireAdmin, async (req, res) => {
  if (req.adminAuth?.type !== 'master') {
    logAuditEvent({
      req,
      category: 'security',
      severity: 'alert',
      action: 'Chặn Key Admin cố đẩy đồng bộ Đám mây Supabase',
      details: 'Key Admin đã cố gọi API đồng bộ Supabase (đã bị chặn 403).',
    });
    return res.status(403).json({
      error: 'Chỉ Admin gốc (đăng nhập trực tiếp tại /admin) mới có quyền đồng bộ Đám mây Supabase.',
    });
  }
  try {
    const localDb = readDb();
    const pushed = await pushFullLocalDbToSupabase(localDb);
    const db = await readDbAsync();
    logAuditEvent({
      req,
      category: 'admin',
      severity: 'info',
      action: 'Đẩy đồng bộ dữ liệu lên Đám mây Supabase',
      details: `Đã đẩy ${pushed.pushedDays} ngày và ${pushed.pushedScans} bản lịch sử lên Cloud.`,
    });
    res.json({
      ok: true,
      pushed,
      cloud: getCloudStatus(),
      db: { ...db, cloud: getPublicCloudBadge() },
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Không thể đồng bộ lên Supabase.',
      cloud: getCloudStatus(),
    });
  }
});

router.post('/cloud/disconnect', requireAdmin, (req, res) => {
  if (req.adminAuth?.type !== 'master') {
    logAuditEvent({
      req,
      category: 'security',
      severity: 'alert',
      action: 'Chặn Key Admin cố ngắt kết nối Đám mây Supabase',
      details: 'Key Admin đã cố ngắt kết nối Supabase Cloud (đã bị chặn 403).',
    });
    return res.status(403).json({
      error: 'Chỉ Admin gốc (đăng nhập trực tiếp tại /admin) mới có quyền ngắt kết nối Đám mây Supabase.',
    });
  }
  disconnectCloudCredentials();
  logAuditEvent({
    req,
    category: 'admin',
    severity: 'warning',
    action: 'Ngắt kết nối Đám mây Supabase',
    details: 'Admin gốc đã ngắt kết nối Supabase Cloud.',
  });
  res.json({ ok: true, cloud: getCloudStatus() });
});

router.get('/models', async (req, res) => {
  try {
    const apiKey = req.headers['x-gemini-api-key'] || '';
    const models = await listAvailableVisionModels(String(apiKey));
    res.json({ ok: true, models });
  } catch (err) {
    const status = err.code === 'MISSING_API_KEY' ? 401 : 500;
    res.status(status).json({ error: formatFriendlyError(err) });
  }
});

router.get('/data', requireUserOrAdmin, async (req, res) => {
  const db = await readDbForRoleAsync(req.effectiveRoleId);
  res.json(buildClientDbResponse(req, db));
});

router.post('/analyze/frames', requireUserOrAdmin, memoryUpload.array('files', 40), async (req, res) => {
  try {
    const files = req.files || [];
    if (!files.length) {
      return res.status(400).json({ error: 'Vui lòng tải lên ít nhất 1 hình ảnh hoặc khung hình video.' });
    }
    const apiKey = req.headers['x-gemini-api-key'] || req.body.apiKey || '';
    const model = req.body.model || '';
    const customPrompt = req.body.customPrompt || '';
    const sourceType = req.body.sourceType || 'image';
    const targetNames = parseTargetNames(req.body.targetNames);
    const deepHunt = req.body.deepHunt === 'true' || req.body.deepHunt === true;
    const recordDate = normalizeDateStr(req.body.recordDate);

    const result = await analyzeImageBatch({
      files,
      apiKey: String(apiKey),
      model: String(model),
      customPrompt: String(customPrompt),
      sourceType: String(sourceType),
      targetNames,
      deepHunt,
      recordDate,
    });

    await recordKeyActivity(
      req,
      `Quét AI ${sourceType === 'video' ? 'Video' : 'Ảnh'} (${files.length} khung • Ngày ${formatDateVn(recordDate)})`,
      { incrementAiScan: true, pathName: '/' }
    ).catch(() => {});

    res.json({ ok: true, result });
  } catch (err) {
    console.error('Lỗi /analyze/frames:', err);
    const status = err.code === 'MISSING_API_KEY' ? 401 : 500;
    res.status(status).json({
      error: formatFriendlyError(err),
      code: err.code || 'ANALYSIS_ERROR',
    });
  }
});

router.post('/analyze/video/start-upload', requireUserOrAdmin, async (req, res) => {
  try {
    const apiKey = req.headers['x-gemini-api-key'] || req.body?.apiKey || '';
    const { fileName, mimeType, fileSize } = req.body || {};
    const session = await startGeminiVideoUploadSession({
      fileName,
      mimeType,
      fileSize,
      apiKey: String(apiKey),
    });
    res.json({ ok: true, ...session });
  } catch (err) {
    console.error('Lỗi /analyze/video/start-upload:', err);
    const status = err.code === 'MISSING_API_KEY' ? 401 : err.status || 500;
    res.status(status).json({
      error: formatFriendlyError(err),
      code: err.code || 'VIDEO_UPLOAD_START_ERROR',
    });
  }
});

router.post(
  '/analyze/video/upload-chunk',
  requireUserOrAdmin,
  express.raw({ type: 'application/octet-stream', limit: '25mb' }),
  async (req, res) => {
    try {
      const sessionId = String(req.headers['x-upload-session-id'] || '').trim();
      const offset = Number(req.headers['x-upload-offset'] || 0);
      const isFinal = String(req.headers['x-upload-final'] || '') === '1';
      const chunkBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);

      if (!sessionId) {
        return res.status(400).json({ error: 'Thiếu mã phiên tải video.' });
      }

      const result = await uploadGeminiVideoChunk({
        sessionId,
        offset,
        chunkBuffer,
        isFinal,
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      console.error('Lỗi /analyze/video/upload-chunk:', err);
      const status = err.status || 500;
      res.status(status).json({
        error: formatFriendlyError(err),
        code: err.code || 'VIDEO_UPLOAD_CHUNK_ERROR',
      });
    }
  }
);

router.post('/analyze/video/status', requireUserOrAdmin, async (req, res) => {
  try {
    const apiKey = req.headers['x-gemini-api-key'] || req.body?.apiKey || '';
    const { fileName } = req.body || {};
    if (!fileName) {
      return res.status(400).json({ error: 'Thiếu mã tệp video cần kiểm tra.' });
    }
    const statusInfo = await getGeminiFileStatus({
      fileName: String(fileName),
      apiKey: String(apiKey),
    });
    res.json({ ok: true, file: statusInfo });
  } catch (err) {
    console.error('Lỗi /analyze/video/status:', err);
    const status = err.code === 'MISSING_API_KEY' ? 401 : err.status || 500;
    res.status(status).json({
      error: formatFriendlyError(err),
      code: err.code || 'VIDEO_STATUS_ERROR',
    });
  }
});

router.post('/analyze/video/analyze-uri', requireUserOrAdmin, async (req, res) => {
  const wantsStream = String(req.headers['x-stream-progress'] || '') === '1';
  const apiKey = req.headers['x-gemini-api-key'] || req.body?.apiKey || '';
  const {
    fileUri,
    fileName,
    mimeType = 'video/mp4',
    model = '',
    customPrompt = '',
    targetNames = [],
    recordDate = '',
    videoDurationSec = 0,
  } = req.body || {};

  if (!fileUri) {
    return res.status(400).json({ error: 'Thiếu đường dẫn tệp video trên Google Gemini.' });
  }

  const parsedTargets = parseTargetNames(targetNames);
  const expectedCount = parsedTargets.length > 0 ? parsedTargets.length : 20;

  if (!wantsStream) {
    try {
      const result = await analyzeUploadedVideoUri({
        fileUri: String(fileUri),
        fileName: String(fileName || ''),
        mimeType: String(mimeType),
        apiKey: String(apiKey),
        model: String(model),
        customPrompt: String(customPrompt),
        targetNames: parsedTargets,
        recordDate: normalizeDateStr(recordDate),
        videoDurationSec: Number(videoDurationSec) || 0,
      });

      await recordKeyActivity(
        req,
        `Quét AI Video nguyên bản (Ngày ${formatDateVn(normalizeDateStr(recordDate))})`,
        { incrementAiScan: true, pathName: '/' }
      ).catch(() => {});

      return res.json({ ok: true, result });
    } catch (err) {
      console.error('Lỗi /analyze/video/analyze-uri:', err);
      const status = err.code === 'MISSING_API_KEY' ? 401 : err.status || 500;
      return res.status(status).json({
        error: formatFriendlyError(err),
        code: err.code || 'VIDEO_ANALYZE_URI_ERROR',
      });
    }
  }

  // Live NDJSON Streaming Progress mode (keeps Render connection alive & moves progress bar in real time!)
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const sendLine = (obj) => {
    if (!res.writableEnded) {
      res.write(`${JSON.stringify(obj)}\n`);
    }
  };

  let receivedFirstStaff = false;
  let waitingTicks = 0;
  let activeModelLabel = String(model || 'Gemini AI');
  const heartbeat = setInterval(() => {
    if (receivedFirstStaff) return;
    waitingTicks++;
    const pct = Math.min(65, 56 + waitingTicks);
    sendLine({
      type: 'progress',
      pct,
      message: `AI (${activeModelLabel}) đang xem toàn bộ video HD... (${waitingTicks * 3}s)`,
    });
  }, 3000);

  try {
    const result = await analyzeUploadedVideoUri({
      fileUri: String(fileUri),
      fileName: String(fileName || ''),
      mimeType: String(mimeType),
      apiKey: String(apiKey),
      model: String(model),
      customPrompt: String(customPrompt),
      targetNames: parsedTargets,
      recordDate: normalizeDateStr(recordDate),
      videoDurationSec: Number(videoDurationSec) || 0,
      onProgress: (ev) => {
        if (ev.stage === 'model_start') {
          activeModelLabel = ev.model;
          const segText = ev.segmentCount > 1 ? `song song ${ev.segmentCount} đoạn HD` : 'HD siêu tốc';
          sendLine({
            type: 'progress',
            pct: 58,
            message:
              parsedTargets.length > 0
                ? `AI (${ev.model}) đang soi ${segText} tìm đủ ${parsedTargets.length} tên Excel (tab Hôm nay)...`
                : `AI (${ev.model}) đang soi ${segText} toàn bộ bảng EMS...`,
          });
        } else if (ev.stage === 'retrying') {
          sendLine({
            type: 'progress',
            pct: 58,
            message: `Google AI đang bận, tự động thử lại nhanh (${ev.model})...`,
          });
        } else if (ev.stage === 'streaming_staff') {
          receivedFirstStaff = true;
          const denom = parsedTargets.length > 0 ? parsedTargets.length : Math.max(1, expectedCount);
          const ratio = Math.min(1, ev.count / denom);
          const pct = Math.min(91, Math.round(62 + ratio * 29));
          sendLine({
            type: 'progress',
            pct,
            message:
              parsedTargets.length > 0
                ? `Đã tìm thấy ${ev.count}/${parsedTargets.length} tên Excel${
                    ev.latestName ? ` (vừa thấy: ${ev.latestName})` : ''
                  }...`
                : `AI đang đọc bảng EMS: đã quét ${ev.count} dòng${
                    ev.latestName ? ` (vừa đọc: ${ev.latestName})` : ''
                  }...`,
          });
        } else if (ev.stage === 'pass2_start') {
          receivedFirstStaff = true;
          const parts = [];
          if (ev.missingCount > 0) {
            parts.push(
              `${ev.missingCount} tên còn thiếu${ev.missingPreview ? ` (${ev.missingPreview})` : ''}`
            );
          }
          if (ev.suspectCount > 0) parts.push(`${ev.suspectCount} dòng cần kiểm tra lại`);
          sendLine({
            type: 'progress',
            pct: 93,
            message: `Tự kiểm chuẩn HD • Đang soi lại ${parts.join(' & ')}...`,
          });
        } else if (ev.stage === 'pass2_streaming') {
          receivedFirstStaff = true;
          sendLine({
            type: 'progress',
            pct: Math.min(97, 94 + Math.min(3, ev.count)),
            message: `Kiểm chuẩn lại: ${ev.latestName || `dòng #${ev.count}`}...`,
          });
        } else if (ev.stage === 'finalizing') {
          receivedFirstStaff = true;
          sendLine({
            type: 'progress',
            pct: 99,
            message:
              ev.fixedCount > 0
                ? `Đã tìm bổ sung & chuẩn hóa thêm ${ev.fixedCount} tên! Đang xếp đúng STT Excel...`
                : 'Đang xếp đúng thứ tự STT Excel...',
          });
        }
      },
    });

    await recordKeyActivity(
      req,
      `Quét AI Video nguyên bản (Ngày ${formatDateVn(normalizeDateStr(recordDate))})`,
      { incrementAiScan: true, pathName: '/' }
    ).catch(() => {});

    sendLine({ type: 'result', ok: true, result });
    res.end();
  } catch (err) {
    console.error('Lỗi stream /analyze/video/analyze-uri:', err);
    sendLine({
      type: 'error',
      error: formatFriendlyError(err),
      code: err.code || 'VIDEO_ANALYZE_URI_ERROR',
    });
    res.end();
  } finally {
    clearInterval(heartbeat);
  }
});

router.post('/analyze/video/deep-hunt-uri', requireUserOrAdmin, async (req, res) => {
  try {
    const apiKey = req.headers['x-gemini-api-key'] || req.body?.apiKey || '';
    const {
      fileUri,
      fileName = '',
      mimeType = 'video/mp4',
      model = '',
      missingNames = [],
      recordDate = '',
      videoDurationSec = 0,
    } = req.body || {};
    if (!fileUri) {
      return res.status(400).json({ error: 'Thiếu mã video đã tải lên Google AI.' });
    }
    const result = await deepHuntVideoUri({
      fileUri: String(fileUri),
      fileName: String(fileName),
      mimeType: String(mimeType),
      apiKey: String(apiKey),
      model: String(model),
      missingNames: parseTargetNames(missingNames),
      recordDate: normalizeDateStr(recordDate),
      videoDurationSec: Number(videoDurationSec) || 0,
    });
    res.json({ ok: true, result });
  } catch (err) {
    console.error('Lỗi /analyze/video/deep-hunt-uri:', err);
    const status = err.code === 'MISSING_API_KEY' ? 401 : err.status || 500;
    res.status(status).json({
      error: formatFriendlyError(err),
      code: err.code || 'DEEP_HUNT_URI_ERROR',
    });
  }
});

router.post('/analyze/video', requireUserOrAdmin, videoUpload.single('video'), async (req, res) => {
  try {
    const file = req.file;
    if (!file) {
      return res.status(400).json({ error: 'Vui lòng tải lên 1 tệp video (MP4, WebM, MOV).' });
    }
    const apiKey = req.headers['x-gemini-api-key'] || req.body.apiKey || '';
    const model = req.body.model || '';
    const customPrompt = req.body.customPrompt || '';
    const targetNames = parseTargetNames(req.body.targetNames);
    const recordDate = normalizeDateStr(req.body.recordDate);

    const result = await analyzeNativeVideo({
      filePath: file.path,
      mimeType: file.mimetype,
      apiKey: String(apiKey),
      model: String(model),
      customPrompt: String(customPrompt),
      targetNames,
      recordDate,
    });

    await recordKeyActivity(
      req,
      `Quét AI Video nguyên bản (Ngày ${formatDateVn(recordDate)})`,
      { incrementAiScan: true, pathName: '/' }
    ).catch(() => {});

    res.json({ ok: true, result });
  } catch (err) {
    console.error('Lỗi /analyze/video:', err);
    const status = err.code === 'MISSING_API_KEY' ? 401 : 500;
    res.status(status).json({
      error: formatFriendlyError(err),
      code: err.code || 'ANALYSIS_ERROR',
    });
  }
});

router.post('/analyze/demo', requireUserOrAdmin, (req, res) => {
  const { fileName, mediaType, targetNames, recordDate } = req.body || {};
  const result = runDemoAnalysis({
    fileName: fileName || 'ems-hieu-suat-mau.jpg',
    mediaType: mediaType || 'image',
    targetNames: parseTargetNames(targetNames),
    recordDate: normalizeDateStr(recordDate),
  });
  res.json({ ok: true, result });
});

router.put('/excel-filter', requireUserOrAdmin, async (req, res) => {
  const { enabled, fileName, columnName, names } = req.body || {};
  const roleId = req.effectiveRoleId;
  const db = await readDbForRoleAsync(roleId);
  const prevExcel = db.excelFilter ? JSON.parse(JSON.stringify(db.excelFilter)) : null;
  const cleanNames = Array.from(
    new Set(parseTargetNames(names).map((n) => n.trim()).filter(Boolean))
  );
  db.excelFilter = {
    enabled: Boolean(enabled),
    fileName: String(fileName || ''),
    columnName: String(columnName || ''),
    names: cleanNames,
  };
  await persistDbMutation(roleId, db, () => syncSettingToSupabase('excel_filter', db.excelFilter));
  const lostNames = (prevExcel?.names?.length || 0) > 0 && cleanNames.length < prevExcel.names.length;
  logAuditEvent({
    req,
    category: 'data',
    severity: cleanNames.length === 0 && (prevExcel?.names?.length || 0) > 0 ? 'warning' : 'info',
    action:
      cleanNames.length === 0
        ? 'Xóa trắng danh sách tên Excel'
        : `Cập nhật danh sách tên Excel (${cleanNames.length} STT)`,
    details: `Trạng thái lọc: ${db.excelFilter.enabled ? 'BẬT' : 'TẮT'} • Tệp: ${db.excelFilter.fileName || 'Chỉnh tay'}${
      lostNames ? ` • Trước đó có ${prevExcel.names.length} tên` : ''
    }`,
    isDestructive: cleanNames.length === 0 && (prevExcel?.names?.length || 0) > 0,
    snapshot: lostNames ? { kind: 'excel', excelFilter: prevExcel } : null,
  });
  res.json({ ok: true, db: buildClientDbResponse(req, db) });
});

router.post('/excel-filter/extract-names', requireUserOrAdmin, memoryUpload.array('files', 10), async (req, res) => {
  try {
    const files = req.files || [];
    if (!files.length) {
      return res.status(400).json({ error: 'Vui lòng chọn ít nhất 1 ảnh chụp danh sách tên.' });
    }
    const apiKey = req.headers['x-gemini-api-key'] || req.body.apiKey || '';
    const model = req.body.model || '';
    const result = await extractNamesFromImages({
      files,
      apiKey: String(apiKey),
      model: String(model),
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    console.error('Lỗi /excel-filter/extract-names:', err);
    const status = err.code === 'MISSING_API_KEY' ? 401 : 500;
    res.status(status).json({
      error: formatFriendlyError(err),
      code: err.code || 'EXTRACT_NAMES_ERROR',
    });
  }
});

router.post('/chat/verify', requireUserOrAdmin, memoryUpload.array('files', 16), async (req, res) => {
  try {
    const question = String(req.body.question || '').trim();
    if (!question) {
      return res.status(400).json({ error: 'Vui lòng nhập câu hỏi hoặc tên cần AI kiểm tra.' });
    }
    const apiKey = req.headers['x-gemini-api-key'] || req.body.apiKey || '';
    const model = req.body.model || '';
    const files = req.files || [];

    let history = [];
    let frameIndices = [];
    let excelNames = [];
    try {
      if (req.body.history) history = JSON.parse(String(req.body.history));
    } catch {
      history = [];
    }
    try {
      if (req.body.frameIndices) frameIndices = JSON.parse(String(req.body.frameIndices));
    } catch {
      frameIndices = [];
    }
    excelNames = parseTargetNames(req.body.excelNames);

    const result = await chatVerifyMedia({
      files,
      frameIndices,
      question,
      history,
      excelNames,
      apiKey: String(apiKey),
      model: String(model),
    });

    await recordKeyActivity(req, 'Chat AI kiểm tra dữ liệu', { pathName: '/' }).catch(() => {});

    res.json({ ok: true, result });
  } catch (err) {
    console.error('Lỗi /chat/verify:', err);
    const status = err.code === 'MISSING_API_KEY' ? 401 : 500;
    res.status(status).json({
      error: formatFriendlyError(err),
      code: err.code || 'CHAT_VERIFY_ERROR',
    });
  }
});

router.post('/records/apply', requireUserOrAdmin, async (req, res) => {
  try {
    const {
      recordDate,
      mode = 'merge',
      fileName = 'AI Scan',
      mediaType = 'image',
      scanId = '',
      result,
    } = req.body || {};

    if (!result) {
      return res.status(400).json({ error: 'Thiếu dữ liệu kết quả phân tích.' });
    }

    const roleId = req.effectiveRoleId;
    const db = await readDbForRoleAsync(roleId);
    const dateKey = normalizeDateStr(recordDate);
    const now = new Date().toISOString();
    const dayBucket = ensureDay(db, dateKey);

    db.organization.lastUpdated = now;
    dayBucket.updatedAt = now;

    if (result.overview) {
      for (const k of ['caCuu', 'caBang', 'vienPhi', 'gioTruc']) {
        if (
          result.overview[k] !== null &&
          result.overview[k] !== undefined &&
          !Number.isNaN(Number(result.overview[k]))
        ) {
          dayBucket.overview[k] = Number(result.overview[k]);
        }
      }
    }

    const incomingStaff = Array.isArray(result.staff) ? result.staff : [];
    const sourceLabel = `AI Ngày ${formatDateVn(dateKey)} (${mediaType === 'video' ? 'Video' : 'Ảnh'}: ${fileName})`;

    // Guard: if the user uploaded a video/image of ONLY tab "Lương & ca trực" (Phút hôm nay),
    // every incoming row has caCuu/caBang/vienPhi/diem === 0 while phutHomNay >= 0.
    // NEVER wipe existing Hiệu suất (Ca cứu & Băng gạc) for that day with zeros — only merge phutHomNay/gioOnduty!
    const hasAnyPerfNumbers = incomingStaff.some(
      (s) =>
        (Number(s.caCuu) || 0) > 0 ||
        (Number(s.caBang) || 0) > 0 ||
        (Number(s.vienPhi) || 0) > 0 ||
        (Number(s.diem) || 0) > 0
    );
    const hasAnyOndutyNumbers = incomingStaff.some(
      (s) =>
        (s.phutHomNay !== undefined && s.phutHomNay !== null && Number(s.phutHomNay) >= 0) ||
        Boolean(String(s.gioOnduty || '').trim())
    );
    const isOndutyOnlyScan = !hasAnyPerfNumbers && hasAnyOndutyNumbers && dayBucket.staff.length > 0;

    if (isOndutyOnlyScan) {
      const existingByName = new Map(dayBucket.staff.map((s) => [normalizeName(s.hoTen), s]));
      for (const s of incomingStaff) {
        const cleanName = String(s.hoTen || '').trim();
        if (!cleanName) continue;
        const key = normalizeName(cleanName);
        const prev = existingByName.get(key);
        const nextPhut =
          s.phutHomNay !== undefined && s.phutHomNay !== null && Number(s.phutHomNay) >= 0
            ? Math.round(Number(s.phutHomNay))
            : prev?.phutHomNay ?? null;
        if (prev) {
          existingByName.set(key, {
            ...prev,
            phutHomNay: nextPhut,
            gioOnduty: String(s.gioOnduty || prev.gioOnduty || '').trim(),
            updatedAt: now,
          });
        }
      }
      dayBucket.staff = Array.from(existingByName.values());
    } else if (mode === 'replace') {
      dayBucket.staff = incomingStaff.map((s) => ({
        id: makeId('staff'),
        hoTen: String(s.hoTen || '').trim(),
        gioCoLuong: Number(s.gioCoLuong) || 0,
        phutHomNay:
          s.phutHomNay !== undefined && s.phutHomNay !== null && Number(s.phutHomNay) >= 0
            ? Math.round(Number(s.phutHomNay))
            : null,
        gioOnduty: String(s.gioOnduty || '').trim(),
        caCuu: Number(s.caCuu) || 0,
        caBang: Number(s.caBang) || 0,
        vienPhi: Number(s.vienPhi) || 0,
        cuoc911: Number(s.cuoc911) || 0,
        diem: Number(s.diem) || 0,
        ghiChu: String(s.ghiChu || ''),
        nguon: sourceLabel,
        updatedAt: now,
      }));
    } else {
      const existingByName = new Map(dayBucket.staff.map((s) => [normalizeName(s.hoTen), s]));
      for (const s of incomingStaff) {
        const cleanName = String(s.hoTen || '').trim();
        if (!cleanName) continue;
        const key = normalizeName(cleanName);
        const prev = existingByName.get(key);
        const nextPhut =
          s.phutHomNay !== undefined && s.phutHomNay !== null && Number(s.phutHomNay) >= 0
            ? Math.round(Number(s.phutHomNay))
            : prev?.phutHomNay ?? null;
        if (prev) {
          existingByName.set(key, {
            ...prev,
            hoTen: cleanName,
            gioCoLuong: Number(s.gioCoLuong) || 0,
            phutHomNay: nextPhut,
            gioOnduty: String(s.gioOnduty || prev.gioOnduty || '').trim(),
            caCuu: Number(s.caCuu) || 0,
            caBang: Number(s.caBang) || 0,
            vienPhi: Number(s.vienPhi) || 0,
            cuoc911: Number(s.cuoc911) || 0,
            diem: Number(s.diem) || 0,
            ghiChu: String(s.ghiChu || prev.ghiChu || ''),
            nguon: sourceLabel,
            updatedAt: now,
          });
        } else {
          existingByName.set(key, {
            id: makeId('staff'),
            hoTen: cleanName,
            gioCoLuong: Number(s.gioCoLuong) || 0,
            phutHomNay: nextPhut,
            gioOnduty: String(s.gioOnduty || '').trim(),
            caCuu: Number(s.caCuu) || 0,
            caBang: Number(s.caBang) || 0,
            vienPhi: Number(s.vienPhi) || 0,
            cuoc911: Number(s.cuoc911) || 0,
            diem: Number(s.diem) || 0,
            ghiChu: String(s.ghiChu || ''),
            nguon: sourceLabel,
            updatedAt: now,
          });
        }
      }
      dayBucket.staff = Array.from(existingByName.values());
    }

    dayBucket.staff.sort((a, b) => b.diem - a.diem || b.caCuu - a.caCuu);

    const existingHistory = Array.isArray(db.scanHistory) ? db.scanHistory : [];
    const DEDUPE_WINDOW_MS = 30 * 60 * 1000; // 30 minutes
    const cleanScanId = String(scanId || '').trim();
    const matchedExisting = existingHistory.find((item) => {
      if (cleanScanId && item.id === cleanScanId) return true;
      const sameKey =
        item.recordDate === dateKey &&
        String(item.fileName || '') === String(fileName || '') &&
        String(item.mediaType || '') === String(mediaType || '');
      if (!sameKey) return false;
      const ageMs = Math.abs(Date.now() - new Date(item.createdAt || 0).getTime());
      return !Number.isNaN(ageMs) && ageMs <= DEDUPE_WINDOW_MS;
    });

    const scanEntry = {
      id: matchedExisting ? matchedExisting.id : makeId('scan'),
      createdAt: now,
      recordDate: dateKey,
      mediaType,
      fileName,
      saveMode: mode,
      modelUsed: result.modelUsed || 'Gemini Vision',
      summary: result.summary || `Dữ liệu ngày ${formatDateVn(dateKey)}`,
      detailedDescription: result.detailedDescription || '',
      detectedItems: result.detectedItems || [],
      overview: {
        caCuu: dayBucket.overview.caCuu,
        caBang: dayBucket.overview.caBang,
        vienPhi: dayBucket.overview.vienPhi,
        gioTruc: dayBucket.overview.gioTruc,
      },
      staffSnapshot: incomingStaff.map((s) => ({
        hoTen: String(s.hoTen || '').trim(),
        gioCoLuong: Number(s.gioCoLuong) || 0,
        phutHomNay:
          s.phutHomNay !== undefined && s.phutHomNay !== null && Number(s.phutHomNay) >= 0
            ? Math.round(Number(s.phutHomNay))
            : null,
        gioOnduty: String(s.gioOnduty || '').trim(),
        caCuu: Number(s.caCuu) || 0,
        caBang: Number(s.caBang) || 0,
        vienPhi: Number(s.vienPhi) || 0,
        cuoc911: Number(s.cuoc911) || 0,
        diem: Number(s.diem) || 0,
        ghiChu: String(s.ghiChu || ''),
      })),
      extractedCount: incomingStaff.length,
    };

    const remainingHistory = existingHistory.filter((item) => item.id !== scanEntry.id);
    db.scanHistory = [scanEntry, ...remainingHistory].slice(0, 100);

    const actorLabel = req.accessKeyInfo?.label
      ? `${req.accessKeyInfo.label} (AI)`
      : verifyAdminSessionFromReq(req)
        ? 'Admin (AI)'
        : 'AI Tự động';

    const [, ondutySyncRes] = await Promise.all([
      persistDbMutation(roleId, db, async () => {
        await Promise.all([
          syncDayToSupabase(dayBucket),
          insertScanToSupabase(scanEntry),
          syncSettingToSupabase('organization', db.organization),
        ]);
      }),
      syncOndutyFromStaffList({
        roleId,
        dateKey,
        staffList: isOndutyOnlyScan ? incomingStaff : dayBucket.staff,
        excelNames: db.excelFilter?.names || [],
        actorLabel,
      }).catch((e) => {
        console.warn('Auto-sync Time Online failed:', e?.message || e);
        return { synced: false, count: 0 };
      }),
      recordKeyActivity(
        req,
        `Lưu hiệu suất Ngày ${formatDateVn(dateKey)} (${incomingStaff.length} nhân sự)`
      ),
    ]);
    const ondutySynced = Boolean(ondutySyncRes?.synced);
    logAuditEvent({
      req,
      category: 'data',
      severity: 'info',
      action: `Lưu kết quả AI Hiệu suất ngày ${formatDateVn(dateKey)}`,
      details: `${incomingStaff.length} nhân sự${ondutySynced ? ' (đã tự tính Time Online từ Phút hôm nay)' : ''} • Chế độ: ${mode === 'replace' ? 'Ghi đè ngày' : 'Gộp'} • Tệp: ${fileName}`,
    });

    res.json({
      ok: true,
      db: buildClientDbResponse(req, db),
      scanEntry,
      recordDate: dateKey,
      ondutySynced,
    });
  } catch (err) {
    console.error('Lỗi /records/apply:', err);
    res.status(500).json({ error: 'Không thể lưu dữ liệu trích xuất.' });
  }
});

router.post('/staff', requireUserOrAdmin, async (req, res) => {
  const { recordDate, staff } = req.body || {};
  if (!staff || !String(staff.hoTen || '').trim()) {
    return res.status(400).json({ error: 'Vui lòng nhập họ tên nhân sự.' });
  }
  const roleId = req.effectiveRoleId;
  const db = await readDbForRoleAsync(roleId);
  const dateKey = normalizeDateStr(recordDate);
  const dayBucket = ensureDay(db, dateKey);
  const now = new Date().toISOString();

  const record = {
    id: makeId('staff'),
    hoTen: String(staff.hoTen).trim(),
    gioCoLuong: Number(staff.gioCoLuong) || 0,
    caCuu: Number(staff.caCuu) || 0,
    caBang: Number(staff.caBang) || 0,
    vienPhi: Number(staff.vienPhi) || 0,
    cuoc911: Number(staff.cuoc911) || 0,
    diem: Number(staff.diem) || 0,
    ghiChu: String(staff.ghiChu || ''),
    nguon: `Nhập thủ công (${formatDateVn(dateKey)})`,
    updatedAt: now,
  };

  dayBucket.staff.push(record);
  dayBucket.staff.sort((a, b) => b.diem - a.diem || b.caCuu - a.caCuu);
  dayBucket.updatedAt = now;
  db.organization.lastUpdated = now;
  await persistDbMutation(roleId, db, () => syncDayToSupabase(dayBucket));
  logAuditEvent({
    req,
    category: 'data',
    severity: 'info',
    action: `Thêm nhân sự "${record.hoTen}" vào ngày ${formatDateVn(dateKey)}`,
    details: `Ca cứu: ${record.caCuu} | Băng gạc: ${record.caBang} | Điểm: ${record.diem}`,
  });
  res.json({ ok: true, db: buildClientDbResponse(req, db), record });
});

router.put('/staff/:id', requireUserOrAdmin, async (req, res) => {
  const { id } = req.params;
  const { recordDate, updates = {} } = req.body || {};
  const roleId = req.effectiveRoleId;
  const db = await readDbForRoleAsync(roleId);
  const dateKey = normalizeDateStr(recordDate);
  const dayBucket = ensureDay(db, dateKey);
  const idx = dayBucket.staff.findIndex((s) => s.id === id);
  if (idx === -1) {
    return res.status(404).json({ error: 'Không tìm thấy nhân sự.' });
  }

  const prev = dayBucket.staff[idx];
  dayBucket.staff[idx] = {
    ...prev,
    hoTen: updates.hoTen !== undefined ? String(updates.hoTen).trim() : prev.hoTen,
    gioCoLuong: updates.gioCoLuong !== undefined ? Number(updates.gioCoLuong) || 0 : prev.gioCoLuong,
    caCuu: updates.caCuu !== undefined ? Number(updates.caCuu) || 0 : prev.caCuu,
    caBang: updates.caBang !== undefined ? Number(updates.caBang) || 0 : prev.caBang,
    vienPhi: updates.vienPhi !== undefined ? Number(updates.vienPhi) || 0 : prev.vienPhi,
    cuoc911: updates.cuoc911 !== undefined ? Number(updates.cuoc911) || 0 : prev.cuoc911,
    diem: updates.diem !== undefined ? Number(updates.diem) || 0 : prev.diem,
    ghiChu: updates.ghiChu !== undefined ? String(updates.ghiChu) : prev.ghiChu,
    updatedAt: new Date().toISOString(),
  };

  dayBucket.staff.sort((a, b) => b.diem - a.diem || b.caCuu - a.caCuu);
  dayBucket.updatedAt = new Date().toISOString();
  await persistDbMutation(roleId, db, () => syncDayToSupabase(dayBucket));
  logAuditEvent({
    req,
    category: 'data',
    severity: 'info',
    action: `Sửa số liệu nhân sự "${prev.hoTen}" ngày ${formatDateVn(dateKey)}`,
    details: `Ca cứu: ${prev.caCuu}→${dayBucket.staff.find((x) => x.id === id)?.caCuu ?? prev.caCuu} | Băng gạc: ${prev.caBang}→${dayBucket.staff.find((x) => x.id === id)?.caBang ?? prev.caBang} | Điểm: ${prev.diem}→${dayBucket.staff.find((x) => x.id === id)?.diem ?? prev.diem}`,
  });
  res.json({ ok: true, db: buildClientDbResponse(req, db) });
});

router.delete('/staff/:id', requireUserOrAdmin, async (req, res) => {
  const { id } = req.params;
  const dateKey = normalizeDateStr(req.query.date);
  const roleId = req.effectiveRoleId;
  const db = await readDbForRoleAsync(roleId);
  const dayBucket = ensureDay(db, dateKey);
  const removed = dayBucket.staff.find((s) => s.id === id);
  dayBucket.staff = dayBucket.staff.filter((s) => s.id !== id);
  dayBucket.updatedAt = new Date().toISOString();
  await persistDbMutation(roleId, db, () => syncDayToSupabase(dayBucket));
  logAuditEvent({
    req,
    category: 'data',
    severity: 'warning',
    action: `Xóa nhân sự "${removed?.hoTen || id}" khỏi ngày ${formatDateVn(dateKey)}`,
    details: removed
      ? `Dữ liệu trước khi xóa: Ca cứu ${removed.caCuu}, Băng gạc ${removed.caBang}, Viện phí $${removed.vienPhi}, Điểm ${removed.diem}`
      : 'Đã xóa dòng nhân sự.',
    isDestructive: true,
    snapshot: removed ? { kind: 'staff', recordDate: dateKey, staff: removed } : null,
  });
  res.json({ ok: true, db: buildClientDbResponse(req, db) });
});

router.put('/overview/:date', requireUserOrAdmin, async (req, res) => {
  const dateKey = normalizeDateStr(req.params.date);
  const { overview = {} } = req.body || {};
  const roleId = req.effectiveRoleId;
  const db = await readDbForRoleAsync(roleId);
  const dayBucket = ensureDay(db, dateKey);

  for (const k of ['caCuu', 'caBang', 'vienPhi', 'gioTruc']) {
    if (overview[k] !== undefined) {
      dayBucket.overview[k] = Number(overview[k]) || 0;
    }
  }
  dayBucket.updatedAt = new Date().toISOString();
  db.organization.lastUpdated = new Date().toISOString();
  await persistDbMutation(roleId, db, () => syncDayToSupabase(dayBucket));
  logAuditEvent({
    req,
    category: 'data',
    severity: 'info',
    action: `Sửa tổng quan ngày ${formatDateVn(dateKey)}`,
    details: `Ca cứu: ${dayBucket.overview.caCuu} | Ca băng: ${dayBucket.overview.caBang} | Giờ trực: ${dayBucket.overview.gioTruc}`,
  });
  res.json({ ok: true, db: buildClientDbResponse(req, db) });
});

router.delete('/days/:date', requireUserOrAdmin, async (req, res) => {
  const dateKey = normalizeDateStr(req.params.date);
  const roleId = req.effectiveRoleId;
  const db = await readDbForRoleAsync(roleId);
  const removedDay = db.days?.[dateKey] ? JSON.parse(JSON.stringify(db.days[dateKey])) : null;
  const removedCount = removedDay?.staff?.length ?? 0;
  if (db.days && db.days[dateKey]) {
    delete db.days[dateKey];
  }
  await persistDbMutation(roleId, db, () => deleteDayFromSupabase(dateKey));
  logAuditEvent({
    req,
    category: 'data',
    severity: 'warning',
    action: `Xóa toàn bộ dữ liệu hiệu suất ngày ${formatDateVn(dateKey)}`,
    details: `Đã xóa trọn dữ liệu ngày ${formatDateVn(dateKey)} (${removedCount} nhân sự).`,
    isDestructive: true,
    snapshot: removedDay ? { kind: 'day', recordDate: dateKey, day: removedDay } : null,
  });
  res.json({ ok: true, db: buildClientDbResponse(req, db) });
});

router.delete('/scans/:id', requireUserOrAdmin, async (req, res) => {
  const roleId = req.effectiveRoleId;
  const db = await readDbForRoleAsync(roleId);
  const removedScan = (db.scanHistory || []).find((s) => s.id === req.params.id);
  db.scanHistory = (db.scanHistory || []).filter((s) => s.id !== req.params.id);
  await persistDbMutation(roleId, db, () => deleteScanFromSupabase(req.params.id));
  logAuditEvent({
    req,
    category: 'data',
    severity: 'warning',
    action: `Xóa bản ghi Lịch sử AI ngày ${removedScan?.recordDate ? formatDateVn(removedScan.recordDate) : ''}`,
    details: removedScan
      ? `Tệp: ${removedScan.fileName || 'AI Scan'} (${removedScan.extractedCount || removedScan.staff?.length || 0} nhân sự)`
      : `Mã bản ghi: ${req.params.id}`,
    isDestructive: true,
    snapshot: removedScan
      ? { kind: 'scan', recordDate: removedScan.recordDate || '', scan: removedScan }
      : null,
  });
  res.json({ ok: true, db: buildClientDbResponse(req, db) });
});

router.post('/reset-sample', requireAdmin, async (req, res) => {
  if (req.adminAuth?.type !== 'master') {
    logAuditEvent({
      req,
      category: 'security',
      severity: 'alert',
      action: 'Chặn Key Admin cố xóa trắng toàn bộ dữ liệu',
      details: 'Key Admin đã cố gọi lệnh xóa trắng dữ liệu các ngày (đã bị chặn 403).',
    });
    return res.status(403).json({
      error: 'Chỉ Admin gốc (đăng nhập trực tiếp tại /admin) mới có quyền xóa trắng dữ liệu.',
    });
  }
  const rolesStore = await getRolesStore();
  const requestedRole = String(req.headers['x-active-role-id'] || req.body?.roleId || '').trim();
  const roleId = requestedRole ? normalizeWorkspaceRoleId(requestedRole, rolesStore) : DEFAULT_ROLE_ID;
  const prev = await readDbForRoleAsync(roleId);
  const empty = createSeedData(prev.excelFilter || null);
  await persistDbMutation(roleId, empty, () => clearAllCloudRecords(prev.excelFilter || null));
  req.isAdminActor = true;
  req.rolesStore = rolesStore;
  req.effectiveRoleId = roleId;
  req.effectiveRole = findRoleById(roleId, rolesStore);
  logAuditEvent({
    req,
    category: 'admin',
    severity: 'warning',
    action: `Xóa trắng dữ liệu các ngày của Role "${req.effectiveRole.name}"`,
    details: `Admin gốc đã xóa trắng ${Object.keys(prev.days || {}).length} ngày hiệu suất & ${(prev.scanHistory || []).length} bản ghi lịch sử.`,
    snapshot:
      Object.keys(prev.days || {}).length > 0 || (prev.scanHistory || []).length > 0
        ? {
            kind: 'reset_all',
            daysCount: Object.keys(prev.days || {}).length,
            scansCount: (prev.scanHistory || []).length,
            days: prev.days || {},
            scanHistory: (prev.scanHistory || []).slice(0, 30),
          }
        : null,
  });
  res.json({ ok: true, db: buildClientDbResponse(req, empty) });
});

// ================= KPI TARGETS, LEAVE (LOA) & STAFF PROFILE NOTES (PER ROLE) =================
async function persistRoleMeta(roleId, db) {
  await persistDbMutation(roleId, db, () =>
    syncSettingToSupabase('role_meta_default', {
      kpiTargets: db.kpiTargets,
      leaveRecords: db.leaveRecords,
      staffNotes: db.staffNotes,
    })
  );
}

router.put('/kpi-targets', requireUserOrAdmin, async (req, res) => {
  const roleId = req.effectiveRoleId;
  const db = await readDbForRoleAsync(roleId);
  db.kpiTargets = normalizeKpiTargets(req.body || {});
  await persistRoleMeta(roleId, db);
  logAuditEvent({
    req,
    category: 'data',
    severity: 'info',
    action: 'Cập nhật mốc chỉ tiêu KPI',
    details: `Ngày: ${db.kpiTargets.dailyCases} ca / ${db.kpiTargets.dailyPoints} điểm • Tuần: ${db.kpiTargets.weeklyCases} ca / ${db.kpiTargets.weeklyPoints} điểm`,
  });
  res.json({ ok: true, db: buildClientDbResponse(req, db) });
});

router.put('/leave', requireUserOrAdmin, async (req, res) => {
  const { recordDate, hoTen, onLeave, reason = '' } = req.body || {};
  const cleanName = String(hoTen || '').trim();
  if (!cleanName) {
    return res.status(400).json({ error: 'Thiếu họ tên nhân sự.' });
  }
  const dateKey = normalizeDateStr(recordDate);
  const nameKey = normalizeName(cleanName);
  const roleId = req.effectiveRoleId;
  const db = await readDbForRoleAsync(roleId);
  if (!db.leaveRecords || typeof db.leaveRecords !== 'object') db.leaveRecords = {};
  if (!db.leaveRecords[dateKey] || typeof db.leaveRecords[dateKey] !== 'object') {
    db.leaveRecords[dateKey] = {};
  }

  if (onLeave) {
    db.leaveRecords[dateKey][nameKey] = String(reason || 'Nghỉ có phép').trim().slice(0, 120) || 'Nghỉ có phép';
  } else {
    delete db.leaveRecords[dateKey][nameKey];
    if (Object.keys(db.leaveRecords[dateKey]).length === 0) {
      delete db.leaveRecords[dateKey];
    }
  }

  await persistRoleMeta(roleId, db);
  logAuditEvent({
    req,
    category: 'data',
    severity: 'info',
    action: onLeave
      ? `Đánh dấu Nghỉ phép cho "${cleanName}" ngày ${formatDateVn(dateKey)}`
      : `Bỏ đánh dấu Nghỉ phép cho "${cleanName}" ngày ${formatDateVn(dateKey)}`,
    details: onLeave ? String(reason || 'Nghỉ có phép') : '',
  });
  res.json({ ok: true, db: buildClientDbResponse(req, db) });
});

router.put('/staff-profile-note', requireUserOrAdmin, async (req, res) => {
  const { hoTen, note = '' } = req.body || {};
  const cleanName = String(hoTen || '').trim();
  if (!cleanName) {
    return res.status(400).json({ error: 'Thiếu họ tên nhân sự.' });
  }
  const nameKey = normalizeName(cleanName);
  const roleId = req.effectiveRoleId;
  const db = await readDbForRoleAsync(roleId);
  if (!db.staffNotes || typeof db.staffNotes !== 'object') db.staffNotes = {};
  const cleanNote = String(note || '').trim().slice(0, 500);
  if (cleanNote) {
    db.staffNotes[nameKey] = cleanNote;
  } else {
    delete db.staffNotes[nameKey];
  }
  await persistRoleMeta(roleId, db);
  res.json({ ok: true, db: buildClientDbResponse(req, db) });
});

// ================= ONDUTY / TIME ONLINE TRACKING & RANKING (PER ROLE) =================
router.get('/onduty', requireUserOrAdmin, async (req, res) => {
  const store = await getOndutyStore(req.query.refresh === '1', req.effectiveRoleId);
  res.json({
    ok: true,
    roleId: req.effectiveRoleId,
    days: store.days || {},
    updatedAt: store.updatedAt,
  });
});

router.post('/onduty/analyze', requireUserOrAdmin, memoryUpload.array('files', 8), async (req, res) => {
  try {
    const files = req.files || [];
    if (!files.length) {
      return res.status(400).json({ error: 'Vui lòng tải lên ít nhất 1 ảnh chụp bảng Giờ onduty.' });
    }
    const apiKey = req.headers['x-gemini-api-key'] || req.body?.apiKey || '';
    const model = req.body?.model || '';
    const recordDate = normalizeDateStr(req.body?.recordDate);
    const db = await readDbForRoleAsync(req.effectiveRoleId);
    const rosterHint = db?.excelFilter?.names || [];

    const result = await analyzeOndutyImages({
      files,
      apiKey: String(apiKey),
      model: String(model),
      recordDate,
      rosterHint,
    });

    await recordKeyActivity(
      req,
      `Quét AI bảng Time Online (${result.entries.length} nhân sự • Ngày ${formatDateVn(recordDate)})`,
      { incrementAiScan: true, pathName: '/time-online' }
    ).catch(() => {});

    res.json({ ok: true, result });
  } catch (err) {
    console.error('Lỗi /onduty/analyze:', err);
    const status = err.code === 'MISSING_API_KEY' ? 401 : 500;
    res.status(status).json({ error: formatFriendlyError(err) });
  }
});

router.post('/onduty/analyze-video-uri', requireUserOrAdmin, async (req, res) => {
  try {
    const { fileUri, fileName, mimeType = 'video/mp4', model = '', recordDate = '', videoDurationSec = 0 } =
      req.body || {};
    if (!fileUri) {
      return res.status(400).json({ error: 'Thiếu fileUri video để AI đọc cột Phút hôm nay.' });
    }
    const apiKey = req.headers['x-gemini-api-key'] || req.body?.apiKey || '';
    const dateKey = normalizeDateStr(recordDate);
    const db = await readDbForRoleAsync(req.effectiveRoleId);
    const rosterHint = db?.excelFilter?.names || [];

    const result = await analyzeOndutyVideoUri({
      fileUri: String(fileUri),
      fileName: String(fileName || ''),
      mimeType: String(mimeType || 'video/mp4'),
      apiKey: String(apiKey),
      model: String(model),
      recordDate: dateKey,
      rosterHint,
      videoDurationSec: Number(videoDurationSec) || 0,
    });

    await recordKeyActivity(
      req,
      `Quét Video AI bảng Time Online (${result.entries.length} nhân sự • Ngày ${formatDateVn(dateKey)})`,
      { incrementAiScan: true, pathName: '/time-online' }
    ).catch(() => {});

    res.json({ ok: true, result });
  } catch (err) {
    console.error('Lỗi /onduty/analyze-video-uri:', err);
    const status = err.code === 'MISSING_API_KEY' ? 401 : 500;
    res.status(status).json({ error: formatFriendlyError(err) });
  }
});

router.put('/onduty/:date', requireUserOrAdmin, async (req, res) => {
  const dateKey = normalizeDateStr(req.params.date);
  const { entries = [], note = '' } = req.body || {};
  const cleanEntries = sanitizeOndutyEntries(entries);
  const store = await getOndutyStore(false, req.effectiveRoleId);
  if (!store.days || typeof store.days !== 'object') store.days = {};

  const actorLabel = req.accessKeyInfo?.label
    ? req.accessKeyInfo.label
    : verifyAdminSessionFromReq(req)
      ? 'Admin'
      : 'Người dùng';

  if (cleanEntries.length === 0) {
    delete store.days[dateKey];
  } else {
    // Auto-fill blanks AND propagate updated Mã hiệu / Chức vụ across ALL saved days & future days!
    const enrichedEntries = applyAndPropagateOndutyProfiles(store, dateKey, cleanEntries);
    store.days[dateKey] = {
      date: dateKey,
      entries: enrichedEntries,
      note: String(note || '').trim().slice(0, 300),
      updatedBy: actorLabel,
      updatedAt: new Date().toISOString(),
    };
  }

  const saved = await saveOndutyStore(store, req.effectiveRoleId);
  logAuditEvent({
    req,
    category: 'data',
    severity: 'info',
    action: `Lưu bảng Time Online ngày ${formatDateVn(dateKey)}`,
    details: `${cleanEntries.length} nhân sự (${cleanEntries.filter((e) => e.seconds > 0).length} có giờ onduty).`,
  });

  res.json({
    ok: true,
    roleId: req.effectiveRoleId,
    days: saved.days,
    updatedAt: saved.updatedAt,
  });
});

router.delete('/onduty/:date', requireUserOrAdmin, async (req, res) => {
  const dateKey = normalizeDateStr(req.params.date);
  const store = await getOndutyStore(false, req.effectiveRoleId);
  const prevDay = store.days?.[dateKey] ? JSON.parse(JSON.stringify(store.days[dateKey])) : null;
  if (store.days && store.days[dateKey]) {
    delete store.days[dateKey];
  }
  const saved = await saveOndutyStore(store, req.effectiveRoleId);
  logAuditEvent({
    req,
    category: 'data',
    severity: 'warning',
    action: `Xóa bảng Time Online ngày ${formatDateVn(dateKey)}`,
    details: `Đã xóa ${prevDay?.entries?.length || 0} dòng giờ onduty ngày ${formatDateVn(dateKey)}.`,
    isDestructive: true,
  });

  res.json({
    ok: true,
    roleId: req.effectiveRoleId,
    days: saved.days,
    updatedAt: saved.updatedAt,
  });
});

router.post('/onduty/sync-from-performance', requireUserOrAdmin, async (req, res) => {
  try {
    const roleId = req.effectiveRoleId;
    const db = await readDbForRoleAsync(roleId);
    const excelNames = db.excelFilter?.names || [];
    const targetDate = req.body?.date ? normalizeDateStr(req.body.date) : null;
    const actorLabel = req.accessKeyInfo?.label
      ? req.accessKeyInfo.label
      : verifyAdminSessionFromReq(req)
        ? 'Admin'
        : 'Người dùng';

    const allDates = targetDate
      ? [targetDate]
      : Object.keys(db.days || {}).sort();

    let syncedDays = 0;
    for (const d of allDates) {
      const staff = db.days?.[d]?.staff || [];
      if (!staff.length) continue;
      const syncRes = await syncOndutyFromStaffList({
        roleId,
        dateKey: d,
        staffList: staff,
        excelNames,
        actorLabel,
      });
      if (syncRes?.synced) syncedDays++;
    }

    const store = await getOndutyStore(false, roleId);
    if (syncedDays > 0) {
      logAuditEvent({
        req,
        category: 'data',
        severity: 'info',
        action: `Đồng bộ Time Online từ Hiệu suất (${syncedDays} ngày)`,
        details: targetDate
          ? `Đồng bộ ngày ${formatDateVn(targetDate)} từ bảng Hiệu suất AI.`
          : `Đồng bộ toàn bộ ${syncedDays} ngày đã quét AI Hiệu suất sang bảng Time Online & BXH.`,
      });
    }

    res.json({
      ok: true,
      roleId,
      syncedDays,
      days: store.days || {},
      updatedAt: store.updatedAt,
    });
  } catch (err) {
    console.error('Lỗi /onduty/sync-from-performance:', err);
    res.status(500).json({ error: 'Không thể đồng bộ Time Online từ dữ liệu Hiệu suất.' });
  }
});

// ================= DISCORD WEBHOOK REPORT SENDER (PER ROLE & SEPARATE CHANNELS) =================
router.post('/discord/send', requireUserOrAdmin, async (req, res) => {
  try {
    const role = req.effectiveRole;
    const {
      title = '',
      content = '',
      color = 0x2563eb,
      plainText = '',
      channel = 'duty',
    } = req.body || {};
    const isTimeChannel = channel === 'time';
    const isPointsChannel = channel === 'points';
    const webhookUrl = sanitizeDiscordWebhookUrl(
      isPointsChannel
        ? role?.discordPointsWebhookUrl || ''
        : isTimeChannel
          ? role?.discordTimeWebhookUrl || ''
          : role?.discordWebhookUrl || ''
    );
    if (!webhookUrl) {
      return res.status(400).json({
        error: isPointsChannel
          ? `Role "${role?.name || 'hiện tại'}" chưa được gắn link Discord Webhook riêng cho kênh BXH Điểm. Hãy vào /admin → Quản lý Role → Sửa Role để dán link Webhook kênh BXH Điểm (tách riêng với Lịch trực & BXH Time) nhé!`
          : isTimeChannel
            ? `Role "${role?.name || 'hiện tại'}" chưa được gắn link Discord Webhook riêng cho kênh Time Online & BXH. Hãy vào /admin → Quản lý Role → Sửa Role để dán link Webhook kênh Time Online (tách riêng với Lịch trực) nhé!`
            : `Role "${role?.name || 'hiện tại'}" chưa được gắn link Discord Webhook cho kênh Lịch trực. Hãy nhờ Admin vào /admin → Quản lý Role → Sửa Role để dán link Discord Webhook nhé!`,
      });
    }

    const cleanTitle = String(title || '').trim().slice(0, 240);
    const cleanContent = String(content || '').trim();
    const cleanPlain = String(plainText || '').trim();
    if (!cleanContent && !cleanPlain) {
      return res.status(400).json({ error: 'Nội dung gửi lên Discord không được để trống.' });
    }

    const payload = cleanPlain
      ? {
          username: `EMS AI • ${role.name}`,
          content: cleanPlain.slice(0, 1950),
        }
      : {
          username: `EMS AI • ${role.name}`,
          embeds: [
            {
              title: cleanTitle || `Báo cáo EMS • ${role.name}`,
              description: cleanContent.slice(0, 3900),
              color: Number(color) || 0x2563eb,
              footer: { text: `Hệ thống Quản lý EMS AI • Role: ${role.name}` },
              timestamp: new Date().toISOString(),
            },
          ],
        };

    const discordRes = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!discordRes.ok) {
      const errText = await discordRes.text().catch(() => '');
      return res.status(502).json({
        error: `Discord từ chối Webhook (${discordRes.status}). Hãy kiểm tra lại link Webhook trong /admin! ${errText.slice(0, 120)}`,
      });
    }

    logAuditEvent({
      req,
      category: 'data',
      severity: 'info',
      action: `Gửi báo cáo lên Discord (${cleanTitle || 'Lịch trực / Hiệu suất'})`,
      details: `Đã gửi thành công vào kênh Webhook của Role "${role.name}".`,
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Không thể gửi báo cáo lên Discord.',
    });
  }
});

// ================= MASTER-ONLY FULL SYSTEM BACKUP & RESTORE =================
router.get('/admin/backup', requireAdmin, async (req, res) => {
  if (req.adminAuth?.type !== 'master') {
    logAuditEvent({
      req,
      category: 'security',
      severity: 'alert',
      action: 'Chặn Key Admin cố tải Backup toàn hệ thống',
      details: 'Key Admin đã cố gọi API tải sao lưu toàn hệ thống (đã chặn 403).',
    });
    return res.status(403).json({
      error: 'Chỉ Admin gốc (đăng nhập trực tiếp tại /admin) mới có quyền sao lưu toàn hệ thống.',
    });
  }

  try {
    const [rolesStore, keysStore, notifStore] = await Promise.all([
      getRolesStore(true),
      getAccessKeyStore(true),
      getNotificationsStore(true),
    ]);

    const roleDatabases = {};
    const roleDuties = {};
    for (const r of rolesStore.roles) {
      roleDatabases[r.id] = await readDbForRoleAsync(r.id);
      roleDuties[r.id] = await getDutySchedulesStore(true, r.id);
    }

    const backup = {
      version: 2,
      exportedAt: new Date().toISOString(),
      roles: rolesStore.roles,
      accessKeys: keysStore,
      notifications: notifStore,
      roleDatabases,
      roleDuties,
    };

    logAuditEvent({
      req,
      category: 'admin',
      severity: 'info',
      action: 'Tải file Sao lưu (Backup) toàn hệ thống',
      details: `Gồm ${rolesStore.roles.length} Role và ${keysStore.keys.length} Key.`,
    });

    const stamp = getTodayDateStr();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="ems-backup-${stamp}.json"`);
    res.send(JSON.stringify(backup, null, 2));
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Không thể tạo bản sao lưu hệ thống.',
    });
  }
});

router.post('/admin/restore', requireAdmin, async (req, res) => {
  if (req.adminAuth?.type !== 'master') {
    logAuditEvent({
      req,
      category: 'security',
      severity: 'alert',
      action: 'Chặn Key Admin cố khôi phục Backup hệ thống',
      details: 'Key Admin đã cố gọi API khôi phục Backup (đã chặn 403).',
    });
    return res.status(403).json({
      error: 'Chỉ Admin gốc (đăng nhập trực tiếp tại /admin) mới có quyền khôi phục dữ liệu.',
    });
  }

  try {
    const backup = req.body;
    if (!backup || typeof backup !== 'object' || !Array.isArray(backup.roles)) {
      return res.status(400).json({ error: 'File sao lưu không hợp lệ hoặc bị hỏng định dạng.' });
    }

    await saveRolesStore({ roles: backup.roles });

    if (backup.accessKeys && Array.isArray(backup.accessKeys.keys)) {
      await saveAccessKeyStore({
        requireKeyForUsers: backup.accessKeys.requireKeyForUsers !== false,
        keys: backup.accessKeys.keys,
      });
    }

    if (backup.notifications && Array.isArray(backup.notifications.items)) {
      await saveNotificationsStore({ items: backup.notifications.items });
    }

    let restoredRoles = 0;
    const roleDatabases = backup.roleDatabases || {};
    const roleDuties = backup.roleDuties || {};

    for (const r of backup.roles) {
      if (roleDatabases[r.id]) {
        const dbData = roleDatabases[r.id];
        if (r.id === DEFAULT_ROLE_ID) {
          writeDb(dbData);
          try {
            await pushFullLocalDbToSupabase(dbData);
            await syncSettingToSupabase('role_meta_default', {
              kpiTargets: dbData.kpiTargets || {},
              leaveRecords: dbData.leaveRecords || {},
              staffNotes: dbData.staffNotes || {},
            });
          } catch {
            // Cloud optional if disconnected
          }
        } else {
          await saveRoleDbToCloudAsync(r.id, dbData);
        }
        restoredRoles++;
      }
      if (roleDuties[r.id]) {
        await saveDutySchedulesStore(roleDuties[r.id], r.id);
      }
    }

    logAuditEvent({
      req,
      category: 'admin',
      severity: 'warning',
      action: 'Khôi phục dữ liệu toàn hệ thống từ file Backup',
      details: `Đã khôi phục ${restoredRoles} Role từ bản sao lưu ngày ${backup.exportedAt || 'không rõ'}.`,
    });

    res.json({ ok: true, restoredRoles });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Không thể khôi phục từ bản sao lưu.',
    });
  }
});

export default router;
