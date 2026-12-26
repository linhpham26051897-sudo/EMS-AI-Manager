import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getSupabaseClient, syncSettingToSupabase } from './supabaseStorage.js';
import { DEFAULT_ROLE_ID } from './roles.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const memoryCacheByRole = new Map(); // roleId -> { store, loadedFromCloud }

function safeRoleKey(roleId) {
  const clean = String(roleId || DEFAULT_ROLE_ID)
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '');
  return clean || DEFAULT_ROLE_ID;
}

function getLocalFilePath(roleId) {
  const rk = safeRoleKey(roleId);
  return rk === DEFAULT_ROLE_ID
    ? path.join(__dirname, 'onduty-default.json')
    : path.join(__dirname, `onduty-${rk}.json`);
}

function getCloudSettingKey(roleId) {
  const rk = safeRoleKey(roleId);
  return rk === DEFAULT_ROLE_ID ? 'onduty_default' : `onduty_${rk}`;
}

export function parseTimeToSeconds(raw) {
  if (raw === null || raw === undefined) return { seconds: 0, absent: true };
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    if (raw <= 0) return { seconds: 0, absent: true };
    // Excel serial time fraction (0 < x < 1 => fraction of 24h)
    if (raw > 0 && raw < 1) {
      return { seconds: Math.round(raw * 86400), absent: false };
    }
    // Plain number >= 1 => "Phút hôm nay" (total minutes online today, e.g. 175 -> 2:55:00)
    return { seconds: Math.round(raw * 60), absent: false };
  }
  const str = String(raw).trim();
  if (!str) return { seconds: 0, absent: true };
  const lower = str.toLowerCase();
  if (['x', '-', '--', 'off', 'nghi', 'nghỉ', 'vắng', 'vang', 'n/a', 'none'].includes(lower)) {
    return { seconds: 0, absent: true };
  }

  // H:MM:SS or HH:MM:SS
  const hms = str.match(/^(\d{1,3})\s*:\s*(\d{1,2})\s*:\s*(\d{1,2})$/);
  if (hms) {
    const h = Number(hms[1]) || 0;
    const m = Number(hms[2]) || 0;
    const s = Number(hms[3]) || 0;
    return { seconds: h * 3600 + m * 60 + s, absent: false };
  }

  // H:MM
  const hm = str.match(/^(\d{1,3})\s*:\s*(\d{1,2})$/);
  if (hm) {
    const h = Number(hm[1]) || 0;
    const m = Number(hm[2]) || 0;
    return { seconds: h * 3600 + m * 60, absent: false };
  }

  // Vietnamese / English shorthand e.g. "2h 22m 10s", "3 giờ 15 phút", "175p", "175 phút"
  const hMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*(?:h|gio|giờ|hr)/);
  const mMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*(?:m|p|phut|phút|min)/);
  const sMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*(?:s|giay|giây|sec)/);
  if (hMatch || mMatch || sMatch) {
    const h = hMatch ? Number(hMatch[1].replace(',', '.')) || 0 : 0;
    const m = mMatch ? Number(mMatch[1].replace(',', '.')) || 0 : 0;
    const s = sMatch ? Number(sMatch[1].replace(',', '.')) || 0 : 0;
    return { seconds: Math.round(h * 3600 + m * 60 + s), absent: false };
  }

  // Plain number string => "Phút hôm nay" (e.g. "175" -> 2:55:00, "304" -> 5:04:00, "0" -> x)
  const num = Number(str.replace(',', '.'));
  if (Number.isFinite(num) && num >= 0) {
    const sec = Math.round(num * 60);
    return { seconds: sec, absent: sec === 0 };
  }

  return { seconds: 0, absent: true };
}

