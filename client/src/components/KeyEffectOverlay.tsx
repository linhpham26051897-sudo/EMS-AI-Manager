import React from 'react';
import type { KeyVisualEffect } from '../types/ems';
import { getKeyEffectTheme } from '../utils/keyEffects';

const PARTICLES = [
  { left: '6%', delay: '0s', dur: '11s', size: 10 },
  { left: '16%', delay: '2.4s', dur: '13s', size: 8 },
  { left: '28%', delay: '1.1s', dur: '10s', size: 12 },
  { left: '41%', delay: '4.2s', dur: '14s', size: 9 },
  { left: '53%', delay: '0.6s', dur: '12s', size: 11 },
  { left: '66%', delay: '3.3s', dur: '11.5s', size: 8 },
  { left: '78%', delay: '1.8s', dur: '13.5s', size: 10 },
  { left: '89%', delay: '5.1s', dur: '12.5s', size: 9 },
  { left: '95%', delay: '2.9s', dur: '10.5s', size: 7 },
];

export function KeyEffectOverlay({ effect }: { effect?: KeyVisualEffect | null }) {
  if (!effect || effect === 'none') return null;
  const theme = getKeyEffectTheme(effect);

  return (
    <>
      {/* Sleek animated 3px glowing top ribbon — zero distraction, high luxury feel */}
      <div
        className={`fixed top-0 left-0 right-0 h-[3px] z-[60] pointer-events-none ${theme.topBarClass}`}
      />

      {/* Ambient non-intrusive particle layer */}
      <div className="fixed inset-0 z-[55] pointer-events-none overflow-hidden select-none">
        {effect === 'sakura' &&
          PARTICLES.map((p, idx) => (
            <span
              key={idx}
              className="ems-particle-fall absolute -top-6 text-pink-400/75 drop-shadow-xs"
              style={{
                left: p.left,
                fontSize: `${p.size + 4}px`,
                animationDelay: p.delay,
                animationDuration: p.dur,
              }}
            >
              ✿
            </span>
          ))}

        {effect === 'snow' &&
          PARTICLES.map((p, idx) => (
            <span
              key={idx}
              className="ems-particle-fall absolute -top-6 text-sky-300/80 drop-shadow-xs"
              style={{
                left: p.left,
                fontSize: `${p.size + 3}px`,
                animationDelay: p.delay,
                animationDuration: p.dur,
              }}
            >
              ❄
            </span>
          ))}

        {effect === 'gold' &&
          PARTICLES.map((p, idx) => (
            <span
              key={idx}
              className="ems-particle-float absolute bottom-0 text-amber-400/75"
              style={{
                left: p.left,
                fontSize: `${p.size + 2}px`,
                animationDelay: p.delay,
                animationDuration: p.dur,
              }}
            >
              ✦
            </span>
          ))}

        {effect === 'flame' &&
          PARTICLES.map((p, idx) => (
            <span
              key={idx}
              className="ems-particle-float absolute bottom-0 rounded-full bg-gradient-to-t from-orange-500 to-amber-300 opacity-65 blur-[0.5px]"
              style={{
                left: p.left,
                width: `${Math.max(4, p.size - 4)}px`,
                height: `${Math.max(4, p.size - 4)}px`,
                animationDelay: p.delay,
                animationDuration: p.dur,
              }}
            />
          ))}

        {effect === 'aurora' && (
          <div className="ems-aurora-glow absolute -top-24 left-1/4 right-1/4 h-44 rounded-full bg-gradient-to-r from-cyan-400/18 via-blue-500/15 to-violet-500/18 blur-3xl" />
        )}

        {effect === 'neon' && (
          <div className="ems-aurora-glow absolute -top-24 left-1/5 right-1/5 h-40 rounded-full bg-gradient-to-r from-fuchsia-500/18 via-violet-500/14 to-cyan-400/18 blur-3xl" />
        )}
      </div>
    </>
  );
}
