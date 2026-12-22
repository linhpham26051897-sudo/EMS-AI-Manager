import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import {
  getSupabaseClient,
  loadDbFromSupabase,
  syncSettingToSupabase,
} from './supabaseStorage.js';
import { DEFAULT_ROLE_ID, sanitizeRoleId } from './roles.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DB_PATH = path.join(__dirname, 'db.json');
const ROLE_DATA_DIR = path.join(__dirname, 'role-data');

export function getTodayDateStr() {
  const now = new Date();
  const vn = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  return vn.toISOString().slice(0, 10);
}

export function isValidDateStr(d) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(d || '').trim());
}

export function normalizeDateStr(d) {
  const clean = String(d || '').trim();
  return isValidDateStr(clean) ? clean : getTodayDateStr();
}

export function formatDateVn(dateStr) {
  if (!isValidDateStr(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-');
  return `${d}/${m}/${y}`;
}

export function normalizeName(name) {
  return String(name || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function createEmptyDay(dateStr) {
  return {
    date: dateStr,
    overview: {
      caCuu: 0,
      caBang: 0,
      vienPhi: 0,
      gioTruc: 0,
    },
    staff: [],
    updatedAt: new Date().toISOString(),
  };
}

export const DEFAULT_KPI_TARGETS = {
  dailyCases: 50,
  weeklyCases: 300,
  dailyPoints: 100,
  weeklyPoints: 600,
};

export function normalizeKpiTargets(raw) {
  return {
    dailyCases: Math.max(0, Number(raw?.dailyCases ?? DEFAULT_KPI_TARGETS.dailyCases) || 0),
    weeklyCases: Math.max(0, Number(raw?.weeklyCases ?? DEFAULT_KPI_TARGETS.weeklyCases) || 0),
    dailyPoints: Math.max(0, Number(raw?.dailyPoints ?? DEFAULT_KPI_TARGETS.dailyPoints) || 0),
    weeklyPoints: Math.max(0, Number(raw?.weeklyPoints ?? DEFAULT_KPI_TARGETS.weeklyPoints) || 0),
  };
}

export function createSeedData(existingExcelFilter = null) {
  const now = new Date().toISOString();
  return {
    organization: {
      agency: 'Hệ thống AI',
      department: 'Quản lý ngành • EMS',
      lastUpdated: now,
    },
    excelFilter: existingExcelFilter || {
      enabled: false,
      fileName: '',
      columnName: '',
      names: [],
    },
    kpiTargets: { ...DEFAULT_KPI_TARGETS },
    leaveRecords: {},
    staffNotes: {},
    days: {},
    scanHistory: [],
  };
}

export function ensureDay(db, dateStr) {
  const key = normalizeDateStr(dateStr);
  if (!db.days) db.days = {};
  if (!db.days[key]) {
    db.days[key] = createEmptyDay(key);
  }
  return db.days[key];
}

export function readDb() {
  try {
    if (!fs.existsSync(DB_PATH)) {
      const seed = createSeedData();
      writeDb(seed);
      return seed;
    }
    const raw = fs.readFileSync(DB_PATH, 'utf-8');
    const parsed = JSON.parse(raw);

    if (!parsed.excelFilter) {
      parsed.excelFilter = {
        enabled: false,
        fileName: '',
        columnName: '',
        names: [],
      };
    }

    if (
      parsed.organization &&
      String(parsed.organization.agency || '')
        .toLowerCase()
        .includes('ls.gov')
    ) {
      parsed.organization.agency = 'Hệ thống AI';
      writeDb(parsed);
    }

    if (!parsed.days || typeof parsed.days !== 'object') {
      parsed.days = {};
      delete parsed.timeframes;
      writeDb(parsed);
    }
    parsed.kpiTargets = normalizeKpiTargets(parsed.kpiTargets);
    if (!parsed.leaveRecords || typeof parsed.leaveRecords !== 'object') {
      parsed.leaveRecords = {};
    }
    if (!parsed.staffNotes || typeof parsed.staffNotes !== 'object') {
      parsed.staffNotes = {};
    }

    return parsed;
  } catch (err) {
    console.error('Lỗi đọc db.json, tạo lại dữ liệu trống:', err);
    const seed = createSeedData();
    writeDb(seed);
    return seed;
  }
}

export function writeDb(data) {
  const dir = path.dirname(DB_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2), 'utf-8');
}

/**
 * Hybrid cloud-first reader:
 * Reads live from Supabase if configured, mirrors into local db.json cache,
 * and falls back seamlessly to local db.json if Supabase is not configured or offline.
 */
export async function readDbAsync() {
  const cloudDb = await loadDbFromSupabase();
  if (cloudDb) {
    // Keep local Excel filter if cloud hasn't had one saved yet
    const localDb = readDb();
    if (
      (!cloudDb.excelFilter?.names || cloudDb.excelFilter.names.length === 0) &&
      localDb.excelFilter?.names?.length > 0
    ) {
      cloudDb.excelFilter = localDb.excelFilter;
    }
    writeDb(cloudDb);
    return cloudDb;
  }
  return readDb();
}

function getRoleDbPath(roleId) {
  const safeId = sanitizeRoleId(roleId);
  return path.join(ROLE_DATA_DIR, `db-${safeId}.json`);
}

function normalizeDbShape(parsed) {
  const seed = createSeedData();
  return {
    organization: parsed?.organization || seed.organization,
    excelFilter: parsed?.excelFilter || seed.excelFilter,
    kpiTargets: normalizeKpiTargets(parsed?.kpiTargets),
    leaveRecords:
      parsed?.leaveRecords && typeof parsed.leaveRecords === 'object' ? parsed.leaveRecords : {},
    staffNotes:
      parsed?.staffNotes && typeof parsed.staffNotes === 'object' ? parsed.staffNotes : {},
    days: parsed?.days && typeof parsed.days === 'object' ? parsed.days : {},
    scanHistory: Array.isArray(parsed?.scanHistory) ? parsed.scanHistory : [],
  };
}

export function readRoleDbLocal(roleId) {
  const safeId = sanitizeRoleId(roleId);
  if (safeId === DEFAULT_ROLE_ID) return readDb();
  const filePath = getRoleDbPath(safeId);
  try {
    if (!fs.existsSync(filePath)) {
      const seed = createSeedData();
      writeRoleDbLocal(safeId, seed);
      return seed;
    }
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return normalizeDbShape(parsed);
  } catch {
    const seed = createSeedData();
    writeRoleDbLocal(safeId, seed);
    return seed;
  }
}

export function writeRoleDbLocal(roleId, data) {
  const safeId = sanitizeRoleId(roleId);
  if (safeId === DEFAULT_ROLE_ID) {
    writeDb(data);
    return;
  }
  if (!fs.existsSync(ROLE_DATA_DIR)) {
    fs.mkdirSync(ROLE_DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(getRoleDbPath(safeId), JSON.stringify(data, null, 2), 'utf-8');
}

export async function readDbForRoleAsync(roleId = DEFAULT_ROLE_ID) {
  const safeId = sanitizeRoleId(roleId);
  if (safeId === DEFAULT_ROLE_ID) {
    return readDbAsync();
  }
  const client = getSupabaseClient();
  if (client) {
    try {
      const { data, error } = await client
        .from('ems_settings')
        .select('value')
        .eq('key', `role_db_${safeId}`)
        .maybeSingle();
      if (!error && data?.value && typeof data.value === 'object') {
        const normalized = normalizeDbShape(data.value);
        writeRoleDbLocal(safeId, normalized);
        return normalized;
      }
    } catch {
      // Fall back to local cache
    }
  }
  return readRoleDbLocal(safeId);
}

export async function saveRoleDbToCloudAsync(roleId, db) {
  const safeId = sanitizeRoleId(roleId);
  writeRoleDbLocal(safeId, db);
  if (safeId !== DEFAULT_ROLE_ID) {
    await syncSettingToSupabase(`role_db_${safeId}`, db);
  }
}

export async function deleteRoleDbAsync(roleId) {
  const safeId = sanitizeRoleId(roleId);
  if (safeId === DEFAULT_ROLE_ID) return;
  const filePath = getRoleDbPath(safeId);
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // ignore
  }
  const client = getSupabaseClient();
  if (client) {
    try {
      await client.from('ems_settings').delete().eq('key', `role_db_${safeId}`);
    } catch {
      // ignore
    }
  }
}

export async function getRoleDbSummaryAsync(roleId = DEFAULT_ROLE_ID) {
  try {
    const db = await readDbForRoleAsync(roleId);
    const daysCount = Object.values(db.days || {}).filter(
      (d) => Array.isArray(d?.staff) && d.staff.length > 0
    ).length;
    const scansCount = Array.isArray(db.scanHistory) ? db.scanHistory.length : 0;
    return { daysCount, scansCount };
  } catch {
    return { daysCount: 0, scansCount: 0 };
  }
}

export function makeId(prefix = 'id') {
  return `${prefix}-${crypto.randomBytes(4).toString('hex')}`;
}
