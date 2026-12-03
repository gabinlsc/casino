import {
  ACHIEVEMENTS,
  achievementById,
  dailyChallenges,
  goalLabel,
  goalProgress,
  parisDay,
  type LifetimeStats,
  type RewardsView,
  type StatsByGame,
} from '@casino/shared';
import type pg from 'pg';
import type { Db } from '../db/pool';
import { AppError } from '../http-error';
import { inTx } from '../users/service';
import type { WalletService } from '../wallet/service';

type Q = Pick<pg.PoolClient, 'query'>;

/** Statistiques par jeu des vraies parties d'un joueur (depuis `since`, ou de toujours). */
async function statsByGame(q: Q, userId: string, since: string | null): Promise<StatsByGame> {
  const { rows } = await q.query<{ game: string; plays: number; wins: number; mult: number }>(
    `SELECT game, count(*)::int AS plays, count(*) FILTER (WHERE payout > stake)::int AS wins,
            COALESCE(max(payout::float8 / stake), 0) AS mult
     FROM plays WHERE user_id = $1
       AND ($2::date IS NULL OR created_at >= ($2::date)::timestamp AT TIME ZONE 'Europe/Paris')
     GROUP BY game`,
    [userId, since],
  );
  return Object.fromEntries(
    rows.map((r) => [r.game, { plays: r.plays, wins: r.wins, maxMult: r.mult }]),
  );
}

/**
 * Défis du jour (trois, les mêmes pour tous, renouvelés à minuit heure de Paris) et succès permanents. Chaque
 * récompense se touche une fois : clé unique en base et au grand livre, jetons venus du compte bonus.
 */
export class RewardService {
  constructor(
    private readonly db: Db,
    private readonly wallet: WalletService,
  ) {}

  private async lifetime(q: Q, userId: string): Promise<LifetimeStats> {
    const [byGame, extra] = await Promise.all([
      statsByGame(q, userId, null),
      q.query<{ sng: number; streak: number; challenges: number }>(
        `SELECT (SELECT count(*) FROM plays WHERE user_id = $1 AND game = 'poker-sng' AND place = 1)::int AS sng,
                (SELECT COALESCE(max(streak), 0) FROM daily_claims WHERE user_id = $1)::int AS streak,
                (SELECT count(*) FROM challenge_claims WHERE user_id = $1)::int AS challenges`,
        [userId],
      ),
    ]);
    const e = extra.rows[0]!;
    return { byGame, sngWins: e.sng, bestStreak: e.streak, challenges: e.challenges };
  }

  async view(userId: string, now = Date.now()): Promise<RewardsView> {
    const day = parisDay(now);
    const [today, life, claims, done] = await Promise.all([
      statsByGame(this.db, userId, day),
      this.lifetime(this.db, userId),
      this.db.query<{ challenge: string }>(
        'SELECT challenge FROM challenge_claims WHERE user_id = $1 AND day = $2',
        [userId, day],
      ),
      this.db.query<{ achievement: string }>(
        'SELECT achievement FROM achievement_claims WHERE user_id = $1',
        [userId],
      ),
    ]);
    const claimedC = new Set(claims.rows.map((r) => r.challenge));
    const claimedA = new Set(done.rows.map((r) => r.achievement));
    return {
      day,
      challenges: dailyChallenges(day).map((c) => ({
        id: c.id,
        mult: c.kind === 'mult',
        label: goalLabel(c),
        target: c.target,
        progress: goalProgress(c, today),
        reward: c.reward,
        claimed: claimedC.has(c.id),
      })),
      achievements: ACHIEVEMENTS.map((a) => ({
        id: a.id,
        mult: !!a.mult,
        emoji: a.emoji,
        name: a.name,
        description: a.description,
        target: a.target,
        progress: a.progress(life),
        reward: a.reward,
        claimed: claimedA.has(a.id),
      })),
    };
  }

  /** Touche la récompense d'un défi du jour réussi. */
  async claimChallenge(userId: string, id: string, now = Date.now()): Promise<{ reward: number }> {
    const day = parisDay(now);
    const c = dailyChallenges(day).find((x) => x.id === id);
    if (!c) throw new AppError(404, 'ce défi n’est pas celui du jour', 'no_challenge');
    await this.wallet.assertBonusAllowed(userId, now);
    return inTx(this.db, async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`rewards:${userId}`]);
      if (goalProgress(c, await statsByGame(tx, userId, day)) < c.target)
        throw new AppError(409, 'défi pas encore réussi', 'not_done');
      const ins = await tx.query(
        `INSERT INTO challenge_claims (user_id, day, challenge, reward) VALUES ($1, $2, $3, $4)
         ON CONFLICT DO NOTHING`,
        [userId, day, c.id, c.reward],
      );
      if (!ins.rowCount) throw new AppError(409, 'récompense déjà touchée', 'already_claimed');
      await this.wallet.grant(
        tx,
        userId,
        c.reward,
        `challenge:${userId}:${day}:${c.id}`,
        'challenge',
        {
          challenge: c.id,
          day,
        },
      );
      return { reward: c.reward };
    });
  }

  /** Touche la récompense d'un succès débloqué. */
  async claimAchievement(
    userId: string,
    id: string,
    now = Date.now(),
  ): Promise<{ reward: number }> {
    const a = achievementById(id);
    if (!a) throw new AppError(404, 'succès inconnu', 'no_achievement');
    await this.wallet.assertBonusAllowed(userId, now);
    return inTx(this.db, async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`rewards:${userId}`]);
      if (a.progress(await this.lifetime(tx, userId)) < a.target)
        throw new AppError(409, 'succès pas encore débloqué', 'not_done');
      const ins = await tx.query(
        `INSERT INTO achievement_claims (user_id, achievement, reward) VALUES ($1, $2, $3)
         ON CONFLICT DO NOTHING`,
        [userId, a.id, a.reward],
      );
      if (!ins.rowCount) throw new AppError(409, 'récompense déjà touchée', 'already_claimed');
      await this.wallet.grant(
        tx,
        userId,
        a.reward,
        `achievement:${userId}:${a.id}`,
        'achievement',
        {
          achievement: a.id,
        },
      );
      return { reward: a.reward };
    });
  }

  /** Export RGPD. */
  async exportFor(q: Q, userId: string) {
    const [c, a] = await Promise.all([
      q.query(
        `SELECT to_char(day, 'YYYY-MM-DD') AS day, challenge, reward FROM challenge_claims
         WHERE user_id = $1 ORDER BY day, challenge`,
        [userId],
      ),
      q.query(
        'SELECT achievement, reward, claimed_at FROM achievement_claims WHERE user_id = $1 ORDER BY claimed_at',
        [userId],
      ),
    ]);
    return { challenges: c.rows, achievements: a.rows };
  }
}
