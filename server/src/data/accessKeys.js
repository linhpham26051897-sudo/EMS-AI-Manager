import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { parseCookies } from './adminAuth.js';
import { getSupabaseClient, syncSettingToSupabase } from './supabaseStorage.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const KEYS_PATH = path.join(__dirname, 'access-keys.json');

export const ACCESS_COOKIE_NAME = 'ems_access_key';
const COOKIE_MAX_AGE_SEC = 30 * 24 * 60 * 60; // 30 days

let memoryStore = null;
let loadedFromCloud = false;

function defaultStore() {
  return {
    requireKeyForUsers: true,
    keys: [],
    updatedAt: new Date().toISOString(),
  };
}

function readLocalStore() {
  try {
    if (!fs.existsSync(KEYS_PATH)) {
      const init = defaultStore();
      writeLocalStore(init);
      return init;
    }
    const parsed = JSON.parse(fs.readFileSync(KEYS_PATH, 'utf-8'));
    return {
      requireKeyForUsers: parsed?.requireKeyForUsers !== false,
      keys: Array.isArray(parsed?.keys) ? parsed.keys : [],
      updatedAt: parsed?.updatedAt || new Date().toISOString(),
    };
  } catch {
    return defaultStore();
  }
}

function writeLocalStore(data) {
  const dir = path.dirname(KEYS_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(KEYS_PATH, JSON.stringify(data, null, 2), 'utf-8');
}

export async function getAccessKeyStore(forceCloud = false) {
  if (!memoryStore) {
    memoryStore = readLocalStore();
  }

  // Sync once from Supabase if configured (or when forced by Admin refresh)
  const client = getSupabaseClient();
  if (client && (!loadedFromCloud || forceCloud)) {
    try {
      const { data, error } = await client
        .from('ems_settings')
        .select('value')
        .eq('key', 'access_keys')
        .maybeSingle();
      if (!error && data?.value && Array.isArray(data.value.keys)) {
        // Keep whichever has newer updatedAt or cloud if local is empty
        const cloudVal = data.value;
        if (
          forceCloud ||
          memoryStore.keys.length === 0 ||
          (cloudVal.updatedAt && cloudVal.updatedAt > (memoryStore.updatedAt || ''))
        ) {
          memoryStore = {
            requireKeyForUsers: cloudVal.requireKeyForUsers !== false,
            keys: cloudVal.keys,
            updatedAt: cloudVal.updatedAt || new Date().toISOString(),
          };
          writeLocalStore(memoryStore);
        }
      }
      loadedFromCloud = true;
    } catch {
      // Keep local cache on cloud failure
    }
  }

  return memoryStore;
}

export async function saveAccessKeyStore(store) {
  store.updatedAt = new Date().toISOString();
  memoryStore = store;
  writeLocalStore(store);
  await syncSettingToSupabase('access_keys', store);
  return store;
}

export function generateKeyCode(prefix = 'EMS') {
  const cleanPrefix = String(prefix || 'EMS')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6) || 'EMS';
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const seg = (len) => {
    let out = '';
    const bytes = crypto.randomBytes(len);
    for (let i = 0; i < len; i++) {
      out += chars[bytes[i] % chars.length];
    }
    return out;
  };
  return `${cleanPrefix}-${seg(4)}-${seg(4)}`;
}

export function summarizeUserAgent(ua) {
  const s = String(ua || '');
  let browser = 'Trình duyệt';
  if (s.includes('Edg/')) browser = 'Edge';
  else if (s.includes('Chrome/')) browser = 'Chrome';
  else if (s.includes('Firefox/')) browser = 'Firefox';
  else if (s.includes('Safari/')) browser = 'Safari';

  let os = 'Thiết bị';
  if (s.includes('Windows')) os = 'Windows';
  else if (s.includes('iPhone') || s.includes('iPad')) os = 'iOS';
  else if (s.includes('Android')) os = 'Android';
  else if (s.includes('Mac OS')) os = 'macOS';
  else if (s.includes('Linux')) os = 'Linux';

  return `${browser} • ${os}`;
}

export function getClientIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const raw = fwd || req.ip || req.socket?.remoteAddress || 'unknown';
  return raw.replace(/^::ffff:/, '');
}

export function normalizeKeyRole(role) {
  return String(role || '').trim().toLowerCase() === 'admin' ? 'admin' : 'user';
}

