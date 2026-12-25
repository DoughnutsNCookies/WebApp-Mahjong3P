// Game server for training and testing the chess game's AI. Same frames and config as server.ts (see there), so the
// Python side is shared; only the game is different.
//
//   { "envs": 64, "seats": ["ai","ai","ai"], "seed": 1 }                    self-play
//   { "envs": 64, "seats": ["ai","normal","normal"], "evalDeals": 500, "seed": 7 }   every deal with the AI in each seat
//
// teacher: a style whose own move is sent along with every decision, for imitate.py (in the player number: player + 8 * slot).
// Seats: ai (the trainer decides) or a rule-based style: easy, normal, patient, tuned. Money is in units of RM4.00.

import { appendFileSync } from 'node:fs';
import { makeRng } from '../engine/rng';
import { applyActionInPlace, ChessState, newRound, playerView, PlayerView, sameAction, waitingFor } from '../chess/game';
import { encodeHidden, encodeView, OBS, Order, orderOf, PRIV, slotActions, SLOTS } from '../chess/encode';
import { Style, styleAction, STYLES } from '../chess/bots';

type Seat = 'ai' | 'easy' | 'normal' | 'patient' | 'tuned';
interface Config { envs: number; seats: Seat[]; seed: number; evalDeals?: number; statsFile?: string; teacher?: Exclude<Seat, 'ai'> }
const cfg: Config = { envs: 64, seats: ['ai', 'ai', 'ai'], seed: 1, ...JSON.parse(process.argv[2] ?? '{}') };
const SCALE = 400;
const styles: Record<Exclude<Seat, 'ai'>, Style> = {
  ...STYLES,
  // These two never change, so results stay comparable if the normal bot does. Patient only takes sets worth more than a
  // point; tuned is the normal bot of 2026-12-25, the yardstick the AI has to beat.
  patient: { point: 0.8, out: 0, small: 9, big: -9, look: 0.35 },
  tuned: { point: 1.12, out: 0, small: 9, big: 0.6, look: 0.35 },
};
const rng = makeRng(cfg.seed);

interface Env { id: number; game: ChessState | null; seats: Seat[]; deal: number; aiSeat: number }
const jobs: { deal: number; aiSeat: number }[] = [];
if (cfg.evalDeals) for (let d = 0; d < cfg.evalDeals; d++) for (let s = 0; s < 3; s++) jobs.push({ deal: d, aiSeat: s });
const bot = cfg.seats.find((s) => s !== 'ai') ?? 'normal';

let rounds = 0;
function startRound(env: Env): boolean {
  if (cfg.evalDeals) {
    const job = jobs.shift();
    if (!job) { env.game = null; return false; }
    env.deal = job.deal;
    env.aiSeat = job.aiSeat;
    env.seats = [0, 1, 2].map((p) => (p === job.aiSeat ? 'ai' : bot));
    env.game = newRound(cfg.seed * 100000 + job.deal, 0);
  } else {
    const shift = rounds % 3;
    env.seats = [0, 1, 2].map((p) => cfg.seats[(p + shift) % 3]);
    env.aiSeat = env.seats.indexOf('ai');
    env.deal = rounds;
    env.game = newRound(Math.floor(rng() * 2 ** 31), Math.floor(rng() * 3));
  }
  rounds++;
  return true;
}
const envs: Env[] = Array.from({ length: cfg.envs }, (_, id) => ({ id, game: null, seats: cfg.seats, deal: 0, aiSeat: 0 }));
envs.forEach(startRound);

let pending: { env: Env; player: number; view: PlayerView; order: Order; slots: ReturnType<typeof slotActions> }[] = [];
const done: number[] = [];

