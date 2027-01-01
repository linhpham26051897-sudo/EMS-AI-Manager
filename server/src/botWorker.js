import 'dotenv/config';
import http from 'http';
import { getRolesStore } from './data/roles.js';
import { getDutySchedulesStore } from './data/dutySchedules.js';
import { readDbAsync } from './data/store.js';
import { getCloudStatus } from './data/supabaseStorage.js';
import {
  ensureDiscordDutyBotHealthy,
  getDiscordBotStatus,
  startOrSyncDiscordDutyBot,
  stopDiscordDutyBot,
} from './services/discordDutyBot.js';

const PORT = Number(process.env.PORT) || 3002;
const HOST = process.env.HOST || '0.0.0.0';

// Never let a transient Discord / network error crash the Bot Worker process!
process.on('unhandledRejection', (reason) => {
  console.error('[EMS Bot Worker] Unhandled Rejection:', reason?.message || reason);
});
process.on('uncaughtException', (err) => {
  console.error('[EMS Bot Worker] Uncaught Exception:', err?.message || err);
});

// Cleanly release Discord Gateway session on Render rolling-deploy SIGTERM so the new container connects smoothly
let shuttingDown = false;
async function gracefulShutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[EMS Bot Worker] Nhận tín hiệu ${signal} — đóng phiên Discord êm ái...`);
  try {
    await stopDiscordDutyBot();
  } catch {
    // ignore
  }
  process.exit(0);
}
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Minimal HTTP server so Render / Koyeb / UptimeRobot health checks keep the Bot awake 24/7
const server = http.createServer((req, res) => {
  ensureDiscordDutyBotHealthy();
  const bot = getDiscordBotStatus();
  const cloud = getCloudStatus();
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(
    JSON.stringify({
      ok: true,
      mode: 'discord-bot-worker',
      cloudConnected: Boolean(cloud?.configured),
      uptimeSec: Math.round(process.uptime()),
      discordBot: {
        status: bot.status,
        botTag: bot.botTag || '',
        guildCount: bot.guildCount || 0,
        lastError: bot.lastError || '',
        messagesHandled: bot.messagesHandled || 0,
      },
    })
  );
});

server.listen(PORT, HOST, () => {
  console.log(`[EMS Bot Worker] Đang chạy tại http://${HOST}:${PORT}`);
  // Slight 1.5s delay on boot so Render's dying old instance finishes SIGTERM disconnect first
  Promise.allSettled([readDbAsync(), getRolesStore(true), getDutySchedulesStore(true)])
    .then(() => new Promise((r) => setTimeout(r, 1500)))
    .then(() => startOrSyncDiscordDutyBot(true))
    .catch(() => {});

  const webKeepAliveUrl = String(
    process.env.WEB_KEEPALIVE_URL || 'https://ems-ai-manager.onrender.com/api/health'
  ).trim();
  const selfExternalUrl = String(
    process.env.RENDER_EXTERNAL_URL || 'https://ems-discord-bot-p90h.onrender.com'
  ).trim();

  // Fast 30-second self-healing watchdog: if Discord EVER drops, heals within seconds instead of 8 minutes!
  const healthTimer = setInterval(() => {
    ensureDiscordDutyBotHealthy();
  }, 30 * 1000);
  if (typeof healthTimer.unref === 'function') healthTimer.unref();

  // Every 4 minutes: external HTTPS keep-alive ping to BOTH Web Server & self so Render Free NEVER sleeps!
  const keepAliveTimer = setInterval(() => {
    if (/^https:\/\//i.test(webKeepAliveUrl)) {
      fetch(webKeepAliveUrl, { signal: AbortSignal.timeout(15000) }).catch(() => {});
    }
    if (/^https:\/\//i.test(selfExternalUrl)) {
      fetch(selfExternalUrl, { signal: AbortSignal.timeout(15000) }).catch(() => {});
    }
  }, 4 * 60 * 1000);
  if (typeof keepAliveTimer.unref === 'function') keepAliveTimer.unref();
});