export const KEY_EFFECTS = ['none', 'aurora', 'gold', 'sakura', 'neon', 'snow', 'flame'];

export function normalizeKeyEffect(effect) {
  const clean = String(effect || '').trim().toLowerCase();
  return KEY_EFFECTS.includes(clean) ? clean : 'none';
}

export const KEY_WALLPAPERS = [
  'none',
  'crystal-hearts',
  'cyber-horizon',
  'deep-galaxy',
  'black-hole',
  'diamond-prism',
  'neon-butterfly',
  'quantum-ocean',
  'sakura-moon',
  'royal-armillary',
  'phoenix-wings',
  'arctic-aurora',
  'jellyfish-abyss',
  'emerald-matrix',
  'crimson-helix',
];

export function normalizeKeyWallpaper(wallpaper) {
  const clean = String(wallpaper || '').trim().toLowerCase();
  return KEY_WALLPAPERS.includes(clean) ? clean : 'none';
}

export function getKeyEffectiveStatus(keyObj) {
  if (!keyObj) return 'invalid';
  if (keyObj.status === 'revoked') return 'revoked';
  if (keyObj.expiresAt) {
    const exp = new Date(`${keyObj.expiresAt}T23:59:59+07:00`).getTime();
    if (!Number.isNaN(exp) && Date.now() > exp) {
      return 'expired';
    }
  }
  return 'active';
}

export function setAccessKeyCookie(res, code) {
  const secureFlag = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${ACCESS_COOKIE_NAME}=${encodeURIComponent(code)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${COOKIE_MAX_AGE_SEC}${secureFlag}`
  );
}

export function clearAccessKeyCookie(res) {
  const secureFlag = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${ACCESS_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secureFlag}`
  );
}

export function getAccessKeyFromReq(req) {
  const cookies = parseCookies(req.headers.cookie);
  const fromCookie = String(cookies[ACCESS_COOKIE_NAME] || '').trim();
  if (fromCookie) return fromCookie;
  return String(req.headers['x-access-key'] || '').trim();
}

export async function validateAndUseKey({ code, deviceId, req, action = 'Truy cập hệ thống' }) {
  const store = await getAccessKeyStore();
  const normalized = String(code || '').trim().toUpperCase();
  if (!normalized) {
    return { ok: false, reason: 'missing', error: 'Vui lòng nhập Key truy cập.' };
  }

  const keyObj = store.keys.find((k) => String(k.code || '').trim().toUpperCase() === normalized);
  if (!keyObj) {
    return { ok: false, reason: 'not_found', error: 'Key truy cập không tồn tại. Vui lòng liên hệ Admin.' };
  }

  const status = getKeyEffectiveStatus(keyObj);
  if (status === 'revoked') {
    return { ok: false, reason: 'revoked', error: 'Key này đã bị Admin tạm khóa hoặc thu hồi.' };
  }
  if (status === 'expired') {
    return {
      ok: false,
      reason: 'expired',
      error: `Key này đã hết hạn sử dụng vào ngày ${keyObj.expiresAt}. Vui lòng xin Admin gia hạn.`,
    };
  }

  const cleanDevice = String(deviceId || '').trim().slice(0, 64);
  if (!Array.isArray(keyObj.devices)) keyObj.devices = [];

  if (keyObj.maxDevices > 0 && cleanDevice) {
    const known = keyObj.devices.includes(cleanDevice);
    if (!known && keyObj.devices.length >= keyObj.maxDevices) {
      return {
        ok: false,
        reason: 'device_limit',
        error: `Key này đã đạt giới hạn tối đa ${keyObj.maxDevices} thiết bị. Liên hệ Admin để reset thiết bị.`,
      };
    }
    if (!known) {
      keyObj.devices.push(cleanDevice);
    }
  } else if (cleanDevice && !keyObj.devices.includes(cleanDevice)) {
    keyObj.devices.push(cleanDevice);
  }

  const now = new Date().toISOString();
  const ip = getClientIp(req);
  const deviceLabel = summarizeUserAgent(req.headers['user-agent']);

  keyObj.loginCount = (Number(keyObj.loginCount) || 0) + 1;
  keyObj.lastUsedAt = now;
  keyObj.lastIp = ip;
  keyObj.lastUserAgent = deviceLabel;
  if (!Array.isArray(keyObj.recentLogs)) keyObj.recentLogs = [];
  keyObj.recentLogs.unshift({
    at: now,
    action,
    ip,
    device: deviceLabel,
  });
  keyObj.recentLogs = keyObj.recentLogs.slice(0, 20);

  await saveAccessKeyStore(store);

  return {
    ok: true,
    keyInfo: {
      id: keyObj.id,
      code: keyObj.code,
      label: keyObj.label,
      role: normalizeKeyRole(keyObj.role),
      effect: normalizeKeyEffect(keyObj.effect),
      wallpaper: normalizeKeyWallpaper(keyObj.wallpaper),
      workspaceRoleId: keyObj.workspaceRoleId || 'default',
      expiresAt: keyObj.expiresAt,
    },
  };
}

