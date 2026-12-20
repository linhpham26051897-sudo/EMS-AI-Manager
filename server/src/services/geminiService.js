import fs from 'fs';
import { GoogleGenAI, MediaResolution } from '@google/genai';
import { normalizeName } from '../data/store.js';

const DEFAULT_MODEL = process.env.GEMINI_MODEL || 'gemini-4-hydrogen';
const DEPRECATED_MODELS = new Set([
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'gemini-2.0-flash',
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-4-argon',
]);

// High-accuracy Vision priority chain (Gemini 4 -> Gemini 3.1 Pro -> Gemini 3.8 Flash -> 3.6 Flash -> 3.5 Flash-Lite)
const FALLBACK_MODELS = [
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-3.8-flash',
  'gemini-3.1-pro-preview',
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
];

// Sticky healthy model cache (5 min TTL) so batch 2, 3, 4 never waste time retrying a 404/503 model!
const healthyModelCache = new Map();
const HEALTHY_CACHE_TTL_MS = 5 * 60 * 1000;

function getStickyModel(requestedModel) {
  const entry = healthyModelCache.get(requestedModel);
  if (entry && Date.now() - entry.at < HEALTHY_CACHE_TTL_MS) {
    return entry.model;
  }
  return requestedModel;
}

function setStickyModel(requestedModel, workingModel) {
  healthyModelCache.set(requestedModel, { model: workingModel, at: Date.now() });
}

