import type { WorkspaceRoleColor } from '../types/ems';

export interface RoleColorTheme {
  id: WorkspaceRoleColor;
  label: string;
  dot: string;
  badge: string;
  darkBadge: string;
  swatch: string;
  border: string;
}

export const ROLE_COLOR_THEMES: Record<WorkspaceRoleColor, RoleColorTheme> = {
  blue: {
    id: 'blue',
    label: 'Xanh dương',
    dot: 'bg-blue-500',
    badge: 'bg-blue-50 text-blue-700 border-blue-200',
    darkBadge: 'bg-blue-500/20 text-blue-200 border-blue-400/30',
    swatch: 'bg-blue-500',
    border: 'border-blue-200',
  },
  emerald: {
    id: 'emerald',
    label: 'Xanh lá',
    dot: 'bg-emerald-500',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    darkBadge: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/30',
    swatch: 'bg-emerald-500',
    border: 'border-emerald-200',
  },
  violet: {
    id: 'violet',
    label: 'Tím',
    dot: 'bg-violet-500',
    badge: 'bg-violet-50 text-violet-700 border-violet-200',
    darkBadge: 'bg-violet-500/20 text-violet-200 border-violet-400/30',
    swatch: 'bg-violet-500',
    border: 'border-violet-200',
  },
  amber: {
    id: 'amber',
    label: 'Vàng cam',
    dot: 'bg-amber-500',
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
    darkBadge: 'bg-amber-500/20 text-amber-200 border-amber-400/30',
    swatch: 'bg-amber-500',
    border: 'border-amber-200',
  },
  rose: {
    id: 'rose',
    label: 'Hồng đỏ',
    dot: 'bg-rose-500',
    badge: 'bg-rose-50 text-rose-700 border-rose-200',
    darkBadge: 'bg-rose-500/20 text-rose-200 border-rose-400/30',
    swatch: 'bg-rose-500',
    border: 'border-rose-200',
  },
  cyan: {
    id: 'cyan',
    label: 'Xanh ngọc',
    dot: 'bg-cyan-500',
    badge: 'bg-cyan-50 text-cyan-800 border-cyan-200',
    darkBadge: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/30',
    swatch: 'bg-cyan-500',
    border: 'border-cyan-200',
  },
};

export const ROLE_COLOR_LIST: RoleColorTheme[] = Object.values(ROLE_COLOR_THEMES);

export function getRoleTheme(color?: string): RoleColorTheme {
  const key = (color || 'blue') as WorkspaceRoleColor;
  return ROLE_COLOR_THEMES[key] || ROLE_COLOR_THEMES.blue;
}
