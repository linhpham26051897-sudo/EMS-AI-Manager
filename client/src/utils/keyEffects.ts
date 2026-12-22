import type { KeyVisualEffect } from '../types/ems';

export interface KeyEffectTheme {
  id: KeyVisualEffect;
  label: string;
  shortLabel: string;
  description: string;
  badgeClass: string;
  darkBadgeClass: string;
  topBarClass: string;
  iconEmoji: string;
}

export const KEY_EFFECT_THEMES: Record<KeyVisualEffect, KeyEffectTheme> = {
  none: {
    id: 'none',
    label: 'Mặc định (Không hiệu ứng)',
    shortLabel: 'Mặc định',
    description: 'Giao diện tiêu chuẩn sạch sẽ (vẫn giữ khung Role lấp lánh)',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
    darkBadgeClass: 'bg-white/[0.06] text-sky-300 border-white/10',
    topBarClass: '',
    iconEmoji: '•',
  },
  aurora: {
    id: 'aurora',
    label: 'Cực quang 3D (Aurora Prism)',
    shortLabel: 'Cực quang 3D',
    description: 'Dải cực quang 3D chuyển động & pha lê lăng kính xoay theo chiều sâu',
    badgeClass: 'ems-fx-badge-aurora ems-3d-badge text-white border-cyan-300/70 shadow-md shadow-cyan-500/35',
    darkBadgeClass: 'ems-fx-badge-aurora ems-3d-badge text-white border-cyan-300/60 shadow-lg shadow-cyan-500/30',
    topBarClass: 'ems-fx-topbar-aurora',
    iconEmoji: '✦',
  },
  gold: {
    id: 'gold',
    label: 'Hoàng kim VIP 3D (Royal Diamond)',
    shortLabel: 'Hoàng kim 3D',
    description: 'Kim cương vàng 3D xoay đa diện phản chiếu ánh sáng & bụi vàng bokeh',
    badgeClass: 'ems-fx-badge-gold ems-3d-badge text-amber-950 border-amber-300 shadow-md shadow-amber-400/45',
    darkBadgeClass: 'ems-fx-badge-gold ems-3d-badge text-amber-950 border-amber-300 shadow-lg shadow-amber-400/40',
    topBarClass: 'ems-fx-topbar-gold',
    iconEmoji: '★',
  },
  sakura: {
    id: 'sakura',
    label: 'Hoa anh đào 3D (Sakura Drift)',
    shortLabel: 'Anh đào 3D',
    description: 'Cánh hoa anh đào 3D xoay lượn trong không gian theo chiều sâu & ánh hồng',
    badgeClass: 'ems-fx-badge-sakura ems-3d-badge text-rose-950 border-pink-300 shadow-md shadow-pink-400/35',
    darkBadgeClass: 'ems-fx-badge-sakura ems-3d-badge text-rose-950 border-pink-300/80 shadow-lg shadow-pink-400/35',
    topBarClass: 'ems-fx-topbar-sakura',
    iconEmoji: '✿',
  },
  neon: {
    id: 'neon',
    label: 'Cyber Neon 3D (Holo Matrix)',
    shortLabel: 'Cyber 3D',
    description: 'Khối lập phương & lục giác dây Neon 3D xoay đa chiều phát sáng hologram',
    badgeClass: 'ems-fx-badge-neon ems-3d-badge text-white border-fuchsia-400/80 shadow-md shadow-fuchsia-500/40',
    darkBadgeClass: 'ems-fx-badge-neon ems-3d-badge text-white border-fuchsia-400/75 shadow-lg shadow-fuchsia-500/40',
    topBarClass: 'ems-fx-topbar-neon',
    iconEmoji: '⚡',
  },
  snow: {
    id: 'snow',
    label: 'Tuyết Pha Lê 3D (Winter Crystal)',
    shortLabel: 'Tuyết 3D',
    description: 'Tinh thể tuyết 6 cánh 3D xoay chiều sâu kết hợp hiệu ứng bokeh băng giá',
    badgeClass: 'ems-fx-badge-snow ems-3d-badge text-sky-950 border-sky-300 shadow-md shadow-sky-400/35',
    darkBadgeClass: 'ems-fx-badge-snow ems-3d-badge text-sky-950 border-sky-200 shadow-lg shadow-sky-400/35',
    topBarClass: 'ems-fx-topbar-snow',
    iconEmoji: '❄',
  },
  flame: {
    id: 'flame',
    label: 'Hỏa Diễm 3D (Phoenix Ember)',
    shortLabel: 'Hỏa diễm 3D',
    description: 'Tinh thể lửa & tàn tro 3D bay xoáy từ dưới lên phát hào quang rực cháy',
    badgeClass: 'ems-fx-badge-flame ems-3d-badge text-white border-orange-400/80 shadow-md shadow-orange-500/40',
    darkBadgeClass: 'ems-fx-badge-flame ems-3d-badge text-white border-orange-400/75 shadow-lg shadow-orange-500/40',
    topBarClass: 'ems-fx-topbar-flame',
    iconEmoji: '🔥',
  },
};

export const KEY_EFFECT_LIST: KeyEffectTheme[] = Object.values(KEY_EFFECT_THEMES);

export function getKeyEffectTheme(effect?: string): KeyEffectTheme {
  const key = (effect || 'none') as KeyVisualEffect;
  return KEY_EFFECT_THEMES[key] || KEY_EFFECT_THEMES.none;
}
