// Reviews your play by trying it out: at each of your decisions the rest of the round is played many times for every
// sensible choice, and the choices are compared by the money they make on average.
//
// Fair by design: the other hands and the wall are dealt afresh each time from the tiles you couldn't see, so the
// review never uses what the others really held. All three seats then play as Normal bots. Every choice faces the same
// deals, and the final comparison uses new deals that had no say in picking the best choice.

import { makeRng, shuffle } from '../engine/rng';
import { botAction } from './bots';
import { Action, applyActionInPlace, ChessState, claimOptions, legalActions, newRound, applyAction, sameAction, waitingFor } from './game';
import { ChessRules } from './rules';
import { counts, fullSet, Kind, KINDS } from './tiles';

export interface Choice {
  action: Action;
  /** Average money for you over the rest of the round, in sen. */
  sen: number;
  /** How often you win, 0 to 1. */
  win: number;
  /** How far this choice's lead over the move you made could be off, in sen (0 for that move itself). */
  margin: number;
}

export type Verdict = 'best' | 'fine' | 'mistake' | 'big mistake';

export interface ReviewItem {
  /** Index of your move in the round's log. */
  actionIndex: number;
  /** A tile offered to you, or your own turn. */
  kind: 'claim' | 'turn';
  verdict: Verdict;
  played: Choice;
  best: Choice;
  /** What the move cost on average, in sen (0 when it was the best, or no choice was clearly better). */
  lost: number;
  /** How far off `lost` could be, in sen. */
  margin: number;
  /** What the trained AI would have done, when it was asked. */
  ai?: Action;
}

/** Average loss, in sen, from which a move stops being "fine" and becomes a mistake, then a big one. */
export const FINE = 15;
export const MISTAKE = 35;
export const BIG = 90;
/**
 * Deals per choice: a quick look at every choice, a longer one at the best five, then up to this many new deals to
 * compare the best three with yours. One round's money swings by RM1.60 or so between two moves, so a few hundred deals
 * can't tell a good move from a lucky one: the last step goes on until the difference is clear or too small to matter.
 */
export const DEALS: [number, number, number] = [24, 80, 1600];
const BATCH = 200;
const SURE = 2.5; // standard errors a difference needs before it counts

/** The same moment with everything player `me` can't see dealt again at random. */
export function redeal(s: ChessState, me: number, rng: () => number): ChessState {
  const left = new Array<number>(KINDS).fill(4);
  const seen = [...s.players[me].hand, ...s.players.flatMap((p) => [...p.melds.flatMap((m) => m.tiles), ...p.discards])];
  for (const t of seen) left[t]--;
  const hidden = shuffle(fullSet().filter((k, i, all) => i - all.indexOf(k) < left[k]), rng);
  const players = s.players.map((p, i) => ({
    hand: i === me ? p.hand.slice() : hidden.splice(0, p.hand.length).sort((a, b) => a - b),
    melds: p.melds.map((m) => ({ ...m, tiles: m.tiles.slice() })),
    discards: p.discards.slice(),
    discardAt: p.discardAt.slice(),
  }));
  const out: ChessState = { ...s, players, wall: hidden, head: 0, actions: [], events: [], pending: null };
  if (s.pending) {
    // The others get the choices their new hands give them; nobody has answered yet.
    const { tile, from } = s.pending;
    const options = [0, 1, 2].map((p): Action[] => {
      if (p === me) return s.pending!.options[me];
      const o = p === from ? [] : claimOptions(out, p, tile, from);
      return o.length ? [...o, { type: 'pass', player: p }] : [];
    });
    out.pending = { tile, from, options, responses: [null, null, null] };
  }
  return out;
}

const copy = (s: ChessState): ChessState => ({
  ...s, actions: [], events: [],
  players: s.players.map((p) => ({ hand: p.hand.slice(), melds: p.melds.map((m) => ({ ...m, tiles: m.tiles.slice() })), discards: p.discards.slice(), discardAt: p.discardAt.slice() })),
  pending: s.pending && { ...s.pending, responses: s.pending.responses.slice() },
});

function playOut(world: ChessState, first: Action, me: number): { sen: number; won: boolean } {
  const s = copy(world);
  applyActionInPlace(s, first);
  while (s.phase !== 'ended') applyActionInPlace(s, botAction(s, waitingFor(s)[0], 'normal'));
  return { sen: s.result!.total[me], won: s.result!.winner === me };
}

