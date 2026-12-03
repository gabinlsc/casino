import { describe, expect, it } from 'vitest';
import { checkName, isInsulting, isRandomGuestName, maskInsults, nameKey } from './names';

describe('pseudos', () => {
  it('accepte un pseudo normal et le nettoie', () => {
    expect(checkName('  Gabin   L ')).toEqual({ ok: true, name: 'Gabin L' });
    expect(checkName('Élodie_42')).toEqual({ ok: true, name: 'Élodie_42' });
    expect(checkName('O’Neil')).toEqual({ ok: true, name: "O'Neil" });
  });

  it('refuse les longueurs, alphabets et formes invalides', () => {
    expect(checkName(42).ok).toBe(false);
    expect(checkName('a').ok).toBe(false);
    expect(checkName('x'.repeat(17)).ok).toBe(false);
    expect(checkName('Gаbin').ok).toBe(false); // « а » cyrillique
    expect(checkName('-abc').ok).toBe(false);
    expect(checkName('a..').ok).toBe(false);
  });

  it('refuse les pseudos par défaut et les insultes déguisées', () => {
    for (const bad of ['Joueur 12', 'admin', 'Croupier', 'c0nn4rd', 'gros con', 'F.u.c.k', 'NTM'])
      expect(checkName(bad).ok, bad).toBe(false);
    expect(isInsulting(nameKey('Constance'))).toBe(false); // « con » seulement en mot entier
  });

  it('clé de pseudo : sans accents ni majuscules', () => {
    expect(nameKey('  Élodie   MARTIN ')).toBe('elodie martin');
    expect(nameKey('日本')).toBe('日本');
  });

  it('pseudos d’invité tirés au hasard', () => {
    expect(isRandomGuestName('Joueur-3fa2b1')).toBe(true);
    expect(isRandomGuestName('Joueur-3FA2B1')).toBe(false);
    expect(isRandomGuestName('Gabin')).toBe(false);
  });
});

describe('modération du chat', () => {
  it('masque les insultes, garde le reste et les espaces', () => {
    expect(maskInsults('bien joué  connard !')).toBe('bien joué  ★★★★★★★ !');
    expect(maskInsults('tg')).toBe('★★★');
    expect(maskInsults('salut tout le monde')).toBe('salut tout le monde');
  });
  it('retire les caractères invisibles', () => {
    expect(maskInsults('a​b\u0007c')).toBe('abc');
  });
});
