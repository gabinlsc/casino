import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import type { FastifyInstance } from 'fastify';
import { LIMIT_RELAX_DELAY_MS, type MeResponse } from '@casino/shared';
import { buildApp } from './app';
import { TestClient, fakeProfiles, glscSid } from './test-http';
import { TEST_DB, freshDb, testEnv } from './test-helpers';

const PID_A = 'aaaaaaaaaaaaaaaa';
const PID_B = 'bbbbbbbbbbbbbbbb';
const PID_C = 'cccccccccccccccc';

describe.skipIf(!TEST_DB)(
  'comptes : invités, profils glsc.fr, majorité, jeu responsable, RGPD',
  () => {
    let pool: pg.Pool;
    let app: FastifyInstance;
    let n = 0;
    const client = () => new TestClient(app, `203.0.113.${(n++ % 250) + 1}`);

    beforeAll(async () => {
      pool = await freshDb();
      app = await buildApp(testEnv({ PROFILES_URL: 'http://profiles:3301' }), {
        db: pool,
        fetchImpl: fakeProfiles({ [PID_A]: 'Alice', [PID_B]: 'Bruno', [PID_C]: 'Chloe' }, [
          'gabin',
        ]),
      });
    });
    afterAll(async () => {
      await app.close();
      await pool.end();
    });

    it('anonyme : pas de compte, mais le lien vers les profils', async () => {
      const me = (await client().get('/api/me')).json<MeResponse>();
      expect(me).toMatchObject({ user: null, responsible: null });
      expect(me.glsc?.profileUrl).toMatch(/games\.glsc\.fr\/profil/);
    });

    it('invité : majorité obligatoire, pseudo au hasard ou choisi et filtré', async () => {
      const c = client();
      expect((await c.post('/api/auth/guest', {})).statusCode).toBe(400);
      expect((await c.post('/api/auth/guest', { adult: false })).statusCode).toBe(400);
      const res = await c.post('/api/auth/guest', { adult: true });
      expect(res.statusCode).toBe(201);
      const me = res.json<MeResponse>();
      expect(me.user).toMatchObject({ kind: 'guest', adult: true });
      expect(me.user!.name).toMatch(/^Joueur-[0-9a-f]{6}$/);
      expect(me.responsible?.block).toBeNull();
      // Déjà connecté : pas de second compte.
      expect((await c.guest()).id).toBe(me.user!.id);

      expect(
        (await client().post('/api/auth/guest', { adult: true, name: 'c0nnard' })).statusCode,
      ).toBe(400);
      const reserved = await client().post('/api/auth/guest', { adult: true, name: 'Gabin' });
      expect(reserved.statusCode).toBe(409);
      expect(reserved.json()).toMatchObject({ code: 'name_reserved' });
      expect((await client().guest('Zoé')).name).toBe('Zoé');
    });

    it('invité : renommage filtré ; session conservée par cookie ; déconnexion', async () => {
      const c = client();
      await c.guest();
      expect(
        (await c.patch('/api/me', { name: 'Nouveau Nom' })).json<MeResponse>().user?.name,
      ).toBe('Nouveau Nom');
      expect((await c.patch('/api/me', { name: 'admin' })).statusCode).toBe(400);
      expect((await c.get('/api/me')).json<MeResponse>().user?.name).toBe('Nouveau Nom');
      expect((await c.post('/api/auth/logout')).statusCode).toBe(200);
      expect((await c.get('/api/me')).json<MeResponse>().user).toBeNull();
      expect((await client().patch('/api/me', { name: 'Personne' })).statusCode).toBe(401);
    });

    it('profil glsc.fr : connexion automatique, majorité à confirmer, pseudo du profil', async () => {
      const c = client();
      c.cookies.set('glsc_sid', glscSid(PID_A));
      const me = (await c.get('/api/me')).json<MeResponse>();
      expect(me.user).toMatchObject({ kind: 'profile', name: 'Alice', adult: false });
      expect(me.responsible?.block).toBe('adult');
      expect((await c.patch('/api/me', { name: 'Autre' })).statusCode).toBe(409);
      expect((await c.post('/api/me/adult', { adult: true })).json<MeResponse>().user?.adult).toBe(
        true,
      );
      // Un autre navigateur du même profil retrouve le même compte.
      const other = client();
      other.cookies.set('glsc_sid', glscSid(PID_A));
      expect((await other.get('/api/me')).json<MeResponse>().user?.id).toBe(me.user!.id);
    });

    it('invité qui se connecte à son profil : garde son compte (et donc ses jetons)', async () => {
      const c = client();
      const guest = await c.guest();
      c.cookies.set('glsc_sid', glscSid(PID_B));
      const me = (await c.get('/api/me')).json<MeResponse>();
      expect(me.user).toMatchObject({ id: guest.id, kind: 'profile', name: 'Bruno', adult: true });
    });

    it('invité dont le profil a déjà un compte : bascule dessus, sans fusion', async () => {
      const c = client();
      const guest = await c.guest();
      c.cookies.set('glsc_sid', glscSid(PID_A));
      const me = (await c.get('/api/me')).json<MeResponse>();
      expect(me.user?.name).toBe('Alice');
      expect(me.user?.id).not.toBe(guest.id);
      const { rows } = await pool.query('SELECT kind FROM users WHERE id = $1', [guest.id]);
      expect(rows[0]).toEqual({ kind: 'guest' }); // l'invité reste tel quel (purgé plus tard)
    });

    it('profil : deux onglets en même temps ne créent qu’un seul compte', async () => {
      const tabs = Array.from({ length: 6 }, () => {
        const c = client();
        c.cookies.set('glsc_sid', glscSid(PID_C));
        return c;
      });
      const ids = await Promise.all(
        tabs.map(async (t) => (await t.get('/api/me')).json<MeResponse>().user?.id),
      );
      expect(new Set(ids).size).toBe(1);
    });

    it('pause volontaire : bloque le jeu, ne peut pas être raccourcie', async () => {
      const c = client();
      const { id } = await c.guest();
      const p7 = (await c.post('/api/me/pause', { kind: '7d' })).json<MeResponse>();
      expect(p7.responsible?.block).toBe('paused');
      const until = Date.parse(p7.responsible!.pauseUntil!);
      expect(until - Date.now()).toBeGreaterThan(7 * 86_400_000 - 60_000);
      const p24 = (await c.post('/api/me/pause', { kind: '24h' })).json<MeResponse>();
      expect(Date.parse(p24.responsible!.pauseUntil!)).toBe(until);
      expect((await c.post('/api/me/pause', { kind: '1h' })).statusCode).toBe(400);
      await expect(app.casino.users.assertCanPlay(id)).rejects.toMatchObject({
        status: 403,
        code: 'paused',
      });
    });

    it('limite quotidienne : plus stricte tout de suite, moins stricte après 24 h, appliquée au temps de jeu', async () => {
      const c = client();
      const { id } = await c.guest();
      const users = app.casino.users;
      let me = (await c.put('/api/me/limit', { minutes: 30 })).json<MeResponse>();
      expect(me.responsible).toMatchObject({ limitMinutes: 30, pendingLimit: null });
      me = (await c.put('/api/me/limit', { minutes: null })).json<MeResponse>();
      expect(me.responsible?.limitMinutes).toBe(30);
      expect(me.responsible?.pendingLimit?.minutes).toBeNull();
      expect((await c.put('/api/me/limit', { minutes: 45 })).statusCode).toBe(400);
      const later = Date.now() + LIMIT_RELAX_DELAY_MS + 1000;
      expect((await users.responsible(id, later))?.limitMinutes).toBeNull();

      // 30 minutes de jeu (actions toutes les 60 s) : bloqué à la 31e minute, plus rien après.
      const t0 = Date.now();
      for (let i = 0; i <= 30; i++) await users.touchPlay(id, pool, t0 + i * 60_000);
      expect(await users.playedToday(id, pool, t0 + 30 * 60_000)).toBe(1800);
      await expect(users.assertCanPlay(id, pool, t0 + 30 * 60_000)).rejects.toMatchObject({
        code: 'limit',
      });
      // Le temps de jeu compte les intervalles plafonnés à 2 minutes, atomiquement (deux onglets).
      const { id: other } = await client().guest();
      await users.touchPlay(other, pool, t0);
      await Promise.all(
        Array.from({ length: 10 }, () => users.touchPlay(other, pool, t0 + 600_000)),
      );
      expect(await users.playedToday(other, pool, t0 + 600_000)).toBe(120);
    });

    it('origine étrangère refusée sur les mutations (CSRF)', async () => {
      const res = await client().call(
        'POST',
        '/api/auth/guest',
        { adult: true },
        { origin: 'https://evil.example' },
      );
      expect(res.statusCode).toBe(403);
    });

    it('RGPD : export, suppression confirmée par le pseudo, session révoquée', async () => {
      const c = client();
      const { id, name } = await c.guest('Effacable');
      const exp = await c.get('/api/me/export');
      expect(exp.headers['content-disposition']).toMatch(/attachment/);
      const data = exp.json<{ account: { id: string }; sessions: unknown[] }>();
      expect(data.account.id).toBe(id);
      expect(data.sessions).toHaveLength(1);
      expect((await c.del('/api/me', { confirm: 'pas moi' })).statusCode).toBe(422);
      expect((await c.del('/api/me', { confirm: name })).statusCode).toBe(200);
      expect((await pool.query('SELECT 1 FROM users WHERE id = $1', [id])).rowCount).toBe(0);
      expect((await c.get('/api/me')).json<MeResponse>().user).toBeNull();
      expect((await c.get('/api/me/export')).statusCode).toBe(401);
    });

    it('RGPD : purge des invités inaccessibles et de l’historique ancien, pas des actifs', async () => {
      const old = client();
      const { id: oldId } = await old.guest();
      const { id: activeId } = await client().guest();
      await pool.query(`UPDATE users SET last_seen_at = now() - interval '31 days' WHERE id = $1`, [
        oldId,
      ]);
      await pool.query(
        `UPDATE sessions SET expires_at = now() - interval '1 day' WHERE user_id = $1`,
        [oldId],
      );
      await pool.query(
        `INSERT INTO play_time (user_id, day, seconds, last_at) VALUES ($1, current_date - 120, 10, now())`,
        [activeId],
      );
      const done = await app.casino.privacy.purge();
      expect(done.guests).toBeGreaterThanOrEqual(1);
      expect(done.playTime).toBeGreaterThanOrEqual(1);
      expect((await pool.query('SELECT 1 FROM users WHERE id = $1', [oldId])).rowCount).toBe(0);
      expect((await pool.query('SELECT 1 FROM users WHERE id = $1', [activeId])).rowCount).toBe(1);
    });

    it('limite de débit : 10 créations d’invité par heure et par adresse', async () => {
      const ip = '198.51.100.77';
      const res = [];
      for (let i = 0; i < 11; i++)
        res.push(await new TestClient(app, ip).post('/api/auth/guest', { adult: true }));
      expect(res.slice(0, 10).every((r) => r.statusCode === 201)).toBe(true);
      expect(res[10]!.statusCode).toBe(429);
      // Message lisible, en français.
      expect(res[10]!.json()).toEqual({
        error: 'trop de requêtes : réessaie dans 60 min',
        code: 'rate_limited',
      });
    });
  },
);
