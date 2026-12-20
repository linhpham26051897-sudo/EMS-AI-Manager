import React, { useEffect, useRef, useState } from 'react';
import {
  MessageSquareText,
  Send,
  Loader2,
  Sparkles,
  CheckCircle2,
  ShieldCheck,
  Trash2,
  Image as ImageIcon,
  AlertCircle,
  SearchCheck,
  Pin,
  ZoomIn,
  X,
  Paperclip,
  Film,
  AlertTriangle,
} from 'lucide-react';
import { useEmsData } from '../context/EmsDataContext';
import { chatVerifyApi, type ChatVerifiedPerson } from '../services/api';
import {
  extractFramesFromVideo,
  type CropRect,
  type ExtractedFrame,
} from '../services/videoFrameExtractor';
import { formatMoney, formatNumber } from '../utils/format';

interface ChatAttachment {
  file: File;
  previewUrl: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  modelUsed?: string;
  framesChecked?: number;
  attachedUrls?: string[];
  foundPeople?: ChatVerifiedPerson[];
  isError?: boolean;
}

interface AiVerifyChatProps {
  selectedFiles: File[];
  mediaType: 'image' | 'video' | null;
  cropRect: CropRect;
  extractedFrames: ExtractedFrame[];
  onFramesExtracted: (frames: ExtractedFrame[]) => void;
  excelNames: string[];
  missingNames: string[];
  onApplyPerson: (person: ChatVerifiedPerson) => void;
  externalPrompt?: { id: number; text: string } | null;
}

// Safe EMS tablet crop that ALWAYS keeps the top [Hôm nay | Tuần này | Tháng này] tab bar visible!
const SAFE_TAB_VISIBLE_CROP: CropRect = {
  left: 0.22,
  top: 0.16,
  right: 0.78,
  bottom: 0.86,
};

