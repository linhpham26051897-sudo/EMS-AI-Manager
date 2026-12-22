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
    description: 'Giao diện tiêu chuẩn sạch sẽ',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
    darkBadgeClass: 'bg-white/[0.06] text-sky-300 border-white/10',
    topBarClass: '',
    iconEmoji: '•',
  },
  aurora: {
    id: 'aurora',
    label: 'Cực quang (Aurora)',
    shortLabel: 'Cực quang',
    description: 'Dải sáng cực quang xanh ngọc – tím chuyển động mượt',
    badgeClass: 'ems-fx-badge-aurora text-white border-cyan-300/60 shadow-sm shadow-cyan-500/30',
    darkBadgeClass: 'ems-fx-badge-aurora text-white border-cyan-300/50 shadow-md shadow-cyan-500/25',
    topBarClass: 'ems-fx-topbar-aurora',
    iconEmoji: '✦',
  },
  gold: {
    id: 'gold',
    label: 'Hoàng kim VIP (Royal Gold)',
    shortLabel: 'Hoàng kim VIP',
    description: 'Ánh kim lấp lánh sang trọng kèm bụi sao vàng nhẹ',
    badgeClass: 'ems-fx-badge-gold text-amber-950 border-amber-400 shadow-sm shadow-amber-400/40',
    darkBadgeClass: 'ems-fx-badge-gold text-amber-950 border-amber-300 shadow-md shadow-amber-400/35',
    topBarClass: 'ems-fx-topbar-gold',
    iconEmoji: '★',
  },
  sakura: {
    id: 'sakura',
    label: 'Hoa anh đào (Sakura)',
    shortLabel: 'Anh đào',
    description: 'Cánh hoa anh đào rơi nhẹ nhàng & ánh hồng thanh lịch',
    badgeClass: 'ems-fx-badge-sakura text-rose-900 border-pink-300 shadow-sm shadow-pink-400/30',
    darkBadgeClass: 'ems-fx-badge-sakura text-rose-950 border-pink-300/80 shadow-md shadow-pink-400/30',
    topBarClass: 'ems-fx-topbar-sakura',
    iconEmoji: '✿',
  },
  neon: {
    id: 'neon',
    label: 'Cyber Neon',
    shortLabel: 'Cyber Neon',
    description: 'Viền phát sáng Neon điện tử tím – xanh cực nổi bật',
    badgeClass: 'ems-fx-badge-neon text-white border-fuchsia-400/70 shadow-sm shadow-fuchsia-500/35',
    darkBadgeClass: 'ems-fx-badge-neon text-white border-fuchsia-400/70 shadow-md shadow-fuchsia-500/35',
    topBarClass: 'ems-fx-topbar-neon',
    iconEmoji: '⚡',
  },
  snow: {
    id: 'snow',
    label: 'Tuyết rơi (Winter Frost)',
    shortLabel: 'Tuyết rơi',
    description: 'Bông tuyết rơi êm dịu & hiệu ứng băng giá tinh tế',
    badgeClass: 'ems-fx-badge-snow text-sky-950 border-sky-300 shadow-sm shadow-sky-400/30',
    darkBadgeClass: 'ems-fx-badge-snow text-sky-950 border-sky-200 shadow-md shadow-sky-400/30',
    topBarClass: 'ems-fx-topbar-snow',
    iconEmoji: '❄',
  },
  flame: {
    id: 'flame',
    label: 'Hỏa diễm (Ember Flame)',
    shortLabel: 'Hỏa diễm',
    description: 'Hào quang đỏ cam rực cháy kèm tia lửa bay nhẹ',
    badgeClass: 'ems-fx-badge-flame text-white border-orange-400/70 shadow-sm shadow-orange-500/35',
    darkBadgeClass: 'ems-fx-badge-flame text-white border-orange-400/70 shadow-md shadow-orange-500/35',
    topBarClass: 'ems-fx-topbar-flame',
    iconEmoji: '🔥',
  },
};

export const KEY_EFFECT_LIST: KeyEffectTheme[] = Object.values(KEY_EFFECT_THEMES);

export function getKeyEffectTheme(effect?: string): KeyEffectTheme {
  const key = (effect || 'none') as KeyVisualEffect;
  return KEY_EFFECT_THEMES[key] || KEY_EFFECT_THEMES.none;
}
