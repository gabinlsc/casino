import { describe, expect, it } from 'vitest';
import {
  LIMIT_RELAX_DELAY_MS,
  addPlayTime,
  effectiveLimit,
  isStricter,
  playBlock,
  requestLimit,
} from './responsible';
import { daysBetween, parisDay, parisMonth } from './time';

describe('jour de Paris', () => {
  it('bascule à minuit heure de Paris, été comme hiver', () => {
    expect(parisDay(Date.parse('2026-01-15T22:59:59Z'))).toBe('2026-01-15'); // UTC+1
    expect(parisDay(Date.parse('2026-01-15T23:00:00Z'))).toBe('2026-01-16');
    expect(parisDay(new Date('2026-07-15T21:59:59Z'))).toBe('2026-07-15'); // UTC+2
    expect(parisDay(new Date('2026-07-15T22:00:00Z'))).toBe('2026-07-16');
    expect(parisMonth(Date.parse('2026-11-30T23:30:00Z'))).toBe('2026-12');
  });
  it('écart en jours, y compris au changement d’heure', () => {
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2);
    expect(daysBetween('2026-10-24', '2026-10-26')).toBe(2);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
  });
});

describe('limite de temps de jeu', () => {
  const none = { current: null, pending: undefined, pendingAt: null };
  it('plus stricte : immédiate', () => {
    const s = requestLimit(none, 60, 0);
    expect(effectiveLimit(s, 0)).toBe(60);
    expect(effectiveLimit(requestLimit(s, 30, 5), 5)).toBe(30);
  });
  it('moins stricte ou supprimée : seulement après 24 h', () => {
    const s = requestLimit({ current: 60, pending: undefined, pendingAt: null }, 120, 1000);
    expect(effectiveLimit(s, 1000)).toBe(60);
    expect(effectiveLimit(s, 1000 + LIMIT_RELAX_DELAY_MS - 1)).toBe(60);
    expect(effectiveLimit(s, 1000 + LIMIT_RELAX_DELAY_MS)).toBe(120);
    const off = requestLimit({ current: 60, pending: undefined, pendingAt: null }, null, 0);
    expect(effectiveLimit(off, LIMIT_RELAX_DELAY_MS)).toBeNull();
  });
  it('redemander la limite en vigueur annule une demande en attente', () => {
    const s = requestLimit({ current: 60, pending: 240, pendingAt: 99 }, 60, 0);
    expect(s).toEqual({ current: 60, pending: undefined, pendingAt: null });
  });
  it('une demande arrivée à terme devient la référence', () => {
    const s = { current: 60, pending: 120, pendingAt: 10 };
    expect(requestLimit(s, 30, 20)).toEqual({ current: 30, pending: undefined, pendingAt: null });
    expect(requestLimit(s, 240, 20).current).toBe(120);
  });
  it('comparaison', () => {
    expect(isStricter(30, null)).toBe(true);
    expect(isStricter(null, 30)).toBe(false);
    expect(isStricter(60, 30)).toBe(false);
  });
});

describe('temps de jeu', () => {
  it('compte les intervalles plafonnés à 2 minutes et repart à zéro chaque jour', () => {
    let t = addPlayTime(null, 'd1', 0);
    t = addPlayTime(t, 'd1', 30_000);
    t = addPlayTime(t, 'd1', 30_000 + 3_600_000); // pause d'une heure : 120 s seulement
    expect(t.seconds).toBe(150);
    expect(addPlayTime(t, 'd1', t.lastAt - 5_000).seconds).toBe(150); // horloge qui recule
    expect(addPlayTime(t, 'd2', t.lastAt + 1000)).toMatchObject({ day: 'd2', seconds: 0 });
  });
});

describe('peut-on jouer ?', () => {
  const ok = { adult: true, pauseUntil: null, limitMinutes: null, playedTodaySeconds: 0 };
  it('majorité, pause, limite', () => {
    expect(playBlock(ok, 0)).toBeNull();
    expect(playBlock({ ...ok, adult: false }, 0)).toBe('adult');
    expect(playBlock({ ...ok, pauseUntil: 100 }, 99)).toBe('paused');
    expect(playBlock({ ...ok, pauseUntil: 100 }, 100)).toBeNull();
    expect(playBlock({ ...ok, limitMinutes: 30, playedTodaySeconds: 1799 }, 0)).toBeNull();
    expect(playBlock({ ...ok, limitMinutes: 30, playedTodaySeconds: 1800 }, 0)).toBe('limit');
  });
});
