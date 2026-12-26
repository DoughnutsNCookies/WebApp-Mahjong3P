// Multiplayer: a chess round as one player may see it (the same idea as src/engine/seat.ts).
// rotateState relabels the players so `me` is player 0. seatView also removes what that player must not see while the
// round is on: the others' hands (blank tiles, right number), the wall, the seed, what the others drew, their claim
// options, their passes. Once the round has ended everyone shows their hand, and the seed is shared separately.

import type { Action, ChessState, GameEvent, RoundResult } from './game';
import type { Kind } from './tiles';

const rot = (p: number, r: number) => (p - r + 3) % 3;
const turnArr = <T>(a: T[], r: number): T[] => [0, 1, 2].map((q) => a[(q + r) % 3]);
const turnAction = (a: Action, r: number): Action => ({ ...a, player: rot(a.player, r) });

const turnResult = (x: RoundResult, r: number): RoundResult => ({
  ...x,
  winner: x.winner === undefined ? undefined : rot(x.winner, r),
  from: x.from === undefined ? undefined : rot(x.from, r),
  side: turnArr(x.side, r), chart: turnArr(x.chart, r), sidePay: turnArr(x.sidePay, r), total: turnArr(x.total, r),
  nextDealer: rot(x.nextDealer, r),
});

function turnEvent(ev: GameEvent, r: number): GameEvent {
  switch (ev.e) {
    case 'deal': return { e: 'deal', hands: turnArr(ev.hands, r) };
    case 'draw': return { ...ev, player: rot(ev.player, r) };
    case 'action': return { e: 'action', action: turnAction(ev.action, r) };
    case 'claim': return { ...ev, action: turnAction(ev.action, r), from: rot(ev.from, r) };
    case 'end': return { e: 'end', result: turnResult(ev.result, r) };
  }
}

export function rotateState(g: ChessState, me: number): ChessState {
  return {
    ...g,
    dealer: rot(g.dealer, me),
    turn: rot(g.turn, me),
    players: turnArr(g.players, me).map((p) => ({ ...p, melds: p.melds.map((m) => ({ ...m, from: rot(m.from, me) })) })),
    pending: g.pending && {
      ...g.pending,
      from: rot(g.pending.from, me),
      options: turnArr(g.pending.options, me).map((o) => o.map((a) => turnAction(a, me))),
      responses: turnArr(g.pending.responses, me).map((a) => a && turnAction(a, me)),
    },
    result: g.result && turnResult(g.result, me),
    actions: g.actions.map((a) => turnAction(a, me)),
    events: g.events.map((e) => turnEvent(e, me)),
  };
}

/** Stands for a tile the viewer may not see; never drawn face up. */
const HIDDEN: Kind = 0;

export function seatView(g: ChessState, me: number, roundId: number): ChessState {
  const s = rotateState(structuredClone(g), me);
  s.seed = roundId;
  if (s.phase === 'ended') return s;
  for (const q of [1, 2]) s.players[q].hand = s.players[q].hand.map(() => HIDDEN);
  s.wall = s.wall.map(() => HIDDEN);
  if (s.turn !== 0) s.lastDrawn = null;
  if (s.pending) {
    s.pending.options = s.pending.options.map((o, q) => (q === 0 ? o : []));
    s.pending.responses = s.pending.responses.map((a, q) => (q === 0 ? a : null));
  }
  // Until a claim is settled, others' answers are private too, not only their passes.
  const claiming = s.phase === 'claim';
  const settled = claiming ? s.actions.findLastIndex((a) => a.type === 'discard') : s.actions.length;
  const secret = (a: Action, i: number) => a.player !== 0 && (a.type === 'pass' || (claiming && i > settled));
  const hidden = new Set(s.actions.filter(secret));
  s.actions = s.actions.filter((a) => !hidden.has(a));
  const lastThrow = claiming ? s.events.findLastIndex((e) => e.e === 'action' && e.action.type === 'discard') : s.events.length;
  s.events = s.events.flatMap((ev, i): GameEvent[] => {
    if (ev.e === 'deal') return [{ e: 'deal', hands: ev.hands.map((h, q) => (q === 0 ? h : h.map(() => HIDDEN))) }];
    if (ev.e === 'draw' && ev.player !== 0) return [{ ...ev, tile: HIDDEN }];
    if (ev.e === 'action' && ev.action.player !== 0 && (ev.action.type === 'pass' || (claiming && i > lastThrow))) return [];
    return [ev];
  });
  return s;
}
