'use client';

// The chess game's table: opponents on top, your sets and hand below, then your choices and the result.

import { ReactNode, RefObject, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Action, availableWin, botAction, ChessState, Kind, playerView, sameAction, wallLeft,
} from '../../chess';
import { chessAiAction, ChessModel } from '../../chess/ai';
import { playMoment, reducedMotion } from '../Fx';
import { playSound } from '../sound';
import type { Settings } from '../storage';
import { arrange, ChessHand } from './ChessHand';
import { ChessResult, ChessRulesPanel } from './ChessResult';
import { ChessTable, MoveLabel, shownPoints, Timers, winningTile } from './ChessTable';
import { ChessTile, tileName, TileStyle } from './ChessTile';
import './chess.css';

type Call = 'pong' | 'kong' | 'chow';
const callOf = (a: Action): Call | null =>
  (a.type === 'pong' || a.type === 'chow' ? a.type : a.type === 'claimKong' || a.type === 'addKong' ? 'kong' : null);

/** One line on what just happened. */
function caption(g: ChessState, names: string[]): ReactNode {
  const whose = (p: number) => (p === 0 ? 'your' : `${names[p]}'s`);
  for (let i = g.events.length - 1; i >= 0; i--) {
    const ev = g.events[i];
    if (ev.e === 'end') {
      const r = ev.result;
      if (r.type === 'draw') return `Only ${g.rules.leftOver} tiles left: nobody won.`;
      return `${names[r.winner!]} won ${r.from === undefined ? `on ${r.winner === 0 ? 'your' : 'their'} own draw` : `on ${whose(r.from)} throw`}.`;
    }
    if (ev.e === 'claim') return <>{names[ev.action.player]} took {whose(ev.from)} <ChessTile kind={ev.tile} /> for a {callOf(ev.action)}</>;
    if (ev.e !== 'action') continue;
    if (ev.action.type === 'discard') return <>{names[ev.action.player]} threw <ChessTile kind={ev.action.tile} /></>;
    if (ev.action.type === 'addKong') return <>{names[ev.action.player]} added <ChessTile kind={ev.action.tile} /> to make a kong</>;
  }
  return 'New round.';
}

/** Sounds and the big calls, for moves made while you watch. */
function useMoments(layer: RefObject<HTMLDivElement | null>, g: ChessState, names: string[], settings: Settings) {
  const seen = useRef({ seed: g.seed, count: g.events.length });
  useEffect(() => {
    const from = seen.current.seed === g.seed ? seen.current.count : g.events.length;
    seen.current = { seed: g.seed, count: g.events.length };
    const show = settings.effects === 'full' && !reducedMotion() ? layer.current : null;
    for (const ev of g.events.slice(from)) {
      if (ev.e === 'end') {
        const { winner, total } = ev.result;
        if (winner !== undefined) playSound('gong');
        const coins = Math.min(10, Math.max(2, Math.ceil(Math.max(...total.map(Math.abs)) / 40)));
        if (total.some(Boolean)) playSound('coins', total[0] < 0 ? -coins : coins);
        if (show && winner === undefined) playMoment(show, settings.theme, 'draw', `${g.rules.leftOver} tiles left`);
        if (show && winner !== undefined) playMoment(show, settings.theme, 'hu', names[winner], total[winner]);
        continue;
      }
      if (ev.e !== 'claim' && ev.e !== 'action') continue;
      if (ev.action.type === 'discard') playSound('clack');
      // A claim only counts once it is settled (the 'claim' event); an added kong has no claim.
      const call = ev.e === 'claim' || ev.action.type === 'addKong' ? callOf(ev.action) : null;
      if (!call) continue;
      playSound('thump', call === 'kong' ? 2 : 1);
      if (show) playMoment(show, settings.theme, call, names[ev.action.player]);
    }
  }, [layer, g, names, settings.effects, settings.theme]);
}

