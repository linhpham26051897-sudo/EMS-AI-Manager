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
} from 'lucide-react';
import { useEmsData } from '../context/EmsDataContext';
import { chatVerifyApi, type ChatVerifiedPerson } from '../services/api';
import {
  extractFramesFromVideo,
  type CropRect,
  type ExtractedFrame,
} from '../services/videoFrameExtractor';
import { formatMoney, formatNumber } from '../utils/format';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  modelUsed?: string;
  framesChecked?: number;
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
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Chào bạn! Bạn có thể chọn trực tiếp 1 khung hình ở thanh ảnh phía trên (để AI soi 1-1 siêu nét) hoặc để "Tất cả khung" rồi hỏi bất kỳ tên nào (VD: "Soi kỹ lại tên Mike Bunny", "Ở khung này cột Ca cứu ghi số mấy?"). AI sẽ hiển thị đúng ảnh khung hình đã soi để bạn đối chiếu trực tiếp bằng mắt!',
      createdAt: new Date().toISOString(),
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [progressNote, setProgressNote] = useState('');
  const [appliedKeys, setAppliedKeys] = useState<Set<string>>(new Set());
  const [pinnedFrameNum, setPinnedFrameNum] = useState<number | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<{ url: string; label: string } | null>(null);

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

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const lastExternalIdRef = useRef<number>(0);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, sending]);

  // Reset pinned frame if media changes
  useEffect(() => {
    setPinnedFrameNum(null);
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

  const getFramePreviewByNumber = (num?: number | null) => {
    if (!num || num < 1) return null;
    return visualFrames[num - 1] || null;
  };

  const sendQuestion = async (rawQuestion: string) => {
    const question = rawQuestion.trim();
    if (!question || sending) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: pinnedFrameNum ? `[Đang ghim Khung #${pinnedFrameNum}] ${question}` : question,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setSending(true);
    setProgressNote('Đang chuẩn bị khung hình HD để AI soi trực tiếp...');

    try {
      // Ensure we have crisp cropped frames
      let framesToUse: { file: File; frameNumber: number }[] = [];

      if (mediaType === 'image' && selectedFiles.length > 0) {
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
          setProgressNote('Đang cắt khung hình HD theo vùng bảng bạn chọn để AI soi kỹ...');
          const extracted = await extractFramesFromVideo(selectedFiles[0], {
            intervalSec: 0.8,
            maxFrames: 28,
            skipDuplicates: true,
            cropRect,
          });
          onFramesExtracted(extracted.frames);
          framesToUse = extracted.frames.map((f, idx) => ({
            file: f.file,
            frameNumber: idx + 1,
          }));
        }
      }

      // If user pinned a specific frame, ONLY send that 1 crystal-clear image!
      if (pinnedFrameNum !== null && framesToUse.length > 0) {
        const pinned = framesToUse.find((x) => x.frameNumber === pinnedFrameNum);
        if (pinned) {
          framesToUse = [pinned];
        }
      }

      const historyPayload = messages
        .filter((m) => m.id !== 'welcome' && !m.isError)
        .slice(-4)
        .map((m) => ({ role: m.role, content: m.content }));

      // Small chunks of 4 cropped HD images so AI NEVER gets overwhelmed or hallucinates!
      const CHUNK_SIZE = 4;
      const chunks: { file: File; frameNumber: number }[][] = [];
      if (framesToUse.length === 0) {
        chunks.push([]);
      } else {
        for (let i = 0; i < Math.min(framesToUse.length, 32); i += CHUNK_SIZE) {
          chunks.push(framesToUse.slice(i, i + CHUNK_SIZE));
        }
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
            ? `AI đang soi cụm ${c + 1}/${chunks.length} (Khung #${firstNo}–#${lastNo})...`
            : chunk.length === 1
            ? `AI đang soi cận cảnh Khung #${firstNo}...`
            : chunk.length > 0
            ? `AI đang soi ${chunk.length} khung hình HD...`
            : 'AI đang trả lời...'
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
          // Auto-pin the first found frame for easy follow-up!
          if (!pinnedFrameNum && res.foundPeople[0]?.frameNumber) {
            setPinnedFrameNum(res.foundPeople[0].frameNumber);
          }
          // Stop scanning further chunks once we found the specific requested person
          const wantsAll =
            question.toLowerCase().includes('tất cả') || question.toLowerCase().includes('danh sách');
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
          : `Đã soi toàn bộ ${totalFramesChecked}/${framesToUse.length} khung hình HD nhưng không tìm thấy thông tin khớp với câu hỏi "${question}". Bạn hãy thử bấm chọn trực tiếp đúng khung hình chứa tên đó ở thanh khung ảnh phía trên (hoặc kéo khung cắt **Zoom sát bảng EMS 3x** ở phần Video) rồi hỏi lại để AI soi 1-1 siêu nét nhé!`;

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: finalReply,
          createdAt: new Date().toISOString(),
          modelUsed: lastModelUsed,
          framesChecked: totalFramesChecked,
          foundPeople: allFound,
        },
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể kết nối AI chat kiểm tra.';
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
      sendQuestion(externalPrompt.text);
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
      {/* Header */}
      <div className="px-6 py-4 border-b border-[#EAF0FA] bg-gradient-to-r from-[#0B1528] via-[#122240] to-[#1D4ED8] text-white flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-sky-500/20 border border-sky-400/30 flex items-center justify-center">
            <MessageSquareText className="w-5 h-5 text-sky-300" />
          </div>
          <div>
            <h3 className="text-base font-extrabold">Chat AI Kiểm Tra Kỹ Từng Tên (Soi 1-1)</h3>
            <p className="text-xs text-slate-300">
              AI chỉ đọc số thật trên ảnh (cấm bịa số) và hiển thị đúng ảnh khung hình để bạn tự kiểm chứng
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {pinnedFrameNum !== null ? (
            <button
              type="button"
              onClick={() => setPinnedFrameNum(null)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-200 text-xs font-bold hover:bg-amber-500/30 transition cursor-pointer"
              title="Bấm để bỏ ghim và soi lại tất cả khung"
            >
              <Pin className="w-3.5 h-3.5" />
              Đang ghim Khung #{pinnedFrameNum} <X className="w-3 h-3" />
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 border border-white/15 text-xs font-semibold text-sky-200">
              <ImageIcon className="w-3.5 h-3.5" />
              {visualFrames.length > 0
                ? `${visualFrames.length} khung HD sẵn sàng`
                : mediaType === 'video'
                ? 'Tự cắt khung HD khi hỏi'
                : 'Chưa có ảnh/video'}
            </span>
          )}
          {messages.length > 1 && (
            <button
              type="button"
              onClick={() => setMessages((prev) => prev.slice(0, 1))}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 transition cursor-pointer"
              title="Xóa lịch sử chat"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Clickable Frame Selector Strip — Pin ANY frame to zoom 1-on-1! */}
      {visualFrames.length > 0 && (
        <div className="px-5 py-3 bg-[#F1F6FD] border-b border-[#DCE6F5] space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-bold text-[#334155]">
              Bấm chọn 1 khung hình cụ thể để AI soi cận cảnh 1-1 (chính xác nhất!):
            </span>
            {pinnedFrameNum !== null && (
              <button
                type="button"
                onClick={() => setPinnedFrameNum(null)}
                className="font-bold text-[#2563EB] hover:underline cursor-pointer"
              >
                Quay lại soi tất cả ({visualFrames.length} khung)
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
                      ? 'border-[#2563EB] ring-2 ring-[#2563EB]/25 shadow-sm'
                      : 'border-[#DCE6F5] hover:border-[#2563EB]/60'
                  }`}
                >
                  {vf.previewUrl && (
                    <img src={vf.previewUrl} alt={vf.label} className="w-full h-13 object-cover" />
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (vf.previewUrl) setLightboxUrl({ url: vf.previewUrl, label: vf.label });
                    }}
                    className="absolute top-1 right-1 w-5 h-5 rounded-md bg-black/60 text-white opacity-0 group-hover:opacity-100 flex items-center justify-center transition"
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

      {/* Quick Prompt Suggestions */}
      <div className="px-5 py-2.5 bg-[#F8FBFF] border-b border-[#E5EDF8] flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-bold text-[#64748B] inline-flex items-center gap-1">
          <SearchCheck className="w-3.5 h-3.5 text-[#2563EB]" /> Hỏi nhanh:
        </span>

        {missingNames.slice(0, 4).map((name) => (
          <button
            key={name}
            type="button"
            disabled={sending}
            onClick={() =>
              sendQuestion(
                `Hãy soi kỹ từng dòng trong ảnh xem nhân sự "${name}" có xuất hiện không, nếu có thì đọc đúng 7 cột số liệu hiển thị trên ảnh.`
              )
            }
            className="px-2.5 py-1 rounded-full bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
          >
            Kiểm tra "{name}"
          </button>
        ))}

        {pinnedFrameNum !== null && (
          <button
            type="button"
            disabled={sending}
            onClick={() =>
              sendQuestion(
                `Đọc nguyên văn TẤT CẢ các dòng nhân sự nhìn thấy rõ trong Khung #${pinnedFrameNum} từ trên xuống dưới (đủ 7 cột).`
              )
            }
            className="px-2.5 py-1 rounded-full bg-[#EEF4FF] hover:bg-[#E1ECFF] border border-[#C8DCFF] text-[#1D4ED8] text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
          >
            Đọc hết mọi dòng trong Khung #{pinnedFrameNum}
          </button>
        )}
      </div>

      {/* Chat Messages Area */}
      <div ref={scrollRef} className="p-5 space-y-4 max-h-[480px] overflow-y-auto bg-[#FAFCFF]">
        {messages.map((msg) => {
          const isUser = msg.role === 'user';
          return (
            <div key={msg.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[94%] sm:max-w-[85%] rounded-2xl px-4 py-3 space-y-3 ${
                  isUser
                    ? 'bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] text-white shadow-sm'
                    : msg.isError
                    ? 'bg-rose-50 border border-rose-200 text-rose-800'
                    : 'bg-white border border-[#DCE6F5] text-[#0F1B33] shadow-xs'
                }`}
              >
                <div className="flex items-center gap-2 text-[11px] font-bold opacity-80">
                  {isUser ? (
                    <span>Bạn</span>
                  ) : msg.isError ? (
                    <span className="inline-flex items-center gap-1 text-rose-600">
                      <AlertCircle className="w-3.5 h-3.5" /> Lỗi kiểm tra AI
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[#1D4ED8]">
                      <Sparkles className="w-3.5 h-3.5" /> AI Soi Ảnh Trực Tiếp
                      {msg.modelUsed ? ` • ${msg.modelUsed}` : ''}
                      {msg.framesChecked ? ` • Soi ${msg.framesChecked} khung HD` : ''}
                    </span>
                  )}
                </div>

                <div className="text-sm leading-relaxed whitespace-pre-line">{msg.content}</div>

                {/* Verified Person Cards + Actual Frame Image Thumbnail for Human Cross-Check! */}
                {msg.foundPeople && msg.foundPeople.length > 0 && (
                  <div className="space-y-2.5 pt-1">
                    {msg.foundPeople.map((person, idx) => {
                      const cardKey = `${msg.id}-${person.hoTen}-${person.videoName}-${person.frameNumber || ''}`;
                      const isApplied = appliedKeys.has(cardKey);
                      const matchedFrame = getFramePreviewByNumber(person.frameNumber);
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
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (person.frameNumber) setPinnedFrameNum(person.frameNumber);
                                  }}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-[#CBD8EC] hover:border-[#2563EB] text-[#1D4ED8] text-[10px] font-bold cursor-pointer"
                                  title="Bấm để ghim khung hình này hỏi tiếp"
                                >
                                  <Pin className="w-2.5 h-2.5" /> {person.frameHint}
                                </button>
                              )}
                              {person.verified && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold">
                                  <ShieldCheck className="w-3 h-3" /> {person.verifyNote || 'Chuẩn'}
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

                          {/* Show the exact frame image AI looked at so user can visually verify! */}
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
                                  className="h-16 w-28 object-cover"
                                />
                                <span className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white text-[10px] font-bold transition">
                                  <ZoomIn className="w-4 h-4" />
                                </span>
                              </button>
                              <p className="text-[11px] text-[#475569]">
                                Bấm vào ảnh bên trái để <strong>phóng to {matchedFrame.label}</strong> kiểm chứng trực tiếp bằng mắt!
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
            <div className="rounded-2xl bg-white border border-[#C8DCFF] px-4 py-3 flex items-center gap-2.5 text-xs font-bold text-[#1D4ED8] shadow-xs">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>{progressNote || 'AI đang soi khung hình HD...'}</span>
            </div>
          </div>
        )}
      </div>

      {/* Chat Input Box */}
      <form
        onSubmit={handleSubmit}
        className="p-4 bg-white border-t border-[#EAF0FA] flex items-center gap-2.5"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={sending}
          placeholder={
            pinnedFrameNum
              ? `Hỏi AI về Khung #${pinnedFrameNum} (VD: "Đọc lại dòng Mike Bunny trong khung này")...`
              : 'Nhập tên hoặc câu hỏi kiểm tra (VD: "Soi kỹ lại dòng Mike Bunny")...'
          }
          className="flex-1 px-4 py-2.5 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#2563EB] outline-none text-sm"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] hover:from-[#1D4ED8] hover:to-[#1E40AF] disabled:opacity-50 text-white text-sm font-bold shadow-sm transition cursor-pointer shrink-0"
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
