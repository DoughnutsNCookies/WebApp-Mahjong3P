// Who pays whom, in whole sen. Every pair of players settles once; see docs/CHESS.md for the worked example.

import { CHESS_RULES, ChessRules } from './rules';

export function chartSen(points: number, rules: ChessRules = CHESS_RULES): number {
  let sen = 0;
  for (const [p, s] of rules.chart) if (points >= p) sen = s;
  return sen;
}

/** Each loser pays the winner the chart amount, whoever threw the tile. */
export function chartPayout(winner: number, points: number, rules: ChessRules = CHESS_RULES): number[] {
  const sen = chartSen(points, rules);
  return [0, 1, 2].map((p) => (p === winner ? 2 * sen : -sen));
}

/** Every pair, the winner included, settles the difference in side points. */
export function sidePayout(side: number[], rules: ChessRules = CHESS_RULES): number[] {
  return side.map((mine, p) => side.reduce((a, theirs, q) => a + (q === p ? 0 : mine - theirs), 0) * rules.sideSen);
}
