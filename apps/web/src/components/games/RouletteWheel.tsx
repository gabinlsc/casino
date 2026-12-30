'use client';

import { WHEEL_ORDER, pocketColor } from '@casino/shared';

const FILL = { vert: '#22774A', rouge: '#C23B28', noir: '#16213F' } as const;
const HUB = {
  vert: 'bg-[#22774A] text-white',
  rouge: 'bg-brick text-white',
  noir: 'bg-ink text-white',
} as const;
const SECTOR = 360 / WHEEL_ORDER.length;

/** Position (degrés) du centre de la case `n`, depuis le haut, sens horaire. */
export const pocketAngle = (n: number): number =>
  (WHEEL_ORDER as readonly number[]).indexOf(n) * SECTOR;

/**
 * Cylindre de roulette en SVG. `rotation` (degrés, cumulée) tourne le cylindre : la case sous le repère du haut
 * est la case tirée.
 */
export function RouletteWheel({
  rotation,
  durationMs,
  result,
}: {
  rotation: number;
  durationMs: number;
  result: number | null;
}) {
  const r = 100;
  const sectors = WHEEL_ORDER.map((n, i) => {
    const a0 = ((i - 0.5) * SECTOR - 90) * (Math.PI / 180);
    const a1 = ((i + 0.5) * SECTOR - 90) * (Math.PI / 180);
    const p = (a: number, rr: number) => `${rr * Math.cos(a)} ${rr * Math.sin(a)}`;
    const mid = (i * SECTOR - 90) * (Math.PI / 180);
    return (
      <g key={n}>
        <path
          d={`M 0 0 L ${p(a0, r)} A ${r} ${r} 0 0 1 ${p(a1, r)} Z`}
          fill={FILL[pocketColor(n)]}
          stroke="#EFBE4F"
          strokeWidth="0.6"
        />
        <text
          x={86 * Math.cos(mid)}
          y={86 * Math.sin(mid)}
          fill="#fff"
          fontSize="8.5"
          fontWeight="700"
          textAnchor="middle"
          dominantBaseline="central"
          transform={`rotate(${i * SECTOR} ${86 * Math.cos(mid)} ${86 * Math.sin(mid)})`}
          fontFamily="Onest, sans-serif"
        >
          {n}
        </text>
      </g>
    );
  });
  return (
    <figure className="relative mx-auto aspect-square w-full max-w-[300px]">
      <svg viewBox="-110 -112 220 222" className="h-full w-full" aria-hidden>
        <circle r="109" fill="#7A4425" />
        <g
          style={{
            transform: `rotate(${rotation}deg)`,
            transition: `transform ${durationMs}ms cubic-bezier(0.12, 0.7, 0.18, 1)`,
          }}
        >
          {sectors}
          <circle r="62" fill="#96592F" stroke="#EFBE4F" strokeWidth="2" />
          <path stroke="#EFBE4F" strokeWidth="7" strokeLinecap="round" d="M-46 0H46M0-46V46" />
        </g>
        <path d="M -8 -112 L 8 -112 L 0 -96 Z" fill="#FBF5E8" stroke="#16213F" strokeWidth="1.5" />
      </svg>
      <figcaption
        className="absolute inset-0 grid place-items-center text-4xl font-bold"
        aria-live="polite"
      >
        {result !== null && (
          <span className="sr-only">
            Case tirée : {result} {pocketColor(result)}
          </span>
        )}
        <span
          aria-hidden
          className={`grid h-[72px] w-[72px] place-items-center rounded-full font-extrabold ${
            result === null ? 'bg-brass' : HUB[pocketColor(result)]
          }`}
        >
          {result}
        </span>
      </figcaption>
    </figure>
  );
}
