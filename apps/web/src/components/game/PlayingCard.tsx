import type { Card } from '@casino/shared';

const SUIT: Record<string, { symbol: string; name: string; red: boolean }> = {
  s: { symbol: '♠', name: 'pique', red: false },
  h: { symbol: '♥', name: 'cœur', red: true },
  d: { symbol: '♦', name: 'carreau', red: true },
  c: { symbol: '♣', name: 'trèfle', red: false },
};
const RANK: Record<string, { short: string; name: string }> = {
  A: { short: 'A', name: 'As' },
  K: { short: 'R', name: 'Roi' },
  Q: { short: 'D', name: 'Dame' },
  J: { short: 'V', name: 'Valet' },
  T: { short: '10', name: '10' },
};

/** Nom d'une carte en toutes lettres : « Roi de cœur », « 7 de pique ». */
export function cardName(c: Card): string {
  const r = RANK[c[0]!]?.name ?? c[0]!;
  return `${r} de ${SUIT[c[1]!]!.name}`;
}

const SIZES = {
  sm: 'h-16 w-11 text-sm',
  md: 'h-24 w-16 text-lg sm:h-28 sm:w-20 sm:text-xl',
};

/** Carte à jouer (ou dos de carte si `card` est null). Rouge : #B3261E sur blanc, contraste AA. */
export function PlayingCard({
  card,
  size = 'md',
  animate = true,
  delay = 0,
  highlight = false,
}: {
  card: Card | null;
  size?: keyof typeof SIZES;
  animate?: boolean;
  delay?: number;
  highlight?: boolean;
}) {
  const cls = `relative grid shrink-0 select-none rounded-lg outline outline-1 outline-ink/30 ${SIZES[size]} ${
    animate ? 'animate-deal motion-reduce:animate-none' : ''
  } ${highlight ? 'ring-4 ring-brass' : ''}`;
  const style = animate && delay ? { animationDelay: `${delay}ms` } : undefined;
  if (!card)
    return (
      <div
        role="img"
        aria-label="Carte cachée"
        className={`${cls} border-4 border-white bg-brick bg-[repeating-linear-gradient(45deg,transparent_0_5px,rgba(239,190,79,.55)_5px_7px),repeating-linear-gradient(-45deg,transparent_0_5px,rgba(239,190,79,.55)_5px_7px)]`}
        style={style}
      />
    );
  const suit = SUIT[card[1]!]!;
  const rank = RANK[card[0]!]?.short ?? card[0]!;
  return (
    <div
      role="img"
      aria-label={cardName(card)}
      className={`${cls} bg-white font-extrabold ${suit.red ? 'text-[#B3261E]' : 'text-ink'}`}
      style={style}
    >
      <span className="absolute left-1 top-0.5 leading-none" aria-hidden>
        {rank}
        <br />
        {suit.symbol}
      </span>
      <span className="m-auto text-[1.8em] leading-none" aria-hidden>
        {suit.symbol}
      </span>
    </div>
  );
}
