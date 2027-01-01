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
} from './services/discordDutyBot.js';

const PORT = Number(process.env.PORT) || 3002;
const HOST = process.env.HOST || '0.0.0.0';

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
  Promise.allSettled([readDbAsync(), getRolesStore(true), getDutySchedulesStore(true)])
    .then(() => startOrSyncDiscordDutyBot(true))
    .catch(() => {});

  const webKeepAliveUrl = String(
    process.env.WEB_KEEPALIVE_URL || 'https://ems-ai-manager.onrender.com/api/health'
  ).trim();

  // Every 8 minutes: ensure Discord Bot is healthy + ping Web server so BOTH stay awake 24/7 mutually!
  const timer = setInterval(() => {
    ensureDiscordDutyBotHealthy();
    if (/^https:\/\//i.test(webKeepAliveUrl)) {
      fetch(webKeepAliveUrl, { signal: AbortSignal.timeout(15000) }).catch(() => {});
    }
  }, 8 * 60 * 1000);
  if (typeof timer.unref === 'function') timer.unref();
});
