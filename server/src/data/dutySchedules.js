import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getSupabaseClient, syncSettingToSupabase } from './supabaseStorage.js';
import { DEFAULT_ROLE_ID, sanitizeRoleId } from './roles.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DUTY_PATH = path.join(__dirname, 'duty-schedules.json');
const ROLE_DATA_DIR = path.join(__dirname, 'role-data');

export const DUTY_SHIFT_SLOTS = Array.from({ length: 16 }, (_, idx) => {
  const num = idx + 1;
  const start = 8 + idx;
  const end = 9 + idx;
  return {
    id: `ca-${num}`,
    number: num,
    label: `Ca ${num}: ${start}h-${end}h`,
    timeRange: `${start}h-${end}h`,
  };
});

const memoryStores = new Map(); // roleId -> store
const loadedFromCloudByRole = new Set();

function defaultStore() {
  return {
    hospital: {},
    barOverrides: {},
    hospitalHistory: {},
    barHistory: {},
    updatedAt: new Date().toISOString(),
  };
}

function getDutyPathForRole(roleId) {
  const safeId = sanitizeRoleId(roleId);
  if (safeId === DEFAULT_ROLE_ID) return DUTY_PATH;
  return path.join(ROLE_DATA_DIR, `duty-${safeId}.json`);
}

function getCloudKeyForRole(roleId) {
  const safeId = sanitizeRoleId(roleId);
  return safeId === DEFAULT_ROLE_ID ? 'duty_schedules' : `role_duty_${safeId}`;
}

function normalizeDutyStore(parsed) {
  return {
    hospital: parsed?.hospital && typeof parsed.hospital === 'object' ? parsed.hospital : {},
    barOverrides:
      parsed?.barOverrides && typeof parsed.barOverrides === 'object' ? parsed.barOverrides : {},
    hospitalHistory:
      parsed?.hospitalHistory && typeof parsed.hospitalHistory === 'object'
        ? parsed.hospitalHistory
        : {},
    barHistory:
      parsed?.barHistory && typeof parsed.barHistory === 'object' ? parsed.barHistory : {},
    updatedAt: parsed?.updatedAt || new Date().toISOString(),
  };
}

function readLocalStore(roleId = DEFAULT_ROLE_ID) {
  const filePath = getDutyPathForRole(roleId);
  try {
    if (!fs.existsSync(filePath)) {
      const init = defaultStore();
      writeLocalStore(init, roleId);
      return init;
    }
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return normalizeDutyStore(parsed);
  } catch {
    return defaultStore();
  }
}

function writeLocalStore(data, roleId = DEFAULT_ROLE_ID) {
  const filePath = getDutyPathForRole(roleId);
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
}

export async function getDutySchedulesStore(forceCloud = false, roleId = DEFAULT_ROLE_ID) {
  const safeId = sanitizeRoleId(roleId);
  let store = memoryStores.get(safeId);
  if (!store) {
    store = readLocalStore(safeId);
    memoryStores.set(safeId, store);
  }

  const client = getSupabaseClient();
  if (client && (!loadedFromCloudByRole.has(safeId) || forceCloud)) {
    try {
      const { data, error } = await client
        .from('ems_settings')
        .select('value')
        .eq('key', getCloudKeyForRole(safeId))
        .maybeSingle();
      if (!error && data?.value && typeof data.value === 'object') {
        const cloudVal = data.value;
        const localEmpty =
          Object.keys(store.hospital || {}).length === 0 &&
          Object.keys(store.barOverrides || {}).length === 0 &&
          Object.keys(store.hospitalHistory || {}).length === 0 &&
          Object.keys(store.barHistory || {}).length === 0;
        if (
          forceCloud ||
          localEmpty ||
          (cloudVal.updatedAt && cloudVal.updatedAt > (store.updatedAt || ''))
        ) {
          store = normalizeDutyStore(cloudVal);
          memoryStores.set(safeId, store);
          writeLocalStore(store, safeId);
        }
        loadedFromCloudByRole.add(safeId);
      } else if (!error) {
        loadedFromCloudByRole.add(safeId);
      }
    } catch {
      // keep local cache on cloud failure
    }
  }

  return store;
}

export async function saveDutySchedulesStore(store, roleId = DEFAULT_ROLE_ID) {
  const safeId = sanitizeRoleId(roleId);
  store.updatedAt = new Date().toISOString();
  memoryStores.set(safeId, store);
  writeLocalStore(store, safeId);
  await syncSettingToSupabase(getCloudKeyForRole(safeId), store);
  return store;
}

export async function deleteRoleDutyAsync(roleId) {
  const safeId = sanitizeRoleId(roleId);
  if (safeId === DEFAULT_ROLE_ID) return;
  memoryStores.delete(safeId);
  loadedFromCloudByRole.delete(safeId);
  const filePath = getDutyPathForRole(safeId);
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // ignore
  }
  const client = getSupabaseClient();
  if (client) {
    try {
      await client.from('ems_settings').delete().eq('key', getCloudKeyForRole(safeId));
    } catch {
      // ignore
    }
  }
}

export function sanitizeShiftSlotsMap(rawSlots) {
  const clean = {};
  const validIds = new Set(DUTY_SHIFT_SLOTS.map((s) => s.id));
  if (!rawSlots || typeof rawSlots !== 'object') return clean;

  for (const [slotId, names] of Object.entries(rawSlots)) {
    if (!validIds.has(slotId)) continue;
    const arr = Array.isArray(names)
      ? names
          .map((n) => String(n || '').trim())
          .filter(Boolean)
      : [];
    // Deduplicate case-insensitively while preserving order
    const seen = new Set();
    const deduped = [];
    for (const name of arr) {
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      deduped.push(name);
    }
    if (deduped.length > 0) {
      clean[slotId] = deduped;
    }
  }
  return clean;
}

export function sanitizeSlotNotesMap(rawNotes) {
  const clean = {};
  const validIds = new Set(DUTY_SHIFT_SLOTS.map((s) => s.id));
  if (!rawNotes || typeof rawNotes !== 'object') return clean;

  for (const [slotId, text] of Object.entries(rawNotes)) {
    if (!validIds.has(slotId)) continue;
    const val = String(text || '').trim().slice(0, 200);
    if (val) {
      clean[slotId] = val;
    }
  }
  return clean;
}
