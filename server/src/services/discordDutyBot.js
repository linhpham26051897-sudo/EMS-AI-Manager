import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  MessageFlags,
  ModalBuilder,
  Partials,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { getDiscordBotConfig, sanitizeDiscordChannelId } from '../data/discordBotConfig.js';
import { getSupabaseClient, syncSettingToSupabase } from '../data/supabaseStorage.js';
import { getRolesStore } from '../data/roles.js';
import {
  DUTY_SHIFT_SLOTS,
  getDutySchedulesStore,
  sanitizeShiftSlotsMap,
  sanitizeSlotNotesMap,
  saveDutySchedulesStore,
} from '../data/dutySchedules.js';
import { readDbForRoleAsync, formatDateVn } from '../data/store.js';
import { logAuditEvent } from '../data/auditLogs.js';
import { matchTargetName } from './geminiService.js';
import {
  buildFullSummaryReport,
  buildPointsChannelHelpEmbed,
  buildPointsCheckEmbed,
  buildPointsCsvExport,
  buildPointsRankingEmbed,
  buildRankQuickMenuPayload,
  buildTimeChannelHelpEmbed,
  buildTimeCheckEmbed,
  buildTimeCsvExport,
  buildTimeOnlineRankingEmbed,
  generateDutyFormExport,
  handleDiscordScanCommand,
} from './discordAiFeatures.js';

const SLOT_BY_ID = new Map(DUTY_SHIFT_SLOTS.map((s) => [s.id, s]));
const SLOT_BY_NUM = new Map(DUTY_SHIFT_SLOTS.map((s) => [s.number, s]));

// Per-role async mutex to prevent race conditions when 2 doctors register the exact same shift simultaneously
const roleMutexChains = new Map();
function withRoleLock(roleId, fn) {
  const prev = roleMutexChains.get(roleId) || Promise.resolve();
  const next = prev.then(fn, fn);
  roleMutexChains.set(
    roleId,
    next.catch(() => {})
  );
  return next;
}

