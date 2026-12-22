import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getSupabaseClient, syncSettingToSupabase } from './supabaseStorage.js';
import { DEFAULT_ROLE_ID, sanitizeRoleId } from './roles.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ARCHIVE_INDEX_PATH = path.join(__dirname, 'video-archives.json');
const LOCAL_VIDEO_DIR = path.join(__dirname, 'video-files');

export const VIDEO_BUCKET_NAME = 'ems-videos';
export const VIDEO_CHUNK_SIZE = 8 * 1024 * 1024; // 8 MiB per part (safe for Render Free + Supabase Free 50MB limit)

export const VIDEO_BUCKET_SQL = `-- ============================================================
-- MỞ KHÓA KHO LƯU TRỮ VIDEO TRÊN SUPABASE STORAGE (1 LẦN DUY NHẤT)
-- Dán vào Supabase -> SQL Editor -> Run
-- ============================================================
insert into storage.buckets (id, name, public, file_size_limit)
values ('ems-videos', 'ems-videos', false, 52428800)
on conflict (id) do update set file_size_limit = 52428800;

drop policy if exists "allow_all_ems_videos_objects" on storage.objects;
create policy "allow_all_ems_videos_objects"
  on storage.objects for all to anon, authenticated, service_role
  using (bucket_id = 'ems-videos')
  with check (bucket_id = 'ems-videos');`;

let memoryIndex = null;
let loadedFromCloud = false;
let cachedBucketCheck = { checkedAt: 0, ready: false, error: null };

function defaultIndex() {
  return {
    items: [],
    retentionDays: 0, // 0 = keep forever, or 7 / 14 / 30 days
    updatedAt: new Date().toISOString(),
  };
}

function readLocalIndex() {
  try {
    if (!fs.existsSync(ARCHIVE_INDEX_PATH)) {
      const init = defaultIndex();
      writeLocalIndex(init);
      return init;
    }
    const parsed = JSON.parse(fs.readFileSync(ARCHIVE_INDEX_PATH, 'utf-8'));
    return {
      items: Array.isArray(parsed?.items) ? parsed.items : [],
      retentionDays: Math.max(0, Number(parsed?.retentionDays) || 0),
      updatedAt: parsed?.updatedAt || new Date().toISOString(),
    };
  } catch {
    return defaultIndex();
  }
}

