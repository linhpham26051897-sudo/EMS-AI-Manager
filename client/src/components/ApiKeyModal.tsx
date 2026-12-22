import React, { useState } from 'react';
import {
  KeyRound,
  X,
  CheckCircle2,
  ExternalLink,
  Sparkles,
  ShieldCheck,
  RefreshCw,
  Loader2,
  BookOpen,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useEmsData } from '../context/EmsDataContext';
import { fetchAvailableModelsApi } from '../services/api';
import type { AvailableModelInfo } from '../types/ems';

const STATIC_MODEL_OPTIONS: { id: string; label: string }[] = [
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Mới nhất • Nhanh, tự chuyển dự phòng nếu Key chưa mở)' },
  { id: 'gemini-helium', label: 'Gemini Helium (Mới nhất • Siêu nhanh cho ảnh & video đa phương tiện)' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon (Thế hệ 4 cao cấp • Độ chính xác rất cao)' },
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon (Mạnh nhất • Suy luận sâu, chạy chậm hơn)' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (Thế hệ 3 mới nhất • Tốc độ cao)' },
  { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash (Ổn định nhất trên Key miễn phí • Rất nhanh)' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (Siêu nhẹ, dự phòng khi cao tải)' },
];

export function ApiKeyModal() {
  const { isSettingsOpen, setSettingsOpen, apiKey, setApiKey, model, setModel, health, showToast } =
    useEmsData();
  const navigate = useNavigate();
  const [draftKey, setDraftKey] = useState(apiKey);
  const [draftModel, setDraftModel] = useState(model);
  const [liveModels, setLiveModels] = useState<AvailableModelInfo[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);

  React.useEffect(() => {
    if (isSettingsOpen) {
      setDraftKey(apiKey);
      setDraftModel(model);
      setModelsError(null);
    }
  }, [isSettingsOpen, apiKey, model]);

  if (!isSettingsOpen) return null;

  const handleLoadLiveModels = async () => {
    setLoadingModels(true);
    setModelsError(null);
    try {
      const list = await fetchAvailableModelsApi(draftKey);
      setLiveModels(list);
      if (list.length > 0 && !list.some((m) => m.id === draftModel)) {
        setDraftModel(list[0].id);
      }
      showToast(`Đã tìm thấy ${list.length} mô hình AI khả dụng trên Key của bạn!`);
    } catch (err) {
      setModelsError(err instanceof Error ? err.message : 'Không thể tải danh sách model.');
    } finally {
      setLoadingModels(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setApiKey(draftKey);
    setModel(draftModel);
    setSettingsOpen(false);
    showToast(`Đã lưu cài đặt AI (${draftModel})!`);
  };

  const mergedOptions = [
    ...STATIC_MODEL_OPTIONS,
    ...liveModels
      .filter((lm) => !STATIC_MODEL_OPTIONS.some((st) => st.id === lm.id))
      .map((lm) => ({ id: lm.id, label: `${lm.displayName} (${lm.id})` })),
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f1b33]/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-3xl bg-white border border-[#DCE6F5] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#EAF0FA] bg-[#F7FAFF]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#2563EB] to-[#1D4ED8] text-white flex items-center justify-center shadow-sm">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-bold text-[#0F1B33] text-base">Cài đặt AI Cao Cấp (Gemini 4 / 3.8 / Pro)</h2>
              <p className="text-xs text-[#64748B]">Tự động chuyển model dự phòng nếu Key chưa mở bản cao nhất</p>
            </div>
          </div>
          <button
            onClick={() => setSettingsOpen(false)}
            className="w-8 h-8 rounded-full hover:bg-[#E7EFFC] flex items-center justify-center text-[#475569] transition cursor-pointer"
            aria-label="Đóng"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-6 space-y-5">
          {health?.hasServerApiKey && (
            <div className="flex items-start gap-2.5 rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-800">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Máy chủ đã cấu hình sẵn GEMINI_API_KEY</p>
                <p className="text-xs text-emerald-700 mt-0.5">
                  Để trống ô dưới để dùng key máy chủ, hoặc nhập key riêng để ghi đè.
                </p>
              </div>
            </div>
          )}

          <div>
            <label className="block text-sm font-semibold text-[#1E293B] mb-1.5">
              Gemini API Key
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                value={draftKey}
                onChange={(e) => setDraftKey(e.target.value)}
                placeholder="AIzaSy..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#2563EB] focus:ring-3 focus:ring-[#2563EB]/15 outline-none text-sm font-mono transition"
              />
            </div>
            <div className="flex items-center justify-between mt-2 text-xs text-[#64748B]">
              <span className="flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-[#2563EB]" />
                Lưu riêng trên trình duyệt máy bạn
              </span>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[#2563EB] font-bold hover:underline"
              >
                Lấy API Key miễn phí
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>

          {/* Concise 4-step inline guide so anyone knows how to get their own key */}
          <div className="rounded-2xl bg-[#F4F8FE] border border-[#DCE6F5] p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#0F1B33]">
                <BookOpen className="w-3.5 h-3.5 text-[#2563EB]" />
                Cách tự lấy API Key miễn phí (1 phút):
              </span>
              <button
                type="button"
                onClick={() => {
                  setSettingsOpen(false);
                  navigate('/cai-dat');
                }}
                className="text-[11px] font-bold text-[#2563EB] hover:underline cursor-pointer"
              >
                Xem hướng dẫn chi tiết →
              </button>
            </div>
            <ol className="text-[11px] text-[#334155] space-y-1 list-decimal list-inside">
              <li>Mở <strong>aistudio.google.com/apikey</strong> &amp; đăng nhập Gmail cá nhân.</li>
              <li>Bấm <strong>Create API key</strong> → chọn dự án mặc định → tạo mã.</li>
              <li>Copy mã bắt đầu bằng <code>AIzaSy...</code> dán vào ô phía trên rồi bấm Lưu.</li>
            </ol>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-sm font-semibold text-[#1E293B]">
                Mô hình AI phân tích
              </label>
              <button
                type="button"
                disabled={loadingModels}
                onClick={handleLoadLiveModels}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#2563EB] hover:underline disabled:opacity-50 cursor-pointer"
              >
                {loadingModels ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                Kiểm tra model khả dụng trên Key
              </button>
            </div>
            <select
              value={draftModel}
              onChange={(e) => setDraftModel(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#2563EB] focus:ring-3 focus:ring-[#2563EB]/15 outline-none text-sm font-medium transition"
            >
              {mergedOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            {modelsError && <p className="text-xs text-rose-600 font-semibold">{modelsError}</p>}
            {liveModels.length > 0 && (
              <p className="text-[11px] text-emerald-700 font-semibold">
                Đã nạp {liveModels.length} model trực tiếp từ tài khoản Google AI Studio của bạn!
              </p>
            )}
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="px-4 py-2.5 rounded-xl border border-[#D4DFEE] text-sm font-semibold text-[#475569] hover:bg-[#F3F7FD] transition cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold shadow-sm transition cursor-pointer"
            >
              Lưu cài đặt
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
