import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getSupabaseClient, syncSettingToSupabase } from './supabaseStorage.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const NOTIF_PATH = path.join(__dirname, 'notifications.json');

let memoryStore = null;
let loadedFromCloud = false;

function defaultStore() {
  return {
    items: [],
    updatedAt: new Date().toISOString(),
  };
}

function readLocalStore() {
  try {
    if (!fs.existsSync(NOTIF_PATH)) {
      const init = defaultStore();
      writeLocalStore(init);
      return init;
    }
    const parsed = JSON.parse(fs.readFileSync(NOTIF_PATH, 'utf-8'));
    return {
      items: Array.isArray(parsed?.items) ? parsed.items : [],
      updatedAt: parsed?.updatedAt || new Date().toISOString(),
    };
  } catch {
    return defaultStore();
  }
}

function writeLocalStore(data) {
  const dir = path.dirname(NOTIF_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(NOTIF_PATH, JSON.stringify(data, null, 2), 'utf-8');
}

export async function getNotificationsStore(forceCloud = false) {
  if (!memoryStore) {
    memoryStore = readLocalStore();
  }

  const client = getSupabaseClient();
  if (client && (!loadedFromCloud || forceCloud)) {
    try {
      const { data, error } = await client
        .from('ems_settings')
        .select('value')
        .eq('key', 'notifications')
        .maybeSingle();
      if (!error && data?.value && Array.isArray(data.value.items)) {
        const cloudVal = data.value;
        if (
          forceCloud ||
          memoryStore.items.length === 0 ||
          (cloudVal.updatedAt && cloudVal.updatedAt > (memoryStore.updatedAt || ''))
        ) {
          memoryStore = {
            items: cloudVal.items,
            updatedAt: cloudVal.updatedAt || new Date().toISOString(),
          };
          writeLocalStore(memoryStore);
        }
      }
      loadedFromCloud = true;
    } catch {
      // keep local cache on error
    }
  }

  return memoryStore;
}

export async function saveNotificationsStore(store) {
  store.items = (Array.isArray(store.items) ? store.items : []).slice(0, 100);
  store.updatedAt = new Date().toISOString();
  memoryStore = store;
  writeLocalStore(store);
  await syncSettingToSupabase('notifications', store);
  return store;
}

export function normalizePriority(p) {
  const clean = String(p || '').trim().toLowerCase();
  if (clean === 'urgent' || clean === 'important') return clean;
  return 'normal';
}

export function isNotificationVisibleToUser(notif, { role, keyId }) {
  if (!notif) return false;
  if (notif.targetType === 'all' || !Array.isArray(notif.targetKeyIds) || notif.targetKeyIds.length === 0) {
    return true;
  }
  if (role === 'admin') return true;
  if (keyId && notif.targetKeyIds.includes(keyId)) return true;
  return false;
}