function stripAccents(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getTodayVnDateStr(nowMs = Date.now()) {
  const vn = new Date(nowMs + 7 * 60 * 60 * 1000);
  const y = vn.getUTCFullYear();
  const m = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const d = String(vn.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysDateStr(dateStr, days) {
  const [y, m, d] = String(dateStr || getTodayVnDateStr())
    .split('-')
    .map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + Number(days || 0)));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/**
 * Extracts note cleanly from parentheses (...) or "ghi chú: ..." / "note: ..."
 */
export function extractNoteFromText(rawText) {
  let text = String(rawText || '').trim();
  const notes = [];

  // Parentheses note: (vô trễ 5p)
  text = text.replace(/\(([^()]{1,140})\)/g, (_m, inner) => {
    const clean = String(inner || '').trim();
    if (clean) notes.push(clean);
    return ' ';
  });

  // Explicit trailing "ghi chú:" / "note:"
  const kwMatch = text.match(/(?:^|\s)(?:ghi\s*ch[uú]|note)\s*[:\-]\s*(.+)$/i);
  if (kwMatch) {
    const clean = String(kwMatch[1] || '').trim();
    if (clean) notes.push(clean);
    text = text.slice(0, kwMatch.index).trim();
  }

  return {
    note: notes.join(' • ').slice(0, 180),
    remaining: text.replace(/\s+/g, ' ').trim(),
  };
}

/**
 * Extracts target date (Vietnam UTC+7) from text. Defaults to today VN.
 */
export function extractDateFromText(rawText, nowMs = Date.now()) {
  const today = getTodayVnDateStr(nowMs);
  const vnYear = Number(today.slice(0, 4));
  let text = String(rawText || '');
  let resolvedDate = today;
  let explicitDateFound = false;

  // 1. DD/MM/YYYY or DD-MM-YYYY
  const fullMatch = text.match(/\b(?:ng[aà]y\s+)?(\d{1,2})[\/\-](\d{1,2})[\/\-](20\d{2})\b/i);
  if (fullMatch) {
    const dd = Number(fullMatch[1]);
    const mm = Number(fullMatch[2]);
    const yyyy = Number(fullMatch[3]);
    if (dd >= 1 && dd <= 31 && mm >= 1 && mm <= 12) {
      resolvedDate = `${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
      explicitDateFound = true;
      text = text.replace(fullMatch[0], ' ');
    }
  }

  // 2. DD/MM (smart year rollover: typing 01/01 or 02/01 in Dec automatically resolves to next year!)
  if (!explicitDateFound) {
    const dmMatch = text.match(/\b(?:ng[aà]y\s+)?(\d{1,2})\/(\d{1,2})\b/i);
    if (dmMatch) {
      const dd = Number(dmMatch[1]);
      const mm = Number(dmMatch[2]);
      if (dd >= 1 && dd <= 31 && mm >= 1 && mm <= 12) {
        const vnMonth = Number(today.slice(5, 7));
        const inferredYear = vnMonth >= 11 && mm <= 2 ? vnYear + 1 : vnYear;
        resolvedDate = `${inferredYear}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
        explicitDateFound = true;
        text = text.replace(dmMatch[0], ' ');
      }
    }
  }

  // 3. Relative Vietnamese keywords
  if (!explicitDateFound) {
    if (/\b(?:ng[aà]y\s+m[oố]t|m[oố]t)\b/i.test(text)) {
      resolvedDate = addDaysDateStr(today, 2);
      explicitDateFound = true;
      text = text.replace(/\b(?:ng[aà]y\s+m[oố]t|m[oố]t)\b/gi, ' ');
    } else if (/\b(?:ng[aà]y\s+mai|s[aá]ng\s+mai|chi[eề]u\s+mai|t[oố]i\s+mai|mai)\b/i.test(text)) {
      resolvedDate = addDaysDateStr(today, 1);
      explicitDateFound = true;
      text = text.replace(/\b(?:ng[aà]y\s+mai|s[aá]ng\s+mai|chi[eề]u\s+mai|t[oố]i\s+mai|mai)\b/gi, ' ');
    } else if (/\b(?:h[oô]m\s+nay|t[oố]i\s+nay|chi[eề]u\s+nay|s[aá]ng\s+nay|tr[uư]a\s+nay|nay)\b/i.test(text)) {
      resolvedDate = today;
      explicitDateFound = true;
      text = text.replace(
        /\b(?:h[oô]m\s+nay|t[oố]i\s+nay|chi[eề]u\s+nay|s[aá]ng\s+nay|tr[uư]a\s+nay|nay)\b/gi,
        ' '
      );
    }
  }

  return {
    dateKey: resolvedDate,
    explicitDateFound,
    remaining: text.replace(/\s+/g, ' ').trim(),
  };
}

/**
 * Extracts EMS shift slots (ca-1 = 8h-9h ... ca-16 = 23h-24h) from natural Vietnamese text.
 */
export function extractShiftSlotsFromText(rawText) {
  let text = String(rawText || '');
  const slotNums = new Set();

  const addHourRange = (startH, endH) => {
    let s = Number(startH);
    let e = Number(endH);
    if (e === 0 && s >= 18 && s <= 23) e = 24;
    if (Number.isNaN(s) || Number.isNaN(e)) return false;
    if (s < 8 || s > 23 || e <= s || e > 24 || e - s > 16) return false;
    for (let h = s; h < e; h++) {
      const caNum = h - 7; // 8h -> ca-1, 20h -> ca-13, 23h -> ca-16
      if (caNum >= 1 && caNum <= 16) slotNums.add(caNum);
    }
    return true;
  };

  // 1. Explicit shift number ranges & lists FIRST (when NOT followed by hour unit h/g/giờ/:00):
  //    e.g. "ca 13-15" -> ca-13, ca-14, ca-15 (must run BEFORE bare "13-15" hour-range matching!)
  text = text.replace(
    /\bca\s*(\d{1,2})\s*(?:-|–|đ[eế]n|den|t[oớ]i|toi)\s*(\d{1,2})\b(?!\s*(?:h|g|gi[oờ]|:00))/gi,
    (full, aStr, bStr) => {
      const a = Number(aStr);
      const b = Number(bStr);
      if (a >= 1 && a <= 16 && b >= a && b <= 16) {
        for (let k = a; k <= b; k++) slotNums.add(k);
        return ' ';
      }
      return full;
    }
  );

  // Multiple shift numbers: "ca 1, 2, 5" or "ca 13 và 14"
  text = text.replace(
    /\bca\s*(\d{1,2}(?:\s*(?:,|&|v[aà]|va|\+)\s*\d{1,2})+)\b(?!\s*(?:h|g|gi[oờ]|:00))/gi,
    (full, listStr) => {
      const nums = String(listStr)
        .split(/\s*(?:,|&|v[aà]|va|\+)\s*/i)
        .map((n) => Number(n.trim()))
        .filter((n) => n >= 1 && n <= 16);
      if (nums.length > 0) {
        nums.forEach((n) => slotNums.add(n));
        return ' ';
      }
      return full;
    }
  );

  // 2. Explicit hour ranges: 20h-22h, 8h - 10h, 20:00-22:00, 20-22h, 20h đến 22h, 20h->22h, ca 20h-22h
  text = text.replace(
    /\b(?:ca\s*)?(\d{1,2})\s*(?:h|g|gi[oờ]|:00)?\s*(?:-|–|—|->|=>|đ[eế]n|den|t[oớ]i|toi|t[oô]i)\s*(\d{1,2})\s*(?:h|g|gi[oờ]|:00)?\b/gi,
    (full, sStr, eStr) => {
      const hasUnit = /(?:h|g|gi[oờ]|:00|đ[eế]n|den|t[oớ]i|toi|->|=>)/i.test(full);
      const s = Number(sStr);
      const e = Number(eStr);
      if (!hasUnit && !(s >= 8 && (e > s || e === 0))) return full;
      if (s < 8) return full;
      if (addHourRange(s, e)) return ' ';
      return full;
    }
  );

  // 3. Single shift number: "ca 13" (NOT followed by "h" like "ca 20h")
  text = text.replace(/\bca\s*(\d{1,2})\b(?!\s*(?:h|g|gi[oờ]|:00))/gi, (full, nStr) => {
    const n = Number(nStr);
    if (n >= 1 && n <= 16) {
      slotNums.add(n);
      return ' ';
    }
    return full;
  });

  // 4. Single hour mentions: "20h", "ca 20h", "20:00", "20 giờ" -> 1-hour shift starting at that hour
  text = text.replace(/\b(?:ca\s*)?(\d{1,2})\s*(?:h|gi[oờ]|:00)\b/gi, (full, hStr) => {
    const h = Number(hStr);
    if (h >= 8 && h <= 23) {
      slotNums.add(h - 7);
      return ' ';
    }
    return full;
  });

  const sorted = Array.from(slotNums)
    .sort((a, b) => a - b)
    .map((n) => `ca-${n}`);

  return {
    slots: sorted,
    remaining: text.replace(/\s+/g, ' ').trim(),
  };
}

/**
 * Resolves a typed staff name against the Role's Excel roster (exact, fuzzy, or unique partial token match).
 */
export function resolveRosterName(rawName, rosterNames = []) {
  const cleaned = String(rawName || '')
    .replace(/^[\s\-:,•|/\\]+|[\s\-:,•|/\\]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';

  if (Array.isArray(rosterNames) && rosterNames.length > 0) {
    // 1. Strict full-name / fuzzy match via existing EMS matcher
    const strict = matchTargetName(cleaned, rosterNames);
    if (strict) return strict;

    // 2. Unique partial-token match (e.g. "Ponie" -> "Ponie Sweetie", "Linhzz" -> "Fam Linhzz")
    const q = stripAccents(cleaned);
    if (q.length >= 3) {
      const partialMatches = rosterNames.filter((target) => {
        const t = stripAccents(target);
        if (t === q) return true;
        const tokens = t.split(' ').filter(Boolean);
        return tokens.some((tok) => tok === q || (q.length >= 4 && tok.startsWith(q)));
      });
      if (partialMatches.length === 1) {
        return partialMatches[0];
      }
    }
  }

  return cleaned.slice(0, 50);
}

function cleanResidualStaffName(rawText) {
  let s = String(rawText || '').trim();
  // Strip common Vietnamese filler/command words around the name
  s = s
    .replace(
      /\b(?:đăng\s*k[yý]|dang\s*k[yi]|đk|dk|xin\s+tr[uự]c|tr[uự]c\s+thay|thay\s+ng[uư][oờ]i|thay\s+b[aằ]ng|đ[oổ]i\s+sang|doi\s+sang|đ[oổ]i\s+th[aà]nh|doi\s+thanh|chuy[eể]n\s+sang|chuyen\s+sang|sang\s+cho|thay\s+cho|h[uủ]y\s+ca|huy\s+ca|x[oó]a\s+ca|xoa\s+ca|tr[uự]c|truc|thay|đ[oổ]i|doi|b[aằ]ng|bang|sang|th[aà]nh|thanh|cho|gi[uú]p|giup|v[oớ]i|voi|nh[eé]|nhe|nha|nh[aá]|ạ|a|em|m[iì]nh|minh|t[oô]i|toi|c[uủ]a|cua|v[aà]|va|l[iị]ch|lich|ca|t[uừ]|tu|l[uú]c|luc|v[aà]o|vao|ng[aà]y|ngay)\b/gi,
      ' '
    )
    .replace(/[<@!>&,.;:+=\-–—/|\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s;
}

/**
 * Tier 1 Deterministic Hybrid Parser (0ms, zero API latency for crisp commands & standard formats).
 */
export function parseDutyCommandDeterministic(rawContent, { mode = 'free_chat', rosterNames = [], fallbackAuthorName = '', nowMs = Date.now() } = {}) {
  const original = String(rawContent || '').trim();
  if (!original) return { action: 'ignore', needsAi: false };

  // Strip bot mention prefix if user tagged @Bot
  const strippedMention = original.replace(/^<@!?\d+>\s*/g, '').trim();
  const lower = strippedMention.toLowerCase();

  // Prefix commands ALWAYS work in both free_chat and prefix_only modes!
  const cmdMatch = strippedMention.match(
    /^([!\/])(truc|dk|dangky|thay|doi|huy|xoa|lich|xemlich|panel|bang|bar|lichbar|quanbar|help|huongdan|hd)\b\s*([\s\S]*)$/i
  );

  if (cmdMatch) {
    const kw = cmdMatch[2].toLowerCase();
    const restRaw = String(cmdMatch[3] || '').trim();

    if (kw === 'help' || kw === 'huongdan' || kw === 'hd') {
      return { action: 'help', needsAi: false };
    }

    const { note, remaining: afterNote } = extractNoteFromText(restRaw);
    const { dateKey, remaining: afterDate } = extractDateFromText(afterNote, nowMs);

    if (kw === 'bar' || kw === 'lichbar' || kw === 'quanbar') {
      return { action: 'bar_schedule', dateKey, slots: [], staffName: '', note: '', needsAi: false };
    }

    if (kw === 'lich' || kw === 'xemlich' || kw === 'panel' || kw === 'bang') {
      if (/\b(?:bar|qu[aá]n\s*bar)\b/i.test(afterDate)) {
        return { action: 'bar_schedule', dateKey, slots: [], staffName: '', note: '', needsAi: false };
      }
      return { action: 'schedule', dateKey, slots: [], staffName: '', note: '', needsAi: false };
    }

    const { slots, remaining: afterSlots } = extractShiftSlotsFromText(afterDate);
    const cleanedName = cleanResidualStaffName(afterSlots);

    if (kw === 'huy' || kw === 'xoa') {
      return {
        action: 'cancel',
        dateKey,
        slots,
        staffName: cleanedName ? resolveRosterName(cleanedName, rosterNames) : '',
        note: '',
        needsAi: false,
      };
    }

    if (kw === 'thay' || kw === 'doi') {
      return {
        action: 'replace',
        dateKey,
        slots,
        staffName: resolveRosterName(cleanedName, rosterNames),
        note,
        needsAi: false,
      };
    }

    // !truc / !dk / !dangky
    const resolvedName = cleanedName
      ? resolveRosterName(cleanedName, rosterNames)
      : resolveRosterName(fallbackAuthorName, rosterNames);
    return {
      action: 'register',
      dateKey,
      slots,
      staffName: resolvedName,
      note,
      needsAi: false,
    };
  }

  // If prefix_only mode and message didn't start with ! or /, ignore silently
  if (mode === 'prefix_only') {
    return { action: 'ignore', needsAi: false };
  }

  // FREE CHAT MODE (natural Vietnamese inside the dedicated duty channel)
  if (
    /^(?:xem\s+)?(?:l[iị]ch\s*(?:tr[uự]c\s*)?(?:tr[aạ]m\s*)?(?:qu[aá]n\s*)?bar|qu[aá]n\s*bar)(?:\s+.*)?$/i.test(
      strippedMention
    ) &&
    strippedMention.length <= 55
  ) {
    const { dateKey } = extractDateFromText(strippedMention, nowMs);
    return { action: 'bar_schedule', dateKey, slots: [], staffName: '', note: '', needsAi: false };
  }

  if (/^(?:xem\s+l[iị]ch|l[iị]ch\s+tr[uự]c)(?:\s+.*)?$/i.test(strippedMention) && strippedMention.length <= 45) {
    const { dateKey } = extractDateFromText(strippedMention, nowMs);
    if (/\b(?:bar|qu[aá]n\s*bar)\b/i.test(strippedMention)) {
      return { action: 'bar_schedule', dateKey, slots: [], staffName: '', note: '', needsAi: false };
    }
    return { action: 'schedule', dateKey, slots: [], staffName: '', note: '', needsAi: false };
  }

  const { note, remaining: afterNote } = extractNoteFromText(strippedMention);
  const { dateKey, remaining: afterDate } = extractDateFromText(afterNote, nowMs);
  const { slots, remaining: afterSlots } = extractShiftSlotsFromText(afterDate);

  // If no shift/hour/action keywords found at all -> casual chat, ignore silently (don't even waste AI tokens!)
  const hasDutyKeywords =
    slots.length > 0 ||
    /\b(?:tr[uự]c|ca\s*\d|h[uủ]y\s+ca|x[oó]a\s+ca|thay\s+ca|đ[oổ]i\s+ca|thay\s+ng[uư][oờ]i|đăng\s*k[yý])\b/i.test(
      lower
    );
  if (!hasDutyKeywords) {
    return { action: 'ignore', needsAi: false };
  }

  // Natural cancel sentence
  if (/\b(?:h[uủ]y|huy|x[oó]a|xoa|b[oỏ]\s+ca|bo\s+ca)\b/i.test(afterDate) && slots.length > 0) {
    const cleanedName = cleanResidualStaffName(afterSlots);
    return {
      action: 'cancel',
      dateKey,
      slots,
      staffName: cleanedName ? resolveRosterName(cleanedName, rosterNames) : '',
      note: '',
      needsAi: false,
    };
  }

  // Natural replace sentence
  if (/\b(?:thay|đ[oổ]i|doi|chuy[eể]n\s+sang|chuyen\s+sang)\b/i.test(afterDate) && slots.length > 0) {
    // Prefer text AFTER "sang" / "bằng" / "thành" / "cho" if present (e.g. "thay Ponie sang Fam Linhzz")
    const afterTargetMatch = afterSlots.match(/(?:sang|th[aà]nh|b[aằ]ng|cho|->|=>)\s+(.+)$/i);
    const rawNewName = afterTargetMatch
      ? cleanResidualStaffName(afterTargetMatch[1])
      : cleanResidualStaffName(afterSlots);
    if (rawNewName) {
      return {
        action: 'replace',
        dateKey,
        slots,
        staffName: resolveRosterName(rawNewName, rosterNames),
        note,
        needsAi: false,
      };
    }
    return { action: 'unknown', dateKey, slots, needsAi: true };
  }

  // Natural register sentence with clear shift slots (e.g. "Ponie Sweetie 20h-22h", "20h-21h Fam Linhzz (vô trễ 5p)")
  if (slots.length > 0) {
    const cleanedName = cleanResidualStaffName(afterSlots);
    // If remaining text is very long (> 45 chars, likely complex natural sentence), let Gemini AI verify it!
    if (cleanedName.length > 45) {
      return { action: 'unknown', dateKey, slots, needsAi: true };
    }
    const resolvedName = cleanedName
      ? resolveRosterName(cleanedName, rosterNames)
      : resolveRosterName(fallbackAuthorName, rosterNames);
    return {
      action: 'register',
      dateKey,
      slots,
      staffName: resolvedName,
      note,
      needsAi: false,
    };
  }

  // Has duty keywords (like "tối nay từ 8 giờ tới 10 giờ") but deterministic parser didn't extract slots -> escalate to Gemini AI!
  return { action: 'unknown', dateKey, slots: [], needsAi: true };
}

const DISCORD_DUTY_AI_SCHEMA = {
  type: 'object',
  properties: {
    action: {
      type: 'string',
      enum: ['register', 'replace', 'cancel', 'schedule', 'bar_schedule', 'ignore'],
    },
    dateKey: { type: 'string' },
    slots: {
      type: 'array',
      items: { type: 'string' },
    },
    staffName: { type: 'string' },
    note: { type: 'string' },
  },
  required: ['action', 'dateKey', 'slots', 'staffName', 'note'],
};

/**
 * Tier 2 Gemini AI Natural-Language Parser (only invoked for complex Vietnamese sentences in free_chat mode).
 */
async function parseDutyWithGeminiAi({ text, rosterNames = [], authorName = '', apiKey, nowMs = Date.now() }) {
  const key = String(apiKey || process.env.GEMINI_API_KEY || '').trim();
  if (!key) return null;

  const today = getTodayVnDateStr(nowMs);
  const tomorrow = addDaysDateStr(today, 1);
  const ai = new GoogleGenAI({ apiKey: key });

  const prompt = `Bạn là Bot AI phân tích tin nhắn đăng ký Lịch trực Bệnh viện EMS trên Discord.
Ngày hôm nay (giờ Việt Nam): ${today}. Ngày mai: ${tomorrow}.
Hệ thống có đúng 16 ca trực theo giờ:
ca-1: 8h-9h | ca-2: 9h-10h | ca-3: 10h-11h | ca-4: 11h-12h | ca-5: 12h-13h | ca-6: 13h-14h | ca-7: 14h-15h | ca-8: 15h-16h
ca-9: 16h-17h | ca-10: 17h-18h | ca-11: 18h-19h | ca-12: 19h-20h | ca-13: 20h-21h | ca-14: 21h-22h | ca-15: 22h-23h | ca-16: 23h-24h

DANH SÁCH NHÂN SỰ EXCEL CỦA KHOA (${rosterNames.length} tên — ưu tiên khớp đúng chính tả tên trong danh sách này):
${rosterNames.length ? rosterNames.slice(0, 60).join(', ') : '(Không có danh sách)'}

Người gửi Discord: "${authorName}"
Nội dung tin nhắn: "${text}"

QUY TẮC:
- Nếu chỉ là chat bình thường không liên quan đăng ký/thay/hủy/xem lịch trực -> action = "ignore".
- "register": đăng ký ca trực (nếu người nhắn không ghi tên thì dùng tên khớp từ Người gửi Discord).
- "replace": thay đổi người trực sang người mới (staffName = tên NGƯỜI MỚI).
- "cancel": hủy ca trực.
- "schedule": muốn xem lịch trực Bệnh viện ngày nào đó.
- "bar_schedule": muốn xem lịch trực Quán Bar ngày nào đó.
- "slots": mảng mã ca chuẩn (chỉ nằm trong "ca-1" .. "ca-16"). VD "8 giờ tối tới 10 giờ tối" = ["ca-13", "ca-14"].
- "dateKey": định dạng "YYYY-MM-DD" (mặc định "${today}").
- "note": ghi chú riêng cho ca (VD "vô trễ 5p"), không dính vào staffName. Không có thì để "".`;

  const models = ['gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-helium', 'gemini-3.5-flash-lite'];
  for (const model of models) {
    try {
      const response = await Promise.race([
        ai.models.generateContent({
          model,
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseJsonSchema: DISCORD_DUTY_AI_SCHEMA,
          },
        }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 12000)),
      ]);

      const parsed = JSON.parse(String(response?.text || '{}').trim());
      const validSlots = Array.isArray(parsed.slots)
        ? Array.from(new Set(parsed.slots.filter((id) => SLOT_BY_ID.has(id)))).sort(
            (a, b) => Number(a.slice(3)) - Number(b.slice(3))
          )
        : [];
      const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(String(parsed.dateKey || ''))
        ? String(parsed.dateKey)
        : today;
      return {
        action: parsed.action || 'ignore',
        dateKey,
        slots: validSlots,
        staffName: parsed.staffName ? resolveRosterName(parsed.staffName, rosterNames) : '',
        note: String(parsed.note || '').trim().slice(0, 180),
        aiUsed: true,
      };
    } catch {
      continue;
    }
  }
  return null;
}

/**
 * Formats a clean 16-shift Discord schedule block for a given date.
 */
export function buildScheduleOverviewText(dayEntry) {
  const slotsMap = dayEntry?.slots || {};
  const notesMap = dayEntry?.slotNotes || {};
  const lines = DUTY_SHIFT_SLOTS.map((s) => {
    const names = Array.isArray(slotsMap[s.id]) ? slotsMap[s.id] : [];
    const note = notesMap[s.id] ? ` *(${notesMap[s.id]})*` : '';
    if (names.length > 0) {
      return `🔹 **Ca ${s.number}** (${s.timeRange}): **${names.join(', ')}**${note}`;
    }
    return `⬜ Ca ${s.number} (${s.timeRange}): *Còn trống*`;
  });
  const filledCount = DUTY_SHIFT_SLOTS.filter(
    (s) => Array.isArray(slotsMap[s.id]) && slotsMap[s.id].length > 0
  ).length;
  return { text: lines.join('\n'), filledCount };
}

/**
 * Core First-Come-First-Served + Replace + Cancel + Schedule Execution Engine.
 * Exported cleanly so automated unit tests can verify every single rule directly!
 */
export async function executeDutyBotAction({
  roleId,
  roleName = 'Khoa',
  parsed,
  actorDiscordTag = 'Discord',
  actorDiscordId = '',
  canManageOverride = true,
  rawMessage = '',
}) {
  return withRoleLock(roleId, async () => {
    const dateKey = parsed.dateKey || getTodayVnDateStr();
    const dateVn = formatDateVn(dateKey);
    const barDateVn = formatDateVn(addDaysDateStr(dateKey, 7));

    const store = await getDutySchedulesStore(true, roleId);
    if (!store.hospital) store.hospital = {};
    if (!store.hospitalHistory) store.hospitalHistory = {};

    const existingDay = store.hospital[dateKey] || null;
    const prevSnapshot = existingDay ? JSON.parse(JSON.stringify(existingDay)) : null;
    const currentSlots = sanitizeShiftSlotsMap(existingDay?.slots || {});
    const currentNotes = sanitizeSlotNotesMap(existingDay?.slotNotes || {});
    const currentDayNote = String(existingDay?.note || '');

    // 1. HELP
    if (parsed.action === 'help') {
      return {
        ok: true,
        action: 'help',
        reaction: '📘',
        embed: {
          color: 0x2563eb,
          title: `📘 Hướng dẫn Bot AI Đăng ký Lịch trực — ${roleName}`,
          description: [
            '**Nguyên tắc công bằng:** Ai đăng ký trước là giữ ca đó (không bị người khác đè ca).',
            '',
            '✅ **Đăng ký ca trực** *(nhắn tự do hoặc dùng `!truc`)*:',
            '• `Ponie Sweetie 20h-22h` *(đăng ký 2 ca 20h-21h & 21h-22h hôm nay)*',
            '• `Fam Linhzz ca 13 ngày mai (vô trễ 5p)` *(kèm ghi chú riêng cho ca)*',
            '• `!truc Master Luann 10h-11h 02/01`',
            '',
            '🔄 **Thay người trực ca** *(lệnh `!thay` hoặc `!doi`)*:',
            '• `!thay 20h-21h Lil Tunn`',
            '• `!thay ca 13 ngày mai Chip S (trực thay)`',
            '',
            '🗑️ **Hủy ca trực** *(lệnh `!huy` hoặc `!xoa`)*:',
            '• `!huy 20h-21h` hoặc `!huy ca 13-14 ngày mai`',
            '',
            '📅 **Xem bảng lịch trực 16 ca**:',
            '• Bệnh viện (Bảng 24h): `!lich` • `!lich ngày mai` • `!lich 02/01`',
            '• Quán Bar: `!bar` • `!bar ngày mai` • `!bar 07/01`',
            '',
            '📋 **Xuất khung Lịch trực y hệt Web (để copy / lưu)**:',
            '• Bệnh viện: `!xuatbv` • `!xuatbv ngày mai` • `!xuatbv 02/01`',
            '• Quán Bar: `!xuatbar` • `!xuatbar ngày mai` • `!xuatbar 07/01`',
          ].join('\n'),
          footer: 'Tự động đồng bộ Web EMS AI + Lịch trực Quán Bar tuần sau (+7 ngày)',
        },
      };
    }

    // 2. VIEW INTERACTIVE HOSPITAL SCHEDULE PANEL (24H)
    if (parsed.action === 'schedule') {
      const { text, filledCount } = buildScheduleOverviewText(existingDay);
      return {
        ok: true,
        action: 'schedule',
        dateKey,
        dayEntry: existingDay,
        reaction: '📅',
        embed: {
          color: 0x0ea5e9,
          title: `📅 Lịch trực Bệnh viện ngày ${dateVn} • ${roleName}`,
          description: text,
          footer: `Đã có ${filledCount}/16 ca • Tự đồng bộ Quán Bar ngày ${barDateVn}`,
        },
      };
    }

    // 2B. VIEW BAR SCHEDULE (+7 DAYS FROM HOSPITAL OR OVERRIDE)
    if (parsed.action === 'bar_schedule') {
      const sourceHospitalDateKey = addDaysDateStr(dateKey, -7);
      const sourceHospitalDateVn = formatDateVn(sourceHospitalDateKey);
      const barOverride = store.barOverrides?.[dateKey] || null;
      const inheritedHospital = store.hospital?.[sourceHospitalDateKey] || null;
      const barDayEntry = barOverride || inheritedHospital;
      const { text, filledCount } = buildScheduleOverviewText(barDayEntry);
      const originNote = barOverride
        ? 'Đã chỉnh riêng trên lịch Quán Bar'
        : `Tự động lấy từ Lịch Bệnh viện ngày ${sourceHospitalDateVn} (+7 ngày)`;
      return {
        ok: true,
        action: 'bar_schedule',
        reaction: '🍸',
        embed: {
          color: 0xa855f7,
          title: `🍸 DANH SÁCH TRỰC TRẠM QUÁN BAR NGÀY ${dateVn} • ${roleName}`,
          description: text,
          footer: `Đã có ${filledCount}/16 ca • ${originNote}`,
        },
      };
    }

    const reqSlots = Array.isArray(parsed.slots)
      ? parsed.slots.filter((id) => SLOT_BY_ID.has(id))
      : [];

    if (reqSlots.length === 0) {
      return {
        ok: false,
        action: parsed.action,
        reaction: '❓',
        embed: {
          color: 0xf59e0b,
          title: '⚠️ Chưa nhận diện được khung giờ ca trực',
          description:
            'Bạn hãy ghi rõ giờ trong khoảng **8h–24h** hoặc số ca (**Ca 1 – Ca 16**).\nVí dụ: `Ponie Sweetie 20h-22h`, `!thay 20h-21h Fam Linhzz`, hoặc `!huy 20h-21h`.',
        },
      };
    }

    const nowIso = new Date().toISOString();
    const actorLabel = `Discord: ${actorDiscordTag}`;

    // 3. REGISTER (STRICT FIRST-COME FIRST-SERVED!)
    if (parsed.action === 'register') {
      const staffName = String(parsed.staffName || '').trim();
      if (!staffName) {
        return {
          ok: false,
          action: 'register',
          reaction: '⚠️',
          embed: {
            color: 0xf59e0b,
            title: '⚠️ Thiếu tên người trực',
            description:
              'Vui lòng ghi kèm tên Ingame của bạn. Ví dụ: `Ponie Sweetie 20h-21h` hoặc `!truc Ponie Sweetie 20h-22h`.',
          },
        };
      }

      const assigned = [];
      const conflicts = [];

      for (const slotId of reqSlots) {
        const slotMeta = SLOT_BY_ID.get(slotId);
        const existingNames = currentSlots[slotId] || [];
        if (existingNames.length > 0) {
          conflicts.push({
            slotId,
            label: `${slotMeta.label}`,
            timeRange: slotMeta.timeRange,
            owners: existingNames.join(', '),
          });
        } else {
          currentSlots[slotId] = [staffName];
          if (parsed.note) {
            currentNotes[slotId] = parsed.note;
          }
          assigned.push({
            slotId,
            label: slotMeta.label,
            timeRange: slotMeta.timeRange,
          });
        }
      }

      if (assigned.length === 0) {
        const conflictLines = conflicts.map(
          (c) => `• **${c.label}** đã có **${c.owners}** đăng ký trước`
        );
        return {
          ok: false,
          action: 'register',
          assigned: [],
          conflicts,
          reaction: '⛔',
          embed: {
            color: 0xef4444,
            title: `⛔ Ca trực ngày ${dateVn} đã có người đăng ký trước`,
            description: [
              ...conflictLines,
              '',
              '💡 *Ai đăng ký trước là của người đó.* Nếu muốn đổi người hãy gõ:',
              `\`!thay ${conflicts[0].timeRange} ${staffName}\` hoặc hủy bằng \`!huy ${conflicts[0].timeRange}\`.`,
            ].join('\n'),
            footer: `${roleName} • Gõ !lich để xem các ca còn trống`,
          },
        };
      }

      // Persist changes to Hospital + Hospital History + Supabase Cloud
      const entry = {
        date: dateKey,
        slots: sanitizeShiftSlotsMap(currentSlots),
        slotNotes: sanitizeSlotNotesMap(currentNotes),
        note: currentDayNote,
        updatedBy: actorLabel,
        updatedAt: nowIso,
      };
      store.hospital[dateKey] = entry;
      store.hospitalHistory[dateKey] = entry;
      await saveDutySchedulesStore(store, roleId);

      logAuditEvent({
        category: 'duty',
        severity: 'info',
        actorName: actorLabel,
        actorType: 'discord_bot',
        actorCode: actorDiscordId,
        roleId,
        roleName,
        action: `Discord Bot đăng ký trực ngày ${dateVn} (${staffName})`,
        details: `Đã điền ${assigned.map((a) => a.label).join(', ')}${parsed.note ? ` • Ghi chú: ${parsed.note}` : ''} • Tin nhắn: "${String(rawMessage).slice(0, 100)}"`,
      });

      const descLines = [
        `👤 Nhân sự: **${staffName}**`,
        `✅ Đã điền thành công **${assigned.length} ca**:`,
        ...assigned.map((a) => `• **${a.label}**${parsed.note ? ` — *${parsed.note}*` : ''}`),
      ];
      if (conflicts.length > 0) {
        descLines.push('', '⚠️ **Ca bị trùng (giữ nguyên người đăng ký trước):**');
        conflicts.forEach((c) => descLines.push(`• ${c.label}: đang thuộc về **${c.owners}**`));
      }

      const filledCount = Object.keys(entry.slots).length;
      return {
        ok: true,
        action: 'register',
        assigned,
        conflicts,
        reaction: conflicts.length > 0 ? '⚠️' : '✅',
        embed: {
          color: conflicts.length > 0 ? 0xf59e0b : 0x10b981,
          title: `✅ Đã ghi Lịch trực ngày ${dateVn} • ${roleName}`,
          description: descLines.join('\n'),
          footer: `Tổng ${filledCount}/16 ca • Tự đồng bộ Quán Bar ngày ${barDateVn}`,
        },
      };
    }

    // Check optional manager permission for REPLACE & CANCEL
    if (!canManageOverride) {
      return {
        ok: false,
        action: parsed.action,
        reaction: '🔒',
        embed: {
          color: 0xef4444,
          title: '🔒 Không có quyền thay/hủy ca trực',
          description:
            'Admin đã giới hạn quyền dùng lệnh `!thay` / `!huy` cho danh sách Quản lý được cấp phép trong `/admin`.',
        },
      };
    }

    // 4. REPLACE (!thay / !doi)
    if (parsed.action === 'replace') {
      const newStaffName = String(parsed.staffName || '').trim();
      if (!newStaffName) {
        return {
          ok: false,
          action: 'replace',
          reaction: '⚠️',
          embed: {
            color: 0xf59e0b,
            title: '⚠️ Thiếu tên người trực mới',
            description:
              'Cú pháp đúng: `!thay <giờ/ca> <Tên người mới>`\nVí dụ: `!thay 20h-21h Fam Linhzz` hoặc `!thay ca 13 ngày mai Lil Tunn (trực thay)`.',
          },
        };
      }

      const replaced = [];
      for (const slotId of reqSlots) {
        const slotMeta = SLOT_BY_ID.get(slotId);
        const oldOwner = (currentSlots[slotId] || []).join(', ') || '*(Trống)*';
        currentSlots[slotId] = [newStaffName];
        if (parsed.note) {
          currentNotes[slotId] = parsed.note;
        } else {
          delete currentNotes[slotId];
        }
        replaced.push({
          slotId,
          label: slotMeta.label,
          oldOwner,
          newOwner: newStaffName,
        });
      }

      const entry = {
        date: dateKey,
        slots: sanitizeShiftSlotsMap(currentSlots),
        slotNotes: sanitizeSlotNotesMap(currentNotes),
        note: currentDayNote,
        updatedBy: actorLabel,
        updatedAt: nowIso,
      };
      store.hospital[dateKey] = entry;
      store.hospitalHistory[dateKey] = entry;
      await saveDutySchedulesStore(store, roleId);

      logAuditEvent({
        category: 'duty',
        severity: 'warning',
        actorName: actorLabel,
        actorType: 'discord_bot',
        actorCode: actorDiscordId,
        roleId,
        roleName,
        action: `Discord Bot thay người trực ngày ${dateVn}`,
        details: replaced.map((r) => `${r.label}: ${r.oldOwner} -> ${r.newOwner}`).join(' | '),
        snapshot: prevSnapshot
          ? { kind: 'duty', dutyKind: 'hospital', date: dateKey, schedule: prevSnapshot }
          : null,
      });

      const filledCount = Object.keys(entry.slots).length;
      return {
        ok: true,
        action: 'replace',
        replaced,
        reaction: '🔄',
        embed: {
          color: 0x3b82f6,
          title: `🔄 Đã thay người trực ngày ${dateVn} • ${roleName}`,
          description: [
            ...replaced.map(
              (r) =>
                `• **${r.label}**: ~~${r.oldOwner}~~ → **${r.newOwner}**${
                  parsed.note ? ` *(${parsed.note})*` : ''
                }`
            ),
          ].join('\n'),
          footer: `Tổng ${filledCount}/16 ca • Tự đồng bộ Quán Bar ngày ${barDateVn}`,
        },
      };
    }

    // 5. CANCEL (!huy / !xoa)
    if (parsed.action === 'cancel') {
      const cancelled = [];
      const alreadyEmpty = [];

      for (const slotId of reqSlots) {
        const slotMeta = SLOT_BY_ID.get(slotId);
        const existingNames = currentSlots[slotId] || [];
        if (existingNames.length === 0 && !currentNotes[slotId]) {
          alreadyEmpty.push(slotMeta.label);
        } else {
          cancelled.push({
            slotId,
            label: slotMeta.label,
            oldOwner: existingNames.join(', ') || '(chỉ có ghi chú)',
          });
          delete currentSlots[slotId];
          delete currentNotes[slotId];
        }
      }

      if (cancelled.length === 0) {
        return {
          ok: false,
          action: 'cancel',
          cancelled: [],
          reaction: 'ℹ️',
          embed: {
            color: 0x64748b,
            title: `ℹ️ Các ca này ngày ${dateVn} vốn đang trống`,
            description: `Ca **${alreadyEmpty.join(', ')}** hiện chưa có ai đăng ký nên không cần hủy.`,
          },
        };
      }

      const cleanSlots = sanitizeShiftSlotsMap(currentSlots);
      const cleanNotes = sanitizeSlotNotesMap(currentNotes);

      if (
        Object.keys(cleanSlots).length === 0 &&
        Object.keys(cleanNotes).length === 0 &&
        !currentDayNote
      ) {
        delete store.hospital[dateKey];
      } else {
        const entry = {
          date: dateKey,
          slots: cleanSlots,
          slotNotes: cleanNotes,
          note: currentDayNote,
          updatedBy: actorLabel,
          updatedAt: nowIso,
        };
        store.hospital[dateKey] = entry;
        store.hospitalHistory[dateKey] = entry;
      }
      await saveDutySchedulesStore(store, roleId);

      logAuditEvent({
        category: 'duty',
        severity: 'warning',
        actorName: actorLabel,
        actorType: 'discord_bot',
        actorCode: actorDiscordId,
        roleId,
        roleName,
        isDestructive: true,
        action: `Discord Bot hủy ${cancelled.length} ca trực ngày ${dateVn}`,
        details: cancelled.map((c) => `${c.label} (trước đó: ${c.oldOwner})`).join(' | '),
        snapshot: prevSnapshot
          ? { kind: 'duty', dutyKind: 'hospital', date: dateKey, schedule: prevSnapshot }
          : null,
      });

      const filledCount = Object.keys(cleanSlots).length;
      return {
        ok: true,
        action: 'cancel',
        cancelled,
        reaction: '🗑️',
        embed: {
          color: 0xf43f5e,
          title: `🗑️ Đã hủy ca trực ngày ${dateVn} • ${roleName}`,
          description: [
            ...cancelled.map((c) => `• **${c.label}** — đã gỡ ~~${c.oldOwner}~~ *(hiện đã trống)*`),
            ...(alreadyEmpty.length ? [`\nℹ️ Vốn đang trống: ${alreadyEmpty.join(', ')}`] : []),
          ].join('\n'),
          footer: `Còn ${filledCount}/16 ca • Tự đồng bộ Quán Bar ngày ${barDateVn}`,
        },
      };
    }

    return { ok: false, action: 'ignore' };
  });
}

// ============================================================================
// INTERACTIVE 24H VIP DUTY PANEL BUILDERS & INTERACTION HANDLERS
// ============================================================================
export function encodeSlotsMask(slotIds = []) {
  let mask = 0;
  for (const id of slotIds) {
    const m = String(id || '').match(/^ca-(\d{1,2})$/);
    if (!m) continue;
    const num = Number(m[1]);
    if (num >= 1 && num <= 16) {
      mask |= 1 << (num - 1);
    }
  }
  return mask.toString(16).padStart(4, '0');
}

export function decodeSlotsMask(hexStr = '') {
  const mask = parseInt(String(hexStr || '0'), 16);
  if (Number.isNaN(mask) || mask <= 0) return [];
  const slots = [];
  for (let i = 0; i < 16; i++) {
    if (mask & (1 << i)) {
      slots.push(`ca-${i + 1}`);
    }
  }
  return slots;
}

function formatExpiryVn(expiresAtSec) {
  const vn = new Date(Number(expiresAtSec) * 1000 + 7 * 60 * 60 * 1000);
  const hh = String(vn.getUTCHours()).padStart(2, '0');
  const mm = String(vn.getUTCMinutes()).padStart(2, '0');
  const dd = String(vn.getUTCDate()).padStart(2, '0');
  const mo = String(vn.getUTCMonth() + 1).padStart(2, '0');
  return `${hh}:${mm} ${dd}/${mo}`;
}

export function buildInteractiveDutyPanelPayload({
  roleId,
  roleName,
  dateKey,
  dayEntry,
  expiresAtSec,
  expired = false,
}) {
  const dateVn = formatDateVn(dateKey);
  const barDateVn = formatDateVn(addDaysDateStr(dateKey, 7));
  const { text: scheduleText, filledCount } = buildScheduleOverviewText(dayEntry);
  const slotsMap = dayEntry?.slots || {};
  const expSec = Number(expiresAtSec) || Math.floor(Date.now() / 1000) + 24 * 3600;
  const isExpired = expired || Math.floor(Date.now() / 1000) > expSec;

  const headerLines = [
    '> 📌 **HƯỚNG DẪN ĐĂNG KÝ NHANH (Hiệu lực 24 giờ)**',
    '> • **Đăng ký ca:** Tích chọn 1 hoặc nhiều ca trống ở **Menu thả xuống** bên dưới → Chọn tên nhân sự là điền ngay!',
    '> • **Nguyên tắc:** Ai đăng ký trước là giữ ca đó (không bị đè mất ca).',
    '> • **Thay người / Hủy ca / Xem Bar:** Bấm trực tiếp các nút chức năng bên dưới.',
    '',
    `📆 **LỊCH TRỰC BỆNH VIỆN NGÀY ${dateVn}** (${filledCount}/16 ca)`,
    scheduleText,
  ];

  const embed = new EmbedBuilder()
    .setColor(isExpired ? 0x64748b : 0x10b981)
    .setAuthor({ name: `BỘ PHẬN QUẢN LÝ LỊCH TRỰC • ${roleName.toUpperCase()}` })
    .setTitle(`🏥 HỆ THỐNG ĐĂNG KÝ LỊCH TRỰC EMS • ${dateVn}`)
    .setDescription(headerLines.join('\n'))
    .setFooter({
      text: isExpired
        ? `⏰ Bảng này đã hết hiệu lực 24h • Gõ !lich để mở bảng mới`
        : `Đã điền ${filledCount}/16 ca • Hiệu lực tới ${formatExpiryVn(expSec)} • Tự đồng bộ Bar ${barDateVn}`,
    })
    .setTimestamp();

  // Row 1: Select menu of all 16 shifts for instant registration
  const options = DUTY_SHIFT_SLOTS.map((slot) => {
    const owners = Array.isArray(slotsMap[slot.id]) ? slotsMap[slot.id] : [];
    const occupied = owners.length > 0;
    const ownerPreview = owners.join(', ').slice(0, 45);
    return new StringSelectMenuOptionBuilder()
      .setLabel(
        occupied
          ? `🔒 Ca ${slot.number} (${slot.timeRange}) — ${ownerPreview}`
          : `⬜ Ca ${slot.number} (${slot.timeRange}) — Còn trống`
      )
      .setDescription(
        occupied
          ? `Đã có người trực (dùng nút Thay người nếu muốn đổi)`
          : `Bấm chọn để đăng ký ca ${slot.timeRange}`
      )
      .setValue(slot.id);
  });

  const shiftSelect = new StringSelectMenuBuilder()
    .setCustomId(`edp_rs|${roleId}|${dateKey}|${expSec}`)
    .setPlaceholder(
      isExpired
        ? '⏰ Bảng đã hết hạn 24h — Gõ !lich để mở bảng mới'
        : '📌 Tích chọn 1 hoặc nhiều ca trống cần ĐĂNG KÝ...'
    )
    .setMinValues(1)
    .setMaxValues(Math.min(6, options.length))
    .setDisabled(isExpired)
    .addOptions(options);

  const row1 = new ActionRowBuilder().addComponents(shiftSelect);

  // Row 2: 4 clean action buttons
  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`edp_br|${roleId}|${dateKey}|${expSec}`)
      .setLabel('Thay người')
      .setEmoji('🔄')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(isExpired),
    new ButtonBuilder()
      .setCustomId(`edp_bc|${roleId}|${dateKey}|${expSec}`)
      .setLabel('Hủy ca trực')
      .setEmoji('🗑️')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(isExpired),
    new ButtonBuilder()
      .setCustomId(`edp_bb|${roleId}|${dateKey}|${expSec}`)
      .setLabel('Lịch Quán Bar')
      .setEmoji('🍸')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`edp_bf|${roleId}|${dateKey}|${expSec}`)
      .setLabel('Làm mới')
      .setEmoji('⚡')
      .setStyle(ButtonStyle.Success)
      .setDisabled(isExpired)
  );

  const barDateKey = addDaysDateStr(dateKey, 7);
  // Row 3: 2 exact Web-format export buttons (Hospital & Bar +7 days)
  const row3 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`edp_xf|${roleId}|hospital|${dateKey}`)
      .setLabel(`Xuất khung BV (${dateVn.slice(0, 5)})`)
      .setEmoji('📋')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`edp_xf|${roleId}|bar|${barDateKey}`)
      .setLabel(`Xuất khung Bar (${barDateVn.slice(0, 5)})`)
      .setEmoji('📄')
      .setStyle(ButtonStyle.Secondary)
  );

  return { embeds: [embed], components: [row1, row2, row3] };
}

