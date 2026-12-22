import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { getSupabaseClient, syncSettingToSupabase } from './supabaseStorage.js';
import { getClientIp, summarizeUserAgent } from './accessKeys.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const AUDIT_PATH = path.join(__dirname, 'audit-logs.json');
const MAX_AUDIT_ENTRIES = 500;
const MAX_SNAPSHOT_ENTRIES = 80;

let memoryStore = null;
let loadedFromCloud = false;
let cloudSyncTimer = null;

// Track rapid destructive actions per actor/IP to flag potential sabotage automatically
const recentDestructiveWindow = new Map(); // actorKey -> timestamps[]
const DESTRUCTIVE_WINDOW_MS = 2 * 60 * 1000; // 2 minutes
const DESTRUCTIVE_BURST_THRESHOLD = 3;

function defaultStore() {
  return {
    items: [],
    updatedAt: new Date().toISOString(),
  };
}

function readLocalStore() {
  try {
    if (!fs.existsSync(AUDIT_PATH)) {
      const init = defaultStore();
      writeLocalStore(init);
      return init;
    }
    const parsed = JSON.parse(fs.readFileSync(AUDIT_PATH, 'utf-8'));
    return {
      items: Array.isArray(parsed?.items) ? parsed.items : [],
      updatedAt: parsed?.updatedAt || new Date().toISOString(),
    };
  } catch {
    return defaultStore();
  }
}

function writeLocalStore(data) {
  const dir = path.dirname(AUDIT_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(AUDIT_PATH, JSON.stringify(data, null, 2), 'utf-8');
}

function scheduleCloudSync() {
  if (cloudSyncTimer) return;
  cloudSyncTimer = setTimeout(() => {
    cloudSyncTimer = null;
    if (memoryStore) {
      syncSettingToSupabase('audit_logs', memoryStore).catch(() => {});
    }
  }, 1500);
}

export async function getAuditLogsStore(forceCloud = false) {
  if (!memoryStore) {
    memoryStore = readLocalStore();
  }

  const client = getSupabaseClient();
  if (client && (!loadedFromCloud || forceCloud)) {
    try {
      const { data, error } = await client
        .from('ems_settings')
        .select('value')
        .eq('key', 'audit_logs')
        .maybeSingle();
      if (!error && data?.value && Array.isArray(data.value.items)) {
        const cloudVal = data.value;
        if (
          forceCloud ||
          memoryStore.items.length === 0 ||
          (cloudVal.updatedAt && cloudVal.updatedAt > (memoryStore.updatedAt || ''))
        ) {
          memoryStore = {
            items: cloudVal.items.slice(0, MAX_AUDIT_ENTRIES),
            updatedAt: cloudVal.updatedAt || new Date().toISOString(),
          };
          writeLocalStore(memoryStore);
        }
        loadedFromCloud = true;
      } else if (!error) {
        loadedFromCloud = true;
      }
    } catch {
      // keep local cache
    }
  }

  return memoryStore;
}

export async function clearAuditLogsStore() {
  memoryStore = {
    items: [],
    updatedAt: new Date().toISOString(),
  };
  writeLocalStore(memoryStore);
  await syncSettingToSupabase('audit_logs', memoryStore);
  return memoryStore;
}

export async function markAuditEntryRestored(entryId) {
  const store = await getAuditLogsStore(false);
  const target = store.items.find((x) => x.id === entryId);
  if (!target) return null;
  target.restoredAt = new Date().toISOString();
  store.updatedAt = target.restoredAt;
  writeLocalStore(store);
  scheduleCloudSync();
  return target;
}

function sanitizeSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return null;
  try {
    // Deep-clone plain JSON data cleanly without circular references
    return JSON.parse(JSON.stringify(snapshot));
  } catch {
    return null;
  }
}

