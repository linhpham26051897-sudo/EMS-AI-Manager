import {
  Bell,
  X,
  CheckCheck,
  RefreshCw,
  AlertTriangle,
  Megaphone,
  Clock,
  Inbox,
} from 'lucide-react';
import type { UserNotificationItem } from '../types/ems';

interface UserInboxDrawerProps {
  open: boolean;
  onClose: () => void;
  notifications: UserNotificationItem[];
  unreadCount: number;
  loading: boolean;
  onRefresh: () => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
}

function formatDateTimeVn(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function formatRelative(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'Vừa xong';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} phút trước`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} giờ trước`;
  const days = Math.floor(hours / 24);
  return `${days} ngày trước`;
}

export function UserInboxDrawer({
  open,
  onClose,
  notifications,
  unreadCount,
  loading,
  onRefresh,
  onMarkRead,
  onMarkAllRead,
}: UserInboxDrawerProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
        onClick={onClose}
      />

      {/* Drawer Panel */}
      <div className="relative z-10 w-full max-w-md bg-white h-full shadow-2xl border-l border-[#DCE6F5] flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-[#0B1528] via-[#132544] to-[#1D4ED8] text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center text-sky-300 relative">
              <Bell className="w-5 h-5" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold flex items-center justify-center">
                  {unreadCount}
                </span>
              )}
            </div>
            <div>
              <h2 className="text-base font-extrabold leading-tight">Hộp thư thông báo</h2>
              <p className="text-xs text-slate-300 mt-0.5">
                {unreadCount > 0
                  ? `Bạn có ${unreadCount} thông báo chưa đọc từ Admin`
                  : 'Tất cả thông báo từ Quản trị viên'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition cursor-pointer"
            aria-label="Đóng hộp thư"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Action Toolbar */}
        <div className="px-5 py-2.5 bg-[#F8FBFF] border-b border-[#EAF0FA] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#475569] hover:text-[#1D4ED8] transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Làm mới
          </button>

          {unreadCount > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#EEF4FF] hover:bg-[#DCE9FF] text-[#1D4ED8] text-xs font-bold transition cursor-pointer"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Đánh dấu đã đọc tất cả
            </button>
          )}
        </div>

        {/* Notifications List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F4F7FC]">
          {notifications.length === 0 ? (
            <div className="rounded-2xl bg-white border border-[#DCE6F5] p-10 text-center space-y-2.5 mt-4">
              <div className="w-12 h-12 rounded-2xl bg-[#EEF4FF] text-[#2563EB] flex items-center justify-center mx-auto">
                <Inbox className="w-6 h-6" />
              </div>
              <p className="text-sm font-extrabold text-[#0F1B33]">Hộp thư đang trống</p>
              <p className="text-xs text-[#64748B]">
                Khi Quản trị viên gửi thông báo mới, tin nhắn sẽ xuất hiện ngay tại đây.
              </p>
            </div>
          ) : (
            notifications.map((n) => {
              const isUrgent = n.priority === 'urgent';
              const isImportant = n.priority === 'important';
              return (
                <article
                  key={n.id}
                  onClick={() => {
                    if (!n.isRead) onMarkRead(n.id);
                  }}
                  className={`rounded-2xl border p-4 transition space-y-2 ${
                    !n.isRead ? 'cursor-pointer shadow-sm' : 'opacity-90'
                  } ${
                    isUrgent
                      ? !n.isRead
                        ? 'bg-rose-50 border-rose-300'
                        : 'bg-white border-rose-200/80'
                      : isImportant
                        ? !n.isRead
                          ? 'bg-amber-50 border-amber-300'
                          : 'bg-white border-amber-200/80'
                        : !n.isRead
                          ? 'bg-[#EEF4FF]/90 border-[#93C5FD]'
                          : 'bg-white border-[#DCE6F5]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {!n.isRead && (
                        <span
                          className="w-2 h-2 rounded-full bg-[#2563EB] shrink-0"
                          title="Chưa đọc"
                        />
                      )}
                      {isUrgent ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold uppercase">
                          <AlertTriangle className="w-3 h-3" /> Khẩn cấp
                        </span>
                      ) : isImportant ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-extrabold uppercase">
                          <Megaphone className="w-3 h-3" /> Quan trọng
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#2563EB] text-white text-[10px] font-extrabold uppercase">
                          Thông báo
                        </span>
                      )}
                      {n.targetType === 'keys' && (
                        <span className="px-2 py-0.5 rounded-full bg-violet-100 text-violet-700 text-[10px] font-bold">
                          Gửi riêng
                        </span>
                      )}
                    </div>

                    <span className="text-[11px] font-semibold text-[#64748B] shrink-0">
                      {formatRelative(n.createdAt)}
                    </span>
                  </div>

                  <h3 className="text-sm font-extrabold text-[#0F1B33] leading-snug">
                    {n.title}
                  </h3>

                  <p className="text-xs sm:text-[13px] text-[#334155] leading-relaxed whitespace-pre-line">
                    {n.message}
                  </p>

                  <div className="pt-2 border-t border-black/5 flex items-center justify-between text-[11px] text-[#64748B]">
                    <span className="font-semibold text-[#475569]">Từ: {n.senderLabel}</span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Clock className="w-3 h-3" />
                      {formatDateTimeVn(n.createdAt)}
                    </span>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
