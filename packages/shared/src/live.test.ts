import { describe, expect, it } from 'vitest';
import { CHAT_MAX_LENGTH, cleanChat, liveRouletteBetSchema } from './live';

describe('salon : nettoyage des messages', () => {
  it('espaces resserrés, caractères de contrôle retirés', () => {
    expect(cleanChat('  salut\n\ttout   le monde\u0007 ')).toEqual({ text: 'salut tout le monde' });
    expect(cleanChat('a‮b')).toEqual({ text: 'a b' });
  });

  it('message vide ou trop long refusé', () => {
    expect(cleanChat('   ')).toEqual({ error: 'message vide' });
    expect(cleanChat('é'.repeat(CHAT_MAX_LENGTH))).toEqual({ text: 'é'.repeat(CHAT_MAX_LENGTH) });
    expect(cleanChat('x'.repeat(CHAT_MAX_LENGTH + 1))).toHaveProperty('error');
  });

  it('aucun lien', () => {
    for (const t of ['va sur https://x.y', 'www.truc.org', 'casino-gratuit.com', 'GAGNE.FR vite'])
      expect(cleanChat(t)).toEqual({ error: 'les liens ne sont pas autorisés' });
    expect(cleanChat('rouge ou noir ?')).toEqual({ text: 'rouge ou noir ?' });
  });

  it('grossièretés masquées, mots qui les contiennent épargnés', () => {
    expect(cleanChat('Merde, encore le zéro')).toEqual({ text: '*****, encore le zéro' });
    expect(cleanChat('quel connard ce croupier')).toEqual({ text: 'quel ******* ce croupier' });
    expect(cleanChat('emmerdeur ? non, je dis merdique')).toEqual({
      text: 'emmerdeur ? non, je dis merdique',
    });
  });
});

describe('roulette en direct : mise', () => {
  it('manche, identifiant de requête, mises de la roulette', () => {
    const ok = { requestId: 'abcdefgh', round: 3, bet: { bets: [{ key: '17', amount: 10 }] } };
    expect(liveRouletteBetSchema.parse(ok)).toMatchObject(ok);
    expect(liveRouletteBetSchema.safeParse({ ...ok, round: 0 }).success).toBe(false);
    expect(
      liveRouletteBetSchema.safeParse({ ...ok, bet: { bets: [{ key: '99', amount: 1 }] } }).success,
    ).toBe(false);
  });
});
