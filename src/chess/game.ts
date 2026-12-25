// One round of the Sabah chess game as a state machine. Like the main game, a round is fully determined by its
// seed, dealer, rules and actions, so the action list doubles as the hand log.
//
// Flow: deal (21 each, the dealer 22) -> discard -> claim window -> next draw ...
// A win beats a pong or kong, which beats a chow; between equals the next player in turn wins. Chows (lines and
// mixed colours) only from the player before you. There are no replacement tiles, not even after a kong.
// Generals can't be thrown.

import { makeRng, shuffle } from '../engine/rng';
import { chartPayout, sidePayout } from './money';
import { CHESS_RULES, ChessRules, HAND } from './rules';
import { Meld, Score, scoreWin, SidePoints, sidePoints, WinInput } from './scoring';
import { setsWith } from './sets';
import { counts, format, fullSet, isGeneral, Kind, name } from './tiles';

export interface Player {
  /** Concealed tiles, sorted. */
  hand: Kind[];
  melds: Meld[];
  /** Tiles thrown that nobody took. */
  discards: Kind[];
  /** For each discard, how many had been thrown before it (the table's order, public). */
  discardAt: number[];
}

export type Phase = 'turn' | 'claim' | 'ended';

export type Action =
  | { type: 'discard'; player: number; tile: Kind }
  | { type: 'selfWin'; player: number }
  /** The fourth tile onto a shown three. No replacement: you then throw as usual. */
  | { type: 'addKong'; player: number; tile: Kind }
  | { type: 'pass'; player: number }
  | { type: 'win'; player: number }
  | { type: 'pong'; player: number }
  | { type: 'claimKong'; player: number }
  /** `tiles`: the tiles from your hand that go with the discard. */
  | { type: 'chow'; player: number; tiles: Kind[] };

export interface Pending {
  tile: Kind;
  from: number;
  options: Action[][];
  responses: (Action | null)[];
}

export interface RoundResult {
  type: 'win' | 'draw';
  winner?: number;
  /** Who threw the winning tile (no extra payment; for display). */
  from?: number;
  score?: Score;
  /** The last tile, turned over after a win for its bonus. */
  lastTile?: Kind;
  side: SidePoints[];
  chart: number[];
  sidePay: number[];
  /** Net money for the round, in sen. */
  total: number[];
  nextDealer: number;
}

export type GameEvent =
  | { e: 'deal'; hands: Kind[][] }
  | { e: 'draw'; player: number; tile: Kind }
  | { e: 'action'; action: Action }
  | { e: 'claim'; action: Action; from: number; tile: Kind }
  | { e: 'end'; result: RoundResult };

export interface ChessState {
  game: 'chess';
  rules: ChessRules;
  seed: number;
  dealer: number;
  wall: Kind[];
  head: number;
  players: Player[];
  phase: Phase;
  /** Whose turn it is (during claims: who threw the tile). */
  turn: number;
  /** This turn began with a draw, so a self-drawn win is possible. */
  turnDrew: boolean;
  lastDrawn: Kind | null;
  discardsMade: number;
  pending: Pending | null;
  result: RoundResult | null;
  actions: Action[];
  events: GameEvent[];
}

const next = (p: number) => (p + 1) % 3;
const sort = (h: Kind[]) => h.sort((a, b) => a - b);
export const wallLeft = (s: ChessState) => s.wall.length - s.head;

function take(hand: Kind[], tiles: Kind[]) {
  for (const t of tiles) {
    const at = hand.indexOf(t);
    if (at < 0) throw new Error(`Hand has no ${name(t)}`);
    hand.splice(at, 1);
  }
}

export function newRound(seed: number, dealer = 0, rules: ChessRules = CHESS_RULES): ChessState {
  const s: ChessState = {
    game: 'chess', rules, seed, dealer, wall: shuffle(fullSet(), makeRng(seed)), head: 0,
    players: [0, 1, 2].map(() => ({ hand: [], melds: [], discards: [], discardAt: [] })),
    phase: 'turn', turn: dealer, turnDrew: true, lastDrawn: null, discardsMade: 0, pending: null, result: null,
    actions: [], events: [],
  };
  for (const p of [dealer, next(dealer), next(next(dealer))]) {
    for (let i = 0; i < HAND; i++) s.players[p].hand.push(s.wall[s.head++]);
  }
  s.lastDrawn = s.wall[s.head++];
  s.players[dealer].hand.push(s.lastDrawn);
  s.players.forEach((p) => sort(p.hand));
  s.events.push({ e: 'deal', hands: s.players.map((p) => p.hand.slice()) });
  return s;
}

// ---------------------------------------------------------------------------------------------------
// Legal actions

/** The win player p could declare right now, if any. */
export function availableWin(s: ChessState, p: number): Score | null {
  const pl = s.players[p];
  if (s.phase === 'turn' && s.turn === p && s.turnDrew) return scoreWin({ hand: pl.hand, melds: pl.melds }, s.rules);
  if (s.phase === 'claim' && s.pending!.from !== p) return scoreWin({ hand: pl.hand, melds: pl.melds, discard: s.pending!.tile }, s.rules);
  return null;
}