function resolveModelName(model) {
  const clean = String(model || '').trim();
  if (!clean || DEPRECATED_MODELS.has(clean)) {
    return DEFAULT_MODEL;
  }
  return clean;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function classifyError(err) {
  const raw = String(err?.message || err || '');
  const status = Number(err?.status || err?.code || 0);
  const isOverloaded =
    status === 503 ||
    status === 500 ||
    status === 504 ||
    raw.includes('503') ||
    raw.includes('UNAVAILABLE') ||
    raw.includes('high demand') ||
    raw.includes('overloaded');
  const isRateLimit =
    status === 429 || raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED') || raw.includes('quota');
  const isNotFound =
    status === 404 ||
    raw.includes('404') ||
    raw.includes('NOT_FOUND') ||
    raw.includes('no longer available');
  const isInvalidArg =
    status === 400 ||
    raw.includes('INVALID_ARGUMENT') ||
    raw.includes('mediaResolution') ||
    raw.includes('videoMetadata') ||
    raw.includes('thinkingConfig') ||
    raw.includes('thinkingBudget');
  const isAuth =
    status === 401 ||
    status === 403 ||
    raw.includes('API_KEY_INVALID') ||
    raw.includes('API key not valid') ||
    raw.includes('PERMISSION_DENIED');

  return { isOverloaded, isRateLimit, isNotFound, isInvalidArg, isAuth, raw };
}

export function formatFriendlyError(err) {
  if (err?.code === 'MISSING_API_KEY') return err.message;
  const info = classifyError(err);
  if (info.isAuth) {
    return 'Gemini API Key không hợp lệ hoặc bị từ chối quyền. Vui lòng kiểm tra lại key trong mục "Cài đặt AI".';
  }
  if (info.isOverloaded) {
    return 'Máy chủ Google Gemini đang quá tải tạm thời (lỗi 503). Hệ thống đã tự động thử lại nhiều lần và chuyển mô hình dự phòng nhưng Google vẫn đang bận. Hãy đợi 10–15 giây rồi bấm Thử lại nhé!';
  }
  if (info.isRateLimit) {
    return 'API Key đã chạm giới hạn lượt gọi/phút của gói miễn phí (lỗi 429). Hãy đợi khoảng 25 giây rồi bấm Thử lại.';
  }
  if (info.isNotFound) {
    return 'Mô hình AI đã chọn không còn khả dụng trên API Key này. Vui lòng chọn "Gemini 3.5 Flash-Lite" trong mục Cài đặt AI.';
  }
  return info.raw || 'Đã xảy ra lỗi không xác định khi gọi AI.';
}

export async function listAvailableVisionModels(userApiKey) {
  const resolvedKey = resolveApiKey(userApiKey);
  const ai = new GoogleGenAI({ apiKey: resolvedKey });
  const discovered = [];
  const pager = await ai.models.list();
  for await (const m of pager) {
    const id = String(m?.name || '').replace(/^models\//, '');
    const actions = m?.supportedActions || m?.supportedGenerationMethods || [];
    const supportsGen =
      !actions.length ||
      actions.some((a) => String(a).toLowerCase().includes('generatecontent'));
    if (
      supportsGen &&
      id.startsWith('gemini-') &&
      !id.includes('embedding') &&
      !id.includes('tts') &&
      !id.includes('image-generation') &&
      !id.includes('veo') &&
      !DEPRECATED_MODELS.has(id)
    ) {
      discovered.push({
        id,
        displayName: String(m?.displayName || id),
      });
    }
  }
  const rank = (id) => {
    if (id.includes('4-neon')) return 1;
    if (id.includes('4-carbon')) return 2;
    if (id.includes('4-hydrogen')) return 3;
    if (id.includes('3.1-pro')) return 4;
    if (id.includes('3.8-flash')) return 5;
    if (id.includes('3.6-flash')) return 6;
    if (id.includes('pro')) return 7;
    if (id.includes('flash') && !id.includes('lite')) return 8;
    return 9;
  };
  discovered.sort((a, b) => rank(a.id) - rank(b.id));
  return discovered;
}

async function discoverLiveModels(ai) {
  try {
    const discovered = [];
    const pager = await ai.models.list();
    for await (const m of pager) {
      const name = String(m?.name || '').replace(/^models\//, '');
      const actions = m?.supportedActions || m?.supportedGenerationMethods || [];
      const supportsGen =
        !actions.length ||
        actions.some((a) => String(a).toLowerCase().includes('generatecontent'));
      if (
        supportsGen &&
        name.startsWith('gemini-') &&
        !name.includes('embedding') &&
        !name.includes('tts') &&
        !name.includes('image-generation') &&
        !DEPRECATED_MODELS.has(name)
      ) {
        discovered.push(name);
      }
    }
    discovered.sort((a, b) => {
      const score = (x) => {
        if (x.includes('4-hydrogen')) return 0;
        if (x.includes('4-neon')) return 1;
        if (x.includes('3.8-flash')) return 2;
        if (x.includes('3.1-pro')) return 3;
        if (x.includes('3.6-flash')) return 4;
        if (x.includes('pro')) return 5;
        if (x.includes('flash') && !x.includes('lite')) return 6;
        return 7;
      };
      return score(a) - score(b);
    });
    return discovered.slice(0, 6);
  } catch {
    return [];
  }
}

/**
 * Surgically strips ONLY ONE incompatible parameter at a time on HTTP 400 INVALID_ARGUMENT
 * so we NEVER accidentally downgrade MEDIA_RESOLUTION_HIGH to blurry low-res video
 * just because a model rejected thinkingConfig!
 * Order: 1) thinkingConfig -> 2) videoMetadata -> 3) mediaResolution (last resort).
 */
function stripOneIncompatibleParam(activeConfig, activeContents) {
  if (activeConfig.thinkingConfig) {
    const nextConfig = { ...activeConfig };
    delete nextConfig.thinkingConfig;
    return { stripped: 'thinkingConfig', nextConfig, nextContents: activeContents };
  }
  const hasVideoMeta =
    Array.isArray(activeContents) &&
    activeContents.some((c) => (c?.parts || []).some((p) => p && p.videoMetadata));
  if (hasVideoMeta) {
    const nextContents = activeContents.map((c) => ({
      ...c,
      parts: (c.parts || []).map((p) => {
        if (p && p.videoMetadata) {
          const copy = { ...p };
          delete copy.videoMetadata;
          return copy;
        }
        return p;
      }),
    }));
    return { stripped: 'videoMetadata', nextConfig: activeConfig, nextContents };
  }
  if (activeConfig.mediaResolution) {
    const nextConfig = { ...activeConfig };
    delete nextConfig.mediaResolution;
    return { stripped: 'mediaResolution', nextConfig, nextContents: activeContents };
  }
  return null;
}

async function generateContentStreamResilient(
  ai,
  requestedModel,
  contents,
  config,
  onProgress
) {
  const rawPrimary = resolveModelName(requestedModel);
  const primary = getStickyModel(rawPrimary);
  const candidateQueue = Array.from(new Set([primary, rawPrimary, ...FALLBACK_MODELS]));
  let lastError = null;
  let totalAttempts = 0;

  const tryQueue = async (models) => {
    for (const candidate of models) {
      let activeConfig = { ...config };
      let activeContents = contents;
      let overloadRetries = 0;
      let paramStripRetries = 0;

      while (true) {
        totalAttempts++;
        try {
          onProgress?.({
            stage: 'model_start',
            model: candidate,
            attempt: overloadRetries + 1,
          });

          const stream = await ai.models.generateContentStream({
            model: candidate,
            contents: activeContents,
            config: activeConfig,
          });

          let fullText = '';
          let lastReportedCount = 0;
          for await (const chunk of stream) {
            const delta = chunk?.text || '';
            if (!delta) continue;
            fullText += delta;
            // Live-count staff rows as Gemini streams JSON
            const matches = fullText.match(/"hoTen"\s*:\s*"([^"]+)"/g);
            const count = matches ? matches.length : 0;
            if (count > lastReportedCount) {
              lastReportedCount = count;
              const lastRaw = matches[matches.length - 1] || '';
              const nameMatch = lastRaw.match(/"hoTen"\s*:\s*"([^"]+)"/);
              const latestName = nameMatch ? nameMatch[1] : '';
              onProgress?.({
                stage: 'streaming_staff',
                model: candidate,
                count,
                latestName,
              });
            }
          }

          if (!fullText.trim()) {
            throw new Error('AI trả về nội dung trống.');
          }

          setStickyModel(rawPrimary, candidate);
          return {
            text: fullText,
            usedModel: candidate,
            fallbackUsed: candidate !== rawPrimary,
            attempts: totalAttempts,
          };
        } catch (err) {
          lastError = err;
          const info = classifyError(err);

          if (info.isAuth) throw err;

          if (info.isInvalidArg && paramStripRetries < 3) {
            const stripped = stripOneIncompatibleParam(activeConfig, activeContents);
            if (stripped) {
              paramStripRetries++;
              activeConfig = stripped.nextConfig;
              activeContents = stripped.nextContents;
              continue;
            }
          }

          if (info.isNotFound) break;

          if ((info.isOverloaded || info.isRateLimit) && overloadRetries < 1) {
            overloadRetries++;
            const delayMs = info.isRateLimit ? 3500 : 1400;
            onProgress?.({
              stage: 'retrying',
              model: candidate,
              reason: info.isRateLimit ? 'rate_limit' : 'overloaded',
            });
            await sleep(delayMs);
            continue;
          }

          break;
        }
      }
    }
    return null;
  };

  let result = await tryQueue(candidateQueue);
  if (result) return result;

  const liveModels = await discoverLiveModels(ai);
  const unseenLive = liveModels.filter((m) => !candidateQueue.includes(m));
  if (unseenLive.length > 0) {
    result = await tryQueue(unseenLive);
    if (result) return result;
  }

  throw lastError || new Error('Không tìm thấy mô hình Gemini khả dụng.');
}

async function generateContentResilient(ai, requestedModel, contents, config) {
  const rawPrimary = resolveModelName(requestedModel);
  const primary = getStickyModel(rawPrimary);
  const candidateQueue = Array.from(new Set([primary, rawPrimary, ...FALLBACK_MODELS]));
  let lastError = null;
  let totalAttempts = 0;

  const tryQueue = async (models) => {
    for (const candidate of models) {
      let activeConfig = { ...config };
      let activeContents = contents;
      let overloadRetries = 0;
      let paramStripRetries = 0;

      while (true) {
        totalAttempts++;
        try {
          const response = await ai.models.generateContent({
            model: candidate,
            contents: activeContents,
            config: activeConfig,
          });
          setStickyModel(rawPrimary, candidate);
          return {
            response,
            usedModel: candidate,
            fallbackUsed: candidate !== rawPrimary,
            attempts: totalAttempts,
          };
        } catch (err) {
          lastError = err;
          const info = classifyError(err);

          if (info.isAuth) throw err;

          if (info.isInvalidArg && paramStripRetries < 3) {
            const stripped = stripOneIncompatibleParam(activeConfig, activeContents);
            if (stripped) {
              paramStripRetries++;
              activeConfig = stripped.nextConfig;
              activeContents = stripped.nextContents;
              continue;
            }
          }

          if (info.isNotFound) break;

          if ((info.isOverloaded || info.isRateLimit) && overloadRetries < 1) {
            overloadRetries++;
            const baseDelay = info.isRateLimit ? 1800 : 850;
            const jitter = Math.floor(Math.random() * 350);
            await sleep(baseDelay + jitter);
            continue;
          }

          break;
        }
      }
    }
    return null;
  };

  const firstPass = await tryQueue(candidateQueue);
  if (firstPass) return firstPass;

  const dynamicModels = (await discoverLiveModels(ai)).filter((m) => !candidateQueue.includes(m));
  if (dynamicModels.length > 0) {
    const secondPass = await tryQueue(dynamicModels);
    if (secondPass) return secondPass;
  }

  throw lastError || new Error('Không thể kết nối tới mô hình Gemini AI.');
}

/**
 * Computes exact mathematical consistency score for an LS.gov EMS table row.
 * In LS.gov EMS:
 *   - vienPhi === caCuu * 8000 + caBang * 4000
 *   - diem === caCuu * 2 + caBang * 2 + cuoc911 + gioCoLuong
 */
export function evaluateEmsRowVerification(row) {
  const caCuu = Number(row.caCuu) || 0;
  const caBang = Number(row.caBang) || 0;
  const vienPhi = Number(row.vienPhi) || 0;
  const cuoc911 = Number(row.cuoc911) || 0;
  const gioCoLuong = Number(row.gioCoLuong) || 0;
  const diem = Number(row.diem) || 0;

  const expectedFee = caCuu * 8000 + caBang * 4000;
  const expectedScore = caCuu * 2 + caBang * 2 + cuoc911 + gioCoLuong;

  const isZeroCaseSalaryRow =
    caCuu === 0 && caBang === 0 && vienPhi === 0 && (gioCoLuong > 0 || cuoc911 > 0);
  const feeExact = (expectedFee > 0 && vienPhi === expectedFee) || isZeroCaseSalaryRow;
  const scoreExact = expectedScore > 0 && diem === expectedScore;

  // Higher quality score wins when merging multiple overlapping video frames / passes
  let quality = 0;
  if (feeExact) quality += 50;
  else if (expectedFee > 0 && Math.abs(vienPhi - expectedFee) <= 12000) quality += 20;

  if (scoreExact) quality += 50;
  else if (expectedScore > 0 && Math.abs(diem - expectedScore) <= 4) quality += 20;

  if (vienPhi > 0) quality += 5;
  if (diem > 0) quality += 5;
  if (caCuu > 0 || caBang > 0) quality += 5;
  if (gioCoLuong > 0) quality += 3;

  const bothExact = feeExact && scoreExact;
  const verified = feeExact || scoreExact;
  let verifyNote = '';
  if (feeExact && scoreExact) {
    verifyNote = 'Chuẩn 100% (khớp Viện phí & Điểm)';
  } else if (feeExact) {
    verifyNote = 'Khớp Viện phí';
  } else if (scoreExact) {
    verifyNote = 'Khớp Điểm';
  } else if (caCuu > 0 || caBang > 0 || vienPhi > 0 || diem > 0) {
    verifyNote = 'Nên kiểm tra lại số liệu';
  }

  return {
    verified,
    bothExact,
    feeExact,
    scoreExact,
    quality,
    verifyNote,
  };
}

function buildSystemPrompt(targetNames = [], deepHunt = false, recordDate = '') {
  const hasWhitelist = Array.isArray(targetNames) && targetNames.length > 0;
  const dateDisplay = /^\d{4}-\d{2}-\d{2}$/.test(recordDate)
    ? `${recordDate.slice(8, 10)}/${recordDate.slice(5, 7)}/${recordDate.slice(0, 4)}`
    : recordDate || 'hôm nay';

  const extractionRule = deepHunt && hasWhitelist
    ? `
CHẾ ĐỘ TRUY TÌM CHÍNH XÁC TÊN EXCEL CÒN THIẾU (CẤM BỊA / CẤM QUÉT TÊN NGOÀI):
- BẠN CHỈ ĐƯỢC PHÉP TÌM VÀ XUẤT ĐÚNG ${targetNames.length} TÊN EXCEL SAU ĐÂY (TUYỆT ĐỐI KHÔNG đọc và KHÔNG xuất bất kỳ người nào ngoài danh sách này!):
${targetNames.map((n, i) => `  ${i + 1}. ${n}`).join('\n')}
- QUY TẮC SẮT:
  1. Kiểm tra thanh tab góc trên phải: nếu đang mở "Tuần này" hoặc "Tháng này" -> BỎ QUA NGAY, KHÔNG lấy số liệu của đoạn đó.
  2. Rà soát KỸ TỪNG GIÂY từ đầu đến cuối đoạn tab "Hôm nay" (chú ý cả đoạn giữa video như 0:15–0:35 khi bảng cuộn nhanh qua 4–5 dòng mỗi lần).
  3. Với mỗi tên trong ${targetNames.length} tên trên mà bạn THỰC SỰ NHÌN THẤY RÕ trên bảng -> ghi đúng tên đó, ghi rõ mốc giây nhìn thấy vào "ts" (VD: "0:20"), đọc thẳng hàng ngang đủ 7 cột rồi kiểm chứng nhanh bằng mắt (Viện phí = Ca cứu × 8000 + Ca băng × 4000; Điểm = Ca cứu × 2 + Ca băng × 2 + Cuộc 911 + Giờ có lương) để chắc chắn không nhìn nhầm sang dòng trên/dưới!
  4. Nếu tên nào THẬT SỰ KHÔNG XUẤT HIỆN trên bảng trong đoạn tab "Hôm nay" -> BỎ QUA (nếu không thấy ai trong ${targetNames.length} tên này thì trả "staff": []). TUYỆT ĐỐI CẤM bịa số hoặc lấy số của người khác gán vào!`
    : hasWhitelist
    ? `
CHẾ ĐỘ LỌC THÔNG MINH — CHỈ TÌM ĐÚNG ${targetNames.length} TÊN TRONG DANH SÁCH EXCEL (NHANH & CHÍNH XÁC TỐI ĐA):
- DANH SÁCH ${targetNames.length} TÊN EXCEL CẦN TÌM:
${targetNames.map((n, i) => `  ${i + 1}. ${n}`).join('\n')}
- QUY TẮC TỐC ĐỘ & CHỐNG BỎ SÓT:
  1. **CHỈ XUẤT VÀO MẢNG "staff" ĐÚNG NHỮNG NGƯỜI THUỘC ${targetNames.length} TÊN EXCEL Ở TRÊN!** BỎ QUA HOÀN TOÀN tất cả nhân sự ngoài danh sách Excel (KHÔNG ghi tên ngoài Excel vào JSON để tiết kiệm 80% thời gian và tập trung 100% thị lực vào đúng ${targetNames.length} tên cần lấy!).
  2. **RÀ SOÁT XUYÊN SUỐT CẢ VIDEO (CHỐNG SÓT ĐOẠN GIỮA & CUỐI)**: Xem liền mạch từ giây đầu đến giây cuối của đoạn đang bật tab **"Hôm nay"** (nền trắng chữ xanh dương). Khung bảng chỉ hiện 4–5 dòng cùng lúc khi cuộn xuống — hãy dò kỹ **TỪNG TÊN MỘT** trong ${targetNames.length} tên Excel ở trên (đặc biệt các tên xuất hiện ở giữa bảng khi cuộn như giây 0:15–0:35 và đoạn cuối bảng) để KHÔNG BỎ SÓT BẤT KỲ AI CÓ MẶT!
  3. **GHI MỐC GIÂY "ts"**: Với mỗi tên Excel tìm thấy, ghi mốc giây xuất hiện rõ nhất vào trường "ts" (VD: "0:20") và ghi nguyên văn tên nhìn thấy trên màn hình vào "hoTen".
  4. **ĐỌC THẲNG HÀNG NGANG & ĐỐI CHIẾU CÔNG THỨC BẰNG MẮT**: Khi gặp tên Excel, dóng thật thẳng hàng ngang từ trái sang phải qua đủ 7 cột rồi tự kiểm tra bằng mắt:
     • Viện phí phải bằng: Ca cứu × 8.000 + Ca băng × 4.000
     • Điểm phải bằng: Ca cứu × 2 + Ca băng × 2 + Cuộc 911 + Giờ có lương
     Nếu nhẩm thấy lệch -> nhìn lại ngay đúng hàng ngang của tên đó trong video xem có nhìn nhầm sang dòng trên/dưới hoặc đọc nhầm chữ số (3/8, 5/6, 1/7) không!
  5. **TRUNG THỰC TUYỆT ĐỐI**: Nếu nhân sự nào trong Excel thật sự KHÔNG có trong video (hôm đó không trực / 0 điểm không lên bảng) -> KHÔNG đưa vào "staff". CẤM bịa số và CẤM lấy số của người khác gán vào!`
    : `
- ĐỌC HẾT TẤT CẢ CÁC DÒNG NHÂN SỰ từ dòng trên cùng đến dòng cuối cùng của đoạn tab "Hôm nay" — KHÔNG ĐƯỢC BỎ SÓT BẤT KỲ AI!`;

  return `Bạn là chuyên gia AI thị giác độ chính xác cao (High-Precision OCR) cho bảng "Hiệu suất ngành" trong hệ thống "Quản lý ngành • EMS".

QUY TẮC SỐ 1 — BẮT BUỘC TUYỆT ĐỐI: CHỈ ĐỌC TAB "HÔM NAY", BỎ QUA HOÀN TOÀN "TUẦN NÀY" & "THÁNG NÀY"!
- Ở góc trên bên phải bảng "Hiệu suất ngành" trong game luôn có 3 nút tab: [Hôm nay] | [Tuần này] | [Tháng này].
- Khi quay video, màn hình thường mở sẵn ở tab **"Tuần này"** vài giây đầu rồi người quay mới bấm sang tab **"Hôm nay"** (hoặc bấm lướt qua "Tuần này" / "Tháng này" ở đầu/cuối video).
- **LỆNH BẮT BUỘC**:
  1. **QUAN SÁT KỸ 3 NÚT TAB Ở GÓC TRÊN PHẢI**: nút đang được chọn sẽ có **khung nền TRẮNG nổi bật và chữ MÀU XANH DƯƠNG**, còn 2 nút không chọn là chữ màu xám không có khung trắng.
  2. **CHỈ ĐƯỢC ĐỌC** số liệu tổng quan ("overview") và danh sách nhân sự ("staff") ở những giây/khung hình mà nút **"Hôm nay"** đang có **khung trắng chữ xanh dương**!
  3. **BỎ QUA HOÀN TOÀN 100%** mọi giây/khung hình mà nút **"Tuần này"** hoặc **"Tháng này"** đang có khung trắng chữ xanh — TUYỆT ĐỐI KHÔNG đọc, KHÔNG lấy tên, KHÔNG lấy số, KHÔNG cộng dồn hay trộn bất kỳ số nào từ tab "Tuần này"/"Tháng này" vào kết quả 1 ngày!
  4. **LƯU Ý CUỘN BẢNG 4 DÒNG**: Khung bảng trên máy tính bảng chỉ hiện khoảng 4–5 dòng cùng lúc khi cuộn từ trên xuống dưới — hãy theo dõi đều từ đầu đến cuối đoạn "Hôm nay" (cả đoạn giữa như giây 15–30 và đoạn cuối) để KHÔNG BỎ SÓT nhân sự nào!
  5. **Xác định "screenTab"**:
     + Nếu trong video/ảnh CÓ đoạn/khung đang bật tab **"Hôm nay"** -> chỉ đọc đúng đoạn "Hôm nay" đó và trả "screenTab": "today" (kể cả đầu/cuối video có lướt qua "Tuần này").
     + CHỈ trả "screenTab": "week" (và để "staff": []) nếu TOÀN BỘ video/ảnh từ đầu đến cuối CHỈ mở "Tuần này" mà KHÔNG HỀ chuyển sang "Hôm nay" giây nào!
     + CHỈ trả "screenTab": "month" (và để "staff": []) nếu TOÀN BỘ video/ảnh chỉ mở "Tháng này".
     + Nếu ảnh chụp cắt sát vào bảng không thấy thanh tab -> coi là "screenTab": "today".
- Ngày đang ghi nhận của phiên quét này là: **Ngày ${dateDisplay}** (${recordDate || 'theo ngày hiện tại'}).
- Trong "summary" và "detailedDescription", BẮT BUỘC ghi rõ: **"Dữ liệu ngày ${dateDisplay} (chỉ lấy từ tab Hôm nay)"**.
- Nếu thấy ngày tháng cụ thể (DD/MM/YYYY hoặc YYYY-MM-DD) hiển thị ở góc màn hình/đồng hồ, ghi vào "detectedDate" dạng "YYYY-MM-DD", nếu không có thì trả "".

CẤU TRÚC CHUẨN 7 CỘT TRONG BẢNG CHI TIẾT EMS (từ trái sang phải):
1. "hoTen" — Cột 1 (Họ tên, bên trái)
2. "gioCoLuong" — Cột 2 (Giờ có lương, số nguyên nhỏ, VD: 0, 1, 2, 3, 5, 6)
3. "caCuu" — Cột 3 (Ca cứu, số nguyên)
4. "caBang" — Cột 4 (Ca băng / băng gạc, số nguyên)
5. "vienPhi" — Cột 5 (Viện phí USD, VD: "$4.152.000" -> 4152000; "$315.000" -> 315000 — ĐỌC CHÍNH XÁC TỪNG CHỮ SỐ NHÌN THẤY TRONG ẢNH, KHÔNG BỎ SỐ 0!)
6. "cuoc911" — Cột 6 (Cuộc 911, nằm giữa Viện phí và Điểm — ĐỌC ĐÚNG SỐ HIỂN THỊ TRONG ẢNH!)
7. "diem" — Cột 7 (Điểm, số in đậm bên phải ngay trên thanh màu xanh)

QUY TẮC CHỐNG BỊA SỐ (BẮT BUỘC TUÂN THỦ 100%):
- CHỈ ĐỌC ĐÚNG CON SỐ HIỂN THỊ TRỰC TIẾP BẰNG PIXEL TRONG ẢNH!
- TUYỆT ĐỐI KHÔNG TỰ TÍNH TOÁN SUY ĐOÁN, KHÔNG TỰ SỬA SỐ CHO KHỚP CÔNG THỨC, KHÔNG BỊA THÊM BẤT KỲ THÔNG TIN NÀO KHÔNG CÓ TRONG ẢNH (như số hiệu, cấp bậc, số phút...).
- Hãy đối chiếu thẳng hàng ngang (cùng 1 dòng ngang với tên đó) từ trái qua phải qua đủ 7 cột để không bao giờ lấy nhầm số của dòng trên hoặc dòng dưới!

QUY TẮC TÊN NHÂN SỰ (CHỐNG NHẬN LẦM NGƯỜI — BẮT BUỘC):
- Luôn ghi ĐÚNG CHÍNH XÁC 100% tên gốc nhìn thấy trên màn hình video vào trường "hoTen" (KHÔNG tự ý sửa tên người này thành tên người khác!).
- TUYỆT ĐỐI KHÔNG đánh đồng 2 người khác nhau chỉ vì trùng 1 từ đầu hoặc cuối (VD: "Lil Tunn" KHÁC "Lil Rolex", "Im Sara" KHÁC "Im Darwinn", "Boy Two" KHÁC "Boy One", "Chip S" KHÁC "Chip A", "Do Ty" KHÁC "Do Tu", "Master Luann" KHÁC "Master Minh").
- KHÔNG lấy dữ liệu từ khung "Nhân viên ưu tú" (Top 3 ở phía trên bảng) vì khung đó cộng gộp Ca cứu + Ca băng. Chỉ đọc từ bảng chi tiết 7 cột phía dưới.

${extractionRule}

CHỈ TRẢ VỀ JSON HỢP LỆ (không thêm markdown \`\`\`json):
{
  "summary": "Dữ liệu ngày ${dateDisplay} — Tóm tắt ngắn gọn 1-2 câu nội dung ảnh/video",
  "detailedDescription": "Mô tả chi tiết dữ liệu ngày ${dateDisplay} trong ảnh/video bằng tiếng Việt",
  "detectedItems": ["Ngày ghi nhận: ${dateDisplay}", "Chi tiết 2"],
  "screenTab": "today | week | month | unknown",
  "detectedDate": "YYYY-MM-DD hoặc chuỗi rỗng",
  "overview": {
    "caCuu": 0,
    "caBang": 0,
    "vienPhi": 0,
    "gioTruc": 0
  },
  "staff": [
    {
      "hoTen": "Tên gốc chính xác trên bảng",
      "sourceTab": "today",
      "ts": "0:20",
      "gioCoLuong": 0,
      "caCuu": 0,
      "caBang": 0,
      "vienPhi": 0,
      "cuoc911": 0,
      "diem": 0,
      "ghiChu": ""
    }
  ]
}`;
}

function parseNumber(val, fallback = 0) {
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val === 'number' && !Number.isNaN(val)) return val;
  const rawStr = String(val).trim();
  if (/^\$?\s*\d{1,3}([.,]\d{3})+/.test(rawStr)) {
    const digitsOnly = rawStr.replace(/[^\d]/g, '');
    return Number(digitsOnly) || fallback;
  }
  const cleaned = rawStr.replace(/[^0-9.-]/g, '');
  const n = Number(cleaned);
  return Number.isNaN(n) ? fallback : n;
}

