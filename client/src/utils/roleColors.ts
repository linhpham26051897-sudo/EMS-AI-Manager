import type { WorkspaceRoleColor } from '../types/ems';

export interface RoleColorTheme {
  id: WorkspaceRoleColor;
  label: string;
  dot: string;
  badge: string;
  darkBadge: string;
  swatch: string;
  border: string;
  // Sparkling 3D frame color tokens
  c1: string;
  c2: string;
  c3: string;
  glowRgb: string;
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
    c1: '#38bdf8',
    c2: '#2563eb',
    c3: '#818cf8',
    glowRgb: '59, 130, 246',
  },
  emerald: {
    id: 'emerald',
    label: 'Xanh lá',
    dot: 'bg-emerald-500',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    darkBadge: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/30',
    swatch: 'bg-emerald-500',
    border: 'border-emerald-200',
    c1: '#6ee7b7',
    c2: '#10b981',
    c3: '#2dd4bf',
    glowRgb: '16, 185, 129',
  },
  violet: {
    id: 'violet',
    label: 'Tím',
    dot: 'bg-violet-500',
    badge: 'bg-violet-50 text-violet-700 border-violet-200',
    darkBadge: 'bg-violet-500/20 text-violet-200 border-violet-400/30',
    swatch: 'bg-violet-500',
    border: 'border-violet-200',
    c1: '#e879f9',
    c2: '#8b5cf6',
    c3: '#6366f1',
    glowRgb: '139, 92, 246',
  },
  amber: {
    id: 'amber',
    label: 'Vàng cam',
    dot: 'bg-amber-500',
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
    darkBadge: 'bg-amber-500/20 text-amber-200 border-amber-400/30',
    swatch: 'bg-amber-500',
    border: 'border-amber-200',
    c1: '#fde047',
    c2: '#f59e0b',
    c3: '#fb923c',
    glowRgb: '245, 158, 11',
  },
  rose: {
    id: 'rose',
    label: 'Hồng đỏ',
    dot: 'bg-rose-500',
    badge: 'bg-rose-50 text-rose-700 border-rose-200',
    darkBadge: 'bg-rose-500/20 text-rose-200 border-rose-400/30',
    swatch: 'bg-rose-500',
    border: 'border-rose-200',
    c1: '#fda4af',
    c2: '#f43f5e',
    c3: '#ec4899',
    glowRgb: '244, 63, 94',
  },
  cyan: {
    id: 'cyan',
    label: 'Xanh ngọc',
    dot: 'bg-cyan-500',
    badge: 'bg-cyan-50 text-cyan-800 border-cyan-200',
    darkBadge: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/30',
    swatch: 'bg-cyan-500',
    border: 'border-cyan-200',
    c1: '#67e8f9',
    c2: '#06b6d4',
    c3: '#38bdf8',
    glowRgb: '6, 182, 212',
  },
};

export const ROLE_COLOR_LIST: RoleColorTheme[] = Object.values(ROLE_COLOR_THEMES);

export function getRoleTheme(color?: string): RoleColorTheme {
  const key = (color || 'blue') as WorkspaceRoleColor;
  return ROLE_COLOR_THEMES[key] || ROLE_COLOR_THEMES.blue;
}

export function getRoleSparkleStyle(color?: string): Record<string, string> {
  const theme = getRoleTheme(color);
  return {
    '--role-c1': theme.c1,
    '--role-c2': theme.c2,
    '--role-c3': theme.c3,
    '--role-glow': theme.glowRgb,
  };
}
