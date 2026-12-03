/**
 * Retour au joueur du blackjack par simulation (stratégie de base), pour documenter la valeur du catalogue.
 * Usage : npx tsx scripts/blackjack-rtp.ts [mains=10000000] [graine]
 * Résultat publié (docs/DOD.md) : 8 × 10 millions de mains, 99,62 % ± 0,03 % (2 écarts types).
 *
 * Le mélange utilise ici un générateur rapide (xorshift64*) au lieu du HMAC équitable : seules les règles
 * (identiques à celles du serveur) comptent pour l'espérance. Seules les 80 premières cartes sont mélangées :
 * une manche n'en utilise jamais autant.
 */
import { newDeck, type Card } from '../src/fair';
import {
  basicStrategy,
  bjAct,
  bjDealFromShoe,
  bjLegal,
  bjPayout,
  bjStaked,
} from '../src/games/blackjack';

const N = Number(process.argv[2] ?? 10_000_000);
let x = BigInt(process.argv[3] ?? '88172645463325252');
const M = 0xffffffffffffffffn;
const rnd = () => {
  x ^= x >> 12n;
  x ^= (x << 25n) & M;
  x ^= x >> 27n;
  return Number(((x * 2685821657736338717n) & M) >> 11n) / 2 ** 53;
};
const base: Card[] = [];
for (let i = 0; i < 6; i++) base.push(...newDeck());
let net = 0;
let sq = 0;
for (let i = 0; i < N; i++) {
  const shoe = base.slice();
  for (let k = 0; k < 80; k++) {
    const j = k + Math.floor(rnd() * (shoe.length - k));
    [shoe[k], shoe[j]] = [shoe[j]!, shoe[k]!];
  }
  const s = bjDealFromShoe({ amount: 2 }, shoe);
  while (s.phase !== 'done')
    bjAct(s, basicStrategy(s.hands[s.active]!.cards, s.dealer[0]!, bjLegal(s)));
  const r = (bjPayout(s) - bjStaked(s)) / 2;
  net += r;
  sq += r * r;
}
const m = net / N;
console.log(
  JSON.stringify({ mains: N, rtp: 1 + m, ecartType: Math.sqrt(sq / N - m * m) / Math.sqrt(N) }),
);