function safeParseJson(text) {
  const trimmed = String(text || '').trim();
  const stripped = trimmed
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(stripped);
  } catch {
    const start = stripped.indexOf('{');
    const end = stripped.lastIndexOf('}');
    if (start !== -1 && end !== -1 && end > start) {
      return JSON.parse(stripped.slice(start, end + 1));
    }
    throw new Error('AI trả về định dạng không phải JSON hợp lệ.');
  }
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

function collapseRepeats(str) {
  return str.replace(/(.)\1+/g, '$1');
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

/**
 * Strict per-token similarity designed to prevent misidentifying different people
 * who share a prefix/surname (e.g. "Lil Tunn" vs "Lil Rolex", "Chip S" vs "Chip A",
 * "Boy Two" vs "Boy One", "Im Sara" vs "Im Darwinn").
 * Returns { score: 0..1, matchType: 'exact' | 'fuzzy' | 'none' }.
 */
export function evaluateNameMatch(videoNameRaw, excelTargetRaw) {
  const a = stripAccents(videoNameRaw);
  const b = stripAccents(excelTargetRaw);
  if (!a || !b) return { score: 0, matchType: 'none' };

  // 1. Exact accent-insensitive match
  if (a === b) return { score: 1.0, matchType: 'exact' };

  const aCompact = a.replace(/\s+/g, '');
  const bCompact = b.replace(/\s+/g, '');
  if (aCompact === bCompact) return { score: 0.99, matchType: 'exact' };

  // Repeated-letter typo only (e.g. "Fam Linhz" vs "Fam Linhzz", "Muntu Varo" vs "Muntu Varoo")
  if (collapseRepeats(aCompact) === collapseRepeats(bCompact)) {
    const diffLen = Math.abs(aCompact.length - bCompact.length);
    if (diffLen <= 2) return { score: 0.96, matchType: 'fuzzy' };
  }

  const aTokens = a.split(' ').filter(Boolean);
  const bTokens = b.split(' ').filter(Boolean);

  // Word count must match (rejects "Do Ty" matching "Do Ty Dep Trai")
  if (aTokens.length !== bTokens.length) {
    // Allow only single missing/extra space when full string edit distance <= 1
    if (aCompact.length >= 6 && bCompact.length >= 6 && levenshtein(aCompact, bCompact) <= 1) {
      return { score: 0.92, matchType: 'fuzzy' };
    }
    return { score: 0, matchType: 'none' };
  }

  // Single-word name
  if (aTokens.length === 1) {
    const tA = aTokens[0];
    const tB = bTokens[0];
    const minLen = Math.min(tA.length, tB.length);
    if (minLen <= 3) return { score: 0, matchType: 'none' };
    const dist = levenshtein(collapseRepeats(tA), collapseRepeats(tB));
    const maxDist = minLen <= 5 ? 1 : 2;
    if (dist <= maxDist) {
      return { score: 1 - dist / Math.max(tA.length, tB.length), matchType: 'fuzzy' };
    }
    return { score: 0, matchType: 'none' };
  }

  // Multi-word name: EVERY single word MUST match independently!
  // Sharing only 1 word (e.g. "Lil", "Im", "Boy", "Sun", "Chip", "Doctor") NEVER passes!
  let totalDist = 0;
  let tokenSimSum = 0;

  for (let i = 0; i < aTokens.length; i++) {
    const tA = aTokens[i];
    const tB = bTokens[i];
    if (tA === tB) {
      tokenSimSum += 1;
      continue;
    }

    const cA = collapseRepeats(tA);
    const cB = collapseRepeats(tB);
    const minLen = Math.min(tA.length, tB.length);
    const maxLen = Math.max(tA.length, tB.length);
    const dist = levenshtein(cA, cB);

    // Short tokens (len <= 2 like "S", "Ti", "Ty", "Im", "Do") MUST be exact!
    if (minLen <= 2) {
      return { score: 0, matchType: 'none' };
    }

    // Medium tokens (len 3..4 like "Two", "One", "Sun", "Boy", "Jut", "Tunn", "Sara", "Echo")
    if (maxLen <= 4) {
      // Allow 1 edit ONLY when first letter matches OR one is a strict 1-char insertion/deletion (e.g. Jut <-> Just)
      const isPrefixOrInsDel =
        dist === 1 && (tA[0] === tB[0] || Math.abs(tA.length - tB.length) === 1);
      if (!isPrefixOrInsDel) {
        return { score: 0, matchType: 'none' };
      }
      totalDist += dist;
      tokenSimSum += 1 - dist / maxLen;
      continue;
    }

    // Longer tokens (len >= 5 like "Ewithe" <-> "White", "Stonie" <-> "Stone", "Mistakes" <-> "Mistake")
    const rawDist = levenshtein(tA, tB);
    const effectiveDist = Math.min(dist, rawDist);
    // Allow up to 2 edits if token len >= 6 (handles "Ewithe" vs "White"), else 1 edit
    const allowed = maxLen >= 6 ? 2 : 1;
    if (effectiveDist > allowed) {
      return { score: 0, matchType: 'none' };
    }
    const sim = 1 - effectiveDist / maxLen;
    if (sim < 0.65) {
      return { score: 0, matchType: 'none' };
    }
    totalDist += effectiveDist;
    tokenSimSum += sim;
  }

  // Total edits across the entire multi-word name must be tight (<= 2)
  if (totalDist > 2) {
    return { score: 0, matchType: 'none' };
  }

  const avgSim = tokenSimSum / aTokens.length;
  return avgSim >= 0.82 ? { score: avgSim, matchType: 'fuzzy' } : { score: 0, matchType: 'none' };
}

export function matchTargetName(candidateName, targetNames) {
  if (!Array.isArray(targetNames) || !targetNames.length) return candidateName;

  let bestTarget = null;
  let bestScore = 0;

  for (const target of targetNames) {
    const res = evaluateNameMatch(candidateName, target);
    if (res.matchType !== 'none' && res.score > bestScore) {
      bestScore = res.score;
      bestTarget = target;
    }
  }

  return bestTarget;
}

/**
 * Smart multi-frame consensus merger:
 * Instead of blindly taking Math.max (which can adopt a misread hallucinated digit),
 * picks the reading with the highest EMS mathematical verification quality score!
 */
export function mergeStaffLists(lists) {
  const map = new Map();

  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      // Strictly reject any row tagged as coming from "week" or "month" tab!
      const srcTab = String(raw?.sourceTab || 'today').trim().toLowerCase();
      if (srcTab === 'week' || srcTab === 'month' || srcTab.includes('tuần') || srcTab.includes('tháng')) {
        continue;
      }
      const hoTen = String(raw?.hoTen || '').trim();
      if (!hoTen) continue;
      const key = normalizeName(hoTen);

      const candidate = {
        hoTen,
        videoName: String(raw?.videoName || hoTen).trim(),
        matchType: raw?.matchType === 'fuzzy' ? 'fuzzy' : 'exact',
        excelMatch: String(raw?.excelMatch || '').trim(),
        gioCoLuong: parseNumber(raw.gioCoLuong, 0),
        caCuu: parseNumber(raw.caCuu, 0),
        caBang: parseNumber(raw.caBang, 0),
        vienPhi: parseNumber(raw.vienPhi, 0),
        cuoc911: parseNumber(raw.cuoc911, 0),
        diem: parseNumber(raw.diem, 0),
        ghiChu: String(raw.ghiChu || '').trim(),
      };

      const candEval = evaluateEmsRowVerification(candidate);
      const enriched = {
        ...candidate,
        verified: candEval.verified,
        verifyNote: candEval.verifyNote,
        // Exact name match always dominates a fuzzy match (+200 bonus) so a fuzzy match can never overwrite an exact person!
        _quality: candEval.quality + (candidate.matchType === 'exact' ? 200 : 0),
      };

      const existing = map.get(key);
      if (!existing) {
        map.set(key, enriched);
      } else {
        // Choose whichever reading passes EMS math verification / has higher quality score!
        if (enriched._quality > existing._quality) {
          map.set(key, {
            ...enriched,
            hoTen: existing.hoTen.length >= enriched.hoTen.length ? existing.hoTen : enriched.hoTen,
            excelMatch: existing.excelMatch || enriched.excelMatch,
            ghiChu: enriched.ghiChu || existing.ghiChu,
          });
        } else if (enriched._quality === existing._quality) {
          // Tie-breaker: prefer non-zero cuoc911 or more complete fields
          const candNonZero =
            (enriched.cuoc911 > 0 ? 1 : 0) +
            (enriched.gioCoLuong > 0 ? 1 : 0) +
            (enriched.vienPhi > 0 ? 1 : 0);
          const existNonZero =
            (existing.cuoc911 > 0 ? 1 : 0) +
            (existing.gioCoLuong > 0 ? 1 : 0) +
            (existing.vienPhi > 0 ? 1 : 0);
          if (candNonZero > existNonZero) {
            map.set(key, {
              ...enriched,
              hoTen: existing.hoTen,
              excelMatch: existing.excelMatch || enriched.excelMatch,
              ghiChu: enriched.ghiChu || existing.ghiChu,
            });
          }
        }
      }
    }
  }

  return Array.from(map.values())
    .map(({ _quality, ...rest }) => rest)
    .sort((a, b) => b.diem - a.diem || b.caCuu - a.caCuu);
}