function buildPersonPickerMenu({ customId, rosterNames = [], placeholder }) {
  const uniqueNames = [];
  const seen = new Set();
  for (const n of rosterNames) {
    const clean = String(n || '').trim();
    if (!clean) continue;
    const k = clean.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    uniqueNames.push(clean);
    if (uniqueNames.length >= 24) break;
  }

  const options = uniqueNames.map((name, idx) =>
    new StringSelectMenuOptionBuilder()
      .setLabel(`${idx + 1}. ${name}`.slice(0, 100))
      .setDescription(`Chọn nhân sự ${name}`.slice(0, 100))
      .setValue(`name:${name.slice(0, 90)}`)
  );

  options.push(
    new StringSelectMenuOptionBuilder()
      .setLabel('✍️ Nhập tên khác / Thêm ghi chú riêng cho ca...')
      .setDescription('Mở khung điền tên Ingame bất kỳ + ghi chú (VD: vô trễ 5p)')
      .setValue('__custom__')
  );

  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(customId)
      .setPlaceholder(placeholder)
      .setMinValues(1)
      .setMaxValues(1)
      .addOptions(options)
  );
}

function buildDutyModal({ customId, title, defaultName = '', labelText = 'Tên Ingame người trực' }) {
  const modal = new ModalBuilder().setCustomId(customId).setTitle(title.slice(0, 45));
  const nameInput = new TextInputBuilder()
    .setCustomId('staff_name')
    .setLabel(labelText)
    .setStyle(TextInputStyle.Short)
    .setPlaceholder('VD: Ponie Sweetie, Fam Linhzz...')
    .setRequired(true)
    .setMaxLength(50);
  if (defaultName) nameInput.setValue(defaultName.slice(0, 50));

  const noteInput = new TextInputBuilder()
    .setCustomId('slot_note')
    .setLabel('Ghi chú riêng cho ca (tùy chọn)')
    .setStyle(TextInputStyle.Short)
    .setPlaceholder('VD: vô trễ 5p, nhận trực thay... (chỉ hiện trên ca)')
    .setRequired(false)
    .setMaxLength(150);

  modal.addComponents(
    new ActionRowBuilder().addComponents(nameInput),
    new ActionRowBuilder().addComponents(noteInput)
  );
  return modal;
}

