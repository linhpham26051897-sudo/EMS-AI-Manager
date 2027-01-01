import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getSupabaseClient, syncSettingToSupabase } from './supabaseStorage.js';
import { sanitizeDiscordChannelId } from './discordBotConfig.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROLES_PATH = path.join(__dirname, 'roles.json');

export const DEFAULT_ROLE_ID = 'default';
export const ROLE_COLORS = ['blue', 'emerald', 'violet', 'amber', 'rose', 'cyan'];

let memoryStore = null;
let loadedFromCloud = false;
let lastCloudFetchAt = 0;
const CLOUD_SYNC_TTL_MS = 15 * 1000;

export function sanitizeRoleColor(color) {
  const clean = String(color || '').trim().toLowerCase();
  return ROLE_COLORS.includes(clean) ? clean : 'blue';
}

export function sanitizeDiscordWebhookUrl(url) {
  const clean = String(url || '').trim();
  if (!clean) return '';
  if (/^https:\/\/(discord\.com|discordapp\.com|canary\.discord\.com|ptb\.discord\.com)\/api\/webhooks\/.+/i.test(clean)) {
    return clean.slice(0, 300);
  }
  return '';
}

export function toPublicRole(role) {
  if (!role) return null;
  return {
    id: role.id,
    name: role.name,
    description: role.description || '',
    color: sanitizeRoleColor(role.color),
    isDefault: Boolean(role.isDefault),
    hasDiscordWebhook: Boolean(role.discordWebhookUrl),
    hasDiscordTimeWebhook: Boolean(role.discordTimeWebhookUrl),
    hasDiscordPointsWebhook: Boolean(role.discordPointsWebhookUrl),
    discordDutyChannelId: sanitizeDiscordChannelId(role.discordDutyChannelId),
    hasDiscordDutyChannel: Boolean(sanitizeDiscordChannelId(role.discordDutyChannelId)),
    discordScanInputChannelId: sanitizeDiscordChannelId(role.discordScanInputChannelId),
    hasDiscordScanInputChannel: Boolean(sanitizeDiscordChannelId(role.discordScanInputChannelId)),
    discordScanResultChannelId: sanitizeDiscordChannelId(role.discordScanResultChannelId),
    hasDiscordScanResultChannel: Boolean(sanitizeDiscordChannelId(role.discordScanResultChannelId)),
    discordRankChannelId: sanitizeDiscordChannelId(role.discordRankChannelId),
    hasDiscordRankChannel: Boolean(sanitizeDiscordChannelId(role.discordRankChannelId)),
    discordPointsChannelId: sanitizeDiscordChannelId(role.discordPointsChannelId),
    hasDiscordPointsChannel: Boolean(sanitizeDiscordChannelId(role.discordPointsChannelId)),
    createdAt: role.createdAt || '',
  };
}

export function sanitizeRoleId(roleId) {
  const clean = String(roleId || '').trim();
  if (!clean || clean === DEFAULT_ROLE_ID) return DEFAULT_ROLE_ID;
  const safe = clean.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  return safe || DEFAULT_ROLE_ID;
}