function turnActions(s: ChessState, p: number): Action[] {
  const pl = s.players[p];
  const out: Action[] = [];
  if (availableWin(s, p)) out.push({ type: 'selfWin', player: p });
  const kinds = [...new Set(pl.hand)];
  // An added kong needs a tile left to throw afterwards.
  for (const m of pl.melds) {
    const k = m.tiles[0];
    if (m.type === 'three' && kinds.includes(k) && pl.hand.some((t) => t !== k && !isGeneral(t))) out.push({ type: 'addKong', player: p, tile: k });
  }
  const free = kinds.filter((t) => !isGeneral(t));
  // ASSUMPTION: with nothing but generals left there is no other move, so one may be thrown (nobody can take it).
  for (const t of free.length ? free : kinds) out.push({ type: 'discard', player: p, tile: t });
  return out;
}

export function claimOptions(s: ChessState, p: number, tile: Kind, from: number): Action[] {
  if (isGeneral(tile)) return [];
  const pl = s.players[p];
  const out: Action[] = [];
  if (scoreWin({ hand: pl.hand, melds: pl.melds, discard: tile }, s.rules)) out.push({ type: 'win', player: p });
  if (wallLeft(s) <= s.rules.leftOver) return out; // after the last draw only a win can be claimed
  for (const set of setsWith(counts(pl.hand), tile)) {
    if (set.type === 'pair') continue;
    // A claim is followed by a throw, so something other than a general has to be left.
    const rest = pl.hand.slice();
    take(rest, set.tiles);
    if (!rest.some((t) => !isGeneral(t))) continue;
    if (set.type === 'three') out.push({ type: 'pong', player: p });
    else if (set.type === 'four') out.push({ type: 'claimKong', player: p });
    else if (p === next(from)) out.push({ type: 'chow', player: p, tiles: set.tiles });
  }
  return out;
}

export function legalActions(s: ChessState, p: number): Action[] {
  if (s.phase === 'ended') return [];
  if (s.phase === 'turn') return s.turn === p ? turnActions(s, p) : [];
  return s.pending!.responses[p] ? [] : s.pending!.options[p];
}

/** Players who still have to act. */
export function waitingFor(s: ChessState): number[] {
  if (s.phase === 'ended') return [];
  if (s.phase === 'turn') return [s.turn];
  return [0, 1, 2].filter((p) => s.pending!.options[p].length && !s.pending!.responses[p]);
}

// ---------------------------------------------------------------------------------------------------
// Applying actions

const canonical = (a: Action) => JSON.stringify(Object.keys(a).sort().map((k) => [k, (a as unknown as Record<string, unknown>)[k]]));
export const sameAction = (a: Action, b: Action) => canonical(a) === canonical(b);

export function applyAction(state: ChessState, action: Action): ChessState {
  if (!legalActions(state, action.player).some((a) => sameAction(a, action))) {
    throw new Error(`Illegal action: ${JSON.stringify(action)} in phase ${state.phase}`);
  }
  const s = structuredClone(state);
  applyActionInPlace(s, action);
  return s;
}

/** Fast path for simulations: changes `s` and doesn't check. Only pass an action from legalActions. */
export function applyActionInPlace(s: ChessState, a: Action): void {
  s.actions.push(a);
  s.events.push({ e: 'action', action: a });
  if (s.phase === 'claim') {
    s.pending!.responses[a.player] = a;
    if (!waitingFor(s).length || claimDecided(s)) resolveClaims(s);
    return;
  }
  const pl = s.players[a.player];
  if (a.type === 'selfWin') return end(s, a.player, { hand: pl.hand, melds: pl.melds });
  if (a.type === 'addKong') {
    take(pl.hand, [a.tile]);
    const m = pl.melds.find((x) => x.type === 'three' && x.tiles[0] === a.tile)!;
    m.type = 'four';
    m.tiles.push(a.tile);
    return;
  }
  if (a.type === 'discard') {
    take(pl.hand, [a.tile]);
    pl.discards.push(a.tile);
    pl.discardAt.push(s.discardsMade++);
    s.lastDrawn = null;
    const options = [0, 1, 2].map((p): Action[] => {
      const o = p === a.player ? [] : claimOptions(s, p, a.tile, a.player);
      return o.length ? [...o, { type: 'pass', player: p }] : [];
    });
    if (!options.some((o) => o.length)) return draw(s, next(a.player));
    s.phase = 'claim';
    s.pending = { tile: a.tile, from: a.player, options, responses: [null, null, null] };
  }
}

function draw(s: ChessState, p: number) {
  s.pending = null;
  if (wallLeft(s) <= s.rules.leftOver) return end(s);
  const tile = s.wall[s.head++];
  s.players[p].hand.push(tile);
  sort(s.players[p].hand);
  s.events.push({ e: 'draw', player: p, tile });
  s.phase = 'turn';
  s.turn = p;
  s.turnDrew = true;
  s.lastDrawn = tile;
}

