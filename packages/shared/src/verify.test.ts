import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { fairDraws, newDeck, roundDraws, shuffledShoe, type Card } from './fair';
import { pkDeal } from './poker/holdem';
import { OCEAN, playSlots } from './games/slots';
import { bjDeal } from './games/blackjack';
import { vpDeal } from './games/video-poker';
import { bacBetSchema, playBaccarat } from './games/baccarat';
import { diceBetSchema, playDice } from './games/dice';
import { playWheel, wheelBetSchema } from './games/wheel';
import { playPlinko } from './games/plinko';
import { crashPoint } from './games/crash';
import { minesStart } from './games/mines';
import { VERIFIERS, sharedRoundInputs, verify } from './verify';

const SEED = 'f'.repeat(64);

describe('vérification d’une partie', () => {
  it('empreinte, bloc brut et tirages identiques au calcul du serveur', () => {
    const r = verify({ serverSeed: SEED, clientSeed: 'abc', nonce: 4, game: 'entier' });
    expect(r.hash).toBe(createHash('sha256').update(SEED).digest('hex'));
    expect(r.hashMatches).toBeNull();
    expect(r.firstBlock).toBe(createHmac('sha256', SEED).update('abc:4:0').digest('hex'));
    const d = fairDraws(SEED, 'abc', 4);
    expect(r.lines[0]!.value).toBe(Array.from({ length: 8 }, () => d.u32()).join(' '));
  });

  it('empreinte attendue : correspondance insensible à la casse et aux espaces', () => {
    const { hash } = verify({ serverSeed: SEED, clientSeed: 'a', nonce: 0, game: 'entier' });
    const ok = verify({
      serverSeed: SEED,
      clientSeed: 'a',
      nonce: 0,
      game: 'entier',
      expectedHash: ` ${hash.toUpperCase()} `,
    });
    expect(ok.hashMatches).toBe(true);
    const ko = verify({
      serverSeed: SEED,
      clientSeed: 'a',
      nonce: 0,
      game: 'entier',
      expectedHash: '00',
    });
    expect(ko.hashMatches).toBe(false);
  });

  it('cartes : le mélange vérifié est celui de la table partagée', () => {
    const r = verify({ serverSeed: SEED, game: 'cartes', ...sharedRoundInputs('poker', 12) });
    const cards = r.lines[0]!.value.split(' ');
    expect(new Set(cards).size).toBe(52);
    expect(cards).toEqual(roundDraws(SEED, 'poker', 12).shuffle(newDeck()));
  });

  it('jeu inconnu refusé ; chaque vérificateur a un identifiant unique', () => {
    expect(() => verify({ serverSeed: SEED, clientSeed: 'a', nonce: 0, game: 'nope' })).toThrow();
    expect(new Set(VERIFIERS.map((v) => v.id)).size).toBe(VERIFIERS.length);
  });
});