export function formatSecondsToHms(totalSeconds, absent = false) {
  const sec = Math.max(0, Math.round(Number(totalSeconds) || 0));
  if (absent && sec === 0) return 'x';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function sanitizeOndutyEntries(entries = []) {
  if (!Array.isArray(entries)) return [];
  const cleaned = [];
  for (let i = 0; i < entries.length; i++) {
    const raw = entries[i] || {};
    const hoTen = String(raw.hoTen || '').trim();
    if (!hoTen) continue;

    let seconds = 0;
    let absent = Boolean(raw.absent);
    if (typeof raw.seconds === 'number' && Number.isFinite(raw.seconds) && raw.seconds > 0) {
      seconds = Math.round(raw.seconds);
      absent = false;
    } else if (raw.timeStr !== undefined && raw.timeStr !== null && String(raw.timeStr).trim() !== '') {
      const parsed = parseTimeToSeconds(raw.timeStr);
      seconds = parsed.seconds;
      absent = parsed.absent;
    } else if (typeof raw.seconds === 'number' && raw.seconds === 0) {
      seconds = 0;
    }

    const sttNum = Number(raw.stt);
    cleaned.push({
      id: String(raw.id || `od-${Date.now().toString(36)}-${i}`),
      stt: Number.isFinite(sttNum) && sttNum > 0 ? Math.round(sttNum) : cleaned.length + 1,
      maHieu: String(raw.maHieu || '').trim().slice(0, 40),
      hoTen: hoTen.slice(0, 80),
      chucVu: String(raw.chucVu || '').trim().slice(0, 60),
      seconds,
      absent: seconds > 0 ? false : absent,
      timeStr: formatSecondsToHms(seconds, seconds > 0 ? false : absent),
    });
  }
  return cleaned;
}

function defaultStore() {
  return {
    days: {},
    profiles: {},
    updatedAt: new Date().toISOString(),
  };
}

function readLocalStore(roleId) {
  const filePath = getLocalFilePath(roleId);
  try {
    if (!fs.existsSync(filePath)) {
      return defaultStore();
    }
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return {
      days: parsed?.days && typeof parsed.days === 'object' ? parsed.days : {},
      profiles: parsed?.profiles && typeof parsed.profiles === 'object' ? parsed.profiles : {},
      updatedAt: parsed?.updatedAt || new Date().toISOString(),
    };
  } catch {
    return defaultStore();
  }
}

function writeLocalStore(roleId, store) {
  const filePath = getLocalFilePath(roleId);
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(store, null, 2), 'utf-8');
}

export async function getOndutyStore(forceCloud = false, roleId = DEFAULT_ROLE_ID) {
  const rk = safeRoleKey(roleId);
  let entry = memoryCacheByRole.get(rk);
  if (!entry) {
    entry = { store: readLocalStore(rk), loadedFromCloud: false };
    memoryCacheByRole.set(rk, entry);
  }

  const client = getSupabaseClient();
  if (client && (!entry.loadedFromCloud || forceCloud)) {
    try {
      const { data, error } = await client
        .from('ems_settings')
        .select('value')
        .eq('key', getCloudSettingKey(rk))
        .maybeSingle();
      if (!error && data?.value && typeof data.value === 'object') {
        const cloudVal = data.value;
        if (
          forceCloud ||
          Object.keys(entry.store.days || {}).length === 0 ||
          (cloudVal.updatedAt && cloudVal.updatedAt > (entry.store.updatedAt || ''))
        ) {
          entry.store = {
            days: cloudVal.days && typeof cloudVal.days === 'object' ? cloudVal.days : {},
            profiles: cloudVal.profiles && typeof cloudVal.profiles === 'object' ? cloudVal.profiles : {},
            updatedAt: cloudVal.updatedAt || new Date().toISOString(),
          };
          writeLocalStore(rk, entry.store);
        }
        entry.loadedFromCloud = true;
      } else if (!error) {
        entry.loadedFromCloud = true;
      }
    } catch {
      // keep local cache
    }
  }

  return entry.store;
}

export async function saveOndutyStore(store, roleId = DEFAULT_ROLE_ID) {
  const rk = safeRoleKey(roleId);
  const next = {
    days: store?.days && typeof store.days === 'object' ? store.days : {},
    profiles: store?.profiles && typeof store.profiles === 'object' ? store.profiles : {},
    updatedAt: new Date().toISOString(),
  };
  memoryCacheByRole.set(rk, { store: next, loadedFromCloud: true });
  writeLocalStore(rk, next);
  await syncSettingToSupabase(getCloudSettingKey(rk), next).catch(() => {});
  return next;
}