export async function recordKeyActivity(req, action, { incrementAiScan = false, pathName = '' } = {}) {
  const code = getAccessKeyFromReq(req);
  if (!code) return;
  const store = await getAccessKeyStore();
  const keyObj = store.keys.find(
    (k) => String(k.code || '').trim().toUpperCase() === code.toUpperCase()
  );
  if (!keyObj) return;

  const now = new Date().toISOString();
  const ip = getClientIp(req);
  const deviceLabel = summarizeUserAgent(req.headers['user-agent']);

  keyObj.lastUsedAt = now;
  keyObj.lastIp = ip;
  keyObj.lastUserAgent = deviceLabel;
  if (pathName) keyObj.lastActivePath = pathName;
  if (incrementAiScan) {
    keyObj.aiScanCount = (Number(keyObj.aiScanCount) || 0) + 1;
  }

  if (action) {
    if (!Array.isArray(keyObj.recentLogs)) keyObj.recentLogs = [];
    // Avoid spamming duplicate consecutive identical log entries within 15 seconds
    const latest = keyObj.recentLogs[0];
    const recentDup =
      latest && latest.action === action && Date.now() - new Date(latest.at).getTime() < 15000;
    if (!recentDup) {
      keyObj.recentLogs.unshift({
        at: now,
        action,
        ip,
        device: deviceLabel,
      });
      keyObj.recentLogs = keyObj.recentLogs.slice(0, 20);
    }
  }

  await saveAccessKeyStore(store);
}

export async function verifyUserAccessFromReq(req) {
  const store = await getAccessKeyStore();
  if (!store.requireKeyForUsers) {
    return { ok: true, mode: 'open' };
  }
  const code = getAccessKeyFromReq(req);
  if (!code) {
    return { ok: false, reason: 'missing', error: 'Yêu cầu nhập Key truy cập từ Admin.' };
  }
  const keyObj = store.keys.find(
    (k) => String(k.code || '').trim().toUpperCase() === code.toUpperCase()
  );
  if (!keyObj) {
    return { ok: false, reason: 'not_found', error: 'Key truy cập không tồn tại hoặc đã bị xóa.' };
  }
  const status = getKeyEffectiveStatus(keyObj);
  if (status !== 'active') {
    return {
      ok: false,
      reason: status,
      error:
        status === 'revoked'
          ? 'Key của bạn đã bị Admin khóa.'
          : 'Key của bạn đã hết hạn sử dụng.',
    };
  }
  return {
    ok: true,
    mode: 'key',
    keyInfo: {
      id: keyObj.id,
      code: keyObj.code,
      label: keyObj.label,
      role: normalizeKeyRole(keyObj.role),
      effect: normalizeKeyEffect(keyObj.effect),
      wallpaper: normalizeKeyWallpaper(keyObj.wallpaper),
      workspaceRoleId: keyObj.workspaceRoleId || 'default',
      expiresAt: keyObj.expiresAt,
    },
  };
}

export async function verifyAdminKeyFromReq(req) {
  const code = getAccessKeyFromReq(req);
  if (!code) return { ok: false };
  const store = await getAccessKeyStore();
  const keyObj = store.keys.find(
    (k) => String(k.code || '').trim().toUpperCase() === code.toUpperCase()
  );
  if (!keyObj) return { ok: false };
  if (getKeyEffectiveStatus(keyObj) !== 'active') return { ok: false };
  if (normalizeKeyRole(keyObj.role) !== 'admin') return { ok: false };
  return {
    ok: true,
    keyInfo: {
      id: keyObj.id,
      code: keyObj.code,
      label: keyObj.label,
      role: 'admin',
      effect: normalizeKeyEffect(keyObj.effect),
      workspaceRoleId: keyObj.workspaceRoleId || 'default',
      expiresAt: keyObj.expiresAt,
    },
  };
}
