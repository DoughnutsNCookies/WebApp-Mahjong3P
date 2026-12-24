'use client';

// Tiles of the chess game, as coloured chess pieces or as the normal mahjong tiles the family plays it with
// (Settings): winds are the generals, 1-4 and 6-9 of each suit are the other six pieces.

import { createContext, useContext } from 'react';
import { COLOUR_NAMES, colourOf, Kind, name, PIECE_CHARS, pieceOf } from '../../chess';
import type { ChessTiles } from '../storage';
import { Tile } from '../Tile';

export const TileStyle = createContext<ChessTiles>('chess');

type Suit = 'wind' | 'dot' | 'bamboo' | 'character';
/** [suit, first number] for each piece. 將士象 is a wind + 1-4 dots + 1-4 bamboo; 車馬包 is 6-9 of each suit. */
const MAHJONG: [Suit, number][] = [['wind', 1], ['dot', 1], ['bamboo', 1], ['dot', 6], ['bamboo', 6], ['character', 6], ['character', 1]];
const NUMERAL = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
const WIND = ['East', 'South', 'West', 'North'];

function mahjong(k: Kind): { suit: Suit; n: number } {
  const [suit, first] = MAHJONG[pieceOf(k)];
  return { suit, n: first + colourOf(k) };
}

export function tileName(k: Kind, style: ChessTiles): string {
  if (style === 'chess') return name(k);
  const { suit, n } = mahjong(k);
  return suit === 'wind' ? WIND[n - 1] : `${n} ${suit}`;
}

const ROWS: Record<number, number[]> = { 1: [1], 2: [1, 1], 3: [1, 2], 4: [2, 2], 6: [3, 3], 7: [1, 3, 3], 8: [4, 4], 9: [3, 3, 3] };

function BambooFace({ n }: { n: number }) {
  const rows = ROWS[n];
  const h = 38 / rows.length;
  return (
    <svg className="dot-face" viewBox="0 0 30 40" aria-hidden="true">
      {rows.flatMap((count, r) => Array.from({ length: count }, (_, i) => {
        const x = 15 + (i - (count - 1) / 2) * (count > 3 ? 7 : 9);
        const red = (n === 7 && r === 0) || (n === 9 && i === 1) || n === 1;
        const len = Math.min(h - 3, 17);
        return <rect key={`${r}-${i}`} x={x - 2} y={1 + h * r + (h - len) / 2} width={4} height={len} rx={2} className={red ? 'stick-red' : 'stick'} />;
      }))}
    </svg>
  );
}

export function ChessTile({ kind, size = 'small', selected, marked, dim, fx, title, onClick }: {
  kind: Kind;
  size?: 'hand' | 'small';
  selected?: boolean;
  /** Outlined: green for the hint or the better move, red for a mistake. */
  marked?: 'best' | 'bad';
  dim?: boolean;
  fx?: 'last' | 'arrive' | 'win';
  title?: string;
  onClick?: () => void;
}) {
  const style = useContext(TileStyle);
  const text = title ?? tileName(kind, style);
  const m = mahjong(kind);
  const common = { size, selected, marked, dim, fx, title: text, onClick };
  // Dots and winds are the main game's own tiles.
  if (style === 'mahjong' && m.suit === 'dot') return <Tile kind={m.n - 1} {...common} />;
  if (style === 'mahjong' && m.suit === 'wind') return <Tile kind={8 + m.n} {...common} />;

  const cls = ['tile', size, style === 'chess' ? `piece piece-${COLOUR_NAMES[colourOf(kind)].toLowerCase()}` : m.suit,
    selected && 'selected', marked && `mark-${marked}`, dim && 'dim', fx].filter(Boolean).join(' ');
  const face = style === 'chess' ? <span className="main">{PIECE_CHARS[pieceOf(kind)]}</span>
    : m.suit === 'bamboo' ? <BambooFace n={m.n} />
      : <span className="wan"><b>{NUMERAL[m.n - 1]}</b><b>萬</b></span>;
  if (onClick) {
    return <button type="button" className={cls} onClick={onClick} title={text} aria-label={text} aria-pressed={selected}>{face}</button>;
  }
  return <span className={cls} title={text} role="img" aria-label={text}>{face}</span>;
}