async function refreshPanelMessageInPlace(channel, panelMsgId, { roleId, roleName, dateKey, expiresAtSec }) {
  if (!channel || !panelMsgId) return;
  try {
    const msg = await channel.messages.fetch(panelMsgId).catch(() => null);
    if (!msg) return;
    const store = await getDutySchedulesStore(true, roleId);
    const dayEntry = store.hospital?.[dateKey] || null;
    const payload = buildInteractiveDutyPanelPayload({
      roleId,
      roleName,
      dateKey,
      dayEntry,
      expiresAtSec,
    });
    await msg.edit(payload).catch(() => {});
  } catch {
    // Ignore if original message was deleted
  }
}

function checkInteractionManageOverride(interaction, managerIds = []) {
  if (!Array.isArray(managerIds) || managerIds.length === 0) return true;
  if (managerIds.includes(interaction.user?.id)) return true;
  const memberRoles = interaction.member?.roles;
  if (memberRoles?.cache) {
    for (const rid of managerIds) {
      if (memberRoles.cache.has(rid)) return true;
    }
  } else if (Array.isArray(memberRoles)) {
    for (const rid of managerIds) {
      if (memberRoles.includes(rid)) return true;
    }
  }
  return false;
}

async function handleDiscordInteraction(interaction) {
  try {
    const cid = String(interaction?.customId || '');
    if (!cid.startsWith('edp_')) return;

    const parts = cid.split('|');
    const kind = parts[0];
    const roleId = parts[1] || 'default';
    const dateKey = parts[2] || getTodayVnDateStr();
    const displayName =
      interaction.member?.displayName || interaction.user?.globalName || interaction.user?.username || '';
    const actorTag = `${displayName} (@${interaction.user?.username || interaction.user?.id})`;

    // STEP 0 (5ms INSTANT MODAL PATHS — MUST run BEFORE any Supabase call so Discord 3s ACK NEVER expires!)
    if (interaction.isStringSelectMenu() && (kind === 'edp_rp' || kind === 'edp_tp')) {
      const picked = interaction.values?.[0] || '';
      if (picked === '__custom__') {
        const panelMsgId = parts[3] || '';
        const maskHex = parts[4] || '0000';
        const expSec = Number(parts[5]) || Math.floor(Date.now() / 1000) + 24 * 3600;
        const isReplace = kind === 'edp_tp';
        const modal = buildDutyModal({
          customId: `${isReplace ? 'edp_mt' : 'edp_mr'}|${roleId}|${dateKey}|${panelMsgId}|${maskHex}|${expSec}`,
          title: isReplace
            ? `Thay người trực ${formatDateVn(dateKey)}`
            : `Đăng ký trực ngày ${formatDateVn(dateKey)}`,
          defaultName: isReplace ? '' : displayName,
          labelText: isReplace ? 'Tên Ingame người trực MỚI' : 'Tên Ingame người trực',
        });
        await interaction.showModal(modal);
        return;
      }
    }
    if (interaction.isButton() && (kind === 'edp_omr' || kind === 'edp_omt')) {
      const panelMsgId = parts[3] || '';
      const maskHex = parts[4] || '0000';
      const expSec = Number(parts[5]) || Math.floor(Date.now() / 1000) + 24 * 3600;
      const isReplace = kind === 'edp_omt';
      const modal = buildDutyModal({
        customId: `${isReplace ? 'edp_mt' : 'edp_mr'}|${roleId}|${dateKey}|${panelMsgId}|${maskHex}|${expSec}`,
        title: isReplace
          ? `Thay người trực ${formatDateVn(dateKey)}`
          : `Đăng ký trực ngày ${formatDateVn(dateKey)}`,
        defaultName: isReplace ? '' : displayName,
        labelText: isReplace ? 'Tên Ingame người trực MỚI' : 'Tên Ingame người trực',
      });
      await interaction.showModal(modal);
      return;
    }

    // STEP 1 (50ms INSTANT ACK — eliminates Discord's 3-second "không phản hồi kịp thời" error 100%!)
    const isInPlaceUpdate =
      kind === 'edp_bf' ||
      kind === 'edp_rp' ||
      kind === 'edp_ts' ||
      kind === 'edp_tp' ||
      kind === 'edp_cs';

    if (isInPlaceUpdate) {
      await interaction.deferUpdate();
    } else {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    }

    const sendDone = (payload) => interaction.editReply(payload);

    // Now safely fetch latest Supabase config, roles & Excel roster with zero 3s deadline pressure!
    const [cfg, rolesStore, roleDb] = await Promise.all([
      getDiscordBotConfig(false),
      getRolesStore(false),
      readDbForRoleAsync(roleId, true),
    ]);
    if (!cfg.enabled) {
      await sendDone({
        content: '⚠️ Bot Discord AI đang tạm tắt trong `/admin`.',
        embeds: [],
        components: [],
      }).catch(() => {});
      return;
    }

    const roleObj = (rolesStore.roles || []).find((r) => r.id === roleId) || {
      id: roleId,
      name: 'Khoa',
    };
    const rosterNames = Array.isArray(roleDb?.excelFilter?.names) ? roleDb.excelFilter.names : [];
    const canManageOverride = checkInteractionManageOverride(interaction, cfg.managerDiscordIds);

    // 1. Panel-level 24h expiry check (except Bar viewer button `edp_bb`)
    if (kind === 'edp_rs' || kind === 'edp_br' || kind === 'edp_bc' || kind === 'edp_bf') {
      const expSec = Number(parts[3]) || 0;
      if (expSec > 0 && Math.floor(Date.now() / 1000) > expSec) {
        const store = await getDutySchedulesStore(true, roleId);
        const expiredPayload = buildInteractiveDutyPanelPayload({
          roleId,
          roleName: roleObj.name,
          dateKey,
          dayEntry: store.hospital?.[dateKey] || null,
          expiresAtSec: expSec,
          expired: true,
        });
        if (kind === 'edp_bf') {
          await sendDone(expiredPayload).catch(() => {});
        } else {
          await interaction.message?.edit(expiredPayload).catch(() => {});
          await sendDone({
            content: '⏰ Bảng đăng ký này đã hết hiệu lực **24 giờ**. Hãy gõ **`!lich`** để mở bảng mới nhé!',
          }).catch(() => {});
        }
        return;
      }
    }

    // ---- A0. BUTTON: QUICK BXH ĐIỂM / BXH TIME ONLINE (`edp_rk|roleId|pts/time|rangeOrDate`) ----
    if (interaction.isButton() && kind === 'edp_rk') {
      const rankType = parts[2] === 'time' ? 'time' : 'pts';
      const rangeToken = String(parts[3] || 'latest');
      const explicitDate = /^\d{4}-\d{2}-\d{2}$/.test(rangeToken) ? rangeToken : '';
      const argText = explicitDate ? '' : rangeToken;
      const report =
        rankType === 'time'
          ? await buildTimeOnlineRankingEmbed({
              roleId,
              roleName: roleObj.name,
              argText,
              explicitDate,
            })
          : await buildPointsRankingEmbed({
              roleId,
              roleName: roleObj.name,
              argText,
              explicitDate,
            });
      await sendDone({
        embeds: [report.embed],
        files: report.attachment ? [report.attachment] : [],
      });
      return;
    }

    // ---- A1. BUTTON: EXPORT EXACT WEB DUTY FORM (`edp_xf|roleId|hospital/bar|dateKey`) ----
    if (interaction.isButton() && kind === 'edp_xf') {
      const formKind = parts[2] === 'bar' ? 'bar' : 'hospital';
      const targetDate = parts[3] || getTodayVnDateStr();
      const exported = await generateDutyFormExport({
        roleId,
        roleName: roleObj.name,
        kind: formKind,
        dateKey: targetDate,
      });
      await sendDone({
        content: `📋 **Khung lịch chuẩn Web (${exported.filledCount}/16 ca • ${exported.originNote})**:\n\`\`\`\n${exported.formText}\n\`\`\``,
      });
      return;
    }

    // ---- A. BUTTON: REFRESH PANEL ----
    if (interaction.isButton() && kind === 'edp_bf') {
      const expSec = Number(parts[3]) || Math.floor(Date.now() / 1000) + 24 * 3600;
      const store = await getDutySchedulesStore(true, roleId);
      const payload = buildInteractiveDutyPanelPayload({
        roleId,
        roleName: roleObj.name,
        dateKey,
        dayEntry: store.hospital?.[dateKey] || null,
        expiresAtSec: expSec,
      });
      await sendDone(payload);
      return;
    }

    // ---- B. BUTTON: VIEW BAR SCHEDULE (+7 DAYS FROM THIS HOSPITAL DATE) ----
    if (interaction.isButton() && kind === 'edp_bb') {
      const barDateKey = addDaysDateStr(dateKey, 7);
      const res = await executeDutyBotAction({
        roleId,
        roleName: roleObj.name,
        parsed: { action: 'bar_schedule', dateKey: barDateKey, slots: [] },
        actorDiscordTag: actorTag,
        actorDiscordId: interaction.user?.id || '',
      });
      const embed = new EmbedBuilder()
        .setColor(res.embed.color)
        .setTitle(res.embed.title)
        .setDescription(res.embed.description)
        .setFooter({ text: res.embed.footer })
        .setTimestamp();
      await sendDone({ embeds: [embed] });
      return;
    }

    // ---- C. SELECT MENU ON PANEL: REGISTER SHIFT(S) -> SHOW EXCEL PERSON PICKER ----
    if (interaction.isStringSelectMenu() && kind === 'edp_rs') {
      const expSec = Number(parts[3]) || Math.floor(Date.now() / 1000) + 24 * 3600;
      const selectedSlots = (interaction.values || []).filter((id) => SLOT_BY_ID.has(id));
      const store = await getDutySchedulesStore(true, roleId);
      const slotsMap = store.hospital?.[dateKey]?.slots || {};

      const emptyOnes = selectedSlots.filter((id) => !(slotsMap[id]?.length > 0));
      const takenOnes = selectedSlots.filter((id) => slotsMap[id]?.length > 0);
      if (emptyOnes.length === 0) {
        const msgLines = takenOnes.map((id) => {
          const s = SLOT_BY_ID.get(id);
          return `• **${s.label}** đã có **${slotsMap[id].join(', ')}** đăng ký trước`;
        });
        await sendDone({
          content: `⛔ **Các ca bạn vừa chọn đã có người đăng ký trước!**\n${msgLines.join('\n')}\n💡 Nếu muốn đổi người, hãy bấm nút **🔄 Thay người** trên bảng nhé!`,
        });
        return;
      }

      const maskHex = encodeSlotsMask(emptyOnes);
      const panelMsgId = interaction.message?.id || '0';
      const labelsText = emptyOnes.map((id) => SLOT_BY_ID.get(id)?.label).join(', ');
      const warnTaken =
        takenOnes.length > 0
          ? `\n⚠️ *(Đã bỏ qua ${takenOnes.length} ca đã có người trực)*`
          : '';

      if (rosterNames.length > 0) {
        const row = buildPersonPickerMenu({
          customId: `edp_rp|${roleId}|${dateKey}|${panelMsgId}|${maskHex}|${expSec}`,
          rosterNames,
          placeholder: '👤 Chọn tên nhân sự đăng ký vào ca vừa chọn...',
        });
        await sendDone({
          content: `✅ Bạn đã chọn: **${labelsText}** (ngày **${formatDateVn(dateKey)}**)${warnTaken}\n👇 Chọn **tên người trực** bên dưới để điền ngay lập tức:`,
          components: [row],
        });
      } else {
        const btnRow = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId(`edp_omr|${roleId}|${dateKey}|${panelMsgId}|${maskHex}|${expSec}`)
            .setLabel('✍️ Nhập tên đăng ký ca')
            .setStyle(ButtonStyle.Primary)
        );
        await sendDone({
          content: `✅ Bạn đã chọn: **${labelsText}** (ngày **${formatDateVn(dateKey)}**)${warnTaken}\n👇 Bấm nút bên dưới để nhập tên người trực:`,
          components: [btnRow],
        });
      }
      return;
    }

    // ---- D. EPHEMERAL PERSON PICKER FOR REGISTER ----
    if (interaction.isStringSelectMenu() && kind === 'edp_rp') {
      const panelMsgId = parts[3] || '';
      const maskHex = parts[4] || '0000';
      const expSec = Number(parts[5]) || Math.floor(Date.now() / 1000) + 24 * 3600;
      const picked = interaction.values?.[0] || '';
      const staffName = picked.startsWith('name:') ? picked.slice(5) : picked;
      const slots = decodeSlotsMask(maskHex);

      const res = await executeDutyBotAction({
        roleId,
        roleName: roleObj.name,
        parsed: { action: 'register', dateKey, slots, staffName, note: '' },
        actorDiscordTag: actorTag,
        actorDiscordId: interaction.user?.id || '',
        canManageOverride,
        rawMessage: `[Panel chọn ca] ${staffName} (${slots.join(',')})`,
      });
      botState.messagesHandled += 1;
      botState.lastEventSummary = `${roleObj.name} • ${displayName}: panel_register (${staffName})`;

      const embed = new EmbedBuilder()
        .setColor(res.embed?.color || 0x10b981)
        .setTitle(res.embed?.title || 'Kết quả đăng ký')
        .setDescription(res.embed?.description || '')
        .setFooter({ text: res.embed?.footer || roleObj.name });

      await Promise.allSettled([
        sendDone({ content: null, embeds: [embed], components: [] }),
        refreshPanelMessageInPlace(interaction.channel, panelMsgId, {
          roleId,
          roleName: roleObj.name,
          dateKey,
          expiresAtSec: expSec,
        }),
      ]);
      return;
    }

    // ---- E. MODAL SUBMIT: REGISTER ----
    if (interaction.isModalSubmit() && kind === 'edp_mr') {
      const panelMsgId = parts[3] || '';
      const maskHex = parts[4] || '0000';
      const expSec = Number(parts[5]) || Math.floor(Date.now() / 1000) + 24 * 3600;
      const rawName = interaction.fields.getTextInputValue('staff_name') || '';
      const rawNote = interaction.fields.getTextInputValue('slot_note') || '';
      const staffName = resolveRosterName(rawName, rosterNames);
      const slots = decodeSlotsMask(maskHex);

      const res = await executeDutyBotAction({
        roleId,
        roleName: roleObj.name,
        parsed: { action: 'register', dateKey, slots, staffName, note: rawNote.trim() },
        actorDiscordTag: actorTag,
        actorDiscordId: interaction.user?.id || '',
        canManageOverride,
        rawMessage: `[Panel Modal] ${staffName} (${slots.join(',')})`,
      });
      botState.messagesHandled += 1;
      botState.lastEventSummary = `${roleObj.name} • ${displayName}: modal_register (${staffName})`;

      const embed = new EmbedBuilder()
        .setColor(res.embed?.color || 0x10b981)
        .setTitle(res.embed?.title || 'Kết quả đăng ký')
        .setDescription(res.embed?.description || '')
        .setFooter({ text: res.embed?.footer || roleObj.name });

      await Promise.allSettled([
        sendDone({ embeds: [embed] }),
        refreshPanelMessageInPlace(interaction.channel, panelMsgId, {
          roleId,
          roleName: roleObj.name,
          dateKey,
          expiresAtSec: expSec,
        }),
      ]);
      return;
    }

    // ---- F. BUTTON: REPLACE PERSON -> STEP 1 PICK SHIFT ----
    if (interaction.isButton() && kind === 'edp_br') {
      if (!canManageOverride) {
        await sendDone({
          content: '🔒 Admin đã giới hạn quyền **Thay người** cho danh sách Quản lý trong `/admin`.',
        });
        return;
      }
      const expSec = Number(parts[3]) || Math.floor(Date.now() / 1000) + 24 * 3600;
      const panelMsgId = interaction.message?.id || '0';
      const store = await getDutySchedulesStore(true, roleId);
      const slotsMap = store.hospital?.[dateKey]?.slots || {};

      const options = DUTY_SHIFT_SLOTS.map((slot) => {
        const owners = Array.isArray(slotsMap[slot.id]) ? slotsMap[slot.id] : [];
        return new StringSelectMenuOptionBuilder()
          .setLabel(
            owners.length > 0
              ? `🔄 Ca ${slot.number} (${slot.timeRange}) — Đang trực: ${owners.join(', ').slice(0, 40)}`
              : `⬜ Ca ${slot.number} (${slot.timeRange}) — Đang trống`
          )
          .setValue(slot.id);
      });

      const row = new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`edp_ts|${roleId}|${dateKey}|${panelMsgId}|${expSec}`)
          .setPlaceholder('🔄 Chọn ca muốn THAY NGƯỜI TRỰC...')
          .setMinValues(1)
          .setMaxValues(Math.min(4, options.length))
          .addOptions(options)
      );

      await sendDone({
        content: `🔄 **Thay người trực ngày ${formatDateVn(dateKey)}** — Bước 1: Chọn ca cần thay:`,
        components: [row],
      });
      return;
    }

    // ---- G. REPLACE STEP 2: PICK NEW PERSON FROM EXCEL ----
    if (interaction.isStringSelectMenu() && kind === 'edp_ts') {
      const panelMsgId = parts[3] || '';
      const expSec = Number(parts[4]) || Math.floor(Date.now() / 1000) + 24 * 3600;
      const selectedSlots = (interaction.values || []).filter((id) => SLOT_BY_ID.has(id));
      const maskHex = encodeSlotsMask(selectedSlots);
      const labelsText = selectedSlots.map((id) => SLOT_BY_ID.get(id)?.label).join(', ');

      if (rosterNames.length > 0) {
        const row = buildPersonPickerMenu({
          customId: `edp_tp|${roleId}|${dateKey}|${panelMsgId}|${maskHex}|${expSec}`,
          rosterNames,
          placeholder: '👤 Chọn tên người trực MỚI...',
        });
        await sendDone({
          content: `🔄 Đang thay người cho **${labelsText}** (ngày **${formatDateVn(dateKey)}**)\n👇 Bước 2: Chọn **tên nhân sự mới** bên dưới:`,
          components: [row],
        });
      } else {
        const btnRow = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId(`edp_omt|${roleId}|${dateKey}|${panelMsgId}|${maskHex}|${expSec}`)
            .setLabel('✍️ Nhập tên người trực MỚI')
            .setStyle(ButtonStyle.Primary)
        );
        await sendDone({
          content: `🔄 Đang thay người cho **${labelsText}** (ngày **${formatDateVn(dateKey)}**)\n👇 Bấm nút bên dưới để nhập tên người trực mới:`,
          components: [btnRow],
        });
      }
      return;
    }

    // ---- H. REPLACE STEP 3: APPLY SELECTED NEW PERSON ----
    if (interaction.isStringSelectMenu() && kind === 'edp_tp') {
      const panelMsgId = parts[3] || '';
      const maskHex = parts[4] || '0000';
      const expSec = Number(parts[5]) || Math.floor(Date.now() / 1000) + 24 * 3600;
      const picked = interaction.values?.[0] || '';
      const newStaffName = picked.startsWith('name:') ? picked.slice(5) : picked;
      const slots = decodeSlotsMask(maskHex);

      const res = await executeDutyBotAction({
        roleId,
        roleName: roleObj.name,
        parsed: { action: 'replace', dateKey, slots, staffName: newStaffName, note: '' },
        actorDiscordTag: actorTag,
        actorDiscordId: interaction.user?.id || '',
        canManageOverride,
        rawMessage: `[Panel Thay người] -> ${newStaffName} (${slots.join(',')})`,
      });
      botState.messagesHandled += 1;
      botState.lastEventSummary = `${roleObj.name} • ${displayName}: panel_replace (${newStaffName})`;

      const embed = new EmbedBuilder()
        .setColor(res.embed?.color || 0x3b82f6)
        .setTitle(res.embed?.title || 'Đã thay người trực')
        .setDescription(res.embed?.description || '')
        .setFooter({ text: res.embed?.footer || roleObj.name });

      await Promise.allSettled([
        sendDone({ content: null, embeds: [embed], components: [] }),
        refreshPanelMessageInPlace(interaction.channel, panelMsgId, {
          roleId,
          roleName: roleObj.name,
          dateKey,
          expiresAtSec: expSec,
        }),
      ]);
      return;
    }

    // ---- I. MODAL SUBMIT: REPLACE ----
    if (interaction.isModalSubmit() && kind === 'edp_mt') {
      const panelMsgId = parts[3] || '';
      const maskHex = parts[4] || '0000';
      const expSec = Number(parts[5]) || Math.floor(Date.now() / 1000) + 24 * 3600;
      const rawName = interaction.fields.getTextInputValue('staff_name') || '';
      const rawNote = interaction.fields.getTextInputValue('slot_note') || '';
      const newStaffName = resolveRosterName(rawName, rosterNames);
      const slots = decodeSlotsMask(maskHex);

      const res = await executeDutyBotAction({
        roleId,
        roleName: roleObj.name,
        parsed: { action: 'replace', dateKey, slots, staffName: newStaffName, note: rawNote.trim() },
        actorDiscordTag: actorTag,
        actorDiscordId: interaction.user?.id || '',
        canManageOverride,
        rawMessage: `[Panel Modal Thay] -> ${newStaffName} (${slots.join(',')})`,
      });
      botState.messagesHandled += 1;
      botState.lastEventSummary = `${roleObj.name} • ${displayName}: modal_replace (${newStaffName})`;

      const embed = new EmbedBuilder()
        .setColor(res.embed?.color || 0x3b82f6)
        .setTitle(res.embed?.title || 'Đã thay người trực')
        .setDescription(res.embed?.description || '')
        .setFooter({ text: res.embed?.footer || roleObj.name });

      await Promise.allSettled([
        sendDone({ embeds: [embed] }),
        refreshPanelMessageInPlace(interaction.channel, panelMsgId, {
          roleId,
          roleName: roleObj.name,
          dateKey,
          expiresAtSec: expSec,
        }),
      ]);
      return;
    }

    // ---- J. BUTTON: CANCEL SHIFT -> PICK OCCUPIED SHIFT(S) ----
    if (interaction.isButton() && kind === 'edp_bc') {
      if (!canManageOverride) {
        await sendDone({
          content: '🔒 Admin đã giới hạn quyền **Hủy ca** cho danh sách Quản lý trong `/admin`.',
        });
        return;
      }
      const expSec = Number(parts[3]) || Math.floor(Date.now() / 1000) + 24 * 3600;
      const panelMsgId = interaction.message?.id || '0';
      const store = await getDutySchedulesStore(true, roleId);
      const slotsMap = store.hospital?.[dateKey]?.slots || {};

      const occupiedSlots = DUTY_SHIFT_SLOTS.filter((s) => slotsMap[s.id]?.length > 0);
      if (occupiedSlots.length === 0) {
        await sendDone({
          content: `ℹ️ Lịch trực ngày **${formatDateVn(dateKey)}** hiện chưa có ca nào đăng ký để hủy.`,
        });
        return;
      }

      const options = occupiedSlots.map((slot) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(`🗑️ Ca ${slot.number} (${slot.timeRange}) — ${slotsMap[slot.id].join(', ').slice(0, 45)}`)
          .setDescription('Bấm chọn để hủy ca trực này')
          .setValue(slot.id)
      );

      const row = new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`edp_cs|${roleId}|${dateKey}|${panelMsgId}|${expSec}`)
          .setPlaceholder('🗑️ Chọn 1 hoặc nhiều ca muốn HỦY...')
          .setMinValues(1)
          .setMaxValues(Math.min(6, options.length))
          .addOptions(options)
      );

      await sendDone({
        content: `🗑️ **Hủy ca trực ngày ${formatDateVn(dateKey)}** — Chọn ca cần hủy bên dưới:`,
        components: [row],
      });
      return;
    }

    // ---- K. CANCEL SHIFT SELECT SUBMIT ----
    if (interaction.isStringSelectMenu() && kind === 'edp_cs') {
      const panelMsgId = parts[3] || '';
      const expSec = Number(parts[4]) || Math.floor(Date.now() / 1000) + 24 * 3600;
      const selectedSlots = (interaction.values || []).filter((id) => SLOT_BY_ID.has(id));

      const res = await executeDutyBotAction({
        roleId,
        roleName: roleObj.name,
        parsed: { action: 'cancel', dateKey, slots: selectedSlots, staffName: '', note: '' },
        actorDiscordTag: actorTag,
        actorDiscordId: interaction.user?.id || '',
        canManageOverride,
        rawMessage: `[Panel Hủy ca] (${selectedSlots.join(',')})`,
      });
      botState.messagesHandled += 1;
      botState.lastEventSummary = `${roleObj.name} • ${displayName}: panel_cancel (${selectedSlots.join(',')})`;

      const embed = new EmbedBuilder()
        .setColor(res.embed?.color || 0xf43f5e)
        .setTitle(res.embed?.title || 'Đã hủy ca trực')
        .setDescription(res.embed?.description || '')
        .setFooter({ text: res.embed?.footer || roleObj.name });

      await Promise.allSettled([
        sendDone({ content: null, embeds: [embed], components: [] }),
        refreshPanelMessageInPlace(interaction.channel, panelMsgId, {
          roleId,
          roleName: roleObj.name,
          dateKey,
          expiresAtSec: expSec,
        }),
      ]);
    }
  } catch (err) {
    console.error('[DiscordDutyBot] Lỗi xử lý tương tác nút/menu:', err?.message || err);
    if (interaction.deferred || interaction.replied) {
      await interaction
        .editReply({
          content: '⚠️ Có lỗi nhỏ khi xử lý thao tác. Hãy bấm **Làm mới** trên bảng rồi thử lại nhé!',
          embeds: [],
          components: [],
        })
        .catch(() => {});
    } else {
      await interaction
        .reply({
          content: '⚠️ Có lỗi nhỏ khi xử lý thao tác. Hãy bấm **Làm mới** trên bảng rồi thử lại nhé!',
          flags: MessageFlags.Ephemeral,
        })
        .catch(() => {});
    }
  }
}

