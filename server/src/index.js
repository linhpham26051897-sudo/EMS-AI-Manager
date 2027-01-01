import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import apiRoutes from './routes/api.js';
import { readDbAsync } from './data/store.js';
import { getAccessKeyStore } from './data/accessKeys.js';
import { loadAdminPasswordFromCloud } from './data/adminAuth.js';
import { getNotificationsStore } from './data/notifications.js';
import { getDutySchedulesStore } from './data/dutySchedules.js';
import {
  ensureDiscordDutyBotHealthy,
  pingExternalBotWorkerIfNeeded,
  startOrSyncDiscordDutyBot,
} from './services/discordDutyBot.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST || '0.0.0.0';

// Trust Render / reverse proxy headers so req.ip & HTTPS cookies work accurately
app.set('trust proxy', 1);

app.use(cors());
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));

app.use('/api', apiRoutes);

// Express JSON error handler for /api (e.g. Multer file size limits, body parse errors)
app.use('/api', (err, _req, res, _next) => {
  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({
      error:
        'Video quá lớn vượt giới hạn tải lên trực tiếp của máy chủ. Hãy dùng chế độ "Quét khung HD + Zoom bảng" để phân tích mượt mọi dung lượng video!',
      code: 'FILE_TOO_LARGE',
    });
  }
  if (err && err.name === 'MulterError') {
    return res.status(400).json({
      error: `Lỗi tải tệp lên máy chủ (${err.code || err.message}). Hãy thử chế độ "Quét khung HD + Zoom bảng".`,
      code: err.code || 'UPLOAD_ERROR',
    });
  }
  console.error('Unhandled /api error:', err);
  return res.status(err?.status || 500).json({
    error: err?.message || 'Lỗi máy chủ khi xử lý yêu cầu AI.',
    code: err?.code || 'SERVER_ERROR',
  });
});

// Serve built React frontend in production if present
const clientDist = path.resolve(__dirname, '../../client/dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.listen(PORT, HOST, () => {
  console.log(`EMS AI Server đang chạy tại http://${HOST}:${PORT}`);
  // Warm up Supabase Cloud data, Access Keys, and Admin hash on startup
  Promise.allSettled([
    readDbAsync(),
    getAccessKeyStore(true),
    loadAdminPasswordFromCloud(),
    getNotificationsStore(true),
    getDutySchedulesStore(true),
  ])
    .then(() => startOrSyncDiscordDutyBot(true))
    .catch(() => {});

  // Periodic self-healing + mutual keep-alive with separate Frankfurt Bot Worker every 4 minutes
  const selfHealthUrl = String(process.env.RENDER_EXTERNAL_URL || '').trim();
  const botWatchdog = setInterval(() => {
    ensureDiscordDutyBotHealthy();
    pingExternalBotWorkerIfNeeded();
    if (/^https:\/\//i.test(selfHealthUrl)) {
      fetch(`${selfHealthUrl.replace(/\/+$/, '')}/api/health`, {
        signal: AbortSignal.timeout(15000),
      }).catch(() => {});
    }
  }, 4 * 60 * 1000);
  if (typeof botWatchdog.unref === 'function') botWatchdog.unref();
});
