import { useEffect, useRef } from 'react';
import type { KeyWallpaperId } from '../types/ems';

interface KeyWallpaperLayerProps {
  wallpaper: KeyWallpaperId;
  /** When true, renders neatly inside a preview card instead of fixed fullscreen */
  contained?: boolean;
  /** Override dark palette (useful for rich dark studio cards in /admin) */
  forceDark?: boolean;
  className?: string;
}

type Vec3 = { x: number; y: number; z: number };

function rotX(v: Vec3, a: number): Vec3 {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: v.x, y: v.y * c - v.z * s, z: v.y * s + v.z * c };
}

function rotY(v: Vec3, a: number): Vec3 {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: v.x * c + v.z * s, y: v.y, z: -v.x * s + v.z * c };
}

function rotZ(v: Vec3, a: number): Vec3 {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c, z: v.z };
}

// Regular Icosahedron geometry for true 3D lit faceted Diamond Prism crystals
const PHI = (1 + Math.sqrt(5)) / 2;
const ICO_VERTS: Vec3[] = [
  { x: -1, y: PHI, z: 0 }, { x: 1, y: PHI, z: 0 }, { x: -1, y: -PHI, z: 0 }, { x: 1, y: -PHI, z: 0 },
  { x: 0, y: -1, z: PHI }, { x: 0, y: 1, z: PHI }, { x: 0, y: -1, z: -PHI }, { x: 0, y: 1, z: -PHI },
  { x: PHI, y: 0, z: -1 }, { x: PHI, y: 0, z: 1 }, { x: -PHI, y: 0, z: -1 }, { x: -PHI, y: 0, z: 1 },
].map((v) => {
  const len = Math.hypot(v.x, v.y, v.z);
  return { x: v.x / len, y: v.y / len, z: v.z / len };
});

