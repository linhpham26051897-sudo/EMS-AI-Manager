import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLOUD_CONFIG_PATH = path.join(__dirname, 'cloud-config.json');
const SCHEMA_SQL_PATH = path.resolve(__dirname, '../../supabase-schema.sql');

let cachedClient = null;
let cachedSignature = '';
let lastCloudError = null;
let lastCloudVerifiedOk = false;

export function getSchemaSql() {
  try {
    return fs.readFileSync(SCHEMA_SQL_PATH, 'utf-8');
  } catch {
    return '';
  }
}

export function normalizeSupabaseUrl(urlInput) {
  const raw = String(urlInput || '').trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    // Supabase JS SDK appends /rest/v1/ automatically — always strip any trailing path like /rest/v1/
    return parsed.origin;
  } catch {
    return raw.replace(/\/rest\/v1\/?.*$/i, '').replace(/\/+$/, '');
  }
}

export function readCloudCredentials() {
  const envUrl = normalizeSupabaseUrl(process.env.SUPABASE_URL || '');
  const envKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ''
  ).trim();

  if (envUrl && envKey) {
    return { url: envUrl, key: envKey, source: 'env' };
  }

  try {
    if (fs.existsSync(CLOUD_CONFIG_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(CLOUD_CONFIG_PATH, 'utf-8'));
      const url = normalizeSupabaseUrl(parsed?.url || '');
      const key = String(parsed?.key || '').trim();
      if (url && key) {
        return { url, key, source: 'ui' };
      }
    }
  } catch {
    // ignore corrupted config
  }

  return { url: '', key: '', source: 'none' };
}

export function getSupabaseClient() {
  const { url, key } = readCloudCredentials();
  if (!url || !key) {
    cachedClient = null;
    cachedSignature = '';
    return null;
  }
  const sig = `${url}|${key}`;
  if (cachedClient && cachedSignature === sig) {
    return cachedClient;
  }
  cachedClient = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  cachedSignature = sig;
  return cachedClient;
}

export function maskUrl(url) {
  if (!url) return '';
  try {
    const u = new URL(url);
    return u.origin;
  } catch {
    return url;
  }
}

export function getCloudStatus() {
  const creds = readCloudCredentials();
  const configured = Boolean(creds.url && creds.key);
  return {
    provider: configured ? 'supabase' : 'local',
    configured,
    connected: configured && lastCloudVerifiedOk && !lastCloudError,
    url: maskUrl(creds.url),
    source: creds.source,
    lastError: lastCloudError,
  };
}

