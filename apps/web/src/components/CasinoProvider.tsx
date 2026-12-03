'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { WalletView } from '@casino/shared';
import { fetchMe, type Me } from '@/lib/api';

interface CasinoState {
  /** null tant que /me n'a pas répondu. */
  me: Me | null;
  /** /me injoignable (serveur arrêté, réseau coupé). */
  offline: boolean;
  setMe: (me: Me) => void;
  setWallet: (w: WalletView) => void;
  refresh: () => Promise<void>;
}

const Ctx = createContext<CasinoState | null>(null);

/** Rafraîchissement du solde et du temps de jeu tant que l'onglet est visible. */
const POLL_MS = 60_000;

export function CasinoProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [offline, setOffline] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setMe(await fetchMe());
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, POLL_MS);
    const onVis = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [refresh]);

  const setWallet = useCallback(
    (wallet: WalletView) => setMe((m) => (m ? { ...m, wallet } : m)),
    [],
  );

  const value = useMemo(
    () => ({ me, offline, setMe, setWallet, refresh }),
    [me, offline, setWallet, refresh],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCasino(): CasinoState {
  const c = useContext(Ctx);
  if (!c) throw new Error('useCasino hors de CasinoProvider');
  return c;
}