function writeLocalIndex(data) {
  const dir = path.dirname(ARCHIVE_INDEX_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(ARCHIVE_INDEX_PATH, JSON.stringify(data, null, 2), 'utf-8');
}

export async function getVideoArchiveStore(forceCloud = false) {
  if (!memoryIndex) {
    memoryIndex = readLocalIndex();
  }

  const client = getSupabaseClient();
  if (client && (!loadedFromCloud || forceCloud)) {
    try {
      const { data, error } = await client
        .from('ems_settings')
        .select('value')
        .eq('key', 'video_archives')
        .maybeSingle();
      if (!error && data?.value && Array.isArray(data.value.items)) {
        const cloudVal = data.value;
        if (
          forceCloud ||
          memoryIndex.items.length === 0 ||
          (cloudVal.updatedAt && cloudVal.updatedAt > (memoryIndex.updatedAt || ''))
        ) {
          memoryIndex = {
            items: cloudVal.items,
            retentionDays: Math.max(0, Number(cloudVal.retentionDays) || 0),
            updatedAt: cloudVal.updatedAt || new Date().toISOString(),
          };
          writeLocalIndex(memoryIndex);
        }
        loadedFromCloud = true;
      } else if (!error) {
        loadedFromCloud = true;
      }
    } catch {
      // keep local cache on cloud failure
    }
  }

  return memoryIndex;
}

export async function saveVideoArchiveStore(store) {
  store.updatedAt = new Date().toISOString();
  memoryIndex = store;
  writeLocalIndex(store);
  await syncSettingToSupabase('video_archives', store);
  return store;
}

export async function checkVideoBucketStatus(force = false) {
  const client = getSupabaseClient();
  if (!client) {
    return {
      configured: false,
      ready: false,
      needsBucketSql: false,
      error: 'Chưa kết nối Supabase Cloud (video sẽ lưu tạm trên máy chủ).',
      bucketSql: VIDEO_BUCKET_SQL,
    };
  }

  const now = Date.now();
  if (!force && now - cachedBucketCheck.checkedAt < 60000) {
    return {
      configured: true,
      ready: cachedBucketCheck.ready,
      needsBucketSql: !cachedBucketCheck.ready,
      error: cachedBucketCheck.error,
      bucketSql: VIDEO_BUCKET_SQL,
    };
  }

  try {
    // Test write/delete permission with a tiny probe file so we know Storage RLS really works!
    const probePath = `_health/probe-${Date.now()}.txt`;
    const upRes = await client.storage
      .from(VIDEO_BUCKET_NAME)
      .upload(probePath, Buffer.from('ok'), {
        contentType: 'text/plain',
        upsert: true,
      });

    if (!upRes.error) {
      await client.storage.from(VIDEO_BUCKET_NAME).remove([probePath]).catch(() => {});
      cachedBucketCheck = { checkedAt: now, ready: true, error: null };
      return {
        configured: true,
        ready: true,
        needsBucketSql: false,
        error: null,
        bucketSql: VIDEO_BUCKET_SQL,
      };
    }

    // If bucket doesn't exist yet, attempt auto-creation (succeeds if service_role key is configured)
    const errMsg = String(upRes.error.message || '');
    if (errMsg.toLowerCase().includes('not found') || errMsg.toLowerCase().includes('bucket')) {
      const createRes = await client.storage.createBucket(VIDEO_BUCKET_NAME, {
        public: false,
        fileSizeLimit: 52428800,
      });
      if (!createRes.error) {
        const retryUp = await client.storage
          .from(VIDEO_BUCKET_NAME)
          .upload(probePath, Buffer.from('ok'), { contentType: 'text/plain', upsert: true });
        if (!retryUp.error) {
          await client.storage.from(VIDEO_BUCKET_NAME).remove([probePath]).catch(() => {});
          cachedBucketCheck = { checkedAt: now, ready: true, error: null };
          return {
            configured: true,
            ready: true,
            needsBucketSql: false,
            error: null,
            bucketSql: VIDEO_BUCKET_SQL,
          };
        }
      }
    }

    const friendly =
      'Chưa bật kho lưu trữ video "ems-videos" trên Supabase Storage. Bấm "Sao chép mã SQL mở Kho Video" rồi chạy 1 lần trong Supabase → SQL Editor để lưu video vĩnh viễn trên đám mây!';
    cachedBucketCheck = { checkedAt: now, ready: false, error: friendly };
    return {
      configured: true,
      ready: false,
      needsBucketSql: true,
      error: friendly,
      bucketSql: VIDEO_BUCKET_SQL,
    };
  } catch (err) {
    const friendly = err instanceof Error ? err.message : 'Không kiểm tra được Supabase Storage.';
    cachedBucketCheck = { checkedAt: now, ready: false, error: friendly };
    return {
      configured: true,
      ready: false,
      needsBucketSql: true,
      error: friendly,
      bucketSql: VIDEO_BUCKET_SQL,
    };
  }
}

// Active chunked archive upload sessions
const activeArchiveSessions = new Map();
const SESSION_TTL_MS = 30 * 60 * 1000;

function cleanupExpiredSessions() {
  const now = Date.now();
  for (const [sid, s] of activeArchiveSessions.entries()) {
    if (now - s.createdAt > SESSION_TTL_MS) {
      activeArchiveSessions.delete(sid);
    }
  }
}

export async function startVideoArchiveSession({
  videoId,
  roleId = DEFAULT_ROLE_ID,
  roleName = 'Mặc định (Chính)',
  roleColor = 'blue',
  fileName = 'ems-video.mp4',
  mimeType = 'video/mp4',
  fileSize = 0,
  recordDate = '',
  uploadedBy = 'Người dùng',
  uploadedByKeyId = null,
  scanSummary = '',
  staffCount = 0,
}) {
  cleanupExpiredSessions();
  const safeRoleId = sanitizeRoleId(roleId);
  const sizeNum = Math.max(0, Number(fileSize) || 0);
  if (sizeNum <= 0) {
    throw new Error('Dung lượng video không hợp lệ.');
  }
  const MAX_ARCHIVE_BYTES = 500 * 1024 * 1024; // 500 MB max per archived video
  if (sizeNum > MAX_ARCHIVE_BYTES) {
    throw new Error('Video vượt quá giới hạn lưu trữ 500 MB.');
  }

  const bucketStatus = await checkVideoBucketStatus(false);
  const storageType = bucketStatus.ready ? 'supabase' : 'local';

  const session = {
    id: videoId,
    roleId: safeRoleId,
    roleName: String(roleName || 'Mặc định (Chính)'),
    roleColor: String(roleColor || 'blue'),
    fileName: String(fileName || 'ems-video.mp4').slice(0, 180),
    mimeType: String(mimeType || 'video/mp4').slice(0, 80),
    fileSize: sizeNum,
    recordDate: String(recordDate || ''),
    uploadedBy: String(uploadedBy || 'Người dùng').slice(0, 80),
    uploadedByKeyId: uploadedByKeyId || null,
    scanSummary: String(scanSummary || '').slice(0, 300),
    staffCount: Number(staffCount) || 0,
    storageType,
    parts: [],
    createdAt: Date.now(),
  };

  activeArchiveSessions.set(videoId, session);
  return {
    videoId,
    chunkSize: VIDEO_CHUNK_SIZE,
    storageType,
  };
}

function getLocalPartPath(roleId, videoId, partIndex) {
  const safeRole = sanitizeRoleId(roleId);
  const safeVid = String(videoId).replace(/[^a-zA-Z0-9_-]/g, '');
  const padded = String(partIndex).padStart(4, '0');
  return path.join(LOCAL_VIDEO_DIR, safeRole, safeVid, `part-${padded}.bin`);
}

function getCloudPartPath(roleId, videoId, partIndex) {
  const safeRole = sanitizeRoleId(roleId);
  const safeVid = String(videoId).replace(/[^a-zA-Z0-9_-]/g, '');
  const padded = String(partIndex).padStart(4, '0');
  return `${safeRole}/${safeVid}/part-${padded}.bin`;
}

export async function appendVideoArchiveChunk({ videoId, partIndex, buffer }) {
  const session = activeArchiveSessions.get(String(videoId || ''));
  if (!session) {
    const err = new Error('Phiên lưu trữ video đã hết hạn hoặc không tồn tại.');
    err.status = 410;
    throw err;
  }

  const idx = Math.max(0, Number(partIndex) || 0);
  const partSize = buffer.length;

  if (session.storageType === 'supabase') {
    const client = getSupabaseClient();
    const cloudPath = getCloudPartPath(session.roleId, session.id, idx);
    if (client) {
      const upRes = await client.storage.from(VIDEO_BUCKET_NAME).upload(cloudPath, buffer, {
        contentType: 'application/octet-stream',
        upsert: true,
      });
      if (!upRes.error) {
        session.parts[idx] = { index: idx, path: cloudPath, size: partSize };
        return { ok: true, partIndex: idx, storageType: 'supabase' };
      }
      // If cloud fails on chunk 0, fall back cleanly to local disk
      if (idx === 0) {
        session.storageType = 'local';
        cachedBucketCheck = { checkedAt: Date.now(), ready: false, error: upRes.error.message };
      } else {
        throw new Error(`Lỗi lưu gói video lên Supabase Cloud: ${upRes.error.message}`);
      }
    } else {
      session.storageType = 'local';
    }
  }

  // Local disk storage fallback
  const localPath = getLocalPartPath(session.roleId, session.id, idx);
  const dir = path.dirname(localPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(localPath, buffer);
  session.parts[idx] = { index: idx, path: localPath, size: partSize };
  return { ok: true, partIndex: idx, storageType: 'local' };
}

export async function finalizeVideoArchiveSession({
  videoId,
  scanSummary = '',
  staffCount = 0,
  recordDate = '',
}) {
  const session = activeArchiveSessions.get(String(videoId || ''));
  if (!session) {
    const err = new Error('Phiên lưu trữ video đã hết hạn.');
    err.status = 410;
    throw err;
  }
  activeArchiveSessions.delete(String(videoId));

  const orderedParts = session.parts.filter(Boolean).sort((a, b) => a.index - b.index);
  const storedSize = orderedParts.reduce((sum, p) => sum + (Number(p.size) || 0), 0);
  if (orderedParts.length === 0 || storedSize === 0) {
    throw new Error('Không nhận được dữ liệu video để lưu trữ.');
  }

  const record = {
    id: session.id,
    roleId: session.roleId,
    roleName: session.roleName,
    roleColor: session.roleColor,
    fileName: session.fileName,
    mimeType: session.mimeType,
    fileSize: storedSize,
    recordDate: recordDate || session.recordDate,
    uploadedBy: session.uploadedBy,
    uploadedByKeyId: session.uploadedByKeyId,
    uploadedAt: new Date().toISOString(),
    scanSummary: String(scanSummary || session.scanSummary || '').slice(0, 300),
    staffCount: Number(staffCount) || session.staffCount || 0,
    storageType: session.storageType,
    parts: orderedParts,
  };

  const store = await getVideoArchiveStore();
  store.items = [record, ...store.items.filter((x) => x.id !== record.id)].slice(0, 200);
  await saveVideoArchiveStore(store);

  // Auto-prune expired videos cleanly in background if retentionDays is enabled
  if (Number(store.retentionDays) > 0) {
    pruneExpiredVideos(store.retentionDays).catch(() => {});
  }

  return record;
}

export async function pruneExpiredVideos(overrideDays = null) {
  const store = await getVideoArchiveStore();
  const days = overrideDays !== null ? Math.max(0, Number(overrideDays) || 0) : Number(store.retentionDays) || 0;
  if (days <= 0) return { removedCount: 0, freedBytes: 0 };

  const cutoffMs = Date.now() - days * 24 * 60 * 60 * 1000;
  const expired = (store.items || []).filter((item) => {
    const t = new Date(item.uploadedAt || 0).getTime();
    return !Number.isNaN(t) && t > 0 && t < cutoffMs;
  });
  if (expired.length === 0) return { removedCount: 0, freedBytes: 0 };

  let freedBytes = 0;
  for (const item of expired) {
    freedBytes += Number(item.fileSize) || 0;
    await deleteVideoArchiveById(item.id).catch(() => {});
  }
  return { removedCount: expired.length, freedBytes };
}

export async function readVideoPartBuffer(videoRecord, part) {
  if (videoRecord.storageType === 'supabase') {
    const client = getSupabaseClient();
    if (!client) {
      throw new Error('Supabase Cloud chưa được kết nối để phát video này.');
    }
    const { data, error } = await client.storage.from(VIDEO_BUCKET_NAME).download(part.path);
    if (error || !data) {
      throw new Error(`Không tải được dữ liệu video từ Cloud: ${error?.message || 'Thiếu tệp'}`);
    }
    const arrayBuf = await data.arrayBuffer();
    return Buffer.from(arrayBuf);
  }

  if (!fs.existsSync(part.path)) {
    throw new Error('Tệp video lưu tạm trên máy chủ không còn tồn tại (máy chủ vừa khởi động lại).');
  }
  return fs.readFileSync(part.path);
}

export async function deleteVideoArchiveById(videoId) {
  const store = await getVideoArchiveStore();
  const target = store.items.find((x) => x.id === videoId);
  if (!target) return false;

  const parts = Array.isArray(target.parts) ? target.parts : [];
  if (target.storageType === 'supabase') {
    const client = getSupabaseClient();
    if (client && parts.length > 0) {
      await client.storage
        .from(VIDEO_BUCKET_NAME)
        .remove(parts.map((p) => p.path))
        .catch(() => {});
    }
  } else {
    for (const p of parts) {
      try {
        if (p?.path && fs.existsSync(p.path)) fs.unlinkSync(p.path);
      } catch {
        // ignore
      }
    }
    // Remove empty parent video folder
    const dir = parts[0]?.path ? path.dirname(parts[0].path) : '';
    try {
      if (dir && fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }

  store.items = store.items.filter((x) => x.id !== videoId);
  await saveVideoArchiveStore(store);
  return true;
}

export async function reassignDeletedRoleVideosToDefault(deletedRoleId) {
  const store = await getVideoArchiveStore();
  let changed = false;
  for (const item of store.items) {
    if (item.roleId === deletedRoleId) {
      item.roleId = DEFAULT_ROLE_ID;
      item.roleName = 'Mặc định (Chính)';
      item.roleColor = 'blue';
      changed = true;
    }
  }
  if (changed) {
    await saveVideoArchiveStore(store);
  }
}
