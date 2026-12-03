// Test de charge de CASINO : N joueurs simultanés contre une pile de production (après `pnpm build`).
//  - 120 profils glsc.fr en 20 Sit & Go (20 tables de poker de 6, qui jouent pour de vrai) ;
//  - 200 joueurs au crash (mise, attente, encaissement) ;
//  - 180 joueurs aux dés et aux machines à sous ;
//  - chacun garde une connexion temps réel (Socket.IO) ouverte, comme un navigateur.
// Chaque joueur a sa propre adresse (X-Forwarded-For), comme des joueurs réels derrière nginx.
// Usage : node tools/load/run.mjs [secondes]   (BASE=http://127.0.0.1:3001 par défaut, serveur direct)
// Nécessite le service de profils factice des e2e (PROFILES_URL) et GUEST_SIGNUPS_PER_HOUR élevé.
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';

const require = createRequire(new URL('../../apps/web/package.json', import.meta.url));
const { io } = require('socket.io-client');

const BASE = process.env.BASE ?? 'http://127.0.0.1:3001';
const DURATION = Number(process.argv[2] ?? 180) * 1000;
const N_SNG = Number(process.env.SNG ?? 20);
const N_CRASH = Number(process.env.CRASH ?? 200);
const N_SOLO = Number(process.env.SOLO ?? 180);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = (a, b) => a + Math.random() * (b - a);
const hex = (n) =>
  Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('');
const rid = () => `ld${hex(20)}`;

// ---- Mesures ----
const lat = new Map();
const errors = new Map();
const counts = new Map();
const bump = (m, k, n = 1) => m.set(k, (m.get(k) ?? 0) + n);
const record = (op, ms) => {
  if (!lat.has(op)) lat.set(op, []);
  lat.get(op).push(ms);
};
const pct = (arr, p) => arr[Math.min(arr.length - 1, Math.floor((p / 100) * arr.length))];

