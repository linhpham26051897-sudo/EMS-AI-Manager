import React, { useEffect, useState } from 'react';
import {
  KeyRound,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  Sparkles,
  ShieldCheck,
  RefreshCw,
  Loader2,
  Trash2,
  BookOpen,
  HelpCircle,
  Lock,
} from 'lucide-react';
import { useEmsData } from '../context/EmsDataContext';
import { fetchAvailableModelsApi } from '../services/api';
import type { AvailableModelInfo } from '../types/ems';

const STATIC_MODEL_OPTIONS: { id: string; label: string }[] = [
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Khuyên dùng — AI thế hệ 4 nhanh & siêu nét)' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon (Cao cấp nhất — Độ chính xác tối đa cho bảng khó)' },
  { id: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro (Chuyên sâu OCR số liệu & phân tích kỹ)' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (Thế hệ 3 mới nhất — Nhanh & chuẩn)' },
  { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash (Ổn định, đọc bảng rõ)' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (Nhẹ, dự phòng khi cao tải)' },
];

export function CaiDatPage() {
  const {
    apiKey,
    setApiKey,
    model,
    setModel,
    health,
    showToast,
  } = useEmsData();

  const [draftKey, setDraftKey] = useState(apiKey);
  const [draftModel, setDraftModel] = useState(model);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [liveModels, setLiveModels] = useState<AvailableModelInfo[]>([]);

  useEffect(() => {
    setDraftKey(apiKey);
    setDraftModel(model);
  }, [apiKey, model]);

  const handleTestAndSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanKey = draftKey.trim();
    setTestResult(null);

    if (!cleanKey) {
      setApiKey('');
      setModel(draftModel);
      setTestResult({
        ok: false,
        message: 'Bạn chưa nhập API Key. Hãy làm theo 4 bước bên phải để tự tạo Key miễn phí bằng Gmail của bạn!',
      });
      return;
    }

    setTesting(true);
    try {
      const list = await fetchAvailableModelsApi(cleanKey);
      setLiveModels(list);
      setApiKey(cleanKey);
      setModel(draftModel);
      setTestResult({
        ok: true,
        message: `API Key hợp lệ! Đã lưu riêng trên trình duyệt của bạn và phát hiện ${list.length} mô hình AI sẵn sàng.`,
      });
      showToast('Đã kiểm tra và lưu Gemini API Key cá nhân thành công!');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'API Key không hợp lệ.';
      setTestResult({ ok: false, message: msg });
    } finally {
      setTesting(false);
    }
  };

  const handleSaveWithoutTest = () => {
    setApiKey(draftKey);
    setModel(draftModel);
    showToast('Đã lưu cài đặt AI!');
  };

  const handleRemoveKey = () => {
    if (!window.confirm('Xóa Gemini API Key cá nhân đang lưu trên trình duyệt máy này?')) return;
    setDraftKey('');
    setApiKey('');
    setTestResult(null);
    showToast('Đã xóa API Key khỏi trình duyệt này.');
  };

  const mergedOptions = [
    ...STATIC_MODEL_OPTIONS,
    ...liveModels
      .filter((lm) => !STATIC_MODEL_OPTIONS.some((st) => st.id === lm.id))
      .map((lm) => ({ id: lm.id, label: `${lm.displayName} (${lm.id})` })),
  ];

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <section className="rounded-3xl bg-gradient-to-r from-[#0B1528] via-[#122240] to-[#1D4ED8] text-white p-6 shadow-md flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-bold text-sky-300">
            <Lock className="w-3.5 h-3.5" /> Mỗi người dùng dùng API Key miễn phí riêng — Không dùng chung Key người khác
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight">
            Cài đặt API Key AI cá nhân
          </h2>
          <p className="text-xs sm:text-sm text-slate-300">
            Tự tạo Gemini API Key miễn phí bằng tài khoản Gmail của bạn trong 1 phút rồi gắn vào bên dưới để AI đọc video, hình ảnh và trò chuyện kiểm định không bị giới hạn chung.
          </p>
        </div>

        <a
          href="https://aistudio.google.com/apikey"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-white hover:bg-sky-50 text-[#0B1528] text-sm font-extrabold shadow-lg transition shrink-0"
        >
          <Sparkles className="w-4 h-4 text-[#2563EB]" />
          Mở Google AI Studio lấy Key
          <ExternalLink className="w-4 h-4" />
        </a>
      </section>

      {/* Main 2-Column Layout: Left = Key Form & Cloud, Right = Step-by-Step Visual Guide */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: API Key Configuration + Cloud Card */}
        <div className="xl:col-span-6 space-y-6">
          <section className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs overflow-hidden">
            <div className="px-6 py-4 border-b border-[#EAF0FA] bg-[#F7FAFF] flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-[#2563EB] text-white flex items-center justify-center shadow-sm">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-[#0F1B33]">
                    Gắn Gemini API Key cá nhân
                  </h3>
                  <p className="text-xs text-[#64748B]">
                    Lưu riêng trên trình duyệt máy bạn, không gửi ra ngoài
                  </p>
                </div>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                  apiKey
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                }`}
              >
                {apiKey ? 'Đã gắn Key riêng' : 'Chưa gắn Key'}
              </span>
            </div>

            <form onSubmit={handleTestAndSave} className="p-6 space-y-5">
              {!apiKey && health?.hasServerApiKey && (
                <div className="rounded-2xl bg-sky-50 border border-sky-200 px-4 py-3 text-xs text-sky-900">
                  Máy chủ đang có sẵn key dự phòng, nhưng bạn vẫn nên <strong>gắn Key cá nhân</strong> của mình bên dưới để không bị tranh lượt gọi với người khác.
                </div>
              )}

              <div>
                <label className="block text-sm font-bold text-[#1E293B] mb-1.5">
                  Mã Gemini API Key của bạn
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={draftKey}
                    onChange={(e) => setDraftKey(e.target.value)}
                    placeholder="Dán mã bắt đầu bằng AIzaSy... vào đây"
                    className="w-full pl-10 pr-11 py-3 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#2563EB] focus:ring-3 focus:ring-[#2563EB]/15 outline-none text-sm font-mono transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[#64748B] hover:text-[#0F1B33] cursor-pointer"
                    title={showKey ? 'Ẩn mã Key' : 'Hiện mã Key'}
                  >
                    {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] text-[#64748B] flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  Key chỉ lưu trong trình duyệt máy bạn — người khác mở web không thể thấy hay lấy Key của bạn.
                </p>
              </div>

              <div>
                <label className="block text-sm font-bold text-[#1E293B] mb-1.5">
                  Mô hình AI sử dụng
                </label>
                <select
                  value={draftModel}
                  onChange={(e) => setDraftModel(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#2563EB] outline-none text-sm font-medium"
                >
                  {mergedOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {testResult && (
                <div
                  className={`flex items-start gap-2.5 rounded-2xl px-4 py-3 text-xs font-semibold border ${
                    testResult.ok
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-700'
                  }`}
                >
                  {testResult.ok ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  )}
                  <span>{testResult.message}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                {apiKey ? (
                  <button
                    type="button"
                    onClick={handleRemoveKey}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-bold transition cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Xóa Key khỏi máy này
                  </button>
                ) : (
                  <span />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSaveWithoutTest}
                    className="px-4 py-2.5 rounded-xl border border-[#CBD8EC] hover:border-[#2563EB] text-[#334155] text-xs font-bold transition cursor-pointer"
                  >
                    Lưu nhanh
                  </button>
                  <button
                    type="submit"
                    disabled={testing}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] hover:from-[#1D4ED8] hover:to-[#1E40AF] disabled:opacity-60 text-white text-sm font-bold shadow-md shadow-blue-600/20 transition cursor-pointer"
                  >
                    {testing ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" /> Đang kiểm tra Key...
                      </>
                    ) : (
                      <>
                        <RefreshCw className="w-4 h-4" /> Kiểm tra &amp; Lưu Key
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          </section>
        </div>

        {/* Right: Step-by-Step Guide for ANY user to get their own free Gemini API Key */}
        <section className="xl:col-span-6 rounded-3xl bg-white border border-[#DCE6F5] shadow-xs overflow-hidden">
          <div className="px-6 py-4 border-b border-[#EAF0FA] bg-gradient-to-r from-[#EEF4FF] via-white to-sky-50/50 flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#0B1528] text-sky-400 flex items-center justify-center">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-[#0F1B33]">
                Hướng dẫn tự lấy Gemini API Key miễn phí (4 bước)
              </h3>
              <p className="text-xs text-[#64748B]">
                Chỉ cần 1 tài khoản Gmail bình thường — Không cần thẻ ngân hàng
              </p>
            </div>
          </div>

          <div className="p-6 space-y-5">
            <div className="space-y-4">
              {/* Step 1 */}
              <div className="flex items-start gap-3.5 p-4 rounded-2xl bg-[#F8FBFF] border border-[#E5EDF8]">
                <span className="w-7 h-7 rounded-full bg-[#2563EB] text-white text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                  1
                </span>
                <div className="space-y-1.5">
                  <p className="text-sm font-extrabold text-[#0F1B33]">
                    Truy cập Google AI Studio &amp; đăng nhập Gmail
                  </p>
                  <p className="text-xs text-[#475569] leading-relaxed">
                    Bấm vào đường link bên dưới và đăng nhập bằng <strong>tài khoản Gmail cá nhân</strong> của bạn. Nếu lần đầu vào, tích đồng ý điều khoản của Google rồi bấm <em>Continue</em>.
                  </p>
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EEF4FF] hover:bg-[#E1ECFF] text-[#1D4ED8] text-xs font-bold transition"
                  >
                    https://aistudio.google.com/apikey
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>

              {/* Step 2 */}
              <div className="flex items-start gap-3.5 p-4 rounded-2xl bg-[#F8FBFF] border border-[#E5EDF8]">
                <span className="w-7 h-7 rounded-full bg-[#2563EB] text-white text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                  2
                </span>
                <div className="space-y-1">
                  <p className="text-sm font-extrabold text-[#0F1B33]">
                    Bấm nút "Create API key" (Tạo khóa API)
                  </p>
                  <p className="text-xs text-[#475569] leading-relaxed">
                    Ở góc trên bên phải màn hình Google AI Studio, bấm nút xanh <strong>Create API key</strong> → đặt tên bất kỳ (VD: <em>EMS-AI</em>) → chọn dự án mặc định (hoặc <em>Create project</em>) rồi bấm <strong>Create key</strong>.
                  </p>
                </div>
              </div>

              {/* Step 3 */}
              <div className="flex items-start gap-3.5 p-4 rounded-2xl bg-[#F8FBFF] border border-[#E5EDF8]">
                <span className="w-7 h-7 rounded-full bg-[#2563EB] text-white text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                  3
                </span>
                <div className="space-y-1">
                  <p className="text-sm font-extrabold text-[#0F1B33]">
                    Copy đoạn mã bắt đầu bằng <code className="px-1.5 py-0.5 rounded bg-white border border-[#CBD8EC] text-[#1D4ED8]">AIzaSy...</code>
                  </p>
                  <p className="text-xs text-[#475569] leading-relaxed">
                    Bấm biểu tượng <strong>Copy</strong> cạnh mã vừa tạo. Lưu ý giữ bí mật mã này, <strong>không chụp ảnh gửi lên nhóm chat</strong> để tránh người khác dùng ké hết lượt miễn phí của bạn.
                  </p>
                </div>
              </div>

              {/* Step 4 */}
              <div className="flex items-start gap-3.5 p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200">
                <span className="w-7 h-7 rounded-full bg-emerald-600 text-white text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                  4
                </span>
                <div className="space-y-1">
                  <p className="text-sm font-extrabold text-emerald-900">
                    Dán vào ô bên trái &amp; bấm "Kiểm tra &amp; Lưu Key"
                  </p>
                  <p className="text-xs text-emerald-800 leading-relaxed">
                    Dán mã vừa copy vào ô <strong>Mã Gemini API Key của bạn</strong> ở khung bên trái → bấm <strong>Kiểm tra &amp; Lưu Key</strong>. Khi hiện thông báo xanh lá <em>"API Key hợp lệ"</em> là bạn có thể quay lại mục <strong>AI Xem Video &amp; Ảnh</strong> để quét ngay!
                  </p>
                </div>
              </div>
            </div>

            {/* Mini FAQ */}
            <div className="rounded-2xl bg-[#F6F9FD] border border-[#E5EDF8] p-4 space-y-2.5">
              <p className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#0F1B33]">
                <HelpCircle className="w-4 h-4 text-[#2563EB]" /> Câu hỏi thường gặp
              </p>
              <div className="space-y-2 text-xs text-[#475569]">
                <p>
                  <strong className="text-[#0F1B33]">• Lấy Key này có mất tiền không?</strong> Hoàn toàn <strong>miễn phí</strong> cho hạn mức sử dụng hằng ngày từ Google AI Studio (không cần nhập thẻ Visa/ngân hàng).
                </p>
                <p>
                  <strong className="text-[#0F1B33]">• Key của tôi có bị người khác lấy không?</strong> Không. Key chỉ lưu trong trình duyệt máy tính của riêng bạn (<code>localStorage</code>), mỗi người mở web sẽ tự gắn Key của chính họ.
                </p>
                <p>
                  <strong className="text-[#0F1B33]">• Nếu báo lỗi 429 (hết lượt phút) hoặc 503?</strong> Chỉ cần đợi 20–30 giây là Google tự mở lại lượt miễn phí, hoặc bạn có thể đổi sang Key của 1 Gmail khác.
                </p>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