export function AiVerifyChat({
  selectedFiles,
  mediaType,
  cropRect,
  extractedFrames,
  onFramesExtracted,
  excelNames,
  missingNames,
  onApplyPerson,
  externalPrompt,
}: AiVerifyChatProps) {
  const { apiKey, model, setSettingsOpen, showToast } = useEmsData();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [progressNote, setProgressNote] = useState('');
  const [appliedKeys, setAppliedKeys] = useState<Set<string>>(new Set());
  const [pinnedFrameNum, setPinnedFrameNum] = useState<number | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<{ url: string; label: string } | null>(null);
  const [chatAttachments, setChatAttachments] = useState<ChatAttachment[]>([]);
  const [localNotice, setLocalNotice] = useState<string | null>(null);

  const chatFileInputRef = useRef<HTMLInputElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const lastExternalIdRef = useRef<number>(0);

  // Preview URLs for uploaded images when mediaType === 'image'
  const [imagePreviewUrls, setImagePreviewUrls] = useState<string[]>([]);
  useEffect(() => {
    if (mediaType === 'image' && selectedFiles.length > 0) {
      const urls = selectedFiles.slice(0, 20).map((f) => URL.createObjectURL(f));
      setImagePreviewUrls(urls);
      return () => urls.forEach((u) => URL.revokeObjectURL(u));
    }
    setImagePreviewUrls([]);
  }, [mediaType, selectedFiles]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, sending]);

  // Reset pinned frame if media changes
  useEffect(() => {
    setPinnedFrameNum(null);
    setLocalNotice(null);
  }, [selectedFiles]);

  const visualFrames: { file: File; previewUrl: string; label: string; frameNumber: number }[] =
    mediaType === 'image'
      ? selectedFiles.slice(0, 20).map((file, idx) => ({
          file,
          previewUrl: imagePreviewUrls[idx] || '',
          label: `Khung #${idx + 1}`,
          frameNumber: idx + 1,
        }))
      : extractedFrames.map((f, idx) => ({
          file: f.file,
          previewUrl: f.previewUrl,
          label: `Khung #${idx + 1} (${f.timestampSec.toFixed(1)}s)`,
          frameNumber: idx + 1,
        }));

  const hasSourceMedia = selectedFiles.length > 0 || chatAttachments.length > 0;

  const getFramePreviewByNumber = (
    num?: number | null,
    overrideAttachments?: ChatAttachment[]
  ) => {
    if (!num || num < 1) return null;
    if (overrideAttachments && overrideAttachments.length > 0) {
      const att = overrideAttachments[num - 1];
      return att
        ? {
            previewUrl: att.previewUrl,
            label: `Ảnh đính kèm #${num}`,
          }
        : null;
    }
    return visualFrames[num - 1] || null;
  };

  const addChatImages = (filesList: FileList | File[]) => {
    const imgs = Array.from(filesList)
      .filter((f) => f.type.startsWith('image/'))
      .slice(0, 4);
    if (!imgs.length) return;
    setLocalNotice(null);
    setChatAttachments((prev) => {
      const next = [
        ...prev,
        ...imgs.map((file) => ({
          file,
          previewUrl: URL.createObjectURL(file),
        })),
      ].slice(0, 4);
      return next;
    });
  };

  const removeChatAttachment = (idx: number) => {
    setChatAttachments((prev) => {
      const target = prev[idx];
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((_, i) => i !== idx);
    });
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const pastedImages: File[] = [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        const f = items[i].getAsFile();
        if (f) pastedImages.push(f);
      }
    }
    if (pastedImages.length > 0) {
      e.preventDefault();
      addChatImages(pastedImages);
      showToast(`Đã dán ${pastedImages.length} ảnh chụp màn hình vào ô Chat AI!`);
    }
  };

  const sendQuestion = async (
    rawQuestion: string,
    opts?: { ignorePin?: boolean }
  ) => {
    const directAttachments = [...chatAttachments];
    const trimmed = rawQuestion.trim();
    const question =
      trimmed ||
      (directAttachments.length > 0
        ? 'Đọc chính xác toàn bộ các dòng nhân sự nhìn thấy rõ trong ảnh đính kèm này (chỉ tab Hôm nay, đủ 7 cột).'
        : '');

    if (!question || sending) return;

    // Guard against blind 0-image hallucinations!
    if (directAttachments.length === 0 && selectedFiles.length === 0) {
      setLocalNotice(
        'Chưa có video hoặc ảnh để AI soi! Hãy dán nhanh ảnh chụp màn hình (Ctrl + V) ngay vào ô chat bên dưới hoặc tải Video ở khung phía trên.'
      );
      return;
    }

    setLocalNotice(null);
    const activePin = opts?.ignorePin || directAttachments.length > 0 ? null : pinnedFrameNum;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: activePin ? `[Khung #${activePin}] ${question}` : question,
      createdAt: new Date().toISOString(),
      attachedUrls: directAttachments.map((a) => a.previewUrl),
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setChatAttachments([]);
    setSending(true);
    setProgressNote('Đang chuẩn bị hình ảnh HD để AI kiểm tra 1-1...');

    try {
      let framesToUse: { file: File; frameNumber: number }[] = [];

      // Priority 1: Direct image(s) pasted/attached into Chat -> razor-sharp instant 1-1 check!
      if (directAttachments.length > 0) {
        framesToUse = directAttachments.map((a, idx) => ({
          file: a.file,
          frameNumber: idx + 1,
        }));
      } else if (mediaType === 'image' && selectedFiles.length > 0) {
        framesToUse = selectedFiles.slice(0, 20).map((f, idx) => ({
          file: f,
          frameNumber: idx + 1,
        }));
      } else if (mediaType === 'video' && selectedFiles.length > 0) {
        if (extractedFrames.length > 0) {
          framesToUse = extractedFrames.map((f, idx) => ({
            file: f.file,
            frameNumber: idx + 1,
          }));
        } else {
          setProgressNote('Đang cắt khung hình HD từ video (giữ nguyên thanh tab Hôm nay)...');
          const safeCrop: CropRect = {
            left: Math.min(cropRect.left, SAFE_TAB_VISIBLE_CROP.left),
            top: Math.min(cropRect.top, SAFE_TAB_VISIBLE_CROP.top),
            right: Math.max(cropRect.right, SAFE_TAB_VISIBLE_CROP.right),
            bottom: Math.max(cropRect.bottom, SAFE_TAB_VISIBLE_CROP.bottom),
          };
          const extracted = await extractFramesFromVideo(selectedFiles[0], {
            intervalSec: 0.6,
            maxFrames: 40,
            skipDuplicates: true,
            cropRect: safeCrop,
          });
          onFramesExtracted(extracted.frames);
          framesToUse = extracted.frames.map((f, idx) => ({
            file: f.file,
            frameNumber: idx + 1,
          }));
        }
      }

      if (framesToUse.length === 0) {
        throw new Error('Không tách được khung hình từ tệp hiện tại. Hãy thử dán ảnh chụp trực tiếp (Ctrl + V) vào ô chat.');
      }

      // Apply manual pin ONLY when explicitly pinned by user (never auto-pinned behind the scenes!)
      if (activePin !== null) {
        const pinned = framesToUse.find((x) => x.frameNumber === activePin);
        if (pinned) {
          framesToUse = [pinned];
        }
      }

      const historyPayload = messages
        .filter((m) => !m.isError)
        .slice(-4)
        .map((m) => ({ role: m.role, content: m.content }));

      // Clean 4-frame HD batches so AI keeps razor-sharp focus and never hallucinates
      const CHUNK_SIZE = 4;
      const chunks: { file: File; frameNumber: number }[][] = [];
      for (let i = 0; i < Math.min(framesToUse.length, 40); i += CHUNK_SIZE) {
        chunks.push(framesToUse.slice(i, i + CHUNK_SIZE));
      }

      const allFound: ChatVerifiedPerson[] = [];
      const positiveReplies: string[] = [];
      let totalFramesChecked = 0;
      let lastModelUsed = '';
      let singleChunkReply = '';

      for (let c = 0; c < chunks.length; c++) {
        const chunk = chunks[c];
        const firstNo = chunk[0]?.frameNumber;
        const lastNo = chunk[chunk.length - 1]?.frameNumber;
        setProgressNote(
          chunks.length > 1
            ? `AI đang soi cụm ${c + 1}/${chunks.length} (Khung #${firstNo}–#${lastNo} • chỉ đọc tab Hôm nay)...`
            : chunk.length === 1
              ? `AI đang soi cận cảnh 1-1 (${directAttachments.length > 0 ? 'ảnh vừa gửi' : `Khung #${firstNo}`})...`
              : `AI đang soi ${chunk.length} khung hình HD...`
        );

        const res = await chatVerifyApi({
          files: chunk.map((x) => x.file),
          frameIndices: chunk.map((x) => x.frameNumber),
          question,
          history: historyPayload,
          excelNames,
          apiKey,
          model,
        });

        totalFramesChecked += res.framesChecked;
        lastModelUsed = res.modelUsed;
        if (chunks.length === 1) {
          singleChunkReply = res.reply;
        }

        if (res.foundPeople.length > 0) {
          for (const p of res.foundPeople) {
            const exists = allFound.some(
              (x) =>
                x.hoTen.toLowerCase() === p.hoTen.toLowerCase() &&
                x.videoName.toLowerCase() === p.videoName.toLowerCase() &&
                x.frameNumber === p.frameNumber
            );
            if (!exists) {
              allFound.push(p);
            }
          }
          positiveReplies.push(res.reply);
          const wantsAll =
            question.toLowerCase().includes('tất cả') ||
            question.toLowerCase().includes('danh sách') ||
            question.toLowerCase().includes('những tên');
          if (chunks.length > 1 && !wantsAll) {
            break;
          }
        }
      }

      const finalReply =
        chunks.length === 1
          ? singleChunkReply
          : positiveReplies.length > 0
            ? positiveReplies.join('\n\n')
            : `Đã soi qua toàn bộ ${totalFramesChecked} khung hình (chỉ tính tab Hôm nay) nhưng không thấy nhân sự khớp với yêu cầu "${question}". Bạn có thể chụp đúng đoạn bảng đó (Win + Shift + S) rồi dán thẳng Ctrl + V vào ô chat để AI soi cận cảnh 1-1 nhé!`;

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: finalReply,
          createdAt: new Date().toISOString(),
          modelUsed: lastModelUsed,
          framesChecked: totalFramesChecked,
          attachedUrls: directAttachments.map((a) => a.previewUrl),
          foundPeople: allFound,
        },
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể kết nối AI kiểm tra.';
      if (msg.includes('API Key')) {
        setSettingsOpen(true);
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: msg,
          createdAt: new Date().toISOString(),
          isError: true,
        },
      ]);
    } finally {
      setSending(false);
      setProgressNote('');
    }
  };

  useEffect(() => {
    if (externalPrompt && externalPrompt.id !== lastExternalIdRef.current && externalPrompt.text) {
      lastExternalIdRef.current = externalPrompt.id;
      setPinnedFrameNum(null);
      sendQuestion(externalPrompt.text, { ignorePin: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalPrompt]);

  const handleApplyCard = (msgId: string, person: ChatVerifiedPerson) => {
    onApplyPerson(person);
    const key = `${msgId}-${person.hoTen}-${person.videoName}-${person.frameNumber || ''}`;
    setAppliedKeys((prev) => new Set(prev).add(key));
    showToast(
      `Đã cập nhật "${person.hoTen}" (${person.caCuu} ca cứu, ${person.caBang} băng gạc) vào bảng!`
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendQuestion(input);
  };

  return (
    <section
      id="ai-verify-chat"
      className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs overflow-hidden"
    >
      {/* Clean Modern Header */}
      <div className="px-5 py-4 border-b border-[#EAF0FA] bg-gradient-to-r from-[#F7FAFF] via-white to-[#F4F8FF] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#2563EB] to-[#0EA5E9] text-white flex items-center justify-center shadow-sm shrink-0">
            <MessageSquareText className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-base font-extrabold text-[#0F1B33] truncate">
              Chat AI Kiểm Tra 1-1
            </h3>
            <p className="text-xs text-[#64748B] truncate">
              Chỉ đọc tab Hôm nay • Kiểm chứng chuẩn Viện phí &amp; Điểm • Hỗ trợ dán ảnh trực tiếp (Ctrl + V)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {pinnedFrameNum !== null ? (
            <button
              type="button"
              onClick={() => setPinnedFrameNum(null)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold hover:bg-amber-100 transition cursor-pointer"
              title="Bấm để bỏ ghim và soi toàn bộ khung"
            >
              <Pin className="w-3.5 h-3.5" />
              Ghim Khung #{pinnedFrameNum} <X className="w-3 h-3" />
            </button>
          ) : (
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold ${
                visualFrames.length > 0
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : mediaType === 'video'
                    ? 'bg-blue-50 border-blue-200 text-blue-700'
                    : 'bg-slate-50 border-slate-200 text-slate-600'
              }`}
            >
              {mediaType === 'video' ? (
                <Film className="w-3.5 h-3.5" />
              ) : (
                <ImageIcon className="w-3.5 h-3.5" />
              )}
              {visualFrames.length > 0
                ? `${visualFrames.length} khung HD sẵn sàng`
                : mediaType === 'video'
                  ? 'Video sẵn sàng (tự cắt khung khi hỏi)'
                  : 'Chưa nạp video • Có thể dán ảnh Ctrl+V'}
            </span>
          )}

          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setMessages([]);
                setPinnedFrameNum(null);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-[#DCE6F5] hover:bg-rose-50 hover:border-rose-200 hover:text-rose-600 text-slate-600 text-xs font-bold transition cursor-pointer"
              title="Xóa cuộc trò chuyện"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Làm mới</span>
            </button>
          )}
        </div>
      </div>

      {/* Clickable Frame Selector Strip (only when frames exist) */}
      {visualFrames.length > 0 && (
        <div className="px-5 py-2.5 bg-[#F6F9FF] border-b border-[#E5EDF8] space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-bold text-[#334155]">
              Khung hình đã tách ({visualFrames.length}) — bấm chọn 1 khung nếu muốn soi cận cảnh 1-1:
            </span>
            {pinnedFrameNum !== null && (
              <button
                type="button"
                onClick={() => setPinnedFrameNum(null)}
                className="font-bold text-[#2563EB] hover:underline cursor-pointer"
              >
                Bỏ ghim (soi tất cả)
              </button>
            )}
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {visualFrames.map((vf) => {
              const active = pinnedFrameNum === vf.frameNumber;
              return (
                <div
                  key={vf.frameNumber}
                  onClick={() => setPinnedFrameNum(active ? null : vf.frameNumber)}
                  className={`group relative shrink-0 w-24 rounded-xl overflow-hidden border-2 transition cursor-pointer bg-white ${
                    active
                      ? 'border-[#2563EB] ring-2 ring-[#2563EB]/25 shadow-xs'
                      : 'border-[#DCE6F5] hover:border-[#2563EB]/60'
                  }`}
                >
                  {vf.previewUrl && (
                    <img src={vf.previewUrl} alt={vf.label} className="w-full h-12 object-cover" />
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (vf.previewUrl) setLightboxUrl({ url: vf.previewUrl, label: vf.label });
                    }}
                    className="absolute top-1 right-1 w-5 h-5 rounded-md bg-black/65 text-white opacity-0 group-hover:opacity-100 flex items-center justify-center transition"
                    title="Phóng to xem bằng mắt"
                  >
                    <ZoomIn className="w-3 h-3" />
                  </button>
                  <div
                    className={`text-[10px] text-center py-0.5 font-bold truncate px-1 ${
                      active ? 'bg-[#2563EB] text-white' : 'text-[#475569]'
                    }`}
                  >
                    #{vf.frameNumber}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Quick Prompt Bar (only shown when relevant) */}
      {(missingNames.length > 0 || pinnedFrameNum !== null) && (
        <div className="px-5 py-2.5 bg-[#FAFBFD] border-b border-[#EAF0FA] flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-bold text-[#64748B] inline-flex items-center gap-1">
            <SearchCheck className="w-3.5 h-3.5 text-[#2563EB]" /> Kiểm tra nhanh:
          </span>

          {missingNames.slice(0, 6).map((name) => (
            <button
              key={name}
              type="button"
              disabled={sending}
              onClick={() => {
                setPinnedFrameNum(null);
                sendQuestion(
                  `Soi kỹ toàn bộ khung hình (chỉ tab Hôm nay) xem nhân sự "${name}" có xuất hiện không; nếu có hãy đọc chuẩn đủ 7 cột số liệu.`,
                  { ignorePin: true }
                );
              }}
              className="px-2.5 py-1 rounded-full bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
            >
              Kiểm tra &quot;{name}&quot;
            </button>
          ))}

          {pinnedFrameNum !== null && (
            <button
              type="button"
              disabled={sending}
              onClick={() =>
                sendQuestion(
                  `Đọc chính xác tất cả các dòng nhân sự hiển thị rõ trong Khung #${pinnedFrameNum} (tab Hôm nay, đủ 7 cột).`
                )
              }
              className="px-2.5 py-1 rounded-full bg-[#EEF4FF] hover:bg-[#E1ECFF] border border-[#C8DCFF] text-[#1D4ED8] text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
            >
              Đọc hết dòng ở Khung #{pinnedFrameNum}
            </button>
          )}
        </div>
      )}

      {/* Inline Missing Media Notice */}
      {localNotice && (
        <div className="mx-5 mt-4 flex items-center justify-between gap-2.5 rounded-2xl bg-amber-50 border border-amber-200 px-4 py-2.5 text-xs font-semibold text-amber-900">
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            {localNotice}
          </span>
          <button
            type="button"
            onClick={() => setLocalNotice(null)}
            className="text-amber-700 hover:text-amber-950 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Messages Area (Clean Empty State when no messages yet) */}
      <div
        ref={scrollRef}
        className={`px-5 ${messages.length > 0 || sending ? 'py-4 max-h-[460px]' : 'py-5'} space-y-3.5 overflow-y-auto bg-[#FAFCFF]`}
      >
        {messages.length === 0 && !sending && (
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 rounded-2xl border border-dashed border-[#CBD8EC] bg-white px-4 py-3.5">
            <div className="flex items-start gap-2.5 text-xs text-[#475569]">
              <Sparkles className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                {hasSourceMedia ? (
                  <>
                    Gõ tên nhân sự cần kiểm tra (VD: <strong>&quot;Master Luann&quot;</strong>) hoặc bấm nút <strong>Kiểm tra nhanh</strong> ở trên — AI sẽ chỉ đọc đúng tab <strong>Hôm nay</strong>, kiểm chứng công thức EMS và đính kèm ảnh gốc để bạn đối chiếu.
                  </>
                ) : (
                  <>
                    <strong>Mẹo soi 1-1 siêu chuẩn:</strong> Chụp nhanh đoạn bảng cần kiểm tra (<strong>Win + Shift + S</strong>) rồi bấm vào ô chat bên dưới nhấn <strong>Ctrl + V</strong> (hoặc tải video ở khung trên) để AI đọc chính xác tuyệt đối 100%.
                  </>
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => chatFileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EEF4FF] hover:bg-[#DCE9FF] text-[#1D4ED8] text-xs font-bold shrink-0 transition cursor-pointer"
            >
              <Paperclip className="w-3.5 h-3.5" /> Gửi ảnh soi 1-1
            </button>
          </div>
        )}

        {messages.map((msg) => {
          const isUser = msg.role === 'user';
          return (
            <div key={msg.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[94%] sm:max-w-[85%] rounded-2xl px-4 py-3 space-y-2.5 ${
                  isUser
                    ? 'bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] text-white shadow-xs'
                    : msg.isError
                      ? 'bg-rose-50 border border-rose-200 text-rose-800'
                      : 'bg-white border border-[#DCE6F5] text-[#0F1B33] shadow-xs'
                }`}
              >
                <div className="flex items-center gap-2 text-[11px] font-bold opacity-85">
                  {isUser ? (
                    <span>Bạn</span>
                  ) : msg.isError ? (
                    <span className="inline-flex items-center gap-1 text-rose-600">
                      <AlertCircle className="w-3.5 h-3.5" /> Lỗi kiểm tra AI
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[#1D4ED8]">
                      <Sparkles className="w-3.5 h-3.5" /> AI Kiểm Tra 1-1
                      {msg.modelUsed ? ` • ${msg.modelUsed}` : ''}
                      {msg.framesChecked ? ` • ${msg.framesChecked} khung HD` : ''}
                    </span>
                  )}
                </div>

                {/* User's directly pasted/attached images */}
                {isUser && msg.attachedUrls && msg.attachedUrls.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {msg.attachedUrls.map((url, idx) => (
                      <img
                        key={`${msg.id}-att-${idx}`}
                        src={url}
                        alt={`Ảnh đính kèm #${idx + 1}`}
                        onClick={() =>
                          setLightboxUrl({ url, label: `Ảnh bạn gửi #${idx + 1}` })
                        }
                        className="h-16 w-28 object-cover rounded-lg border border-white/30 cursor-pointer hover:opacity-90"
                      />
                    ))}
                  </div>
                )}

                <div className="text-sm leading-relaxed whitespace-pre-line">{msg.content}</div>

                {/* Verified Person Cards + Frame Cross-Check Thumbnail */}
                {!isUser && msg.foundPeople && msg.foundPeople.length > 0 && (
                  <div className="space-y-2.5 pt-1">
                    {msg.foundPeople.map((person, idx) => {
                      const cardKey = `${msg.id}-${person.hoTen}-${person.videoName}-${person.frameNumber || ''}`;
                      const isApplied = appliedKeys.has(cardKey);
                      const directAttList = (msg.attachedUrls || []).map((url) => ({
                        file: new File([], 'img'),
                        previewUrl: url,
                      }));
                      const matchedFrame = getFramePreviewByNumber(
                        person.frameNumber,
                        directAttList.length > 0 ? directAttList : undefined
                      );
                      return (
                        <div
                          key={`${cardKey}-${idx}`}
                          className="rounded-xl bg-[#F4F8FE] border border-[#C8DCFF] p-3 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-extrabold text-sm text-[#0F1B33]">
                                {person.hoTen}
                              </span>
                              {person.videoName &&
                                person.videoName.toLowerCase() !== person.hoTen.toLowerCase() && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                                    Trên ảnh: {person.videoName}
                                  </span>
                                )}
                              {person.frameHint && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-[#CBD8EC] text-[#1D4ED8] text-[10px] font-bold">
                                  {person.frameHint}
                                </span>
                              )}
                              {person.verified ? (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold">
                                  <ShieldCheck className="w-3 h-3" /> {person.verifyNote || 'Chuẩn'}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold">
                                  Cần đối chiếu ảnh
                                </span>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => handleApplyCard(msg.id, person)}
                              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                                isApplied
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white shadow-xs'
                              }`}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {isApplied ? 'Đã cập nhật' : 'Cập nhật vào bảng'}
                            </button>
                          </div>

                          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-xs">
                            <div className="rounded-lg bg-white px-2 py-1.5 border border-[#E5EDF8]">
                              <span className="block text-[10px] text-[#64748B]">Giờ</span>
                              <span className="font-bold tabular-nums">{person.gioCoLuong}</span>
                            </div>
                            <div className="rounded-lg bg-white px-2 py-1.5 border border-[#E5EDF8]">
                              <span className="block text-[10px] text-rose-600">Ca cứu</span>
                              <span className="font-extrabold text-rose-600 tabular-nums">
                                {formatNumber(person.caCuu)}
                              </span>
                            </div>
                            <div className="rounded-lg bg-white px-2 py-1.5 border border-[#E5EDF8]">
                              <span className="block text-[10px] text-emerald-700">Băng gạc</span>
                              <span className="font-extrabold text-emerald-700 tabular-nums">
                                {formatNumber(person.caBang)}
                              </span>
                            </div>
                            <div className="rounded-lg bg-white px-2 py-1.5 border border-[#E5EDF8]">
                              <span className="block text-[10px] text-[#64748B]">Viện phí</span>
                              <span className="font-bold tabular-nums">
                                {formatMoney(person.vienPhi)}
                              </span>
                            </div>
                            <div className="rounded-lg bg-white px-2 py-1.5 border border-[#E5EDF8]">
                              <span className="block text-[10px] text-[#64748B]">Cuộc 911</span>
                              <span className="font-bold tabular-nums">
                                {formatNumber(person.cuoc911)}
                              </span>
                            </div>
                            <div className="rounded-lg bg-white px-2 py-1.5 border border-[#E5EDF8]">
                              <span className="block text-[10px] text-[#1D4ED8]">Điểm</span>
                              <span className="font-extrabold text-[#1D4ED8] tabular-nums">
                                {formatNumber(person.diem)}
                              </span>
                            </div>
                          </div>

                          {matchedFrame?.previewUrl && (
                            <div className="pt-1 flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() =>
                                  setLightboxUrl({
                                    url: matchedFrame.previewUrl,
                                    label: `${matchedFrame.label} — ${person.hoTen}`,
                                  })
                                }
                                className="group relative rounded-lg overflow-hidden border border-[#CBD8EC] hover:border-[#2563EB] shrink-0 cursor-pointer"
                              >
                                <img
                                  src={matchedFrame.previewUrl}
                                  alt={matchedFrame.label}
                                  className="h-14 w-24 object-cover"
                                />
                                <span className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition">
                                  <ZoomIn className="w-4 h-4" />
                                </span>
                              </button>
                              <p className="text-[11px] text-[#475569]">
                                Bấm vào ảnh để <strong>phóng to {matchedFrame.label}</strong> kiểm chứng trực tiếp bằng mắt.
                              </p>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {sending && (
          <div className="flex justify-start">
            <div className="rounded-2xl bg-white border border-[#C8DCFF] px-4 py-2.5 flex items-center gap-2.5 text-xs font-bold text-[#1D4ED8] shadow-xs">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>{progressNote || 'AI đang kiểm tra khung hình HD...'}</span>
            </div>
          </div>
        )}
      </div>

      {/* Pending Direct Image Attachments Preview */}
      {chatAttachments.length > 0 && (
        <div className="px-4 pt-3 pb-1 bg-white border-t border-[#EAF0FA] flex flex-wrap items-center gap-2">
          {chatAttachments.map((att, idx) => (
            <div
              key={att.previewUrl}
              className="relative rounded-xl overflow-hidden border border-[#BFDBFE] bg-[#F8FBFF]"
            >
              <img src={att.previewUrl} alt="Ảnh đính kèm" className="h-14 w-24 object-cover" />
              <button
                type="button"
                onClick={() => removeChatAttachment(idx)}
                className="absolute top-1 right-1 w-5 h-5 rounded-full bg-slate-900/75 hover:bg-rose-600 text-white flex items-center justify-center cursor-pointer"
                title="Bỏ ảnh này"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
          <span className="text-[11px] font-semibold text-[#1D4ED8]">
            Sẵn sàng soi 1-1 ({chatAttachments.length} ảnh) — bấm Gửi ngay!
          </span>
        </div>
      )}

      {/* Clean Chat Input Box with Attach & Ctrl+V Support */}
      <form
        onSubmit={handleSubmit}
        className="p-3.5 sm:p-4 bg-white border-t border-[#EAF0FA] flex items-center gap-2"
      >
        <input
          ref={chatFileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) {
              addChatImages(e.target.files);
              e.target.value = '';
            }
          }}
        />
        <button
          type="button"
          disabled={sending}
          onClick={() => chatFileInputRef.current?.click()}
          title="Đính kèm ảnh chụp màn hình để AI soi 1-1 (hoặc dán Ctrl+V)"
          className="p-2.5 rounded-xl bg-[#F4F8FF] hover:bg-[#E6F0FF] border border-[#DCE6F5] text-[#1D4ED8] transition cursor-pointer shrink-0 disabled:opacity-50"
        >
          <Paperclip className="w-4 h-4" />
        </button>

        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onPaste={handlePaste}
          disabled={sending}
          placeholder={
            chatAttachments.length > 0
              ? 'Gõ tên cần soi trên ảnh vừa dán (hoặc để trống để đọc hết ảnh)...'
              : pinnedFrameNum
                ? `Hỏi AI về Khung #${pinnedFrameNum} (hoặc dán ảnh Ctrl+V)...`
                : 'Nhập tên cần kiểm tra (VD: "Master Luann") hoặc dán ảnh Ctrl+V...'
          }
          className="flex-1 px-3.5 py-2.5 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#2563EB] outline-none text-sm"
        />

        <button
          type="submit"
          disabled={sending || (!input.trim() && chatAttachments.length === 0)}
          className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] hover:from-[#1D4ED8] hover:to-[#1E40AF] disabled:opacity-50 text-white text-sm font-bold shadow-xs transition cursor-pointer shrink-0"
        >
          {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          <span>Hỏi AI</span>
        </button>
      </form>

      {/* Lightbox Modal to inspect full-resolution frame with your own eyes */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <div
            className="max-w-5xl w-full bg-[#0B1528] rounded-3xl overflow-hidden border border-white/15 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3 flex items-center justify-between border-b border-white/10 text-white">
              <span className="text-sm font-bold">{lightboxUrl.label}</span>
              <button
                type="button"
                onClick={() => setLightboxUrl(null)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 bg-black flex justify-center">
              <img
                src={lightboxUrl.url}
                alt={lightboxUrl.label}
                className="max-h-[78vh] w-auto object-contain rounded-xl"
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
