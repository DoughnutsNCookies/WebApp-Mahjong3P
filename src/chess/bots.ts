// Rule-based bots for the chess game. They decide from their own PlayerView only.
//
//   easy:   finishes the hand as fast as it can and hardly looks at points.
//   normal: weighs points against speed (22 are needed to win), counts the tiles that would win at once, and only takes a
//           thrown tile when the set is worth it. Its numbers were tuned by playing (scripts/chess-tune.ts).

import { ChessState, playerView, PlayerView, Action } from './game';
import { IMPOSSIBLE, makeSplitter, setPoints, setsWith, Splitter } from './sets';
import { counts, isGeneral, Kind, KINDS } from './tiles';

export type ChessBot = 'easy' | 'normal';

/** A playing style, in units of one tile that fits nothing. */
export interface Style {
  /** What a point is worth. */
  point: number;
  /** What each unseen tile that would win at once is worth. */
  out: number;
  /** How much better a 1-point set (pong, chow) must leave the hand before it is taken. */
  small: number;
  /** The same for sets worth 4 or 6. */
  big: number;
  /** Throws this close to the best get a look one draw ahead. 0: no look. */
  look: number;
}

export const STYLES: Record<ChessBot, Style> = {
  easy: { point: 0.1, out: 0, small: 0.2, big: 0.2, look: 0 },
  // Tuned 2026-12-25: RM0.53 a round better than the first version (0.8, 0, 0.2, 0.2, 0.35), +/- 0.01. It never calls for a
  // single point, and takes a kong or four colours only when that clearly improves the hand.
  normal: { point: 1.12, out: 0, small: 9, big: 0.6, look: 0.35 },
};

const splitters = new Map<number, Splitter>();
const splitter = (point: number) => {
  let s = splitters.get(point);
  if (!s) splitters.set(point, s = makeSplitter({ loose: -1, point }));
  return s;
};
/** Points of a complete hand; far below zero when it isn't one. */
const complete = makeSplitter({ loose: IMPOSSIBLE, point: 1 });

/** Copies of each kind this player can't see. */
function unseen(v: PlayerView): number[] {
  const left = new Array<number>(KINDS).fill(4);
  for (const t of [...v.hand, ...v.melds.flat().flatMap((m) => m.tiles), ...v.discards.flat()]) left[t]--;
  return left;
}

/** Unseen tiles that would finish this hand with enough points, if you drew them. */
function outs(n: number[], live: number[], shown: number, min: number): number {
  let sum = 0;
  for (let d = 0; d < KINDS; d++) {
    if (!live[d]) continue;
    n[d]++;
    if (complete.value(n) + shown >= min) sum += live[d];
    n[d]--;
  }
  return sum;
}

/** The best tile to throw from a hand of one too many, and what the hand is then worth. */
function bestThrow(n: number[], live: number[], st: Style, shown: number, min: number): { tile: Kind; value: number } {
  const s = splitter(st.point);
  const options: { tile: Kind; value: number }[] = [];
  for (let k = 0; k < KINDS; k++) {
    if (!n[k] || isGeneral(k)) continue;
    n[k]--;
    options.push({ tile: k, value: s.value(n) + (st.out ? st.out * outs(n, live, shown, min) : 0) });
    n[k]++;
  }
  const top = Math.max(...options.map((o) => o.value));
  if (!st.look) return options.find((o) => o.value === top)!;
  let best = { tile: -1, value: 0, ahead: -Infinity };
  for (const o of options) {
    if (o.value < top - st.look) continue; // look a draw ahead only from the near-best throws
    n[o.tile]--;
    let sum = 0, tiles = 0;
    for (let d = 0; d < KINDS; d++) {
      if (!live[d]) continue;
      n[d]++;
      sum += live[d] * s.value(n);
      n[d]--;
      tiles += live[d];
    }
    // The look only separates throws that are otherwise level; the tiles that win now count on top.
    const ahead = (tiles ? sum / tiles : o.value) + (o.value - s.value(n));
    n[o.tile]++;
    if (ahead > best.ahead) best = { ...o, ahead };
  }
  return best;
}

export const botAction = (state: ChessState, player: number, level: ChessBot): Action => styleAction(state, player, STYLES[level]);

export function styleAction(state: ChessState, player: number, st: Style): Action {
  const v = playerView(state, player);
  const win = v.legal.find((a) => a.type === 'win' || a.type === 'selfWin');
  if (win) return win;
  const s = splitter(st.point);
  const n = counts(v.hand);
  const min = v.rules.minPoints;
  const shown = v.melds[player].reduce((a, m) => a + setPoints(m.type, false, true), 0);

  if (v.phase === 'turn') {
    const kong = v.legal.find((a) => a.type === 'addKong');
    if (kong && kong.type === 'addKong') {
      // Worth it unless the tile is doing something better in the hand (added, the set goes from 1 point to 6).
      const now = s.value(n);
      n[kong.tile]--;
      const after = s.value(n) + 5 * st.point;
      n[kong.tile]++;
      if (after >= now) return kong;
    }
    if (v.hand.every(isGeneral)) return v.legal.find((a) => a.type === 'discard')!;
    return { type: 'discard', player, tile: bestThrow(n, unseen(v), st, shown, min).tile };
  }

  const pass = v.legal.find((a) => a.type === 'pass')!;
  if (v.legal.length === 1) return pass;
  const tile = v.pending!.tile;
  const live = unseen(v);
  const now = s.value(n) + (st.out ? st.out * outs(n, live, shown, min) : 0);
  let best: Action = pass;
  let bestGain = 0;
  for (const set of setsWith(n, tile)) {
    const a = v.legal.find((x) => (set.type === 'three' && x.type === 'pong') || (set.type === 'four' && x.type === 'claimKong')
      || (x.type === 'chow' && x.tiles.length === set.tiles.length && x.tiles.every((t, i) => t === set.tiles[i])));
    if (!a || set.type === 'pair') continue;
    const points = setPoints(set.type, false, true);
    set.tiles.forEach((t) => n[t]--);
    const after = bestThrow(n, live, { ...st, look: 0 }, shown + points, min).value + points * st.point;
    set.tiles.forEach((t) => n[t]++);
    const gain = after - now - (points > 1 ? st.big : st.small);
    if (gain > bestGain) { best = a; bestGain = gain; }
  }
  return best;
}