// ============================================================================
// DISCORD.JS LIVE CLIENT RUNTIME MANAGER
// ============================================================================
let discordClient = null;
let botState = {
  status: 'stopped', // 'stopped' | 'connecting' | 'online' | 'error'
  botTag: '',
  botId: '',
  guildCount: 0,
  lastError: '',
  connectedAt: '',
  connectingStartedAt: 0,
  messagesHandled: 0,
  lastEventSummary: '',
};

let lastRuntimeSyncAt = 0;
function publishBotRuntimeToCloud(force = false) {
  if (String(process.env.DISABLE_DISCORD_BOT || '').trim() === '1') return;
  const now = Date.now();
  if (!force && now - lastRuntimeSyncAt < 30 * 1000) return;
  lastRuntimeSyncAt = now;
  const payload = {
    status: botState.status,
    botTag: botState.botTag,
    botId: botState.botId,
    guildCount: discordClient?.isReady() ? discordClient.guilds.cache.size : botState.guildCount,
    lastError: botState.lastError,
    connectedAt: botState.connectedAt,
    messagesHandled: botState.messagesHandled,
    lastEventSummary: botState.lastEventSummary,
    workerUrl: String(process.env.RENDER_EXTERNAL_URL || '').trim(),
    heartbeatAt: new Date().toISOString(),
  };
  syncSettingToSupabase('discord_bot_runtime', payload).catch(() => {});
}

