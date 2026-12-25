import { describe, expect, it } from 'vitest';
import {
  applyAction, applyActionInPlace, botAction, CHESS_RULES, decisionsOf, legalActions, newRound, parse, redeal, reviewDecision, statesOf, tilesIn, waitingFor,
} from '../src/chess';
import { makeRng } from '../src/engine';

function playedRound(seed: number) {
  const g = newRound(seed, 0);
  while (g.phase !== 'ended') applyActionInPlace(g, botAction(g, waitingFor(g)[0], 'normal'));
  return g;
}
const QUICK: [number, number, number] = [6, 12, 40];
const PROPER: [number, number, number] = [12, 40, 1000];

describe('chess review', () => {
  it('deals the hidden tiles again without changing anything you can see', () => {
    const rng = makeRng(1);
    for (let seed = 0; seed < 25; seed++) {
      const { actions } = playedRound(seed);
      for (const s of statesOf(seed, 0, actions, CHESS_RULES).filter((x) => x.phase !== 'ended')) {
        const w = redeal(s, 0, rng);
        expect(tilesIn(w).every((n) => n === 4)).toBe(true);
        expect(w.wall.length - w.head).toBe(s.wall.length - s.head);
        expect(w.players[0]).toEqual(s.players[0]);
        expect(w.players.map((p) => [p.hand.length, p.melds, p.discards])).toEqual(s.players.map((p) => [p.hand.length, p.melds, p.discards]));
        expect(w.pending?.options[0]).toEqual(s.pending?.options[0]);
      }
    }
  });

  it("gives the same verdict whatever the others really hold: it can't be peeking", () => {
    const { actions } = playedRound(4);
    const states = statesOf(4, 0, actions, CHESS_RULES);
    for (const i of decisionsOf(states, actions).slice(0, 3)) {
      const other = { ...redeal(states[i], 0, makeRng(99)), seed: states[i].seed, actions: states[i].actions };
      expect(reviewDecision(other, actions, i, 0, QUICK)).toEqual(reviewDecision(states[i], actions, i, 0, QUICK));
    }
  });

  it('calls turning down a 40-point win a big mistake, and taking it best', () => {
    const s = newRound(1, 0);
    // Self-drawn, 24 for the fours and 12 more for three colours.
    s.players[0].hand = parse('Cr Cr Cr Cr Hy Hy Hy Hy Pg Pg Pg Pg Sg Sg Sg Ar Ar Er Er Gr Gy Gg').sort((a, b) => a - b);
    const used = s.players[0].hand;
    // The rest of the set, dealt to the others and the wall.
    const rest = Array.from({ length: 112 }, (_, i) => i >> 2);
    for (const t of used) rest.splice(rest.indexOf(t), 1);
    s.players[1].hand = rest.splice(0, 21);
    s.players[2].hand = rest.splice(0, 21);
    s.wall = [...used, ...s.players[1].hand, ...s.players[2].hand, ...rest];
    const [Sg] = parse('Sg');
    const thrown = reviewDecision(s, [{ type: 'discard', player: 0, tile: Sg }], 0, 0, PROPER);
    expect(thrown.verdict).toBe('big mistake');
    expect(thrown.best.action.type).toBe('selfWin');
    expect(reviewDecision(s, [{ type: 'selfWin', player: 0 }], 0, 0, QUICK)).toMatchObject({ verdict: 'best', lost: 0 });
  });

  it('only asks about moves with a real choice', () => {
    const { actions } = playedRound(7);
    const states = statesOf(7, 0, actions, CHESS_RULES);
    const picked = decisionsOf(states, actions);
    expect(picked.length).toBeGreaterThan(3);
    for (const i of picked) expect(actions[i].player === 0 && legalActions(states[i], 0).length > 1).toBe(true);
    expect(applyAction(states[picked[0]], actions[picked[0]]).actions).toHaveLength(picked[0] + 1);
  });
});
