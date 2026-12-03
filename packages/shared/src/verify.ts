import {
  Draws,
  fairBlock,
  fairDraws,
  hashSeed,
  newDeck,
  roundClientSeed,
  shuffledShoe,
} from './fair';
import { pocketColor, spinRoulette } from './games/roulette';
import { SLOT_MACHINES, playSlots } from './games/slots';
import { BJ_DECKS } from './games/blackjack';
import { BAC_DECKS, bacPlayCards } from './games/baccarat';
import { gameById } from './games/catalog';
import { DICE_SIDES } from './games/dice';
import { WHEELS, WHEEL_RISKS, WHEEL_RISK_NAMES } from './games/wheel';
import { PLINKO_MAX_ROWS } from './games/plinko';
import { CRASH_MAX, crashPoint } from './games/crash';
import { MINES_TILES } from './games/mines';

/**
 * Vérificateurs de la page « Vérifier une partie » : à partir des graines et du nonce, chaque jeu recalcule son
 * tirage avec exactement le code utilisé par le serveur. Chaque jeu ajoute le sien ici.
 */
export interface VerifyLine {
  label: string;
  value: string;
}

export interface Verifier {
  id: string;
  label: string;
  /** Table partagée : la graine client est publique (`jeu-n° de manche`) et le nonce vaut 0. */
  shared?: boolean;
  run: (draws: Draws) => VerifyLine[];
}

const CARD_ORDER = newDeck();