describe('vérificateurs des jeux', () => {
  it('roulette : la case affichée est celle du serveur', () => {
    const r = verify({ serverSeed: SEED, clientSeed: 'c', nonce: 3, game: 'roulette' });
    const n = fairDraws(SEED, 'c', 3).int(37);
    expect(r.lines[0]!.value.startsWith(`${n} (`)).toBe(true);
  });

  it('tables en direct : roulette et blackjack recalculés à partir du numéro de manche', () => {
    const rl = verify({
      serverSeed: SEED,
      game: 'roulette-live',
      ...sharedRoundInputs('roulette-live', 9),
    });
    expect(rl.lines[0]!.value.startsWith(`${roundDraws(SEED, 'roulette-live', 9).int(37)} (`)).toBe(
      true,
    );
    const bj = verify({
      serverSeed: SEED,
      game: 'blackjack-live',
      ...sharedRoundInputs('blackjack-live', 4),
    });
    expect(bj.lines[0]!.value.split(' ')).toEqual(
      shuffledShoe(roundDraws(SEED, 'blackjack-live', 4), 6).slice(0, 60),
    );
    expect(VERIFIERS.find((v) => v.id === 'blackjack-live')?.shared).toBe(true);
    // Poker : le paquet affiché redonne les cartes privées et le tableau de la main.
    for (const game of ['poker-cash', 'poker-sng'] as const) {
      const pk = verify({ serverSeed: SEED, game, ...sharedRoundInputs(game, 12) });
      const deck = roundDraws(SEED, game, 12).shuffle(newDeck());
      expect(pk.lines[0]!.value.split(' ')).toEqual(deck);
      const h = pkDeal(
        [
          { id: 'a', name: 'A', stack: 100 },
          null,
          { id: 'b', name: 'B', stack: 100 },
          { id: 'c', name: 'C', stack: 100 },
        ],
        2,
        { small: 1, big: 2 },
        pk.lines[0]!.value.split(' ') as Card[],
      );
      // Petite blind à la place 4 (c), puis a, puis b (bouton).
      expect(h.seats[3]!.hole).toEqual([deck[0], deck[3]]);
      expect(h.seats[0]!.hole).toEqual([deck[1], deck[4]]);
      expect(h.seats[2]!.hole).toEqual([deck[2], deck[5]]);
    }
  });

  it('machines à sous : arrêts, grille et gain identiques au serveur, tours gratuits compris', () => {
    // Cherche un nonce qui déclenche les tours gratuits de l'Océan.
    let nonce = 0;
    while (playSlots(OCEAN, { lineBet: 1 }, fairDraws(SEED, 'c', nonce)).outcome.freeSpins === 0)
      nonce++;
    const r = verify({ serverSeed: SEED, clientSeed: 'c', nonce, game: 'slots-ocean' });
    const play = playSlots(OCEAN, { lineBet: 1 }, fairDraws(SEED, 'c', nonce));
    expect(r.lines).toHaveLength(12);
    expect(r.lines[0]!.value).toContain(`arrêts ${play.outcome.spins[0]!.stops.join(' ')}`);
    expect(r.lines[10]!.label).toBe('Tour gratuit 10');
    expect(r.lines.at(-1)).toEqual({
      label: 'Gain pour 1 jeton par ligne',
      value: String(play.payout),
    });
    expect(VERIFIERS.find((v) => v.id === 'slots-space')?.label).toBe('Machine à sous Cosmos');
  });

  it('blackjack : donne et cartes suivantes identiques au sabot du serveur', () => {
    const r = verify({ serverSeed: SEED, clientSeed: 'c', nonce: 5, game: 'blackjack' });
    const s = bjDeal({ amount: 2 }, fairDraws(SEED, 'c', 5));
    expect(r.lines[0]!.value).toBe(
      `toi ${s.shoe[0]} ${s.shoe[2]} · banque ${s.shoe[1]} (cachée ${s.shoe[3]})`,
    );
    expect(r.lines[1]!.value.split(' ')).toEqual(s.shoe.slice(4, 30));
  });

  it('vidéo poker : main servie et remplacements identiques au paquet du serveur', () => {
    const r = verify({ serverSeed: SEED, clientSeed: 'c', nonce: 2, game: 'video-poker' });
    const s = vpDeal({ amount: 1 }, fairDraws(SEED, 'c', 2));
    expect(r.lines.map((l) => l.value)).toEqual([
      s.deck.slice(0, 5).join(' '),
      s.deck.slice(5, 10).join(' '),
    ]);
  });

  it('baccarat : mains et résultat identiques au serveur', () => {
    const r = verify({ serverSeed: SEED, clientSeed: 'c', nonce: 9, game: 'baccarat' });
    const { outcome } = playBaccarat(bacBetSchema.parse({ tie: 1 }), fairDraws(SEED, 'c', 9));
    expect(r.lines[0]!.value).toBe(`${outcome.player.join(' ')} → ${outcome.playerTotal}`);
    expect(r.lines[1]!.value).toBe(`${outcome.banker.join(' ')} → ${outcome.bankerTotal}`);
  });

  it('dés : tirage identique au serveur', () => {
    const r = verify({ serverSeed: SEED, clientSeed: 'c', nonce: 4, game: 'dice' });
    const { outcome } = playDice(
      diceBetSchema.parse({ amount: 1, chance: 5_000 }),
      fairDraws(SEED, 'c', 4),
    );
    expect(r.lines[0]!.value).toBe((outcome.roll / 100).toFixed(2).replace('.', ','));
  });

  it('roue : la case de chaque niveau de risque, identique au serveur', () => {
    const r = verify({ serverSeed: SEED, clientSeed: 'c', nonce: 6, game: 'wheel' });
    expect(r.lines).toHaveLength(3);
    for (const [k, risk] of (['low', 'medium', 'high'] as const).entries()) {
      const { outcome } = playWheel(
        wheelBetSchema.parse({ amount: 1, risk }),
        fairDraws(SEED, 'c', 6),
      );
      expect(r.lines[k]!.value).toBe(
        `case ${outcome.index} → ×${(outcome.multiplier / 10).toLocaleString('fr-FR')}`,
      );
    }
  });

  it('plinko : chemin et case identiques au serveur', () => {
    const r = verify({ serverSeed: SEED, clientSeed: 'c', nonce: 8, game: 'plinko' });
    const { outcome } = playPlinko({ amount: 1, rows: 12, risk: 'low' }, fairDraws(SEED, 'c', 8));
    expect(r.lines[0]!.value.split(' ').slice(0, 12)).toEqual(
      outcome.path.map((b) => (b ? 'D' : 'G')),
    );
    expect(r.lines[1]!.value).toContain(`12 : ${outcome.slot}`);
  });

  it('crash : point de crash identique au serveur', () => {
    const r = verify({ serverSeed: SEED, clientSeed: 'c', nonce: 12, game: 'crash' });
    const c = Math.max(100, crashPoint(fairDraws(SEED, 'c', 12)));
    expect(r.lines[0]!.value).toContain(
      `×${(c / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2 })}`,
    );
  });

  it('mines : cases piégées identiques au serveur', () => {
    const r = verify({ serverSeed: SEED, clientSeed: 'c', nonce: 13, game: 'mines' });
    const s = minesStart({ amount: 1, mines: 5 }, fairDraws(SEED, 'c', 13));
    expect(r.lines.find((l) => l.label === 'Mines avec 5 mines')!.value).toBe(
      s.layout.map((i) => i + 1).join(' '),
    );
  });
});