function advance(env: Env) {
  while (env.game) {
    const g = env.game;
    if (g.phase === 'ended') {
      const r = g.result!;
      if (cfg.statsFile) {
        const p = env.aiSeat;
        appendFileSync(cfg.statsFile, JSON.stringify({
          deal: env.deal, aiSeat: p, winner: r.winner ?? null, from: r.from ?? null, points: r.score?.points ?? null, base: r.score?.base ?? null,
          bonuses: r.score?.bonuses.map((b) => b.label) ?? [], total: r.total, melds: g.players.map((x) => x.melds.map((m) => m.type)), side: r.side.map((x) => x.total),
          throws: g.discardsMade,
        }) + '\n');
      }
      done.push(env.id, env.deal, env.aiSeat, r.total[0] / SCALE, r.total[1] / SCALE, r.total[2] / SCALE);
      if (!startRound(env)) return;
      continue;
    }
    const waiting = waitingFor(g);
    const b = waiting.find((p) => env.seats[p] !== 'ai');
    if (b !== undefined) {
      applyActionInPlace(g, styleAction(g, b, styles[env.seats[b] as Exclude<Seat, 'ai'>]));
      continue;
    }
    for (const p of waiting) {
      const view = playerView(g, p);
      const order = orderOf(view, view.melds[p].flatMap((m) => m.tiles));
      pending.push({ env, player: p, view, order, slots: slotActions(view, order) });
    }
    return;
  }
}

function sendFrame() {
  const n = pending.length;
  const nDone = done.length / 6;
  const bytes = 20 + n * 8 + n * OBS * 4 + n * PRIV * 4 + n * SLOTS + nDone * 24;
  const buf = Buffer.alloc(4 + bytes);
  [bytes, n, nDone, OBS, SLOTS, PRIV].forEach((x, i) => buf.writeUInt32LE(x, i * 4));
  let o = 24;
  for (const d of pending) {
    let who = d.player;
    if (cfg.teacher) {
      const move = styleAction(d.env.game!, d.player, styles[cfg.teacher]);
      who += 8 * d.slots.findIndex((a) => a && sameAction(a, move));
    }
    buf.writeInt32LE(d.env.id, o);
    buf.writeInt32LE(who, o + 4);
    o += 8;
  }
  const obs = new Float32Array(n * OBS);
  const hidden = new Float32Array(n * PRIV);
  pending.forEach((d, i) => { encodeView(d.view, d.order, obs, i * OBS); encodeHidden(d.env.game!, d.player, d.order, hidden, i * PRIV); });
  for (const a of [obs, hidden]) { Buffer.from(a.buffer).copy(buf, o); o += a.byteLength; }
  for (const d of pending) { for (let a = 0; a < SLOTS; a++) buf[o + a] = d.slots[a] ? 1 : 0; o += SLOTS; }
  Buffer.from(new Float32Array(done).buffer).copy(buf, o);
  done.length = 0;
  process.stdout.write(buf);
}

function onActions(slots: Int32Array) {
  if (slots.length !== pending.length) throw new Error(`Expected ${pending.length} moves, got ${slots.length}`);
  const touched = new Set<Env>();
  pending.forEach((d, i) => {
    // An earlier answer in the same batch may have settled the claim.
    if (!waitingFor(d.env.game!).includes(d.player)) return;
    const a = d.slots[slots[i]];
    if (!a) throw new Error(`Illegal slot ${slots[i]} for player ${d.player}`);
    applyActionInPlace(d.env.game!, a);
    touched.add(d.env);
  });
  pending = [];
  for (const env of touched) advance(env);
  sendFrame();
}

let inbox = Buffer.alloc(0);
process.stdin.on('data', (chunk: Buffer) => {
  inbox = Buffer.concat([inbox, chunk]);
  while (inbox.length >= 4) {
    const len = inbox.readUInt32LE(0);
    if (inbox.length < 4 + len) break;
    const frame = inbox.subarray(4, 4 + len);
    inbox = inbox.subarray(4 + len);
    const n = frame.readInt32LE(0);
    const slots = new Int32Array(n);
    for (let i = 0; i < n; i++) slots[i] = frame.readInt32LE(4 + i * 4);
    onActions(slots);
  }
});
process.stdin.on('end', () => process.exit(0));
for (const env of envs) advance(env);
sendFrame();
