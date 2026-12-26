// The two games a room can play, behind one small interface so the room itself (room.ts) doesn't care which it is.

import { aiAction, WebModel } from '../ai/web';
import { botAction } from '../bots';
import * as chess from '../chess/game';
import { ChessModel, chessAiAction } from '../chess/ai';
import { botAction as chessBot } from '../chess/bots';
import { seatView as chessView } from '../chess/seat';
import * as dots from '../engine/game';
import { DEFAULT_RULES } from '../engine/rules';
import { seatView } from '../engine/seat';
import type { BotKind, GameName } from './protocol';

export type AnyGame = dots.GameState | chess.ChessState;
export type AnyAction = dots.Action | chess.Action;
export interface Models { model: WebModel | null; chessModel?: ChessModel | null }

export interface GameKit<G, A> {
  newRound(seed: number, dealer: number, unitSen: number): G;
  apply(g: G, a: A): G;
  legal(g: G, p: number): A[];
  same(a: A, b: A): boolean;
  waiting(g: G): number[];
  view(g: G, p: number, roundId: number): G;
  bot(g: G, p: number, level: BotKind, models: Models): A;
  /** Money that has already changed hands during the round. */
  live(g: G): number[];
}

const dotsKit: GameKit<dots.GameState, dots.Action> = {
  newRound: (seed, dealer, unitSen) => dots.newRound(seed, dealer, { ...DEFAULT_RULES, unitSen }),
  apply: dots.applyAction,
  legal: dots.legalActions,
  same: dots.sameAction,
  waiting: dots.waitingFor,
  view: seatView,
  bot: (g, p, level, { model }) => (level === 'ai' && model ? aiAction(g, p, model) : botAction(g, p, level === 'easy' ? 'easy' : 'normal')),
  live: (g) => g.kongMoney,
};
const chessKit: GameKit<chess.ChessState, chess.Action> = {
  newRound: (seed, dealer) => chess.newRound(seed, dealer),
  apply: chess.applyAction,
  legal: chess.legalActions,
  same: chess.sameAction,
  waiting: chess.waitingFor,
  view: chessView,
  bot: (g, p, level, { chessModel }) => (level === 'ai' && chessModel ? chessAiAction(g, p, chessModel) : chessBot(g, p, level === 'easy' ? 'easy' : 'normal')),
  live: () => [0, 0, 0],
};

export const kitFor = (name: GameName) => (name === 'chess' ? chessKit : dotsKit) as unknown as GameKit<AnyGame, AnyAction>;
