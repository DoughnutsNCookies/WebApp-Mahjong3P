'use client';

// A match of the chess game: you are player 0, bots are 1 and 2. Same idea as useMatch, with its own tally and
// round in progress, so the two games never touch each other's money.

import { useCallback, useEffect, useRef, useState } from 'react';
import { Action, applyAction, botAction, ChessState, newRound, replay, waitingFor } from '../../chess';
import { chessAiAction, ChessModel, loadChessModel } from '../../chess/ai';
import {
  addChessLog, loadChessCurrent, loadChessMatch, MatchState, NEW_MATCH, randomSeed, saveChessCurrent, saveChessMatch, Settings,
} from '../storage';

const DELAY = { slow: 1800, normal: 1150, fast: 550 };

function loadInitial() {
  const match = loadChessMatch();
  const c = loadChessCurrent();
  let game: ChessState | null = null;
  if (c) {
    try {
      game = replay(c.seed, c.dealer, c.actions);
    } catch {
      game = null; // saved under older rules
    }
  }
  // A round that had already ended before a refresh was already counted.
  if (game?.phase === 'ended') match.lastSeed = game.seed;
  return { match, game: game ?? newRound(randomSeed(), match.dealer) };
}

/** `active`: the table is on screen; the bots wait while it isn't. */
export function useChess(settings: Settings, active: boolean) {
  const [initial] = useState(loadInitial);
  const [match, setMatch] = useState<MatchState>(initial.match);
  const [game, setGame] = useState<ChessState>(initial.game);
  const recorded = useRef<number | null>(initial.game.phase === 'ended' ? initial.game.seed : null);

  // The trained AI plays every seat not set to Easy, and gives the hints. If it can't load, the normal bot stands in.
  const [ai, setAi] = useState<ChessModel | 'loading' | 'failed'>('loading');
  useEffect(() => {
    if (!active || ai !== 'loading') return;
    let live = true;
    loadChessModel().then((m) => live && setAi(m), () => live && setAi('failed'));
    return () => { live = false; };
  }, [active, ai]);
  const model = typeof ai === 'string' ? null : ai;

  useEffect(() => saveChessCurrent({ seed: game.seed, dealer: game.dealer, actions: game.actions }), [game]);

  useEffect(() => {
    if (!active || ai === 'loading' || game.phase === 'ended') return;
    const bot = waitingFor(game).find((p) => p !== 0);
    if (bot === undefined) return;
    const easy = settings.levels[bot - 1] === 'easy';
    const move = (g: ChessState) => (easy ? botAction(g, bot, 'easy') : model ? chessAiAction(g, bot, model) : botAction(g, bot, 'normal'));
    const claimed = game.phase === 'turn' && !game.turnDrew; // let the call-out read before the throw
    const delay = game.phase === 'claim' ? DELAY[settings.speed] / 3 : DELAY[settings.speed] * (claimed ? 1.6 : 1);
    const t = setTimeout(() => setGame((g) => (g === game ? applyAction(g, move(g)) : g)), delay);
    return () => clearTimeout(t);
  }, [active, ai, model, game, settings.speed, settings.levels]);

  // A round just ended: settle the tally, once.
  useEffect(() => {
    if (game.phase !== 'ended' || recorded.current === game.seed) return;
    recorded.current = game.seed;
    const r = game.result!;
    setMatch((m) => {
      const next = { tally: m.tally.map((x, p) => x + r.total[p]), rounds: m.rounds + 1, dealer: r.nextDealer, lastSeed: game.seed };
      saveChessMatch(next);
      return next;
    });
    addChessLog({
      id: `${Date.now()}-${game.seed}`, date: new Date().toISOString(), seed: game.seed, dealer: game.dealer, actions: game.actions, rules: game.rules,
      summary: { winner: r.winner, points: r.score?.points, myTotal: r.total[0] },
    });
  }, [game]);

  const act = useCallback((a: Action) => setGame((g) => applyAction(g, a)), []);
  const nextRound = useCallback(() => setGame((g) => newRound(randomSeed(), g.result?.nextDealer ?? g.dealer)), []);
  const resetTally = useCallback(() => {
    const m = { ...NEW_MATCH, dealer: match.dealer, lastSeed: game.phase === 'ended' ? game.seed : match.lastSeed };
    setMatch(m);
    saveChessMatch(m);
  }, [match.dealer, match.lastSeed, game]);

  const liveTally = game.phase !== 'ended' || match.lastSeed === game.seed
    ? match.tally : match.tally.map((x, p) => x + game.result!.total[p]);
  return { model, game, match, liveTally, act, nextRound, resetTally };
}
