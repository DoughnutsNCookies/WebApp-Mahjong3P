// Makes lessons for the chess AI: positions from its own games, with what each of its best few moves earns when the rest
// of the round is played out many times. Every move faces the same deals, and nothing hidden from the player is used.
//   npx tsx scripts/chess-teach.ts <out file> <seed> <minutes>        (run several at once; read by training/improve.py)
// Record: OBS half floats, 6 slots (int16, -1 none), 6 averages in sen (float32). The first move is the AI's own choice.
import { appendFileSync, readFileSync } from 'node:fs';
import { applyActionInPlace, botAction, ChessState, newRound, redeal, waitingFor } from '../src/chess';
import { CHESS_MODEL, parseChessModel } from '../src/chess/ai';
import { encodeView, OBS, orderOf, slotActions } from '../src/chess/encode';
import { playerView } from '../src/chess/game';
import { forward } from '../src/ai/web';
import { makeRng } from '../src/engine';

const [file, seed, minutes] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4])];
const MOVES = 6, DEALS = 48;
const w = readFileSync(`public/ai/${CHESS_MODEL.file}`);
const model = parseChessModel(w.buffer.slice(w.byteOffset, w.byteOffset + w.byteLength));
const rng = makeRng(seed);
const until = Date.now() + minutes * 60_000;

const copy = (s: ChessState): ChessState => ({
  ...s, actions: [], events: [],
  players: s.players.map((p) => ({ hand: p.hand.slice(), melds: p.melds.map((m) => ({ ...m, tiles: m.tiles.slice() })), discards: p.discards.slice(), discardAt: p.discardAt.slice() })),
  pending: s.pending && { ...s.pending, responses: s.pending.responses.slice() },
});
let out: Buffer[] = [];
while (Date.now() < until) {
  const g = newRound(Math.floor(rng() * 2 ** 31), Math.floor(rng() * 3));
  // The others are the AI too, or the bot in a third of the rounds.
  const bots = rng() < 0.33;
  const learner = Math.floor(rng() * 3);
  while (g.phase !== 'ended') {
    const p = waitingFor(g)[0];
    if (bots && p !== learner) { applyActionInPlace(g, botAction(g, p, 'normal')); continue; }
    const v = playerView(g, p);
    const o = orderOf(v, v.melds[p].flatMap((m) => m.tiles));
    const slots = slotActions(v, o);
    const x = new Float32Array(OBS);
    encodeView(v, o, x, 0);
    const scores = forward(model, x);
    const ranked = slots.flatMap((a, i) => (a ? [i] : [])).sort((a, b) => scores[b] - scores[a]);
    // Half the real decisions, so more rounds are seen.
    if (ranked.length > 1 && rng() < 0.5) {
      const tried = ranked.slice(0, MOVES);
      const sum = tried.map(() => 0);
      for (let d = 0; d < DEALS; d++) {
        const world = redeal(g, p, rng);
        tried.forEach((slot, i) => {
          const s = copy(world);
          applyActionInPlace(s, slots[slot]!);
          while (s.phase !== 'ended') applyActionInPlace(s, botAction(s, waitingFor(s)[0], 'normal'));
          sum[i] += s.result!.total[p];
        });
      }
      const rec = Buffer.alloc(OBS * 2 + MOVES * 2 + MOVES * 4);
      Buffer.from(new Float16Array(x).buffer).copy(rec, 0);
      for (let i = 0; i < MOVES; i++) {
        rec.writeInt16LE(tried[i] ?? -1, OBS * 2 + i * 2);
        rec.writeFloatLE(i < tried.length ? sum[i] / DEALS : 0, OBS * 2 + MOVES * 2 + i * 4);
      }
      out.push(rec);
      if (out.length >= 50) { appendFileSync(file, Buffer.concat(out)); out = []; }
    }
    // A few unusual moves, so it also learns to recover.
    applyActionInPlace(g, slots[rng() < 0.03 ? ranked[Math.floor(rng() * ranked.length)] : ranked[0]]!);
  }
}
if (out.length) appendFileSync(file, Buffer.concat(out));
