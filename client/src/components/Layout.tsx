import React, { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Sparkles,
  BarChart3,
  HeartPulse,
  Bandage,
  Settings,
  Menu,
  X,
  Users,
  CheckCircle2,
  FileSpreadsheet,
  Home,
  Cpu,
  CalendarDays,
  History,
  Activity,
  Shield,
  LogOut,
  KeyRound,
  Bell,
  Building2,
  Wine,
  ClipboardList,
  Layers,
  Trophy,
  Award,
  Clock,
  Sun,
  Moon,
} from 'lucide-react';
import { useEmsData } from '../context/EmsDataContext';
import { getRoleSparkleStyle, getRoleTheme } from '../utils/roleColors';
import { getKeyEffectTheme } from '../utils/keyEffects';
import type { KeyVisualEffect, KeyWallpaperId, UserNotificationItem } from '../types/ems';
import {
  accessKeyLogoutApi,
  adminSessionApi,
  fetchAccessStatusApi,
  fetchUserNotificationsApi,
  markAllNotificationsReadApi,
  markNotificationReadApi,
} from '../services/api';
import { formatDateVn } from '../utils/format';
import { ApiKeyModal } from './ApiKeyModal';
import { KeyEffectOverlay } from './KeyEffectOverlay';
import { KeyWallpaperLayer } from './KeyWallpaperLayer';
import { UserInboxDrawer } from './UserInboxDrawer';

function EmsCrest() {
  return (
    <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#2563EB] via-[#1D4ED8] to-[#0EA5E9] p-[1.5px] shadow-lg shadow-[#2563EB]/30 shrink-0">
      <div className="w-full h-full rounded-[14px] bg-[#0B1730] flex items-center justify-center text-sky-400">
        <Activity className="w-5 h-5" />
      </div>
    </div>
  );
}

function getPageMeta(pathname: string) {
  if (pathname === '/hieu-suat') {
    return {
      title: 'Hiệu suất ngành EMS',
      subtitle: 'Thống kê hiệu suất nhân sự theo từng ngày',
    };
  }
  if (pathname === '/tong-ket') {
    return {
      title: 'Tổng kết & KPI',
      subtitle: 'Cộng dồn nhiều ngày theo STT Excel, xếp hạng Top 3 & chấm điểm KPI tự động',
    };
  }
  if (pathname === '/time-online') {
    return {
      title: 'Time Online & BXH',
      subtitle: 'Đọc bảng Giờ onduty từ ảnh AI / Excel & tính bảng xếp hạng từ cao xuống thấp',
    };
  }
  if (pathname === '/bxh-diem') {
    return {
      title: 'BXH Điểm',
      subtitle: 'Bảng xếp hạng điểm hiệu suất từ cao xuống thấp & gửi Discord kênh riêng',
    };
  }
  if (pathname === '/ca-cuu') {
    return {
      title: 'Ca cứu',
      subtitle: 'Danh sách lượt ra ca cứu theo từng nhân sự',
    };
  }
  if (pathname === '/bang-gac') {
    return {
      title: 'Băng gạc',
      subtitle: 'Danh sách lượt ra băng gạc theo từng nhân sự',
    };
  }
  if (pathname === '/lich-su') {
    return {
      title: 'Lịch sử',
      subtitle: 'Lưu trữ lịch sử các lần chạy hiệu suất AI theo ngày',
    };
  }
  if (pathname === '/lich-truc-benh-vien') {
    return {
      title: 'Lịch trực Bệnh viện',
      subtitle: 'Đăng ký trực 16 ca (8h–24h) theo ngày & đồng bộ tự động sang Quán Bar tuần sau',
    };
  }
  if (pathname === '/lich-truc-quan-bar') {
    return {
      title: 'Lịch trực Quán Bar',
      subtitle: 'Tự động nhận lịch từ ca trực Bệnh viện đúng thứ tuần trước (+7 ngày)',
    };
  }
  if (pathname === '/lich-su-truc') {
    return {
      title: 'Lịch sử trực',
      subtitle: 'Lưu trữ riêng lịch sử trực Bệnh viện & Trạm Quán Bar theo từng ngày',
    };
  }
  if (pathname === '/cai-dat') {
    return {
      title: 'Cài đặt',
      subtitle: 'Gắn API Key AI cá nhân & hướng dẫn tự lấy Key miễn phí',
    };
  }
  if (pathname === '/admin') {
    return {
      title: 'Quản trị hệ thống',
      subtitle: 'Khu vực riêng của quản trị viên',
    };
  }
  return {
    title: 'AI Studio • Xem Video & Hình Ảnh',
    subtitle: 'Phân tích tự động theo ngày & Lọc bảng STT Excel',
  };
}