export async function getDiscordBotStatusAsync() {
  if (String(process.env.DISABLE_DISCORD_BOT || '').trim() === '1') {
    const client = getSupabaseClient();
    if (client) {
      try {
        const { data } = await client
          .from('ems_settings')
          .select('value')
          .eq('key', 'discord_bot_runtime')
          .maybeSingle();
        if (data?.value && typeof data.value === 'object') {
          const v = data.value;
          const ageMs = v.heartbeatAt ? Date.now() - new Date(v.heartbeatAt).getTime() : 999999;
          const fresh = !Number.isNaN(ageMs) && ageMs < 10 * 60 * 1000;
          return {
            status: fresh ? v.status || 'online' : 'stopped',
            botTag: v.botTag ? `${v.botTag} • Bot Worker` : 'Bot Worker',
            botId: v.botId || '',
            guildCount: Number(v.guildCount) || 0,
            lastError: fresh ? v.lastError || '' : '',
            connectedAt: v.connectedAt || '',
            messagesHandled: Number(v.messagesHandled) || 0,
            lastEventSummary: v.lastEventSummary || '',
            workerMode: true,
          };
        }
      } catch {
        // fallback below
      }
    }
    return {
      status: 'online',
      botTag: 'Bot Worker riêng (Frankfurt)',
      botId: '',
      guildCount: 0,
      lastError: '',
      connectedAt: '',
      messagesHandled: 0,
      lastEventSummary: '',
      workerMode: true,
    };
  }
  return getDiscordBotStatus();
}

export function getDiscordBotStatus() {
  return {
    ...botState,
    guildCount: discordClient?.isReady() ? discordClient.guilds.cache.size : botState.guildCount,
  };
}

export async function stopDiscordDutyBot() {
  const existing = discordClient;
  discordClient = null;
  if (existing) {
    try {
      await existing.destroy();
    } catch {
      // ignore
    }
  }
  botState = {
    ...botState,
    status: 'stopped',
    botTag: '',
    botId: '',
    guildCount: 0,
    connectedAt: '',
    connectingStartedAt: 0,
  };
}

function checkCanManageOverride(message, managerIds = []) {
  if (!Array.isArray(managerIds) || managerIds.length === 0) return true;
  if (managerIds.includes(message.author?.id)) return true;
  const memberRoles = message.member?.roles?.cache;
  if (memberRoles) {
    for (const rid of managerIds) {
      if (memberRoles.has(rid)) return true;
    }
  }
  return false;
}

