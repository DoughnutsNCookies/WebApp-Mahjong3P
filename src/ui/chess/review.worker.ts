// Reviews one decision at a time, away from the page (see useReview.ts).

import { ChessState, reviewDecision, statesOf } from '../../chess';
import { loadChessModel, rankMoves } from '../../chess/ai';
import type { ReviewJob } from './useReview';

const worker = self as unknown as { onmessage: (e: MessageEvent<ReviewJob>) => void; postMessage: (item: unknown) => void };
let states: ChessState[] | null = null; // the same round for this worker's whole life

// The AI picks the moves worth comparing; if its weights can't be had, the review finds them by itself.
const model = loadChessModel().catch(() => null);

worker.onmessage = async ({ data: { round, index } }) => {
  states ??= statesOf(round.seed, round.dealer, round.actions, round.rules);
  const m = await model;
  const ranked = m ? rankMoves(states[index], 0, m).map((x) => x.action) : undefined;
  worker.postMessage(reviewDecision(states[index], round.actions, index, 0, undefined, ranked));
};
