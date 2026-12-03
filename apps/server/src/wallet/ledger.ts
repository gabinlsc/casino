import type pg from 'pg';
import { MAX_CHIPS } from '@casino/shared';
import { AppError } from '../http-error';
// Montants en bigint lus comme des nombres exacts : le grand livre en dépend.
import '../db/pool';

/**
 * Grand livre en partie double. Toutes les variations de solde passent par `post`, dans la transaction de l'appelant :
 *  - les écritures d'une transaction s'équilibrent (somme nulle), vérifié ici ET par la base au COMMIT ;
 *  - une clé d'idempotence unique : rejouer la même opération ne mouvemente jamais deux fois ;
 *  - comptes verrouillés dans l'ordre croissant des identifiants (aucun interblocage entre deux transactions) ;
 *  - un solde de joueur, de séquestre ou de table ne peut pas devenir négatif (contrainte CHECK de la base) ;
 *  - la base refuse toute variation de solde sans écriture correspondante (déclencheurs différés).
 */

export type AccountKind = 'player' | 'escrow' | 'house' | 'bonus' | 'table';

export interface Leg {
  account: number;
  amount: number;
}

export interface PostInput {
  idemKey: string;
  kind: string;
  legs: readonly Leg[];
  roundId?: number;
  meta?: Record<string, unknown>;
}

export interface PostResult {
  txId: number;
  /** La clé avait déjà servi : aucun mouvement cette fois. */
  replayed: boolean;
}

export class InsufficientFunds extends AppError {
  constructor() {
    super(409, 'solde insuffisant', 'insufficient_funds');
  }
}

/** Fusionne les jambes par compte, retire les montants nuls, trie par compte (ordre de verrouillage). */
export function normalizeLegs(legs: readonly Leg[]): Leg[] {
  const byAccount = new Map<number, number>();
  for (const l of legs) {
    if (!Number.isSafeInteger(l.amount) || Math.abs(l.amount) > MAX_CHIPS)
      throw new Error(`montant invalide : ${l.amount}`);
    byAccount.set(l.account, (byAccount.get(l.account) ?? 0) + l.amount);
  }
  const out = [...byAccount]
    .filter(([, amount]) => amount !== 0)
    .map(([account, amount]) => ({ account, amount }))
    .sort((a, b) => a.account - b.account);
  const sum = out.reduce((s, l) => s + l.amount, 0);
  if (sum !== 0) throw new Error(`transaction déséquilibrée : somme ${sum}`);
  return out;
}

export async function post(tx: pg.PoolClient, input: PostInput): Promise<PostResult> {
  const legs = normalizeLegs(input.legs);
  const ins = await tx.query<{ id: string }>(
    `INSERT INTO ledger_tx (idem_key, kind, round_id, meta) VALUES ($1, $2, $3, $4)
     ON CONFLICT (idem_key) DO NOTHING RETURNING id`,
    [input.idemKey, input.kind, input.roundId ?? null, input.meta ?? {}],
  );
  if (!ins.rows[0]) {
    const prev = await tx.query<{ id: string }>('SELECT id FROM ledger_tx WHERE idem_key = $1', [
      input.idemKey,
    ]);
    return { txId: Number(prev.rows[0]!.id), replayed: true };
  }
  const txId = Number(ins.rows[0].id);
  // Toutes les jambes nulles (rien ne bouge) : la transaction reste tracée, sans écriture.
  for (const leg of legs) {
    let balance: number;
    try {
      const upd = await tx.query<{ balance: number }>(
        `UPDATE ledger_accounts SET balance = balance + $2 WHERE id = $1 AND closed_at IS NULL RETURNING balance`,
        [leg.account, leg.amount],
      );
      if (!upd.rows[0]) throw new AppError(409, 'compte fermé', 'account_closed');
      balance = upd.rows[0].balance;
    } catch (err) {
      if ((err as { constraint?: string }).constraint === 'ledger_accounts_non_negative')
        throw new InsufficientFunds();
      throw err;
    }
    await tx.query(
      'INSERT INTO ledger_entries (tx_id, account_id, amount, balance_after) VALUES ($1, $2, $3, $4)',
      [txId, leg.account, leg.amount, balance],
    );
  }
  return { txId, replayed: false };
}

/** Identifiants des comptes uniques (maison, bonus), mis en cache. */
const singletons = new WeakMap<object, Map<string, number>>();

export async function systemAccount(
  q: Pick<pg.PoolClient, 'query'>,
  ref: 'house' | 'bonus',
  cacheKey: object,
): Promise<number> {
  let cache = singletons.get(cacheKey);
  if (!cache) singletons.set(cacheKey, (cache = new Map<string, number>()));
  const hit = cache.get(ref);
  if (hit !== undefined) return hit;
  const { rows } = await q.query<{ id: string }>('SELECT id FROM ledger_accounts WHERE ref = $1', [
    ref,
  ]);
  const id = Number(rows[0]!.id);
  cache.set(ref, id);
  return id;
}

/** Nombre de comptes de la maison (migration 010) : les règlements se répartissent entre eux. */
export const HOUSE_SHARDS = 16;

/** Compte de la maison pour une manche donnée (réparti par numéro de manche : pas de file d'attente sur un verrou). */
export async function houseAccount(
  q: Pick<pg.PoolClient, 'query'>,
  key: number,
  cacheKey: object,
): Promise<number> {
  let cache = singletons.get(cacheKey);
  if (!cache) singletons.set(cacheKey, (cache = new Map<string, number>()));
  const n = ((key % HOUSE_SHARDS) + HOUSE_SHARDS) % HOUSE_SHARDS;
  const ref = n === 0 ? 'house' : `house:${n}`;
  const hit = cache.get(ref);
  if (hit !== undefined) return hit;
  const { rows } = await q.query<{ id: string }>(
    `SELECT id FROM ledger_accounts WHERE kind = 'house' AND ref = $1`,
    [ref],
  );
  const id = Number(rows[0]!.id);
  cache.set(ref, id);
  return id;
}

/** Compte du joueur (ou son séquestre), créé à la première utilisation. */
export async function userAccount(
  q: Pick<pg.PoolClient, 'query'>,
  userId: string,
  kind: 'player' | 'escrow',
): Promise<number> {
  const ins = await q.query<{ id: string }>(
    `INSERT INTO ledger_accounts (kind, user_id) VALUES ($1, $2)
     ON CONFLICT (user_id, kind) WHERE user_id IS NOT NULL DO NOTHING RETURNING id`,
    [kind, userId],
  );
  if (ins.rows[0]) return Number(ins.rows[0].id);
  const { rows } = await q.query<{ id: string }>(
    'SELECT id FROM ledger_accounts WHERE user_id = $1 AND kind = $2',
    [userId, kind],
  );
  return Number(rows[0]!.id);
}
