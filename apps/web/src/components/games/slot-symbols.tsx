import type { ReactNode } from 'react';

const R = '#C23B28';
const G = '#2F8F5B';
const Y = '#EFBE4F';
const O = '#E5813A';
const I = '#16213F';
const B = '#2F6FB5';
const V = '#6B4BA3';
const W = '#FFF';

/** Symboles des machines, dessinés en aplats (48 × 48). */
const ART: Record<string, ReactNode> = {
  cerise: (
    <>
      <path
        fill="none"
        stroke={G}
        strokeWidth="3.5"
        strokeLinecap="round"
        d="M15 30C17 18 24 10 34 7C33 16 34 22 34 28"
      />
      <path fill={G} d="M34 7C24 2 18 6 16 12C24 15 30 13 34 7Z" />
      <circle cx="14" cy="34" r="10" fill={R} />
      <circle cx="34" cy="35" r="10" fill={R} />
      <path
        fill={W}
        fillOpacity=".55"
        d="M8 32a6 6 0 0 1 5-5v3a4 4 0 0 0-2 3ZM28 33a6 6 0 0 1 5-5v3a4 4 0 0 0-2 3Z"
      />
    </>
  ),
  citron: (
    <>
      <path
        fill={Y}
        d="M4 30C6 14 22 6 34 9C38 10 42 6 44 8C46 10 41 14 42 19C44 32 32 43 18 42C12 42 9 45 6 43C4 41 6 37 4 30Z"
      />
      <path fill={W} fillOpacity=".5" d="M12 28C14 20 21 15 28 15v3C22 18 17 22 15 29Z" />
      <path fill={G} d="M34 9C34 3 28 1 23 3C24 8 28 11 34 9Z" />
    </>
  ),
  raisin: (
    <>
      <path fill="#7A4425" d="M22 3h4v9h-4z" />
      <path fill={G} d="M25 10C28 3 36 3 40 6C38 12 32 14 25 10Z" />
      <g fill={V}>
        <circle cx="13" cy="19" r="7" />
        <circle cx="24" cy="18" r="7" />
        <circle cx="35" cy="19" r="7" />
        <circle cx="18" cy="29" r="7" />
        <circle cx="30" cy="29" r="7" />
        <circle cx="24" cy="39" r="7" />
      </g>
      <g fill={W} fillOpacity=".45">
        <circle cx="11" cy="17" r="2" />
        <circle cx="22" cy="16" r="2" />
        <circle cx="33" cy="17" r="2" />
        <circle cx="16" cy="27" r="2" />
        <circle cx="28" cy="27" r="2" />
      </g>
    </>
  ),
  pomme: (
    <>
      <path fill="#7A4425" d="M22 6h4v10h-4z" />
      <path
        fill="#7DB548"
        d="M24 15C30 8 45 10 44 26C43 38 34 46 29 44Q24 42 19 44C14 46 5 38 4 26C3 10 18 8 24 15Z"
      />
      <path fill={G} d="M26 9C28 3 35 2 39 4C37 10 32 12 26 9Z" />
      <path fill={W} fillOpacity=".5" d="M9 26C9 20 12 17 17 17v3C14 20 12 23 12 26Z" />
    </>
  ),
  cloche: (
    <>
      <circle cx="24" cy="40" r="6" fill={R} />
      <path
        fill={Y}
        d="M24 4C35 4 38 13 38 22C38 30 40 32 44 36H4C8 32 10 30 10 22C10 13 13 4 24 4Z"
      />
      <path fill="#B98420" d="M4 33h40v5H4z" />
    </>
  ),
  trefle: (
    <>
      <path
        fill="none"
        stroke={G}
        strokeWidth="4"
        strokeLinecap="round"
        d="M24 25C25 34 28 40 33 44"
      />
      <path
        fill={G}
        d="M24 24C10 26 4 20 7 14C2 6 14 0 18 8C24 2 32 8 27 15C36 8 46 14 41 21C46 28 36 34 30 28C28 27 25 25 24 24Z"
      />
    </>
  ),
  etoile: (
    <path fill={Y} d="M24 2l6.5 14.5L46 18L34 28.5L37.5 44L24 36L10.5 44L14 28.5L2 18l15.5-1.5Z" />
  ),
  diamant: (
    <>
      <path fill={B} d="M12 6h24l10 13L24 44L2 19Z" />
      <path fill="#7DB2E3" d="M12 6h24l10 13H2Z" />
      <path fill="#C9E1F6" d="M24 6l9 13L24 44L15 19Z" />
    </>
  ),
  coquillage: (
    <>
      <path fill={O} d="M24 6C38 6 46 17 44 28L30 42H18L4 28C2 17 10 6 24 6Z" />
      <path
        fill="none"
        stroke="#FBE3CC"
        strokeWidth="2.5"
        d="M24 9v32M14 12l7 29M34 12l-7 29M7 21l12 20M41 21L29 41"
      />
      <path fill={R} d="M15 40h18v5H15z" />
    </>
  ),
  poisson: (
    <>
      <path fill={B} d="M2 24C9 11 26 9 35 20L46 12V36L35 28C26 39 9 37 2 24Z" />
      <path fill="#7DB2E3" d="M18 13C24 21 24 27 18 35C27 36 32 31 35 28V20C32 17 27 12 18 13Z" />
      <circle cx="11" cy="22" r="2.5" fill={W} />
    </>
  ),
  ancre: (
    <path
      fill={I}
      d="M24 2a7 7 0 0 1 3 13.3V18h8v5h-8v17C34 39 38 35 39 30l-4 1l6-10l5 10l-3-.5C42 40 34 46 24 46S6 40 5 30.5L2 31L7 21l6 10l-4-1c1 5 5 9 12 10V23h-8v-5h8v-2.7A7 7 0 0 1 24 2Zm0 4.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 0 0 0-5Z"
    />
  ),
  vague: (
    <>
      <path
        fill={B}
        d="M2 42V28C6 12 20 4 33 8C42 11 45 19 42 26C40 20 33 18 29 22C24 28 32 36 46 33v9Z"
      />
      <path
        fill="#C9E1F6"
        d="M33 8C42 11 45 19 42 26C40 20 33 18 29 22C30 15 26 11 19 9C24 7 29 7 33 8Z"
      />
    </>
  ),
  crevette: (
    <>
      <path
        fill={O}
        d="M40 6C22 2 6 12 6 26C6 38 16 44 28 42L30 47L36 40L31 34C22 36 17 31 18 25C19 19 28 17 36 19C42 18 44 10 40 6Z"
      />
      <path
        fill="none"
        stroke="#FBE3CC"
        strokeWidth="2.5"
        d="M9 18l10 5M6 28l12-1M12 38l8-6M24 7l2 12"
      />
      <circle cx="36" cy="11" r="2" fill={I} />
      <path fill="none" stroke={O} strokeWidth="2" strokeLinecap="round" d="M40 6L46 2M41 9L47 9" />
    </>
  ),
  tresor: (
    <>
      <path fill="#7A4425" d="M4 20C4 11 11 7 24 7S44 11 44 20v22H4Z" />
      <path fill={Y} d="M4 19h40v6H4zM10 8h5v34h-5zM33 8h5v34h-5z" />
      <path fill={Y} d="M19 19h10v12H19z" />
      <path fill={I} d="M22 23h4v5h-4z" />
    </>
  ),
  perle: (
    <>
      <path fill={V} d="M2 28C6 42 42 42 46 28L40 24H8Z" />
      <path fill="#A98BD0" d="M4 25C2 12 14 4 24 4S46 12 44 25L38 20Q24 12 10 20Z" />
      <circle cx="24" cy="25" r="9" fill={W} />
      <path fill="#DCE3F3" d="M24 34a9 9 0 0 0 8-13c0 6-4 10-12 12a9 9 0 0 0 4 1Z" />
    </>
  ),
  bouee: (
    <>
      <circle cx="24" cy="24" r="16" fill="none" stroke={R} strokeWidth="11" />
      <path
        fill="none"
        stroke={W}
        strokeWidth="11"
        d="M20 8.5a16 16 0 0 1 8 0M39.5 20a16 16 0 0 1 0 8M28 39.5a16 16 0 0 1-8 0M8.5 28a16 16 0 0 1 0-8"
      />
      <circle cx="24" cy="24" r="22" fill="none" stroke={I} strokeOpacity=".15" strokeWidth="1.5" />
    </>
  ),
  lune: (
    <>
      <path
        fill={Y}
        d="M30 3C16 3 6 12 6 25S17 46 30 45C36 44.5 40 42 42 39C28 40 20 33 20 23C20 14 24 7 30 3Z"
      />
      <g fill="#B98420">
        <circle cx="13" cy="25" r="3" />
        <circle cx="21" cy="37" r="2.5" />
      </g>
    </>
  ),
  soleil: (
    <>
      <path
        fill={O}
        d="M24 1l5 8 9-3 1 9 8 4-5 7 4 8-9 2-2 9-8-4-7 5-4-8-9-1 2-9-6-7 8-4 0-9 9 2Z"
      />
      <circle cx="24" cy="24" r="11" fill={Y} />
    </>
  ),
  satellite: (
    <>
      <path fill={B} d="M2 14L14 2l9 9L11 23ZM25 37L37 25l9 9L34 46Z" />
      <path fill="none" stroke="#C9E1F6" strokeWidth="2" d="M8 8l9 9M31 31l9 9" />
      <path fill={I} d="M16 24l8-8l8 8l-8 8Z" />
      <path fill={R} d="M33 9a6 6 0 0 1 6 6h-3a3 3 0 0 0-3-3Z" />
      <path fill="none" stroke={I} strokeWidth="3" d="M28 20l6-6" />
    </>
  ),
  planete: (
    <>
      <circle cx="24" cy="24" r="14" fill={O} />
      <path
        fill="#F3B07D"
        d="M11 20h26a14 14 0 0 0-2-5H13a14 14 0 0 0-2 5ZM10.5 28h27a14 14 0 0 1-3 5H13.5a14 14 0 0 1-3-5Z"
      />
      <path
        fill="none"
        stroke={I}
        strokeWidth="3.5"
        strokeLinecap="round"
        d="M11 29C1 36 4 40 15 36S46 17 43 12C41.5 10 38 11 35 13"
      />
    </>
  ),
  fusee: (
    <>
      <path fill={Y} d="M10 38C6 40 4 44 4 44s5-1 8-3l5-1-5-6Z" />
      <path fill={R} d="M14 24L4 28l8 4ZM24 34l-4 10l-4-8Z" />
      <path
        fill={W}
        stroke={I}
        strokeWidth="2"
        strokeLinejoin="round"
        d="M12 32C14 16 26 5 44 4C43 22 32 34 16 36Z"
      />
      <path fill={R} d="M34 6C38 4.5 41 4 44 4C44 7 43.5 10 42 14Z" />
      <circle cx="29" cy="19" r="5" fill={B} />
    </>
  ),
  'trou-noir': (
    <>
      <ellipse cx="24" cy="24" rx="22" ry="10" fill={O} transform="rotate(-18 24 24)" />
      <ellipse cx="24" cy="24" rx="17" ry="6" fill={Y} transform="rotate(-18 24 24)" />
      <circle cx="24" cy="24" r="11" fill={I} />
      <path fill="none" stroke={O} strokeWidth="4" d="M12 29C20 31 32 27 37 20" />
    </>
  ),
  galaxie: (
    <>
      <path
        fill="none"
        stroke={V}
        strokeWidth="6"
        strokeLinecap="round"
        d="M24 24C20 14 36 8 42 20C46 32 34 42 22 40M24 24C28 34 12 40 6 28C2 16 14 6 26 8"
      />
      <circle cx="24" cy="24" r="6" fill={Y} />
      <circle cx="9" cy="8" r="2.5" fill={Y} />
      <circle cx="40" cy="41" r="2.5" fill={Y} />
    </>
  ),
};

export function SymbolIcon({ id, className = 'h-8 w-8' }: { id: string; className?: string }) {
  const art = ART[id];
  if (!art) return null;
  return (
    <svg className={className} viewBox="0 0 48 48" aria-hidden focusable="false">
      {art}
    </svg>
  );
}
