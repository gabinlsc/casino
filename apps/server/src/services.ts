import { BLACKJACK_LIVE, POKER_SNG, ROULETTE_LIVE, type ServerEnv } from '@casino/shared';
import { AppError } from './http-error';
import { PokerCash } from './poker/cash';
import { ipTag } from './poker/collusion';
import { PokerHistory } from './poker/history';
import { PokerSng } from './poker/sng';
import type { Db } from './db/pool';
import { FairService } from './fair/service';
import { GameEngine } from './games/engine';
import { baccarat } from './games/baccarat';
import { dice } from './games/dice';
import { wheel } from './games/wheel';
import { plinko } from './games/plinko';
import { blackjack } from './games/blackjack';
import { roulette } from './games/roulette';
import { slotGames } from './games/slots';
import { videoPoker } from './games/video-poker';
import { crash } from './games/crash';
import { mines } from './games/mines';
import { ChatService } from './live/chat';
import { LiveBlackjack } from './live/blackjack';
import type { LiveTable } from './live/hub';
import type { Emit } from './live/roulette';
import { LiveRoulette } from './live/roulette';
import { BoardService } from './social/boards';
import { ResultsService } from './social/results';
import { RewardService } from './social/rewards';
import { SeasonService } from './social/seasons';
import { PrivacyService } from './users/privacy';
import { UserService } from './users/service';
import { WalletService } from './wallet/service';

/** Services métier, assemblés une fois (au démarrage, ou par test). */
export interface Services {
  users: UserService;
  privacy: PrivacyService;
  wallet: WalletService;
  fair: FairService;
  games: GameEngine;
  chat: ChatService;
  /** Tables en direct par identifiant (temps réel, salons). */
  liveTable: (id: string) => LiveTable | undefined;
  /** Branche l'émission temps réel sur toutes les tables. */
  bindLive: (emit: Emit) => void;
  /** Connexion temps réel d'un joueur (poker : il parle ou se couche d'office s'il est parti). */
  presence: (userId: string, online: boolean) => void;
  /** Empreinte HMAC d'une adresse IP (anti-collusion au poker). */
  ipTag: (ip: string) => string;
  roulette: LiveRoulette;
  blackjack: LiveBlackjack;
  pokerCash: PokerCash;
  pokerSng: PokerSng;
  pokerHistory: PokerHistory;
  results: ResultsService;
  boards: BoardService;
  rewards: RewardService;
  seasons: SeasonService;
}

export function createServices(env: ServerEnv, db: Db): Services {
  const privacy = new PrivacyService(db);
  // Dotation de départ dans la transaction même de la création du compte : pas de compte sans jetons, jamais deux fois.
  const users: UserService = new UserService(db, (tx, userId) => wallet.grantWelcome(tx, userId));
  const wallet: WalletService = new WalletService(db, users);

  privacy.register({
    export: async (q, userId) => ({
      wallet: await wallet.view(userId),
      ledger: (
        await q.query(
          `SELECT t.created_at, t.kind, a.kind AS account, e.amount, e.balance_after, t.round_id, t.meta
           FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id JOIN ledger_tx t ON t.id = e.tx_id
           WHERE a.user_id = $1 ORDER BY e.id`,
          [userId],
        )
      ).rows,
      rounds: (
        await q.query(
          `SELECT id, game, status, stake, payout, created_at, settled_at FROM rounds
           WHERE user_id = $1 ORDER BY id`,
          [userId],
        )
      ).rows,
      dailyBonuses: (
        await q.query(
          'SELECT day, streak, amount FROM daily_claims WHERE user_id = $1 ORDER BY day',
          [userId],
        )
      ).rows,
    }),
    erase: (tx, userId) => wallet.closeAccounts(tx, userId),
  });
  const fair = new FairService(db, env.SESSION_SECRET);
  // Les graines suivent le compte (suppression en cascade) ; l'export montre les graines révélées.
  privacy.register({ export: (_q, userId) => fair.exportFor(userId) });
  const games = new GameEngine(db, users, wallet, fair);
  games.register(roulette);
  for (const g of slotGames) games.register(g);
  games.register(baccarat);
  games.register(dice);
  games.register(wheel);
  games.register(plinko);
  games.registerStep(blackjack);
  games.registerStep(videoPoker);
  games.registerStep(crash);
  games.registerStep(mines);
  privacy.register({ export: (_q, userId) => games.exportFor(userId) });
  const liveRoulette = new LiveRoulette(db, users, wallet, fair, games);
  const liveBlackjack = new LiveBlackjack(db, users, wallet, fair, games);
  const pokerCash = new PokerCash(db, users, wallet, fair);
  const pokerSng = new PokerSng(db, users, wallet, fair);
  const pokerHistory = new PokerHistory(db);
  // Historique des mains : exporté, purgé après 90 jours (empreintes d'IP comprises), supprimé avec le compte.
  privacy.register({
    export: (_q, userId) => pokerHistory.exportFor(userId),
    purge: () => pokerHistory.purge(),
  });
  // Supprimer son compte en étant assis à une table : refusé (il faut d'abord se lever, ou finir le tournoi).
  privacy.register({
    erase: (_tx, userId) => {
      if (pokerCash.seated(userId) || pokerSng.seated(userId))
        throw new AppError(
          409,
          'lève-toi des tables de poker (et termine ton tournoi) avant de supprimer ton compte',
          'poker_seated',
        );
      return Promise.resolve();
    },
  });
  const fixed: Record<string, LiveTable> = {
    [ROULETTE_LIVE]: liveRoulette,
    [BLACKJACK_LIVE]: liveBlackjack,
    // Salle d'attente des Sit & Go : la vue est la liste des tournois.
    [POKER_SNG]: {
      view: () => pokerSng.lobby(),
      mine: (userId) => Promise.resolve(pokerSng.lobby(userId)),
    },
  };
  // Résultats pour games.glsc.fr : séances et Sit & Go des profils, jamais l'entraînement ni les invités.
  const results = new ResultsService(db, env.RESULTS_FILE);
  pokerSng.onFinished = (tx, roundIds) => results.tournament(tx, roundIds);
  privacy.register({
    erase: (tx, userId) => results.erase(tx, userId),
    purge: () => results.purge(),
  });
  const rewards = new RewardService(db, wallet);
  privacy.register({ export: (q, userId) => rewards.exportFor(q, userId) });
  const liveTable = (id: string): LiveTable | undefined =>
    Object.hasOwn(fixed, id) ? fixed[id] : (pokerCash.tables.get(id) ?? pokerSng.table(id));
  const chat = new ChatService(db, users, (room) => !!liveTable(room));
  // Messages du salon : exportés, purgés après 30 jours, supprimés avec le compte (cascade).
  privacy.register({ export: (_q, userId) => chat.exportFor(userId), purge: () => chat.purge() });
  return {
    users,
    privacy,
    wallet,
    fair,
    games,
    chat,
    roulette: liveRoulette,
    blackjack: liveBlackjack,
    pokerCash,
    pokerSng,
    pokerHistory,
    results,
    boards: new BoardService(db),
    rewards,
    seasons: new SeasonService(db),
    liveTable,
    presence: (userId, online) => {
      pokerCash.presence(userId, online);
      pokerSng.presence(userId, online);
    },
    ipTag: (ip) => ipTag(env.SESSION_SECRET, ip),
    bindLive: (emit) => {
      liveRoulette.emit = emit;
      liveBlackjack.emit = emit;
      pokerCash.emit = emit;
      pokerSng.emit = emit;
    },
  };
}
