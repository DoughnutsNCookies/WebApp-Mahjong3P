'use client';

// The chess game's table: opponents on top, your sets and hand below, then your choices and the result.

import { ReactNode, RefObject, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Action, availableWin, botAction, ChessState, counts, isGeneral, Kind, makeSplitter, Meld, playerView, sameAction, setPoints, waitingFor, wallLeft,
} from '../../chess';
import { playMoment, reducedMotion } from '../Fx';
import { Money } from '../Money';
import { playSound } from '../sound';
import type { Settings } from '../storage';
import { Seal, Thinking, Zone } from '../Table';
import { TileBack } from '../Tile';
import { ChessResult, ChessRulesPanel, SET_NAMES } from './ChessResult';
import { ChessTile, tileName, TileStyle } from './ChessTile';
import './chess.css';

const arranger = makeSplitter({ loose: -1, point: 0.1 });

/** The current hand split into its best sets, with the tiles that don't fit anywhere yet. */
function arrange(hand: Kind[], melds: Meld[]) {
  const { sets, loose } = arranger.split(counts(hand));
  const inside = sets.reduce((a, s) => a + setPoints(s.type, isGeneral(s.tiles[0]) && s.type !== 'line', false), 0);
  return { sets: sets.sort((a, b) => a.tiles[0] - b.tiles[0]), loose: loose.sort((a, b) => a - b), points: inside + shownPoints(melds) };
}
const shownPoints = (melds: Meld[]) => melds.reduce((a, m) => a + setPoints(m.type, false, true), 0);

interface RiverTile { tile: Kind; takenBy?: number }

/** Every throw in order, taken ones included, and which one is still up for grabs. */
function riversOf(g: ChessState) {
  const rivers: RiverTile[][] = [[], [], []];
  let last: { player: number; index: number } | null = null;
  for (const ev of g.events) {
    if (ev.e === 'action' && ev.action.type === 'discard') {
      const { player, tile } = ev.action;
      last = { player, index: rivers[player].push({ tile }) - 1 };
    } else if (ev.e === 'claim' && last) {
      rivers[last.player][last.index].takenBy = ev.action.player;
      last = null;
    } else if (ev.e === 'end' && ev.result.from !== undefined && last) {
      rivers[last.player][last.index].takenBy = ev.result.winner;
      last = null;
    }
  }
  return { rivers, newest: last };
}

function lastThrown(g: ChessState): Kind | null {
  for (let i = g.actions.length - 1; i >= 0; i--) {
    const a = g.actions[i];
    if (a.type === 'discard') return a.tile;
  }
  return null;
}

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
      if (r.type === 'draw') return 'The tiles ran out: nobody won.';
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
        if (show && winner === undefined) playMoment(show, settings.theme, 'draw', 'The tiles ran out');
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

function Melds({ melds }: { melds: Meld[] }) {
  if (!melds.length) return null;
  return (
    <Zone label="Sets shown">
      {melds.map((m, i) => (
        <span key={i} className="meld" title={`${SET_NAMES[m.type]}, points: ${setPoints(m.type, false, true)}`}>
          {m.tiles.map((t, j) => <ChessTile key={j} kind={t} />)}
        </span>
      ))}
    </Zone>
  );
}

