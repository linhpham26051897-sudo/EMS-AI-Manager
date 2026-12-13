import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getSupabaseClient, syncSettingToSupabase } from './supabaseStorage.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DUTY_PATH = path.join(__dirname, 'duty-schedules.json');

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

let memoryStore = null;
let loadedFromCloud = false;

function defaultStore() {
  return {
    hospital: {},
    barOverrides: {},
    hospitalHistory: {},
    barHistory: {},
    updatedAt: new Date().toISOString(),
  };
}

function readLocalStore() {
  try {
    if (!fs.existsSync(DUTY_PATH)) {
      const init = defaultStore();
      writeLocalStore(init);
      return init;
    }
    const parsed = JSON.parse(fs.readFileSync(DUTY_PATH, 'utf-8'));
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
  } catch {
    return defaultStore();
  }
}

function writeLocalStore(data) {
  const dir = path.dirname(DUTY_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(DUTY_PATH, JSON.stringify(data, null, 2), 'utf-8');
}

export async function getDutySchedulesStore(forceCloud = false) {
  if (!memoryStore) {
    memoryStore = readLocalStore();
  }

  const client = getSupabaseClient();
  if (client && (!loadedFromCloud || forceCloud)) {
    try {
      const { data, error } = await client
        .from('ems_settings')
        .select('value')
        .eq('key', 'duty_schedules')
        .maybeSingle();
      if (!error && data?.value && typeof data.value === 'object') {
        const cloudVal = data.value;
        const localEmpty =
          Object.keys(memoryStore.hospital || {}).length === 0 &&
          Object.keys(memoryStore.barOverrides || {}).length === 0 &&
          Object.keys(memoryStore.hospitalHistory || {}).length === 0 &&
          Object.keys(memoryStore.barHistory || {}).length === 0;
        if (
          forceCloud ||
          localEmpty ||
          (cloudVal.updatedAt && cloudVal.updatedAt > (memoryStore.updatedAt || ''))
        ) {
          memoryStore = {
            hospital:
              cloudVal.hospital && typeof cloudVal.hospital === 'object' ? cloudVal.hospital : {},
            barOverrides:
              cloudVal.barOverrides && typeof cloudVal.barOverrides === 'object'
                ? cloudVal.barOverrides
                : {},
            hospitalHistory:
              cloudVal.hospitalHistory && typeof cloudVal.hospitalHistory === 'object'
                ? cloudVal.hospitalHistory
                : {},
            barHistory:
              cloudVal.barHistory && typeof cloudVal.barHistory === 'object'
                ? cloudVal.barHistory
                : {},
            updatedAt: cloudVal.updatedAt || new Date().toISOString(),
          };
          writeLocalStore(memoryStore);
        }
        loadedFromCloud = true;
      } else if (!error) {
        loadedFromCloud = true;
      }
    } catch {
      // keep local cache on cloud failure
    }
  }

  return memoryStore;
}

export async function saveDutySchedulesStore(store) {
  store.updatedAt = new Date().toISOString();
  memoryStore = store;
  writeLocalStore(store);
  await syncSettingToSupabase('duty_schedules', store);
  return store;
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