export function applyExcelNameFilter(staffList, targetNames) {
  if (!Array.isArray(targetNames) || !targetNames.length) {
    return {
      filteredStaff: staffList,
      missingTargetNames: [],
      unmatchedCandidates: [],
      ignoredCount: 0,
    };
  }

  // Deduplicate raw video staff first by their exact video name
  const uniqueVideoStaff = mergeStaffLists([staffList]);

  // Strict 1-to-1 matching:
  // Step 1: Lock ALL exact matches first so no fuzzy candidate can ever steal an exact person!
  const usedTargetIdx = new Set();
  const usedVideoIdx = new Set();
  const matched = [];

  for (let vIdx = 0; vIdx < uniqueVideoStaff.length; vIdx++) {
    const row = uniqueVideoStaff[vIdx];
    for (let tIdx = 0; tIdx < targetNames.length; tIdx++) {
      if (usedTargetIdx.has(tIdx)) continue;
      const res = evaluateNameMatch(row.hoTen, targetNames[tIdx]);
      if (res.matchType === 'exact') {
        usedTargetIdx.add(tIdx);
        usedVideoIdx.add(vIdx);
        matched.push({
          ...row,
          hoTen: targetNames[tIdx],
          videoName: row.hoTen,
          matchType: 'exact',
        });
        break;
      }
    }
  }

  // Step 2: Best-first 1-to-1 strict fuzzy assignment for ONLY still-unmatched targets
  const fuzzyPairs = [];
  for (let vIdx = 0; vIdx < uniqueVideoStaff.length; vIdx++) {
    if (usedVideoIdx.has(vIdx)) continue;
    for (let tIdx = 0; tIdx < targetNames.length; tIdx++) {
      if (usedTargetIdx.has(tIdx)) continue;
      const res = evaluateNameMatch(uniqueVideoStaff[vIdx].hoTen, targetNames[tIdx]);
      if (res.matchType === 'fuzzy') {
        fuzzyPairs.push({ vIdx, tIdx, score: res.score });
      }
    }
  }
  fuzzyPairs.sort((a, b) => b.score - a.score);

  for (const pair of fuzzyPairs) {
    if (usedVideoIdx.has(pair.vIdx) || usedTargetIdx.has(pair.tIdx)) continue;
    usedVideoIdx.add(pair.vIdx);
    usedTargetIdx.add(pair.tIdx);
    const row = uniqueVideoStaff[pair.vIdx];
    const canonical = targetNames[pair.tIdx];
    matched.push({
      ...row,
      hoTen: canonical,
      videoName: row.hoTen,
      matchType: 'fuzzy',
      ghiChu: `Khớp gần đúng từ video: "${row.hoTen}"`,
    });
  }

  const unmatched = uniqueVideoStaff.filter((_, idx) => !usedVideoIdx.has(idx));
  const foundKeys = new Set(matched.map((s) => stripAccents(s.hoTen)));
  const missingTargetNames = targetNames.filter((t) => !foundKeys.has(stripAccents(t)));

  // Preserve exact Excel STT order (1, 2, 3...)!
  const orderMap = new Map(targetNames.map((t, idx) => [stripAccents(t), idx]));
  matched.sort((a, b) => {
    const ia = orderMap.has(stripAccents(a.hoTen)) ? orderMap.get(stripAccents(a.hoTen)) : 9999;
    const ib = orderMap.has(stripAccents(b.hoTen)) ? orderMap.get(stripAccents(b.hoTen)) : 9999;
    return ia - ib;
  });

  return {
    filteredStaff: matched,
    missingTargetNames,
    unmatchedCandidates: unmatched,
    ignoredCount: unmatched.length,
  };
}

