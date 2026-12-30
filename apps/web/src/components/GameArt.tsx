import type { ReactNode } from 'react';
import { WHEEL_ORDER, pocketColor } from '@casino/shared';
import { SymbolIcon } from './games/slot-symbols';

const BRICK = '#C23B28';
const BRASS = '#EFBE4F';
const PAPER = '#FBF5E8';
const INK = '#16213F';
const WOOD = '#7A4425';
const BLUE = '#2F62A8';
const LEAF = '#2FA374';

const at = (r: number, deg: number) => {
  const t = ((deg - 90) * Math.PI) / 180;
  return `${(r * Math.cos(t)).toFixed(2)} ${(r * Math.sin(t)).toFixed(2)}`;
};
/** Roue vue de dessus, découpée en secteurs de couleurs données. */
const Sectors = ({ colors, r }: { colors: readonly string[]; r: number }) => (
  <>
    {colors.map((c, i) => (
      <path
        key={i}
        fill={c}
        d={`M0 0L${at(r, (i * 360) / colors.length)}A${r} ${r} 0 0 1 ${at(r, ((i + 1) * 360) / colors.length)}Z`}
      />
    ))}
  </>
);
const POCKETS = WHEEL_ORDER.map((n) => ({ vert: LEAF, rouge: BRICK, noir: INK })[pocketColor(n)]);

const Roulette = () => (
  <g transform="translate(60 45)">
    <circle r="43" fill={WOOD} />
    <Sectors colors={POCKETS} r={38} />
    <circle r="24" fill={WOOD} />
    <circle r="19" fill="#96592F" />
    <path stroke={BRASS} strokeWidth="4" strokeLinecap="round" d="M-13 0H13M0-13V13" />
    <circle r="5" fill={BRASS} />
    <circle cx="25" cy="-18" r="4" fill="#FFF" />
  </g>
);
const Card = ({
  x,
  y,
  a = 0,
  t,
  red,
}: {
  x: number;
  y: number;
  a?: number;
  t?: string;
  red?: boolean;
}) => (
  <g transform={`translate(${x} ${y}) rotate(${a})`}>
    <rect x="-17" y="-24" width="34" height="48" rx="4" fill={t ? '#FFF' : BRICK} />
    {t ? (
      <text
        y="8"
        textAnchor="middle"
        fontFamily="Onest, sans-serif"
        fontWeight="800"
        fontSize="22"
        fill={red ? BRICK : INK}
      >
        {t}
      </text>
    ) : (
      <path fill={BRASS} d="M0-13l8 13l-8 13l-8-13Z" />
    )}
  </g>
);
const Chip = ({ x, y, c }: { x: number; y: number; c: string }) => (
  <g transform={`translate(${x} ${y})`}>
    <circle r="13" fill={c} />
    <circle r="11" fill="none" stroke={PAPER} strokeWidth="4" strokeDasharray="5.8 5.7" />
    <circle r="6" fill={PAPER} />
  </g>
);
const Stack = ({ x, y, n, c }: { x: number; y: number; n: number; c: string }) => (
  <>
    {Array.from({ length: n }, (_, i) => (
      <g key={i} transform={`translate(${x} ${y - i * 7})`}>
        <path fill={c} d="M-17 0v6c0 4 8 7 17 7s17-3 17-7V0Z" />
        <path fill={PAPER} d="M-4 7h8v6h-8Z" />
        <ellipse rx="17" ry="7" fill={c} />
        <ellipse rx="10" ry="4" fill={PAPER} />
      </g>
    ))}
  </>
);
const Die = ({ x, y, a, n }: { x: number; y: number; a: number; n: 3 | 5 }) => (
  <g transform={`translate(${x} ${y}) rotate(${a})`}>
    <rect x="-20" y="-20" width="40" height="40" rx="7" fill={BRICK} />
    <g fill="#FFF">
      <circle cx="-10" cy="-10" r="4" />
      <circle r="4" />
      <circle cx="10" cy="10" r="4" />
      {n === 5 && (
        <>
          <circle cx="10" cy="-10" r="4" />
          <circle cx="-10" cy="10" r="4" />
        </>
      )}
    </g>
  </g>
);

