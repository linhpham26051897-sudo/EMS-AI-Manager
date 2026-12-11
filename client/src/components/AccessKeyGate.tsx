import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { KeyRound, Loader2, AlertCircle, Activity, ShieldCheck } from 'lucide-react';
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

export function AccessKeyGate({ children }: { children: React.ReactNode }) {
  const { db, loading, refresh } = useEmsData();
  const location = useLocation();
  const [status, setStatus] = useState<UserAccessStatus | null>(null);
  const [checking, setChecking] = useState(true);
  const [codeInput, setCodeInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

  if (checking) {
    return (
      <div className="min-h-screen bg-[#070E1C] flex items-center justify-center p-4">
        <div className="inline-flex items-center gap-2.5 text-sm font-semibold text-slate-300">
          <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
          Đang kiểm tra quyền truy cập...
        </div>
      </div>
    );
  }

  if (!status?.allowed) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-[#070E1C] via-[#0B1528] to-[#112242] flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-3xl bg-white border border-[#DCE6F5] shadow-2xl overflow-hidden">
          <div className="px-6 py-6 bg-gradient-to-r from-[#0B1528] via-[#132544] to-[#1D4ED8] text-white">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center text-sky-300">
                <Activity className="w-6 h-6" />
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                  Hệ thống AI • EMS
                </p>
                <h1 className="text-lg font-extrabold leading-tight">
                  Nhập Key truy cập hệ thống
                </h1>
              </div>
            </div>
            <p className="text-xs text-slate-300 mt-3 leading-relaxed">
              Vui lòng nhập mã Key truy cập do quản trị viên cấp để sử dụng hệ thống phân tích AI, Hiệu suất, Ca cứu, Băng gạc và Lịch sử.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            <div>
              <label className="block text-xs font-bold text-[#1E293B] mb-1.5">
                Mã Key truy cập
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  autoFocus
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                  placeholder="VD: EMS-XXXX-XXXX"
                  className="w-full pl-10 pr-4 py-3 rounded-xl border border-[#CBD8EC] bg-[#F8FBFF] focus:bg-white focus:border-[#2563EB] focus:ring-3 focus:ring-[#2563EB]/15 outline-none text-sm font-mono font-bold tracking-wider uppercase transition"
                />
              </div>
            </div>

            {errorMsg && (
              <div className="flex items-start gap-2 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-bold text-rose-700">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] hover:from-[#1D4ED8] hover:to-[#1E40AF] disabled:opacity-60 text-white text-sm font-extrabold shadow-lg shadow-blue-600/25 transition cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Đang xác thực Key...
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" /> Mở khóa &amp; Vào hệ thống
                </>
              )}
            </button>

            <p className="text-[11px] text-center text-[#64748B]">
              Chưa có Key truy cập? Vui lòng liên hệ quản trị viên EMS để được cấp mã riêng.
            </p>
          </form>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