function normalizeResult(parsed) {
  const overviewRaw = parsed?.overview || {};
  const rawTab = parsed?.screenTab || parsed?.timeframeDetected;
  const screenTab = ['today', 'week', 'month'].includes(rawTab) ? rawTab : 'today';
  const detectedDateRaw = String(parsed?.detectedDate || '').trim();
  const detectedDate = /^\d{4}-\d{2}-\d{2}$/.test(detectedDateRaw) ? detectedDateRaw : '';
  const isWrongTabOnly = screenTab === 'week' || screenTab === 'month';

  return {
    summary: String(parsed?.summary || 'Đã hoàn tất phân tích hình ảnh/video.'),
    detailedDescription: String(parsed?.detailedDescription || parsed?.summary || ''),
    detectedItems: Array.isArray(parsed?.detectedItems)
      ? parsed.detectedItems.map((x) => String(x)).filter(Boolean)
      : [],
    screenTab,
    detectedDate,
    // Hard-block weekly/monthly overview & staff from ever polluting daily records!
    overview: isWrongTabOnly
      ? { caCuu: null, caBang: null, vienPhi: null, gioTruc: null }
      : {
          caCuu:
            overviewRaw.caCuu !== null && overviewRaw.caCuu !== undefined
              ? parseNumber(overviewRaw.caCuu, null)
              : null,
          caBang:
            overviewRaw.caBang !== null && overviewRaw.caBang !== undefined
              ? parseNumber(overviewRaw.caBang, null)
              : null,
          vienPhi:
            overviewRaw.vienPhi !== null && overviewRaw.vienPhi !== undefined
              ? parseNumber(overviewRaw.vienPhi, null)
              : null,
          gioTruc:
            overviewRaw.gioTruc !== null && overviewRaw.gioTruc !== undefined
              ? parseNumber(overviewRaw.gioTruc, null)
              : null,
        },
    staff: isWrongTabOnly ? [] : mergeStaffLists([parsed?.staff || []]),
  };
}

function resolveApiKey(userApiKey) {
  const key = (userApiKey || process.env.GEMINI_API_KEY || '').trim();
  if (!key) {
    const err = new Error(
      'Chưa có Gemini API Key. Hãy nhập API Key ở nút "Cài đặt AI" góc phải (miễn phí tại aistudio.google.com/apikey) hoặc dùng nút "Chạy thử AI Demo".'
    );
    err.code = 'MISSING_API_KEY';
    throw err;
  }
  return key;
}

export async function analyzeImageBatch({
  files,
  apiKey,
  model,
  customPrompt,
  sourceType = 'image',
  targetNames = [],
  deepHunt = false,
  recordDate = '',
}) {
  const resolvedKey = resolveApiKey(apiKey);
  let activeModel = resolveModelName(model);
  let usedFallback = false;
  const ai = new GoogleGenAI({ apiKey: resolvedKey });
  const promptHeader = buildSystemPrompt(targetNames, deepHunt, recordDate);

  // Sharp 3-frame batches with MEDIA_RESOLUTION_HIGH for higher accuracy
  const BATCH_SIZE = 3;
  const batchResults = [];

  for (let i = 0; i < files.length; i += BATCH_SIZE) {
    if (i > 0) {
      await sleep(200);
    }

    const chunk = files.slice(i, i + BATCH_SIZE);
    const parts = [
      {
        text: `${promptHeader}\n\nĐây là cụm khung hình HD ${Math.floor(i / BATCH_SIZE) + 1}/${Math.ceil(
          files.length / BATCH_SIZE
        )} (${chunk.length} ảnh từ ${sourceType === 'video' ? 'video cuộn bảng EMS' : 'hình ảnh tải lên'}).${
          customPrompt ? `\nYêu cầu bổ sung từ người dùng: ${customPrompt}` : ''
        }\nHãy đọc chính xác từng dòng hiển thị trên ảnh cho NGÀY ${recordDate || 'hiện tại'} rồi trả về JSON chuẩn.`,
      },
      ...chunk.map((file) => ({
        inlineData: {
          mimeType: file.mimetype || 'image/jpeg',
          data: file.buffer.toString('base64'),
        },
      })),
    ];

    const generated = await generateContentResilient(
      ai,
      activeModel,
      [{ role: 'user', parts }],
      {
        temperature: 0.0,
        thinkingConfig: { thinkingBudget: 1024 },
        mediaResolution: MediaResolution.MEDIA_RESOLUTION_HIGH,
        responseMimeType: 'application/json',
      }
    );
    activeModel = generated.usedModel;
    if (generated.fallbackUsed) usedFallback = true;

    const parsed = safeParseJson(generated.response.text);
    batchResults.push(normalizeResult(parsed));
  }

  const todayBatches = batchResults.filter((b) => b.screenTab === 'today');
  const activeBatches = todayBatches.length > 0 ? todayBatches : batchResults;
  const mergedAllStaff = mergeStaffLists(activeBatches.map((b) => b.staff));
  const { filteredStaff, missingTargetNames, unmatchedCandidates, ignoredCount } = applyExcelNameFilter(
    mergedAllStaff,
    targetNames
  );

  const firstWithOverview =
    activeBatches.find(
      (b) =>
        b.overview.caCuu !== null ||
        b.overview.caBang !== null ||
        b.overview.vienPhi !== null ||
        b.overview.gioTruc !== null
    ) || activeBatches[0];

  const resolvedScreenTab =
    todayBatches.length > 0
      ? 'today'
      : batchResults.find((b) => b.screenTab && b.screenTab !== 'unknown')?.screenTab || 'today';
  const firstWithDate = activeBatches.find((b) => b.detectedDate)?.detectedDate || recordDate || '';
  const uniqueDetectedItems = Array.from(
    new Set(batchResults.flatMap((b) => b.detectedItems))
  ).slice(0, 15);

  const combinedDescriptions = batchResults
    .map((b, idx) =>
      batchResults.length > 1 ? `Phần ${idx + 1}: ${b.detailedDescription}` : b.detailedDescription
    )
    .filter(Boolean)
    .join('\n\n');

  return {
    modelUsed: usedFallback ? `${activeModel} (Dự phòng • HD)` : `${activeModel} (HD)`,
    framesAnalyzed: files.length,
    summary: batchResults[0]?.summary || 'Đã hoàn tất phân tích theo ngày.',
    detailedDescription: combinedDescriptions,
    detectedItems: uniqueDetectedItems,
    screenTab: resolvedScreenTab,
    detectedDate: firstWithDate,
    overview: firstWithOverview?.overview || {
      caCuu: null,
      caBang: null,
      vienPhi: null,
      gioTruc: null,
    },
    staff: filteredStaff,
    excelFilterApplied: Array.isArray(targetNames) && targetNames.length > 0,
    missingTargetNames,
    unmatchedCandidates,
    ignoredCount,
  };
}

export async function extractNamesFromImages({ files, apiKey, model }) {
  const resolvedKey = resolveApiKey(apiKey);
  const ai = new GoogleGenAI({ apiKey: resolvedKey });
  const requestedModel = resolveModelName(model);

  const prompt = `Bạn là chuyên gia OCR độ chính xác cao đọc DANH SÁCH TÊN NHÂN SỰ từ ảnh chụp bảng Excel, Google Sheets, danh sách Discord hoặc bảng nhân sự EMS.

NHIỆM VỤ:
- Đọc CHÍNH XÁC TỪNG CHỮ CÁI của TẤT CẢ họ tên / tên nhân sự xuất hiện trong ảnh, GIỮ ĐÚNG THỨ TỰ STT TỪ TRÊN XUỐNG DƯỚI (1, 2, 3, 4...).
- Soi cực kỹ từng ký tự tiếng Anh/Việt để KHÔNG đọc nhầm (VD: "Just Echo" không viết thành "Jut Echo", "Michael White" không viết thành "Michael Ewithe", "Drip Stone", "Mistakes Ti", "Sun Moon", "Boy Two", "Tzuonq Luve").
- BỎ QUA hoàn toàn tiêu đề cột (STT, Họ tên, Tên, Chức vụ, Ca cứu, Ca băng, Điểm, Ghi chú, Tổng...), số thứ tự, ngày giờ, chức vụ, tiền tệ và nút giao diện.
- Không lặp lại tên trùng nhau.

CHỈ TRẢ VỀ JSON HỢP LỆ (không thêm markdown):
{
  "names": ["Tên STT 1", "Tên STT 2", "Tên STT 3"],
  "notes": "Mô tả ngắn 1 câu về ảnh bảng danh sách vừa đọc"
}`;

  const parts = [
    { text: prompt },
    ...files.map((file) => ({
      inlineData: {
        mimeType: file.mimetype || 'image/jpeg',
        data: file.buffer.toString('base64'),
      },
    })),
  ];

  const { response, usedModel, fallbackUsed } = await generateContentResilient(
    ai,
    requestedModel,
    [{ role: 'user', parts }],
    {
      temperature: 0.0,
      thinkingConfig: { thinkingBudget: 0 },
      mediaResolution: MediaResolution.MEDIA_RESOLUTION_HIGH,
      responseMimeType: 'application/json',
    }
  );

  const parsed = safeParseJson(response.text);
  const rawNames = Array.isArray(parsed?.names) ? parsed.names : [];
  const seen = new Set();
  const names = [];
  for (const item of rawNames) {
    const clean = String(item || '').trim().replace(/\s+/g, ' ');
    if (!clean || /^\d+$/.test(clean)) continue;
    const key = stripAccents(clean);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    names.push(clean);
  }

  return {
    names,
    notes: String(parsed?.notes || `AI đã đọc được ${names.length} tên theo đúng thứ tự từ ảnh.`),
    modelUsed: fallbackUsed ? `${usedModel} (Dự phòng • HD)` : `${usedModel} (HD)`,
  };
}

