import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { loadDbFromSupabase } from './supabaseStorage.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DB_PATH = path.join(__dirname, 'db.json');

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

export function makeId(prefix = 'id') {
  return `${prefix}-${crypto.randomBytes(4).toString('hex')}`;
}
