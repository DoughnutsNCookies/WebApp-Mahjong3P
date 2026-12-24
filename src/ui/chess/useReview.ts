'use client';

// Runs a chess review across several background workers, so the page stays smooth and phones use all their cores.
// Where workers aren't available it does the same work on the page, one decision at a time.

import { useEffect, useMemo, useState } from 'react';
import { Action, ChessRules, decisionsOf, reviewDecision, ReviewItem, statesOf } from '../../chess';

export interface ReviewRound { seed: number; dealer: number; actions: Action[]; rules: ChessRules }
export interface ReviewJob { round: ReviewRound; index: number }

const cores = () => Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));

export function useReview(round: ReviewRound) {
  const states = useMemo(() => statesOf(round.seed, round.dealer, round.actions, round.rules), [round]);
  const decisions = useMemo(() => decisionsOf(states, round.actions), [states, round]);
  const [found, setFound] = useState<{ round: ReviewRound; items: ReviewItem[] }>({ round, items: [] });

  useEffect(() => {
    let live = true;
    const queue = decisions.slice();
    const workers: Worker[] = [];
    const add = (item: ReviewItem) => {
      if (live) setFound((f) => ({ round, items: [...(f.round === round ? f.items : []), item].sort((a, b) => a.actionIndex - b.actionIndex) }));
    };
    const here = () => {
      const index = queue.shift();
      if (index === undefined || !live) return;
      add(reviewDecision(states[index], round.actions, index));
      setTimeout(here, 20);
    };
    const start = () => {
      const w = new Worker(new URL('./review.worker.ts', import.meta.url), { type: 'module' });
      let index: number | undefined;
      const next = () => {
        index = queue.shift();
        if (index === undefined) w.terminate();
        else w.postMessage({ round, index } satisfies ReviewJob);
      };
      w.onmessage = (e: MessageEvent<ReviewItem>) => { add(e.data); next(); };
      w.onerror = () => {
        // Couldn't run: give its decision back and do the rest on the page.
        w.terminate();
        if (index === undefined || !live) return;
        queue.unshift(index);
        index = undefined;
        setTimeout(here, 20);
      };
      workers.push(w);
      next();
    };
    const t = setTimeout(() => {
      try {
        for (let i = Math.min(cores(), queue.length); i > 0; i--) start();
      } catch {
        here();
      }
    }, 30);
    return () => {
      live = false;
      clearTimeout(t);
      workers.forEach((w) => w.terminate());
    };
  }, [round, states, decisions]);

  const items = found.round === round ? found.items : [];
  return { states, items, total: decisions.length, done: items.length >= decisions.length };
}