export function Layout({ children }: { children: React.ReactNode }) {
  const {
    db,
    selectedDate,
    currentDayData,
    apiKey,
    model,
    health,
    activeRole,
    availableRoles,
    isAdmin,
    switchActiveRole,
    setSettingsOpen,
    darkMode,
    toggleDarkMode,
    toast,
    showToast,
  } = useEmsData();
  const [clock, setClock] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isAdminLoggedIn, setIsAdminLoggedIn] = useState(false);
  const [userKeyLabel, setUserKeyLabel] = useState<string | null>(null);
  const [userKeyEffect, setUserKeyEffect] = useState<KeyVisualEffect>('none');
  const [userKeyWallpaper, setUserKeyWallpaper] = useState<KeyWallpaperId>('none');
  const [inboxOpen, setInboxOpen] = useState(false);
  const [notifications, setNotifications] = useState<UserNotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loadingInbox, setLoadingInbox] = useState(false);
  const prevUnreadRef = React.useRef<number | null>(null);
  const location = useLocation();
  const navigate = useNavigate();

  const getReaderId = () => localStorage.getItem('ems_client_device_id') || '';

  const loadInbox = React.useCallback(
    async (forceRefresh = false) => {
      setLoadingInbox(true);
      try {
        const res = await fetchUserNotificationsApi(getReaderId(), forceRefresh);
        const list = res.notifications || [];
        const nextUnread = Number(res.unreadCount) || 0;
        if (prevUnreadRef.current !== null && nextUnread > prevUnreadRef.current) {
          showToast('Bạn có thông báo mới từ Admin trong Hộp thư!');
        }
        prevUnreadRef.current = nextUnread;
        setNotifications(list);
        setUnreadCount(nextUnread);
      } catch {
        // ignore if not logged in yet
      } finally {
        setLoadingInbox(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    adminSessionApi()
      .then((res) => setIsAdminLoggedIn(Boolean(res.authenticated)))
      .catch(() => setIsAdminLoggedIn(false));
    fetchAccessStatusApi()
      .then((res) => {
        setUserKeyLabel(res.role === 'key' ? res.keyInfo?.label || 'Đang dùng Key' : null);
        setUserKeyEffect(
          res.role === 'key' && res.keyInfo?.effect ? res.keyInfo.effect : 'none'
        );
        setUserKeyWallpaper(
          res.role === 'key' && res.keyInfo?.wallpaper ? res.keyInfo.wallpaper : 'none'
        );
      })
      .catch(() => {
        setUserKeyLabel(null);
        setUserKeyEffect('none');
        setUserKeyWallpaper('none');
      });
    loadInbox(false);
  }, [location.pathname, loadInbox]);

  useEffect(() => {
    const timer = setInterval(() => {
      loadInbox(true);
    }, 30000);
    return () => clearInterval(timer);
  }, [loadInbox]);

  const handleMarkNotificationRead = async (id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isRead: true, readAt: new Date().toISOString() } : n))
    );
    setUnreadCount((prev) => {
      const next = Math.max(0, prev - 1);
      prevUnreadRef.current = next;
      return next;
    });
    await markNotificationReadApi(id, getReaderId()).catch(() => {});
  };

  const handleMarkAllRead = async () => {
    setNotifications((prev) =>
      prev.map((n) => ({ ...n, isRead: true, readAt: n.readAt || new Date().toISOString() }))
    );
    setUnreadCount(0);
    prevUnreadRef.current = 0;
    await markAllNotificationsReadApi(getReaderId()).catch(() => {});
  };

  const handleLogoutUserKey = async () => {
    if (!window.confirm('Đăng xuất Key truy cập trên máy này?')) return;
    await accessKeyLogoutApi().catch(() => {});
    try {
      localStorage.removeItem('ems_admin_active_role_id');
    } catch {
      // ignore
    }
    window.location.reload();
  };

  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setClock(
        now.toLocaleTimeString('vi-VN', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        })
      );
    };
    updateClock();
    const timer = setInterval(updateClock, 15000);
    return () => clearInterval(timer);
  }, []);

  const hasKey = Boolean(apiKey || health?.hasServerApiKey);
  const currentStaffCount = currentDayData.staff.length;
  const historyCount = db?.scanHistory?.length ?? 0;
  const excelFilter = db?.excelFilter;
  const excelActiveCount = excelFilter?.enabled ? excelFilter.names.length : 0;
  const meta = getPageMeta(location.pathname);

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `group flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all ${
      isActive
        ? 'bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] text-white shadow-lg shadow-blue-600/25'
        : 'text-slate-300 hover:bg-white/[0.07] hover:text-white'
    }`;

  const sidebarContent = (
    <div className="flex flex-col h-full justify-between">
      <div>
        {/* Brand Header inside Sidebar — No LS.gov */}
        <div className="flex items-center gap-3 px-2 pb-6 mb-5 border-b border-white/10">
          <EmsCrest />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-sky-400 leading-tight">
              Hệ thống AI
            </p>
            <p className="text-sm font-extrabold text-white truncate leading-tight mt-0.5">
              {db?.organization?.department || 'Quản lý ngành • EMS'}
            </p>
          </div>
        </div>

        <nav className="space-y-1.5">
          <NavLink to="/" end className={navLinkClass} onClick={() => setMobileMenuOpen(false)}>
            <span className="flex items-center gap-3">
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>AI Xem Video &amp; Ảnh</span>
            </span>
            <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-white/10 font-bold">AI</span>
          </NavLink>

          <NavLink to="/hieu-suat" className={navLinkClass} onClick={() => setMobileMenuOpen(false)}>
            <span className="flex items-center gap-3">
              <BarChart3 className="w-4 h-4 shrink-0" />
              <span>Hiệu suất</span>
            </span>
            <span className="text-[11px] opacity-75 tabular-nums">{currentStaffCount}</span>
          </NavLink>

          <NavLink to="/tong-ket" className={navLinkClass} onClick={() => setMobileMenuOpen(false)}>
            <span className="flex items-center gap-3">
              <Trophy className="w-4 h-4 shrink-0 text-amber-400 group-[.active]:text-white" />
              <span>Tổng kết &amp; KPI</span>
            </span>
          </NavLink>

          <NavLink to="/time-online" className={navLinkClass} onClick={() => setMobileMenuOpen(false)}>
            <span className="flex items-center gap-3">
              <Clock className="w-4 h-4 shrink-0 text-sky-400 group-[.active]:text-white" />
              <span>Time Online &amp; BXH</span>
            </span>
          </NavLink>

          <NavLink to="/bxh-diem" className={navLinkClass} onClick={() => setMobileMenuOpen(false)}>
            <span className="flex items-center gap-3">
              <Award className="w-4 h-4 shrink-0 text-orange-400 group-[.active]:text-white" />
              <span>BXH Điểm</span>
            </span>
          </NavLink>

          <NavLink to="/ca-cuu" className={navLinkClass} onClick={() => setMobileMenuOpen(false)}>
            <span className="flex items-center gap-3">
              <HeartPulse className="w-4 h-4 shrink-0 text-rose-400 group-[.active]:text-white" />
              <span>Ca cứu</span>
            </span>
          </NavLink>

          <NavLink to="/bang-gac" className={navLinkClass} onClick={() => setMobileMenuOpen(false)}>
            <span className="flex items-center gap-3">
              <Bandage className="w-4 h-4 shrink-0 text-emerald-400 group-[.active]:text-white" />
              <span>Băng gạc</span>
            </span>
          </NavLink>

          <NavLink to="/lich-su" className={navLinkClass} onClick={() => setMobileMenuOpen(false)}>
            <span className="flex items-center gap-3">
              <History className="w-4 h-4 shrink-0 text-indigo-400 group-[.active]:text-white" />
              <span>Lịch sử</span>
            </span>
            <span className="text-[11px] opacity-75 tabular-nums">{historyCount}</span>
          </NavLink>

          <NavLink
            to="/lich-truc-benh-vien"
            className={navLinkClass}
            onClick={() => setMobileMenuOpen(false)}
          >
            <span className="flex items-center gap-3">
              <Building2 className="w-4 h-4 shrink-0 text-cyan-400 group-[.active]:text-white" />
              <span>Trực bệnh viện</span>
            </span>
          </NavLink>

          <NavLink
            to="/lich-truc-quan-bar"
            className={navLinkClass}
            onClick={() => setMobileMenuOpen(false)}
          >
            <span className="flex items-center gap-3">
              <Wine className="w-4 h-4 shrink-0 text-fuchsia-400 group-[.active]:text-white" />
              <span>Trực quán bar</span>
            </span>
          </NavLink>

          <NavLink
            to="/lich-su-truc"
            className={navLinkClass}
            onClick={() => setMobileMenuOpen(false)}
          >
            <span className="flex items-center gap-3">
              <ClipboardList className="w-4 h-4 shrink-0 text-teal-400 group-[.active]:text-white" />
              <span>Lịch sử trực</span>
            </span>
          </NavLink>

          <NavLink to="/cai-dat" className={navLinkClass} onClick={() => setMobileMenuOpen(false)}>
            <span className="flex items-center gap-3">
              <Settings className="w-4 h-4 shrink-0 text-amber-400 group-[.active]:text-white" />
              <span>Cài đặt</span>
            </span>
            {!hasKey && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-300 font-bold">
                Key
              </span>
            )}
          </NavLink>

          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              setInboxOpen(true);
              loadInbox(true);
            }}
            className="w-full group flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold text-slate-300 hover:bg-white/[0.07] hover:text-white transition-all cursor-pointer"
          >
            <span className="flex items-center gap-3">
              <Bell className="w-4 h-4 shrink-0 text-sky-400" />
              <span>Hộp thư</span>
            </span>
            {unreadCount > 0 ? (
              <span className="px-2 py-0.5 rounded-full bg-rose-500 text-white text-[11px] font-extrabold tabular-nums animate-pulse">
                {unreadCount}
              </span>
            ) : (
              <span className="text-[11px] opacity-60 tabular-nums">{notifications.length}</span>
            )}
          </button>
        </nav>
      </div>

      {/* Bottom Status & Actions */}
      <div className="mt-6 space-y-2.5 pt-4 border-t border-white/10">
        <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-3.5 space-y-2">
          {activeRole && (
            <div className="flex items-center justify-between gap-2 text-xs pb-1.5 border-b border-white/10">
              <span className="inline-flex items-center gap-1.5 text-slate-400 shrink-0">
                <Layers className="w-3.5 h-3.5 text-sky-400" />
                Role
              </span>
              <span
                className="ems-role-sparkle-pill inline-flex max-w-[148px]"
                style={getRoleSparkleStyle(activeRole.color) as React.CSSProperties}
                title={`Role: ${activeRole.name}`}
              >
                <span
                  className={`ems-role-sparkle-pill-inner inline-flex items-center gap-1.5 px-2 py-0.5 bg-[#0B1528] text-[11px] font-extrabold truncate ${
                    getRoleTheme(activeRole.color).darkBadge
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${getRoleTheme(activeRole.color).dot}`} />
                  <span className="truncate">{activeRole.name}</span>
                  <span className="ems-star-twinkle text-[10px] leading-none shrink-0">✦</span>
                </span>
              </span>
            </div>
          )}
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 text-slate-400">
              <CalendarDays className="w-3.5 h-3.5 text-amber-400" />
              Đang xem ngày
            </span>
            <span className="font-bold text-amber-300 tabular-nums">{formatDateVn(selectedDate)}</span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 text-slate-400">
              <Users className="w-3.5 h-3.5 text-sky-400" />
              Nhân sự trong ngày
            </span>
            <span className="font-bold text-white tabular-nums">{currentStaffCount}</span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 text-slate-400">
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
              Lọc Excel
            </span>
            <span
              className={`font-bold ${excelActiveCount > 0 ? 'text-emerald-400' : 'text-slate-400'}`}
            >
              {excelActiveCount > 0 ? `${excelActiveCount} tên` : 'Tắt'}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-semibold text-white transition cursor-pointer"
        >
          <Settings className="w-3.5 h-3.5 text-sky-400" />
          Cài đặt Gemini AI
        </button>

        {userKeyLabel && (() => {
          const fxTheme = getKeyEffectTheme(userKeyEffect);
          const hasFx = userKeyEffect && userKeyEffect !== 'none';
          return (
            <div
              className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 transition ${
                hasFx
                  ? fxTheme.darkBadgeClass
                  : 'bg-white/[0.04] border-white/10 text-sky-300'
              }`}
              title={hasFx ? `Hiệu ứng VIP: ${fxTheme.label}` : undefined}
            >
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold truncate">
                {hasFx ? (
                  <span className="text-xs leading-none shrink-0">{fxTheme.iconEmoji}</span>
                ) : (
                  <KeyRound className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="truncate">{userKeyLabel}</span>
                {isAdminLoggedIn && (
                  <span className="px-1.5 py-0.5 rounded bg-black/25 text-white text-[9px] font-extrabold uppercase shrink-0">
                    Admin
                  </span>
                )}
              </span>
              <button
                type="button"
                onClick={handleLogoutUserKey}
                className={`p-1 rounded-lg transition cursor-pointer shrink-0 ${
                  hasFx
                    ? 'hover:bg-black/15 opacity-80 hover:opacity-100'
                    : 'text-slate-400 hover:text-rose-400 hover:bg-white/10'
                }`}
                title="Đăng xuất Key"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })()}

        {isAdminLoggedIn && (
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              navigate('/admin');
            }}
            className="w-full flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl border bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-400/30 text-emerald-300 text-xs font-semibold transition cursor-pointer"
          >
            <Shield className="w-3.5 h-3.5 text-emerald-400" />
            <span>Chuyển sang Admin</span>
          </button>
        )}
      </div>
    </div>
  );

  const hasWallpaper = userKeyWallpaper !== 'none';

  return (
    <div className={`min-h-screen flex relative ${hasWallpaper ? 'ems-wallpaper-active' : 'bg-[#EEF3FA]'}`}>
      <KeyWallpaperLayer wallpaper={userKeyWallpaper} />
      <KeyEffectOverlay
        effect={userKeyEffect}
        roleColor={activeRole?.color || null}
        showRoleFrame={Boolean(activeRole)}
      />
      {/* Desktop Fixed Dark-Navy Executive Sidebar */}
      <aside className="relative z-20 hidden lg:flex lg:flex-col w-64 shrink-0 bg-[#0B1528] text-white p-5 border-r border-slate-800/80 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 w-72 max-w-[85vw] bg-[#0B1528] text-white p-5 shadow-2xl flex flex-col">
            <button
              onClick={() => setMobileMenuOpen(false)}
              className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="flex-1 overflow-y-auto">{sidebarContent}</div>
          </div>
        </div>
      )}

      {/* Main Workspace */}
      <div className="relative z-10 flex-1 flex flex-col min-w-0">
        {/* Clean Modern Header — NO Ngân sách tuần */}
        <header className="sticky top-0 z-30 bg-white/85 backdrop-blur-md border-b border-[#E2EAF5] px-4 sm:px-7 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden w-10 h-10 rounded-xl bg-[#F1F5FB] border border-[#DCE6F5] flex items-center justify-center text-[#0F1B33]"
              aria-label="Mở menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-extrabold text-[#0F1B33] tracking-tight truncate">
                {meta.title}
              </h1>
              <p className="text-xs font-medium text-[#64748B] truncate">{meta.subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5">
            {/* Workspace Role Indicator with Sparkling Role Frame */}
            {activeRole &&
              (isAdmin && availableRoles.length > 1 ? (
                <div
                  className="ems-role-sparkle-pill inline-flex"
                  style={getRoleSparkleStyle(activeRole.color) as React.CSSProperties}
                  title="Admin: Chuyển xem dữ liệu & lịch sử của từng Role"
                >
                  <div
                    className={`ems-role-sparkle-pill-inner inline-flex items-center gap-1.5 pl-2.5 pr-2 py-1.5 text-xs font-bold transition ${
                      getRoleTheme(activeRole.color).badge
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        getRoleTheme(activeRole.color).dot
                      }`}
                    />
                    <select
                      value={activeRole.id}
                      onChange={(e) => switchActiveRole(e.target.value)}
                      className="bg-transparent outline-none text-xs font-extrabold cursor-pointer max-w-[140px] sm:max-w-[180px]"
                    >
                      {availableRoles.map((r) => (
                        <option key={r.id} value={r.id} className="bg-white text-[#0F1B33]">
                          Role: {r.name}
                        </option>
                      ))}
                    </select>
                    <span className="ems-star-twinkle text-[10px] leading-none shrink-0">✦</span>
                  </div>
                </div>
              ) : (
                <div
                  className="ems-role-sparkle-pill hidden sm:inline-flex"
                  style={getRoleSparkleStyle(activeRole.color) as React.CSSProperties}
                  title={`Bạn đang dùng chung dữ liệu của Role: ${activeRole.name}`}
                >
                  <span
                    className={`ems-role-sparkle-pill-inner inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-extrabold ${
                      getRoleTheme(activeRole.color).badge
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        getRoleTheme(activeRole.color).dot
                      }`}
                    />
                    <span className="max-w-[140px] truncate">{activeRole.name}</span>
                    <span className="ems-star-twinkle text-[10px] leading-none shrink-0">✦</span>
                  </span>
                </div>
              ))}

            {/* Excel Filter Quick Badge */}
            {excelActiveCount > 0 && (
              <button
                type="button"
                onClick={() => navigate('/')}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold hover:bg-emerald-100 transition cursor-pointer"
                title="Đang bật bộ lọc chỉ lấy tên trong danh sách Excel"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Lọc Excel: {excelActiveCount} tên
              </button>
            )}

            {/* AI Status & Model Indicator */}
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                hasKey
                  ? 'bg-[#EEF4FF] border-[#C8DCFF] text-[#1D4ED8] hover:bg-[#E1ECFF]'
                  : 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
              }`}
            >
              <Cpu className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{hasKey ? model : 'Chưa gắn AI Key'}</span>
              <span
                className={`w-2 h-2 rounded-full ${
                  hasKey ? 'bg-emerald-500' : 'bg-amber-500 animate-pulse'
                }`}
              />
            </button>

            {/* VIP Key Effect Badge in Header (only shown when Admin assigned a custom effect) */}
            {userKeyLabel && userKeyEffect !== 'none' && (() => {
              const fxTheme = getKeyEffectTheme(userKeyEffect);
              return (
                <span
                  className={`hidden xl:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-extrabold ${fxTheme.badgeClass}`}
                  title={`Hiệu ứng VIP được cấp: ${fxTheme.label}`}
                >
                  <span>{fxTheme.iconEmoji}</span>
                  <span>{userKeyLabel}</span>
                </span>
              );
            })()}

            {/* Dark Mode Toggle */}
            <button
              type="button"
              onClick={toggleDarkMode}
              title={darkMode ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối (Ca đêm)'}
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-[#F4F7FC] border border-[#E2EAF5] text-[#475569] hover:border-[#2563EB] hover:text-[#1D4ED8] transition cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* User Inbox Bell Button */}
            <button
              type="button"
              onClick={() => {
                setInboxOpen(true);
                loadInbox(true);
              }}
              title="Hộp thư thông báo từ Admin"
              className={`relative inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                unreadCount > 0
                  ? 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100'
                  : 'bg-[#F4F7FC] border-[#E2EAF5] text-[#475569] hover:border-[#2563EB] hover:text-[#1D4ED8]'
              }`}
            >
              <Bell className={`w-4 h-4 ${unreadCount > 0 ? 'text-rose-600' : ''}`} />
              <span className="hidden md:inline">Hộp thư</span>
              {unreadCount > 0 && (
                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-extrabold flex items-center justify-center tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>

            {/* Compact Live Clock + Home Shortcut */}
            <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#F4F7FC] border border-[#E2EAF5]">
              <span className="text-xs font-extrabold text-[#0F1B33] tabular-nums">
                {clock || '19:15'}
              </span>
              <button
                type="button"
                onClick={() => navigate('/')}
                title="Về Trang chủ"
                className="w-6 h-6 rounded-lg bg-white border border-[#DCE6F5] hover:border-[#1D63ED] hover:text-[#1D63ED] flex items-center justify-center text-[#475569] transition cursor-pointer"
              >
                <Home className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </header>

        {/* Page Container */}
        <main className="flex-1 p-4 sm:p-6 lg:p-7 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2.5 px-4 py-3 rounded-2xl bg-[#0B1528] text-white text-sm font-semibold shadow-2xl border border-white/10">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      <ApiKeyModal />

      <UserInboxDrawer
        open={inboxOpen}
        onClose={() => setInboxOpen(false)}
        notifications={notifications}
        unreadCount={unreadCount}
        loading={loadingInbox}
        onRefresh={() => loadInbox(true)}
        onMarkRead={handleMarkNotificationRead}
        onMarkAllRead={handleMarkAllRead}
      />
    </div>
  );
}
