// Points of a winning hand, and the side points everyone settles at the end of a round.

import { CHESS_RULES, ChessRules } from './rules';
import { IMPOSSIBLE, makeSplitter, setPoints, setsWith, SetType, Splitter, TileSet } from './sets';
import { colourOf, counts, isGeneral, Kind, pieceOf } from './tiles';

/** A set shown on the table. */
export interface Meld extends TileSet {
  type: 'three' | 'four' | 'mixed3' | 'mixed4' | 'line';
  /** The claimed tile and who threw it. */
  claimed: Kind;
  from: number;
}

export interface ScoredSet extends TileSet { outside: boolean; points: number }
export interface Bonus { label: string; points: number }
export interface Score {
  /** Everything: sets plus bonuses. */
  points: number;
  /** Points from the sets alone (this has to reach the minimum). */
  base: number;
  sets: ScoredSet[];
  bonuses: Bonus[];
}

const anySets = makeSplitter({ loose: IMPOSSIBLE, point: 1 });
const sameSets = makeSplitter({ loose: IMPOSSIBLE, point: 1, sameOnly: true });

/** Splitters that favour one piece's full sets, for the last tile (made when first needed). */
const lucky = new Map<string, Splitter>();
function luckySplitter(piece: number, sameOnly: boolean, extra: ChessRules['lastTile']): Splitter {
  const key = `${piece} ${sameOnly} ${extra.fourColours} ${extra.fourInside}`;
  let s = lucky.get(key);
  if (!s) lucky.set(key, s = makeSplitter({ loose: IMPOSSIBLE, point: 1, sameOnly, lucky: { piece, mixed4: extra.fourColours, four: extra.fourInside } }));
  return s;
}

const scored = (s: TileSet, outside: boolean): ScoredSet => ({
  type: s.type, tiles: s.tiles, outside, points: setPoints(s.type, isGeneral(s.tiles[0]) && s.type !== 'line', outside),
});
const sum = (sets: ScoredSet[]) => sets.reduce((a, s) => a + s.points, 0);
const SAME: SetType[] = ['three', 'four', 'pair', 'general'];

export interface WinInput {
  /** Concealed tiles; for a self-drawn win this includes the tile drawn. */
  hand: Kind[];
  melds: Meld[];
  /** The discard being won on, if any: the set it completes counts as outside. */
  discard?: Kind;
  /** The tile turned over after the win. */
  lastTile?: Kind;
}

/** The best score of a complete hand, or null if it isn't complete or its sets don't reach the minimum. */
export function scoreWin(w: WinInput, rules: ChessRules = CHESS_RULES): Score | null {
  const n = counts(w.hand);
  const tiles = [...w.hand, ...w.melds.flatMap((m) => m.tiles), ...(w.discard === undefined ? [] : [w.discard])];
  const threeColours = new Set(tiles.map(colourOf)).size <= 3;
  let best: Score | null = null;
  // The last tile counts by its piece, whatever its colour (all four of a colour are already used in four the same).
  const last = w.lastTile === undefined || isGeneral(w.lastTile) ? null : pieceOf(w.lastTile);
  const splitters = last === null ? [anySets, sameSets]
    : [anySets, sameSets, luckySplitter(last, false, rules.lastTile), luckySplitter(last, true, rules.lastTile)];

  const consider = (sets: ScoredSet[]) => {
    const base = sum(sets);
    if (base < rules.minPoints) return;
    const bonuses: Bonus[] = [];
    if (w.discard === undefined) bonuses.push({ label: 'Self-drawn 自摸', points: rules.bonus.selfDrawn });
    const same = sets.filter((s) => s.type === 'three' || s.type === 'four');
    if (same.length >= rules.pongHuSets && sets.every((s) => SAME.includes(s.type))) {
      bonuses.push(same.every((s) => !s.outside)
        ? { label: 'Kang kang hu', points: rules.bonus.kangHu }
        : { label: 'Pong pong hu', points: rules.bonus.pongHu });
    }
    if (threeColours) bonuses.push({ label: 'Only three colours', points: rules.bonus.threeColours });
    if (!tiles.some(isGeneral)) bonuses.push({ label: 'No generals', points: rules.bonus.noGenerals });
    if (last !== null) {
      for (const s of sets) {
        if (pieceOf(s.tiles[0]) !== last || (s.type !== 'mixed4' && s.type !== 'four')) continue;
        const { fourColours, fourInside, fourOutside } = rules.lastTile;
        bonuses.push(s.type === 'mixed4' ? { label: 'Last tile, four colours', points: fourColours }
          : { label: `Last tile, four the same ${s.outside ? 'outside' : 'inside'}`, points: s.outside ? fourOutside : fourInside });
      }
    }
    const points = base + bonuses.reduce((a, b) => a + b.points, 0);
    if (!best || points > best.points) best = { points, base, sets, bonuses };
  };

  /** Splits what's still in the hand, both freely and as same-tile sets only (for a pong hu). */
  const finish = (melds: ScoredSet[], extra: ScoredSet[]) => {
    for (const s of splitters) {
      if (s.value(n) < 0) continue;
      consider([...melds, ...extra, ...s.split(n).sets.map((x) => scored(x, false))]);
    }
  };

  /** A tile in hand (or the discard) that is the fourth of a shown three makes it four the same, outside. */
  const withFourths = (melds: ScoredSet[], extra: ScoredSet[], from = 0) => {
    finish(melds, extra);
    for (let i = from; i < melds.length; i++) {
      const k = melds[i].tiles[0];
      if (melds[i].type !== 'three' || !n[k]) continue;
      n[k]--;
      withFourths(melds.map((m, j) => (j === i ? scored({ type: 'four', tiles: [k, k, k, k] }, true) : m)), extra, i + 1);
      n[k]++;
    }
  };

  const shown = w.melds.map((m) => scored(m, true));
  const d = w.discard;
  if (d === undefined) withFourths(shown, []);
  else {
    for (const s of setsWith(n, d)) {
      s.tiles.forEach((t) => n[t]--);
      withFourths(shown, [scored({ type: s.type, tiles: [...s.tiles, d] }, true)]);
      s.tiles.forEach((t) => n[t]++);
    }
    const i = shown.findIndex((m) => m.type === 'three' && m.tiles[0] === d);
    if (i >= 0) withFourths(shown.map((m, j) => (j === i ? scored({ type: 'four', tiles: [d, d, d, d] }, true) : m)), []);
  }
  return best;
}

export interface SidePoints { total: number; generals: number; fours: { kind: Kind; outside: boolean; points: number }[] }

/**
 * Side points: every general is 1 however it is used, four the same (not generals) is 2 outside or 4 inside.
 * A fourth tile still in hand beside a shown three counts as outside, and so does a four won on a discard.
 */
export function sidePoints(hand: Kind[], melds: Meld[], discard?: Kind): SidePoints {
  const all = [...hand, ...melds.flatMap((m) => m.tiles), ...(discard === undefined ? [] : [discard])];
  const inHand = counts(hand);
  const generals = all.filter(isGeneral).length;
  const same = new Set(melds.filter((m) => m.type === 'three' || m.type === 'four').map((m) => m.tiles[0]));
  const fours: SidePoints['fours'] = [];
  inHand.forEach((n, kind) => {
    if (isGeneral(kind)) return;
    if (n === 4) fours.push({ kind, outside: false, points: 4 });
    else if ((n === 3 && discard === kind) || (same.has(kind) && counts(all)[kind] === 4)) fours.push({ kind, outside: true, points: 2 });
  });
  return { total: generals + fours.reduce((a, f) => a + f.points, 0), generals, fours };
}
