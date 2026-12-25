// What a learning AI sees and can do in the chess game, as fixed-size numbers. Built only from the player's own view.
//
// The four colours are interchangeable, and so are advisor/elephant and car/horse/cannon: swapping them everywhere
// changes nothing about the game. So every view is first put into a standard order (Order), and the AI's moves are
// put back afterwards. It then learns each pattern once instead of up to 288 times.
//
// Moves, 66 slots:
//   0-27  throw kind k            28 pass    29 win    30 pong    31 kong a thrown tile
//   32-59 add kind k to a shown three
//   60-63 chow of one piece in three colours, by the colour left out    64 in four colours    65 a line

import { Action, ChessState, PlayerView, wallLeft } from './game';
import { IMPOSSIBLE, makeSplitter, setPoints } from './sets';
import { counts, isGeneral, Kind, KINDS, PIECES } from './tiles';

export const SLOTS = 66;

/** to[kind] is the kind's place in the standard order; from[] is the way back. */
export interface Order { to: number[]; from: number[] }

export function orderOf(v: Pick<PlayerView, 'hand' | 'pending'>, own: Kind[]): Order {
  const n = counts([...v.hand, ...own]);
  if (v.pending) n[v.pending.tile] += 0.5; // the offered tile matters too, a little less than one you hold
  const total = (piece: number) => n[piece * 4] + n[piece * 4 + 1] + n[piece * 4 + 2] + n[piece * 4 + 3];
  const peak = (piece: number) => Math.max(n[piece * 4], n[piece * 4 + 1], n[piece * 4 + 2], n[piece * 4 + 3]);
  const byPiece = (a: number, b: number) => total(b) - total(a) || peak(b) - peak(a) || a - b;
  const pieces = [0, ...[1, 2].sort(byPiece), ...[3, 4, 5].sort(byPiece), 6];
  // Colours by how many you hold, then by which pieces.
  const weight = [0, 1, 2, 3].map((c) => pieces.reduce((a, p, i) => a + n[p * 4 + c] * (1 + (PIECES - i) * 0.01), 0));
  const colours = [0, 1, 2, 3].sort((a, b) => weight[b] - weight[a] || a - b);
  const to = new Array<number>(KINDS);
  const from = new Array<number>(KINDS);
  pieces.forEach((p, i) => colours.forEach((c, j) => { to[p * 4 + c] = i * 4 + j; from[i * 4 + j] = p * 4 + c; }));
  return { to, from };
}

const isMixed = (tiles: Kind[], offered: Kind) => tiles.every((t) => t >> 2 === offered >> 2);

function slotOf(a: Action, o: Order, offered: Kind | undefined): number {
  switch (a.type) {
    case 'discard': return o.to[a.tile];
    case 'pass': return 28;
    case 'win': case 'selfWin': return 29;
    case 'pong': return 30;
    case 'claimKong': return 31;
    case 'addKong': return 32 + o.to[a.tile];
    case 'chow': {
      if (!isMixed(a.tiles, offered!)) return 65;
      if (a.tiles.length === 3) return 64;
      const used = [...a.tiles, offered!].map((t) => o.to[t] & 3);
      return 60 + [0, 1, 2, 3].find((c) => !used.includes(c))!;
    }
  }
}

export function slotActions(v: PlayerView, o: Order): (Action | null)[] {
  const out = new Array<Action | null>(SLOTS).fill(null);
  for (const a of v.legal) out[slotOf(a, o, v.pending?.tile)] = a;
  return out;
}

const opponentSize = KINDS * 2 + KINDS + 4;
/** Hints per throw: value, tiles that fit nothing, points, tiles that win at once, value a draw ahead. */
const THROW_HINTS = 5;
const CALL_HINTS = 4;
const CALLS = 8; // pong, kong, the six chows
export const OBS = KINDS * 4 // your hand, count >= 1, 2, 3, 4
  + KINDS + 3 // your shown tiles; shown points, sets, generals held
  + KINDS // unseen copies
  + 2 * opponentSize // next player, previous player: shown tiles, thrown tiles, last throw, [hand size, points shown, sets, dealer]
  + KINDS + 2 // the tile offered; from the player before you; claiming at all
  + 4 // draws left, you deal, win available and its points
  + 4 // your hand now: value, loose, points, winning tiles
  + KINDS * THROW_HINTS + CALLS * CALL_HINTS;
/** Hidden from the player, for the training coach only: the others' hands, the next draws, the last tile. */
export const PRIV = KINDS * 2 + KINDS * 3 + KINDS;

const value = makeSplitter({ loose: -1, point: 0.6 });
const complete = makeSplitter({ loose: IMPOSSIBLE, point: 1 });

