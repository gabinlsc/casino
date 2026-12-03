'use client';

import { LIVE_SOCKET_PATH, type ChatMessage } from '@casino/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';

const CHAT_KEEP = 60;

interface Joined<V, M> {
  view: V;
  mine: M | null;
  chat: ChatMessage[];
}

/**
 * Connexion temps réel à une table en direct : (re)joint la table à chaque connexion, suit l'état public, l'écart
 * d'horloge avec le serveur (pour les comptes à rebours) et le salon. Les événements propres au jeu sont branchés
 * par `on` (table → gestionnaire).
 */
export function useLiveTable<V extends { serverNow: number }, M>(
  table: string,
  /** Événement qui porte l'état complet de la table. */
  stateEvent: string,
  on: Record<string, (payload: never) => void>,
  /** Change quand le joueur change (connexion, profil) : la connexion est refaite avec le nouveau cookie. */
  identity: string | null,
) {
  const [view, setView] = useState<V | null>(null);
  const [mine, setMine] = useState<M | null>(null);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [connected, setConnected] = useState(false);
  const offset = useRef(0);
  const socketRef = useRef<Socket | null>(null);
  const handlers = useRef(on);
  handlers.current = on;

  const receive = useCallback((v: V) => {
    offset.current = v.serverNow - Date.now();
    setView(v);
  }, []);

  useEffect(() => {
    const socket = io({ path: LIVE_SOCKET_PATH, transports: ['websocket', 'polling'] });
    socketRef.current = socket;
    socket.on('connect', () => {
      setConnected(true);
      socket.emit('join', table, (res: Joined<V, M> | { error: string }) => {
        if ('error' in res) return;
        receive(res.view);
        setMine(res.mine);
        setChat(res.chat);
      });
    });
    socket.on('disconnect', () => setConnected(false));
    socket.on(stateEvent, (v: V) => receive(v));
    socket.on('chat:msg', (m: ChatMessage) => setChat((c) => [...c, m].slice(-CHAT_KEEP)));
    socket.onAny((event: string, payload: unknown) => {
      const h = handlers.current[event] as ((p: unknown) => void) | undefined;
      h?.(payload);
    });
    return () => {
      socket.close();
      socketRef.current = null;
    };
  }, [table, stateEvent, identity, receive]);

  const sendChat = useCallback(
    (text: string) =>
      new Promise<{ ok: true } | { error: string; code?: string }>((resolve) => {
        const s = socketRef.current;
        if (!s?.connected) return resolve({ error: 'Connexion perdue : nouvel essai en cours.' });
        s.timeout(5_000).emit(
          'chat:send',
          { room: table, text },
          (err: Error | null, res: { ok: true } | { error: string; code?: string }) =>
            resolve(err ? { error: 'Pas de réponse du serveur.' } : res),
        );
      }),
    [table],
  );

  /** Heure du serveur, estimée. */
  const serverNow = useCallback(() => Date.now() + offset.current, []);

  return { view, receive, setView, mine, setMine, chat, sendChat, connected, serverNow };
}
