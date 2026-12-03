import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  adultSchema,
  checkName,
  deleteAccountSchema,
  guestSchema,
  limitSchema,
  pauseSchema,
  renameSchema,
  type MeResponse,
  type ServerEnv,
} from '@casino/shared';
import { createSession, destroySession, SESSION_COOKIE } from '../auth/session';
import { GLSC_COOKIE, GLSC_PROFILE_PAGE, createGlscIdentify } from '../glsc/profiles';
import { AppError } from '../http-error';
import { requireUser, setSessionCookie } from '../plugins/session';
import type { PrivacyService } from '../users/privacy';
import { toMeUser, type UserService } from '../users/service';
import type { Db } from '../db/pool';

export interface AccountDeps {
  db: Db;
  env: ServerEnv;
  users: UserService;
  privacy: PrivacyService;
  fetchImpl?: typeof fetch;
  /** Sections ajoutées à GET /api/me par les autres modules (portefeuille, équité…). */
  meExtras?: (userId: string) => Promise<Record<string, unknown>>;
}

export function registerAccountRoutes(api: FastifyInstance, deps: AccountDeps): void {
  const { db, env, users, privacy } = deps;
  const identify = createGlscIdentify(env.PROFILES_URL, deps.fetchImpl ?? fetch);

  const me = async (userId: string | null): Promise<MeResponse> => {
    const u = userId ? await users.get(userId) : null;
    const base: MeResponse = {
      user: u ? toMeUser(u) : null,
      responsible: u ? await users.responsible(u.id) : null,
      glsc: identify ? { profileUrl: GLSC_PROFILE_PAGE } : null,
    };
    return u && deps.meExtras ? { ...base, ...(await deps.meExtras(u.id)) } : base;
  };

  const startSession = async (req: FastifyRequest, reply: FastifyReply, userId: string) => {
    const old = req.cookies[SESSION_COOKIE];
    if (old) await destroySession(db, old);
    const { token, expiresAt } = await createSession(db, userId);
    setSessionCookie(reply, env, token, expiresAt);
    req.userId = userId;
  };

  /**
   * Profil commun des jeux de glsc.fr : si le navigateur y est connecté, il l'est aussi ici, sans rien faire.
   * Le cookie glsc_sid n'est jamais lu ni interprété ici : seul le service de profils en décide.
   */
  const syncGlsc = async (req: FastifyRequest, reply: FastifyReply): Promise<string | null> => {
    const sid = req.cookies[GLSC_COOKIE];
    if (!identify || !sid) return req.userId;
    const who = await identify(sid);
    if (!who.pid || !who.name) return req.userId;
    const userId = await users.loginWithGlsc({ pid: who.pid, name: who.name }, req.userId);
    if (userId !== req.userId) await startSession(req, reply, userId);
    return userId;
  };

  /** Pseudo d'invité : filtre commun de glsc.fr, et jamais celui d'un profil. */
  const guestName = async (req: FastifyRequest, raw: string): Promise<string> => {
    const c = checkName(raw);
    if (!c.ok) throw new AppError(400, c.error, 'bad_name');
    if (identify) {
      const who = await identify(req.cookies[GLSC_COOKIE], c.name);
      if (!who.pid && !who.guestNameOk)
        throw new AppError(
          409,
          'ce pseudo appartient à un profil glsc.fr : connecte-toi à ton profil ou choisis-en un autre',
          'name_reserved',
        );
    }
    return c.name;
  };

  api.get('/me', async (req, reply) => {
    void reply.header('Cache-Control', 'no-store');
    const userId = await syncGlsc(req, reply);
    if (userId) await users.touchSeen(userId);
    return me(userId);
  });

  api.post(
    '/auth/guest',
    {
      config: {
        rateLimit: {
          max: env.GUEST_SIGNUPS_PER_HOUR,
          timeWindow: '1 hour',
          keyGenerator: (r) => r.ip,
        },
      },
    },
    async (req, reply) => {
      const body = guestSchema.parse(req.body);
      // Déjà connecté (invité ou profil) : pas de second compte.
      const existing = await syncGlsc(req, reply);
      if (existing) {
        await users.confirmAdult(existing);
        return me(existing);
      }
      const name = body.name?.trim() ? await guestName(req, body.name) : null;
      const userId = await users.createGuest(name);
      await startSession(req, reply, userId);
      return reply.code(201).send(await me(userId));
    },
  );

  api.post('/auth/logout', async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) await destroySession(db, token);
    void reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  api.patch('/me', async (req) => {
    const userId = requireUser(req);
    const { name } = renameSchema.parse(req.body);
    await users.rename(userId, await guestName(req, name));
    return me(userId);
  });

  api.post('/me/adult', async (req) => {
    const userId = requireUser(req);
    adultSchema.parse(req.body);
    await users.confirmAdult(userId);
    return me(userId);
  });

  api.post('/me/pause', async (req) => {
    const userId = requireUser(req);
    const { kind } = pauseSchema.parse(req.body);
    await users.pause(userId, kind);
    return me(userId);
  });

  api.put('/me/limit', async (req) => {
    const userId = requireUser(req);
    const { minutes } = limitSchema.parse(req.body);
    await users.setLimit(userId, minutes);
    return me(userId);
  });

  api.get(
    '/me/export',
    { config: { rateLimit: { max: 10, timeWindow: '1 hour' } } },
    async (req, reply) => {
      const userId = requireUser(req);
      void reply
        .header('Cache-Control', 'no-store')
        .header('Content-Disposition', 'attachment; filename="casino-mes-donnees.json"');
      return privacy.export(userId);
    },
  );

  api.delete('/me', async (req, reply) => {
    const userId = requireUser(req);
    const { confirm } = deleteAccountSchema.parse(req.body);
    const u = await users.get(userId);
    if (!u || confirm.trim() !== u.display_name)
      throw new AppError(422, 'tape ton pseudo exactement pour confirmer', 'confirm');
    await privacy.erase(userId);
    void reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });
}