async function handleIncomingDiscordMessage(message) {
  try {
    if (!message || message.author?.bot || !message.channelId) return;
    const content = String(message.content || '').trim();
    if (!content) return;

    const cfg = await getDiscordBotConfig(false);
    if (!cfg.enabled) return;

    // Look up which EMS Role owns this Discord Channel ID across ALL 3 Bot input channel types!
    const rolesStore = await getRolesStore(false);
    const channelId = sanitizeDiscordChannelId(message.channelId);
    if (!channelId) return;

    const allRoles = rolesStore.roles || [];
    const scanRole = allRoles.find(
      (r) => sanitizeDiscordChannelId(r.discordScanInputChannelId) === channelId
    );
    const scanResultRole = allRoles.find(
      (r) => sanitizeDiscordChannelId(r.discordScanResultChannelId) === channelId
    );
    const timeRole = allRoles.find(
      (r) => sanitizeDiscordChannelId(r.discordRankChannelId) === channelId
    );
    const pointsRole = allRoles.find(
      (r) => sanitizeDiscordChannelId(r.discordPointsChannelId) === channelId
    );
    const dutyRole = allRoles.find(
      (r) => sanitizeDiscordChannelId(r.discordDutyChannelId) === channelId
    );

    if (!scanRole && !scanResultRole && !timeRole && !pointsRole && !dutyRole) return;

    const authorDisplayName =
      message.member?.displayName || message.author?.globalName || message.author?.username || '';
    const strippedMention = content.replace(/^<@!?\d+>\s*/g, '').trim();

    // 0. FULL SUMMARY COMMAND (!tong / !tongket / !full / !baocao) in #log-ai, #top-online, or #điểm
    const summaryRole = scanResultRole || timeRole || pointsRole;
    if (summaryRole) {
      const tongMatch = strippedMention.match(/^([!\/])(tong|tongket|full|baocao)\b([\s\S]*)$/i);
      if (tongMatch) {
        const rest = String(tongMatch[3] || '').trim();
        botState.messagesHandled += 1;
        botState.lastEventSummary = `${summaryRole.name} • ${authorDisplayName}: !tong`;
        await message.react('📊').catch(() => {});
        const report = await buildFullSummaryReport({
          roleId: summaryRole.id,
          roleName: summaryRole.name,
          argText: rest,
        });
        await message
          .reply({
            embeds: report.embeds,
            files: report.files,
            components: report.components,
            allowedMentions: { repliedUser: false },
          })
          .catch(() => {});
        return;
      }
      if (
        scanResultRole &&
        !timeRole &&
        !pointsRole &&
        !dutyRole &&
        !scanRole &&
        /^[!\/](help|huongdan|hd)\b/i.test(strippedMention)
      ) {
        await message.reply(
          '📊 **Kênh Kết Quả AI (`#log-ai`)**: Dùng **`!tong`** (ngày mới nhất), **`!tong 30/12`**, **`!tong 28/12-3/1`**, **`!tong 7ngay`**, hoặc **`!tong tatca`** để xem báo cáo tổng hợp FULL tất cả nhân sự *(thêm chữ `excel` cuối lệnh khi muốn xuất file `.xlsx`)*!'
        );
        return;
      }
    }

    // 1. DEDICATED AI VIDEO / IMAGE SCAN CHANNEL (!quet [DD/MM])
    if (scanRole) {
      const quetMatch = strippedMention.match(/^([!\/])(quet|scan|ai)\b([\s\S]*)$/i);
      if (quetMatch) {
        const rest = String(quetMatch[3] || '').trim();
        const { dateKey, explicitDateFound } = extractDateFromText(rest);
        botState.messagesHandled += 1;
        botState.lastEventSummary = `${scanRole.name} • ${authorDisplayName}: !quet`;
        await handleDiscordScanCommand({
          message,
          role: scanRole,
          explicitDate: explicitDateFound ? dateKey : '',
          botConfig: cfg,
          discordClient,
        });
        return;
      }
      if (/^[!\/](help|huongdan|hd)\b/i.test(strippedMention) && !dutyRole && !timeRole && !pointsRole) {
        await message.reply(
          '🤖 **Kênh Quét Video / Ảnh AI**: Hãy đính kèm file **Video MP4 / Ảnh** (hoặc dán **link Google Drive**, hoặc **Reply** vào tin nhắn có video) kèm lệnh **`!quet`** hoặc **`!quet DD/MM`**!'
        );
        return;
      }
    }

    // 2A. DEDICATED POINTS CHECK CHANNEL (#điểm — discordPointsChannelId)
    //     !diem / !kt / !check = Exact Excel STT order (NO top sort, NO auto CSV!).
    //     !csv / !excel / !xuatcsv / !xuatexcel = On-demand CSV in exact Excel STT order for instant copy!
    //     !bxhdiem / !topdiem = Optional Top high->low ranking.
    if (pointsRole) {
      const ptsCmd = strippedMention.match(
        /^([!\/])(bxhdiem|topdiem|diem|kiemtra|check|kt|xuatcsv|xuatexcel|csvdiem|exceldiem|csv|excel|xuatfile|bxh|top|help|huongdan|hd)\b([\s\S]*)$/i
      );
      if (ptsCmd) {
        const kw = ptsCmd[2].toLowerCase();
        const rest = String(ptsCmd[3] || '').trim();
        botState.messagesHandled += 1;
        botState.lastEventSummary = `${pointsRole.name} • ${authorDisplayName}: !${kw}`;

        if (kw === 'help' || kw === 'huongdan' || kw === 'hd' || kw === 'bxh' || kw === 'top') {
          await message.react('📋').catch(() => {});
          await message
            .reply({
              embeds: [buildPointsChannelHelpEmbed({ roleName: pointsRole.name })],
              allowedMentions: { repliedUser: false },
            })
            .catch(() => {});
          return;
        }
        if (
          kw === 'xuatcsv' ||
          kw === 'xuatexcel' ||
          kw === 'csvdiem' ||
          kw === 'exceldiem' ||
          kw === 'csv' ||
          kw === 'excel' ||
          kw === 'xuatfile'
        ) {
          await message.react('📥').catch(() => {});
          const report = await buildPointsCsvExport({
            roleId: pointsRole.id,
            roleName: pointsRole.name,
            argText: rest,
          });
          await message
            .reply({
              ...(report.content ? { content: report.content } : {}),
              ...(report.embed ? { embeds: [report.embed] } : {}),
              files: report.attachment ? [report.attachment] : [],
              allowedMentions: { repliedUser: false },
            })
            .catch(() => {});
          return;
        }
        if (kw === 'diem' || kw === 'kiemtra' || kw === 'check' || kw === 'kt') {
          const explicitCsv = /\b(?:csv|excel|xuatfile|file)\b/i.test(stripAccents(rest));
          await message.react(explicitCsv ? '📥' : '📋').catch(() => {});
          const report = await buildPointsCheckEmbed({
            roleId: pointsRole.id,
            roleName: pointsRole.name,
            argText: rest,
            includeCsv: explicitCsv,
          });
          await message
            .reply({
              embeds: [report.embed],
              files: report.attachment ? [report.attachment] : [],
              allowedMentions: { repliedUser: false },
            })
            .catch(() => {});
          return;
        }
        if (kw === 'bxhdiem' || kw === 'topdiem') {
          const explicitCsv = /\b(?:csv|excel|xuatfile|file)\b/i.test(stripAccents(rest));
          await message.react(explicitCsv ? '📥' : '🏆').catch(() => {});
          const report = await buildPointsRankingEmbed({
            roleId: pointsRole.id,
            roleName: pointsRole.name,
            argText: rest,
            includeExcel: explicitCsv,
          });
          await message
            .reply({
              embeds: [report.embed],
              files: report.attachment ? [report.attachment] : [],
              allowedMentions: { repliedUser: false },
            })
            .catch(() => {});
          return;
        }
      }
    }

    // 2B. DEDICATED TIME ONLINE CHECK CHANNEL (#top-online — discordRankChannelId)
    //     !time / !kt / !check = Exact Excel STT order (NO top sort, NO auto CSV!).
    //     !csv / !excel / !xuatcsv / !xuatexcel = On-demand CSV in exact Excel STT order for instant copy!
    //     !bxhtime / !toptime = Optional Top high->low ranking (Bác Sĩ & Thực Tập).
    if (timeRole) {
      const hasSeparatePointsCh = Boolean(sanitizeDiscordChannelId(timeRole.discordPointsChannelId));
      const rankCmd = strippedMention.match(
        /^([!\/])(bxhtime|bxhonline|toptime|time|kiemtra|check|kt|xuatcsv|xuatexcel|csvtime|exceltime|csvdiem|exceldiem|csv|excel|xuatfile|bxhdiem|topdiem|diem|bxh|top|xuatbv|formbv|xuatbar|formbar|help|huongdan|hd)\b([\s\S]*)$/i
      );
      if (rankCmd) {
        const kw = rankCmd[2].toLowerCase();
        const rest = String(rankCmd[3] || '').trim();
        const { dateKey } = extractDateFromText(rest);
        botState.messagesHandled += 1;
        botState.lastEventSummary = `${timeRole.name} • ${authorDisplayName}: !${kw}`;

        if (kw === 'bxh' || kw === 'top' || kw === 'help' || kw === 'huongdan' || kw === 'hd') {
          await message.react(hasSeparatePointsCh ? '⏱️' : '🏆').catch(() => {});
          if (hasSeparatePointsCh) {
            await message
              .reply({
                embeds: [buildTimeChannelHelpEmbed({ roleName: timeRole.name })],
                allowedMentions: { repliedUser: false },
              })
              .catch(() => {});
          } else {
            await message
              .reply({
                ...buildRankQuickMenuPayload({ roleId: timeRole.id, roleName: timeRole.name }),
                allowedMentions: { repliedUser: false },
              })
              .catch(() => {});
          }
          return;
        }
        if (
          kw === 'xuatcsv' ||
          kw === 'xuatexcel' ||
          kw === 'csvtime' ||
          kw === 'exceltime' ||
          kw === 'csv' ||
          kw === 'excel' ||
          kw === 'xuatfile'
        ) {
          await message.react('📥').catch(() => {});
          const report = await buildTimeCsvExport({
            roleId: timeRole.id,
            roleName: timeRole.name,
            argText: rest,
          });
          await message
            .reply({
              ...(report.content ? { content: report.content } : {}),
              ...(report.embed ? { embeds: [report.embed] } : {}),
              files: report.attachment ? [report.attachment] : [],
              allowedMentions: { repliedUser: false },
            })
            .catch(() => {});
          return;
        }
        if (kw === 'csvdiem' || kw === 'exceldiem') {
          if (hasSeparatePointsCh) {
            await message
              .reply({
                content: `💡 Lệnh **CSV Điểm** đã có kênh riêng: <#${sanitizeDiscordChannelId(timeRole.discordPointsChannelId)}> — bạn qua đó gõ **\`!csv\`** cho gọn nhé!`,
                allowedMentions: { repliedUser: false },
              })
              .catch(() => {});
            return;
          }
          await message.react('📥').catch(() => {});
          const report = await buildPointsCsvExport({
            roleId: timeRole.id,
            roleName: timeRole.name,
            argText: rest,
          });
          await message
            .reply({
              ...(report.content ? { content: report.content } : {}),
              ...(report.embed ? { embeds: [report.embed] } : {}),
              files: report.attachment ? [report.attachment] : [],
              allowedMentions: { repliedUser: false },
            })
            .catch(() => {});
          return;
        }
        if (kw === 'diem') {
          if (hasSeparatePointsCh) {
            await message
              .reply({
                content: `💡 Kênh này dành riêng cho **Kiểm tra Time Online**! Để kiểm tra **Điểm**, bạn qua kênh <#${sanitizeDiscordChannelId(timeRole.discordPointsChannelId)}> gõ **\`!diem\`** nhé!`,
                allowedMentions: { repliedUser: false },
              })
              .catch(() => {});
            return;
          }
          const explicitCsv = /\b(?:csv|excel|xuatfile|file)\b/i.test(stripAccents(rest));
          await message.react(explicitCsv ? '📥' : '📋').catch(() => {});
          const report = await buildPointsCheckEmbed({
            roleId: timeRole.id,
            roleName: timeRole.name,
            argText: rest,
            includeCsv: explicitCsv,
          });
          await message
            .reply({
              embeds: [report.embed],
              files: report.attachment ? [report.attachment] : [],
              allowedMentions: { repliedUser: false },
            })
            .catch(() => {});
          return;
        }
        if (kw === 'bxhdiem' || kw === 'topdiem') {
          if (hasSeparatePointsCh) {
            await message
              .reply({
                content: `💡 Kênh này dành riêng cho **Kiểm tra Time Online**! Để xem **BXH Điểm**, bạn qua kênh <#${sanitizeDiscordChannelId(timeRole.discordPointsChannelId)}> gõ **\`!bxhdiem\`** nhé!`,
                allowedMentions: { repliedUser: false },
              })
              .catch(() => {});
            return;
          }
          const explicitCsv = /\b(?:csv|excel|xuatfile|file)\b/i.test(stripAccents(rest));
          await message.react(explicitCsv ? '📥' : '🏆').catch(() => {});
          const report = await buildPointsRankingEmbed({
            roleId: timeRole.id,
            roleName: timeRole.name,
            argText: rest,
            includeExcel: explicitCsv,
          });
          await message
            .reply({
              embeds: [report.embed],
              files: report.attachment ? [report.attachment] : [],
              allowedMentions: { repliedUser: false },
            })
            .catch(() => {});
          return;
        }
        if (kw === 'time' || kw === 'kiemtra' || kw === 'check' || kw === 'kt') {
          const explicitCsv = /\b(?:csv|excel|xuatfile|file)\b/i.test(stripAccents(rest));
          await message.react(explicitCsv ? '📥' : '⏱️').catch(() => {});
          const report = await buildTimeCheckEmbed({
            roleId: timeRole.id,
            roleName: timeRole.name,
            argText: rest,
            includeCsv: explicitCsv,
          });
          await message
            .reply({
              embeds: [report.embed],
              files: report.attachment ? [report.attachment] : [],
              allowedMentions: { repliedUser: false },
            })
            .catch(() => {});
          return;
        }
        if (kw === 'bxhtime' || kw === 'bxhonline' || kw === 'toptime') {
          const explicitCsv = /\b(?:csv|excel|xuatfile|file)\b/i.test(stripAccents(rest));
          await message.react(explicitCsv ? '📥' : '⏱️').catch(() => {});
          const report = await buildTimeOnlineRankingEmbed({
            roleId: timeRole.id,
            roleName: timeRole.name,
            argText: rest,
            includeExcel: explicitCsv,
          });
          await message
            .reply({
              embeds: [report.embed],
              files: report.attachment ? [report.attachment] : [],
              allowedMentions: { repliedUser: false },
            })
            .catch(() => {});
          return;
        }
        if (kw === 'xuatbv' || kw === 'formbv' || kw === 'xuatbar' || kw === 'formbar') {
          const isBar = kw === 'xuatbar' || kw === 'formbar';
          const onlyFilled = /\b(?:chi|co\s*nguoi|da\s*dien)\b/i.test(stripAccents(rest));
          const exported = await generateDutyFormExport({
            roleId: timeRole.id,
            roleName: timeRole.name,
            kind: isBar ? 'bar' : 'hospital',
            dateKey,
            onlyFilled,
          });
          await message.react('📋').catch(() => {});
          await message
            .reply({
              content: `\`\`\`\n${exported.formText}\n\`\`\``,
              allowedMentions: { repliedUser: false },
            })
            .catch(() => {});
          return;
        }
      }
    }

    // 3. DEDICATED DUTY SCHEDULE CHANNEL (!lich, !thay, !huy, !bar, !xuatbv, !xuatbar, free chat)
    const matchedRole = dutyRole;
    if (!matchedRole) return;

    // Handle exact Web-format export commands (!xuatbv / !xuatbar) in Duty Channel!
    const exportMatch = strippedMention.match(/^([!\/])(xuatbv|formbv|xuatbar|formbar)\b([\s\S]*)$/i);
    if (exportMatch) {
      const kw = exportMatch[2].toLowerCase();
      const rest = String(exportMatch[3] || '').trim();
      const { dateKey } = extractDateFromText(rest);
      const isBar = kw === 'xuatbar' || kw === 'formbar';
      const onlyFilled = /\b(?:chi|co\s*nguoi|da\s*dien)\b/i.test(stripAccents(rest));
      const exported = await generateDutyFormExport({
        roleId: matchedRole.id,
        roleName: matchedRole.name,
        kind: isBar ? 'bar' : 'hospital',
        dateKey,
        onlyFilled,
      });
      botState.messagesHandled += 1;
      botState.lastEventSummary = `${matchedRole.name} • ${authorDisplayName}: !${kw} (${dateKey})`;
      await message.react('📋').catch(() => {});
      await message
        .reply({
          content: `\`\`\`\n${exported.formText}\n\`\`\``,
          allowedMentions: { repliedUser: false },
        })
        .catch(() => {});
      return;
    }

    // Fetch Role's latest Excel roster from Supabase for accurate name normalization (auto-syncs when Excel changes!)
    const roleDb = await readDbForRoleAsync(matchedRole.id, true);
    const rosterNames = Array.isArray(roleDb?.excelFilter?.names) ? roleDb.excelFilter.names : [];
    const authorTag = `${authorDisplayName} (@${message.author?.username || message.author?.id})`;

    // Tier 1: Zero-latency deterministic parse
    let parsed = parseDutyCommandDeterministic(content, {
      mode: cfg.mode,
      rosterNames,
      fallbackAuthorName: authorDisplayName,
    });

    // Tier 2: Gemini AI natural-language fallback (only when needed in free_chat mode)
    if (parsed.needsAi && cfg.mode === 'free_chat') {
      const aiParsed = await parseDutyWithGeminiAi({
        text: content,
        rosterNames,
        authorName: authorDisplayName,
        apiKey: cfg.geminiApiKey,
      });
      if (aiParsed) {
        parsed = aiParsed;
      } else {
        parsed = { action: 'ignore' };
      }
    }

    if (!parsed || parsed.action === 'ignore' || parsed.action === 'unknown') {
      return;
    }

    const canManageOverride = checkCanManageOverride(message, cfg.managerDiscordIds);

    const result = await executeDutyBotAction({
      roleId: matchedRole.id,
      roleName: matchedRole.name,
      parsed,
      actorDiscordTag: authorTag,
      actorDiscordId: message.author?.id || '',
      canManageOverride,
      rawMessage: content,
    });

    botState.messagesHandled += 1;
    botState.lastEventSummary = `${matchedRole.name} • ${authorDisplayName}: ${parsed.action} (${parsed.dateKey || ''})`;

    if (result?.reaction) {
      await message.react(result.reaction).catch(() => {});
    }
    if (result?.action === 'schedule') {
      // Send full 24h Interactive VIP Duty Panel (Dropdown + 4 Buttons!)
      const expSec = Math.floor(Date.now() / 1000) + 24 * 3600;
      const panelPayload = buildInteractiveDutyPanelPayload({
        roleId: matchedRole.id,
        roleName: matchedRole.name,
        dateKey: result.dateKey || parsed.dateKey || getTodayVnDateStr(),
        dayEntry: result.dayEntry || null,
        expiresAtSec: expSec,
      });
      await message
        .reply({ ...panelPayload, allowedMentions: { repliedUser: false } })
        .catch(() => {});
    } else if (result?.embed) {
      const embed = new EmbedBuilder()
        .setColor(result.embed.color || 0x2563eb)
        .setTitle(result.embed.title || 'EMS AI Duty Bot')
        .setDescription(result.embed.description || '')
        .setTimestamp();
      if (result.embed.footer) {
        embed.setFooter({ text: result.embed.footer });
      }
      await message.reply({ embeds: [embed], allowedMentions: { repliedUser: false } }).catch(() => {});
    }
  } catch (err) {
    console.error('[DiscordDutyBot] Lỗi xử lý tin nhắn:', err?.message || err);
  }
}

