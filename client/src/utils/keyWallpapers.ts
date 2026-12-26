import type { KeyWallpaperId } from '../types/ems';

export interface KeyWallpaperTheme {
  id: KeyWallpaperId;
  label: string;
  shortLabel: string;
  subtitle: string;
  tag: string;
  accentHex: string;
  badgeClass: string;
  previewGradient: string;
}

export const KEY_WALLPAPER_THEMES: Record<KeyWallpaperId, KeyWallpaperTheme> = {
  none: {
    id: 'none',
    label: 'Mặc định (Không nền 3D)',
    shortLabel: 'Mặc định',
    subtitle: 'Giao diện tiêu chuẩn tinh gọn, không gắn hình nền 3D',
    tag: 'Tiêu chuẩn',
    accentHex: '#64748B',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
    previewGradient: 'from-slate-800 via-slate-900 to-slate-950',
  },
  'cyber-horizon': {
    id: 'cyber-horizon',
    label: 'Lưới Không Gian 3D (Cyber Horizon)',
    shortLabel: 'Cyber Horizon 3D',
    subtitle: 'Mặt phẳng lưới 3D chuyển động vô cực, vầng sáng chân trời & khối bát diện 3D lơ lửng',
    tag: 'Sci-Fi 3D',
    accentHex: '#38BDF8',
    badgeClass: 'bg-sky-500/15 text-sky-600 border-sky-300/70',
    previewGradient: 'from-[#030718] via-[#0B1D47] to-[#1E1B4B]',
  },
  'deep-galaxy': {
    id: 'deep-galaxy',
    label: 'Thiên Hà Tinh Vân 3D (Deep Galaxy)',
    shortLabel: 'Thiên Hà 3D',
    subtitle: 'Dải ngân hà xoắn ốc 3D xoay nghiêng đa tầng, mây tinh vân phát sáng & sao băng',
    tag: 'Vũ trụ 3D',
    accentHex: '#818CF8',
    badgeClass: 'bg-indigo-500/15 text-indigo-600 border-indigo-300/70',
    previewGradient: 'from-[#040312] via-[#171242] to-[#0B1E3D]',
  },
  'diamond-prism': {
    id: 'diamond-prism',
    label: 'Pha Lê Kim Cương 3D (Diamond Prism)',
    shortLabel: 'Kim Cương 3D',
    subtitle: 'Đa diện pha lê 3D dựng khối đổ bóng ánh sáng đa chiều & hiệu ứng khúc xạ sang trọng',
    tag: 'Luxury 3D',
    accentHex: '#22D3EE',
    badgeClass: 'bg-cyan-500/15 text-cyan-700 border-cyan-300/70',
    previewGradient: 'from-[#041426] via-[#0E3156] to-[#164E63]',
  },
  'quantum-ocean': {
    id: 'quantum-ocean',
    label: 'Sóng Hạt Lượng Tử 3D (Quantum Ocean)',
    shortLabel: 'Sóng Lượng Tử 3D',
    subtitle: 'Lưới sóng 3D uốn lượn mượt mà theo phối cảnh chiều sâu & hạt phát quang đại dương',
    tag: 'Fluid 3D',
    accentHex: '#0EA5E9',
    badgeClass: 'bg-blue-500/15 text-blue-700 border-blue-300/70',
    previewGradient: 'from-[#020B1C] via-[#07264D] to-[#0C4A6E]',
  },
  'sakura-moon': {
    id: 'sakura-moon',
    label: 'Trăng Anh Đào 3D (Sakura Moonlight)',
    shortLabel: 'Trăng Anh Đào 3D',
    subtitle: 'Ánh trăng huyền ảo, dãy núi chiều sâu parallax & cánh hoa anh đào xoay 3D bay lượn',
    tag: 'Nghệ thuật 3D',
    accentHex: '#F472B6',
    badgeClass: 'bg-pink-500/15 text-pink-700 border-pink-300/70',
    previewGradient: 'from-[#18081F] via-[#3A1142] to-[#1E1438]',
  },
  'royal-armillary': {
    id: 'royal-armillary',
    label: 'Vòng Hoàng Kim 3D (Royal Armillary)',
    shortLabel: 'Hoàng Kim 3D',
    subtitle: 'Vòng thiên cầu hoàng kim 3D xoay đa trục đẳng cấp VIP & bụi kim cương lấp lánh',
    tag: 'VIP Hoàng gia',
    accentHex: '#F59E0B',
    badgeClass: 'bg-amber-500/15 text-amber-700 border-amber-300/70',
    previewGradient: 'from-[#160F04] via-[#332208] to-[#1A1308]',
  },
  'arctic-aurora': {
    id: 'arctic-aurora',
    label: 'Cực Quang Bắc Cực 3D (Arctic Aurora)',
    shortLabel: 'Cực Quang 3D',
    subtitle: 'Dải rèm cực quang 3D xanh ngọc – tím chuyển động bồng bềnh & tinh thể băng chiều sâu',
    tag: 'Thiên nhiên 3D',
    accentHex: '#10B981',
    badgeClass: 'bg-emerald-500/15 text-emerald-700 border-emerald-300/70',
    previewGradient: 'from-[#02121A] via-[#06363A] to-[#1A1440]',
  },
  'crimson-helix': {
    id: 'crimson-helix',
    label: 'Chuỗi DNA Y Tế 3D (EMS Crimson Helix)',
    shortLabel: 'DNA Y Tế 3D',
    subtitle: 'Chuỗi xoắn kép DNA 3D phát sáng ruby – xanh ngọc đặc trưng ngành EMS cao cấp',
    tag: 'EMS Độc quyền',
    accentHex: '#FB7185',
    badgeClass: 'bg-rose-500/15 text-rose-700 border-rose-300/70',
    previewGradient: 'from-[#170614] via-[#3B0D24] to-[#0D1E3B]',
  },
};

export const KEY_WALLPAPER_LIST: KeyWallpaperTheme[] = Object.values(KEY_WALLPAPER_THEMES);

export function getKeyWallpaperTheme(wallpaper?: string): KeyWallpaperTheme {
  const key = (wallpaper || 'none') as KeyWallpaperId;
  return KEY_WALLPAPER_THEMES[key] || KEY_WALLPAPER_THEMES.none;
}
