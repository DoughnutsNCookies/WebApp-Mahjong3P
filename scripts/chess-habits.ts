// How the chess players really play, on the same deals: npx tsx scripts/chess-habits.ts [deals]
// Each player sits against two of the tuned bot, in every seat. Prints what it calls, how it wins and what it throws.
import { readFileSync } from 'node:fs';
import { Action, applyActionInPlace, ChessState, counts, isGeneral, legalActions, makeSplitter, newRound, setPoints, Style, styleAction, STYLES, waitingFor } from '../src/chess';
import { CHESS_MODEL, chessAiAction, parseChessModel } from '../src/chess/ai';

const deals = Number(process.argv[2] ?? 1500);
const b = readFileSync(`public/ai/${CHESS_MODEL.file}`);
const model = parseChessModel(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
const old: Style = { point: 0.8, out: 0, small: 0.2, big: 0.2, look: 0.35 };
const players: Record<string, (s: ChessState, p: number) => Action> = {
  'AI': (s, p) => chessAiAction(s, p, model),
  'improved bot': (s, p) => styleAction(s, p, STYLES.normal),
  'old bot': (s, p) => styleAction(s, p, old),
};
const read = makeSplitter({ loose: -1, point: 0.6 });
const pointsOf = (s: ChessState, p: number) => { const n = counts(s.players[p].hand); return (read.value(n) + read.loose(n)) / 0.6 + s.players[p].melds.reduce((a, m) => a + setPoints(m.type, false, true), 0); };
const kindOfCall = (a: Action) => (a.type === 'claimKong' ? 'kong (6)' : a.type === 'pong' ? 'pong (1)' : a.type === 'chow' ? (a.tiles.length === 3 ? 'four colours (4)' : a.tiles.every((t) => t >> 2 === a.tiles[0] >> 2) ? 'three colours (1)' : 'line (1)') : a.type);
const pct = (a: number, n: number) => `${((100 * a) / Math.max(1, n)).toFixed(0)}%`;

for (const [name, act] of Object.entries(players)) {
  const offered: Record<string, number> = {}, taken: Record<string, number> = {};
  const byPoints: Record<string, [number, number]> = {}, byLoose: Record<string, [number, number]> = {};
  const wins: Record<string, number> = {}, setsWon: Record<string, number> = {};
  let rounds = 0, won = 0, self = 0, base = 0, points = 0, fed = 0, sen = 0, passedWins = 0, winOffers = 0, melds = 0, wonTurns = 0, side = 0, setSum = 0;
  const throwsFirst = { single: 0, pair: 0, three: 0, all: 0 };
  for (let d = 0; d < deals; d++) for (let seat = 0; seat < 3; seat++) {
    const g = newRound(60_000_000 + d, 0);
    let mine = 0;
    while (g.phase !== 'ended') {
      const p = waitingFor(g)[0];
      if (p !== seat) { applyActionInPlace(g, styleAction(g, p, STYLES.normal)); continue; }
      const legal = legalActions(g, p);
      const a = act(g, p);
      if (legal.some((x) => x.type === 'win' || x.type === 'selfWin')) { winOffers++; if (a.type !== 'win' && a.type !== 'selfWin') passedWins++; }
      else if (g.phase === 'claim') {
        const kinds = new Set(legal.map(kindOfCall).filter((k) => k !== 'pass'));
        for (const k of kinds) offered[k] = (offered[k] ?? 0) + 1;
        const k = kindOfCall(a);
        if (k !== 'pass') taken[k] = (taken[k] ?? 0) + 1;
        if (kinds.has('kong (6)') || kinds.has('four colours (4)')) {
          const key = pointsOf(g, p) < 10 ? 'under 10' : pointsOf(g, p) < 16 ? '10 to 15' : '16 or more';
          const c = (byPoints[key] ??= [0, 0]); c[1]++; if (k === 'kong (6)' || k === 'four colours (4)') c[0]++;
          const loose = read.loose(counts(g.players[p].hand));
          const l = (byLoose[loose <= 2 ? '0-2 loose' : loose <= 4 ? '3-4 loose' : '5+ loose'] ??= [0, 0]); l[1]++; if (k === 'kong (6)' || k === 'four colours (4)') l[0]++;
        }
      } else if (a.type === 'discard') {
        mine++;
        const n = counts(g.players[p].hand);
        const piece = a.tile & ~3;
        throwsFirst.all++;
        if (n[a.tile] === 2) throwsFirst.pair++; else if (n[a.tile] >= 3) throwsFirst.three++;
        if (n[piece] + n[piece + 1] + n[piece + 2] + n[piece + 3] === 1) throwsFirst.single++;
      }
      applyActionInPlace(g, a);
    }
    const r = g.result!;
    rounds++; sen += r.total[seat]; side += r.sidePay[seat]; melds += g.players[seat].melds.length;
    if (r.from === seat) fed++;
    if (r.winner !== seat) continue;
    won++; wonTurns += mine; if (r.from === undefined) self++;
    base += r.score!.base; points += r.score!.points;
    for (const s of r.score!.sets) { const k = isGeneral(s.tiles[0]) && s.type !== 'line' ? 'generals' : s.type === 'three' || s.type === 'four' ? `${s.type} ${s.outside ? 'outside' : 'inside'}` : s.type; setsWon[k] = (setsWon[k] ?? 0) + s.points; setSum += s.points; }
    for (const x of r.score!.bonuses) wins[x.label] = (wins[x.label] ?? 0) + 1;
  }
  console.log(`\n== ${name}: ${(sen / rounds / 100).toFixed(2)} RM/round over ${rounds} rounds; wins ${pct(won, rounds)}, ${pct(self, won)} self-drawn, base ${(base / won).toFixed(1)}, with bonuses ${(points / won).toFixed(1)}; ${(wonTurns / won).toFixed(1)} throws to win; feeds a win ${pct(fed, rounds)}; side points ${(side / rounds / 100).toFixed(3)} RM; ${(melds / rounds).toFixed(2)} sets shown`);
  console.log('  calls taken:', Object.keys(offered).sort().map((k) => `${k} ${pct(taken[k] ?? 0, offered[k])} of ${offered[k]}`).join(', '));
  console.log('  kong or four colours taken, by points so far:', Object.entries(byPoints).map(([k, [a, n]]) => `${k} ${pct(a, n)} of ${n}`).join(', '), '| by loose tiles:', Object.entries(byLoose).map(([k, [a, n]]) => `${k} ${pct(a, n)} of ${n}`).join(', '));
  console.log('  turned down a win:', `${passedWins} of ${winOffers}`);
  console.log('  where winning points come from:', Object.entries(setsWon).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${pct(v, setSum)}`).join(', '));
  console.log('  throws:', `a piece it holds only one of ${pct(throwsFirst.single, throwsFirst.all)}, from a pair ${pct(throwsFirst.pair, throwsFirst.all)}, from three or four the same ${pct(throwsFirst.three, throwsFirst.all)}`);
  console.log('  bonuses per 100 wins:', Object.entries(wins).map(([k, v]) => `${k} ${((100 * v) / won).toFixed(1)}`).join(', '));
}
