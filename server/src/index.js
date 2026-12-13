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
  ]).catch(() => {});
});