function normNameKey(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Keeps Mã hiệu & Chức vụ synchronized across ALL saved days in `store.days` + canonical `store.profiles`.
 * - Backfills empty Mã hiệu / Chức vụ on `incomingEntries` from `store.profiles` / previously saved days.
 * - Whenever a person's Mã hiệu or Chức vụ is set or changed on `sourceDateKey`, updates `store.profiles`
 *   AND propagates the updated Mã hiệu & Chức vụ to EVERY OTHER saved day in `store.days`!
 */
export function applyAndPropagateOndutyProfiles(store, sourceDateKey, incomingEntries = []) {
  if (!store.days || typeof store.days !== 'object') store.days = {};
  if (!store.profiles || typeof store.profiles !== 'object') store.profiles = {};

  const nowIso = new Date().toISOString();

  // Seed canonical profiles from existing days (newest first) for any person not yet in store.profiles
  const sortedDates = Object.keys(store.days).sort().reverse();
  for (const d of sortedDates) {
    for (const prev of store.days[d]?.entries || []) {
      const k = normNameKey(prev.hoTen);
      if (!k) continue;
      if (!store.profiles[k]) {
        store.profiles[k] = {
          maHieu: String(prev.maHieu || '').trim(),
          chucVu: String(prev.chucVu || '').trim(),
          updatedAt: prev.updatedAt || nowIso,
        };
      } else {
        if (!store.profiles[k].maHieu && prev.maHieu) {
          store.profiles[k].maHieu = String(prev.maHieu).trim();
        }
        if (!store.profiles[k].chucVu && prev.chucVu) {
          store.profiles[k].chucVu = String(prev.chucVu).trim();
        }
      }
    }
  }

  // Track previous values on sourceDateKey so we know if the user explicitly cleared/changed a field
  const prevSourceByKey = new Map();
  for (const prev of store.days[sourceDateKey]?.entries || []) {
    const k = normNameKey(prev.hoTen);
    if (k) prevSourceByKey.set(k, prev);
  }

  const changedProfiles = new Map(); // nameKey -> { maHieu?: string, chucVu?: string }

  const enrichedEntries = incomingEntries.map((e) => {
    const k = normNameKey(e.hoTen);
    if (!k) return e;
    const existingProf = store.profiles[k] || { maHieu: '', chucVu: '', updatedAt: nowIso };
    const prevOnDay = prevSourceByKey.get(k);

    const incomingMa = String(e.maHieu || '').trim();
    const incomingChuc = String(e.chucVu || '').trim();

    // If user explicitly edited on this already-existing day, honor their edit; otherwise backfill blanks from profile
    const finalMa =
      incomingMa !== ''
        ? incomingMa
        : prevOnDay && String(prevOnDay.maHieu || '').trim() !== ''
          ? '' // User explicitly cleared Mã hiệu on this day
          : existingProf.maHieu || '';
    const finalChuc =
      incomingChuc !== ''
        ? incomingChuc
        : prevOnDay && String(prevOnDay.chucVu || '').trim() !== ''
          ? '' // User explicitly cleared Chức vụ on this day
          : existingProf.chucVu || '';

    const maChanged = finalMa !== existingProf.maHieu && (finalMa !== '' || Boolean(prevOnDay));
    const chucChanged = finalChuc !== existingProf.chucVu && (finalChuc !== '' || Boolean(prevOnDay));

    store.profiles[k] = {
      maHieu: finalMa || existingProf.maHieu || '',
      chucVu: finalChuc || existingProf.chucVu || '',
      updatedAt: nowIso,
    };
    if (prevOnDay && incomingMa === '' && String(prevOnDay.maHieu || '').trim() !== '') {
      store.profiles[k].maHieu = '';
    }
    if (prevOnDay && incomingChuc === '' && String(prevOnDay.chucVu || '').trim() !== '') {
      store.profiles[k].chucVu = '';
    }

    if (maChanged || chucChanged || finalMa || finalChuc) {
      changedProfiles.set(k, {
        maHieu: store.profiles[k].maHieu,
        chucVu: store.profiles[k].chucVu,
      });
    }

    return {
      ...e,
      maHieu: finalMa,
      chucVu: finalChuc,
    };
  });

  // Propagate canonical Mã hiệu & Chức vụ across ALL other saved days immediately!
  for (const d of Object.keys(store.days)) {
    if (d === sourceDateKey) continue;
    const dayObj = store.days[d];
    if (!dayObj || !Array.isArray(dayObj.entries)) continue;
    let dayModified = false;
    const nextEntries = dayObj.entries.map((row) => {
      const k = normNameKey(row.hoTen);
      const prof = changedProfiles.get(k) || store.profiles[k];
      if (!prof) return row;
      const nextMa = changedProfiles.has(k)
        ? prof.maHieu
        : row.maHieu || prof.maHieu || '';
      const nextChuc = changedProfiles.has(k)
        ? prof.chucVu
        : row.chucVu || prof.chucVu || '';
      if (nextMa !== row.maHieu || nextChuc !== row.chucVu) {
        dayModified = true;
        return { ...row, maHieu: nextMa, chucVu: nextChuc };
      }
      return row;
    });
    if (dayModified) {
      store.days[d] = { ...dayObj, entries: nextEntries };
    }
  }

  return enrichedEntries;
}

/**
 * Automatically populates / updates a date's Time Online table ONLY when the AI actually read
 * real "Phút hôm nay" (e.g. 175 -> 2:55:00, 304 -> 5:04:00, 0 -> x) or explicit "Giờ onduty" (H:MM:SS).
 * STRICTLY NEVER guesses or fabricates Time Online from rounded whole-hour `gioCoLuong`!
 */
export async function syncOndutyFromStaffList({
  roleId = DEFAULT_ROLE_ID,
  dateKey,
  staffList = [],
  excelNames = [],
  actorLabel = 'AI Tự động',
}) {
  if (!dateKey || !Array.isArray(staffList) || staffList.length === 0) {
    return { synced: false, count: 0, store: null };
  }

  // Check if at least 1 staff row has REAL time data (phutHomNay >= 0 OR explicit gioOnduty)
  const hasRealTimeData = staffList.some((s) => {
    const hasMins =
      s?.phutHomNay !== undefined &&
      s?.phutHomNay !== null &&
      Number.isFinite(Number(s.phutHomNay)) &&
      Number(s.phutHomNay) >= 0;
    const hasHms = Boolean(String(s?.gioOnduty || '').trim());
    return hasMins || hasHms;
  });

  if (!hasRealTimeData) {
    // Video/image only had Hiệu suất (no "Phút hôm nay" column shown) — DO NOT fabricate!
    return { synced: false, count: 0, store: null };
  }

  const store = await getOndutyStore(false, roleId);
  if (!store.days || typeof store.days !== 'object') store.days = {};

  // Build metadata lookup (Mã hiệu, Chức vụ) from canonical profiles first, then saved days (newest first)
  const metaByName = new Map();
  if (store.profiles && typeof store.profiles === 'object') {
    for (const [nk, prof] of Object.entries(store.profiles)) {
      if (!nk || !prof) continue;
      metaByName.set(nk, {
        maHieu: String(prof.maHieu || '').trim(),
        chucVu: String(prof.chucVu || '').trim(),
      });
    }
  }
  const sortedDates = Object.keys(store.days).sort().reverse();
  for (const d of sortedDates) {
    for (const e of store.days[d]?.entries || []) {
      const nk = normNameKey(e.hoTen);
      if (!nk) continue;
      const cur = metaByName.get(nk) || { maHieu: '', chucVu: '' };
      if (!cur.maHieu && e.maHieu) cur.maHieu = e.maHieu;
      if (!cur.chucVu && e.chucVu) cur.chucVu = e.chucVu;
      metaByName.set(nk, cur);
    }
  }

  const existingDayMap = new Map();
  for (const e of store.days[dateKey]?.entries || []) {
    const nk = normNameKey(e.hoTen);
    if (nk) existingDayMap.set(nk, e);
  }

  const incomingByName = new Map();
  for (const s of staffList) {
    const cleanName = String(s?.hoTen || '').trim();
    if (!cleanName) continue;
    incomingByName.set(normNameKey(cleanName), s);
  }

  const orderedNames = [];
  const usedKeys = new Set();
  if (Array.isArray(excelNames) && excelNames.length > 0) {
    for (const n of excelNames) {
      const clean = String(n || '').trim();
      const nk = normNameKey(clean);
      if (!nk || usedKeys.has(nk)) continue;
      usedKeys.add(nk);
      orderedNames.push(clean);
    }
  }
  for (const s of staffList) {
    const clean = String(s?.hoTen || '').trim();
    const nk = normNameKey(clean);
    if (!nk || usedKeys.has(nk)) continue;
    usedKeys.add(nk);
    orderedNames.push(clean);
  }

  let updatedCount = 0;
  const entries = orderedNames.map((hoTen, idx) => {
    const nk = normNameKey(hoTen);
    const staffRow = incomingByName.get(nk);
    const meta = metaByName.get(nk) || { maHieu: '', chucVu: '' };
    const prev = existingDayMap.get(nk);

    let seconds = prev ? prev.seconds : 0;
    let absent = prev ? prev.absent : true;

    const hasMins =
      staffRow?.phutHomNay !== undefined &&
      staffRow?.phutHomNay !== null &&
      Number.isFinite(Number(staffRow.phutHomNay)) &&
      Number(staffRow.phutHomNay) >= 0;
    const rawOnduty = String(staffRow?.gioOnduty || '').trim();

    if (hasMins) {
      const mins = Math.max(0, Math.round(Number(staffRow.phutHomNay)));
      seconds = mins * 60;
      absent = mins === 0;
      updatedCount++;
    } else if (rawOnduty) {
      const parsed = parseTimeToSeconds(rawOnduty);
      seconds = parsed.seconds;
      absent = parsed.absent;
      updatedCount++;
    }

    return {
      id: prev?.id || `od-${Date.now().toString(36)}-${idx}`,
      stt: idx + 1,
      maHieu: prev?.maHieu || meta.maHieu || '',
      hoTen,
      chucVu: prev?.chucVu || meta.chucVu || '',
      seconds,
      absent,
      timeStr: formatSecondsToHms(seconds, absent),
    };
  });

  store.days[dateKey] = {
    date: dateKey,
    entries,
    note: store.days[dateKey]?.note || 'Tự động tính từ cột Phút hôm nay (AI)',
    updatedBy: actorLabel,
    updatedAt: new Date().toISOString(),
  };

  const saved = await saveOndutyStore(store, roleId);
  return { synced: true, count: updatedCount, store: saved };
}
