import type {
  BoardId,
  BoardView,
  HitMetric,
  RewardsView,
  SeasonView,
  FairState,
  MeResponse,
  PauseKind,
  WalletHistoryItem,
  WalletView,
} from '@casino/shared';

/** Relatif : le proxy (nginx ou Caddy en production, le rewrite Next en dev) route /api vers le serveur. */
const API = '/api';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      credentials: 'same-origin',
      ...(body === undefined
        ? {}
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError(0, 'Connexion impossible : vérifie ton réseau.');
  }
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
    const msg = err?.error ?? `Erreur ${res.status}`;
    throw new ApiError(res.status, msg.charAt(0).toUpperCase() + msg.slice(1), err?.code);
  }
  return (await res.json()) as T;
}

/** Réponse de /me avec les sections du casino. */
export type Me = MeResponse & { wallet?: WalletView };

export const fetchMe = () => request<Me>('GET', '/me');
export const enterAsGuest = (name: string) =>
  request<Me>('POST', '/auth/guest', { adult: true, ...(name.trim() ? { name } : {}) });
export const confirmAdult = () => request<Me>('POST', '/me/adult', { adult: true });
export const rename = (name: string) => request<Me>('PATCH', '/me', { name });
export const logout = () => request<{ ok: true }>('POST', '/auth/logout');
export const pause = (kind: PauseKind) => request<Me>('POST', '/me/pause', { kind });
export const setLimit = (minutes: number | null) => request<Me>('PUT', '/me/limit', { minutes });
export const deleteAccount = (confirm: string) =>
  request<{ ok: true }>('DELETE', '/me', { confirm });
/** Téléchargement direct (navigation) : le navigateur enregistre le fichier JSON. */
export const EXPORT_URL = `${API}/me/export`;

export const fetchWallet = () => request<WalletView>('GET', '/wallet');
export const fetchHistory = () => request<{ items: WalletHistoryItem[] }>('GET', '/wallet/history');
export const claimDaily = () =>
  request<{ amount: number; streak: number; wallet: WalletView }>('POST', '/wallet/daily');
export const claimRefill = () =>
  request<{ amount: number; wallet: WalletView }>('POST', '/wallet/refill');

export const fetchFair = () => request<FairState>('GET', '/fair');
export const rotateSeed = (clientSeed?: string) =>
  request<FairState>('POST', '/fair/rotate', clientSeed ? { clientSeed } : {});

// ---- Classements, défis du jour et succès ----
export const fetchBoard = (board: BoardId, params: { game?: string; metric?: HitMetric } = {}) => {
  const q = new URLSearchParams(
    Object.entries(params).filter((e): e is [string, string] => !!e[1]),
  ).toString();
  return request<BoardView>('GET', `/leaderboards/${board}${q ? `?${q}` : ''}`);
};
export const fetchSeasons = () =>
  request<{ seasons: SeasonView[] }>('GET', '/leaderboards/seasons');
export const fetchRewards = () => request<RewardsView>('GET', '/rewards');
export const claimReward = (kind: 'challenges' | 'achievements', id: string) =>
  request<{ reward: number; rewards: RewardsView; wallet: WalletView }>(
    'POST',
    `/rewards/${kind}/${encodeURIComponent(id)}/claim`,
  );
