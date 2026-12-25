// Playing styles of the chess game against each other: npx tsx scripts/chess-styles.ts [deals]
// Styles differ only in which thrown tiles they take; throws, added kongs and wins are the Normal bot's. Duplicate
// format: every deal is played in all six seatings, so the tiles cancel out, and errors are worked out per deal.
import { Action, applyActionInPlace, botAction, ChessState, newRound, playerView, waitingFor } from '../src/chess';

type Style = 'aggressive' | 'grabs all' | 'patient' | 'never calls' | 'normal';

/** Points of the set a call makes on the table (none of these are generals: those can't be thrown). */
const worth = (a: Action) => (a.type === 'claimKong' ? 6 : a.type === 'chow' && a.tiles.length === 3 ? 4 : a.type === 'pong' || a.type === 'chow' ? 1 : 0);

function act(s: ChessState, p: number, style: Style): Action {
  const normal = botAction(s, p, 'normal');
  if (s.phase !== 'claim' || style === 'normal' || normal.type === 'win') return normal;
  const legal = playerView(s, p).legal;
  const pass = legal.find((a) => a.type === 'pass')!;
  const best = (min: number, ok: (a: Action) => boolean = () => true) =>
    legal.filter((a) => worth(a) >= min && ok(a)).sort((a, b) => worth(b) - worth(a) || (a.type === 'pong' ? -1 : 1))[0];
  switch (style) {
    case 'aggressive': return best(1, (a) => a.type === 'pong' || a.type === 'claimKong') ?? normal; // chows as Normal does
    case 'grabs all': return best(1) ?? pass;
    case 'patient': return best(4) ?? pass;
    case 'never calls': return pass;
  }
}

const SEATS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];

function match(styles: [Style, Style, Style], deals: number, from: number) {
  const net = styles.map(() => [] as number[]);
  const stat = styles.map(() => ({ wins: 0, points: 0, self: 0, fed: 0, calls: 0, side: 0 }));
  let draws = 0, turns = 0;
  for (let d = 0; d < deals; d++) {
    const sum = [0, 0, 0];
    for (const seat of SEATS) {
      const g = newRound(from + d, 0);
      while (g.phase !== 'ended') { const p = waitingFor(g)[0]; applyActionInPlace(g, act(g, p, styles[seat[p]])); }
      const r = g.result!;
      turns += g.discardsMade;
      g.players.forEach((pl, p) => { stat[seat[p]].calls += pl.melds.length; stat[seat[p]].side += r.sidePay[p]; sum[seat[p]] += r.total[p]; });
      if (r.winner === undefined) { draws++; continue; }
      const w = stat[seat[r.winner]];
      w.wins++;
      w.points += r.score!.points;
      if (r.from === undefined) w.self++; else stat[seat[r.from]].fed++;
    }
    sum.forEach((x, i) => net[i].push(x / 6));
  }
  const rounds = deals * 6;
  const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;
  const error = (x: number[]) => { const m = mean(x); return 1.96 * Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / (x.length - 1) / x.length); };
  console.log(`\n${styles.join(' vs ')}: ${rounds} rounds, nobody won ${(100 * draws / rounds).toFixed(1)}%, ${(turns / rounds).toFixed(0)} throws a round`);
  styles.forEach((s, i) => {
    const t = stat[i];
    console.log(`  ${s.padEnd(12)} ${(mean(net[i]) / 100).toFixed(2).padStart(6)} RM/round +/- ${(error(net[i]) / 100).toFixed(2)} | wins ${(100 * t.wins / rounds).toFixed(1)}%, ${(t.points / Math.max(1, t.wins)).toFixed(1)} points, ${(100 * t.self / Math.max(1, t.wins)).toFixed(0)}% self-drawn | throws the winning tile ${(100 * t.fed / rounds).toFixed(1)}% | ${(t.calls / rounds).toFixed(1)} calls | side points ${(t.side / rounds / 100).toFixed(2)} RM`);
  });
  const lead = net[0].map((x, k) => x - net[1][k]);
  if (styles[0] !== styles[1]) console.log(`  ${styles[0]} minus ${styles[1]}: ${(mean(lead) / 100).toFixed(2)} RM/round +/- ${(error(lead) / 100).toFixed(2)}`);
}

const deals = Number(process.argv[2] ?? 3000);
match(['aggressive', 'patient', 'normal'], deals, 1);
match(['aggressive', 'patient', 'patient'], deals, 1);
match(['patient', 'aggressive', 'aggressive'], deals, 1);
for (const s of ['aggressive', 'grabs all', 'patient', 'never calls'] as Style[]) match([s, 'normal', 'normal'], deals, 1);