export function ChessGame({ model, game, names, tally, settings, onAct, onNext, onReview, timers, hints = true }: {
  timers?: Timers;
  /** Off in rooms: no help while playing friends. */
  hints?: boolean;
  /** The trained AI, for hints (the normal bot gives them without it). */
  model?: ChessModel | null;
  game: ChessState;
  names: string[];
  tally: number[];
  settings: Settings;
  onAct: (a: Action) => void;
  onNext: () => void;
  onReview: () => void;
}) {
  const style = useContext(TileStyle);
  const [selected, setSelected] = useState<Kind | null>(null);
  const [hintAt, setHintAt] = useState<number | null>(null);
  const [resultFor, setResultFor] = useState<number | null>(null);
  const layer = useRef<HTMLDivElement>(null);
  const throwPicked = useRef<() => void>(null);
  useMoments(layer, game, names, settings);

  const view = useMemo(() => playerView(game, 0), [game]);
  const me = game.players[0];
  const mine = useMemo(() => arrange(me.hand), [me]);
  const win = useMemo(() => availableWin(game, 0), [game]);
  const ended = game.phase === 'ended';
  const r = game.result;
  const winTile = winningTile(game);

  // Let the seal and the big win land before the result opens.
  useEffect(() => {
    if (!ended) return;
    const t = setTimeout(() => setResultFor(game.seed), settings.effects === 'full' ? 2100 : 500);
    return () => clearTimeout(t);
  }, [ended, game.seed, settings.effects]);

  const myTurn = game.phase === 'turn' && game.turn === 0;
  const answer = game.pending?.responses[0] ?? null;
  const choices = game.phase === 'claim' ? game.pending!.options[0] : [];
  const hint = useMemo(
    () => (hintAt === game.actions.length && view.legal.length ? (model ? chessAiAction(game, 0, model) : botAction(game, 0, 'normal')) : null),
    [hintAt, game, view, model],
  );
  const canThrow = (k: Kind) => view.legal.some((a) => a.type === 'discard' && a.tile === k);
  const act = (a: Action) => { setSelected(null); onAct(a); };
  // The tile just drawn (or won on) sits apart from the rest.
  const apart = myTurn && game.turnDrew ? game.lastDrawn : ended && r?.winner === 0 ? winTile : null;

  const label = (a: Action) => (a.type === 'win' || a.type === 'selfWin' ? `Hu! ${win?.points} points` : <MoveLabel action={a} offered={game.pending?.tile} />);
  const hinted = (a: Action) => (hint && sameAction(a, hint) ? ' hinted' : '');

  return (
    <div className="chess">
      <div className="fx-layer" ref={layer} aria-hidden="true" />
      <ChessTable
        game={game} names={names} tally={tally} reveal={ended} timers={timers}
        chip={!ended && (
          <span className="chip" title="Your best sets right now, and the tiles that don't fit yet">{mine.points + shownPoints(me.melds)} points · {mine.loose.length} loose</span>
        )}
        hand={(
          <ChessHand
            hand={me.hand} apart={apart} won={ended && r?.winner === 0} seed={game.seed} myTurn={myTurn} ended={ended}
            selected={selected} onSelect={setSelected} best={hint?.type === 'discard' ? hint.tile : null}
            throwRef={throwPicked} canThrow={canThrow} onThrow={(tile) => act({ type: 'discard', player: 0, tile })}
          />
        )}
      />

      <div className="status-line pinned">
        <p className="caption" key={game.events.length} aria-live="polite">{caption(game, names)}</p>
        <span className="muted wall">Left: {wallLeft(game)} (ends at {game.rules.leftOver})</span>
      </div>

      <div className="controls">
        {myTurn && <p className="instruction">Your turn: tap a tile, tap again to throw it.</p>}

        {choices.length > 0 && (
          <div className="prompt" role="group" aria-label="Your choice">
            <p>{names[game.pending!.from]} threw <ChessTile kind={game.pending!.tile} /></p>
            <div className="actions">
              {choices.map((a, i) => (
                <button
                  key={i} type="button" disabled={!!answer} onClick={() => act(a)}
                  className={`btn ${answer ? (sameAction(a, answer) ? 'chosen' : '') : a.type === 'win' ? 'win cta' : a.type === 'pass' ? '' : 'primary cta'}${hinted(a)}`}
                >
                  {label(a)}
                </button>
              ))}
            </div>
            {answer && <p className="waiting-note">Waiting for the other players…</p>}
          </div>
        )}

        {myTurn && (
          <div className="actions">
            {view.legal.filter((a) => a.type !== 'discard').map((a, i) => (
              <button key={i} type="button" className={`btn ${a.type === 'selfWin' ? 'win cta' : ''}${hinted(a)}`} onClick={() => act(a)}>{label(a)}</button>
            ))}
            <button
              type="button" className="btn primary cta" disabled={selected === null}
              onClick={() => throwPicked.current?.()}
            >
              {selected !== null ? `Throw ${tileName(selected, style)}` : 'Throw'}
            </button>
          </div>
        )}

        {hints && view.legal.length > 0 && (
          <div className="actions"><button type="button" className="btn small" onClick={() => setHintAt(game.actions.length)}>Hint</button></div>
        )}
        {ended && resultFor === game.seed && <ChessResult game={game} names={names} onNext={onNext} onReview={onReview} />}
        <ChessRulesPanel />
      </div>
    </div>
  );
}