const RANK: Partial<Record<Action['type'], number>> = { win: 3, pong: 2, claimKong: 2, chow: 1 };
const rank = (a: Action | null) => (a ? RANK[a.type] ?? 0 : 0);

/** The best claim made so far: highest rank, then nearest in turn order after the discarder. */
function bestClaim(s: ChessState): { action: Action; at: number } | null {
  const { from, responses } = s.pending!;
  let best: { action: Action; at: number } | null = null;
  [next(from), next(next(from))].forEach((p, at) => {
    const r = responses[p];
    if (r && rank(r) > rank(best?.action ?? null)) best = { action: r, at };
  });
  return best;
}

/** Whether nobody still deciding could beat the best claim made. */
function claimDecided(s: ChessState): boolean {
  const best = bestClaim(s);
  if (!best) return false;
  const { from, options } = s.pending!;
  return waitingFor(s).every((q) => {
    const could = Math.max(...options[q].map(rank));
    const at = q === next(from) ? 0 : 1;
    return could < rank(best.action) || (could === rank(best.action) && at > best.at);
  });
}

function resolveClaims(s: ChessState) {
  const { tile, from } = s.pending!;
  const a = bestClaim(s)?.action;
  if (!a) return draw(s, next(from));
  s.players[from].discards.pop();
  s.players[from].discardAt.pop();
  const pl = s.players[a.player];
  if (a.type === 'win') {
    return end(s, a.player, { hand: pl.hand, melds: pl.melds, discard: tile }, from);
  }
  const mine = a.type === 'pong' ? [tile, tile] : a.type === 'claimKong' ? [tile, tile, tile] : a.type === 'chow' ? a.tiles : [];
  take(pl.hand, mine);
  const type: Meld['type'] = a.type === 'pong' ? 'three' : a.type === 'claimKong' ? 'four'
    : mine.length === 3 ? 'mixed4' : mine.every((t) => t >> 2 === tile >> 2) ? 'mixed3' : 'line';
  pl.melds.push({ type, tiles: sort([...mine, tile]), claimed: tile, from });
  s.events.push({ e: 'claim', action: a, from, tile });
  s.pending = null;
  s.phase = 'turn';
  s.turn = a.player;
  s.turnDrew = false;
  s.lastDrawn = null;
}

/** The dealer stays after winning, or when nobody wins; when someone else wins, the next player deals. */
const nextDealer = (dealer: number, winner?: number) => (winner === undefined || winner === dealer ? dealer : next(dealer));

function end(s: ChessState, winner?: number, win?: WinInput, from?: number) {
  const tile = win?.discard;
  // There is always one: the last few tiles are never drawn.
  const lastTile = win && s.wall[s.wall.length - 1];
  const score = win && scoreWin({ ...win, lastTile }, s.rules)!;
  const side = s.players.map((pl, p) => sidePoints(pl.hand, pl.melds, p === winner ? tile : undefined));
  if (tile !== undefined) {
    s.players[winner!].hand.push(tile);
    sort(s.players[winner!].hand);
  }
  const chart = winner === undefined ? [0, 0, 0] : chartPayout(winner, score!.points, s.rules);
  const sidePay = sidePayout(side.map((x) => x.total), s.rules);
  s.phase = 'ended';
  s.pending = null;
  s.result = {
    type: winner === undefined ? 'draw' : 'win', winner, from, score, lastTile, side, chart, sidePay,
    total: chart.map((x, p) => x + sidePay[p]), nextDealer: nextDealer(s.dealer, winner),
  };
  s.events.push({ e: 'end', result: s.result });
}

/** Rebuilds a round from its log. */
export const replay = (seed: number, dealer: number, actions: Action[], rules: ChessRules = CHESS_RULES) =>
  actions.reduce(applyAction, newRound(seed, dealer, rules));

/** What a player may use to decide: their own tiles and everything on the table. Bots only get this. */
export interface PlayerView {
  me: number;
  dealer: number;
  phase: Phase;
  turn: number;
  hand: Kind[];
  melds: Meld[][];
  discards: Kind[][];
  wallLeft: number;
  pending: { tile: Kind; from: number } | null;
  legal: Action[];
  rules: ChessRules;
}

export function playerView(s: ChessState, me: number): PlayerView {
  return {
    me, dealer: s.dealer, phase: s.phase, turn: s.turn, hand: s.players[me].hand.slice(),
    melds: s.players.map((p) => p.melds), discards: s.players.map((p) => p.discards), wallLeft: wallLeft(s),
    pending: s.pending && { tile: s.pending.tile, from: s.pending.from }, legal: legalActions(s, me), rules: s.rules,
  };
}

export const describe = (s: ChessState) => s.players.map((p, i) => `P${i}: ${format(p.hand)}${p.melds.map((m) => ` [${format(m.tiles)}]`).join('')}`).join('\n');
