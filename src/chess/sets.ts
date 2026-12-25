// Splitting concealed tiles into sets. Chow lines tie three pieces together one colour at a time; everything
// else stays within one piece, so each piece's four colour counts (0-4 each, 625 combinations) are solved once
// in a table, and a hand is solved by trying every number of lines.

import { colourOf, COLOURS, GENERAL, Kind, kindOf, pieceOf } from './tiles';

export type SetType =
  | 'general' // a general on its own
  | 'pair'
  | 'three' // three the same
  | 'four' // four the same
  | 'mixed3' // one piece in three colours
  | 'mixed4' // one piece in four colours
  | 'line'; // 將士象 or 車馬包 in one colour

export interface TileSet { type: SetType; tiles: Kind[] }

/** Points of a set. Only three and four the same differ between inside and outside. */
export function setPoints(type: SetType, general: boolean, outside: boolean): number {
  switch (type) {
    case 'general': return 1;
    case 'pair': return 0;
    case 'three': return general ? 5 : outside ? 1 : 3;
    case 'four': return general ? 10 : outside ? 6 : 8;
    case 'mixed3': return general ? 3 : 1;
    case 'mixed4': return general ? 10 : 4;
    case 'line': return 1;
  }
}

const STEP = [1, 5, 25, 125];
export const IMPOSSIBLE = -1e6;

interface Part { type: SetType | 'loose'; colours: number[]; take: number }
interface Table { value: Float64Array; choice: (Part | null)[]; loose: Uint8Array }

export interface SplitOptions {
  /** Value of a tile left over; IMPOSSIBLE for complete hands only. */
  loose: number;
  /** Value of one point. */
  point: number;
  /** Only pairs, threes, fours and single generals (for a pong hu). */
  sameOnly?: boolean;
  /** Extra points for full sets of one piece (the last tile's). */
  lucky?: { piece: number; mixed4: number; four: number };
}

function buildTable(general: boolean, o: SplitOptions, extra?: SplitOptions['lucky']): Table {
  const parts: Part[] = [];
  const add = (type: Part['type'], colours: number[]) => parts.push({ type, colours, take: colours.reduce((a, c) => a + STEP[c], 0) });
  for (let c = 0; c < COLOURS; c++) {
    if (general) add('general', [c]);
    else { add('pair', [c, c]); add('loose', [c]); }
    add('three', [c, c, c]);
    add('four', [c, c, c, c]);
    if (!general && !o.sameOnly) add('mixed3', [0, 1, 2, 3].filter((x) => x !== c));
  }
  if (!o.sameOnly) add('mixed4', [0, 1, 2, 3]);

  const value = new Float64Array(625);
  const choice: Table['choice'] = new Array(625).fill(null);
  const loose = new Uint8Array(625); // tiles left over in the best split
  for (let i = 1; i < 625; i++) {
    const n = STEP.map((s) => Math.floor(i / s) % 5);
    value[i] = IMPOSSIBLE;
    for (const p of parts) {
      if ([0, 1, 2, 3].some((c) => p.colours.filter((x) => x === c).length > n[c])) continue;
      const v = value[i - p.take] + (p.type === 'loose' ? o.loose
        : (setPoints(p.type, general, false) + (extra && (p.type === 'mixed4' || p.type === 'four') ? extra[p.type] : 0)) * o.point);
      if (v > value[i]) { value[i] = v; choice[i] = p; loose[i] = loose[i - p.take] + (p.type === 'loose' ? 1 : 0); }
    }
  }
  return { value, choice, loose };
}

export interface Splitter {
  /** Best value of these concealed tiles (counts per kind); very negative if they can't be split. */
  value(n: ArrayLike<number>): number;
  /** How many tiles are left over in that best split (much faster than split). */
  loose(n: ArrayLike<number>): number;
  /** The split that gives it, with any tiles left over. */
  split(n: ArrayLike<number>): { sets: TileSet[]; loose: Kind[] };
}

