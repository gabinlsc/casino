import { describe, expect, it } from 'vitest';
import { GAMES, GAME_CATEGORIES, gameById } from './catalog';

describe('catalogue des jeux', () => {
  it('identifiants uniques, catégories connues, tables à plusieurs réservées aux profils', () => {
    expect(new Set(GAMES.map((x) => x.id)).size).toBe(GAMES.length);
    const cats = new Set(GAME_CATEGORIES.map((c) => c.id));
    for (const x of GAMES) {
      expect(cats.has(x.category)).toBe(true);
      expect(x.profileOnly).toBe(x.category === 'direct' || x.category === 'poker');
    }
    expect(gameById('mines')?.name).toBe('Mines');
    expect(gameById('nope')).toBeUndefined();
  });
});