export const VERIFIERS: Verifier[] = [
  {
    id: 'entier',
    label: 'Entiers bruts (32 bits)',
    run: (d) => [
      { label: '8 premiers entiers', value: Array.from({ length: 8 }, () => d.u32()).join(' ') },
    ],
  },
  {
    id: 'roulette',
    label: 'Roulette européenne',
    run: (d) => {
      const n = spinRoulette(d);
      return [{ label: 'Case tirée', value: `${n} (${pocketColor(n)})` }];
    },
  },
  {
    id: 'roulette-live',
    label: 'Roulette en direct (manche partagée)',
    shared: true,
    run: (d) => {
      const n = spinRoulette(d);
      return [{ label: 'Case tirée', value: `${n} (${pocketColor(n)})` }];
    },
  },
  ...Object.values(SLOT_MACHINES).map((m): Verifier => ({
    id: m.id,
    label: `Machine à sous ${gameById(m.id)?.name ?? m.id}`,
    run: (d) => {
      const { outcome, payout } = playSlots(m, { lineBet: 1 }, d);
      const name = (id: string) => m.symbols.find((x) => x.id === id)?.name ?? id;
      return [
        ...outcome.spins.map((s, i) => ({
          label: i === 0 ? 'Tour payant' : `Tour gratuit ${i}`,
          value: `arrêts ${s.stops.join(' ')} · ${[0, 1, 2]
            .map((r) => s.grid.map((col) => name(col[r]!)).join(' | '))
            .join(' / ')}`,
        })),
        { label: 'Gain pour 1 jeton par ligne', value: String(payout) },
      ];
    },
  })),
  {
    id: 'blackjack',
    label: 'Blackjack (sabot de 6 jeux)',
    run: (d) => {
      const shoe = shuffledShoe(d, BJ_DECKS);
      return [
        {
          label: 'Donne',
          value: `toi ${shoe[0]} ${shoe[2]} · banque ${shoe[1]} (cachée ${shoe[3]})`,
        },
        { label: 'Cartes suivantes, dans l’ordre', value: shoe.slice(4, 30).join(' ') },
      ];
    },
  },
  {
    id: 'blackjack-live',
    label: 'Blackjack en direct (manche partagée)',
    shared: true,
    run: (d) => {
      const shoe = shuffledShoe(d, BJ_DECKS);
      return [
        {
          label: 'Sabot, dans l’ordre',
          value: shoe.slice(0, 60).join(' '),
        },
        {
          label: 'Distribution',
          value:
            'une carte à chaque place occupée (de la 1re à la 5e), la carte visible de la banque, une 2e carte à chaque place, la carte cachée, puis les cartes demandées, place par place, et enfin celles de la banque',
        },
      ];
    },
  },
  ...(['poker-cash', 'poker-sng'] as const).map((id): Verifier => ({
    id,
    label:
      id === 'poker-cash' ? 'Poker, tables (main partagée)' : 'Poker, Sit & Go (main partagée)',
    shared: true,
    run: (d) => {
      const deck = d.shuffle(newDeck());
      return [
        { label: 'Paquet mélangé, dans l’ordre', value: deck.join(' ') },
        {
          label: 'Distribution',
          value:
            'une carte à chaque joueur en partant de la petite blind (dans le sens des places), deux fois ; puis le flop (3 cartes), le tournant et la rivière, sans carte brûlée',
        },
      ];
    },
  })),
  {
    id: 'video-poker',
    label: 'Vidéo poker (52 cartes)',
    run: (d) => {
      const deck = d.shuffle(newDeck());
      return [
        { label: 'Main servie', value: deck.slice(0, 5).join(' ') },
        { label: 'Cartes de remplacement, dans l’ordre', value: deck.slice(5, 10).join(' ') },
      ];
    },
  },
  {
    id: 'baccarat',
    label: 'Baccarat (sabot de 8 jeux)',
    run: (d) => {
      const o = bacPlayCards(shuffledShoe(d, BAC_DECKS));
      const winner = { player: 'joueur', banker: 'banque', tie: 'égalité' }[o.winner];
      return [
        { label: 'Joueur', value: `${o.player.join(' ')} → ${o.playerTotal}` },
        { label: 'Banque', value: `${o.banker.join(' ')} → ${o.bankerTotal}` },
        { label: 'Résultat', value: winner },
      ];
    },
  },
  {
    id: 'dice',
    label: 'Dés (0,00 à 99,99)',
    run: (d) => {
      const roll = d.int(DICE_SIDES);
      return [{ label: 'Tirage', value: (roll / 100).toFixed(2).replace('.', ',') }];
    },
  },
  {
    id: 'wheel',
    label: 'Roue',
    run: (d) => {
      // Les mêmes entiers servent aux trois roues : la case dépend du nombre de cases de la roue choisie.
      const buf: number[] = [];
      const at = (k: number) => {
        while (buf.length <= k) buf.push(d.u32());
        return buf[k]!;
      };
      return WHEEL_RISKS.map((risk) => {
        const w = WHEELS[risk];
        let k = 0;
        const i = new Draws(() => at(k++)).int(w.length);
        return {
          label: `Risque ${WHEEL_RISK_NAMES[risk].toLowerCase()} (${w.length} cases)`,
          value: `case ${i} → ×${(w[i]! / 10).toLocaleString('fr-FR')}`,
        };
      });
    },
  },
  {
    id: 'plinko',
    label: 'Plinko',
    run: (d) => {
      // Une direction par rangée ; avec moins de 16 rangées, seules les premières servent.
      const path = Array.from({ length: PLINKO_MAX_ROWS }, () => d.int(2));
      return [
        {
          label: 'Directions (G gauche, D droite)',
          value: path.map((b) => (b ? 'D' : 'G')).join(' '),
        },
        {
          label: 'Case d’arrivée selon le nombre de rangées',
          value: [8, 10, 12, 14, 16]
            .map((n) => `${n} : ${path.slice(0, n).reduce((a, b) => a + b, 0)}`)
            .join(' · '),
        },
      ];
    },
  },
  {
    id: 'crash',
    label: 'Crash',
    run: (d) => {
      const c = crashPoint(d);
      const x = (m: number) =>
        `×${(m / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2 })}`;
      return [
        {
          label: 'Point de crash',
          value:
            c >= CRASH_MAX
              ? `${x(CRASH_MAX)} (plafond atteint : encaissé à ×1 000)`
              : `${x(Math.max(100, c))}${c < 100 ? ' (crash immédiat)' : ''}`,
        },
      ];
    },
  },
  {
    id: 'mines',
    label: 'Mines (grille 5 × 5)',
    run: (d) => {
      // Cases numérotées de 1 à 25, ligne par ligne ; les m premières de l'ordre mélangé sont piégées.
      const order = d.shuffle(Array.from({ length: MINES_TILES }, (_, i) => i)).map((i) => i + 1);
      return [
        { label: 'Ordre mélangé des cases', value: order.join(' ') },
        ...[1, 3, 5, 10, 24].map((m) => ({
          label: `Mines avec ${m} mine${m > 1 ? 's' : ''}`,
          value: order
            .slice(0, m)
            .sort((a, b) => a - b)
            .join(' '),
        })),
      ];
    },
  },
  {
    id: 'cartes',
    label: 'Jeu de 52 cartes mélangé',
    run: (d) => [{ label: 'Ordre des cartes', value: d.shuffle(CARD_ORDER).join(' ') }],
  },
];

export interface VerifyInput {
  serverSeed: string;
  clientSeed: string;
  nonce: number;
  game: string;
  /** Empreinte publiée avant la partie (facultative) : comparée à SHA-256(graine serveur). */
  expectedHash?: string;
}

export interface VerifyResult {
  hash: string;
  /** Null si aucune empreinte attendue n'a été fournie. */
  hashMatches: boolean | null;
  lines: VerifyLine[];
  /** Premier bloc HMAC en hexadécimal, pour une vérification à la main. */
  firstBlock: string;
}

export function verify(input: VerifyInput): VerifyResult {
  const v = VERIFIERS.find((x) => x.id === input.game);
  if (!v) throw new Error(`jeu inconnu : ${input.game}`);
  const hash = hashSeed(input.serverSeed);
  const expected = input.expectedHash?.trim().toLowerCase();
  return {
    hash,
    hashMatches: expected ? expected === hash : null,
    lines: v.run(fairDraws(input.serverSeed, input.clientSeed, input.nonce)),
    firstBlock: Array.from(fairBlock(input.serverSeed, input.clientSeed, input.nonce, 0), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join(''),
  };
}

/** Graine client et nonce d'une manche de table partagée. */
export function sharedRoundInputs(game: string, roundId: number): { clientSeed: string; nonce: 0 } {
  return { clientSeed: roundClientSeed(game, roundId), nonce: 0 };
}