const ART: Record<string, ReactNode> = {
  roulette: <Roulette />,
  blackjack: (
    <>
      <Card x={46} y={46} a={-12} t="A" />
      <Card x={74} y={44} a={10} t="V" red />
    </>
  ),
  'video-poker': (
    <>
      <path
        fill={WOOD}
        d="M10 6h100a6 6 0 0 1 6 6v66a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6V12a6 6 0 0 1 6-6Z"
      />
      <path fill={INK} d="M12 14h96v46H12z" />
      {['10', 'V', 'D', 'R', 'A'].map((t, i) => (
        <g key={t}>
          <rect x={15.5 + i * 18} y="22" width="16" height="30" rx="2" fill="#FFF" />
          <text
            x={23.5 + i * 18}
            y="42"
            textAnchor="middle"
            fontFamily="Onest, sans-serif"
            fontWeight="800"
            fontSize="12"
            fill={BRICK}
          >
            {t}
          </text>
          <rect x={15.5 + i * 18} y="67" width="16" height="8" rx="2" fill={BRASS} />
        </g>
      ))}
    </>
  ),
  baccarat: (
    <>
      <Card x={19} y={46} a={-8} t="4" red />
      <Card x={45} y={46} a={6} t="5" />
      <Card x={78} y={46} a={-6} />
      <Card x={101} y={46} a={8} />
    </>
  ),
  crash: (
    <>
      <rect width="120" height="90" rx="6" fill={INK} />
      <path fill={BRASS} fillOpacity=".25" d="M8 80C48 78 74 62 88 30V80Z" />
      <path
        fill="none"
        stroke={BRASS}
        strokeWidth="5"
        strokeLinecap="round"
        d="M8 80C48 78 74 62 88 30"
      />
      <svg x="76" y="4" width="34" height="34" viewBox="0 0 48 48">
        <SymbolIcon id="fusee" className="" />
      </svg>
    </>
  ),
  mines: (
    <>
      {Array.from({ length: 12 }, (_, i) => (
        <rect
          key={i}
          x={5 + (i % 4) * 28}
          y={3 + Math.floor(i / 4) * 28}
          width="25"
          height="25"
          rx="4"
          fill={i === 5 ? '#BDE5CB' : i === 10 ? '#F6C5B5' : '#EEE1C3'}
        />
      ))}
      <svg x="36.5" y="34.5" width="18" height="18" viewBox="0 0 48 48">
        <SymbolIcon id="diamant" className="" />
      </svg>
      <circle cx="73" cy="73" r="7.5" fill={INK} />
      <path stroke={INK} strokeWidth="3" d="M78 68l5-5" />
    </>
  ),
  plinko: (
    <>
      {[3, 4, 5, 6].flatMap((n, r) =>
        Array.from({ length: n }, (_, i) => (
          <circle
            key={`${r}-${i}`}
            cx={60 + (i - (n - 1) / 2) * 18}
            cy={16 + r * 15}
            r="3"
            fill={PAPER}
          />
        )),
      )}
      <circle cx="69" cy="27" r="6.5" fill={BRASS} />
      {[BRICK, BRASS, PAPER, PAPER, BRASS, BRICK].map((c, i) => (
        <rect key={i} x={7 + i * 18} y="74" width="16" height="13" rx="2" fill={c} />
      ))}
    </>
  ),
  dice: (
    <>
      <Die x={40} y={52} a={-14} n={5} />
      <Die x={84} y={40} a={18} n={3} />
    </>
  ),
  wheel: (
    <g transform="translate(60 47)">
      <circle r="42" fill={BRASS} />
      <Sectors colors={[BRICK, PAPER, BLUE, PAPER, LEAF, PAPER, BRASS, PAPER]} r={37} />
      <circle r="9" fill={WOOD} />
      <path fill={PAPER} stroke={INK} strokeWidth="1.5" d="M-7-47H7L0-32Z" />
    </g>
  ),
  'roulette-live': (
    <>
      <Roulette />
      <Chip x={12} y={76} c={BRICK} />
      <Chip x={108} y={76} c={BLUE} />
      <Chip x={106} y={14} c={LEAF} />
      <Chip x={14} y={14} c={INK} />
    </>
  ),
  'blackjack-live': (
    <>
      <path fill={WOOD} d="M2 10H118C118 58 92 86 60 86S2 58 2 10Z" />
      <path fill={LEAF} d="M10 16H110C108 54 88 78 60 78S12 54 10 16Z" />
      <svg x="42" y="16" width="36" height="25" viewBox="0 0 120 90">
        <Card x={46} y={45} t="A" />
        <Card x={84} y={45} />
      </svg>
      {[
        [22, 32],
        [36, 54],
        [60, 64],
        [84, 54],
        [98, 32],
      ].map(([x, y], i) => (
        <circle
          key={i}
          cx={x}
          cy={y}
          r="7"
          fill={[BRICK, BRASS, PAPER, BLUE, INK][i]}
          stroke={PAPER}
          strokeWidth="2"
        />
      ))}
    </>
  ),
  'poker-cash': (
    <>
      <Stack x={34} y={72} n={7} c={BRICK} />
      <Stack x={88} y={72} n={4} c={BLUE} />
      <Stack x={61} y={78} n={2} c={INK} />
    </>
  ),
  'poker-sng': (
    <>
      <path
        fill="none"
        stroke={BRASS}
        strokeWidth="6"
        d="M38 16H22C22 36 32 42 42 44M82 16H98C98 36 88 42 78 44"
      />
      <path
        fill={BRASS}
        d="M36 6H84V30C84 48 74 56 65 58V70H80V78H40V70H55V58C46 56 36 48 36 30Z"
      />
      <path fill={WOOD} d="M34 76H86V86H34Z" />
      <text
        x="60"
        y="39"
        textAnchor="middle"
        fontFamily="Onest, sans-serif"
        fontWeight="800"
        fontSize="26"
        fill={WOOD}
      >
        1
      </text>
    </>
  ),
};

