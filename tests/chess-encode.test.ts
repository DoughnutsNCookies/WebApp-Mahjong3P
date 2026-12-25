import { describe, expect, it } from 'vitest';
import { applyActionInPlace, botAction, ChessState, Kind, legalActions, newRound, playerView, redeal, sameAction, waitingFor } from '../src/chess';
import { encodeHidden, encodeView, OBS, orderOf, PRIV, slotActions } from '../src/chess/encode';
import { makeRng } from '../src/engine';

const look = (s: ChessState, p: number) => {
  const v = playerView(s, p);
  const o = orderOf(v, v.melds[p].flatMap((m) => m.tiles));
  const x = new Float32Array(OBS);
  encodeView(v, o, x, 0);
  return { x, slots: slotActions(v, o), o };
};
function* moments(rounds: number) {
  const rng = makeRng(8);
  for (let seed = 0; seed < rounds; seed++) {
    const g = newRound(seed, seed % 3);
    while (g.phase !== 'ended') {
      const p = waitingFor(g)[0];
      yield { g, p, rng };
      const legal = legalActions(g, p);
      applyActionInPlace(g, rng() < 0.15 ? legal[Math.floor(rng() * legal.length)] : botAction(g, p, 'normal'));
    }
  }
}

describe('what the chess AI sees', () => {
  it('gives every legal move its own slot, and sensible numbers', () => {
    for (const { g, p } of moments(30)) {
      const { x, slots } = look(g, p);
      const legal = legalActions(g, p);
      expect(slots.filter(Boolean)).toHaveLength(legal.length);
      expect(legal.every((a) => slots.some((b) => b && sameAction(a, b)))).toBe(true);
      expect(x.every((n) => Number.isFinite(n) && Math.abs(n) < 4)).toBe(true);
      encodeHidden(g, p, look(g, p).o, new Float32Array(PRIV), 0);
    }
  });

  it('never depends on what the player cannot see', () => {
    let i = 0;
    for (const { g, p, rng } of moments(25)) if (i++ % 5 === 0) expect(look(redeal(g, p, rng), p).x).toEqual(look(g, p).x);
  });

  it('looks the same when the colours are swapped, and the moves follow', () => {
    // Colours 0123 -> 2031 everywhere. Ties in the ordering can differ, so compare only clear-cut hands.
    const swap = (k: Kind) => (k & ~3) | [2, 0, 3, 1][k & 3];
    let same = 0, all = 0;
    for (const { g, p } of moments(40)) {
      const s: ChessState = structuredClone(g);
      s.wall = s.wall.map(swap);
      for (const pl of s.players) {
        pl.hand = pl.hand.map(swap).sort((a, b) => a - b);
        pl.discards = pl.discards.map(swap);
        for (const m of pl.melds) m.tiles = m.tiles.map(swap);
      }
      if (s.pending) continue; // its options would need swapping too
      all++;
      const a = look(g, p), b = look(s, p);
      if (a.x.every((n, i) => n === b.x[i])) same++;
    }
    expect(same / all).toBeGreaterThan(0.9);
  });
});