export async function testSupabaseConnection(urlInput, keyInput) {
  const url = normalizeSupabaseUrl(urlInput);
  const key = String(keyInput || '').trim();
  if (!url || !key) {
    return { ok: false, error: 'Vui lòng nhập đầy đủ Supabase Project URL và API Key.' };
  }
  if (!/^https?:\/\/.+/.test(url)) {
    return { ok: false, error: 'Supabase Project URL không hợp lệ (phải bắt đầu bằng https://...).' };
  }

  try {
    const client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // Use normal GET select (NOT head: true) so PostgREST returns full detailed JSON errors!
    const checks = await Promise.all([
      client.from('ems_daily_records').select('date').limit(1),
      client.from('ems_scan_history').select('id').limit(1),
      client.from('ems_settings').select('key').limit(1),
    ]);

    for (const res of checks) {
      if (res.error) {
        const msg = String(res.error.message || '');
        const code = String(res.error.code || '');
        const details = String(res.error.details || res.error.hint || '');
        const status = res.status || '';

        if (
          msg.includes('does not exist') ||
          msg.includes('Could not find the table') ||
          code === '42P01' ||
          code === 'PGRST205' ||
          status === 404
        ) {
          return {
            ok: false,
            needsSchema: true,
            error:
              'Đã kết nối tới Supabase nhưng CHƯA tạo 3 bảng dữ liệu! Hãy bấm "Sao chép mã SQL tạo bảng", dán vào Supabase → SQL Editor rồi bấm Run, sau đó bấm Kết nối lại.',
          };
        }
        if (msg.toLowerCase().includes('invalid api key') || status === 401) {
          return {
            ok: false,
            error:
              'API Key Supabase không hợp lệ (401). Hãy vào Supabase → Project Settings → API Keys, copy đúng Publishable key (sb_publishable_...) hoặc anon public key (eyJhbG...) nhé!',
          };
        }
        if (code === '42501' || msg.toLowerCase().includes('permission denied') || status === 403) {
          return {
            ok: false,
            needsSchema: true,
            error:
              'Bảng trên Supabase chưa cấp quyền đọc/ghi (403). Hãy bấm "Sao chép mã SQL tạo bảng" (bản mới đã có lệnh GRANT quyền) rồi dán chạy lại trong SQL Editor → Run!',
          };
        }
        return {
          ok: false,
          error: `Lỗi Supabase (${status || code || 'ERROR'}): ${msg || details || JSON.stringify(res.error)}`,
        };
      }
    }

    lastCloudError = null;
    lastCloudVerifiedOk = true;
    return {
      ok: true,
      daysCount: checks[0].data?.length ?? 0,
      historyCount: checks[1].data?.length ?? 0,
    };
  } catch (err) {
    return {
      ok: false,
      error: `Không thể kết nối tới Supabase: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export async function saveCloudCredentials({ url, key }) {
  const cleanUrl = normalizeSupabaseUrl(url);
  const cleanKey = String(key || '').trim();

  const check = await testSupabaseConnection(cleanUrl, cleanKey);
  if (!check.ok) {
    return check;
  }

  fs.writeFileSync(
    CLOUD_CONFIG_PATH,
    JSON.stringify({ url: cleanUrl, key: cleanKey, savedAt: new Date().toISOString() }, null, 2),
    'utf-8'
  );
  cachedClient = null;
  cachedSignature = '';
  lastCloudError = null;
  lastCloudVerifiedOk = true;
  return { ok: true, ...check };
}

export function disconnectCloudCredentials() {
  if (fs.existsSync(CLOUD_CONFIG_PATH)) {
    fs.unlinkSync(CLOUD_CONFIG_PATH);
  }
  cachedClient = null;
  cachedSignature = '';
  lastCloudError = null;
  lastCloudVerifiedOk = false;
}

export async function loadDbFromSupabase() {
  const client = getSupabaseClient();
  if (!client) return null;

  try {
    const [daysRes, historyRes, settingsRes] = await Promise.all([
      client.from('ems_daily_records').select('*').order('date', { ascending: false }),
      client
        .from('ems_scan_history')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100),
      client.from('ems_settings').select('*'),
    ]);

    const firstErr = daysRes.error || historyRes.error || settingsRes.error;
    if (firstErr) {
      throw new Error(firstErr.message || firstErr.code);
    }

    const days = {};
    for (const row of daysRes.data || []) {
      days[row.date] = {
        date: row.date,
        overview: row.overview || { caCuu: 0, caBang: 0, vienPhi: 0, gioTruc: 0 },
        staff: Array.isArray(row.staff) ? row.staff : [],
        updatedAt: row.updated_at || new Date().toISOString(),
      };
    }

    const scanHistory = (historyRes.data || []).map((row) => ({
      id: row.id,
      recordDate: row.record_date,
      createdAt: row.created_at,
      mediaType: row.media_type || 'image',
      fileName: row.file_name || '',
      saveMode: row.save_mode || 'replace',
      modelUsed: row.model_used || '',
      summary: row.summary || '',
      detailedDescription: row.detailed_description || '',
      detectedItems: Array.isArray(row.detected_items) ? row.detected_items : [],
      overview: row.overview || undefined,
      staffSnapshot: Array.isArray(row.staff_snapshot) ? row.staff_snapshot : [],
      extractedCount: Number(row.extracted_count) || 0,
    }));

    const settingsMap = new Map((settingsRes.data || []).map((r) => [r.key, r.value]));
    const organization = settingsMap.get('organization') || {
      agency: 'Hệ thống AI',
      department: 'Quản lý ngành • EMS',
      lastUpdated: new Date().toISOString(),
    };
    const excelFilter = settingsMap.get('excel_filter') || {
      enabled: false,
      fileName: '',
      columnName: '',
      names: [],
    };
    const roleMeta = settingsMap.get('role_meta_default') || {};
    const kpiTargets = roleMeta.kpiTargets || {
      dailyCases: 50,
      weeklyCases: 300,
      dailyPoints: 100,
      weeklyPoints: 600,
    };
    const leaveRecords =
      roleMeta.leaveRecords && typeof roleMeta.leaveRecords === 'object'
        ? roleMeta.leaveRecords
        : {};
    const staffNotes =
      roleMeta.staffNotes && typeof roleMeta.staffNotes === 'object' ? roleMeta.staffNotes : {};

    lastCloudError = null;
    lastCloudVerifiedOk = true;

    return {
      organization,
      excelFilter,
      kpiTargets,
      leaveRecords,
      staffNotes,
      days,
      scanHistory,
    };
  } catch (err) {
    lastCloudError = err instanceof Error ? err.message : String(err);
    lastCloudVerifiedOk = false;
    console.error('Lỗi đọc từ Supabase (chuyển tạm sang bản cục bộ):', lastCloudError);
    return null;
  }
}

export async function syncDayToSupabase(dayBucket) {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await client.from('ems_daily_records').upsert(
      {
        date: dayBucket.date,
        overview: dayBucket.overview,
        staff: dayBucket.staff,
        updated_at: dayBucket.updatedAt || new Date().toISOString(),
      },
      { onConflict: 'date' }
    );
    if (error) throw new Error(error.message);
    lastCloudError = null;
    lastCloudVerifiedOk = true;
  } catch (err) {
    lastCloudError = err instanceof Error ? err.message : String(err);
    console.error('Lỗi ghi ems_daily_records lên Supabase:', lastCloudError);
  }
}

export async function deleteDayFromSupabase(dateKey) {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await client.from('ems_daily_records').delete().eq('date', dateKey);
    if (error) throw new Error(error.message);
    lastCloudError = null;
    lastCloudVerifiedOk = true;
  } catch (err) {
    lastCloudError = err instanceof Error ? err.message : String(err);
    console.error('Lỗi xóa ngày trên Supabase:', lastCloudError);
  }
}

export async function insertScanToSupabase(scanEntry) {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await client.from('ems_scan_history').upsert(
      {
        id: scanEntry.id,
        record_date: scanEntry.recordDate,
        created_at: scanEntry.createdAt || new Date().toISOString(),
        media_type: scanEntry.mediaType || 'image',
        file_name: scanEntry.fileName || '',
        save_mode: scanEntry.saveMode || 'replace',
        model_used: scanEntry.modelUsed || '',
        summary: scanEntry.summary || '',
        detailed_description: scanEntry.detailedDescription || '',
        detected_items: scanEntry.detectedItems || [],
        overview: scanEntry.overview || null,
        staff_snapshot: scanEntry.staffSnapshot || [],
        extracted_count: Number(scanEntry.extractedCount) || 0,
      },
      { onConflict: 'id' }
    );
    if (error) throw new Error(error.message);
    lastCloudError = null;
    lastCloudVerifiedOk = true;
  } catch (err) {
    lastCloudError = err instanceof Error ? err.message : String(err);
    console.error('Lỗi ghi lịch sử lên Supabase:', lastCloudError);
  }
}

export async function deleteScanFromSupabase(scanId) {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await client.from('ems_scan_history').delete().eq('id', scanId);
    if (error) throw new Error(error.message);
    lastCloudError = null;
    lastCloudVerifiedOk = true;
  } catch (err) {
    lastCloudError = err instanceof Error ? err.message : String(err);
    console.error('Lỗi xóa lịch sử trên Supabase:', lastCloudError);
  }
}

export async function syncSettingToSupabase(key, value) {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await client.from('ems_settings').upsert(
      {
        key,
        value,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' }
    );
    if (error) throw new Error(error.message);
    lastCloudError = null;
    lastCloudVerifiedOk = true;
  } catch (err) {
    lastCloudError = err instanceof Error ? err.message : String(err);
    console.error(`Lỗi ghi setting ${key} lên Supabase:`, lastCloudError);
  }
}

export async function clearAllCloudRecords(keepExcelFilter) {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    await client.from('ems_daily_records').delete().neq('date', '__none__');
    await client.from('ems_scan_history').delete().neq('id', '__none__');
    if (keepExcelFilter) {
      await syncSettingToSupabase('excel_filter', keepExcelFilter);
    }
    lastCloudError = null;
    lastCloudVerifiedOk = true;
  } catch (err) {
    lastCloudError = err instanceof Error ? err.message : String(err);
    console.error('Lỗi xóa trắng dữ liệu trên Supabase:', lastCloudError);
  }
}

export async function pushFullLocalDbToSupabase(localDb) {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Chưa kết nối Supabase.');
  }

  const dayList = Object.values(localDb.days || {});
  if (dayList.length > 0) {
    const { error } = await client.from('ems_daily_records').upsert(
      dayList.map((d) => ({
        date: d.date,
        overview: d.overview,
        staff: d.staff,
        updated_at: d.updatedAt || new Date().toISOString(),
      })),
      { onConflict: 'date' }
    );
    if (error) throw new Error(error.message);
  }

  const scans = localDb.scanHistory || [];
  if (scans.length > 0) {
    const { error } = await client.from('ems_scan_history').upsert(
      scans.map((s) => ({
        id: s.id,
        record_date: s.recordDate,
        created_at: s.createdAt || new Date().toISOString(),
        media_type: s.mediaType || 'image',
        file_name: s.fileName || '',
        save_mode: s.saveMode || 'replace',
        model_used: s.modelUsed || '',
        summary: s.summary || '',
        detailed_description: s.detailedDescription || '',
        detected_items: s.detectedItems || [],
        overview: s.overview || null,
        staff_snapshot: s.staffSnapshot || [],
        extracted_count: Number(s.extractedCount) || 0,
      })),
      { onConflict: 'id' }
    );
    if (error) throw new Error(error.message);
  }

  if (localDb.excelFilter) {
    await syncSettingToSupabase('excel_filter', localDb.excelFilter);
  }
  if (localDb.organization) {
    await syncSettingToSupabase('organization', localDb.organization);
  }

  return {
    pushedDays: dayList.length,
    pushedScans: scans.length,
    pushedExcelNames: localDb.excelFilter?.names?.length ?? 0,
  };
}
