import { describe, expect, it } from 'vitest';
import { GAMES } from './catalog';
import { playRequestSchema } from './play';

describe('contrat de partie', () => {
  it('identifiant de requête obligatoire et au bon format', () => {
    expect(playRequestSchema.safeParse({ requestId: 'abcdefgh', bet: {} }).success).toBe(true);
    expect(playRequestSchema.safeParse({ requestId: 'court', bet: {} }).success).toBe(false);
    expect(playRequestSchema.safeParse({ requestId: 'a b c d e f g h', bet: {} }).success).toBe(
      false,
    );
    expect(playRequestSchema.safeParse({ bet: {} }).success).toBe(false);
  });

  it('chaque jeu contre la maison a une mise maximale', () => {
    for (const g of GAMES) expect(g.maxBet === null, g.id).toBe(g.category === 'poker');
  });
});
