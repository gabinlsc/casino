/**
 * Effets sonores SYNTHÉTISÉS avec l'API Web Audio : aucun fichier à télécharger, aucune licence, démarrage instantané.
 * Le contexte audio n'est créé qu'au premier geste de l'utilisateur (politique d'autoplay des navigateurs).
 * Le choix muet/son est mémorisé (localStorage, avec repli si indisponible).
 */
const KEY = 'casino:muted';
let ctx: AudioContext | null = null;
let muted = false;
const listeners = new Set<() => void>();

try {
  muted = window.localStorage.getItem(KEY) === '1';
} catch {
  // stockage indisponible (navigation privée) : son activé par défaut
}

export const isMuted = (): boolean => muted;

export function setMuted(value: boolean): void {
  muted = value;
  try {
    window.localStorage.setItem(KEY, value ? '1' : '0');
  } catch {
    // ignoré
  }
  listeners.forEach((l) => l());
}

export function onMuteChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function audio(): AudioContext | null {
  if (muted) return null;
  if (!ctx) {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/** À appeler sur un geste utilisateur : débloque l'audio pour les sons déclenchés plus tard (résultats, rappels). */
export function unlockAudio(): void {
  if (!ctx && !muted) audio();
  else if (ctx?.state === 'suspended') void ctx.resume();
}

interface Tone {
  freq: number;
  at?: number;
  dur?: number;
  type?: OscillatorType;
  gain?: number;
  slideTo?: number;
}

function play(tones: Tone[]): void {
  const a = audio();
  if (!a) return;
  const now = a.currentTime;
  for (const t of tones) {
    const start = now + (t.at ?? 0);
    const dur = t.dur ?? 0.12;
    const osc = a.createOscillator();
    const g = a.createGain();
    osc.type = t.type ?? 'sine';
    osc.frequency.setValueAtTime(t.freq, start);
    if (t.slideTo) osc.frequency.exponentialRampToValueAtTime(t.slideTo, start + dur);
    // Enveloppe courte : attaque rapide, extinction douce (évite les « clics »).
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(t.gain ?? 0.1, start + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(g).connect(a.destination);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }
}

/** Petits sons du casino : brefs, doux, jamais assourdissants. */
export const sfx = {
  click: () => play([{ freq: 620, dur: 0.05, type: 'square', gain: 0.04 }]),
  /** Jeton posé sur le tapis. */
  chip: () =>
    play([
      { freq: 1800, dur: 0.04, type: 'triangle', gain: 0.06 },
      { freq: 2400, at: 0.03, dur: 0.05, type: 'triangle', gain: 0.04 },
    ]),
  /** Carte distribuée. */
  card: () => play([{ freq: 900, dur: 0.06, type: 'sawtooth', gain: 0.03, slideTo: 300 }]),
  /** Cran d'un rouleau, d'une roue, d'une bille. */
  tick: () => play([{ freq: 1200, dur: 0.025, type: 'square', gain: 0.025 }]),
  win: () =>
    play([
      { freq: 523.25, dur: 0.12, type: 'triangle', gain: 0.1 },
      { freq: 659.25, at: 0.12, dur: 0.12, type: 'triangle', gain: 0.1 },
      { freq: 783.99, at: 0.24, dur: 0.22, type: 'triangle', gain: 0.1 },
    ]),
  bigWin: () =>
    play([
      { freq: 392, dur: 0.1, type: 'triangle', gain: 0.11 },
      { freq: 523.25, at: 0.1, dur: 0.1, type: 'triangle', gain: 0.11 },
      { freq: 659.25, at: 0.2, dur: 0.1, type: 'triangle', gain: 0.11 },
      { freq: 783.99, at: 0.3, dur: 0.1, type: 'triangle', gain: 0.11 },
      { freq: 1046.5, at: 0.4, dur: 0.45, type: 'triangle', gain: 0.12 },
    ]),
  lose: () => play([{ freq: 260, dur: 0.22, type: 'sawtooth', gain: 0.05, slideTo: 140 }]),
  /** Bonus récupéré : pluie de jetons. */
  coins: () =>
    play(
      [0, 1, 2, 3, 4, 5].map((i) => ({
        freq: 1500 + i * 180,
        at: i * 0.06,
        dur: 0.06,
        type: 'triangle' as const,
        gain: 0.05,
      })),
    ),
  /** Rappel (temps de jeu) : deux notes douces. */
  notice: () =>
    play([
      { freq: 660, dur: 0.14, type: 'sine', gain: 0.08 },
      { freq: 880, at: 0.16, dur: 0.2, type: 'sine', gain: 0.08 },
    ]),
};