function resolveActorFromReq(req) {
  if (req?.adminAuth?.type === 'master') {
    return {
      actorName: 'Admin gốc (/admin)',
      actorType: 'master',
      actorKeyCode: '',
    };
  }
  if (req?.adminAuth?.type === 'key' && req.adminAuth.keyInfo) {
    return {
      actorName: req.adminAuth.keyInfo.label || 'Key Admin',
      actorType: 'admin_key',
      actorKeyCode: req.adminAuth.keyInfo.code || '',
    };
  }
  if (req?.accessKeyInfo) {
    return {
      actorName: req.accessKeyInfo.label || 'Người dùng',
      actorType: req.accessKeyInfo.role === 'admin' ? 'admin_key' : 'user_key',
      actorKeyCode: req.accessKeyInfo.code || '',
    };
  }
  if (req?.isAdminActor) {
    return {
      actorName: 'Admin gốc (/admin)',
      actorType: 'master',
      actorKeyCode: '',
    };
  }
  return {
    actorName: 'Khách / Chưa đăng nhập',
    actorType: 'guest',
    actorKeyCode: '',
  };
}

/**
 * Records an audit / anti-tamper event cleanly without ever throwing or blocking requests.
 * categories: 'security' | 'data' | 'duty' | 'admin' | 'auth'
 * severity: 'info' | 'warning' | 'alert'
 */
export async function logAuditEvent({
  req = null,
  category = 'data',
  severity = 'info',
  action = '',
  details = '',
  roleId = '',
  roleName = '',
  isDestructive = false,
  actorOverride = null,
  snapshot = null,
}) {
  try {
    const store = await getAuditLogsStore(false);
    const ip = req ? getClientIp(req) : 'system';
    const device = req ? summarizeUserAgent(req.headers?.['user-agent']) : 'Hệ thống';
    const actor = actorOverride || resolveActorFromReq(req);

    const effectiveRoleId = roleId || req?.effectiveRole?.id || '';
    const effectiveRoleName = roleName || req?.effectiveRole?.name || '';

    let finalSeverity = severity;
    let finalCategory = category;
    let finalDetails = String(details || '').trim();

    // Automatic rapid-deletion / sabotage burst detection (for non-master actors)
    if (isDestructive && actor.actorType !== 'master') {
      const burstKey = `${actor.actorKeyCode || ip}`;
      const now = Date.now();
      const prevTimes = (recentDestructiveWindow.get(burstKey) || []).filter(
        (t) => now - t <= DESTRUCTIVE_WINDOW_MS
      );
      prevTimes.push(now);
      recentDestructiveWindow.set(burstKey, prevTimes);

      if (prevTimes.length >= DESTRUCTIVE_BURST_THRESHOLD) {
        finalSeverity = 'alert';
        finalCategory = 'security';
        finalDetails = `[CẢNH BÁO PHÁ DỮ LIỆU: ${prevTimes.length} lệnh xóa liên tiếp trong 2 phút!] ${finalDetails}`;
      }
    }

    const entry = {
      id: `aud-${crypto.randomBytes(4).toString('hex')}`,
      at: new Date().toISOString(),
      category: finalCategory,
      severity: finalSeverity,
      action: String(action || 'Hoạt động hệ thống').slice(0, 140),
      details: finalDetails.slice(0, 400),
      actorName: String(actor.actorName || 'Không rõ').slice(0, 80),
      actorType: actor.actorType || 'guest',
      actorKeyCode: String(actor.actorKeyCode || '').slice(0, 40),
      roleId: String(effectiveRoleId || '').slice(0, 48),
      roleName: String(effectiveRoleName || '').slice(0, 60),
      ip: String(ip || '').slice(0, 64),
      device: String(device || '').slice(0, 80),
      path: req ? String(req.originalUrl || req.path || '').slice(0, 120) : '',
      snapshot: sanitizeSnapshot(snapshot),
      restoredAt: null,
    };

    store.items.unshift(entry);
    if (store.items.length > MAX_AUDIT_ENTRIES) {
      store.items = store.items.slice(0, MAX_AUDIT_ENTRIES);
    }
    // Keep forensic snapshots on the newest 80 destructive records so JSON stays fast on Supabase
    let snapCount = 0;
    for (const item of store.items) {
      if (item.snapshot) {
        snapCount++;
        if (snapCount > MAX_SNAPSHOT_ENTRIES) {
          item.snapshot = null;
        }
      }
    }
    store.updatedAt = entry.at;
    writeLocalStore(store);
    scheduleCloudSync();
    return entry;
  } catch {
    return null;
  }
}