export function makeSplitter(o: SplitOptions): Splitter {
  const G = buildTable(true, o);
  const N = buildTable(false, o);
  const L = o.lucky && buildTable(o.lucky.piece === GENERAL, o, o.lucky);
  const of = (piece: number) => (L && piece === o.lucky!.piece ? L : piece === GENERAL ? G : N);
  const at = (n: ArrayLike<number>, piece: number) => {
    const b = piece * 4;
    return n[b] + 5 * n[b + 1] + 25 * n[b + 2] + 125 * n[b + 3];
  };

  /** Best for three pieces that can form lines; `lines` is how many of each colour, coded like the counts. */
  const group = (n: ArrayLike<number>, first: number): { value: number; lines: number } => {
    const [A, B, C] = [of(first), of(first + 1), of(first + 2)];
    const a = at(n, first), b = at(n, first + 1), c = at(n, first + 2);
    let value = A.value[a] + B.value[b] + C.value[c];
    let lines = 0;
    if (o.sameOnly) return { value, lines };
    const lim = [0, 1, 2, 3].map((x) => Math.min(n[first * 4 + x], n[first * 4 + 4 + x], n[first * 4 + 8 + x]));
    for (let w = 0; w <= lim[0]; w++) for (let x = 0; x <= lim[1]; x++) for (let y = 0; y <= lim[2]; y++) for (let z = 0; z <= lim[3]; z++) {
      const off = w + 5 * x + 25 * y + 125 * z;
      if (!off) continue;
      const v = (w + x + y + z) * o.point + A.value[a - off] + B.value[b - off] + C.value[c - off];
      if (v > value) { value = v; lines = off; }
    }
    return { value, lines };
  };

  return {
    value: (n) => group(n, 0).value + group(n, 3).value + of(6).value[at(n, 6)],
    loose(n) {
      let sum = of(6).loose[at(n, 6)];
      for (const first of [0, 3]) {
        const { lines } = group(n, first);
        for (let x = 0; x < 3; x++) sum += of(first + x).loose[at(n, first + x) - lines];
      }
      return sum;
    },
    split(n) {
      const sets: TileSet[] = [];
      const loose: Kind[] = [];
      const walk = (piece: number, i: number) => {
        const t = of(piece);
        while (i > 0) {
          const p = t.choice[i];
          if (!p) throw new Error('No split');
          const tiles = p.colours.map((c) => kindOf(piece, c));
          if (p.type === 'loose') loose.push(...tiles);
          else sets.push({ type: p.type, tiles });
          i -= p.take;
        }
      };
      for (const first of [0, 3]) {
        const { lines } = group(n, first);
        STEP.forEach((s, c) => {
          for (let i = Math.floor(lines / s) % 5; i > 0; i--) sets.push({ type: 'line', tiles: [0, 1, 2].map((x) => kindOf(first + x, c)) });
        });
        for (let x = 0; x < 3; x++) walk(first + x, at(n, first + x) - lines);
      }
      walk(6, at(n, 6));
      return { sets, loose };
    },
  };
}

/** The sets tile `k` can complete from a hand: the hand tiles each one uses. Pairs are only for winning. */
export function setsWith(n: ArrayLike<number>, k: Kind): TileSet[] {
  const out: TileSet[] = [];
  const piece = pieceOf(k), colour = colourOf(k);
  if (n[k] >= 1) out.push({ type: 'pair', tiles: [k] });
  if (n[k] >= 2) out.push({ type: 'three', tiles: [k, k] });
  if (n[k] >= 3) out.push({ type: 'four', tiles: [k, k, k] });
  const others = [0, 1, 2, 3].filter((c) => c !== colour).map((c) => kindOf(piece, c));
  others.forEach((skip) => {
    const two = others.filter((x) => x !== skip);
    if (two.every((x) => n[x])) out.push({ type: 'mixed3', tiles: two });
  });
  if (others.every((x) => n[x])) out.push({ type: 'mixed4', tiles: others });
  if (piece < 6) {
    const first = piece < 3 ? 0 : 3;
    const two = [first, first + 1, first + 2].filter((p) => p !== piece).map((p) => kindOf(p, colour));
    if (two.every((x) => n[x])) out.push({ type: 'line', tiles: two });
  }
  return out;
}

