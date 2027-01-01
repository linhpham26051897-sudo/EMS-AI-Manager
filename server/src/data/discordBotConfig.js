import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getSupabaseClient, syncSettingToSupabase } from './supabaseStorage.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BOT_CONFIG_PATH = path.join(__dirname, 'discord-bot-config.json');
const CLOUD_KEY = 'discord_bot_config';

let memoryConfig = null;
let loadedFromCloud = false;
let lastCloudFetchAt = 0;
const CLOUD_SYNC_TTL_MS = 15 * 1000;

export function sanitizeDiscordChannelId(raw) {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  // Accept raw numeric Snowflake ID or Discord <#123456789012345678> mention or channel URL
  const urlMatch = clean.match(/discord(?:app)?\.com\/channels\/\d+\/(\d{16,22})/i);
  if (urlMatch) return urlMatch[1];
  const mentionMatch = clean.match(/^<#(\d{16,22})>$/);
  if (mentionMatch) return mentionMatch[1];
  if (/^\d{16,22}$/.test(clean)) return clean;
  return '';
}

export function sanitizeSnowflakeList(rawList) {
  const arr = Array.isArray(rawList)
    ? rawList
    : String(rawList || '')
        .split(/[\r\n,;\s]+/)
        .map((x) => x.trim())
        .filter(Boolean);
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    const m = String(item).match(/(\d{16,22})/);
    if (!m) continue;
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    out.push(m[1]);
  }
  return out;
}

export function maskSecret(secret) {
  const s = String(secret || '').trim();
  if (!s) return '';
  if (s.length <= 10) return '••••••••';
  return `${s.slice(0, 6)}••••••${s.slice(-4)}`;
}

function defaultConfig() {
  return {
    enabled: false,
    botToken: String(process.env.DISCORD_BOT_TOKEN || '').trim(),
    geminiApiKey: '',
    mode: 'free_chat', // 'free_chat' | 'prefix_only'
    managerDiscordIds: [],
    updatedAt: '',
  };
}

function normalizeConfig(raw) {
  const base = defaultConfig();
  const src = raw && typeof raw === 'object' ? raw : {};
  const mode = src.mode === 'prefix_only' ? 'prefix_only' : 'free_chat';
  return {
    enabled: Boolean(src.enabled),
    botToken: String(src.botToken || '').trim() || base.botToken,
    geminiApiKey: String(src.geminiApiKey || '').trim(),
    mode,
    managerDiscordIds: sanitizeSnowflakeList(src.managerDiscordIds),
    updatedAt: String(src.updatedAt || ''),
  };
}

function readLocalConfig() {
  try {
    if (!fs.existsSync(BOT_CONFIG_PATH)) {
      return defaultConfig();
    }
    const parsed = JSON.parse(fs.readFileSync(BOT_CONFIG_PATH, 'utf-8'));
    return normalizeConfig(parsed);
  } catch {
    return defaultConfig();
  }
}

function writeLocalConfig(cfg) {
  const dir = path.dirname(BOT_CONFIG_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(BOT_CONFIG_PATH, JSON.stringify(cfg, null, 2), 'utf-8');
}

export async function getDiscordBotConfig(forceCloud = false) {
  if (!memoryConfig) {
    memoryConfig = readLocalConfig();
  }

  const client = getSupabaseClient();
  const isStale = Date.now() - lastCloudFetchAt > CLOUD_SYNC_TTL_MS;
  if (client && (!loadedFromCloud || forceCloud || isStale)) {
    try {
      const { data, error } = await client
        .from('ems_settings')
        .select('value')
        .eq('key', CLOUD_KEY)
        .maybeSingle();
      lastCloudFetchAt = Date.now();
      if (!error && data?.value && typeof data.value === 'object') {
        const cloudVal = normalizeConfig(data.value);
        if (
          forceCloud ||
          !loadedFromCloud ||
          !memoryConfig.botToken ||
          (cloudVal.updatedAt && cloudVal.updatedAt !== (memoryConfig.updatedAt || ''))
        ) {
          memoryConfig = cloudVal;
          writeLocalConfig(memoryConfig);
        }
        loadedFromCloud = true;
      } else if (!error) {
        loadedFromCloud = true;
      }
    } catch {
      // Keep local cache
    }
  }

  return memoryConfig;
}

export async function saveDiscordBotConfig(patch = {}) {
  const current = await getDiscordBotConfig(false);
  const next = normalizeConfig({
    ...current,
    ...patch,
    // Preserve existing token if caller didn't send a new one (unless explicit clearToken)
    botToken:
      patch.clearToken === true
        ? ''
        : patch.botToken !== undefined
          ? String(patch.botToken || '').trim()
          : current.botToken,
    geminiApiKey:
      patch.clearGeminiApiKey === true
        ? ''
        : patch.geminiApiKey !== undefined
          ? String(patch.geminiApiKey || '').trim()
          : current.geminiApiKey,
    updatedAt: new Date().toISOString(),
  });

  memoryConfig = next;
  writeLocalConfig(next);
  await syncSettingToSupabase(CLOUD_KEY, next);
  return next;
}

export function toPublicDiscordBotConfig(cfg) {
  const c = normalizeConfig(cfg);
  return {
    enabled: c.enabled,
    hasToken: Boolean(c.botToken),
    tokenMasked: maskSecret(c.botToken),
    hasBotGeminiKey: Boolean(c.geminiApiKey),
    botGeminiKeyMasked: maskSecret(c.geminiApiKey),
    hasEnvGeminiKey: Boolean(String(process.env.GEMINI_API_KEY || '').trim()),
    mode: c.mode,
    managerDiscordIds: c.managerDiscordIds,
    updatedAt: c.updatedAt,
  };
}
