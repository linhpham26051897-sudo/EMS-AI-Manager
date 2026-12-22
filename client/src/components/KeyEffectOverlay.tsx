import { useEffect, useRef } from 'react';
import type { KeyVisualEffect, WorkspaceRoleColor } from '../types/ems';
import { getKeyEffectTheme } from '../utils/keyEffects';
import { getRoleTheme } from '../utils/roleColors';

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface Particle3D {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  size: number;
  hueIdx: number;
  phase: number;
  kind: 'main' | 'bokeh';
}

function rotatePoint3D(p: Vec3, rx: number, ry: number, rz: number): Vec3 {
  // Rotate X
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const y1 = p.y * cx - p.z * sx;
  const z1 = p.y * sx + p.z * cx;
  // Rotate Y
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  const x2 = p.x * cy + z1 * sy;
  const z2 = -p.x * sy + z1 * cy;
  // Rotate Z
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);
  return {
    x: x2 * cz - y1 * sz,
    y: x2 * sz + y1 * cz,
    z: z2,
  };
}

const CUBE_VERTS: Vec3[] = [
  { x: -1, y: -1, z: -1 },
  { x: 1, y: -1, z: -1 },
  { x: 1, y: 1, z: -1 },
  { x: -1, y: 1, z: -1 },
  { x: -1, y: -1, z: 1 },
  { x: 1, y: -1, z: 1 },
  { x: 1, y: 1, z: 1 },
  { x: -1, y: 1, z: 1 },
];

const CUBE_EDGES: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 0],
  [4, 5], [5, 6], [6, 7], [7, 4],
  [0, 4], [1, 5], [2, 6], [3, 7],
];

const OCTA_VERTS: Vec3[] = [
  { x: 0, y: -1.35, z: 0 }, // 0 top
  { x: 1, y: 0, z: 0 },     // 1 right
  { x: 0, y: 0, z: 1 },     // 2 front
  { x: -1, y: 0, z: 0 },    // 3 left
  { x: 0, y: 0, z: -1 },    // 4 back
  { x: 0, y: 1.35, z: 0 },  // 5 bottom
];

const OCTA_FACES: [number, number, number][] = [
  [0, 1, 2],
  [0, 2, 3],
  [0, 3, 4],
  [0, 4, 1],
  [5, 2, 1],
  [5, 3, 2],
  [5, 4, 3],
  [5, 1, 4],
];

function draw3DPolyhedron(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  radius: number,
  rx: number,
  ry: number,
  rz: number,
  palette: [string, string, string],
  alpha: number,
  wireframeOnly = false
) {
  const transformed = OCTA_VERTS.map((v) => {
    const r = rotatePoint3D(v, rx, ry, rz);
    return { x: sx + r.x * radius, y: sy + r.y * radius, z: r.z };
  });

  ctx.save();
  ctx.globalAlpha = alpha;

  for (const [a, b, c] of OCTA_FACES) {
    const va = transformed[a];
    const vb = transformed[b];
    const vc = transformed[c];
    // 2D cross product for backface culling & directional lighting
    const cross = (vb.x - va.x) * (vc.y - va.y) - (vb.y - va.y) * (vc.x - va.x);
    if (!wireframeOnly && cross <= 0) continue;

    // Simple directional light from top-left-front
    const nx = (va.x + vb.x + vc.x) / 3 - sx;
    const ny = (va.y + vb.y + vc.y) / 3 - sy;
    const light = Math.max(0, Math.min(1, 0.55 - (nx * 0.4 + ny * 0.6) / Math.max(1, radius * 2)));

    ctx.beginPath();
    ctx.moveTo(va.x, va.y);
    ctx.lineTo(vb.x, vb.y);
    ctx.lineTo(vc.x, vc.y);
    ctx.closePath();

    if (!wireframeOnly) {
      ctx.fillStyle = light > 0.68 ? palette[0] : light > 0.36 ? palette[1] : palette[2];
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 0.7;
      ctx.stroke();
    } else {
      ctx.strokeStyle = palette[0];
      ctx.lineWidth = 1.15;
      ctx.stroke();
    }
  }
  ctx.restore();
}

