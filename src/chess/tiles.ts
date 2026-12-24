// Tiles of the Sabah chess game (Four Colour tiles): 7 chess pieces x 4 colours x 4 copies = 112.
// kind = piece * 4 + colour. Played with a normal mahjong set, the winds are the generals and 1-4 / 6-9 of
// each suit are the other six pieces.

export type Kind = number;

export const PIECES = 7;
export const COLOURS = 4;
export const KINDS = PIECES * COLOURS; // 28
export const GENERAL = 0;
export const SOLDIER = 6;

export const PIECE_NAMES = ['General', 'Advisor', 'Elephant', 'Car', 'Horse', 'Cannon', 'Soldier'] as const;
export const PIECE_CHARS = ['將', '士', '象', '車', '馬', '包', '卒'] as const;
export const COLOUR_NAMES = ['Red', 'Yellow', 'Green', 'White'] as const;

const PIECE_CODES = 'GAECHPS'; // P = cannon (paau)
const COLOUR_CODES = 'rygw';

export const pieceOf = (k: Kind) => k >> 2;
export const colourOf = (k: Kind) => k & 3;
export const kindOf = (piece: number, colour: number): Kind => piece * COLOURS + colour;
export const isGeneral = (k: Kind) => k < COLOURS;

export const code = (k: Kind) => PIECE_CODES[pieceOf(k)] + COLOUR_CODES[colourOf(k)];
export const name = (k: Kind) => `${COLOUR_NAMES[colourOf(k)]} ${PIECE_NAMES[pieceOf(k)].toLowerCase()}`;
export const format = (ks: Kind[]) => ks.map(code).join(' ');

export function parseTile(c: string): Kind {
  const p = PIECE_CODES.indexOf(c[0]);
  const col = COLOUR_CODES.indexOf(c[1]);
  if (c.length !== 2 || p < 0 || col < 0) throw new Error(`Unknown tile: ${c}`);
  return kindOf(p, col);
}
/** "Gr Gr Cy" -> kinds. */
export const parse = (text: string): Kind[] => text.trim().split(/\s+/).filter(Boolean).map(parseTile);

export const fullSet = (): Kind[] => Array.from({ length: KINDS * 4 }, (_, i) => i >> 2);

export function counts(ks: Kind[]): number[] {
  const n = new Array<number>(KINDS).fill(0);
  for (const k of ks) n[k]++;
  return n;
}

/** The pieces that make a line (將士象 or 車馬包) with this one, or null for a soldier. */
export function linePieces(piece: number): number[] | null {
  if (piece === SOLDIER) return null;
  return piece < 3 ? [0, 1, 2] : [3, 4, 5];
}
