// House rules of the Sabah chess game, from Sean and the family's points sheet (2026-12-24). See docs/CHESS.md.

export interface ChessRules {
  /** Fewest points to win, counted before any bonus. */
  minPoints: number;
  /** What each loser pays the winner, in sen, by points (always even). At or above the last entry pays that. */
  chart: [points: number, sen: number][];
  /** One side point, in sen. */
  sideSen: number;
  /** Bonuses, added once the hand already has minPoints. */
  bonus: { selfDrawn: number; pongHu: number; kangHu: number; threeColours: number; noGenerals: number };
  /**
   * After a win the winner turns over the last tile. Each of their sets of that same piece pays extra: one piece in
   * four colours, or four the same (inside or outside), generals included. It never helps to reach minPoints.
   */
  lastTile: { fourColours: number; fourInside: number; fourOutside: number };
  /** Tiles never drawn: with this many left the round ends without a winner (Sean, 2026-12-24). */
  leftOver: number;
  /** ASSUMPTION: a pong hu or kang hu needs at least this many sets of three or four the same. */
  pongHuSets: number;
}

export const CHESS_RULES: ChessRules = {
  minPoints: 22,
  chart: [[22, 100], [24, 140], [26, 160], [28, 180], [30, 200], [32, 300], [34, 400], [36, 500], [38, 600], [40, 1000]],
  sideSen: 20,
  bonus: { selfDrawn: 2, pongHu: 6, kangHu: 12, threeColours: 12, noGenerals: 6 },
  lastTile: { fourColours: 4, fourInside: 6, fourOutside: 6 }, // outside was 4 until 2026-12-25
  leftOver: 5,
  pongHuSets: 4,
};

/** Tiles held between turns; a winning hand is one more. An even winning hand always scores even points. */
export const HAND = 21;
