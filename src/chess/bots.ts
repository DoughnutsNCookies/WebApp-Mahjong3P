// Rule-based bots for the chess game. They decide from their own PlayerView only.
//
//   easy:   finishes the hand as fast as it can and hardly looks at points.
//   normal: weighs points against speed (22 are needed to win) and looks one draw ahead before throwing.

import { ChessState, playerView, PlayerView, Action } from './game';
import { makeSplitter, setPoints, setsWith, Splitter } from './sets';
import { counts, isGeneral, Kind, KINDS } from './tiles';

export type ChessBot = 'easy' | 'normal';

/** What a point is worth against one tile that fits nothing (tuned with scripts/chess-sim.ts). */
export const POINT: Record<ChessBot, number> = { easy: 0.1, normal: 0.8 };
const splitters = new Map<number, Splitter>();
const splitter = (point: number) => {
  let s = splitters.get(point);
  if (!s) splitters.set(point, s = makeSplitter({ loose: -1, point }));
  return s;
};

/** Copies of each kind this player can't see. */
function unseen(v: PlayerView): number[] {
  const left = new Array<number>(KINDS).fill(4);
  for (const t of [...v.hand, ...v.melds.flat().flatMap((m) => m.tiles), ...v.discards.flat()]) left[t]--;
  return left;
}

function bestThrow(n: number[], live: number[], s: Splitter, look: boolean): { tile: Kind; value: number } {
  const options: { tile: Kind; value: number }[] = [];
  for (let k = 0; k < KINDS; k++) {
    if (!n[k] || isGeneral(k)) continue;
    n[k]--;
    options.push({ tile: k, value: s.value(n) });
    n[k]++;
  }
  const top = Math.max(...options.map((o) => o.value));
  if (!look) return options.find((o) => o.value === top)!;
  let best = { tile: -1, value: -Infinity };
  for (const o of options) {
    if (o.value < top - 0.35) continue; // look a draw ahead only from the near-best throws
    n[o.tile]--;
    let sum = 0, tiles = 0;
    for (let d = 0; d < KINDS; d++) {
      if (!live[d]) continue;
      n[d]++;
      sum += live[d] * s.value(n);
      n[d]--;
      tiles += live[d];
    }
    n[o.tile]++;
    const value = tiles ? sum / tiles : o.value;
    if (value > best.value) best = { tile: o.tile, value };
  }
  return best;
}

export function botAction(state: ChessState, player: number, level: ChessBot, point = POINT[level]): Action {
  const v = playerView(state, player);
  const win = v.legal.find((a) => a.type === 'win' || a.type === 'selfWin');
  if (win) return win;
  const s = splitter(point);
  const n = counts(v.hand);

  if (v.phase === 'turn') {
    const kong = v.legal.find((a) => a.type === 'addKong');
    if (kong && kong.type === 'addKong') {
      // Worth it unless the tile is doing something better in the hand (added, the set goes from 1 point to 6).
      const now = s.value(n);
      n[kong.tile]--;
      const after = s.value(n) + 5 * point;
      n[kong.tile]++;
      if (after >= now) return kong;
    }
    const legal = v.legal.filter((a) => a.type === 'discard');
    if (v.hand.every(isGeneral)) return legal[0];
    return { type: 'discard', player, tile: bestThrow(n, unseen(v), s, level !== 'easy').tile };
  }

  const tile = v.pending!.tile;
  const now = s.value(n);
  let best: Action = v.legal.find((a) => a.type === 'pass')!;
  let bestValue = now + 0.2;
  for (const set of setsWith(n, tile)) {
    const a = v.legal.find((x) => (set.type === 'three' && x.type === 'pong') || (set.type === 'four' && x.type === 'claimKong')
      || (x.type === 'chow' && x.tiles.length === set.tiles.length && x.tiles.every((t, i) => t === set.tiles[i])));
    if (!a || set.type === 'pair') continue;
    set.tiles.forEach((t) => n[t]--);
    const value = bestThrow(n, [], s, false).value + setPoints(set.type, false, true) * point;
    set.tiles.forEach((t) => n[t]++);
    if (value > bestValue) { best = a; bestValue = value; }
  }
  return best;
}