export async function chatVerifyMedia({
  files = [],
  frameIndices = [],
  question,
  history = [],
  excelNames = [],
  apiKey,
  model,
}) {
  if (!Array.isArray(files) || files.length === 0) {
    return {
      reply:
        'Chưa có hình ảnh hoặc video nào để AI soi trực tiếp. Bạn hãy dán nhanh ảnh chụp màn hình (Ctrl + V) ngay vào ô chat hoặc tải Video/Ảnh ở khung phía trên trước nhé!',
      foundPeople: [],
      framesChecked: 0,
      modelUsed: 'Kiểm tra cục bộ',
    };
  }

  const resolvedKey = resolveApiKey(apiKey);
  const ai = new GoogleGenAI({ apiKey: resolvedKey });
  const requestedModel = resolveModelName(model);

  const systemInstruction = `Bạn là chuyên gia AI thị giác độ chính xác cao (High-Precision OCR), đang trực tiếp soi các khung hình ảnh bảng "Hiệu suất ngành • EMS" để kiểm tra lại chính xác 1-1 cho người dùng.

QUY TẮC SỐ 1 — CHỈ ĐỌC TAB "HÔM NAY", BỎ QUA HOÀN TOÀN "TUẦN NÀY" & "THÁNG NÀY":
- Kiểm tra góc trên bên phải mỗi khung hình có 3 nút tab: [Hôm nay] | [Tuần này] | [Tháng này].
- Nút đang chọn có nền TRẮNG + chữ XANH DƯƠNG.
- CHỈ được đọc số liệu ở khung hình đang bật **"Hôm nay"** (hoặc ảnh chụp cắt cận bảng không thấy thanh tab).
- Nếu khung hình đang mở **"Tuần này"** hoặc **"Tháng này"** -> BỎ QUA HOÀN TOÀN khung đó, KHÔNG đưa số liệu tuần/tháng vào "foundPeople" (nếu chỉ thấy tên người đó ở tab Tuần này, hãy ghi rõ trong "reply": "Chỉ thấy ở tab Tuần này, không có ở tab Hôm nay" và để "foundPeople": []!).

QUY TẮC SỐ 2 — CHÍNH XÁC TUYỆT ĐỐI & CẤM BỊA SỐ:
1. CHỈ đọc đúng chữ & số thực sự nhìn thấy bằng mắt trên khung hình đính kèm. Cấm bịa thêm thông tin không có trên ảnh.
2. Dóng thật thẳng hàng ngang đúng 7 cột từ trái sang phải của đúng dòng chứa tên đó:
   Cột 1: Họ tên | Cột 2: Giờ có lương | Cột 3: Ca cứu | Cột 4: Ca băng | Cột 5: Viện phí | Cột 6: Cuộc 911 | Cột 7: Điểm.
3. Tự kiểm chứng bằng mắt ngay tại dòng đó theo công thức EMS:
   • Viện phí = Ca cứu × 8.000 + Ca băng × 4.000
   • Điểm = Ca cứu × 2 + Ca băng × 2 + Cuộc 911 + Giờ có lương
   Nếu nhẩm thấy lệch -> soi lại ngay hàng ngang đó xem có đọc nhầm chữ số (3/8, 5/6, 1/7) hay nhìn nhầm dòng trên/dưới không!
4. TUYỆT ĐỐI KHÔNG nhận nhầm 2 người khác nhau chỉ vì trùng 1 từ (VD: "Lil Tunn" khác "Lil Rolex", "Boy Two" khác "Boy One", "Chip S" khác "Chip A").
5. Ghi rõ số hiệu KHUNG HÌNH thật (đúng nhãn "[Khung #X]" đi kèm ảnh) vào cả "reply" và "frameNumber".
6. Nếu KHÔNG thấy người được hỏi trong các khung hình này -> trả "foundPeople": [] và nói rõ ngắn gọn là chưa thấy trong cụm khung này.

DANH SÁCH TÊN EXCEL THAM KHẢO (${excelNames.length} tên):
${excelNames.length ? excelNames.map((n, i) => `${i + 1}. ${n}`).join('\n') : '(Không dùng bộ lọc Excel)'}

CHỈ TRẢ VỀ JSON HỢP LỆ (không thêm markdown \`\`\`json):
{
  "reply": "Câu trả lời ngắn gọn, rõ ràng, trung thực bằng tiếng Việt: ghi rõ thấy ở Khung #X nào (tab Hôm nay) kèm đúng 7 cột số liệu, hoặc nói rõ không tìm thấy.",
  "foundPeople": [
    {
      "hoTen": "Tên chính xác",
      "videoName": "Tên gốc hiển thị trên ảnh",
      "sourceTab": "today",
      "gioCoLuong": 0,
      "caCuu": 0,
      "caBang": 0,
      "vienPhi": 0,
      "cuoc911": 0,
      "diem": 0,
      "frameNumber": 1,
      "frameHint": "Khung #1"
    }
  ]
}`;

  const historyBlock =
    Array.isArray(history) && history.length
      ? `\nLỊCH SỬ TRÒ CHUYỆN GẦN NHẤT:\n${history
          .slice(-4)
          .map((h) => `${h.role === 'user' ? 'Người dùng' : 'AI'}: ${h.content}`)
          .join('\n')}\n`
      : '';

  const parts = [
    {
      text: `${systemInstruction}${historyBlock}\nYÊU CẦU KIỂM TRA CỦA NGƯỜI DÙNG (soi trực tiếp ${files.length} khung hình đính kèm bên dưới, CHỈ lấy tab Hôm nay):\n"${question}"`,
    },
    ...files.flatMap((file, idx) => {
      const realFrameNo = Number(frameIndices[idx]) || idx + 1;
      return [
        { text: `[Khung #${realFrameNo} — ${file.originalname || `frame-${realFrameNo}`}]` },
        {
          inlineData: {
            mimeType: file.mimetype || 'image/jpeg',
            data: file.buffer.toString('base64'),
          },
        },
      ];
    }),
  ];

  const { response, usedModel, fallbackUsed } = await generateContentResilient(
    ai,
    requestedModel,
    [{ role: 'user', parts }],
    {
      temperature: 0.0,
      thinkingConfig: { thinkingBudget: 1024 },
      mediaResolution: MediaResolution.MEDIA_RESOLUTION_HIGH,
      responseMimeType: 'application/json',
    }
  );

  const parsed = safeParseJson(response.text);
  const rawPeople = Array.isArray(parsed?.foundPeople) ? parsed.foundPeople : [];

  const foundPeople = rawPeople
    .map((p) => {
      const srcTab = String(p?.sourceTab || 'today').trim().toLowerCase();
      if (srcTab === 'week' || srcTab === 'month' || srcTab.includes('tuần') || srcTab.includes('tháng')) {
        return null;
      }
      const rawVideoName = String(p?.videoName || p?.hoTen || '').trim();
      const rawHoTen = String(p?.hoTen || rawVideoName).trim();
      if (!rawHoTen) return null;
      const canonical =
        Array.isArray(excelNames) && excelNames.length > 0
          ? matchTargetName(rawVideoName, excelNames) || matchTargetName(rawHoTen, excelNames) || rawHoTen
          : rawHoTen;
      const frameNumber = parseNumber(p?.frameNumber, 0);
      const row = {
        hoTen: canonical,
        videoName: rawVideoName,
        gioCoLuong: parseNumber(p?.gioCoLuong, 0),
        caCuu: parseNumber(p?.caCuu, 0),
        caBang: parseNumber(p?.caBang, 0),
        vienPhi: parseNumber(p?.vienPhi, 0),
        cuoc911: parseNumber(p?.cuoc911, 0),
        diem: parseNumber(p?.diem, 0),
        frameNumber: frameNumber > 0 ? frameNumber : null,
        frameHint:
          String(p?.frameHint || '').trim() || (frameNumber > 0 ? `Khung #${frameNumber}` : ''),
      };
      const ev = evaluateEmsRowVerification(row);
      return {
        ...row,
        verified: ev.verified,
        verifyNote: ev.verifyNote,
      };
    })
    .filter(Boolean);

  return {
    reply: String(parsed?.reply || 'Đã kiểm tra xong các khung hình đính kèm.'),
    foundPeople,
    framesChecked: files.length,
    modelUsed: fallbackUsed ? `${usedModel} (Dự phòng • HD)` : `${usedModel} (HD)`,
  };
}