/** Fills `out` from `at`. */
export function encodeView(v: PlayerView, o: Order, out: Float32Array, at: number): void {
  let i = at;
  const n = counts(v.hand);
  const mine = v.melds[v.me];
  for (let q = 0; q < KINDS; q++) { const c = n[o.from[q]]; for (let k = 0; k < 4; k++) out[i + k * KINDS + q] = c > k ? 1 : 0; }
  i += KINDS * 4;
  const spread = (ks: Kind[], by: number) => { for (const k of ks) out[i + o.to[k]] += by; i += KINDS; };
  const shownTiles = v.melds.map((ms) => ms.flatMap((m) => m.tiles));
  const shownPoints = v.melds.map((ms) => ms.reduce((a, m) => a + setPoints(m.type, false, true), 0));
  spread(shownTiles[v.me], 0.25);
  const shown = shownPoints[v.me];
  out[i++] = shown / 22;
  out[i++] = mine.length / 7;
  out[i++] = v.hand.filter(isGeneral).length / 8;
  const live = new Array<number>(KINDS).fill(4);
  for (const k of v.hand) live[k]--;
  for (const ks of shownTiles) for (const k of ks) live[k]--;
  for (const ks of v.discards) for (const k of ks) live[k]--;
  for (let k = 0; k < KINDS; k++) out[i + o.to[k]] = live[k] / 4;
  i += KINDS;
  for (const r of [1, 2]) {
    const p = (v.me + r) % 3;
    spread(shownTiles[p], 0.25);
    spread(v.discards[p], 0.25);
    const last = v.discards[p].at(-1);
    if (last !== undefined) out[i + o.to[last]] = 1;
    i += KINDS;
    out[i++] = (21 - shownTiles[p].length) / 21;
    out[i++] = shownPoints[p] / 22;
    out[i++] = v.melds[p].length / 7;
    out[i++] = v.dealer === p ? 1 : 0;
  }
  const offered = v.pending && v.pending.from !== v.me ? v.pending : null;
  if (offered) out[i + o.to[offered.tile]] = 1;
  i += KINDS;
  out[i++] = offered && (offered.from + 1) % 3 === v.me ? 1 : 0;
  out[i++] = offered ? 1 : 0;
  out[i++] = Math.max(0, v.wallLeft - v.rules.leftOver) / 43;
  out[i++] = v.dealer === v.me ? 1 : 0;
  const win = v.legal.find((a) => a.type === 'win' || a.type === 'selfWin');
  out[i++] = win ? 1 : 0;
  out[i++] = win ? Math.max(0, (offered ? 0 : complete.value(n)) + shown) / 40 : 0;

  // The hand read for it, as the bots do: how good, how many tiles fit nothing, points, tiles that win at once.
  const min = v.rules.minPoints;
  const outs = (extra: number) => {
    let sum = 0;
    for (let d = 0; d < KINDS; d++) if (live[d]) { n[d]++; if (complete.value(n) + shown + extra >= min) sum += live[d]; n[d]--; }
    return sum;
  };
  const read = (to: number, extra: number, step: number) => {
    // The value is points * 0.6 - loose tiles, so the points follow from the other two.
    const raw = value.value(n);
    const loose = value.loose(n);
    const points = (raw + loose) / 0.6 + shown + extra;
    out[to] = (raw + 0.6 * (shown + extra)) / 15;
    out[to + step] = loose / 8;
    out[to + step * 2] = points / 22;
    out[to + step * 3] = outs(extra) / 12;
  };
  read(i, 0, 1);
  i += 4;
  const hasThrow = v.phase === 'turn' && v.turn === v.me;
  if (hasThrow) {
    for (let k = 0; k < KINDS; k++) {
      if (!n[k] || isGeneral(k)) continue;
      n[k]--;
      read(i + o.to[k], 0, KINDS);
      let sum = 0, tiles = 0;
      for (let d = 0; d < KINDS; d++) if (live[d]) { n[d]++; sum += live[d] * value.value(n); n[d]--; tiles += live[d]; }
      out[i + KINDS * 4 + o.to[k]] = ((tiles ? sum / tiles : 0) + 0.6 * shown) / 15;
      n[k]++;
    }
  }
  i += KINDS * THROW_HINTS;
  if (offered) {
    for (const a of v.legal) {
      if (a.type !== 'pong' && a.type !== 'claimKong' && a.type !== 'chow') continue;
      const slot = slotOf(a, o, offered.tile);
      const call = slot < 60 ? slot - 30 : slot - 58; // pong 0, kong 1, chows 2-7
      const take = a.type === 'pong' ? [offered.tile, offered.tile] : a.type === 'claimKong' ? [offered.tile, offered.tile, offered.tile] : a.tiles;
      const points = a.type === 'claimKong' ? 6 : take.length === 3 ? 4 : 1;
      for (const t of take) n[t]--;
      // Its best throw afterwards.
      let best = -1, bestValue = -Infinity;
      for (let k = 0; k < KINDS; k++) if (n[k] && !isGeneral(k)) { n[k]--; const x = value.value(n); n[k]++; if (x > bestValue) { bestValue = x; best = k; } }
      if (best >= 0) { n[best]--; read(i + call, points, CALLS); n[best]++; }
      for (const t of take) n[t]++;
    }
  }
  i += CALLS * CALL_HINTS;
  if (i - at !== OBS) throw new Error(`view is ${i - at} numbers, not ${OBS}`);
}

export function encodeHidden(s: ChessState, me: number, o: Order, out: Float32Array, at: number): void {
  let i = at;
  for (const r of [1, 2]) { for (const k of s.players[(me + r) % 3].hand) out[i + o.to[k]] += 0.25; i += KINDS; }
  // Who draws next: the player after the one whose turn it is. Split the coming draws by who would get them.
  const left = Math.min(18, wallLeft(s) - s.rules.leftOver);
  for (let d = 0; d < left; d++) {
    const who = (s.turn + 1 + d - me + 6) % 3;
    out[i + who * KINDS + o.to[s.wall[s.head + d]]] += 1 / (1 + Math.floor(d / 3) * 0.5); // sooner counts more
  }
  i += KINDS * 3;
  out[i + o.to[s.wall[s.wall.length - 1]]] = 1;
  i += KINDS;
  if (i - at !== PRIV) throw new Error('hidden block size');
}