function createDefaultRole() {
  return {
    id: DEFAULT_ROLE_ID,
    name: 'Mặc định (Chính)',
    description: 'Nhóm dữ liệu chính hiện có của hệ thống',
    color: 'blue',
    discordWebhookUrl: '',
    discordTimeWebhookUrl: '',
    discordPointsWebhookUrl: '',
    discordDutyChannelId: '',
    discordScanInputChannelId: '',
    discordScanResultChannelId: '',
    discordRankChannelId: '',
    discordPointsChannelId: '',
    isDefault: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function ensureDefaultRole(rolesList) {
  const list = Array.isArray(rolesList) ? rolesList.filter((r) => r && r.id) : [];
  const hasDefault = list.some((r) => r.id === DEFAULT_ROLE_ID);
  const normalized = list.map((r) => ({
    id: sanitizeRoleId(r.id),
    name: String(r.name || 'Role').trim().slice(0, 60) || 'Role',
    description: String(r.description || '').trim().slice(0, 200),
    color: sanitizeRoleColor(r.color),
    discordWebhookUrl: sanitizeDiscordWebhookUrl(r.discordWebhookUrl),
    discordTimeWebhookUrl: sanitizeDiscordWebhookUrl(r.discordTimeWebhookUrl),
    discordPointsWebhookUrl: sanitizeDiscordWebhookUrl(r.discordPointsWebhookUrl),
    discordDutyChannelId: sanitizeDiscordChannelId(r.discordDutyChannelId),
    discordScanInputChannelId: sanitizeDiscordChannelId(r.discordScanInputChannelId),
    discordScanResultChannelId: sanitizeDiscordChannelId(r.discordScanResultChannelId),
    discordRankChannelId: sanitizeDiscordChannelId(r.discordRankChannelId),
    discordPointsChannelId: sanitizeDiscordChannelId(r.discordPointsChannelId),
    isDefault: r.id === DEFAULT_ROLE_ID,
    createdAt: r.createdAt || new Date().toISOString(),
  }));
  if (!hasDefault) {
    normalized.unshift(createDefaultRole());
  }
  // Keep default role pinned first
  normalized.sort((a, b) => (a.id === DEFAULT_ROLE_ID ? -1 : b.id === DEFAULT_ROLE_ID ? 1 : 0));
  return normalized;
}

function defaultStore() {
  return {
    roles: [createDefaultRole()],
    updatedAt: new Date().toISOString(),
  };
}

function readLocalStore() {
  try {
    if (!fs.existsSync(ROLES_PATH)) {
      const init = defaultStore();
      writeLocalStore(init);
      return init;
    }
    const parsed = JSON.parse(fs.readFileSync(ROLES_PATH, 'utf-8'));
    return {
      roles: ensureDefaultRole(parsed?.roles),
      updatedAt: parsed?.updatedAt || new Date().toISOString(),
    };
  } catch {
    return defaultStore();
  }
}

function writeLocalStore(data) {
  const dir = path.dirname(ROLES_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(ROLES_PATH, JSON.stringify(data, null, 2), 'utf-8');
}

export async function getRolesStore(forceCloud = false) {
  if (!memoryStore) {
    memoryStore = readLocalStore();
  }

  const client = getSupabaseClient();
  const isStale = Date.now() - lastCloudFetchAt > CLOUD_SYNC_TTL_MS;
  if (client && (!loadedFromCloud || forceCloud || isStale)) {
    try {
      const { data, error } = await client
        .from('ems_settings')
        .select('value')
        .eq('key', 'workspace_roles')
        .maybeSingle();
      lastCloudFetchAt = Date.now();
      if (!error && data?.value && Array.isArray(data.value.roles)) {
        const cloudVal = data.value;
        if (
          forceCloud ||
          !loadedFromCloud ||
          (cloudVal.updatedAt && cloudVal.updatedAt !== (memoryStore.updatedAt || ''))
        ) {
          memoryStore = {
            roles: ensureDefaultRole(cloudVal.roles),
            updatedAt: cloudVal.updatedAt || new Date().toISOString(),
          };
          writeLocalStore(memoryStore);
        }
        loadedFromCloud = true;
      } else if (!error) {
        loadedFromCloud = true;
      }
    } catch {
      // Keep local cache on cloud error
    }
  }

  return memoryStore;
}

export async function saveRolesStore(store) {
  const normalized = {
    roles: ensureDefaultRole(store.roles),
    updatedAt: new Date().toISOString(),
  };
  memoryStore = normalized;
  writeLocalStore(normalized);
  await syncSettingToSupabase('workspace_roles', normalized);
  return normalized;
}

export function normalizeWorkspaceRoleId(roleId, store) {
  const clean = sanitizeRoleId(roleId);
  if (clean === DEFAULT_ROLE_ID) return DEFAULT_ROLE_ID;
  const exists = Array.isArray(store?.roles) && store.roles.some((r) => r.id === clean);
  return exists ? clean : DEFAULT_ROLE_ID;
}

export function findRoleById(roleId, store) {
  const validId = normalizeWorkspaceRoleId(roleId, store);
  const found = (store?.roles || []).find((r) => r.id === validId);
  return found || createDefaultRole();
}
