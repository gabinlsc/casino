import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

/**
 * Chiffrement au repos des graines serveur non révélées (AES-256-GCM). La clé est dérivée du secret maître
 * (SESSION_SECRET) : une copie de la base seule ne permet pas de prédire les tirages.
 */
export function deriveKey(secret: string, label: string): Buffer {
  return Buffer.from(hkdfSync('sha256', secret, 'casino', label, 32));
}

/** iv (12 octets) + étiquette (16) + texte chiffré. */
export function seal(key: Buffer, plain: string): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]);
}

export function unseal(key: Buffer, box: Buffer): string {
  const d = createDecipheriv('aes-256-gcm', key, box.subarray(0, 12));
  d.setAuthTag(box.subarray(12, 28));
  return Buffer.concat([d.update(box.subarray(28)), d.final()]).toString('utf8');
}

/** Nouvelle graine serveur : 32 octets aléatoires du système, en hexadécimal. */
export const newServerSeed = (): string => randomBytes(32).toString('hex');

/** Graine client par défaut (le joueur peut la remplacer) : 12 caractères [A-Za-z0-9_-]. */
export const newClientSeed = (): string => randomBytes(9).toString('base64url');