/** L'objet qui représente chaque jeu sur sa table. */
export const GameArt = ({ id, className }: { id: string; className?: string }) => (
  <svg className={className} viewBox="0 0 120 90" aria-hidden focusable="false">
    {ART[id]}
  </svg>
);

const CABINETS: Record<string, { body: string; dark: string; reels: string[] }> = {
  'slots-fruits': { body: '#C23B28', dark: '#8E2718', reels: ['cerise', 'citron', 'cerise'] },
  'slots-ocean': { body: '#1F6C8C', dark: '#134A62', reels: ['poisson', 'ancre', 'coquillage'] },
  'slots-space': { body: '#5A3F94', dark: '#3E2A6B', reels: ['planete', 'fusee', 'lune'] },
};

/** Machine à sous, debout contre le mur, trois rouleaux dans la vitre et le levier à droite. */
export function Cabinet({ id, className }: { id: string; className?: string }) {
  const c = CABINETS[id];
  if (!c) return null;
  return (
    <svg className={className} viewBox="0 0 240 210" aria-hidden focusable="false">
      <path fill={BRASS} d="M214 74h8v64h-22v-8h14Z" />
      <circle cx="218" cy="66" r="13" fill={PAPER} />
      <path fill={c.dark} d="M24 62C24 24 62 6 112 6S200 24 200 62V210H24Z" />
      <path fill={c.body} d="M32 64C32 32 68 14 112 14S192 32 192 64V210H32Z" />
      <path fill={BRASS} d="M50 58C54 38 80 28 112 28S170 38 174 58Z" />
      <path fill={BRASS} d="M38 68H186V146H38Z" />
      <path fill={PAPER} d="M45 75H89V139H45ZM93 75H131V139H93ZM135 75H179V139H135Z" />
      {c.reels.map((s, i) => (
        <svg key={i} x={48 + i * 45} y="88" width="38" height="38" viewBox="0 0 48 48">
          <SymbolIcon id={s} className="" />
        </svg>
      ))}
      <path fill={c.dark} d="M26 158H198V178H26Z" />
      <circle cx="58" cy="168" r="6" fill={PAPER} />
      <circle cx="80" cy="168" r="6" fill={PAPER} />
      <rect x="132" y="161" width="48" height="14" rx="4" fill={BRASS} />
      <path fill={c.dark} d="M62 190H162V210H62Z" />
    </svg>
  );
}