function draw3DWireCube(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  radius: number,
  rx: number,
  ry: number,
  rz: number,
  strokeColor: string,
  nodeColor: string,
  alpha: number
) {
  const pts = CUBE_VERTS.map((v) => {
    const r = rotatePoint3D(v, rx, ry, rz);
    const localScale = 1 / (1 + r.z * 0.22);
    return {
      x: sx + r.x * radius * localScale,
      y: sy + r.y * radius * localScale,
    };
  });

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 1.25;
  ctx.shadowColor = strokeColor;
  ctx.shadowBlur = 10;
  ctx.beginPath();
  for (const [i, j] of CUBE_EDGES) {
    ctx.moveTo(pts[i].x, pts[i].y);
    ctx.lineTo(pts[j].x, pts[j].y);
  }
  ctx.stroke();

  ctx.fillStyle = nodeColor;
  for (const pt of pts) {
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function draw3DSakuraPetal(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  radius: number,
  rx: number,
  ry: number,
  rz: number,
  alpha: number
) {
  const scaleX = Math.max(0.24, Math.abs(Math.cos(ry)));
  const scaleY = Math.max(0.28, Math.abs(Math.cos(rx)));
  const flipLight = Math.cos(ry) * Math.cos(rx) >= 0;

  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(rz);
  ctx.scale(scaleX, scaleY);
  ctx.globalAlpha = alpha;

  const grad = ctx.createLinearGradient(0, -radius, 0, radius);
  if (flipLight) {
    grad.addColorStop(0, '#fff1f5');
    grad.addColorStop(0.5, '#f9a8d4');
    grad.addColorStop(1, '#f472b6');
  } else {
    grad.addColorStop(0, '#fbcfe8');
    grad.addColorStop(1, '#ec4899');
  }

  ctx.fillStyle = grad;
  ctx.shadowColor = 'rgba(244, 114, 182, 0.45)';
  ctx.shadowBlur = 6;

  ctx.beginPath();
  ctx.moveTo(0, radius * 0.9);
  ctx.bezierCurveTo(-radius * 0.95, radius * 0.3, -radius * 0.85, -radius * 0.85, -radius * 0.16, -radius * 0.9);
  ctx.lineTo(0, -radius * 0.62);
  ctx.lineTo(radius * 0.16, -radius * 0.9);
  ctx.bezierCurveTo(radius * 0.85, -radius * 0.85, radius * 0.95, radius * 0.3, 0, radius * 0.9);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function draw3DSnowflake(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  radius: number,
  rx: number,
  ry: number,
  rz: number,
  alpha: number
) {
  const scaleX = Math.max(0.32, Math.abs(Math.cos(ry)));
  const scaleY = Math.max(0.32, Math.abs(Math.cos(rx)));
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(rz);
  ctx.scale(scaleX, scaleY);
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = '#e0f2fe';
  ctx.shadowColor = 'rgba(56, 189, 248, 0.7)';
  ctx.shadowBlur = 7;
  ctx.lineWidth = Math.max(1, radius * 0.11);
  ctx.lineCap = 'round';

  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 3);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -radius);
    ctx.moveTo(0, -radius * 0.52);
    ctx.lineTo(-radius * 0.26, -radius * 0.74);
    ctx.moveTo(0, -radius * 0.52);
    ctx.lineTo(radius * 0.26, -radius * 0.74);
    ctx.stroke();
    ctx.restore();
  }

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(1.2, radius * 0.16), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawBokehOrb(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  radius: number,
  colorInner: string,
  colorOuter: string,
  alpha: number
) {
  ctx.save();
  ctx.globalAlpha = alpha;
  const grad = ctx.createRadialGradient(sx, sy, 0, sx, sy, radius);
  grad.addColorStop(0, colorInner);
  grad.addColorStop(0.45, colorOuter);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(sx, sy, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

interface KeyEffectOverlayProps {
  effect?: KeyVisualEffect | null;
  roleColor?: WorkspaceRoleColor | null;
  showRoleFrame?: boolean;
}

export function KeyEffectOverlay({
  effect,
  roleColor,
  showRoleFrame = true,
}: KeyEffectOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeEffect: KeyVisualEffect = effect || 'none';
  const has3DEffect = activeEffect !== 'none';
  const fxTheme = getKeyEffectTheme(activeEffect);
  const rTheme = getRoleTheme(roleColor || 'blue');

  useEffect(() => {
    if (!has3DEffect) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let mouseTargetX = 0;
    let mouseTargetY = 0;
    let mouseX = 0;
    let mouseY = 0;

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

    const onMouseMove = (e: MouseEvent) => {
      mouseTargetX = (e.clientX / Math.max(1, width) - 0.5) * 2;
      mouseTargetY = (e.clientY / Math.max(1, height) - 0.5) * 2;
    };

    window.addEventListener('resize', resize);
    window.addEventListener('mousemove', onMouseMove, { passive: true });

    const count = activeEffect === 'neon' ? 24 : activeEffect === 'aurora' ? 26 : 34;
    const particles: Particle3D[] = [];

    const spawnParticle = (initial = false): Particle3D => {
      const isRising = activeEffect === 'flame' || activeEffect === 'gold';
      const isFloating = activeEffect === 'aurora' || activeEffect === 'neon';
      const z = 140 + Math.random() * 560;
      const spreadX = width * 0.72;
      const spreadY = height * 0.65;
      const x = (Math.random() - 0.5) * spreadX * 2;
      let y = (Math.random() - 0.5) * spreadY * 2;
      if (!initial) {
        if (isRising) y = spreadY + 80;
        else if (!isFloating) y = -spreadY - 80;
      }
      const kind: 'main' | 'bokeh' = Math.random() < 0.32 ? 'bokeh' : 'main';
      return {
        x,
        y,
        z,
        vx: (Math.random() - 0.5) * (activeEffect === 'sakura' ? 0.55 : 0.35),
        vy: isRising
          ? -(0.45 + Math.random() * 0.85)
          : isFloating
            ? (Math.random() - 0.5) * 0.35
            : 0.45 + Math.random() * 0.85,
        vz: (Math.random() - 0.5) * 0.65,
        rx: Math.random() * Math.PI * 2,
        ry: Math.random() * Math.PI * 2,
        rz: Math.random() * Math.PI * 2,
        vrx: (Math.random() - 0.5) * 0.025,
        vry: (Math.random() - 0.5) * 0.028,
        vrz: (Math.random() - 0.5) * 0.02,
        size: kind === 'bokeh' ? 14 + Math.random() * 20 : 10 + Math.random() * 14,
        hueIdx: Math.floor(Math.random() * 3),
        phase: Math.random() * Math.PI * 2,
        kind,
      };
    };

    for (let i = 0; i < count; i++) {
      particles.push(spawnParticle(true));
    }

    const fov = 440;
    let time = 0;

    const render = () => {
      if (document.hidden) {
        animId = requestAnimationFrame(render);
        return;
      }

      time += 0.014;
      mouseX += (mouseTargetX - mouseX) * 0.05;
      mouseY += (mouseTargetY - mouseY) * 0.05;

      ctx.clearRect(0, 0, width, height);

      // Volumetric 3D Aurora Ribbon Curtains across top
      if (activeEffect === 'aurora') {
        ctx.save();
        for (let ribbon = 0; ribbon < 2; ribbon++) {
          const grad = ctx.createLinearGradient(0, 0, width, 160);
          if (ribbon === 0) {
            grad.addColorStop(0, 'rgba(6, 182, 212, 0.14)');
            grad.addColorStop(0.5, 'rgba(59, 130, 246, 0.15)');
            grad.addColorStop(1, 'rgba(139, 92, 246, 0.14)');
          } else {
            grad.addColorStop(0, 'rgba(16, 185, 129, 0.1)');
            grad.addColorStop(0.5, 'rgba(56, 189, 248, 0.12)');
            grad.addColorStop(1, 'rgba(217, 70, 239, 0.1)');
          }
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          for (let x = 0; x <= width; x += 60) {
            const wave =
              Math.sin(x * 0.0045 + time * (1.1 + ribbon * 0.4) + mouseX * 1.4) * 28 +
              Math.cos(x * 0.009 - time * 0.8) * 14;
            ctx.lineTo(x, 78 + ribbon * 26 + wave);
          }
          ctx.lineTo(width, 0);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }

      // Update particles in 3D space
      const boundX = width * 0.82;
      const boundY = height * 0.72;
      for (const p of particles) {
        p.x += p.vx + Math.sin(time + p.phase) * 0.25;
        p.y += p.vy;
        p.z += p.vz;
        p.rx += p.vrx;
        p.ry += p.vry;
        p.rz += p.vrz;

        if (p.z < 110) p.vz = Math.abs(p.vz);
        if (p.z > 740) p.vz = -Math.abs(p.vz);

        if (p.y > boundY + 110 || p.y < -boundY - 110 || p.x > boundX + 120 || p.x < -boundX - 120) {
          Object.assign(p, spawnParticle(false));
        }
      }

      // Depth sort (back to front)
      particles.sort((a, b) => b.z - a.z);

      for (const p of particles) {
        const scale = fov / (fov + p.z);
        const parallaxX = mouseX * (1 - scale) * -90;
        const parallaxY = mouseY * (1 - scale) * -60;
        const sx = width / 2 + p.x * scale + parallaxX;
        const sy = height / 2 + p.y * scale + parallaxY;
        const r = Math.max(2.5, p.size * scale);
        const depthAlpha = Math.max(0.14, Math.min(0.72, scale * 0.85));

        if (sx < -60 || sx > width + 60 || sy < -60 || sy > height + 60) continue;

        if (activeEffect === 'gold') {
          if (p.kind === 'bokeh') {
            drawBokehOrb(ctx, sx, sy, r * 1.4, 'rgba(254, 240, 138, 0.9)', 'rgba(245, 158, 11, 0.25)', depthAlpha * 0.65);
          } else {
            draw3DPolyhedron(ctx, sx, sy, r, p.rx, p.ry, p.rz, ['#fef9c3', '#f59e0b', '#b45309'], depthAlpha * 0.88);
          }
        } else if (activeEffect === 'sakura') {
          if (p.kind === 'bokeh') {
            drawBokehOrb(ctx, sx, sy, r * 1.3, 'rgba(255, 228, 238, 0.85)', 'rgba(244, 114, 182, 0.22)', depthAlpha * 0.55);
          } else {
            draw3DSakuraPetal(ctx, sx, sy, r * 1.1, p.rx, p.ry, p.rz, depthAlpha * 0.9);
          }
        } else if (activeEffect === 'snow') {
          if (p.kind === 'bokeh') {
            drawBokehOrb(ctx, sx, sy, r * 1.3, 'rgba(255, 255, 255, 0.9)', 'rgba(56, 189, 248, 0.25)', depthAlpha * 0.6);
          } else {
            draw3DSnowflake(ctx, sx, sy, r * 1.15, p.rx, p.ry, p.rz, depthAlpha * 0.88);
          }
        } else if (activeEffect === 'neon') {
          const stroke = p.hueIdx === 0 ? '#22d3ee' : p.hueIdx === 1 ? '#e879f9' : '#818cf8';
          const node = p.hueIdx === 0 ? '#cffafe' : '#fae8ff';
          if (p.kind === 'bokeh') {
            drawBokehOrb(ctx, sx, sy, r * 1.4, node, `${stroke}44`, depthAlpha * 0.55);
          } else {
            draw3DWireCube(ctx, sx, sy, r * 1.2, p.rx, p.ry, p.rz, stroke, node, depthAlpha * 0.78);
          }
        } else if (activeEffect === 'aurora') {
          const palettes: [string, string, string][] = [
            ['#a5f3fc', '#06b6d4', '#1d4ed8'],
            ['#ddd6fe', '#8b5cf6', '#4338ca'],
            ['#a7f3d0', '#10b981', '#0284c7'],
          ];
          if (p.kind === 'bokeh') {
            drawBokehOrb(ctx, sx, sy, r * 1.6, 'rgba(165, 243, 252, 0.75)', 'rgba(99, 102, 241, 0.22)', depthAlpha * 0.55);
          } else {
            draw3DPolyhedron(ctx, sx, sy, r * 1.05, p.rx, p.ry, p.rz, palettes[p.hueIdx], depthAlpha * 0.72);
          }
        } else if (activeEffect === 'flame') {
          if (p.kind === 'bokeh') {
            drawBokehOrb(ctx, sx, sy, r * 1.5, 'rgba(254, 240, 138, 0.92)', 'rgba(234, 88, 12, 0.35)', depthAlpha * 0.75);
          } else {
            draw3DPolyhedron(ctx, sx, sy, r * 0.85, p.rx, p.ry, p.rz, ['#fef08a', '#f97316', '#dc2626'], depthAlpha * 0.88);
          }
        }
      }

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('mousemove', onMouseMove);
    };
  }, [activeEffect, has3DEffect]);

  if (!has3DEffect && !showRoleFrame) return null;

  return (
    <>
      {/* 1. True 3D Depth-Projected Canvas (when user has a VIP 3D Effect) */}
      {has3DEffect && (
        <canvas
          ref={canvasRef}
          className="fixed inset-0 z-[54] pointer-events-none select-none"
          aria-hidden="true"
        />
      )}

      {/* 2. Sleek Top Luminous Bar (VIP 3D Effect OR Active Role Color) */}
      {has3DEffect ? (
        <div
          className={`fixed top-0 left-0 right-0 h-[3px] z-[62] pointer-events-none ${fxTheme.topBarClass}`}
        />
      ) : (
        showRoleFrame && (
          <div
            className="fixed top-0 left-0 right-0 h-[2px] z-[62] pointer-events-none"
            style={{
              background: `linear-gradient(90deg, ${rTheme.c2}, ${rTheme.c1}, #ffffff, ${rTheme.c3}, ${rTheme.c2})`,
              backgroundSize: '240% 100%',
              animation: 'emsShimmer 4.5s ease infinite',
            }}
          />
        )
      )}

      {/* 3. Role-Colored Sparkling Perimeter Frame (Glinting Edges + Twinkling Corner Diamonds) */}
      {showRoleFrame && (
        <div
          className="fixed inset-0 z-[56] pointer-events-none select-none overflow-hidden"
          aria-hidden="true"
        >
          {/* Subtle glowing perimeter border matching the Role's exact color */}
          <div
            className="absolute inset-0"
            style={{
              boxShadow: has3DEffect
                ? `inset 0 0 0 2px rgba(${rTheme.glowRgb}, 0.45), inset 0 0 26px -4px rgba(${rTheme.glowRgb}, 0.35)`
                : `inset 0 0 0 1.5px rgba(${rTheme.glowRgb}, 0.28), inset 0 0 16px -6px rgba(${rTheme.glowRgb}, 0.22)`,
            }}
          />

          {/* Top & Bottom Sparkling Traveling Light Beams */}
          <div
            className="ems-edge-glide-x absolute top-0 left-0 right-0 h-[2.5px]"
            style={{
              background: `linear-gradient(90deg, transparent 10%, ${rTheme.c1} 45%, #ffffff 50%, ${rTheme.c3} 55%, transparent 90%)`,
              boxShadow: `0 0 12px rgba(${rTheme.glowRgb}, 0.8)`,
            }}
          />
          <div
            className="ems-edge-glide-x absolute bottom-0 left-0 right-0 h-[2.5px]"
            style={{
              animationDelay: '2.4s',
              background: `linear-gradient(90deg, transparent 10%, ${rTheme.c3} 45%, #ffffff 50%, ${rTheme.c1} 55%, transparent 90%)`,
              boxShadow: `0 0 12px rgba(${rTheme.glowRgb}, 0.8)`,
            }}
          />

          {/* Left & Right Sparkling Traveling Light Beams */}
          <div
            className="ems-edge-glide-y absolute top-0 bottom-0 left-0 w-[2.5px]"
            style={{
              animationDelay: '1.1s',
              background: `linear-gradient(180deg, transparent 10%, ${rTheme.c1} 45%, #ffffff 50%, ${rTheme.c2} 55%, transparent 90%)`,
              boxShadow: `0 0 12px rgba(${rTheme.glowRgb}, 0.75)`,
            }}
          />
          <div
            className="ems-edge-glide-y absolute top-0 bottom-0 right-0 w-[2.5px]"
            style={{
              animationDelay: '3.5s',
              background: `linear-gradient(180deg, transparent 10%, ${rTheme.c2} 45%, #ffffff 50%, ${rTheme.c1} 55%, transparent 90%)`,
              boxShadow: `0 0 12px rgba(${rTheme.glowRgb}, 0.75)`,
            }}
          />

          {/* Twinkling 4-Point Sparkle Stars at Corners (Role-colored) */}
          {[
            { pos: 'top-2 right-2', delay: '0s', size: has3DEffect ? 16 : 12 },
            { pos: 'bottom-2 right-2', delay: '1.2s', size: has3DEffect ? 14 : 11 },
            { pos: 'bottom-2 left-2', delay: '0.6s', size: has3DEffect ? 14 : 11 },
          ].map((star, idx) => (
            <span
              key={idx}
              className={`ems-star-twinkle absolute ${star.pos} leading-none`}
              style={{
                fontSize: `${star.size}px`,
                color: rTheme.c1,
                textShadow: `0 0 10px rgba(${rTheme.glowRgb}, 0.95), 0 0 4px #ffffff`,
                animationDelay: star.delay,
              }}
            >
              ✦
            </span>
          ))}
        </div>
      )}
    </>
  );
}
