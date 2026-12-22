import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  KeyRound,
  Loader2,
  AlertCircle,
  Activity,
  ShieldCheck,
  Sparkles,
  Trophy,
  CalendarClock,
  Layers,
  Lock,
  Cloud,
  ArrowRight,
} from 'lucide-react';
import {
  accessKeyLoginApi,
  fetchAccessStatusApi,
  pingAccessActivityApi,
} from '../services/api';
import type { UserAccessStatus } from '../types/ems';
import { useEmsData } from '../context/EmsDataContext';

const DEVICE_ID_LS = 'ems_client_device_id';

function getOrCreateDeviceId(): string {
  let id = localStorage.getItem(DEVICE_ID_LS);
  if (!id) {
    id =
      'dev-' +
      Array.from(crypto.getRandomValues(new Uint8Array(8)))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    localStorage.setItem(DEVICE_ID_LS, id);
  }
  return id;
}

/**
 * Interactive 3D Neural Network + Rotating Wireframe Crystals Canvas for the Login Portal
 */
function Portal3DBackground() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let mx = 0;
    let my = 0;
    let tx = 0;
    let ty = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const onMove = (e: MouseEvent) => {
      tx = (e.clientX / Math.max(1, width) - 0.5) * 2;
      ty = (e.clientY / Math.max(1, height) - 0.5) * 2;
    };
    window.addEventListener('resize', resize);
    window.addEventListener('mousemove', onMove, { passive: true });

    // 3D floating nodes
    const nodes = Array.from({ length: 42 }, () => ({
      x: (Math.random() - 0.5) * 1400,
      y: (Math.random() - 0.5) * 860,
      z: 100 + Math.random() * 680,
      vx: (Math.random() - 0.5) * 0.35,
      vy: (Math.random() - 0.5) * 0.3,
      vz: (Math.random() - 0.5) * 0.45,
      r: 1.8 + Math.random() * 2.2,
      color: Math.random() > 0.4 ? '#38bdf8' : '#818cf8',
    }));

    // 3D wireframe octahedrons drifting in depth
    const crystals = Array.from({ length: 6 }, (_, i) => ({
      x: (i % 2 === 0 ? -1 : 1) * (240 + Math.random() * 360),
      y: (Math.random() - 0.5) * 520,
      z: 200 + Math.random() * 440,
      rx: Math.random() * Math.PI * 2,
      ry: Math.random() * Math.PI * 2,
      vrx: (Math.random() - 0.5) * 0.012,
      vry: 0.008 + Math.random() * 0.012,
      size: 26 + Math.random() * 26,
      color: i % 2 === 0 ? '#38bdf8' : '#818cf8',
    }));

    const octaVerts = [
      { x: 0, y: -1.3, z: 0 },
      { x: 1, y: 0, z: 0 },
      { x: 0, y: 0, z: 1 },
      { x: -1, y: 0, z: 0 },
      { x: 0, y: 0, z: -1 },
      { x: 0, y: 1.3, z: 0 },
    ];
    const octaEdges: [number, number][] = [
      [0, 1], [0, 2], [0, 3], [0, 4],
      [5, 1], [5, 2], [5, 3], [5, 4],
      [1, 2], [2, 3], [3, 4], [4, 1],
    ];

    const fov = 460;

    const render = () => {
      if (document.hidden) {
        animId = requestAnimationFrame(render);
        return;
      }

      mx += (tx - mx) * 0.04;
      my += (ty - my) * 0.04;
      ctx.clearRect(0, 0, width, height);

      // Update & project nodes
      const projected: { sx: number; sy: number; scale: number; r: number; color: string }[] = [];
      for (const n of nodes) {
        n.x += n.vx;
        n.y += n.vy;
        n.z += n.vz;
        if (n.x < -760 || n.x > 760) n.vx *= -1;
        if (n.y < -480 || n.y > 480) n.vy *= -1;
        if (n.z < 90 || n.z > 780) n.vz *= -1;

        const scale = fov / (fov + n.z);
        projected.push({
          sx: width / 2 + n.x * scale - mx * (1 - scale) * 85,
          sy: height / 2 + n.y * scale - my * (1 - scale) * 60,
          scale,
          r: Math.max(1, n.r * scale),
          color: n.color,
        });
      }

      // Draw subtle constellation links
      for (let i = 0; i < projected.length; i++) {
        for (let j = i + 1; j < projected.length; j++) {
          const dx = projected[i].sx - projected[j].sx;
          const dy = projected[i].sy - projected[j].sy;
          const dist = Math.hypot(dx, dy);
          if (dist < 145) {
            const alpha = (1 - dist / 145) * 0.22;
            ctx.strokeStyle = `rgba(56, 189, 248, ${alpha.toFixed(3)})`;
            ctx.lineWidth = 0.85;
            ctx.beginPath();
            ctx.moveTo(projected[i].sx, projected[i].sy);
            ctx.lineTo(projected[j].sx, projected[j].sy);
            ctx.stroke();
          }
        }
      }

      // Draw glowing nodes
      for (const p of projected) {
        ctx.save();
        ctx.globalAlpha = Math.max(0.25, Math.min(0.9, p.scale * 1.1));
        ctx.fillStyle = p.color;
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Draw 3D rotating wireframe crystals
      for (const c of crystals) {
        c.rx += c.vrx;
        c.ry += c.vry;
        const scale = fov / (fov + c.z);
        const cx = width / 2 + c.x * scale - mx * (1 - scale) * 110;
        const cy = height / 2 + c.y * scale - my * (1 - scale) * 75;
        const rad = c.size * scale;

        const pts = octaVerts.map((v) => {
          const cy1 = Math.cos(c.rx);
          const sy1 = Math.sin(c.rx);
          const y1 = v.y * cy1 - v.z * sy1;
          const z1 = v.y * sy1 + v.z * cy1;
          const cx2 = Math.cos(c.ry);
          const sx2 = Math.sin(c.ry);
          const x2 = v.x * cx2 + z1 * sx2;
          return { x: cx + x2 * rad, y: cy + y1 * rad };
        });

        ctx.save();
        ctx.globalAlpha = Math.max(0.16, Math.min(0.45, scale * 0.58));
        ctx.strokeStyle = c.color;
        ctx.lineWidth = 1.1;
        ctx.shadowColor = c.color;
        ctx.shadowBlur = 14;
        ctx.beginPath();
        for (const [a, b] of octaEdges) {
          ctx.moveTo(pts[a].x, pts[a].y);
          ctx.lineTo(pts[b].x, pts[b].y);
        }
        ctx.stroke();
        ctx.restore();
      }

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('mousemove', onMove);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 z-0 pointer-events-none select-none"
      aria-hidden="true"
    />
  );
}

