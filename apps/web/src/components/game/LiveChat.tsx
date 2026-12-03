'use client';

import { CHAT_MAX_LENGTH, CHAT_RETENTION_DAYS, type ChatMessage } from '@casino/shared';
import { Send } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from '@/lib/toast';

const TIME = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  hour: '2-digit',
  minute: '2-digit',
});

/** Salon d'une table en direct. Lecture pour tous ; écriture pour les profils glsc.fr. */
export function LiveChat({
  messages,
  canChat,
  onSend,
}: {
  messages: ChatMessage[];
  canChat: boolean;
  onSend: (text: string) => Promise<{ ok: true } | { error: string }>;
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  const send = async () => {
    if (!text.trim() || sending) return;
    setSending(true);
    const res = await onSend(text);
    setSending(false);
    if ('error' in res) toast(res.error.charAt(0).toUpperCase() + res.error.slice(1), 'error');
    else setText('');
  };

  return (
    <section className="card bg-white p-4" aria-labelledby="chat-t">
      <h2 id="chat-t" className="mb-2 text-xl">
        Salon de la table
      </h2>
      <div
        ref={list}
        role="log"
        aria-label="Messages du salon"
        className="mb-3 h-48 overflow-y-auto rounded-md border-2 border-ink bg-cream p-2 text-sm"
        tabIndex={0}
      >
        <ol className="flex flex-col gap-1">
          {messages.length === 0 && <li className="italic">Aucun message pour l’instant.</li>}
          {messages.map((m) => (
            <li key={m.id} className="break-words">
              <span className="text-xs">{TIME.format(new Date(m.at))}</span>{' '}
              <strong>{m.name}</strong> : {m.text}
            </li>
          ))}
        </ol>
      </div>
      {canChat ? (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <label htmlFor="chat-input" className="sr-only">
            Message
          </label>
          <input
            id="chat-input"
            className="field min-w-0 flex-1"
            maxLength={CHAT_MAX_LENGTH}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Écrire au salon…"
            autoComplete="off"
          />
          <button className="btn btn-ink" disabled={sending || !text.trim()} aria-label="Envoyer">
            <Send className="h-4 w-4" strokeWidth={3} aria-hidden />
          </button>
        </form>
      ) : (
        <p className="text-sm font-medium">
          Le salon est réservé aux profils glsc.fr : tu peux lire, mais pas écrire.
        </p>
      )}
      <p className="mt-2 text-xs">
        Pas de liens, reste courtois. Messages conservés {CHAT_RETENTION_DAYS} jours.
      </p>
    </section>
  );
}
