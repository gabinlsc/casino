import { describe, expect, it } from 'vitest';
import { GAMES } from './games/catalog';
import {
  ACHIEVEMENTS,
  CHALLENGES,
  READY_GAME_COUNT,
  achievementById,
  dailyChallenges,
  goalLabel,
  goalProgress,
  type LifetimeStats,
  type StatsByGame,
} from './social';

const stats: StatsByGame = {
  blackjack: { plays: 12, wins: 6, maxMult: 2.5 },
  crash: { plays: 4, wins: 1, maxMult: 14 },
  'poker-cash': { plays: 2, wins: 1, maxMult: 300 },
};

describe('défis du jour', () => {
  it('trois défis par jour, un par famille, identiques pour tout le monde et variés d’un jour à l’autre', () => {
    const a = dailyChallenges('2026-12-03');
    expect(a).toHaveLength(3);
    a.forEach((c, i) => expect(CHALLENGES[i]).toContain(c));
    expect(dailyChallenges('2026-12-03')).toEqual(a);
    const seen = new Set<string>();
    for (let d = 1; d <= 28; d++)
      seen.add(dailyChallenges(`2027-02-${String(d).padStart(2, '0')}`)[1]!.id);
    expect(seen.size).toBeGreaterThan(5);
  });

  it('identifiants uniques, jeux existants et livrés, récompenses modestes', () => {
    const all = CHALLENGES.flat();
    expect(new Set(all.map((c) => c.id)).size).toBe(all.length);
    for (const c of all) {
      if (c.game) expect(GAMES.find((g) => g.id === c.game)?.ready).toBe(true);
      expect(c.reward).toBeGreaterThan(0);
      expect(c.reward).toBeLessThanOrEqual(500);
    }
  });

  it('progression : parties, victoires, multiplicateur (jamais au poker), jeux différents', () => {
    expect(goalProgress({ kind: 'plays', target: 20 }, stats)).toBe(18);
    expect(goalProgress({ kind: 'plays', target: 5, game: 'crash' }, stats)).toBe(4);
    expect(goalProgress({ kind: 'plays', target: 5, game: 'dice' }, stats)).toBe(0);
    expect(goalProgress({ kind: 'wins', target: 5 }, stats)).toBe(8);
    expect(goalProgress({ kind: 'wins', target: 5, game: 'blackjack' }, stats)).toBe(6);
    expect(goalProgress({ kind: 'mult', target: 10 }, stats)).toBe(14);
    expect(goalProgress({ kind: 'mult', target: 10, game: 'blackjack' }, stats)).toBe(2.5);
    expect(goalProgress({ kind: 'mult', target: 10, game: 'poker-cash' }, stats)).toBe(0);
    expect(goalProgress({ kind: 'mult', target: 10, game: 'dice' }, stats)).toBe(0);
    expect(goalProgress({ kind: 'games', target: 3 }, stats)).toBe(3);
    expect(goalProgress({ kind: 'games', target: 3 }, {})).toBe(0);
  });

  it('intitulés en français', () => {
    expect(goalLabel({ kind: 'plays', target: 20 })).toBe('Jouer 20 parties');
    expect(goalLabel({ kind: 'plays', target: 10, game: 'blackjack' })).toBe(
      'Jouer 10 parties au jeu « Blackjack »',
    );
    expect(goalLabel({ kind: 'wins', target: 5 })).toBe('Gagner 5 parties');
    expect(goalLabel({ kind: 'mult', target: 3, game: 'crash' })).toBe(
      'Décrocher un gain d’au moins ×3 la mise au jeu « Crash »',
    );
    expect(goalLabel({ kind: 'games', target: 3 })).toBe('Jouer à 3 jeux différents');
    expect(goalLabel({ kind: 'plays', target: 1, game: 'inconnu' })).toContain('inconnu');
  });
});

describe('succès', () => {
  const life: LifetimeStats = { byGame: stats, sngWins: 1, bestStreak: 3, challenges: 10 };

  it('identifiants uniques ; progression de chaque succès', () => {
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(ACHIEVEMENTS.length);
    const p = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, a.progress(life)]));
    expect(p).toMatchObject({
      'first-play': 18,
      'wins-10': 8,
      'mult-10': 14,
      'games-5': 3,
      'games-all': 3,
      'sng-win': 1,
      'streak-7': 3,
      'challenges-10': 10,
    });
    expect(achievementById('games-all')!.target).toBe(READY_GAME_COUNT);
    expect(READY_GAME_COUNT).toBe(GAMES.filter((g) => g.ready).length);
    expect(achievementById('nope')).toBeUndefined();
  });
});
