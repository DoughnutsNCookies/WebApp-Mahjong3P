'use client';

// The chess table as it stands at one moment: opponents on top, your area below. Used for play and for the review.

import { ReactNode, useContext, useMemo } from 'react';
import { Action, ChessState, Kind, Meld, setPoints, waitingFor } from '../../chess';
import { Money } from '../Money';
import { Seal, Thinking, TimerBar, Zone } from '../Table';
import { TileBack } from '../Tile';
import { SET_NAMES } from './ChessResult';
import { ChessTile, tileName, TileStyle } from './ChessTile';

export const shownPoints = (melds: Meld[]) => melds.reduce((a, m) => a + setPoints(m.type, false, true), 0);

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

/** The tile the round was won on, once it has ended with a win. */
export function winningTile(g: ChessState): Kind | null {
  const r = g.result;
  if (!r || r.type === 'draw') return null;
  if (r.from === undefined) return g.lastDrawn;
  for (let i = g.actions.length - 1; i >= 0; i--) {
    const a = g.actions[i];
    if (a.type === 'discard') return a.tile;
  }
  return null;
}

/** A row of tiles kept together: a set, or what a call would make. */
export function Tiles({ tiles }: { tiles: Kind[] }) {
  return <span className="meld">{tiles.map((t, i) => <ChessTile key={i} kind={t} />)}</span>;
}

/** A move in words and tiles, e.g. "Pong 車車車". `offered` is the thrown tile a claim is about. */
export function MoveLabel({ action: a, offered }: { action: Action; offered?: Kind }) {
  switch (a.type) {
    case 'win': case 'selfWin': return <>Hu!</>;
    case 'pong': return <>Pong <Tiles tiles={Array(3).fill(offered)} /></>;
    case 'claimKong': return <>Kong <Tiles tiles={Array(4).fill(offered)} /></>;
    case 'addKong': return <>Kong <Tiles tiles={Array(4).fill(a.tile)} /></>;
    case 'chow': return <>Chow <Tiles tiles={[...a.tiles, offered!].sort((x, y) => x - y)} /></>;
    case 'discard': return <>Throw <ChessTile kind={a.tile} /></>;
    case 'pass': return <>Pass</>;
  }
}

function Melds({ melds }: { melds: Meld[] }) {
  if (!melds.length) return null;
  return (
    <Zone label="Sets shown">
      {melds.map((m, i) => (
        <span key={i} title={`${SET_NAMES[m.type]}, points: ${setPoints(m.type, false, true)}`}><Tiles tiles={m.tiles} /></span>
      ))}
    </Zone>
  );
}

export type Timers = ({ at: number; total: number } | null)[];

export function ChessTable({ game, names, tally, reveal, chip, hand, timers }: {
  /** Online: a timer bar per seat, when that player has one. */
  timers?: Timers;
  game: ChessState;
  names: string[];
  tally?: number[];
  /** Show the opponents' tiles (after the round, or in a review). */
  reveal: boolean;
  /** Beside your name. */
  chip?: ReactNode;
  /** Your hand, drawn by the caller. */
  hand: ReactNode;
}) {
  const style = useContext(TileStyle);
  const { rivers, newest } = useMemo(() => riversOf(game), [game]);
  const winner = game.result?.winner;
  const winTile = winningTile(game);

  const header = (p: number, extra: ReactNode) => (
    <header>
      <strong>{names[p]}</strong>
      {winner === p && <Seal />}
      {tally && p !== 0 && waitingFor(game).includes(p) && <Thinking />}
      {p === game.dealer && <span className="seat">dealer</span>}
      {extra}
      {tally && <Money value={tally[p]} />}
    </header>
  );
  const timer = (p: number) => { const t = timers?.[p]; return t ? <TimerBar key={t.at} at={t.at} total={t.total} /> : null; };
  const box = (base: string, p: number) => `${base}${game.phase === 'turn' && game.turn === p ? ' active' : ''}${winner === p ? ' winner' : ''}`;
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
    const won = winner === p && winTile !== null ? o.hand.lastIndexOf(winTile) : -1;
    return (
      <section className={box('opp', p)} aria-label={`${names[p]}, on your ${side}`}>
        {header(p, shown > 0 && <span className="chip" title="Points from the sets on the table">{shown} shown</span>)}
        {timer(p)}
        <Zone label={reveal ? 'Hand' : `Hand (${side})`}>
          {reveal ? o.hand.map((t, i) => <ChessTile key={i} kind={t} fx={i === won ? 'win' : undefined} />) : <TileBack count={o.hand.length} />}
        </Zone>
        <Melds melds={o.melds} />
        {river(p)}
      </section>
    );
  };

  return (
    <div className="table">
      <div className="opponents">
        {opponent(2, 'left')}
        {opponent(1, 'right')}
      </div>
      <section className={box('me', 0)} aria-label="Your area">
        {header(0, chip)}
        {timer(0)}
        {river(0)}
        <Melds melds={game.players[0].melds} />
        <Zone label="Your hand">{hand}</Zone>
      </section>
    </div>
  );
}
