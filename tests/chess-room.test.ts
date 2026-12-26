import { describe, expect, it } from 'vitest';
import {
  Action, applyAction, botAction, CHESS_RULES, ChessState, legalActions, newRound, redeal, replay, waitingFor,
} from '../src/chess';
import { rotateState, seatView } from '../src/chess/seat';
import { Room, TIMING } from '../src/server/room';
import { makeRng } from '../src/engine';
import { fakeDeps, person } from './room-helpers';

function states(seed: number): ChessState[] {
  const out = [newRound(seed, seed % 3)];
  const rng = makeRng(seed);
  while (out.at(-1)!.phase !== 'ended') {
    const s = out.at(-1)!;
    const p = waitingFor(s)[0];
    const legal = legalActions(s, p);
    out.push(applyAction(s, rng() < 0.3 ? legal[Math.floor(rng() * legal.length)] : botAction(s, p, 'easy')));
  }
  return out;
}
const rounds = Array.from({ length: 10 }, (_, i) => states(i + 1));
const turned = (a: Action, me: number): Action => ({ ...a, player: (a.player - me + 3) % 3 });

describe('chess rooms', () => {
  it('turning the table is the same round with the dealer relabelled', { timeout: 60000 }, () => {
    for (const all of rounds.slice(0, 5)) for (const me of [0, 1, 2]) for (let i = 0; i < all.length; i += 9) {
      const g = all[i];
      const t = rotateState(g, me);
      expect(t).toEqual(replay(all[0].seed, (all[0].dealer - me + 3) % 3, g.actions.map((a) => turned(a, me))));
      expect(legalActions(t, 0)).toEqual(legalActions(g, me).map((a) => turned(a, me)));
    }
  });

  it("nobody is sent anything they shouldn't see: other hands, the wall and the seed change nothing", { timeout: 60000 }, () => {
    const rng = makeRng(4);
    let claims = 0, answered = 0;
    for (const all of rounds) for (const g of all.filter((s) => s.phase !== 'ended')) for (const me of [0, 1, 2]) {
      const v = seatView(g, me, 777);
      expect(v.seed).toBe(777);
      expect(v.players[0].hand).toEqual(g.players[me].hand);
      // The same moment with every hidden tile dealt again must look exactly the same.
      const other = { ...redeal(g, me, rng), seed: 5, actions: g.actions, events: g.events, head: g.head };
      other.wall = [...g.wall.slice(0, g.head).map(() => 9), ...other.wall];
      if (g.pending) { claims++; other.pending!.responses = g.pending.responses.map((r, p) => (p === me ? r : null)); }
      expect(seatView(other, me, 777)).toEqual(v);
      // Nor what the others drew, or that they passed or are already claiming.
      for (const e of v.events) if (e.e === 'draw' && e.player !== 0) expect(e.tile).toBe(0);
      if (g.phase === 'claim' && g.pending!.responses.some((r, p) => r && p !== me)) {
        answered++;
        expect(v.pending!.responses.slice(1)).toEqual([null, null]);
        expect(v.actions.at(-1)!.player === 0 || v.actions.at(-1)!.type === 'discard').toBe(true);
      }
    }
    expect(claims).toBeGreaterThan(100);
    expect(answered).toBeGreaterThan(10);
  });

  it('plays rounds with two people and a bot, settles the money, keeps the dealer rule, and the review gets the real round', () => {
    const deps = fakeDeps(11);
    const room = new Room('1234', 'A', deps, 'chess');
    const people = [{ id: 'A', c: person() }, { id: 'B', c: person() }];
    people.forEach((p) => expect(room.join(p.id, p.id, p.c)).toBeNull());
    expect(room.handle('A', { t: 'addBot', seat: 2, level: 'ai' })).toBeNull();
    expect(room.handle('A', { t: 'start' })).toBeNull();
    for (let round = 1; round <= 4; round++) {
      const dealer = room.game!.dealer;
      for (let guard = 0; guard < 2000 && room.phase === 'playing'; guard++) {
        const mover = people.find((p) => legalActions(p.c.state.game as ChessState, 0).length);
        if (!mover) { deps.advance(TIMING.botTurn); continue; }
        expect(room.handle(mover.id, { t: 'act', action: botAction(mover.c.state.game as ChessState, 0, 'normal') })).toBeNull();
      }
      expect(room.phase).toBe('between');
      expect(room.rounds).toBe(round);
      expect(room.tally.reduce((a, b) => a + b, 0)).toBe(0);
      const winner = (room.game as ChessState).result!.winner;
      expect(room.dealer).toBe(winner === undefined || winner === dealer ? dealer : (dealer + 1) % 3);
      for (const p of people) {
        const s = p.c.state;
        const g = s.game as ChessState;
        expect(s.kind).toBe('chess');
        expect(replay(s.seed!, g.dealer, g.actions, CHESS_RULES).result).toEqual(g.result);
        room.handle(p.id, { t: 'next' });
      }
    }
  });

  it('rejects moves that are not allowed, and moves for someone who runs out of time', () => {
    const deps = fakeDeps(2);
    const room = new Room('1', 'A', deps, 'chess');
    const a = person();
    room.join('A', 'Sean', a);
    room.handle('A', { t: 'addBot', seat: 1, level: 'normal' });
    room.handle('A', { t: 'addBot', seat: 2, level: 'easy' });
    room.handle('A', { t: 'start' });
    const g = a.state.game as ChessState;
    const general = g.players[0].hand.find((k) => k < 4);
    if (general !== undefined) expect(room.handle('A', { t: 'act', action: { type: 'discard', player: 0, tile: general } })).toMatch(/not allowed/);
    expect(room.handle('A', { t: 'act', action: { type: 'pass', player: 0 } })).toMatch(/not allowed/);
    expect(a.state.timers[0]).not.toBeNull();
    deps.advance(TIMING.humanTurn + 1);
    expect((room.game as ChessState).discardsMade).toBeGreaterThan(0);
  });
});