const ICO_FACES: [number, number, number][] = [
  [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
  [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
  [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
  [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
];

const OCTA_VERTS: Vec3[] = [
  { x: 0, y: -1.35, z: 0 },
  { x: 1, y: 0, z: 0 },
  { x: 0, y: 0, z: 1 },
  { x: -1, y: 0, z: 0 },
  { x: 0, y: 0, z: -1 },
  { x: 0, y: 1.35, z: 0 },
];
const OCTA_EDGES: [number, number][] = [
  [0, 1], [0, 2], [0, 3], [0, 4],
  [5, 1], [5, 2], [5, 3], [5, 4],
  [1, 2], [2, 3], [3, 4], [4, 1],
];

/**
 * High-craft GPU-smooth 3D Perspective Canvas Wallpaper Engine.
 * Supports 8 distinct 3D scenes with mouse parallax, Retina DPR, and adaptive Light/Dark grading.
 */
export function KeyWallpaperLayer({
  wallpaper,
  contained = false,
  forceDark = false,
  className = '',
}: KeyWallpaperLayerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!wallpaper || wallpaper === 'none') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let width = 800;
    let height = 500;
    let mx = 0;
    let my = 0;
    let tx = 0;
    let ty = 0;
    let t = Math.random() * 12;

    const getSize = () => {
      if (contained && canvas.parentElement) {
        const rect = canvas.parentElement.getBoundingClientRect();
        return {
          w: Math.max(160, Math.round(rect.width)),
          h: Math.max(100, Math.round(rect.height)),
        };
      }
      return { w: window.innerWidth, h: window.innerHeight };
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, contained ? 1.5 : 1.75);
      const sz = getSize();
      width = sz.w;
      height = sz.h;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const onMouseMove = (e: MouseEvent) => {
      if (contained) return;
      tx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      ty = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
    };

    window.addEventListener('resize', resize);
    if (!contained) {
      window.addEventListener('mousemove', onMouseMove, { passive: true });
    }
    let ro: ResizeObserver | null = null;
    if (contained && canvas.parentElement && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(resize);
      ro.observe(canvas.parentElement);
    }

    const density = contained ? 0.52 : 1;

    // Seeded scene state per wallpaper
    const stars = Array.from({ length: Math.round(140 * density) }, () => ({
      x: (Math.random() - 0.5) * 2,
      y: (Math.random() - 0.5) * 2,
      z: 0.1 + Math.random() * 1.4,
      r: 0.7 + Math.random() * 1.6,
      phase: Math.random() * Math.PI * 2,
      hue: Math.random() > 0.5 ? 205 : Math.random() > 0.5 ? 255 : 42,
    }));

    // 1. Cyber Horizon floating 3D octahedrons
    const cyberSolids = Array.from({ length: Math.round(9 * density) + 3 }, (_, i) => ({
      x: (Math.random() - 0.5) * 1.55,
      y: -0.35 + (Math.random() - 0.5) * 0.45,
      z: 0.4 + Math.random() * 1.4,
      size: 0.045 + Math.random() * 0.055,
      rx: Math.random() * Math.PI * 2,
      ry: Math.random() * Math.PI * 2,
      vrx: (Math.random() - 0.5) * 0.012,
      vry: 0.008 + Math.random() * 0.012,
      bob: Math.random() * Math.PI * 2,
      accent: i % 2 === 0,
    }));

    // 2. Deep Galaxy 3D spiral arm particles
    const galaxyStars = Array.from({ length: Math.round(360 * density) }, (_, i) => {
      const arm = i % 3;
      const dist = Math.pow(Math.random(), 0.72) * 0.92;
      const baseAngle = (arm * Math.PI * 2) / 3 + dist * 4.4 + (Math.random() - 0.5) * (0.45 + dist * 0.4);
      const ySpread = (Math.random() - 0.5) * 0.12 * (1 - dist * 0.65);
      return {
        dist,
        angle: baseAngle,
        y: ySpread,
        size: 0.8 + Math.random() * 2.1 * (1 - dist * 0.35),
        colorIdx: i % 4,
        twinkle: Math.random() * Math.PI * 2,
      };
    });

    // 3. Diamond Prism 3D faceted icosahedrons
    const prisms = Array.from({ length: Math.round(9 * density) + 3 }, (_, i) => ({
      x: ((i % 4) - 1.5) * 0.44 + (Math.random() - 0.5) * 0.16,
      y: (Math.floor(i / 4) - 0.8) * 0.48 + (Math.random() - 0.5) * 0.2,
      z: 0.55 + Math.random() * 1.1,
      radius: 0.065 + Math.random() * 0.065,
      rx: Math.random() * Math.PI * 2,
      ry: Math.random() * Math.PI * 2,
      rz: Math.random() * Math.PI * 2,
      vrx: (Math.random() - 0.5) * 0.007,
      vry: 0.006 + Math.random() * 0.007,
      vrz: (Math.random() - 0.5) * 0.005,
      bobPhase: Math.random() * Math.PI * 2,
      hue: [195, 215, 255, 175][i % 4],
    }));

    // 4. Sakura 3D tumbling petals
    const petals = Array.from({ length: Math.round(68 * density) }, () => ({
      x: Math.random() * 1.3 - 0.15,
      y: Math.random() * 1.2 - 0.1,
      z: 0.2 + Math.random() * 1.3,
      vx: -0.0007 - Math.random() * 0.0009,
      vy: 0.0009 + Math.random() * 0.0012,
      rx: Math.random() * Math.PI * 2,
      ry: Math.random() * Math.PI * 2,
      rz: Math.random() * Math.PI * 2,
      vrx: 0.015 + Math.random() * 0.02,
      vry: 0.012 + Math.random() * 0.018,
      size: 6 + Math.random() * 9,
      shade: Math.random(),
    }));

    // 5. Royal Armillary diamond dust
    const goldDust = Array.from({ length: Math.round(95 * density) }, () => ({
      angle: Math.random() * Math.PI * 2,
      radius: 0.18 + Math.random() * 0.72,
      y: (Math.random() - 0.5) * 0.9,
      speed: 0.002 + Math.random() * 0.005,
      size: 1.2 + Math.random() * 2.6,
      phase: Math.random() * Math.PI * 2,
    }));

    // 6. Crystal Hearts 3D: sculpted 3D parametric heart shell + floating mini 3D hearts
    const heartShellPts = Array.from({ length: Math.round(280 * density) }, (_, i) => {
      const u = (i / Math.max(1, Math.round(280 * density))) * Math.PI * 2 + Math.random() * 0.18;
      const layer = (Math.random() - 0.5) * 2; // -1..1 thickness
      const radialScale = Math.sqrt(Math.max(0.08, 1 - layer * layer * 0.78));
      const hx = (16 * Math.pow(Math.sin(u), 3)) / 18;
      const hy = -(13 * Math.cos(u) - 5 * Math.cos(2 * u) - 2 * Math.cos(3 * u) - Math.cos(4 * u)) / 18;
      const hz = layer * 0.36 * (0.45 + 0.55 * Math.abs(Math.sin(u)));
      return {
        x: hx * radialScale,
        y: hy * radialScale,
        z: hz,
        size: 1.2 + Math.random() * 2.1,
        hue: Math.random() > 0.25 ? 342 + Math.random() * 20 : 35 + Math.random() * 14,
        twinkle: Math.random() * Math.PI * 2,
      };
    });
    const floatingHearts = Array.from({ length: Math.round(26 * density) + 6 }, () => ({
      x: Math.random() * 1.2 - 0.1,
      y: Math.random() * 1.2,
      z: 0.25 + Math.random() * 1.35,
      vy: 0.0008 + Math.random() * 0.0014,
      sway: Math.random() * Math.PI * 2,
      size: 6 + Math.random() * 12,
      spin: Math.random() * Math.PI * 2,
      vspin: (Math.random() - 0.5) * 0.02,
      hue: Math.random() > 0.3 ? 340 + Math.random() * 22 : 315 + Math.random() * 18,
    }));

    // 7. Black Hole (Interstellar Gargantua) accretion disk plasma
    const diskParticles = Array.from({ length: Math.round(320 * density) }, () => {
      const r = 0.22 + Math.pow(Math.random(), 1.35) * 0.68;
      return {
        r,
        angle: Math.random() * Math.PI * 2,
        speed: 0.018 / Math.pow(r, 1.15),
        yOff: (Math.random() - 0.5) * 0.032,
        size: 0.9 + Math.random() * 2.1,
        temp: 1 - (r - 0.22) / 0.68, // hotter near event horizon!
      };
    });

    // 8. Luminous 3D Butterflies
    const butterflies = Array.from({ length: Math.round(12 * density) + 4 }, (_, i) => ({
      x: (Math.random() - 0.5) * 1.4,
      y: (Math.random() - 0.5) * 0.95,
      z: 0.3 + Math.random() * 1.2,
      vx: (Math.random() - 0.5) * 0.004,
      vy: (Math.random() - 0.5) * 0.003,
      vz: (Math.random() - 0.5) * 0.003,
      flapPhase: Math.random() * Math.PI * 2,
      flapSpeed: 0.14 + Math.random() * 0.08,
      size: 13 + Math.random() * 14,
      hue: [285, 195, 325, 250, 175][i % 5],
    }));

    // 9. Cyber Matrix 3D Rain Streams
    const matrixCols = Math.round(42 * density) + 14;
    const matrixGlyphs = '01EMS+アイウエオカキクケコ789XYZ';
    const matrixStreams = Array.from({ length: matrixCols }, (_, i) => {
      const depth = 0.25 + Math.random() * 1.45; // smaller = closer & brighter
      return {
        xFrac: (i + Math.random() * 0.5) / matrixCols,
        y: Math.random() * 1.4 - 0.4,
        depth,
        speed: (0.0032 + Math.random() * 0.0048) / depth,
        len: 8 + Math.floor(Math.random() * 11),
        seed: Math.floor(Math.random() * 9999),
      };
    });

    // 10. Phoenix Flame 3D rising embers
    const embers = Array.from({ length: Math.round(80 * density) }, () => ({
      x: (Math.random() - 0.5) * 1.4,
      y: Math.random() * 1.2 - 0.1,
      z: 0.25 + Math.random() * 1.3,
      vy: 0.002 + Math.random() * 0.004,
      sway: Math.random() * Math.PI * 2,
      size: 1.4 + Math.random() * 2.8,
      hue: 12 + Math.random() * 34,
    }));

    // 11. Bioluminescent 3D Deep-Sea Jellyfish
    const jellies = Array.from({ length: Math.round(6 * density) + 3 }, (_, i) => ({
      x: ((i % 4) - 1.5) * 0.42 + (Math.random() - 0.5) * 0.15,
      y: Math.random() * 1.2 - 0.1,
      z: 0.35 + Math.random() * 1.15,
      phase: Math.random() * Math.PI * 2,
      radius: 22 + Math.random() * 20,
      hue: [185, 295, 205, 330, 165][i % 5],
      speed: 0.0007 + Math.random() * 0.0009,
    }));

    // 6. Shooting star state
    let meteor = { active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, cooldown: 90 };

    const isDarkActive = () =>
      forceDark || document.documentElement.classList.contains('dark');

    const render = () => {
      if (document.hidden) {
        animId = requestAnimationFrame(render);
        return;
      }

      t += 0.012;
      mx += (tx - mx) * 0.045;
      my += (ty - my) * 0.045;
      const dark = isDarkActive();
      const cx = width * 0.5;
      const cy = height * 0.5;
      const minDim = Math.min(width, height);

      // ================= 1. CYBER HORIZON 3D =================
      if (wallpaper === 'cyber-horizon') {
        const bg = ctx.createLinearGradient(0, 0, 0, height);
        if (dark) {
          bg.addColorStop(0, '#030616');
          bg.addColorStop(0.52, '#0A1638');
          bg.addColorStop(1, '#130E32');
        } else {
          bg.addColorStop(0, '#EBF3FF');
          bg.addColorStop(0.55, '#DCE9FF');
          bg.addColorStop(1, '#E5E0FF');
        }
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, width, height);

        const horizonY = height * (0.56 - my * 0.04);
        const vanishX = cx - mx * width * 0.09;

        // Volumetric horizon sun / core glow
        const glow = ctx.createRadialGradient(vanishX, horizonY, 4, vanishX, horizonY, minDim * 0.52);
        if (dark) {
          glow.addColorStop(0, 'rgba(56, 189, 248, 0.55)');
          glow.addColorStop(0.35, 'rgba(99, 102, 241, 0.25)');
          glow.addColorStop(1, 'rgba(15, 23, 42, 0)');
        } else {
          glow.addColorStop(0, 'rgba(37, 99, 235, 0.28)');
          glow.addColorStop(0.4, 'rgba(99, 102, 241, 0.12)');
          glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
        }
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, width, height);

        // True 3D perspective moving ground grid
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, horizonY, width, height - horizonY);
        ctx.clip();

        const gridColor = dark ? 'rgba(56, 189, 248,' : 'rgba(37, 99, 235,';
        const lineCountZ = 16;
        const scrollZ = (t * 0.85) % 1;
        for (let i = 0; i < lineCountZ; i++) {
          const depth = (i + (1 - scrollZ)) / lineCountZ; // 0..1 (far -> near)
          const p = Math.pow(depth, 2.25);
          const y = horizonY + p * (height - horizonY + 40);
          const alpha = (dark ? 0.55 : 0.34) * Math.min(1, depth * 1.4);
          ctx.strokeStyle = `${gridColor} ${alpha.toFixed(3)})`;
          ctx.lineWidth = 0.8 + p * 1.1;
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(width, y);
          ctx.stroke();
        }

        const lineCountX = 18;
        for (let i = -lineCountX; i <= lineCountX; i++) {
          const spread = (i / lineCountX) * width * 2.1;
          const alpha = (dark ? 0.38 : 0.22) * (1 - Math.abs(i) / (lineCountX + 3));
          ctx.strokeStyle = `${gridColor} ${Math.max(0.04, alpha).toFixed(3)})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(vanishX, horizonY);
          ctx.lineTo(vanishX + spread, height + 20);
          ctx.stroke();
        }
        ctx.restore();

        // Crisp glowing horizon seam
        const seam = ctx.createLinearGradient(0, 0, width, 0);
        seam.addColorStop(0, 'rgba(56,189,248,0)');
        seam.addColorStop(0.5, dark ? 'rgba(125,211,252,0.75)' : 'rgba(37,99,235,0.45)');
        seam.addColorStop(1, 'rgba(56,189,248,0)');
        ctx.strokeStyle = seam;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(0, horizonY);
        ctx.lineTo(width, horizonY);
        ctx.stroke();

        // Floating 3D wireframe octahedrons
        for (const s of cyberSolids) {
          s.rx += s.vrx;
          s.ry += s.vry;
          const sc = 1 / (0.65 + s.z * 0.7);
          const sx = cx + (s.x * width * 0.52 - mx * 75) * sc;
          const sy = horizonY + (s.y * height * 0.65 + Math.sin(t * 1.3 + s.bob) * 14 - my * 45) * sc;
          const r = s.size * minDim * sc;

          const pts = OCTA_VERTS.map((v) => {
            const p = rotY(rotX(v, s.rx), s.ry);
            return { x: sx + p.x * r, y: sy + p.y * r };
          });

          ctx.save();
          ctx.strokeStyle = s.accent
            ? dark
              ? `rgba(56, 189, 248, ${(0.55 * sc).toFixed(2)})`
              : `rgba(37, 99, 235, ${(0.42 * sc).toFixed(2)})`
            : dark
              ? `rgba(167, 139, 250, ${(0.5 * sc).toFixed(2)})`
              : `rgba(124, 58, 237, ${(0.36 * sc).toFixed(2)})`;
          ctx.lineWidth = 1.2;
          if (dark) {
            ctx.shadowColor = s.accent ? '#38BDF8' : '#A78BFA';
            ctx.shadowBlur = 10;
          }
          ctx.beginPath();
          for (const [a, b] of OCTA_EDGES) {
            ctx.moveTo(pts[a].x, pts[a].y);
            ctx.lineTo(pts[b].x, pts[b].y);
          }
          ctx.stroke();
          ctx.restore();
        }
      }

      // ================= 2. DEEP GALAXY 3D =================
      else if (wallpaper === 'deep-galaxy') {
        const bg = ctx.createRadialGradient(cx, cy, minDim * 0.05, cx, cy, Math.max(width, height) * 0.8);
        if (dark) {
          bg.addColorStop(0, '#17123E');
          bg.addColorStop(0.45, '#090B24');
          bg.addColorStop(1, '#03040E');
        } else {
          bg.addColorStop(0, '#EDE9FE');
          bg.addColorStop(0.5, '#E4ECFF');
          bg.addColorStop(1, '#EEF4FF');
        }
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, width, height);

        // Volumetric Nebula Clouds
        const clouds = [
          { x: cx - minDim * 0.22, y: cy - minDim * 0.12, r: minDim * 0.42, c: dark ? 'rgba(99,102,241,0.22)' : 'rgba(99,102,241,0.13)' },
          { x: cx + minDim * 0.24, y: cy + minDim * 0.1, r: minDim * 0.4, c: dark ? 'rgba(14,165,233,0.18)' : 'rgba(14,165,233,0.11)' },
          { x: cx, y: cy, r: minDim * 0.26, c: dark ? 'rgba(232,121,249,0.2)' : 'rgba(168,85,247,0.12)' },
        ];
        for (const cl of clouds) {
          const g = ctx.createRadialGradient(cl.x - mx * 30, cl.y - my * 20, 4, cl.x - mx * 30, cl.y - my * 20, cl.r);
          g.addColorStop(0, cl.c);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, width, height);
        }

        // 3D Tilted Rotating Logarithmic Spiral Galaxy
        const tiltX = 0.96 + my * 0.14;
        const tiltZ = -0.28 + mx * 0.08;
        const palette = dark
          ? ['#E0F2FE', '#93C5FD', '#C4B5FD', '#F9A8D4']
          : ['#1D4ED8', '#4F46E5', '#7C3AED', '#0284C7'];

        for (const gs of galaxyStars) {
          const ang = gs.angle + t * (0.22 / (0.35 + gs.dist));
          let p: Vec3 = {
            x: Math.cos(ang) * gs.dist,
            y: gs.y,
            z: Math.sin(ang) * gs.dist,
          };
          p = rotZ(rotX(p, tiltX), tiltZ);
          const fov = 2.1;
          const sc = fov / (fov + p.z + 1.1);
          const sx = cx + p.x * minDim * 0.72 * sc - mx * 45 * sc;
          const sy = cy + p.y * minDim * 0.72 * sc - my * 35 * sc;
          const alpha = Math.max(0.12, Math.min(0.95, (0.55 + 0.45 * Math.sin(t * 2.4 + gs.twinkle)) * sc * (dark ? 1.1 : 0.7)));
          ctx.globalAlpha = alpha;
          ctx.fillStyle = palette[gs.colorIdx];
          ctx.beginPath();
          ctx.arc(sx, sy, Math.max(0.6, gs.size * sc), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;

        // Shooting star
        if (!contained) {
          if (!meteor.active) {
            meteor.cooldown--;
            if (meteor.cooldown <= 0) {
              meteor = {
                active: true,
                x: width * (0.15 + Math.random() * 0.7),
                y: height * (0.05 + Math.random() * 0.25),
                vx: 9 + Math.random() * 5,
                vy: 4 + Math.random() * 3,
                life: 32,
                cooldown: 160 + Math.round(Math.random() * 180),
              };
            }
          } else {
            meteor.x += meteor.vx;
            meteor.y += meteor.vy;
            meteor.life--;
            const g = ctx.createLinearGradient(meteor.x, meteor.y, meteor.x - meteor.vx * 8, meteor.y - meteor.vy * 8);
            g.addColorStop(0, dark ? 'rgba(255,255,255,0.9)' : 'rgba(37,99,235,0.75)');
            g.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.strokeStyle = g;
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.moveTo(meteor.x, meteor.y);
            ctx.lineTo(meteor.x - meteor.vx * 8, meteor.y - meteor.vy * 8);
            ctx.stroke();
            if (meteor.life <= 0) meteor.active = false;
          }
        }
      }

      // ================= 3. DIAMOND PRISM 3D (LIT FACETED ICOSAHEDRONS) =================
      else if (wallpaper === 'diamond-prism') {
        const bg = ctx.createLinearGradient(0, 0, width, height);
        if (dark) {
          bg.addColorStop(0, '#040D1E');
          bg.addColorStop(0.5, '#0A1E3D');
          bg.addColorStop(1, '#0A2538');
        } else {
          bg.addColorStop(0, '#EEF7FF');
          bg.addColorStop(0.5, '#E4F1FE');
          bg.addColorStop(1, '#E8EEFF');
        }
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, width, height);

        // Soft volumetric prism caustic light
        const lg = ctx.createRadialGradient(width * 0.25, height * 0.2, 10, width * 0.35, height * 0.3, minDim * 0.75);
        lg.addColorStop(0, dark ? 'rgba(34, 211, 238, 0.24)' : 'rgba(14, 165, 233, 0.16)');
        lg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = lg;
        ctx.fillRect(0, 0, width, height);

        // Sort prisms far -> near
        const sortedPrisms = [...prisms].sort((a, b) => b.z - a.z);
        const lightDir = { x: -0.5, y: -0.7, z: -0.52 };

        for (const pr of sortedPrisms) {
          pr.rx += pr.vrx;
          pr.ry += pr.vry;
          pr.rz += pr.vrz;
          const sc = 1.15 / (0.65 + pr.z * 0.85);
          const sx = cx + pr.x * width * 0.56 - mx * 70 * sc;
          const sy = cy + pr.y * height * 0.56 + Math.sin(t + pr.bobPhase) * 16 * sc - my * 50 * sc;
          const rad = pr.radius * minDim * sc;

          const transformed = ICO_VERTS.map((v) => rotZ(rotY(rotX(v, pr.rx), pr.ry), pr.rz));

          // Collect visible faces with depth + Phong lighting
          const facesToDraw = ICO_FACES.map(([i0, i1, i2]) => {
            const v0 = transformed[i0];
            const v1 = transformed[i1];
            const v2 = transformed[i2];
            const ux = v1.x - v0.x;
            const uy = v1.y - v0.y;
            const uz = v1.z - v0.z;
            const vx = v2.x - v0.x;
            const vy = v2.y - v0.y;
            const vz = v2.z - v0.z;
            const nx = uy * vz - uz * vy;
            const ny = uz * vx - ux * vz;
            const nz = ux * vy - uy * vx;
            const nLen = Math.hypot(nx, ny, nz) || 1;
            const dot = (nx * lightDir.x + ny * lightDir.y + nz * lightDir.z) / nLen;
            return {
              pts: [v0, v1, v2],
              nz: nz / nLen,
              avgZ: (v0.z + v1.z + v2.z) / 3,
              light: Math.max(0.12, Math.min(1, (dot + 1) * 0.52)),
            };
          })
            .filter((f) => f.nz < 0.08) // Backface culling!
            .sort((a, b) => b.avgZ - a.avgZ);

          for (const f of facesToDraw) {
            ctx.beginPath();
            ctx.moveTo(sx + f.pts[0].x * rad, sy + f.pts[0].y * rad);
            ctx.lineTo(sx + f.pts[1].x * rad, sy + f.pts[1].y * rad);
            ctx.lineTo(sx + f.pts[2].x * rad, sy + f.pts[2].y * rad);
            ctx.closePath();

            const lum = dark ? 24 + f.light * 44 : 52 + f.light * 36;
            const alpha = (dark ? 0.38 : 0.28) * sc;
            ctx.fillStyle = `hsla(${pr.hue}, 82%, ${lum.toFixed(0)}%, ${alpha.toFixed(3)})`;
            ctx.fill();
            ctx.strokeStyle = dark
              ? `hsla(${pr.hue}, 95%, 82%, ${(0.55 * sc).toFixed(3)})`
              : `hsla(${pr.hue}, 85%, 45%, ${(0.38 * sc).toFixed(3)})`;
            ctx.lineWidth = 0.85;
            ctx.stroke();
          }
        }
      }

      // ================= 4. QUANTUM OCEAN 3D =================
      else if (wallpaper === 'quantum-ocean') {
        const bg = ctx.createLinearGradient(0, 0, 0, height);
        if (dark) {
          bg.addColorStop(0, '#020919');
          bg.addColorStop(0.55, '#061D3D');
          bg.addColorStop(1, '#082E52');
        } else {
          bg.addColorStop(0, '#EFF8FF');
          bg.addColorStop(0.6, '#DEF0FF');
          bg.addColorStop(1, '#D5EAFF');
        }
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, width, height);

        const rows = contained ? 13 : 22;
        const cols = contained ? 24 : 38;
        const baseY = height * 0.62;

        for (let r = rows - 1; r >= 0; r--) {
          const depth = r / rows; // 0 near -> 1 far
          const z = 0.35 + depth * 1.9;
          const sc = 1 / z;
          const alpha = (1 - depth * 0.72) * (dark ? 0.75 : 0.48);

          ctx.beginPath();
          const rowPts: { x: number; y: number; crest: number }[] = [];
          for (let c = 0; c <= cols; c++) {
            const nx = (c / cols - 0.5) * 2.5;
            const wave =
              Math.sin(nx * 3.1 + t * 1.35 + r * 0.38) * 0.16 +
              Math.cos(nx * 5.2 - t * 0.95 + r * 0.25) * 0.08;
            const sx = cx + (nx * width * 0.56 - mx * 75) * sc;
            const sy = baseY + (wave * height * 0.62 - depth * height * 0.36 - my * 40) * sc;
            rowPts.push({ x: sx, y: sy, crest: wave });
            if (c === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }

          ctx.strokeStyle = dark
            ? `rgba(56, 189, 248, ${(alpha * 0.55).toFixed(3)})`
            : `rgba(2, 132, 199, ${(alpha * 0.42).toFixed(3)})`;
          ctx.lineWidth = 0.8 + sc * 0.6;
          ctx.stroke();

          // Bioluminescent 3D wave nodes
          for (let c = 0; c < rowPts.length; c += 2) {
            const pt = rowPts[c];
            const dotR = Math.max(0.8, (1.3 + pt.crest * 3.2) * sc);
            ctx.fillStyle =
              pt.crest > 0.08
                ? dark
                  ? `rgba(125, 211, 252, ${alpha.toFixed(3)})`
                  : `rgba(37, 99, 235, ${(alpha * 0.85).toFixed(3)})`
                : dark
                  ? `rgba(56, 189, 248, ${(alpha * 0.65).toFixed(3)})`
                  : `rgba(14, 165, 233, ${(alpha * 0.6).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, dotR, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // ================= 5. SAKURA MOONLIGHT 3D =================
      else if (wallpaper === 'sakura-moon') {
        const bg = ctx.createLinearGradient(0, 0, 0, height);
        if (dark) {
          bg.addColorStop(0, '#13071E');
          bg.addColorStop(0.5, '#2A1038');
          bg.addColorStop(1, '#1A1130');
        } else {
          bg.addColorStop(0, '#FFF1F7');
          bg.addColorStop(0.55, '#FDE7F3');
          bg.addColorStop(1, '#F3E8FF');
        }
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, width, height);

        // Luminous Moon with radial atmosphere
        const moonX = width * 0.74 - mx * 24;
        const moonY = height * 0.26 - my * 18;
        const moonR = minDim * 0.125;

        const halo = ctx.createRadialGradient(moonX, moonY, moonR * 0.5, moonX, moonY, moonR * 3.8);
        halo.addColorStop(0, dark ? 'rgba(251, 207, 232, 0.42)' : 'rgba(244, 114, 182, 0.25)');
        halo.addColorStop(0.45, dark ? 'rgba(244, 114, 182, 0.14)' : 'rgba(232, 121, 249, 0.1)');
        halo.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = halo;
        ctx.fillRect(0, 0, width, height);

        ctx.save();
        ctx.fillStyle = dark ? '#FFF1F8' : '#FFFFFF';
        ctx.shadowColor = dark ? '#F9A8D4' : '#F472B6';
        ctx.shadowBlur = 28;
        ctx.beginPath();
        ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Layered 3D parallax mountains
        const drawRidge = (yFrac: number, amp: number, freq: number, shift: number, color: string) => {
          ctx.beginPath();
          ctx.moveTo(0, height);
          for (let x = 0; x <= width + 24; x += 24) {
            const nx = x / Math.max(1, width);
            const y =
              height * yFrac +
              Math.sin(nx * freq + shift) * amp +
              Math.cos(nx * freq * 1.9 - shift * 0.7) * (amp * 0.45);
            ctx.lineTo(x, y);
          }
          ctx.lineTo(width, height);
          ctx.closePath();
          ctx.fillStyle = color;
          ctx.fill();
        };

        drawRidge(0.76 - my * 0.015, minDim * 0.075, 5.2, 1.1 + mx * 0.18, dark ? 'rgba(49, 19, 68, 0.65)' : 'rgba(219, 39, 119, 0.1)');
        drawRidge(0.84 - my * 0.025, minDim * 0.055, 6.8, 2.4 + mx * 0.35, dark ? 'rgba(30, 12, 46, 0.85)' : 'rgba(190, 24, 93, 0.14)');

        // 3D tumbling sakura petals
        for (const p of petals) {
          p.x += p.vx + Math.sin(t + p.ry) * 0.00045;
          p.y += p.vy;
          p.rx += p.vrx;
          p.ry += p.vry;
          p.rz += 0.01;
          if (p.y > 1.12 || p.x < -0.15) {
            p.x = 0.15 + Math.random() * 1.05;
            p.y = -0.08;
          }
          const sc = 1 / (0.45 + p.z * 0.85);
          const sx = p.x * width - mx * 55 * sc;
          const sy = p.y * height - my * 35 * sc;
          const rw = p.size * sc * (0.45 + 0.55 * Math.abs(Math.cos(p.ry)));
          const rh = p.size * 0.62 * sc * (0.45 + 0.55 * Math.abs(Math.sin(p.rx)));

          ctx.save();
          ctx.translate(sx, sy);
          ctx.rotate(p.rz);
          ctx.fillStyle =
            p.shade > 0.5
              ? dark
                ? `rgba(251, 207, 232, ${(0.82 * sc).toFixed(2)})`
                : `rgba(236, 72, 153, ${(0.62 * sc).toFixed(2)})`
              : dark
                ? `rgba(244, 114, 182, ${(0.76 * sc).toFixed(2)})`
                : `rgba(219, 39, 119, ${(0.52 * sc).toFixed(2)})`;
          ctx.beginPath();
          ctx.ellipse(0, 0, Math.max(1.5, rw), Math.max(1.2, rh), 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // ================= 6. ROYAL ARMILLARY GOLD 3D =================
      else if (wallpaper === 'royal-armillary') {
        const bg = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(width, height) * 0.8);
        if (dark) {
          bg.addColorStop(0, '#2A1B07');
          bg.addColorStop(0.5, '#130D05');
          bg.addColorStop(1, '#070503');
        } else {
          bg.addColorStop(0, '#FFFBEB');
          bg.addColorStop(0.55, '#FEF3C7');
          bg.addColorStop(1, '#FFF7ED');
        }
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, width, height);

        // Central Champagne Gold Radiance
        const core = ctx.createRadialGradient(cx - mx * 30, cy - my * 20, 4, cx - mx * 30, cy - my * 20, minDim * 0.42);
        core.addColorStop(0, dark ? 'rgba(251, 191, 36, 0.35)' : 'rgba(245, 158, 11, 0.25)');
        core.addColorStop(0.5, dark ? 'rgba(217, 119, 6, 0.12)' : 'rgba(217, 119, 6, 0.08)');
        core.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = core;
        ctx.fillRect(0, 0, width, height);

        // 4 Rotating 3D Celestial Armillary Gyroscope Rings
        const rings = [
          { r: minDim * 0.36, ax: t * 0.45 + my * 0.4, ay: t * 0.32 + mx * 0.4, az: 0.2, w: 2.0 },
          { r: minDim * 0.29, ax: -t * 0.52 + 0.9, ay: t * 0.42, az: 0.8, w: 1.7 },
          { r: minDim * 0.22, ax: t * 0.65 + 1.5, ay: -t * 0.38, az: 1.4, w: 1.5 },
          { r: minDim * 0.14, ax: -t * 0.8, ay: t * 0.72, az: 0.5, w: 1.3 },
        ];
        const segs = contained ? 48 : 72;

        for (const rg of rings) {
          ctx.beginPath();
          for (let i = 0; i <= segs; i++) {
            const ang = (i / segs) * Math.PI * 2;
            let p: Vec3 = { x: Math.cos(ang), y: Math.sin(ang), z: 0 };
            p = rotZ(rotY(rotX(p, rg.ax), rg.ay), rg.az);
            const sc = 2.4 / (2.4 + p.z);
            const sx = cx + p.x * rg.r * sc - mx * 30;
            const sy = cy + p.y * rg.r * sc - my * 22;
            if (i === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }
          ctx.save();
          ctx.strokeStyle = dark ? 'rgba(251, 191, 36, 0.52)' : 'rgba(180, 83, 9, 0.36)';
          ctx.lineWidth = rg.w;
          if (dark) {
            ctx.shadowColor = '#F59E0B';
            ctx.shadowBlur = 12;
          }
          ctx.stroke();
          ctx.restore();
        }

        // Orbiting 3D gold diamond dust
        for (const d of goldDust) {
          d.angle += d.speed;
          const x = Math.cos(d.angle) * d.radius;
          const z = Math.sin(d.angle) * d.radius;
          const sc = 1.6 / (1.6 + z + 0.6);
          const sx = cx + x * width * 0.58 * sc - mx * 45 * sc;
          const sy = cy + (d.y * height * 0.52 + Math.sin(t * 2 + d.phase) * 10) * sc - my * 30 * sc;
          const tw = 0.45 + 0.55 * Math.sin(t * 3 + d.phase);
          ctx.fillStyle = dark
            ? `rgba(253, 224, 71, ${(tw * 0.85 * sc).toFixed(3)})`
            : `rgba(180, 83, 9, ${(tw * 0.55 * sc).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, Math.max(0.8, d.size * sc), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // ================= 7. ARCTIC AURORA 3D =================
      else if (wallpaper === 'arctic-aurora') {
        const bg = ctx.createLinearGradient(0, 0, 0, height);
        if (dark) {
          bg.addColorStop(0, '#020B16');
          bg.addColorStop(0.55, '#051E2B');
          bg.addColorStop(1, '#0A1329');
        } else {
          bg.addColorStop(0, '#ECFDF5');
          bg.addColorStop(0.55, '#E0F7FA');
          bg.addColorStop(1, '#EEF2FF');
        }
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, width, height);

        // Background starfield
        for (const st of stars) {
          const sx = cx + st.x * width * 0.52 - mx * 20;
          const sy = height * 0.35 + st.y * height * 0.36 - my * 14;
          const a = (0.3 + 0.55 * Math.sin(t * 2 + st.phase)) * (dark ? 0.85 : 0.35);
          ctx.fillStyle = dark ? `rgba(224, 242, 254, ${a.toFixed(2)})` : `rgba(15, 118, 110, ${a.toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, st.r * 0.8, 0, Math.PI * 2);
          ctx.fill();
        }

        // 3 Volumetric 3D Flowing Aurora Curtains
        const ribbons = [
          { yBase: 0.34, amp: 58, freq: 2.3, speed: 0.9, c1: dark ? 'rgba(16,185,129,0.44)' : 'rgba(16,185,129,0.28)', c2: dark ? 'rgba(56,189,248,0.0)' : 'rgba(56,189,248,0)' },
          { yBase: 0.44, amp: 46, freq: 3.1, speed: -0.75, c1: dark ? 'rgba(6,182,212,0.40)' : 'rgba(14,165,233,0.26)', c2: 'rgba(99,102,241,0)' },
          { yBase: 0.52, amp: 40, freq: 1.8, speed: 0.6, c1: dark ? 'rgba(139,92,246,0.32)' : 'rgba(139,92,246,0.22)', c2: 'rgba(16,185,129,0)' },
        ];

        for (let rIdx = 0; rIdx < ribbons.length; rIdx++) {
          const rb = ribbons[rIdx];
          const step = contained ? 14 : 18;
          for (let x = -20; x <= width + 20; x += step) {
            const nx = x / Math.max(1, width);
            const waveY =
              height * rb.yBase +
              Math.sin(nx * Math.PI * rb.freq + t * rb.speed + rIdx) * rb.amp -
              my * 26 * (rIdx + 1) * 0.4;
            const curtainH = minDim * (0.28 + 0.1 * Math.sin(nx * 5 + t * 1.4));
            const grad = ctx.createLinearGradient(x, waveY - curtainH, x, waveY + curtainH * 0.35);
            grad.addColorStop(0, rb.c2);
            grad.addColorStop(0.55, rb.c1);
            grad.addColorStop(1, rb.c2);
            ctx.fillStyle = grad;
            ctx.fillRect(x - mx * 16 * (rIdx + 1) * 0.35, waveY - curtainH, step + 2, curtainH * 1.35);
          }
        }
      }

      // ================= 8. EMS CRIMSON HELIX 3D (DNA DOUBLE HELIX) =================
      else if (wallpaper === 'crimson-helix') {
        const bg = ctx.createLinearGradient(0, 0, width, height);
        if (dark) {
          bg.addColorStop(0, '#120512');
          bg.addColorStop(0.5, '#1D0A22');
          bg.addColorStop(1, '#08142C');
        } else {
          bg.addColorStop(0, '#FFF1F2');
          bg.addColorStop(0.5, '#FCE7F3');
          bg.addColorStop(1, '#EFF6FF');
        }
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, width, height);

        const glow = ctx.createRadialGradient(cx, cy, 8, cx, cy, minDim * 0.55);
        glow.addColorStop(0, dark ? 'rgba(244, 63, 94, 0.24)' : 'rgba(244, 63, 94, 0.14)');
        glow.addColorStop(0.55, dark ? 'rgba(56, 189, 248, 0.12)' : 'rgba(56, 189, 248, 0.08)');
        glow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, width, height);

        // True 3D Rotating Double Helix across diagonal
        const pairs = contained ? 22 : 34;
        const helixRadius = minDim * 0.145;
        const tilt = -0.35 + mx * 0.12;
        const cosT = Math.cos(tilt);
        const sinT = Math.sin(tilt);

        const drawNodes: { x: number; y: number; z: number; r: number; color: string }[] = [];
        for (let i = 0; i < pairs; i++) {
          const frac = i / (pairs - 1) - 0.5;
          const axisX = frac * Math.max(width, height) * 0.92;
          const phase = frac * 11.5 + t * 1.4;

          const y1 = Math.sin(phase) * helixRadius;
          const z1 = Math.cos(phase);
          const y2 = Math.sin(phase + Math.PI) * helixRadius;
          const z2 = Math.cos(phase + Math.PI);

          const sc1 = 1.9 / (1.9 + z1 * 0.65);
          const sc2 = 1.9 / (1.9 + z2 * 0.65);

          const sx1 = cx + (axisX * cosT - y1 * sinT) * sc1 - mx * 36 * sc1;
          const sy1 = cy + (axisX * sinT + y1 * cosT) * sc1 - my * 28 * sc1;
          const sx2 = cx + (axisX * cosT - y2 * sinT) * sc2 - mx * 36 * sc2;
          const sy2 = cy + (axisX * sinT + y2 * cosT) * sc2 - my * 28 * sc2;

          // Base-pair luminous connector rung
          const rungAlpha = (dark ? 0.34 : 0.25) * ((sc1 + sc2) * 0.5);
          const rg = ctx.createLinearGradient(sx1, sy1, sx2, sy2);
          rg.addColorStop(0, dark ? `rgba(251, 113, 133, ${rungAlpha.toFixed(2)})` : `rgba(225, 29, 72, ${rungAlpha.toFixed(2)})`);
          rg.addColorStop(1, dark ? `rgba(56, 189, 248, ${rungAlpha.toFixed(2)})` : `rgba(2, 132, 199, ${rungAlpha.toFixed(2)})`);
          ctx.strokeStyle = rg;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(sx1, sy1);
          ctx.lineTo(sx2, sy2);
          ctx.stroke();

          drawNodes.push(
            { x: sx1, y: sy1, z: z1, r: (3.2 + (1 - z1) * 1.6) * sc1, color: dark ? '#FB7185' : '#E11D48' },
            { x: sx2, y: sy2, z: z2, r: (3.2 + (1 - z2) * 1.6) * sc2, color: dark ? '#38BDF8' : '#0284C7' }
          );
        }

        drawNodes.sort((a, b) => b.z - a.z);
        for (const nd of drawNodes) {
          ctx.save();
          ctx.globalAlpha = Math.max(0.28, Math.min(0.95, 0.65 - nd.z * 0.3));
          ctx.fillStyle = nd.color;
          if (dark) {
            ctx.shadowColor = nd.color;
            ctx.shadowBlur = 12;
          }
          ctx.beginPath();
          ctx.arc(nd.x, nd.y, Math.max(1.5, nd.r), 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // ================= 9. CRYSTAL HEARTS 3D =================
      else if (wallpaper === 'crystal-hearts') {
        const bg = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(width, height) * 0.85);
        if (dark) {
          bg.addColorStop(0, '#360A24');
          bg.addColorStop(0.5, '#190616');
          bg.addColorStop(1, '#0A0410');
        } else {
          bg.addColorStop(0, '#FFF0F6');
          bg.addColorStop(0.55, '#FCE7F3');
          bg.addColorStop(1, '#FFF1F2');
        }
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, width, height);

        // Warm rhythmic heartbeat pulse (double-beat lub-dub!)
        const beatCycle = (t * 1.65) % (Math.PI * 2);
        const pulse =
          1 +
          0.08 * Math.exp(-Math.pow((beatCycle - 0.7) * 3.5, 2)) +
          0.055 * Math.exp(-Math.pow((beatCycle - 1.5) * 4.0, 2));

        // Central luminous heart aura
        const aura = ctx.createRadialGradient(cx - mx * 24, cy - my * 20, 8, cx - mx * 24, cy - my * 20, minDim * 0.44 * pulse);
        aura.addColorStop(0, dark ? 'rgba(244, 63, 94, 0.36)' : 'rgba(244, 63, 94, 0.20)');
        aura.addColorStop(0.45, dark ? 'rgba(236, 72, 153, 0.14)' : 'rgba(236, 72, 153, 0.09)');
        aura.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = aura;
        ctx.fillRect(0, 0, width, height);

        // Helper to draw a crisp 3D-tilted mini heart glyph
        const drawHeartShape = (x: number, y: number, sz: number, tiltScaleX: number, rotAngle: number, fill: string, glowColor?: string) => {
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(rotAngle);
          ctx.scale(Math.max(0.28, Math.abs(tiltScaleX)), 1);
          ctx.beginPath();
          ctx.moveTo(0, sz * 0.32);
          ctx.bezierCurveTo(-sz * 0.95, -sz * 0.35, -sz * 0.55, -sz * 1.05, 0, -sz * 0.42);
          ctx.bezierCurveTo(sz * 0.55, -sz * 1.05, sz * 0.95, -sz * 0.35, 0, sz * 0.32);
          ctx.closePath();
          ctx.fillStyle = fill;
          if (glowColor && dark) {
            ctx.shadowColor = glowColor;
            ctx.shadowBlur = 10;
          }
          ctx.fill();
          ctx.restore();
        };

        // Floating 3D background/foreground mini hearts drifting upward
        for (const fh of floatingHearts) {
          fh.y -= fh.vy;
          fh.spin += fh.vspin;
          if (fh.y < -0.14) {
            fh.y = 1.14;
            fh.x = Math.random() * 1.15 - 0.08;
          }
          const sc = 1 / (0.45 + fh.z * 0.85);
          const sx = (fh.x + Math.sin(t * 1.1 + fh.sway) * 0.03) * width - mx * 55 * sc;
          const sy = fh.y * height - my * 35 * sc;
          const alpha = (dark ? 0.58 : 0.42) * sc;
          const fill = `hsla(${fh.hue.toFixed(0)}, 90%, ${dark ? 70 : 56}%, ${alpha.toFixed(3)})`;
          drawHeartShape(sx, sy, fh.size * sc, Math.cos(fh.spin), Math.sin(fh.sway + t * 0.6) * 0.25, fill, '#FB7185');
        }

        // Sculpted Rotating 3D Parametric Crystal Heart Shell in Center
        const rotAngleY = t * 0.55 + mx * 0.55;
        const rotAngleX = Math.sin(t * 0.35) * 0.16 + my * 0.25;
        const heartScale = minDim * 0.33 * pulse;

        const projectedHeart = heartShellPts.map((hp) => {
          const p = rotX(rotY(hp, rotAngleY), rotAngleX);
          const sc = 2.2 / (2.2 + p.z);
          return {
            sx: cx + p.x * heartScale * sc - mx * 26,
            sy: cy + p.y * heartScale * sc - my * 18,
            z: p.z,
            r: Math.max(0.9, hp.size * sc),
            hue: hp.hue,
            tw: 0.55 + 0.45 * Math.sin(t * 3 + hp.twinkle),
          };
        });
        projectedHeart.sort((a, b) => b.z - a.z);

        for (const pt of projectedHeart) {
          const depthAlpha = Math.max(0.2, Math.min(0.95, (0.72 - pt.z * 0.45) * pt.tw));
          ctx.fillStyle = `hsla(${pt.hue.toFixed(0)}, 95%, ${dark ? 74 : 52}%, ${(depthAlpha * (dark ? 1 : 0.85)).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(pt.sx, pt.sy, pt.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // ================= 10. BLACK HOLE 3D (INTERSTELLAR GARGANTUA) =================
      else if (wallpaper === 'black-hole') {
        const bg = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(width, height) * 0.85);
        if (dark) {
          bg.addColorStop(0, '#1C0D06');
          bg.addColorStop(0.45, '#09060E');
          bg.addColorStop(1, '#020205');
        } else {
          bg.addColorStop(0, '#FFF7ED');
          bg.addColorStop(0.55, '#FFEDD5');
          bg.addColorStop(1, '#F8FAFC');
        }
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, width, height);

        // Background starfield
        for (const st of stars) {
          const sx = cx + st.x * width * 0.55 - mx * 22;
          const sy = cy + st.y * height * 0.55 - my * 16;
          ctx.fillStyle = dark ? 'rgba(255,244,230,0.45)' : 'rgba(194,65,12,0.25)';
          ctx.beginPath();
          ctx.arc(sx, sy, st.r * 0.75, 0, Math.PI * 2);
          ctx.fill();
        }

        const holeX = cx - mx * 28;
        const holeY = cy - my * 20;
        const ehR = minDim * 0.145;
        const tiltX = 1.24 + my * 0.12;
        const tiltZ = -0.18 + mx * 0.08;

        // Gravitational Lensing Upper & Lower Bent Photon Halo
        const lensGrad = ctx.createRadialGradient(holeX, holeY, ehR * 0.9, holeX, holeY, ehR * 2.45);
        lensGrad.addColorStop(0, dark ? 'rgba(255, 237, 213, 0.85)' : 'rgba(234, 88, 12, 0.55)');
        lensGrad.addColorStop(0.28, dark ? 'rgba(249, 115, 22, 0.45)' : 'rgba(249, 115, 22, 0.25)');
        lensGrad.addColorStop(0.6, dark ? 'rgba(220, 38, 38, 0.16)' : 'rgba(234, 88, 12, 0.08)');
        lensGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = lensGrad;
        ctx.beginPath();
        ctx.arc(holeX, holeY, ehR * 2.45, 0, Math.PI * 2);
        ctx.fill();

        // Project 3D accretion disk particles (split back half -> event horizon -> front half!)
        const backPts: { sx: number; sy: number; r: number; color: string; alpha: number }[] = [];
        const frontPts: { sx: number; sy: number; r: number; color: string; alpha: number }[] = [];

        for (const dp of diskParticles) {
          dp.angle += dp.speed;
          let p: Vec3 = {
            x: Math.cos(dp.angle) * dp.r,
            y: dp.yOff,
            z: Math.sin(dp.angle) * dp.r,
          };
          p = rotZ(rotX(p, tiltX), tiltZ);
          const sc = 2.1 / (2.1 + p.z);
          const sx = holeX + p.x * minDim * 0.68 * sc;
          const sy = holeY + p.y * minDim * 0.68 * sc;
          const hue = 16 + dp.temp * 32;
          const lum = dark ? 52 + dp.temp * 42 : 42 + dp.temp * 22;
          const entry = {
            sx,
            sy,
            r: Math.max(0.8, dp.size * sc),
            color: `hsl(${hue.toFixed(0)}, 98%, ${lum.toFixed(0)}%)`,
            alpha: Math.max(0.25, Math.min(0.95, (0.65 + dp.temp * 0.35) * sc * (dark ? 1 : 0.78))),
          };
          if (p.z > 0) backPts.push(entry);
          else frontPts.push(entry);
        }

        for (const pt of backPts) {
          ctx.globalAlpha = pt.alpha;
          ctx.fillStyle = pt.color;
          ctx.beginPath();
          ctx.arc(pt.sx, pt.sy, pt.r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;

        // Pitch-Black Event Horizon Core + Thin Razor Photon Ring
        ctx.save();
        ctx.fillStyle = dark ? '#020205' : '#1C100B';
        ctx.beginPath();
        ctx.arc(holeX, holeY, ehR, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = dark ? 'rgba(254, 215, 170, 0.85)' : 'rgba(234, 88, 12, 0.75)';
        ctx.lineWidth = 2;
        if (dark) {
          ctx.shadowColor = '#FB923C';
          ctx.shadowBlur = 16;
        }
        ctx.stroke();
        ctx.restore();

        // Front half of swirling accretion disk crossing IN FRONT of event horizon!
        for (const pt of frontPts) {
          ctx.globalAlpha = pt.alpha;
          ctx.fillStyle = pt.color;
          ctx.beginPath();
          ctx.arc(pt.sx, pt.sy, pt.r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      // ================= 11. LUMINOUS 3D BUTTERFLIES =================
      else if (wallpaper === 'neon-butterfly') {
        const bg = ctx.createLinearGradient(0, 0, width, height);
        if (dark) {
          bg.addColorStop(0, '#07051A');
          bg.addColorStop(0.5, '#170E3B');
          bg.addColorStop(1, '#081D36');
        } else {
          bg.addColorStop(0, '#F5F3FF');
          bg.addColorStop(0.5, '#EEF2FF');
          bg.addColorStop(1, '#ECFEFF');
        }
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, width, height);

        // Ambient twilight bokeh
        for (const st of stars) {
          const sx = cx + st.x * width * 0.55 - mx * 24;
          const sy = cy + st.y * height * 0.55 - my * 18;
          const tw = 0.3 + 0.55 * Math.sin(t * 2.2 + st.phase);
          ctx.fillStyle = dark
            ? `hsla(${st.hue}, 85%, 78%, ${(tw * 0.55).toFixed(2)})`
            : `hsla(${st.hue}, 70%, 52%, ${(tw * 0.25).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, st.r * 1.1, 0, Math.PI * 2);
          ctx.fill();
        }

        // Draw each 3D flapping luminous butterfly
        const sortedBfs = [...butterflies].sort((a, b) => b.z - a.z);
        for (const bf of sortedBfs) {
          bf.x += bf.vx + Math.sin(t * 0.9 + bf.flapPhase) * 0.0014;
          bf.y += bf.vy + Math.cos(t * 1.1 + bf.flapPhase) * 0.0011;
          bf.z += bf.vz;
          bf.flapPhase += bf.flapSpeed;

          if (bf.x < -0.78 || bf.x > 0.78) bf.vx *= -1;
          if (bf.y < -0.56 || bf.y > 0.56) bf.vy *= -1;
          if (bf.z < 0.28 || bf.z > 1.55) bf.vz *= -1;

          const sc = 1 / (0.45 + bf.z * 0.8);
          const sx = cx + bf.x * width * 0.58 * sc - mx * 65 * sc;
          const sy = cy + bf.y * height * 0.58 * sc - my * 45 * sc;
          const sz = bf.size * sc;
          const flap = Math.abs(Math.cos(bf.flapPhase)); // 0..1 3D wing foreshortening!
          const heading = Math.atan2(bf.vy, bf.vx) + Math.PI * 0.5;

          ctx.save();
          ctx.translate(sx, sy);
          ctx.rotate(heading * 0.35);

          const wingAlpha = (dark ? 0.82 : 0.62) * Math.min(1, sc);
          const cMain = `hsla(${bf.hue}, 92%, ${dark ? 68 : 50}%, ${wingAlpha.toFixed(2)})`;
          const cEdge = `hsla(${(bf.hue + 40) % 360}, 95%, ${dark ? 82 : 60}%, ${wingAlpha.toFixed(2)})`;
          if (dark) {
            ctx.shadowColor = `hsl(${bf.hue}, 95%, 65%)`;
            ctx.shadowBlur = 14;
          }

          // Left & Right 3D foreshortened upper + lower wings
          for (const dir of [-1, 1]) {
            ctx.save();
            ctx.scale(dir * Math.max(0.18, flap), 1);
            // Upper wing
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.bezierCurveTo(sz * 0.9, -sz * 0.95, sz * 1.35, -sz * 0.15, sz * 0.45, sz * 0.12);
            ctx.closePath();
            ctx.fillStyle = cMain;
            ctx.fill();
            // Lower wing
            ctx.beginPath();
            ctx.moveTo(0, sz * 0.08);
            ctx.bezierCurveTo(sz * 0.85, sz * 0.18, sz * 0.72, sz * 0.92, 0, sz * 0.45);
            ctx.closePath();
            ctx.fillStyle = cEdge;
            ctx.fill();
            ctx.restore();
          }

          // Luminous body core
          ctx.fillStyle = dark ? '#FFFFFF' : '#1E1B4B';
          ctx.beginPath();
          ctx.ellipse(0, sz * 0.08, Math.max(1.2, sz * 0.08), sz * 0.35, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // ================= 12. PHOENIX WINGS 3D =================
      else if (wallpaper === 'phoenix-wings') {
        const bg = ctx.createRadialGradient(cx, cy * 1.05, 10, cx, cy, Math.max(width, height) * 0.85);
        if (dark) {
          bg.addColorStop(0, '#3B0E07');
          bg.addColorStop(0.5, '#190605');
          bg.addColorStop(1, '#080304');
        } else {
          bg.addColorStop(0, '#FFF7ED');
          bg.addColorStop(0.55, '#FFEDD5');
          bg.addColorStop(1, '#FEF2F2');
        }
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, width, height);

        // Rising 3D volcanic embers
        for (const em of embers) {
          em.y -= em.vy;
          if (em.y < -0.12) {
            em.y = 1.12;
            em.x = (Math.random() - 0.5) * 1.4;
          }
          const sc = 1 / (0.4 + em.z * 0.85);
          const sx = cx + (em.x * width * 0.52 + Math.sin(t * 2 + em.sway) * 24) * sc - mx * 50 * sc;
          const sy = em.y * height - my * 30 * sc;
          ctx.fillStyle = `hsla(${em.hue.toFixed(0)}, 98%, ${dark ? 66 : 50}%, ${(0.78 * sc).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, Math.max(1, em.size * sc), 0, Math.PI * 2);
          ctx.fill();
        }

        // Symmetrical Sweeping 3D Flapping Phoenix Flame Wings
        const wingFlap = Math.sin(t * 1.55) * 0.34;
        const feathers = contained ? 14 : 22;
        const span = minDim * 0.48;

        for (const side of [-1, 1]) {
          for (let f = 0; f < feathers; f++) {
            const frac = f / (feathers - 1); // 0 inner -> 1 wingtip
            const featherLen = span * (0.42 + 0.65 * Math.sin(frac * Math.PI * 0.82));
            const baseAngle = -0.75 + frac * 1.55 + wingFlap * (0.35 + frac * 0.65);

            ctx.beginPath();
            const steps = 12;
            for (let s = 0; s <= steps; s++) {
              const sf = s / steps;
              const rawX = side * sf * featherLen * Math.cos(baseAngle * 0.45);
              const rawY = -sf * featherLen * Math.sin(0.65 - frac * 0.95) - Math.sin(sf * Math.PI) * span * 0.14 * (1 - wingFlap * 0.6);
              const rawZ = Math.sin(wingFlap) * sf * 0.75 + frac * 0.25;
              const sc = 2.0 / (2.0 + rawZ);
              const sx = cx + rawX * sc - mx * 34 * sc;
              const sy = cy + minDim * 0.06 + rawY * sc - my * 22 * sc;
              if (s === 0) ctx.moveTo(sx, sy);
              else ctx.lineTo(sx, sy);
            }

            const hue = 46 - frac * 34; // gold core -> crimson tips!
            ctx.strokeStyle = `hsla(${hue.toFixed(0)}, 98%, ${dark ? 62 : 48}%, ${(dark ? 0.52 : 0.38).toFixed(2)})`;
            ctx.lineWidth = (1 - frac * 0.55) * (contained ? 2.0 : 2.8);
            ctx.stroke();
          }
        }
      }

      // ================= 13. BIOLUMINESCENT JELLYFISH 3D =================
      else if (wallpaper === 'jellyfish-abyss') {
        const bg = ctx.createLinearGradient(0, 0, 0, height);
        if (dark) {
          bg.addColorStop(0, '#020B1A');
          bg.addColorStop(0.55, '#061D36');
          bg.addColorStop(1, '#080E29');
        } else {
          bg.addColorStop(0, '#ECFEFF');
          bg.addColorStop(0.55, '#E0F2FE');
          bg.addColorStop(1, '#EEF2FF');
        }
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, width, height);

        // Plankton particles
        for (const st of stars) {
          const sx = cx + st.x * width * 0.55 - mx * 25;
          const sy = ((cy + st.y * height * 0.55 - t * 14) % (height + 40) + height + 40) % (height + 40) - 20;
          ctx.fillStyle = dark ? 'rgba(45, 212, 191, 0.38)' : 'rgba(13, 148, 136, 0.22)';
          ctx.beginPath();
          ctx.arc(sx, sy, st.r * 0.85, 0, Math.PI * 2);
          ctx.fill();
        }

        const sortedJellies = [...jellies].sort((a, b) => b.z - a.z);
        for (const jf of sortedJellies) {
          const pulse = Math.sin(t * 2.1 + jf.phase);
          jf.y -= jf.speed * (1.25 + pulse * 0.55);
          if (jf.y < -0.25) {
            jf.y = 1.25;
            jf.x = (Math.random() - 0.5) * 1.25;
          }
          const sc = 1 / (0.45 + jf.z * 0.82);
          const sx = cx + (jf.x * width * 0.52 + Math.sin(t * 0.7 + jf.phase) * 20) * sc - mx * 55 * sc;
          const sy = jf.y * height - my * 35 * sc;
          const rx = jf.radius * sc * (1 + pulse * 0.14);
          const ry = jf.radius * 0.72 * sc * (1 - pulse * 0.1);

          // Flowing 3D sinusoidal tentacles
          const tentCount = contained ? 5 : 7;
          for (let k = 0; k < tentCount; k++) {
            const kFrac = k / (tentCount - 1) - 0.5;
            const startX = sx + kFrac * rx * 1.35;
            ctx.beginPath();
            ctx.moveTo(startX, sy + ry * 0.1);
            for (let seg = 1; seg <= 10; seg++) {
              const sf = seg / 10;
              const txp = startX + Math.sin(t * 2.4 + jf.phase + seg * 0.55 + k) * rx * 0.35 * sf;
              const typ = sy + ry * 0.1 + sf * rx * 2.6;
              ctx.lineTo(txp, typ);
            }
            ctx.strokeStyle = `hsla(${jf.hue}, 90%, ${dark ? 70 : 48}%, ${(0.42 * sc).toFixed(2)})`;
            ctx.lineWidth = Math.max(0.8, 1.3 * sc);
            ctx.stroke();
          }

          // Translucent 3D Dome Bell with glowing ribs
          ctx.save();
          const bellGrad = ctx.createRadialGradient(sx, sy - ry * 0.35, 2, sx, sy, rx * 1.15);
          bellGrad.addColorStop(0, `hsla(${jf.hue}, 95%, ${dark ? 84 : 62}%, ${(0.68 * sc).toFixed(2)})`);
          bellGrad.addColorStop(0.65, `hsla(${jf.hue}, 88%, ${dark ? 58 : 48}%, ${(0.36 * sc).toFixed(2)})`);
          bellGrad.addColorStop(1, `hsla(${jf.hue}, 88%, 50%, 0.06)`);
          ctx.fillStyle = bellGrad;
          ctx.beginPath();
          ctx.ellipse(sx, sy, rx, ry, 0, Math.PI, Math.PI * 2);
          ctx.quadraticCurveTo(sx, sy + ry * 0.3, sx - rx, sy);
          ctx.fill();
          ctx.strokeStyle = `hsla(${jf.hue}, 95%, ${dark ? 82 : 45}%, ${(0.62 * sc).toFixed(2)})`;
          ctx.lineWidth = 1.1;
          ctx.stroke();
          ctx.restore();
        }
      }

      // ================= 14. CYBER MATRIX RAIN 3D =================
      else if (wallpaper === 'emerald-matrix') {
        ctx.fillStyle = dark ? '#020B08' : '#ECFDF5';
        ctx.fillRect(0, 0, width, height);

        // Subtle emerald depth radial glow
        const mg = ctx.createRadialGradient(cx, cy, 10, cx, cy, minDim * 0.72);
        mg.addColorStop(0, dark ? 'rgba(16, 185, 129, 0.14)' : 'rgba(16, 185, 129, 0.12)');
        mg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = mg;
        ctx.fillRect(0, 0, width, height);

        ctx.textAlign = 'center';
        const sortedStreams = [...matrixStreams].sort((a, b) => b.depth - a.depth);
        for (const ms of sortedStreams) {
          ms.y += ms.speed;
          if (ms.y - ms.len * 0.045 > 1.1) {
            ms.y = -0.05 - Math.random() * 0.3;
          }
          const sc = 1 / (0.35 + ms.depth * 0.85);
          const fontSize = Math.max(9, Math.round(13.5 * sc));
          const sx = ms.xFrac * width - mx * 52 * sc;
          const headY = ms.y * height;
          ctx.font = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;

          for (let k = 0; k < ms.len; k++) {
            const gy = headY - k * (fontSize + 2);
            if (gy < -fontSize || gy > height + fontSize) continue;
            const chIdx = (ms.seed + k * 7 + Math.floor(t * 6 + k)) % matrixGlyphs.length;
            const fade = (1 - k / ms.len) * Math.min(1, sc);
            if (k === 0) {
              ctx.fillStyle = dark
                ? `rgba(209, 250, 229, ${(0.95 * Math.min(1, sc)).toFixed(2)})`
                : `rgba(6, 95, 70, ${(0.88 * Math.min(1, sc)).toFixed(2)})`;
            } else {
              ctx.fillStyle = dark
                ? `rgba(16, 185, 129, ${(fade * 0.72).toFixed(2)})`
                : `rgba(5, 150, 105, ${(fade * 0.48).toFixed(2)})`;
            }
            ctx.fillText(matrixGlyphs[chIdx], sx, gy);
          }
        }
      }

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
      if (!contained) window.removeEventListener('mousemove', onMouseMove);
      if (ro) ro.disconnect();
    };
  }, [wallpaper, contained, forceDark]);

  if (!wallpaper || wallpaper === 'none') return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={
        contained
          ? `block w-full h-full pointer-events-none select-none ${className}`
          : `fixed inset-0 z-0 pointer-events-none select-none ${className}`
      }
    />
  );
}
