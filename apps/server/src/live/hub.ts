import type { FastifyInstance } from 'fastify';
import { parseCookie } from 'cookie';
import { Server, type DefaultEventsMap, type Socket } from 'socket.io';
import { LIVE_SOCKET_PATH, chatSendSchema, type ChatMessage } from '@casino/shared';
import type { Db } from '../db/pool';
import { SESSION_COOKIE, resolveSession } from '../auth/session';
import { AppError } from '../http-error';
import type { ChatService } from './chat';
import type { Emit } from './roulette';

/** Une table en direct telle que le hub la voit : un état public et les mises d'un joueur. */
export interface LiveTable {
  /** État public ; `userId` : celui qui regarde (le poker y ajoute ses cartes). */
  view(now?: number): unknown;
  mine(userId: string): Promise<unknown>;
}

type Ack = (res: unknown) => void;
interface SocketData {
  userId: string | null;
}
type LiveServer = Server<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap, SocketData>;

const errorOf = (err: unknown) =>
  err instanceof AppError
    ? { error: err.message, code: err.code }
    : { error: 'erreur interne', code: 'internal' };

/**
 * Temps réel des tables en direct (Socket.IO, chemin /ws/socket.io, même origine que le site).
 *
 * Le navigateur s'authentifie avec son cookie de session (comme pour l'API) : le hub ne fait que DIFFUSER l'état des
 * tables et le salon. Les mises passent par l'API HTTP (limites de débit, codes d'erreur, rejeu idempotent). Tout le
 * monde peut regarder ; parler et miser sont réservés aux profils glsc.fr (vérifié par les services).
 *
 * Salons : `table:<id>` (état public, salon de discussion), `user:<id>` (règlements du joueur, sur tous ses onglets).
 */
export function attachLiveHub(
  app: FastifyInstance,
  opts: {
    db: Db;
    publicUrl: string;
    chat: ChatService;
    /** Tables connues : fixes (roulette, blackjack) ou créées à la volée (poker). */
    tables: (id: string) => LiveTable | undefined;
    /** Branche l'émission sur les tables (y compris celles créées plus tard). */
    bindEmit: (emit: Emit) => void;
    /** Un joueur se connecte (1er onglet) ou se déconnecte (dernier onglet). */
    presence?: (userId: string, online: boolean) => void;
  },
): LiveServer {
  const origin = new URL(opts.publicUrl).origin;
  const io: LiveServer = new Server(app.server, {
    path: LIVE_SOCKET_PATH,
    serveClient: false,
    maxHttpBufferSize: 8_192,
    // Même origine seulement (le cookie de session part avec la connexion WebSocket).
    allowRequest: (req, cb) => {
      const o = req.headers.origin;
      cb(null, !o || o === origin);
    },
  });

  const emit: Emit = (room, event, payload) => {
    io.to(room).emit(event, payload);
  };
  opts.bindEmit(emit);

  io.use((socket, next) => {
    const token = parseCookie(socket.handshake.headers.cookie ?? '')[SESSION_COOKIE];
    socket.data.userId = null;
    if (!token) return next();
    resolveSession(opts.db, token)
      .then((s) => {
        socket.data.userId = s?.userId ?? null;
        if (s) void socket.join(`user:${s.userId}`);
        next();
      })
      .catch(() => next(new Error('session indisponible')));
  });

  const tableOf = (raw: unknown): string | null =>
    typeof raw === 'string' && raw.length <= 40 && opts.tables(raw) ? raw : null;

  io.on(
    'connection',
    (socket: Socket<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap, SocketData>) => {
      const userId = socket.data.userId;
      if (userId) {
        // Présence : on compte les onglets du joueur (salon user:<id>) ; le premier connecte, le dernier déconnecte.
        if ((io.sockets.adapter.rooms.get(`user:${userId}`)?.size ?? 0) === 1)
          opts.presence?.(userId, true);
        socket.on('disconnect', () => {
          if (!io.sockets.adapter.rooms.get(`user:${userId}`)?.size) opts.presence?.(userId, false);
        });
      }

      socket.on('join', async (raw: unknown, ack?: Ack) => {
        const id = tableOf(raw);
        if (!id) return ack?.({ error: 'table inconnue', code: 'no_table' });
        await socket.join(`table:${id}`);
        const table = opts.tables(id)!;
        try {
          const [mine, chat] = await Promise.all([
            userId ? table.mine(userId) : null,
            opts.chat.history(id),
          ]);
          ack?.({ view: table.view(), mine, chat });
        } catch (err) {
          ack?.(errorOf(err));
        }
      });

      socket.on('leave', async (raw: unknown) => {
        const id = tableOf(raw);
        if (id) await socket.leave(`table:${id}`);
      });

      socket.on('chat:send', async (raw: unknown, ack?: Ack) => {
        try {
          if (!userId) throw new AppError(401, 'connexion requise', 'unauthorized');
          const { room, text } = chatSendSchema.parse(raw);
          const msg: ChatMessage = await opts.chat.send(userId, room, text);
          io.to(`table:${room}`).emit('chat:msg', msg);
          ack?.({ ok: true });
        } catch (err) {
          ack?.(
            err instanceof AppError
              ? errorOf(err)
              : { error: 'message invalide', code: 'bad_message' },
          );
        }
      });
    },
  );

  // Avant la fermeture du serveur HTTP : les WebSockets ouverts l'empêcheraient de se terminer.
  app.addHook('preClose', (done) => {
    io.local.disconnectSockets(true);
    io.engine.close();
    done();
  });
  return io;
}