export function ChessGame({ game, names, tally, settings, onAct, onNext }: {
  game: ChessState;
  names: string[];
  tally: number[];
  settings: Settings;
  onAct: (a: Action) => void;
  onNext: () => void;
}) {
  const style = useContext(TileStyle);
  const [selected, setSelected] = useState<Kind | null>(null);
  const [grouped, setGrouped] = useState(false);
  const [hintAt, setHintAt] = useState<number | null>(null);
  const [resultFor, setResultFor] = useState<number | null>(null);
  const layer = useRef<HTMLDivElement>(null);
  useMoments(layer, game, names, settings);

  const view = useMemo(() => playerView(game, 0), [game]);
  const { rivers, newest } = useMemo(() => riversOf(game), [game]);
  const me = game.players[0];
  const mine = useMemo(() => arrange(me.hand, me.melds), [me]);
  const win = useMemo(() => availableWin(game, 0), [game]);
  const ended = game.phase === 'ended';
  const r = game.result;
  const winTile = !r || r.type === 'draw' ? null : r.from === undefined ? game.lastDrawn : lastThrown(game);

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
    () => (hintAt === game.actions.length && view.legal.length ? botAction(game, 0, 'normal') : null),
    [hintAt, game, view],
  );
  const canThrow = (k: Kind) => view.legal.some((a) => a.type === 'discard' && a.tile === k);
  const act = (a: Action) => { setSelected(null); onAct(a); };
  const tap = (k: Kind) => {
    if (selected === k && canThrow(k)) act({ type: 'discard', player: 0, tile: k });
    else setSelected(k);
  };

  // The tile just drawn (or won on) sits apart at the end, unless the hand is grouped into sets.
  const apart = myTurn && game.turnDrew ? game.lastDrawn : ended && r?.winner === 0 ? winTile : null;
  const row = me.hand.slice();
  if (apart !== null) row.splice(row.lastIndexOf(apart), 1);
  const cells = grouped
    ? [...mine.sets.map((s) => ({ tiles: s.tiles, loose: false })), ...mine.loose.map((t) => ({ tiles: [t], loose: true }))]
    : [{ tiles: row, loose: false }, ...(apart === null ? [] : [{ tiles: [apart], loose: false }])];
  // Only one copy shows as picked: the first in the hand, or the drawn tile if it is one.
  const pickedCell = selected === null ? -1 : !grouped && apart === selected ? 1 : cells.findIndex((c) => c.tiles.includes(selected));
  const cellTiles = (i: number, fx?: 'win') => cells[i].tiles.map((k, j) => (
    <ChessTile
      key={j} kind={k} size="hand" fx={fx}
      selected={i === pickedCell && j === cells[i].tiles.indexOf(selected!)}
      marked={hint?.type === 'discard' && hint.tile === k}
      onClick={myTurn ? () => tap(k) : undefined}
    />
  ));

  const label = (a: Action) => {
    switch (a.type) {
      case 'win': case 'selfWin': return `Hu! ${win?.points} points`;
      case 'pong': return 'Pong';
      case 'claimKong': return 'Kong';
      case 'addKong': return <>Kong <ChessTile kind={a.tile} /></>;
      case 'chow': return <>Chow {[...a.tiles, game.pending!.tile].sort((x, y) => x - y).map((t, i) => <ChessTile key={i} kind={t} />)}</>;
      default: return 'Pass';
    }
  };
  const hinted = (a: Action) => (hint && sameAction(a, hint) ? ' hinted' : '');

  const header = (p: number, extra: ReactNode) => (
    <header>
      <strong>{names[p]}</strong>
      {r?.winner === p && <Seal />}
      {p !== 0 && waitingFor(game).includes(p) && <Thinking />}
      {p === game.dealer && <span className="seat">dealer</span>}
      {extra}
      <Money value={tally[p]} />
    </header>
  );
  const box = (base: string, p: number) => `${base}${game.phase === 'turn' && game.turn === p ? ' active' : ''}${r?.winner === p ? ' winner' : ''}`;
  const river = (p: number) => (
    <Zone label="Thrown">
      {!rivers[p].length ? <span className="muted none">None yet</span> : rivers[p].map((t, i) => (
        <ChessTile
          key={i} kind={t.tile} dim={t.takenBy !== undefined}
          fx={newest?.player === p && newest.index === i ? 'last' : undefined}
          title={t.takenBy === undefined ? undefined : `${tileName(t.tile, style)}, taken by ${names[t.takenBy]}`}
        />
      ))}
    </Zone>
  );
  const opponent = (p: number, side: string) => {
    const o = game.players[p];
    const shown = shownPoints(o.melds);
    const won = ended && r?.winner === p && winTile !== null ? o.hand.lastIndexOf(winTile) : -1;
    return (
      <section className={box('opp', p)} aria-label={`${names[p]}, on your ${side}`}>
        {header(p, shown > 0 && <span className="chip" title="Points from the sets on the table">{shown} shown</span>)}
        <Zone label={ended ? 'Hand' : `Hand (${side})`}>
          {ended ? o.hand.map((t, i) => <ChessTile key={i} kind={t} fx={i === won ? 'win' : undefined} />) : <TileBack count={o.hand.length} />}
        </Zone>
        <Melds melds={o.melds} />
        {river(p)}
      </section>
    );
  };

  return (
    <div className="chess">
      <div className="fx-layer" ref={layer} aria-hidden="true" />
      <div className="table">
        <div className="opponents">
          {opponent(2, 'left')}
          {opponent(1, 'right')}
        </div>
        <section className={box('me', 0)} aria-label="Your area">
          {header(0, !ended && (
            <span className="chip" title="Your best sets right now, and the tiles that don't fit yet">{mine.points} points · {mine.loose.length} loose</span>
          ))}
          {river(0)}
          <Melds melds={me.melds} />
          <Zone label="Your hand">
            <div className={`hand-row${myTurn && selected === null ? ' your-move' : ''}${grouped ? ' grouped' : ''}`} aria-label="Your hand">
              {grouped
                ? cells.map((c, i) => <span key={i} className={`hand-set${c.loose ? ' loose' : ''}`}>{cellTiles(i)}</span>)
                : <>{cellTiles(0)}{apart !== null && <span className="drawn">{cellTiles(1, ended ? 'win' : undefined)}</span>}</>}
            </div>
          </Zone>
        </section>
      </div>

      <div className="status-line pinned">
        <p className="caption" key={game.events.length} aria-live="polite">{caption(game, names)}</p>
        <span className="muted wall">Left: {wallLeft(game)}</span>
      </div>

      <div className="controls">
        {myTurn && (
          <p className="instruction">
            {selected !== null && !canThrow(selected) ? 'Generals can\'t be thrown.' : 'Your turn: tap a tile, tap again to throw it.'}
          </p>
        )}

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
              type="button" className="btn primary cta" disabled={selected === null || !canThrow(selected)}
              onClick={() => selected !== null && act({ type: 'discard', player: 0, tile: selected })}
            >
              {selected !== null ? `Throw ${tileName(selected, style)}` : 'Throw'}
            </button>
          </div>
        )}

        {!ended && (
          <div className="actions">
            <button type="button" className="btn small" onClick={() => setGrouped((x) => !x)}>{grouped ? 'Sort by piece' : 'Group into sets'}</button>
            {view.legal.length > 0 && <button type="button" className="btn small" onClick={() => setHintAt(game.actions.length)}>Hint</button>}
          </div>
        )}
        {ended && resultFor === game.seed && <ChessResult result={r!} names={names} onNext={onNext} />}
        <ChessRulesPanel />
      </div>
    </div>
  );
}
