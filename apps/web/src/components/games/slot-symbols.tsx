import {
  Anchor,
  Apple,
  Bell,
  Cherry,
  Citrus,
  CircleDot,
  Clover,
  Coins,
  Disc3,
  Fish,
  Gem,
  Grape,
  LifeBuoy,
  Moon,
  Orbit,
  Rocket,
  Satellite,
  Shell,
  Shrimp,
  Sparkles,
  Star,
  Sun,
  Waves,
  type LucideIcon,
} from 'lucide-react';

/** Apparence de chaque symbole : icône (trait noir) sur une pastille de couleur. */
export const SYMBOL_LOOK: Record<string, { Icon: LucideIcon; bg: string }> = {
  cerise: { Icon: Cherry, bg: 'bg-coral' },
  citron: { Icon: Citrus, bg: 'bg-banana' },
  raisin: { Icon: Grape, bg: 'bg-lilac' },
  pomme: { Icon: Apple, bg: 'bg-mint' },
  cloche: { Icon: Bell, bg: 'bg-peach' },
  trefle: { Icon: Clover, bg: 'bg-felt' },
  etoile: { Icon: Star, bg: 'bg-banana' },
  diamant: { Icon: Gem, bg: 'bg-sky' },

  coquillage: { Icon: Shell, bg: 'bg-peach' },
  poisson: { Icon: Fish, bg: 'bg-sky' },
  ancre: { Icon: Anchor, bg: 'bg-white' },
  vague: { Icon: Waves, bg: 'bg-mint' },
  crevette: { Icon: Shrimp, bg: 'bg-coral' },
  tresor: { Icon: Coins, bg: 'bg-banana' },
  perle: { Icon: CircleDot, bg: 'bg-lilac' },
  bouee: { Icon: LifeBuoy, bg: 'bg-coral' },

  lune: { Icon: Moon, bg: 'bg-white' },
  soleil: { Icon: Sun, bg: 'bg-banana' },
  satellite: { Icon: Satellite, bg: 'bg-sky' },
  planete: { Icon: Orbit, bg: 'bg-mint' },
  fusee: { Icon: Rocket, bg: 'bg-coral' },
  'trou-noir': { Icon: Disc3, bg: 'bg-lilac' },
  galaxie: { Icon: Sparkles, bg: 'bg-peach' },
};

export function SymbolIcon({ id, className = 'h-8 w-8' }: { id: string; className?: string }) {
  const look = SYMBOL_LOOK[id];
  if (!look) return null;
  const { Icon } = look;
  return <Icon className={className} strokeWidth={2.5} aria-hidden />;
}
