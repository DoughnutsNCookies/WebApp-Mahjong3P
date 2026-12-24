// Reviews one decision at a time, away from the page (see useReview.ts).

import { ChessState, reviewDecision, statesOf } from '../../chess';
import type { ReviewJob } from './useReview';

const worker = self as unknown as { onmessage: (e: MessageEvent<ReviewJob>) => void; postMessage: (item: unknown) => void };
let states: ChessState[] | null = null; // the same round for this worker's whole life

worker.onmessage = ({ data: { round, index } }) => {
  states ??= statesOf(round.seed, round.dealer, round.actions, round.rules);
  worker.postMessage(reviewDecision(states[index], round.actions, index));
};