export async function analyzeNativeVideo({
  filePath,
  mimeType,
  apiKey,
  model,
  customPrompt,
  targetNames = [],
  recordDate = '',
}) {
  const resolvedKey = resolveApiKey(apiKey);
  const resolvedModel = resolveModelName(model);
  const ai = new GoogleGenAI({ apiKey: resolvedKey });
  const promptHeader = buildSystemPrompt(targetNames, false, recordDate);

  let uploadedFile = null;
  try {
    uploadedFile = await ai.files.upload({
      file: filePath,
      config: { mimeType: mimeType || 'video/mp4' },
    });

    let fileState = uploadedFile;
    let attempts = 0;
    while (fileState.state === 'PROCESSING' && attempts < 45) {
      await sleep(2000);
      fileState = await ai.files.get({ name: uploadedFile.name });
      attempts++;
    }

    if (fileState.state === 'FAILED') {
      throw new Error('Gemini không thể xử lý video này. Hãy dùng chế độ "Quét khung HD thông minh".');
    }

    const { response, usedModel, fallbackUsed } = await generateContentResilient(
      ai,
      resolvedModel,
      [
        {
          role: 'user',
          parts: [
            {
              fileData: {
                fileUri: fileState.uri,
                mimeType: fileState.mimeType || mimeType || 'video/mp4',
              },
              videoMetadata: { fps: 2 },
            },
            {
              text: `${promptHeader}\n\nHãy xem TOÀN BỘ video từ giây đầu đến giây cuối, đọc hết tất cả các dòng xuất hiện khi cuộn bảng, tự kiểm chứng số liệu theo công thức Viện phí & Điểm rồi xuất JSON.${
                customPrompt ? `\nYêu cầu bổ sung từ người dùng: ${customPrompt}` : ''
              }`,
            },
          ],
        },
      ],
      {
        temperature: 0.0,
        mediaResolution: MediaResolution.MEDIA_RESOLUTION_HIGH,
        responseMimeType: 'application/json',
      }
    );

    const parsed = normalizeResult(safeParseJson(response.text));
    const { filteredStaff, missingTargetNames, unmatchedCandidates, ignoredCount } =
      applyExcelNameFilter(parsed.staff, targetNames);

    return {
      modelUsed: fallbackUsed
        ? `${usedModel} (Video 2fps • Dự phòng)`
        : `${usedModel} (Video 2fps HD)`,
      framesAnalyzed: null,
      ...parsed,
      detectedDate: parsed.detectedDate || recordDate || '',
      staff: filteredStaff,
      excelFilterApplied: Array.isArray(targetNames) && targetNames.length > 0,
      missingTargetNames,
      unmatchedCandidates,
      ignoredCount,
    };
  } finally {
    if (uploadedFile?.name) {
      try {
        await ai.files.delete({ name: uploadedFile.name });
      } catch {
        // Ignore cleanup errors
      }
    }
    if (filePath && fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}

// Short-lived in-memory map for resumable upload sessions (prevents SSRF & browser CORS issues)
const activeVideoUploads = new Map(); // sessionId -> { uploadUrl, createdAt }
const UPLOAD_SESSION_TTL_MS = 30 * 60 * 1000;

function cleanupExpiredUploadSessions() {
  const now = Date.now();
  for (const [sid, entry] of activeVideoUploads.entries()) {
    if (now - entry.createdAt > UPLOAD_SESSION_TTL_MS) {
      activeVideoUploads.delete(sid);
    }
  }
}

export async function startGeminiVideoUploadSession({
  fileName = 'ems-video.mp4',
  mimeType = 'video/mp4',
  fileSize = 0,
  apiKey,
}) {
  cleanupExpiredUploadSessions();
  const resolvedKey = resolveApiKey(apiKey);
  const sizeNum = Number(fileSize) || 0;
  if (sizeNum <= 0) {
    throw new Error('Dung lượng video không hợp lệ.');
  }
  const MAX_GEMINI_FILE_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB Gemini File API limit
  if (sizeNum > MAX_GEMINI_FILE_BYTES) {
    throw new Error('Video vượt quá giới hạn tối đa 2 GB của Google Gemini File API.');
  }

  const res = await fetch('https://generativelanguage.googleapis.com/upload/v1beta/files', {
    method: 'POST',
    headers: {
      'x-goog-api-key': resolvedKey,
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(sizeNum),
      'X-Goog-Upload-Header-Content-Type': mimeType || 'video/mp4',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      file: { display_name: String(fileName || 'ems-video.mp4').slice(0, 120) },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const err = new Error(errText || `Google File API trả về lỗi (${res.status})`);
    err.status = res.status;
    throw err;
  }

  const uploadUrl = res.headers.get('x-goog-upload-url');
  if (!uploadUrl) {
    throw new Error('Không nhận được đường dẫn tải lên từ Google Gemini File API.');
  }

  const granularity = Number(res.headers.get('x-goog-upload-chunk-granularity')) || 8 * 1024 * 1024;
  // Keep server-proxied fallback chunks at 8 MiB (reliable on Render Free Tier without hitting proxy timeouts)
  const targetChunk = 8 * 1024 * 1024;
  const chunkSize =
    granularity >= targetChunk
      ? granularity
      : Math.max(granularity, Math.floor(targetChunk / granularity) * granularity);

  const sessionId = `vid-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  activeVideoUploads.set(sessionId, { uploadUrl, createdAt: Date.now() });

  return { sessionId, chunkSize };
}

export async function uploadGeminiVideoChunk({ sessionId, offset = 0, chunkBuffer, isFinal = false }) {
  const entry = activeVideoUploads.get(String(sessionId || ''));
  if (!entry?.uploadUrl) {
    const err = new Error('Phiên tải video đã hết hạn hoặc máy chủ vừa khởi động lại. Hãy bấm Thử lại!');
    err.status = 410;
    throw err;
  }

  const command = isFinal ? 'upload, finalize' : 'upload';
  const res = await fetch(entry.uploadUrl, {
    method: 'POST',
    headers: {
      'Content-Length': String(chunkBuffer.length),
      'X-Goog-Upload-Offset': String(Number(offset) || 0),
      'X-Goog-Upload-Command': command,
    },
    body: chunkBuffer,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const err = new Error(errText || `Google File API lỗi khi nhận gói dữ liệu (${res.status})`);
    err.status = res.status;
    throw err;
  }

  if (isFinal) {
    activeVideoUploads.delete(String(sessionId));
    const json = await res.json().catch(() => ({}));
    const fileObj = json.file || json;
    if (!fileObj?.uri || !fileObj?.name) {
      throw new Error('Google File API không trả về mã video sau khi tải xong.');
    }
    return {
      done: true,
      file: {
        name: fileObj.name,
        uri: fileObj.uri,
        mimeType: fileObj.mimeType || 'video/mp4',
        state: fileObj.state || 'PROCESSING',
      },
    };
  }

  return {
    done: false,
    uploadStatus: res.headers.get('x-goog-upload-status') || 'active',
  };
}

export async function getGeminiFileStatus({ fileName, apiKey }) {
  const resolvedKey = resolveApiKey(apiKey);
  const ai = new GoogleGenAI({ apiKey: resolvedKey });
  const f = await ai.files.get({ name: String(fileName || '').trim() });
  return {
    name: f.name,
    uri: f.uri,
    mimeType: f.mimeType || 'video/mp4',
    state: f.state || 'PROCESSING',
  };
}

export async function analyzeUploadedVideoUri({
  fileUri,
  fileName,
  mimeType = 'video/mp4',
  apiKey,
  model,
  customPrompt = '',
  targetNames = [],
  recordDate = '',
  onProgress,
}) {
  const resolvedKey = resolveApiKey(apiKey);
  const resolvedModel = resolveModelName(model);
  const ai = new GoogleGenAI({ apiKey: resolvedKey });
  const promptHeader = buildSystemPrompt(targetNames, false, recordDate);

  try {
    const hasTargets = Array.isArray(targetNames) && targetNames.length > 0;
    const pass1Instruction = hasTargets
      ? `${promptHeader}\n\nNHIỆM VỤ CỐT LÕI (NHANH & KHÔNG BỎ SÓT NHƯ GEMINI CHÍNH HÃNG):
1. CHỈ ĐỌC duy nhất đoạn video đang bật nút tab "Hôm nay" (nền trắng chữ xanh dương) — BỎ QUA HOÀN TOÀN đoạn mở "Tuần này"/"Tháng này"!
2. CHỈ TÌM VÀ XUẤT ĐÚNG ${targetNames.length} TÊN TRONG DANH SÁCH EXCEL Ở TRÊN — TUYỆT ĐỐI KHÔNG xuất tên ngoài Excel để tiết kiệm thời gian và tập trung 100% vào đúng ${targetNames.length} tên này!
3. Rà kỹ toàn bộ video từ giây 0:00 đến giây cuối cùng (chú ý đặc biệt đoạn giữa 0:15–0:35 khi bảng cuộn qua 4–5 dòng/lần), ghi rõ mốc giây "ts" (VD: "0:20") cho mỗi tên tìm thấy, đọc thẳng hàng ngang đủ 7 cột rồi kiểm tra bằng mắt công thức Viện phí & Điểm ngay tại dòng đó.
4. Viết "summary" và "detailedDescription" thật ngắn gọn (1 câu) để trả JSON nhanh nhất.${
          customPrompt ? `\nYêu cầu bổ sung từ người dùng: ${customPrompt}` : ''
        }`
      : `${promptHeader}\n\nQUAN TRỌNG NHẤT: Video có thể mở sẵn tab "Tuần này" vài giây rồi mới bấm sang "Hôm nay" — HÃY BỎ QUA HOÀN TOÀN mọi giây đang mở "Tuần này"/"Tháng này"! CHỈ ĐỌC duy nhất đoạn video đang bật nút tab "Hôm nay" (khung trắng chữ xanh dương), đọc tuần tự từng dòng từ trên xuống dưới (không nhảy cóc) đủ 7 cột số liệu rồi xuất JSON ngay (viết summary/detailedDescription ngắn gọn 1 câu để trả kết quả nhanh nhất).${
          customPrompt ? `\nYêu cầu bổ sung từ người dùng: ${customPrompt}` : ''
        }`;

    // PASS 1: Fast + Ultra-Sharp Excel-Focused Video Vision (2fps HD + capped 2048 thinking tokens)
    // - Only outputs the Excel target rows (5x fewer output tokens -> much faster & zero attention fatigue!)
    // - thinkingBudget: 2048 (~3-6s) lets Gemini mentally scan the ENTIRE 0:00->end timeline against the Excel checklist
    // - If a model rejects thinkingBudget, stripOneIncompatibleParam removes ONLY thinkingConfig while keeping 2fps HD!
    const { text, usedModel, fallbackUsed } = await generateContentStreamResilient(
      ai,
      resolvedModel,
      [
        {
          role: 'user',
          parts: [
            {
              fileData: {
                fileUri,
                mimeType: mimeType || 'video/mp4',
              },
              videoMetadata: { fps: 2 },
            },
            {
              text: pass1Instruction,
            },
          ],
        },
      ],
      {
        temperature: 0.0,
        thinkingConfig: { thinkingBudget: 2048 },
        mediaResolution: MediaResolution.MEDIA_RESOLUTION_HIGH,
        responseMimeType: 'application/json',
      },
      onProgress
    );

    const parsed = normalizeResult(safeParseJson(text));
    let combinedStaff = [...parsed.staff];
    let filterPass1 = applyExcelNameFilter(combinedStaff, targetNames);
    let fixedCount = 0;

    // PASS 2 (ZERO-UPLOAD 3fps HD SURGICAL RESCUE):
    // Runs ONLY if Pass 1 missed 1..12 Excel names (e.g. fast scroll around 0:20 like "Master Luann")
    // or had 1..6 rows that didn't match EMS math 100%. Uses the ALREADY-UPLOADED fileUri (0s upload, ~5-8s total)!
    const suspectRows = filterPass1.filteredStaff.filter((row) => {
      const hasActivity = row.caCuu > 0 || row.caBang > 0 || row.vienPhi > 0 || row.diem > 0;
      if (!hasActivity) return false;
      return !evaluateEmsRowVerification(row).bothExact;
    });

    const missingToRescue =
      hasTargets && filterPass1.missingTargetNames.length > 0 && filterPass1.missingTargetNames.length <= 12
        ? filterPass1.missingTargetNames
        : [];
    const suspectsToRecheck = suspectRows.slice(0, 6).map((r) => r.hoTen);
    const targetsToRecheck = Array.from(new Set([...missingToRescue, ...suspectsToRecheck]));

    if (parsed.screenTab === 'today' && targetsToRecheck.length > 0) {
      onProgress?.({
        stage: 'pass2_start',
        model: usedModel,
        missingCount: missingToRescue.length,
        suspectCount: suspectsToRecheck.length,
        missingPreview: missingToRescue.slice(0, 3).join(', '),
      });

      try {
        const rescueHeader = buildSystemPrompt(targetsToRecheck, true, recordDate);
        const rescuePrompt = `${rescueHeader}\n\nĐÂY LÀ VÒNG SOI CHÍNH XÁC 3FPS HD TRÊN CHÍNH VIDEO NÀY:
- Lượt đọc trước còn thiếu hoặc cần kiểm tra lại ĐÚNG ${targetsToRecheck.length} TÊN EXCEL SAU: ${targetsToRecheck.join(', ')}.
- Hãy tua kỹ toàn bộ đoạn tab "Hôm nay" (khung trắng chữ xanh dương) từ giây đầu đến giây cuối (đặc biệt chú ý các đoạn cuộn nhanh ở giữa video 0:10–0:35 và cuối video).
- CHỈ XUẤT những tên trong ${targetsToRecheck.length} tên trên mà bạn THỰC SỰ NHÌN THẤY RÕ trên bảng (kèm mốc giây "ts" như "0:20" và đủ 7 cột số liệu khớp chuẩn công thức Viện phí & Điểm).
- Nếu người nào THẬT SỰ KHÔNG CÓ trong video -> BỎ QUA (TUYỆT ĐỐI KHÔNG bịa số và KHÔNG copy số của người khác)!`;

        const rescueRes = await generateContentStreamResilient(
          ai,
          usedModel,
          [
            {
              role: 'user',
              parts: [
                {
                  fileData: {
                    fileUri,
                    mimeType: mimeType || 'video/mp4',
                  },
                  videoMetadata: { fps: 3 },
                },
                {
                  text: rescuePrompt,
                },
              ],
            },
          ],
          {
            temperature: 0.0,
            thinkingConfig: { thinkingBudget: 1536 },
            mediaResolution: MediaResolution.MEDIA_RESOLUTION_HIGH,
            responseMimeType: 'application/json',
          },
          (ev) => {
            if (ev.stage === 'streaming_staff') {
              onProgress?.({
                stage: 'pass2_streaming',
                model: ev.model,
                count: ev.count,
                latestName: ev.latestName,
              });
            }
          }
        );

        const rescueParsed = normalizeResult(safeParseJson(rescueRes.text));
        if (rescueParsed.screenTab === 'today' && rescueParsed.staff.length > 0) {
          // Fingerprint Pass-1 active rows so a hallucinated copy of another person's numbers is NEVER accepted
          const pass1Fingerprints = new Set(
            filterPass1.filteredStaff
              .filter((r) => r.caCuu > 0 || r.caBang > 0 || r.diem > 0)
              .map((r) => `${r.caCuu}|${r.caBang}|${r.vienPhi}|${r.diem}`)
          );
          const suspectKeySet = new Set(suspectsToRecheck.map((n) => stripAccents(n)));

          for (const cand of rescueParsed.staff) {
            const matchedTarget = matchTargetName(cand.hoTen, targetsToRecheck);
            if (!matchedTarget) continue;

            const isSuspectRecheck = suspectKeySet.has(stripAccents(matchedTarget));
            const ev = evaluateEmsRowVerification(cand);
            const isZeroCaseSalary =
              cand.caCuu === 0 &&
              cand.caBang === 0 &&
              cand.vienPhi === 0 &&
              (cand.gioCoLuong > 0 || cand.cuoc911 > 0);
            const hasActivity = cand.caCuu > 0 || cand.caBang > 0 || cand.vienPhi > 0 || cand.diem > 0;
            const fp = `${cand.caCuu}|${cand.caBang}|${cand.vienPhi}|${cand.diem}`;

            if (!isSuspectRecheck) {
              // Missing name rescue: require genuine EMS math verification (or valid zero-case salary) and non-cloned row
              if (!ev.verified && !isZeroCaseSalary) continue;
              if (hasActivity && pass1Fingerprints.has(fp)) continue;
              combinedStaff.push({ ...cand, hoTen: matchedTarget, videoName: cand.hoTen });
              if (hasActivity) pass1Fingerprints.add(fp);
              fixedCount++;
            } else if (ev.verified) {
              // Suspect row recheck: let mergeStaffLists pick the higher-quality verified reading
              combinedStaff.push({ ...cand, hoTen: matchedTarget, videoName: cand.hoTen });
              fixedCount++;
            }
          }
        }
      } catch (rescueErr) {
        console.warn('Vòng soi bổ sung 3fps gặp lỗi nhẹ, giữ nguyên kết quả lượt 1:', rescueErr?.message || rescueErr);
      }
    }

    onProgress?.({ stage: 'finalizing', model: usedModel, fixedCount });

    const { filteredStaff, missingTargetNames, unmatchedCandidates, ignoredCount } =
      applyExcelNameFilter(combinedStaff, targetNames);

    const modelBadge = fallbackUsed
      ? `${usedModel} (Video HD • Dự phòng)`
      : fixedCount > 0
      ? `${usedModel} (Video HD + Tự truy tìm 3fps)`
      : `${usedModel} (Video 2fps HD • Chuẩn Excel)`;

    return {
      modelUsed: modelBadge,
      framesAnalyzed: null,
      ...parsed,
      detectedDate: parsed.detectedDate || recordDate || '',
      staff: filteredStaff,
      excelFilterApplied: Array.isArray(targetNames) && targetNames.length > 0,
      missingTargetNames,
      unmatchedCandidates,
      ignoredCount,
    };
  } finally {
    if (fileName) {
      try {
        await ai.files.delete({ name: String(fileName) });
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}

export function runDemoAnalysis({
  fileName = 'ems-hieu-suat-demo.jpg',
  mediaType = 'image',
  targetNames = [],
  recordDate = '',
}) {
  const allDemoStaff = [
    {
      hoTen: 'Phuoc Cubin',
      gioCoLuong: 6,
      caCuu: 492,
      caBang: 54,
      vienPhi: 4152000,
      cuoc911: 30,
      diem: 1128,
      ghiChu: 'Top 1 Nhân viên ưu tú (546 ca)',
    },
    {
      hoTen: 'Ponie Sweetie',
      gioCoLuong: 6,
      caCuu: 360,
      caBang: 49,
      vienPhi: 3076000,
      cuoc911: 4,
      diem: 828,
      ghiChu: 'Top 2 Nhân viên ưu tú (409 ca)',
    },
    {
      hoTen: 'Phuc Gucci',
      gioCoLuong: 5,
      caCuu: 302,
      caBang: 72,
      vienPhi: 2704000,
      cuoc911: 2,
      diem: 755,
      ghiChu: 'Top 3 Nhân viên ưu tú (374 ca)',
    },
    {
      hoTen: 'Tzuonq Luve',
      gioCoLuong: 6,
      caCuu: 189,
      caBang: 71,
      vienPhi: 1796000,
      cuoc911: 140,
      diem: 666,
      ghiChu: 'Dẫn đầu 140 cuộc gọi 911',
    },
    {
      hoTen: 'Im Darwinn',
      gioCoLuong: 6,
      caCuu: 212,
      caBang: 61,
      vienPhi: 1940000,
      cuoc911: 19,
      diem: 571,
      ghiChu: '',
    },
  ].map((r) => {
    const ev = evaluateEmsRowVerification(r);
    return { ...r, verified: ev.verified, verifyNote: ev.verifyNote };
  });

  const { filteredStaff, missingTargetNames, unmatchedCandidates, ignoredCount } = applyExcelNameFilter(
    allDemoStaff,
    targetNames
  );
  const hasFilter = Array.isArray(targetNames) && targetNames.length > 0;

  return {
    modelUsed: 'Chế độ AI Demo (Kiểm định chuẩn EMS)',
    framesAnalyzed: mediaType === 'video' ? 6 : 1,
    summary: hasFilter
      ? `Đã lọc theo danh sách Excel (${targetNames.length} STT): khớp ${filteredStaff.length} tên, bỏ qua ${ignoredCount} người ngoài danh sách.`
      : 'Phát hiện giao diện máy tính bảng Quản lý ngành • EMS (tab Hiệu suất ngành • Hôm nay) với đầy đủ 5 nhân sự đạt chuẩn kiểm chứng.',
    detailedDescription: `AI đã đọc tệp "${fileName}" và kiểm định chéo toàn bộ số liệu.\n\n• Tổng quan (Hôm nay): 3.268 Ca cứu, 1.095 Ca băng (băng gạc), $30.524.000 Viện phí và 166 giờ trực.\n• Kiểm chứng công thức EMS: 5/5 dòng khớp chính xác 100% cả Viện phí (Ca cứu × $8.000 + Ca băng × $4.000) và Điểm ((Ca cứu + Ca băng) × 2 + 911 + Giờ).`,
    detectedItems: [
      'Ngành: Quản lý ngành • EMS',
      'Tổng quan: 3.268 Ca cứu | 1.095 Ca băng | $30.524.000 Viện phí | 166 giờ trực',
      'Kiểm định chéo công thức EMS: Khớp 100% Viện phí & Điểm',
    ],
    screenTab: 'today',
    detectedDate: recordDate || '',
    overview: {
      caCuu: 3268,
      caBang: 1095,
      vienPhi: 30524000,
      gioTruc: 166,
    },
    staff: filteredStaff,
    excelFilterApplied: hasFilter,
    missingTargetNames,
    unmatchedCandidates,
    ignoredCount,
  };
}
