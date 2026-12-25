// Plays whole rounds of the chess game bot against bot and checks every one: npx tsx scripts/chess-sim.ts [rounds] [level,level,level] [point for normal]
import { applyActionInPlace, botAction, ChessBot, newRound, STYLES, waitingFor } from '../src/chess';

const rounds = Number(process.argv[2] ?? 1000);
const levels = (process.argv[3] ?? 'normal,normal,normal').split(',') as ChessBot[];
if (process.argv[4]) STYLES.normal.point = Number(process.argv[4]);
const net = [0, 0, 0], wins = [0, 0, 0];
const points: number[] = [];
const bonus: Record<string, number> = {};
let self = 0, throws = 0, winnerPays = 0;
const t0 = Date.now();
for (let i = 0; i < rounds; i++) {
  const shift = i % 3; // every level takes every seat
  const g = newRound(5000 + Math.floor(i / 3), 0);
  while (g.phase !== 'ended') {
    const p = waitingFor(g)[0];
    applyActionInPlace(g, botAction(g, p, levels[(p + shift) % 3]));
  }
  const r = g.result!;
  throws += g.discardsMade;
  if (r.total.reduce((a, b) => a + b, 0) !== 0) throw new Error(`Round ${i}: money doesn't balance`);
  r.total.forEach((x, p) => { net[(p + shift) % 3] += x; });
  if (r.type !== 'win') continue;
  if (r.score!.points % 2 || r.score!.base < 22) throw new Error(`Round ${i}: ${r.score!.points} points (${r.score!.base} before bonuses)`);
  wins[(r.winner! + shift) % 3]++;
  points.push(r.score!.points);
  if (r.from === undefined) self++;
  if (r.total.some((x, p) => p !== r.winner && r.chart[p] + r.sidePay[p] > 0)) winnerPays++;
  for (const b of r.score!.bonuses) bonus[b.label] = (bonus[b.label] ?? 0) + 1;
}
points.sort((a, b) => a - b);
const pct = (n: number, of = rounds) => `${((100 * n) / of).toFixed(1)}%`;
console.log(`${rounds} rounds in ${((Date.now() - t0) / 1000).toFixed(1)} s: won ${pct(points.length)}, ${pct(self, points.length)} self-drawn, ${(throws / rounds).toFixed(0)} throws a round`);
console.log(`points: median ${points[points.length >> 1]}, top 10% ${points[Math.floor(points.length * 0.9)]}+, max ${points[points.length - 1]}; bonuses ${JSON.stringify(bonus)}; a loser ended ahead in ${winnerPays}`);
levels.forEach((l, i) => console.log(`  ${l}: ${(net[i] / rounds / 100).toFixed(2)} RM/round, wins ${pct(wins[i])}`));
