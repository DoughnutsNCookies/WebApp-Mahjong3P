// How your hand is laid out: groups of tiles you can drag about. Pure functions, no React.

import { counts, isGeneral, Kind, setsWith } from '../../chess';

export type Groups = Kind[][];
export interface Spot { group: number; index: number }
/** Where a dragged tile lands: inside a group (before `index`), or as a new group before group `at`. */
export type Drop = ({ to: 'group' } & Spot) | { to: 'new'; at: number };

/** Moves one tile. Groups left empty disappear. */
export function moveTile(groups: Groups, from: Spot, drop: Drop): Groups {
  const out = groups.map((g) => g.slice());
  const [tile] = out[from.group].splice(from.index, 1);
  if (drop.to === 'new') out.splice(drop.at, 0, [tile]);
  else {
    // Taking the tile out first shifts everything after it in the same group.
    const shift = drop.group === from.group && drop.index > from.index ? 1 : 0;
    out[drop.group].splice(drop.index - shift, 0, tile);
  }
  return out.filter((g) => g.length);
}

export function removeAt(groups: Groups, at: Spot): Groups {
  return groups.map((g, i) => (i === at.group ? g.filter((_, j) => j !== at.index) : g)).filter((g) => g.length);
}

/** Your layout brought up to date with the real hand: tiles that have gone drop out, new ones join at the end. */
export function reconcile(groups: Groups, hand: Kind[]): Groups {
  const left = counts(hand);
  const kept = groups.map((g) => g.filter((t) => left[t] > 0 && left[t]-- > 0)).filter((g) => g.length);
  return [...kept, ...left.flatMap((n, k) => Array.from({ length: n }, () => [k]))];
}

/** Whether these tiles are exactly one set, a pair, or a general. */
export function isSet(tiles: Kind[]): boolean {
  if (tiles.length < 2) return tiles.length === 1 && isGeneral(tiles[0]);
  const [first, ...rest] = tiles;
  const want = rest.slice().sort((a, b) => a - b).join();
  return setsWith(counts(rest), first).some((s) => s.tiles.slice().sort((a, b) => a - b).join() === want);
}