/** The choices of one decision compared, as steps so a page can stay responsive (yields every few deals). */
export function* compare(s: ChessState, me: number, played: Action | null, rng: () => number, deals = DEALS, ranked?: Action[]): Generator<void, Choice[]> {
  const run = function* (actions: Action[], n: number): Generator<void, { action: Action; sen: number[]; wins: number }[]> {
    const tally = actions.map((action) => ({ action, sen: [] as number[], wins: 0 }));
    for (let i = 0; i < n; i++) {
      const world = redeal(s, me, rng);
      for (const t of tally) {
        const r = playOut(world, t.action, me);
        t.sen.push(r.sen);
        if (r.won) t.wins++;
      }
      if (i % 4 === 3) yield;
    }
    return tally;
  };
  const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;
  const narrow = function* (actions: Action[], n: number, keep: number): Generator<void, Action[]> {
    if (actions.length <= keep) return actions;
    return (yield* run(actions, n)).sort((a, b) => mean(b.sen) - mean(a.sen)).slice(0, keep).map((t) => t.action);
  };
  // The trained AI knows which moves are worth trying; without it, a short trial of every move finds them.
  const keep = ranked ? ranked.slice(0, 4) : (yield* narrow(yield* narrow(legalActions(s, me), deals[0], 5), deals[1], 3)).slice();
  if (played && !keep.some((a) => sameAction(a, played))) keep.push(played);
  const exact = keep.map((action) => ({ action, sen: [] as number[], wins: 0 }));
  const base = exact.find((t) => played && sameAction(t.action, played)) ?? exact[0];
  const result = () => exact.map((t): Choice => {
    const diff = t.sen.map((x, i) => x - base.sen[i]); // the same deals for both, so most of the luck cancels
    const m = mean(diff);
    const error = Math.sqrt(diff.reduce((a, x) => a + (x - m) ** 2, 0) / Math.max(1, diff.length - 1) / diff.length);
    return { action: t.action, sen: mean(t.sen), win: t.wins / t.sen.length, margin: t === base ? 0 : SURE * error };
  }).sort((a, b) => b.sen - a.sen);
  for (let n = 0; ;) {
    const size = Math.min(BATCH, deals[2] - n);
    (yield* run(keep, size)).forEach((t, i) => { exact[i].sen.push(...t.sen); exact[i].wins += t.wins; });
    n += size;
    const choices = result();
    const lead = choices[0].sen - mean(base.sen);
    // Clear either way: the best is ahead by far more than luck explains, or nothing can be ahead by a mistake's worth.
    const settled = lead > choices[0].margin && choices[0].margin < lead / 2;
    const close = choices.every((c) => c.sen - mean(base.sen) + c.margin < FINE);
    if (n >= deals[2] || (n >= 2 * BATCH && (settled || close))) return choices;
  }
}

export function verdictFor(lost: number): Verdict {
  return lost < FINE ? 'best' : lost < MISTAKE ? 'fine' : lost < BIG ? 'mistake' : 'big mistake';
}

/** Your decisions in a round: moves where you had a real choice. */
export function decisionsOf(states: ChessState[], actions: Action[], me = 0): number[] {
  return actions.flatMap((a, i) => (a.player === me && legalActions(states[i], me).length > 1 ? [i] : []));
}

export function statesOf(seed: number, dealer: number, actions: Action[], rules: ChessRules): ChessState[] {
  const out = [newRound(seed, dealer, rules)];
  for (const a of actions) out.push(applyAction(out[out.length - 1], a));
  return out;
}

/** Reviews one decision: the move at `i` in the log, made in state `s`. */
export function reviewDecision(s: ChessState, actions: Action[], i: number, me = 0, deals = DEALS, ranked?: Action[]): ReviewItem {
  const work = compare(s, me, actions[i], makeRng(s.seed + i * 7919), deals, ranked);
  let step = work.next();
  while (!step.done) step = work.next();
  const choices = step.value;
  const played = choices.find((c) => sameAction(c.action, actions[i]))!;
  const best = choices[0];
  // Only a lead that luck can't explain counts against you.
  const lost = best.sen - played.sen > best.margin ? best.sen - played.sen : 0;
  const verdict = verdictFor(lost);
  // Too close to call counts as best: say so by showing your own move as the pick.
  return { actionIndex: i, kind: s.phase === 'claim' ? 'claim' : 'turn', verdict, played, best: verdict === 'best' ? played : best, lost: verdict === 'best' ? 0 : lost, margin: best.margin, ...(ranked && { ai: ranked[0] }) };
}

/** How many of each kind are in a list of tiles (kept here for tests of redeal). */
export const tilesIn = (s: ChessState): number[] => counts([...s.players.flatMap((p) => [...p.hand, ...p.melds.flatMap((m) => m.tiles), ...p.discards]), ...s.wall.slice(s.head)] as Kind[]);
