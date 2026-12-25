// The trained AI as a player of the chess game, in the browser or in Node: the player half of the network (a small file
// of weights in public/ai/, written by training/export_web.py --game chess) over the inputs it was trained on.

import { forward, Layer, parseLayers } from '../ai/web';
import info from '../ai/chess-model.json';
import { encodeView, OBS, orderOf, slotActions } from './encode';
import { Action, ChessState, playerView } from './game';

export const CHESS_MODEL = info;
export interface ChessModel { layers: Layer[]; name: string }

export function parseChessModel(buf: ArrayBuffer): ChessModel {
  if (info.obs !== OBS) throw new Error(`The chess AI expects ${info.obs} inputs, the game gives ${OBS}`);
  return { layers: parseLayers(buf, info.layers), name: info.name };
}

export async function loadChessModel(): Promise<ChessModel> {
  const res = await fetch(`/ai/${info.file}`);
  if (!res.ok) throw new Error(`Couldn't load the AI (${res.status})`);
  return parseChessModel(await res.arrayBuffer());
}

/** Every legal move for `player` with the AI's score for it (best first), from that player's own view only. */
export function rankMoves(s: ChessState, player: number, m: ChessModel): { action: Action; score: number }[] {
  const v = playerView(s, player);
  const order = orderOf(v, v.melds[player].flatMap((x) => x.tiles));
  const x = new Float32Array(OBS);
  encodeView(v, order, x, 0);
  const scores = forward(m, x);
  return slotActions(v, order).flatMap((action, i) => (action ? [{ action, score: scores[i] }] : [])).sort((a, b) => b.score - a.score);
}

export const chessAiAction = (s: ChessState, player: number, m: ChessModel): Action => rankMoves(s, player, m)[0].action;