const FEATURES = [
  {
    icon: Sparkles,
    title: 'AI Vision Quét Video HD',
    desc: 'Phân tích nguyên file video theo đúng STT Excel, lọc riêng tab Hôm nay siêu chuẩn.',
    accent: 'from-sky-400 to-blue-600',
  },
  {
    icon: Trophy,
    title: 'Tổng kết & Chấm KPI',
    desc: 'Tự động cộng dồn 7–30 ngày, vinh danh Top 3, quản lý Nghỉ phép & xuất Excel 1 bấm.',
    accent: 'from-amber-400 to-orange-500',
  },
  {
    icon: CalendarClock,
    title: 'Lịch trực Bệnh viện & Bar',
    desc: 'Đăng ký 16 ca trực, tự đồng bộ sang Quán Bar tuần sau (+7 ngày) & gửi thẳng Discord.',
    accent: 'from-violet-400 to-fuchsia-600',
  },
  {
    icon: Layers,
    title: 'Phân quyền Role & Cloud',
    desc: 'Dữ liệu tách biệt theo từng Role, lưu trữ an toàn trên đám mây Supabase 24/7.',
    accent: 'from-emerald-400 to-teal-600',
  },
];

export function AccessKeyGate({ children }: { children: React.ReactNode }) {
  const { db, loading, refresh } = useEmsData();
  const location = useLocation();
  const [status, setStatus] = useState<UserAccessStatus | null>(null);
  const [checking, setChecking] = useState(true);
  const [codeInput, setCodeInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cardTilt, setCardTilt] = useState({ rx: 0, ry: 0 });

  const checkStatus = async () => {
    try {
      const res = await fetchAccessStatusApi();
      setStatus(res);
      if (!res.allowed && res.error && res.reason !== 'missing') {
        setErrorMsg(res.error);
      }
    } catch {
      setStatus({ ok: false, allowed: false, role: 'guest', requireKeyForUsers: true });
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    checkStatus();
  }, []);

  // Ensure DB is loaded when access is granted (e.g. after returning from /admin)
  useEffect(() => {
    if (status?.allowed && !db && !loading) {
      refresh();
    }
  }, [status?.allowed, db, loading, refresh]);

  // Report live active page to Admin Tracking whenever user navigates while authenticated via Key
  useEffect(() => {
    if (status?.allowed && status.role === 'key') {
      pingAccessActivityApi(location.pathname);
    }
  }, [status?.allowed, status?.role, location.pathname]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = codeInput.trim();
    if (!clean) return;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const deviceId = getOrCreateDeviceId();
      await accessKeyLoginApi(clean, deviceId);
      await checkStatus();
      await refresh();
      setCodeInput('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Key truy cập không hợp lệ.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCardMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    setCardTilt({ rx: -y * 6, ry: x * 6 });
  };

  if (checking) {
    return (
      <div className="min-h-screen bg-[#040814] flex items-center justify-center p-4">
        <div className="inline-flex items-center gap-3 px-5 py-3 rounded-2xl bg-white/[0.04] border border-sky-400/20 text-sm font-semibold text-sky-200 shadow-lg">
          <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
          Đang khởi tạo &amp; kiểm tra phiên truy cập...
        </div>
      </div>
    );
  }

  if (!status?.allowed) {
    return (
      <div className="relative min-h-screen overflow-hidden bg-gradient-to-br from-[#040814] via-[#081226] to-[#0D1E3F] text-white flex items-center justify-center p-4 sm:p-6 lg:p-10">
        {/* Interactive 3D Neural Constellation & Crystals */}
        <Portal3DBackground />

        {/* Subtle Perspective Cyber Grid & Floating Ambient Orbs */}
        <div className="ems-gate-grid fixed inset-0 z-0 pointer-events-none" aria-hidden="true" />
        <div
          className="ems-orb-float fixed -top-32 -left-24 w-96 h-96 rounded-full bg-blue-600/20 blur-3xl pointer-events-none z-0"
          aria-hidden="true"
        />
        <div
          className="ems-orb-float fixed -bottom-36 -right-24 w-[28rem] h-[28rem] rounded-full bg-cyan-500/16 blur-3xl pointer-events-none z-0"
          style={{ animationDelay: '3.5s' }}
          aria-hidden="true"
        />
        <div
          className="ems-orb-float fixed top-1/3 right-1/3 w-72 h-72 rounded-full bg-indigo-500/14 blur-3xl pointer-events-none z-0"
          style={{ animationDelay: '1.8s' }}
          aria-hidden="true"
        />

        {/* Top Luminous Perimeter Accent */}
        <div className="fixed top-0 left-0 right-0 h-[3px] z-20 ems-fx-topbar-aurora pointer-events-none" />

        {/* Main Executive Split Layout */}
        <div className="relative z-10 w-full max-w-6xl grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          {/* LEFT HERO SECTION — Brand & Capabilities Showcase */}
          <div className="lg:col-span-7 space-y-6 text-center lg:text-left">
            <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-sky-500/12 border border-sky-400/30 text-sky-300 text-xs font-extrabold tracking-wide shadow-sm">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shadow-[0_0_8px_#34d399]" />
              HỆ THỐNG ĐIỀU HÀNH AI • NGÀNH EMS
            </div>

            <div className="space-y-3">
              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black tracking-tight leading-[1.15]">
                Quản lý Hiệu suất &amp;{' '}
                <span className="bg-gradient-to-r from-sky-300 via-blue-400 to-indigo-300 bg-clip-text text-transparent">
                  Phân tích Video AI
                </span>
              </h1>
              <p className="text-sm sm:text-base text-slate-300/90 max-w-xl mx-auto lg:mx-0 leading-relaxed">
                Nền tảng chuyên nghiệp dành riêng cho đội ngũ quản lý EMS: quét tự động Ca cứu, Băng gạc, Viện phí &amp; Điểm hiệu suất theo STT Excel, chấm KPI và đồng bộ lịch trực trực tiếp lên Discord.
              </p>
            </div>

            {/* 4 Modern Glass Feature Tiles */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-left">
              {FEATURES.map((f) => {
                const Icon = f.icon;
                return (
                  <div
                    key={f.title}
                    className="group rounded-2xl bg-white/[0.04] hover:bg-white/[0.075] border border-white/10 hover:border-sky-400/35 p-4 backdrop-blur-md transition-all duration-300"
                  >
                    <div className="flex items-start gap-3">
                      <div
                        className={`w-9 h-9 rounded-xl bg-gradient-to-br ${f.accent} text-white flex items-center justify-center shrink-0 shadow-md`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-xs sm:text-sm font-extrabold text-white group-hover:text-sky-200 transition">
                          {f.title}
                        </h3>
                        <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5 leading-relaxed">
                          {f.desc}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Iconic Animated EMS ECG Heartbeat Line */}
            <div className="hidden lg:flex items-center gap-4 pt-1">
              <svg viewBox="0 0 360 36" className="w-72 h-8 overflow-visible" aria-hidden="true">
                <defs>
                  <linearGradient id="emsEcgGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#0ea5e9" stopOpacity="0.1" />
                    <stop offset="50%" stopColor="#38bdf8" stopOpacity="1" />
                    <stop offset="100%" stopColor="#818cf8" stopOpacity="0.2" />
                  </linearGradient>
                </defs>
                <path
                  d="M 0 18 L 90 18 L 106 18 L 116 6 L 126 30 L 138 2 L 150 28 L 160 18 L 230 18 L 244 10 L 254 24 L 264 18 L 360 18"
                  fill="none"
                  stroke="url(#emsEcgGrad)"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="ems-ecg-path"
                />
              </svg>
              <span className="text-[11px] font-bold uppercase tracking-widest text-sky-300/70">
                Realtime Cloud Sync • 24/7
              </span>
            </div>
          </div>

          {/* RIGHT LOGIN CARD — 3D Tilt + Animated Sparkling Holographic Frame */}
          <div className="lg:col-span-5 flex justify-center">
            <div
              onMouseMove={handleCardMouseMove}
              onMouseLeave={() => setCardTilt({ rx: 0, ry: 0 })}
              style={{
                transform: `perspective(1000px) rotateX(${cardTilt.rx}deg) rotateY(${cardTilt.ry}deg)`,
                transition: 'transform 0.22s ease-out',
              }}
              className="w-full max-w-md"
            >
              <div className="ems-gate-card-frame">
                {/* Twinkling 4-point Corner Stars on the Login Card Frame */}
                <span
                  className="ems-star-twinkle absolute -top-2.5 -right-2.5 text-lg text-sky-300 z-20 pointer-events-none select-none"
                  style={{ textShadow: '0 0 14px #38bdf8, 0 0 4px #ffffff' }}
                >
                  ✦
                </span>
                <span
                  className="ems-star-twinkle absolute -bottom-2 -left-2 text-sm text-indigo-300 z-20 pointer-events-none select-none"
                  style={{ animationDelay: '1.1s', textShadow: '0 0 12px #818cf8, 0 0 4px #ffffff' }}
                >
                  ✦
                </span>

                <div className="ems-gate-card-inner overflow-hidden">
                  {/* Card Header with Radiant 3D Crest */}
                  <div className="relative px-7 pt-7 pb-6 bg-gradient-to-br from-[#0F2147]/90 via-[#15306B]/70 to-[#0B1730]/80 border-b border-white/10">
                    <div className="flex items-center gap-3.5">
                      <div className="relative">
                        <div className="absolute inset-0 rounded-2xl bg-sky-400/35 blur-md animate-pulse" />
                        <div className="relative w-12 h-12 rounded-2xl bg-gradient-to-br from-sky-400 via-blue-600 to-indigo-600 p-[1.5px] shadow-lg">
                          <div className="w-full h-full rounded-[14px] bg-[#09142B] flex items-center justify-center text-sky-300">
                            <Activity className="w-6 h-6" />
                          </div>
                        </div>
                      </div>
                      <div>
                        <p className="text-[11px] font-extrabold uppercase tracking-widest text-sky-300">
                          Cổng xác thực riêng
                        </p>
                        <h2 className="text-xl font-black text-white tracking-tight mt-0.5">
                          Nhập Key truy cập
                        </h2>
                      </div>
                    </div>
                    <p className="text-xs text-slate-300/90 mt-3.5 leading-relaxed">
                      Mỗi mã Key gắn liền với <strong className="text-sky-200">Role dữ liệu</strong> và <strong className="text-amber-300">hiệu ứng VIP</strong> riêng do quản trị viên cấp.
                    </p>
                  </div>

                  {/* Login Form */}
                  <form onSubmit={handleSubmit} className="p-7 space-y-5">
                    <div>
                      <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-300 mb-2">
                        Mã Key truy cập
                      </label>
                      <div className="relative group">
                        <KeyRound className="w-4 h-4 text-sky-400/80 group-focus-within:text-sky-300 absolute left-4 top-1/2 -translate-y-1/2 transition" />
                        <input
                          type="text"
                          required
                          autoFocus
                          value={codeInput}
                          onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                          placeholder="EMS-XXXX-XXXX"
                          className="w-full pl-11 pr-4 py-3.5 rounded-2xl border border-sky-400/25 bg-[#071022]/90 focus:bg-[#09152E] focus:border-sky-400 focus:ring-4 focus:ring-sky-500/20 outline-none text-sm sm:text-base font-mono font-extrabold text-white placeholder:text-slate-500 tracking-[0.14em] uppercase transition"
                        />
                      </div>
                    </div>

                    {errorMsg && (
                      <div className="flex items-start gap-2.5 rounded-2xl bg-rose-500/15 border border-rose-400/35 px-4 py-3 text-xs font-bold text-rose-200">
                        <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                        <span>{errorMsg}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="ems-3d-badge w-full inline-flex items-center justify-center gap-2 py-3.5 px-5 rounded-2xl bg-gradient-to-r from-[#0284C7] via-[#2563EB] to-[#4F46E5] hover:from-[#0369A1] hover:via-[#1D4ED8] hover:to-[#4338CA] disabled:opacity-60 text-white text-sm font-extrabold shadow-xl shadow-blue-600/30 transition cursor-pointer"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" /> Đang xác thực Key...
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="w-4 h-4" />
                          <span>Mở khóa &amp; Vào hệ thống</span>
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>

                    {/* Trust & Security Indicators */}
                    <div className="pt-3 border-t border-white/10 space-y-3">
                      <div className="grid grid-cols-3 gap-2 text-center">
                        <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] py-2 px-1.5">
                          <Lock className="w-3.5 h-3.5 text-sky-400 mx-auto mb-1" />
                          <p className="text-[10px] font-bold text-slate-300">Bảo mật Key</p>
                        </div>
                        <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] py-2 px-1.5">
                          <Cloud className="w-3.5 h-3.5 text-emerald-400 mx-auto mb-1" />
                          <p className="text-[10px] font-bold text-slate-300">Lưu Cloud</p>
                        </div>
                        <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] py-2 px-1.5">
                          <Layers className="w-3.5 h-3.5 text-violet-400 mx-auto mb-1" />
                          <p className="text-[10px] font-bold text-slate-300">Riêng theo Role</p>
                        </div>
                      </div>
                      <p className="text-[11px] text-center text-slate-400">
                        Chưa có mã Key? Liên hệ quản trị viên EMS để được cấp quyền truy cập.
                      </p>
                    </div>
                  </form>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
