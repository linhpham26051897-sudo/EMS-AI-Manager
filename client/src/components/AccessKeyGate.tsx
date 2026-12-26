import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  KeyRound,
  Loader2,
  AlertCircle,
  Activity,
  ShieldCheck,
  ArrowRight,
  ExternalLink,
} from 'lucide-react';
import {
  accessKeyLoginApi,
  fetchAccessStatusApi,
  pingAccessActivityApi,
} from '../services/api';
import type { UserAccessStatus } from '../types/ems';
import { useEmsData } from '../context/EmsDataContext';

const DEVICE_ID_LS = 'ems_client_device_id';
const DISCORD_KEY_CONTACT_URL = 'https://discord.gg/9fC92gvhfQ';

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

        {/* Clean Centered Executive Portal Layout */}
        <div className="relative z-10 w-full max-w-md flex flex-col items-center space-y-6">
          {/* Minimalist Brand Header */}
          <div className="text-center space-y-2.5">
            <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-sky-500/12 border border-sky-400/30 text-sky-300 text-[11px] font-extrabold tracking-widest uppercase">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shadow-[0_0_8px_#34d399]" />
              HỆ THỐNG AI • NGÀNH EMS
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
              Quản lý Ngành{' '}
              <span className="bg-gradient-to-r from-sky-300 via-blue-400 to-indigo-300 bg-clip-text text-transparent">
                EMS AI
              </span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-400">
              Phân tích hiệu suất AI • Chấm KPI • Lịch trực thông minh
            </p>
          </div>

          {/* 3D Tilt + Animated Sparkling Holographic Login Card */}
          <div
            onMouseMove={handleCardMouseMove}
            onMouseLeave={() => setCardTilt({ rx: 0, ry: 0 })}
            style={{
              transform: `perspective(1000px) rotateX(${cardTilt.rx}deg) rotateY(${cardTilt.ry}deg)`,
              transition: 'transform 0.22s ease-out',
            }}
            className="w-full"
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
                <div className="relative px-7 pt-6 pb-5 bg-gradient-to-br from-[#0F2147]/90 via-[#15306B]/65 to-[#0B1730]/80 border-b border-white/10">
                  <div className="flex items-center gap-3.5">
                    <div className="relative">
                      <div className="absolute inset-0 rounded-2xl bg-sky-400/35 blur-md animate-pulse" />
                      <div className="relative w-11 h-11 rounded-2xl bg-gradient-to-br from-sky-400 via-blue-600 to-indigo-600 p-[1.5px] shadow-lg">
                        <div className="w-full h-full rounded-[14px] bg-[#09142B] flex items-center justify-center text-sky-300">
                          <Activity className="w-5 h-5" />
                        </div>
                      </div>
                    </div>
                    <div>
                      <p className="text-[10px] font-extrabold uppercase tracking-widest text-sky-300">
                        Cổng xác thực riêng
                      </p>
                      <h2 className="text-lg font-black text-white tracking-tight mt-0.5">
                        Nhập Key truy cập
                      </h2>
                    </div>
                  </div>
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

                  <div className="pt-3 border-t border-white/10 space-y-2.5">
                    <p className="text-[11px] text-center text-slate-400">
                      Chưa có mã Key truy cập hệ thống?
                    </p>
                    <a
                      href={DISCORD_KEY_CONTACT_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full inline-flex items-center justify-center gap-2.5 py-2.5 px-4 rounded-2xl bg-[#5865F2]/18 hover:bg-[#5865F2]/30 border border-[#5865F2]/45 hover:border-[#7984F5] text-[#C9CEFF] hover:text-white text-xs font-extrabold shadow-sm shadow-[#5865F2]/15 transition group"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="currentColor"
                        className="w-4 h-4 text-[#7984F5] group-hover:text-white transition shrink-0"
                        aria-hidden="true"
                      >
                        <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
                      </svg>
                      <span>Liên hệ Discord để lấy Key hệ thống</span>
                      <ExternalLink className="w-3.5 h-3.5 opacity-75 group-hover:translate-x-0.5 transition" />
                    </a>
                  </div>
                </form>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
