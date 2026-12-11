import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { getSupabaseClient, syncSettingToSupabase } from './supabaseStorage.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ADMIN_CONFIG_PATH = path.join(__dirname, 'admin-config.json');

export const ADMIN_COOKIE_NAME = 'ems_admin_session';
const SESSION_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 5 * 60 * 1000; // 5 minutes

const activeSessions = new Map(); // token -> { expiresAt }
const loginAttempts = new Map(); // ip -> { count, lockedUntil }
let cloudAdminHashCache = null; // { salt, hash } loaded from Supabase

function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), salt, 64).toString('hex');
}

export async function loadAdminPasswordFromCloud() {
  try {
    const client = getSupabaseClient();
    if (!client) return;
    const { data, error } = await client
      .from('ems_settings')
      .select('value')
      .eq('key', 'admin_auth')
      .maybeSingle();
    if (!error && data?.value?.salt && data?.value?.hash) {
      cloudAdminHashCache = { salt: data.value.salt, hash: data.value.hash };
    }
  } catch {
    // ignore
  }
}

export function verifyAdminPassword(candidate) {
  const input = String(candidate || '').trim();
  if (!input) return false;

  try {
    if (fs.existsSync(ADMIN_CONFIG_PATH)) {
      const cfg = JSON.parse(fs.readFileSync(ADMIN_CONFIG_PATH, 'utf-8'));
      if (cfg?.salt && cfg?.hash) {
        const computed = hashPassword(input, cfg.salt);
        return crypto.timingSafeEqual(
          Buffer.from(computed, 'hex'),
          Buffer.from(cfg.hash, 'hex')
        );
      }
    }
  } catch {
    // fallback
  }

  if (cloudAdminHashCache?.salt && cloudAdminHashCache?.hash) {
    try {
      const computed = hashPassword(input, cloudAdminHashCache.salt);
      return crypto.timingSafeEqual(
        Buffer.from(computed, 'hex'),
        Buffer.from(cloudAdminHashCache.hash, 'hex')
      );
    } catch {
      // fallback
    }
  }

  const fallback = (process.env.ADMIN_PASSWORD || 'admin123').trim();
  return input === fallback;
}

export function saveNewAdminPassword(newPassword) {
  const clean = String(newPassword || '').trim();
  if (clean.length < 4) {
    throw new Error('Mật khẩu mới phải có ít nhất 4 ký tự.');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashPassword(clean, salt);
  const payload = { salt, hash, updatedAt: new Date().toISOString() };
  cloudAdminHashCache = { salt, hash };
  try {
    fs.writeFileSync(ADMIN_CONFIG_PATH, JSON.stringify(payload, null, 2), 'utf-8');
  } catch {
    // ignore read-only fs
  }
  syncSettingToSupabase('admin_auth', payload).catch(() => {});
  return true;
}

export function checkLoginRateLimit(ip) {
  const entry = loginAttempts.get(ip);
  if (!entry) return { blocked: false };
  if (entry.lockedUntil && Date.now() < entry.lockedUntil) {
    const remainSec = Math.ceil((entry.lockedUntil - Date.now()) / 1000);
    return { blocked: true, remainSec };
  }
  if (entry.lockedUntil && Date.now() >= entry.lockedUntil) {
    loginAttempts.delete(ip);
  }
  return { blocked: false };
}

export function recordLoginFailure(ip) {
  const prev = loginAttempts.get(ip) || { count: 0, lockedUntil: 0 };
  const count = prev.count + 1;
  const lockedUntil = count >= MAX_FAILED_ATTEMPTS ? Date.now() + LOCKOUT_MS : 0;
  loginAttempts.set(ip, { count, lockedUntil });
}

export function clearLoginFailures(ip) {
  loginAttempts.delete(ip);
}

export function createAdminSession() {
  const token = crypto.randomBytes(32).toString('hex');
  activeSessions.set(token, { expiresAt: Date.now() + SESSION_TTL_MS });
  return token;
}

export function parseCookies(cookieHeader) {
  const result = {};
  const raw = String(cookieHeader || '');
  if (!raw) return result;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) result[k] = decodeURIComponent(v);
  }
  return result;
}

export function verifyAdminSessionFromReq(req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[ADMIN_COOKIE_NAME];
  if (!token) return false;
  const session = activeSessions.get(token);
  if (!session) return false;
  if (Date.now() > session.expiresAt) {
    activeSessions.delete(token);
    return false;
  }
  return true;
}

export function destroyAdminSessionFromReq(req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[ADMIN_COOKIE_NAME];
  if (token) activeSessions.delete(token);
}

export function setAdminSessionCookie(res, token) {
  const secureFlag = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(
      SESSION_TTL_MS / 1000
    )}${secureFlag}`
  );
}

export function clearAdminSessionCookie(res) {
  const secureFlag = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${ADMIN_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secureFlag}`
  );
}
