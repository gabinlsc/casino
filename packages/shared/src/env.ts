import { z } from 'zod';

/**
 * Variables d'environnement typées et validées au démarrage (fail-fast) : le serveur refuse de démarrer avec une
 * configuration invalide plutôt que de tourner en mode dégradé sans le dire.
 */

const url = (protocols: string[]) =>
  z
    .string()
    .url()
    .refine((v) => protocols.some((p) => v.startsWith(`${p}:`)), {
      message: `doit commencer par ${protocols.join(' ou ')}`,
    });

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v === '' ? undefined : v));

export const serverEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  SERVER_HOST: z.string().default('0.0.0.0'),
  SERVER_PORT: z.coerce.number().int().min(1).max(65535).default(3001),

  /** URL publique du site (contrôle d'Origin, CORS du temps réel, cookies Secure). */
  PUBLIC_URL: url(['http', 'https']).default('http://localhost:3000'),

  DATABASE_URL: url(['postgres', 'postgresql']),
  REDIS_URL: url(['redis', 'rediss']),

  /**
   * Secret maître, généré sur le serveur par deploy.sh. Des sous-clés en sont dérivées (HMAC avec une étiquette) :
   * chiffrement des graines serveur au repos, empreinte des adresses IP.
   */
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET doit faire au moins 32 caractères'),

  /** Jeton d'accès à /metrics depuis l'extérieur du réseau privé (facultatif). */
  METRICS_TOKEN: z
    .string()
    .min(16)
    .optional()
    .or(z.literal('').transform(() => undefined)),

  /**
   * Profils des jeux de glsc.fr (service « profiles », adresse interne, ex. http://profiles:3301) : un joueur connecté
   * à son profil sur games.glsc.fr l'est aussi ici (cookie glsc_sid posé sur *.glsc.fr). Absent : invités seulement.
   */
  PROFILES_URL: optionalString.pipe(url(['http', 'https']).optional()),
  /** Fichier où ajouter chaque partie terminée (JSONL, lu par la sonde des classements de games.glsc.fr). */
  RESULTS_FILE: optionalString,
  /** Comptes invités créés par heure et par adresse IP (anti-abus du bonus de bienvenue). */
  GUEST_SIGNUPS_PER_HOUR: z.coerce.number().int().min(1).max(100_000).default(10),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export class EnvError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Configuration invalide :\n${issues.map((i) => `  - ${i}`).join('\n')}`);
    this.name = 'EnvError';
  }
}

export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const result = serverEnvSchema.safeParse(source);
  if (!result.success) {
    throw new EnvError(result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
  }
  return result.data;
}