let retryTimer = null;
let consecutiveConnectFailures = 0;

function clearBotAutoRetry() {
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

function scheduleBotAutoRetry(customDelayMs = 0) {
  if (String(process.env.DISABLE_DISCORD_BOT || '').trim() === '1') return;
  clearBotAutoRetry();
  consecutiveConnectFailures += 1;
  // Fast backoff: 12s -> 25s -> 45s -> 90s (never stays stuck offline for 8 minutes!)
  const backoffTable = [12000, 25000, 45000, 90000];
  const baseDelay = backoffTable[Math.min(consecutiveConnectFailures - 1, backoffTable.length - 1)];
  const delayMs = Math.max(8000, customDelayMs || baseDelay);
  console.log(
    `[DiscordDutyBot] Tự động thử kết nối lại sau ${Math.round(delayMs / 1000)}s (lần #${consecutiveConnectFailures})...`
  );
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (discordClient?.isReady() && botState.status === 'online') return;
    startOrSyncDiscordDutyBot(false).catch(() => {});
  }, delayMs);
  if (typeof retryTimer.unref === 'function') retryTimer.unref();
}

export async function startOrSyncDiscordDutyBot(forceCloud = false) {
  if (String(process.env.DISABLE_DISCORD_BOT || '').trim() === '1') {
    clearBotAutoRetry();
    await stopDiscordDutyBot();
    botState.lastError = '';
    return getDiscordBotStatusAsync();
  }
  const cfg = await getDiscordBotConfig(forceCloud);
  if (!cfg.enabled || !cfg.botToken) {
    clearBotAutoRetry();
    await stopDiscordDutyBot();
    botState.lastError = '';
    return getDiscordBotStatus();
  }

  clearBotAutoRetry();
  // Tear down previous connection cleanly before reconnecting
  await stopDiscordDutyBot();

  botState = {
    ...botState,
    status: 'connecting',
    connectingStartedAt: Date.now(),
    lastError: '',
  };

  // Pre-flight REST check (12s hard timeout): auto-waits short 429 (<=15s) cleanly instead of failing boot!
  try {
    let probe = await fetch('https://discord.com/api/v10/gateway/bot', {
      headers: { Authorization: `Bot ${cfg.botToken}` },
      signal: AbortSignal.timeout(12000),
    });
    if (probe.status === 429) {
      const retrySec = Math.ceil(Number(probe.headers.get('retry-after') || 0));
      if (retrySec > 0 && retrySec <= 15) {
        await new Promise((r) => setTimeout(r, (retrySec + 1) * 1000));
        probe = await fetch('https://discord.com/api/v10/gateway/bot', {
          headers: { Authorization: `Bot ${cfg.botToken}` },
          signal: AbortSignal.timeout(12000),
        });
      }
    }
    if (probe.status === 401) {
      botState.status = 'error';
      botState.connectingStartedAt = 0;
      botState.lastError = 'Discord Bot Token không hợp lệ hoặc đã bị thu hồi (HTTP 401). Hãy Reset Token mới trên Discord Developer Portal.';
      publishBotRuntimeToCloud(true);
      return getDiscordBotStatus();
    }
    if (probe.status === 429) {
      const retryAfterSec = Math.ceil(Number(probe.headers.get('retry-after') || 0));
      const isCloudflare = String(probe.headers.get('server') || '').toLowerCase().includes('cloudflare');
      botState.status = 'error';
      botState.connectingStartedAt = 0;
      botState.lastError = isCloudflare
        ? `IP dùng chung của Render Free đang bị Discord/Cloudflare giới hạn tạm thời (HTTP 429${retryAfterSec ? `, thử lại sau ${retryAfterSec}s` : ''}). Hệ thống sẽ tự thử kết nối lại sau!`
        : `Discord API đang giới hạn lượt gọi (HTTP 429${retryAfterSec ? `, đợi ${retryAfterSec}s` : ''}). Hệ thống sẽ tự kết nối lại!`;
      publishBotRuntimeToCloud(true);
      const waitMs = retryAfterSec > 0 ? Math.min((retryAfterSec + 3) * 1000, 120000) : 45000;
      scheduleBotAutoRetry(waitMs);
      return getDiscordBotStatus();
    }
    if (!probe.ok) {
      botState.status = 'error';
      botState.connectingStartedAt = 0;
      botState.lastError = `Discord Gateway trả lỗi HTTP ${probe.status}. Hệ thống đang tự thử lại...`;
      publishBotRuntimeToCloud(true);
      scheduleBotAutoRetry();
      return getDiscordBotStatus();
    }
  } catch (probeErr) {
    botState.status = 'error';
    botState.connectingStartedAt = 0;
    botState.lastError = `Không thể kết nối tới Discord API (${probeErr?.message || 'timeout'}). Hệ thống đang tự thử lại...`;
    publishBotRuntimeToCloud(true);
    scheduleBotAutoRetry();
    return getDiscordBotStatus();
  }

  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
    ],
    partials: [Partials.Channel, Partials.Message],
    rest: {
      timeout: 25000,
      retries: 3,
    },
  });

  client.once(Events.ClientReady, (readyClient) => {
    consecutiveConnectFailures = 0;
    clearBotAutoRetry();
    botState = {
      ...botState,
      status: 'online',
      botTag: readyClient.user?.tag || readyClient.user?.username || 'EMS Bot',
      botId: readyClient.user?.id || '',
      guildCount: readyClient.guilds.cache.size,
      lastError: '',
      connectedAt: new Date().toISOString(),
      connectingStartedAt: 0,
    };
    console.log(`[DiscordDutyBot] Đã kết nối Online: ${botState.botTag} (${botState.guildCount} server)`);
    publishBotRuntimeToCloud(true);
  });

  client.on('messageCreate', handleIncomingDiscordMessage);
  client.on('interactionCreate', handleDiscordInteraction);

  client.on('error', (err) => {
    botState.lastError = String(err?.message || err || 'Lỗi kết nối Discord Gateway');
    console.error('[DiscordDutyBot] Client error:', botState.lastError);
  });

  client.on('shardError', (err) => {
    botState.lastError = `Lỗi WebSocket Discord: ${String(err?.message || err)}`;
    console.error('[DiscordDutyBot] Shard error:', botState.lastError);
  });

  client.rest.on('rateLimited', (info) => {
    botState.lastError = `Discord giới hạn tốc độ (đợi ${Math.ceil((info?.timeToReset || 0) / 1000)}s)`;
  });

  client.on('shardDisconnect', (event) => {
    if (discordClient === client) {
      console.warn(`[DiscordDutyBot] Shard disconnected (code=${event?.code || '?'}) — chuẩn bị tự hồi phục...`);
      botState.status = 'connecting';
      botState.connectingStartedAt = Date.now();
    }
  });

  client.on('shardReconnecting', () => {
    if (discordClient === client) {
      botState.status = 'connecting';
      if (!botState.connectingStartedAt) botState.connectingStartedAt = Date.now();
    }
  });

  client.on('shardResume', () => {
    if (discordClient === client) {
      consecutiveConnectFailures = 0;
      clearBotAutoRetry();
      botState.status = 'online';
      botState.lastError = '';
      botState.connectingStartedAt = 0;
      publishBotRuntimeToCloud(true);
    }
  });

  // If Discord invalidates the Gateway session, discord.js stops reconnecting — recreate Client immediately!
  client.on('invalidated', () => {
    if (discordClient === client) {
      console.warn('[DiscordDutyBot] Session bị Discord invalidated — tự khởi động lại Bot sau 10s!');
      botState.status = 'error';
      botState.connectingStartedAt = 0;
      botState.lastError = 'Phiên Discord Gateway bị reset, đang tự kết nối lại...';
      scheduleBotAutoRetry(10000);
    }
  });

  discordClient = client;

  try {
    // Generous 45s timeout so Render cold-boot / rolling deploy overlap NEVER prematurely kills a valid login!
    await Promise.race([
      (async () => {
        await client.login(cfg.botToken);
        const deadline = Date.now() + 30000;
        while (botState.status === 'connecting' && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 150));
        }
        if (botState.status !== 'online') {
          throw new Error('Quá thời gian chờ Discord Gateway phản hồi Ready (45s).');
        }
      })(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Quá thời gian kết nối Discord Gateway (45s).')), 45000)
      ),
    ]);
    return getDiscordBotStatus();
  } catch (err) {
    const rawMsg = String(err?.message || err || '');
    let friendly = rawMsg;
    let fatalAuthError = false;
    if (/disallowed intents/i.test(rawMsg)) {
      friendly =
        'Bot thiếu quyền "Message Content Intent"! Hãy vào Discord Developer Portal → mục Bot → bật công tắc "MESSAGE CONTENT INTENT" rồi bấm Lưu & Kết nối lại.';
      fatalAuthError = true;
    } else if (/invalid token/i.test(rawMsg) || /token/i.test(rawMsg)) {
      friendly = 'Discord Bot Token không hợp lệ hoặc đã bị thu hồi. Hãy copy lại Token mới từ Discord Developer Portal.';
      fatalAuthError = true;
    }
    await stopDiscordDutyBot();
    botState.status = 'error';
    botState.lastError = friendly;
    publishBotRuntimeToCloud(true);
    if (!fatalAuthError) {
      scheduleBotAutoRetry();
    }
    return getDiscordBotStatus();
  }
}

let healInFlight = null;
let lastHealAttemptAt = 0;

/**
 * Self-healing watchdog called on /api/health (every UptimeRobot 5-min ping) and boot timer.
 * Automatically wakes/reconnects the Discord Bot if enabled in Supabase and currently not online
 * (also rescues any stuck "connecting" state lasting > 40s!).
 */
let lastWorkerWakePingAt = 0;
/**
 * Called by Web server's /api/health (every UptimeRobot 5-min ping) and 4-min timer when DISABLE_DISCORD_BOT=1:
 * automatically pings the separate Frankfurt Bot Worker URL so BOTH Web and Bot Worker stay awake 24/7!
 */
export function pingExternalBotWorkerIfNeeded() {
  if (String(process.env.DISABLE_DISCORD_BOT || '').trim() !== '1') return;
  if (Date.now() - lastWorkerWakePingAt < 2.5 * 60 * 1000) return;
  lastWorkerWakePingAt = Date.now();
  (async () => {
    try {
      let workerUrl = String(process.env.BOT_WORKER_URL || '').trim();
      if (!/^https:\/\//i.test(workerUrl)) {
        const client = getSupabaseClient();
        if (client) {
          const { data } = await client
            .from('ems_settings')
            .select('value')
            .eq('key', 'discord_bot_runtime')
            .maybeSingle();
          workerUrl = String(data?.value?.workerUrl || '').trim();
        }
      }
      if (!/^https:\/\//i.test(workerUrl)) {
        workerUrl = 'https://ems-discord-bot-p90h.onrender.com';
      }
      await fetch(workerUrl, { signal: AbortSignal.timeout(15000) }).catch(() => {});
    } catch {
      // ignore
    }
  })();
}

export function ensureDiscordDutyBotHealthy() {
  if (String(process.env.DISABLE_DISCORD_BOT || '').trim() === '1') return;
  if (discordClient?.isReady() && botState.status === 'online') {
    publishBotRuntimeToCloud(false);
    return;
  }
  // If an explicit auto-retry timer is already scheduled soon, let it run unless stuck
  const stuckConnecting =
    botState.status === 'connecting' &&
    botState.connectingStartedAt > 0 &&
    Date.now() - botState.connectingStartedAt > 50 * 1000;
  if (botState.status === 'connecting' && !stuckConnecting) return;
  if (healInFlight) return;
  // Avoid hammering Discord login: 45s cooldown if 429 rate-limited, 15s for normal drops
  const cooldownMs = /429|giới hạn/i.test(botState.lastError) ? 45 * 1000 : 15 * 1000;
  if (Date.now() - lastHealAttemptAt < cooldownMs) return;
  lastHealAttemptAt = Date.now();

  healInFlight = (async () => {
    try {
      const cfg = await getDiscordBotConfig(true);
      if (cfg.enabled && cfg.botToken && !discordClient?.isReady()) {
        await startOrSyncDiscordDutyBot(false);
      }
    } catch {
      // ignore
    } finally {
      healInFlight = null;
    }
  })();
}