let ipSeq = 0;
class Player {
  constructor(kind) {
    this.kind = kind;
    ipSeq++;
    this.ip = `10.${(ipSeq >> 16) & 255}.${(ipSeq >> 8) & 255}.${ipSeq & 255}`;
    this.cookies = new Map();
    if (kind === 'profile') this.cookies.set('glsc_sid', `e2e_${hex(16)}_Ld${ipSeq.toString(36)}`);
  }
  cookieHeader() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }
  async call(op, method, path, body) {
    const t0 = performance.now();
    let res;
    try {
      res = await fetch(BASE + path, {
        method,
        headers: {
          'x-forwarded-for': this.ip,
          cookie: this.cookieHeader(),
          ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch (e) {
      bump(errors, `${op}: réseau (${e.cause?.code ?? e.message})`);
      return null;
    }
    const text = await res.text();
    record(op, performance.now() - t0);
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [kv] = c.split(';');
      const i = kv.indexOf('=');
      this.cookies.set(kv.slice(0, i), kv.slice(i + 1));
    }
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* corps vide */
    }
    this.lastCode = json?.code ?? null;
    if (!res.ok) {
      bump(errors, `${op}: ${res.status} ${json?.code ?? ''}`);
      return null;
    }
    return json;
  }
  connect() {
    const t0 = performance.now();
    return new Promise((resolve) => {
      this.socket = io(BASE, {
        path: '/ws/socket.io',
        transports: ['websocket'],
        extraHeaders: { cookie: this.cookieHeader(), 'x-forwarded-for': this.ip },
        reconnection: false,
      });
      this.socket.onAny((ev) => bump(counts, `événement ${ev}`));
      this.socket.on('connect', () => {
        record('temps réel : connexion', performance.now() - t0);
        resolve(true);
      });
      this.socket.on('connect_error', (e) => {
        bump(errors, `temps réel : ${e.message}`);
        resolve(false);
      });
    });
  }
  join(table) {
    const t0 = performance.now();
    return new Promise((resolve) =>
      this.socket.emit('join', table, (ack) => {
        record('temps réel : rejoindre une table', performance.now() - t0);
        if (ack?.error) bump(errors, `join: ${ack.code}`);
        resolve(ack);
      }),
    );
  }
  async enter() {
    if (this.kind === 'profile') {
      await this.call('entrée (profil)', 'GET', '/api/me');
      await this.call('majorité', 'POST', '/api/me/adult', { adult: true });
    } else await this.call('entrée (invité)', 'POST', '/api/auth/guest', { adult: true });
  }
}

let stop = false;

async function soloLoop(p) {
  await p.enter();
  await p.connect();
  await p.join('roulette-live');
  while (!stop) {
    if (Math.random() < 0.5)
      await p.call('dés : partie', 'POST', '/api/games/dice/play', {
        requestId: rid(),
        bet: { amount: 10, chance: 5_000, over: false },
      });
    else
      await p.call('machine à sous : tour', 'POST', '/api/games/slots-fruits/play', {
        requestId: rid(),
        bet: { lineBet: 1 },
      });
    bump(counts, 'parties solo');
    await sleep(jitter(800, 2_500));
  }
}

async function crashLoop(p) {
  await p.enter();
  await p.connect();
  while (!stop) {
    let r = await p.call('crash : mise', 'POST', '/api/games/crash/play', {
      requestId: rid(),
      bet: { amount: 20, auto: null },
    });
    // Manche déjà en cours (réponse perdue, serveur redémarré) : on la reprend, comme le site au chargement.
    if (!r && p.lastCode === 'round_in_progress') {
      const g = await p.call('crash : reprise', 'GET', '/api/games/crash');
      if (g?.current?.roundId) {
        r = g.current;
        bump(counts, 'manches de crash reprises');
      }
    }
    if (r) {
      await sleep(jitter(300, 2_500));
      const done = await p.call('crash : encaisser', 'POST', '/api/games/crash/act', {
        roundId: r.roundId,
        step: 0,
        action: { cashout: true },
      });
      if (done) bump(counts, 'parties de crash');
    }
    await sleep(jitter(500, 2_000));
  }
}

const started = new Set();
async function pokerLoop(p) {
  await p.enter();
  await p.connect();
  const reg = await p.call('Sit & Go : inscription', 'POST', '/api/poker/poker-sng/register', {
    requestId: rid(),
  });
  if (!reg) return;
  let table = null;
  while (!stop && !table) {
    await sleep(1_000);
    const lobby = await p.call('poker : salle', 'GET', '/api/poker');
    if (lobby?.sng?.mine?.status === 'playing') table = lobby.sng.mine.id;
  }
  if (!table) return;
  started.add(table);
  await p.join(table);
  while (!stop) {
    const s = await p.call('poker : état de la table', 'GET', `/api/poker/tables/${table}`);
    const v = s?.view;
    if (!v || !s.mine) break; // éliminé
    if (v.phase === 'playing' && v.toAct === s.mine.seat && v.legal) {
      const x = Math.random();
      const action = v.legal.check
        ? x < 0.2 && v.legal.raise
          ? { type: 'raise', to: v.legal.raise.max }
          : { type: 'check' }
        : x < 0.35
          ? { type: 'fold' }
          : x < 0.55 && v.legal.raise
            ? { type: 'raise', to: v.legal.raise.max }
            : { type: 'call' };
      const ok = await p.call('poker : décision', 'POST', `/api/poker/tables/${table}/act`, {
        hand: v.hand,
        step: v.steps,
        action,
      });
      if (ok) bump(counts, 'décisions de poker');
    }
    await sleep(jitter(400, 900));
  }
}

async function main() {
  console.log(
    `Charge : ${N_SNG * 6} joueurs de poker (${N_SNG} Sit & Go), ${N_CRASH} au crash, ${N_SOLO} en solo, ${DURATION / 1000} s`,
  );
  const t0 = Date.now();
  const tasks = [];
  // Arrivées étalées sur 20 secondes.
  const ramp = (fn, p, i, n) =>
    tasks.push(
      sleep((i / n) * 20_000).then(() => fn(p).catch((e) => bump(errors, `boucle: ${e.message}`))),
    );
  const nPoker = N_SNG * 6;
  for (let i = 0; i < nPoker; i++) ramp(pokerLoop, new Player('profile'), i, nPoker);
  for (let i = 0; i < N_CRASH; i++) ramp(crashLoop, new Player('guest'), i, N_CRASH);
  for (let i = 0; i < N_SOLO; i++) ramp(soloLoop, new Player('guest'), i, N_SOLO);
  const tick = setInterval(() => {
    const n = [...lat.values()].reduce((a, b) => a + b.length, 0);
    console.log(
      `${Math.round((Date.now() - t0) / 1000)} s : ${n} requêtes, ${started.size} tables de Sit & Go lancées, ${[...errors.values()].reduce((a, b) => a + b, 0)} erreurs`,
    );
  }, 15_000);
  await sleep(DURATION);
  stop = true;
  clearInterval(tick);
  await Promise.race([Promise.all(tasks), sleep(15_000)]);
  const secs = (Date.now() - t0) / 1000;

  console.log('\n== Latences (ms) ==');
  console.log(
    'opération'.padEnd(34),
    'n'.padStart(7),
    'p50'.padStart(7),
    'p95'.padStart(7),
    'p99'.padStart(7),
    'max'.padStart(7),
  );
  for (const [op, arr] of [...lat].sort()) {
    arr.sort((a, b) => a - b);
    console.log(
      op.padEnd(34),
      String(arr.length).padStart(7),
      ...[50, 95, 99].map((q) => pct(arr, q).toFixed(0).padStart(7)),
      arr.at(-1).toFixed(0).padStart(7),
    );
  }
  const total = [...lat.values()].reduce((a, b) => a + b.length, 0);
  console.log(`\nDébit moyen : ${(total / secs).toFixed(0)} requêtes/s sur ${secs.toFixed(0)} s`);
  console.log(`Tables de Sit & Go lancées : ${started.size}`);
  console.log('\n== Compteurs ==');
  for (const [k, v] of [...counts].sort()) console.log(`${k}: ${v}`);
  console.log('\n== Erreurs ==');
  if (!errors.size) console.log('aucune');
  for (const [k, v] of [...errors].sort((a, b) => b[1] - a[1])) console.log(`${v} × ${k}`);
  process.exit(0);
}

main();
