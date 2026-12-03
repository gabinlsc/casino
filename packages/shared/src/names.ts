/**
 * Pseudos et modération des textes : même filtre que le service de profils de glsc.fr
 * (portfolio : deploy/games/profiles/server.mjs) et que la sonde des classements, pour qu'un pseudo refusé ailleurs
 * le soit aussi ici.
 */

export const MAX_NAME = 16; // la limite la plus basse des jeux de glsc.fr (+4)

const INSULTS = [
  'connard',
  'connasse',
  'salope',
  'putain',
  'encule',
  'batard',
  'bougnoul',
  'nazi',
  'hitler',
  'fuck',
  'bitch',
  'nigger',
  'nigga',
  'whore',
  'porno',
  'couille',
  'merde',
];
const INSULT_WORDS = new Set([
  'pd',
  'tg',
  'fdp',
  'ntm',
  'con',
  'conne',
  'pute',
  'putes',
  'nique',
  'niquer',
  'negre',
  'negro',
  'pede',
  'cunt',
  'shit',
  'chatte',
  'bite',
  'sex',
  'sexe',
  'porn',
  'penis',
  'ss',
]);
const DEFAULT_NAMES =
  /^(joueur|joueuse|player|invite|guest|anonyme|anonymous|moi|test|bot|hote|host|toto|admin|administrateur|modo|moderateur|croupier|banque|casino)\s*\d*$/;
const LEET: Record<string, string> = {
  0: 'o',
  1: 'i',
  3: 'e',
  4: 'a',
  5: 's',
  7: 't',
  '@': 'a',
  $: 's',
};
// Lettres latines, chiffres, espace et quelques signes : pas d'alphabet qui imiterait un autre pseudo.
const NAME_RE = /^[\p{Script=Latin}\p{N}][\p{Script=Latin}\p{N} ._'-]*$/u;

/** Clé d'un pseudo, identique à celle du service de profils : sans accents ni majuscules, espaces réduits. */
export function nameKey(name: string): string {
  // eslint-disable-next-line no-control-regex -- on ne garde que l'ASCII
  const plain = name.normalize('NFKD').replace(/[^\x00-\x7f]/g, '');
  return plain.toLowerCase().split(/\s+/).filter(Boolean).join(' ') || name.toLowerCase().trim();
}

const leetOf = (key: string) => key.replace(/[013457@$]/g, (c) => LEET[c] ?? c);

/** Vrai si le texte (déjà passé par nameKey) contient une insulte, même déguisée (l33t, séparateurs). */
export function isInsulting(key: string): boolean {
  const leet = leetOf(key);
  const squashed = leet.replace(/[^a-z]/g, '');
  const words = leet.match(/[a-z]+/g) ?? [];
  return INSULTS.some((w) => squashed.includes(w)) || words.some((w) => INSULT_WORDS.has(w));
}

export type NameCheck = { ok: true; name: string } | { ok: false; error: string };

/** Valide un pseudo choisi par un invité. Renvoie le pseudo nettoyé ou un message d'erreur. */
export function checkName(raw: unknown): NameCheck {
  if (typeof raw !== 'string') return { ok: false, error: 'Pseudo invalide.' };
  const name = raw.normalize('NFC').replace(/’/g, "'").split(/\s+/).filter(Boolean).join(' ');
  if (name.length < 2 || name.length > MAX_NAME)
    return { ok: false, error: `Le pseudo doit faire entre 2 et ${MAX_NAME} caractères.` };
  if (!NAME_RE.test(name))
    return { ok: false, error: "Lettres latines, chiffres, espaces et . _ ' - seulement." };
  const key = nameKey(name);
  if (key.replace(/[^a-z0-9]/g, '').length < 2) return { ok: false, error: 'Pseudo trop court.' };
  if (DEFAULT_NAMES.test(key) || isInsulting(key))
    return { ok: false, error: 'Ce pseudo n’est pas disponible.' };
  return { ok: true, name };
}

/** Pseudo d'invité tiré au hasard (« Joueur-3fa2b1 ») : jamais affiché dans un classement public. */
export const GUEST_NAME_RE = /^Joueur-[0-9a-f]{6}$/;
export const isRandomGuestName = (name: string): boolean => GUEST_NAME_RE.test(name);

/**
 * Masque les insultes d'un message de chat (mot par mot) : « ★★★★ » à la place. Le message reste lisible et le
 * joueur voit que son mot a été filtré. Les caractères de contrôle et invisibles sont retirés.
 */
export function maskInsults(text: string): string {
  return text
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .split(/(\s+)/)
    .map((part) => {
      if (/^\s+$/.test(part) || part === '') return part;
      const key = nameKey(part);
      return isInsulting(key) ? '★'.repeat(Math.min(Math.max(part.length, 3), 8)) : part;
    })
    .join('');
}
