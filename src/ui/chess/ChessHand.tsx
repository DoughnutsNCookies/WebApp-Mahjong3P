'use client';

// Your hand: sorted by piece, grouped into sets, or arranged by you. Drag a tile (mouse or finger) next to another to
// put them together, or onto the + to start a new group; tap a tile twice to throw it.

import { PointerEvent as ReactPointerEvent, Ref, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { counts, isGeneral, Kind, makeSplitter, pieceOf, PIECES, setPoints } from '../../chess';
import { ChessTile } from './ChessTile';
import { Drop, Groups, isSet, moveTile, reconcile, removeAt, Spot } from './layout';

const arranger = makeSplitter({ loose: -1, point: 0.1 });

/** The hand split into its best sets, with the tiles that don't fit anywhere yet. */
export function arrange(hand: Kind[]) {
  const { sets, loose } = arranger.split(counts(hand));
  return {
    sets: sets.sort((a, b) => a.tiles[0] - b.tiles[0]).map((s) => s.tiles),
    loose: loose.sort((a, b) => a - b),
    points: sets.reduce((a, s) => a + setPoints(s.type, isGeneral(s.tiles[0]) && s.type !== 'line', false), 0),
  };
}

interface Drag { from: Spot; tile: Kind; drop: Drop | null }
type Mode = 'piece' | 'sets' | 'mine';
const DRAG_FROM = 6; // px moved before a tap becomes a drag

export function ChessHand({ hand, apart, won, seed, myTurn, ended, selected, onSelect, best, canThrow, onThrow, throwRef }: {
  hand: Kind[];
  /** The tile just drawn or won on, set apart when sorted by piece. */
  apart: Kind | null;
  won: boolean;
  seed: number;
  myTurn: boolean;
  ended: boolean;
  selected: Kind | null;
  onSelect: (k: Kind | null) => void;
  /** The hint's throw. */
  best: Kind | null;
  canThrow: (k: Kind) => boolean;
  onThrow: (k: Kind) => void;
  /** Lets the Throw button throw the very tile that is picked. */
  throwRef: Ref<() => void>;
}) {
  const [mode, setMode] = useState<Mode>('piece');
  const [mine, setMine] = useState<{ seed: number; groups: Groups }>({ seed, groups: [] });
  const [picked, setPicked] = useState<Spot | null>(null);
  const [drag, showDrag] = useState<Drag | null>(null);
  // The same, readable at once: a quick flick can end before React has drawn its start.
  const live = useRef<Drag | null>(null);
  const setDrag = (d: Drag | null) => { live.current = d; showDrag(d); };
  const row = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; y: number; from: Spot; id: number } | null>(null);
  const justDragged = useRef(false);

  // Your own layout lasts for the round; a new round starts sorted again.
  const shown: Mode = mode === 'mine' && mine.seed !== seed ? 'piece' : mode;
  // `waiting`: the last group is just the drawn (or winning) tile, not placed anywhere yet.
  const { groups, waiting } = useMemo((): { groups: Groups; waiting: boolean } => {
    if (shown === 'mine') return reconcile(mine.groups, hand, apart);
    if (shown === 'sets') {
      const a = arrange(hand);
      return { groups: [...a.sets, ...a.loose.map((t) => [t])], waiting: false };
    }
    const rest = hand.slice();
    if (apart !== null) rest.splice(rest.lastIndexOf(apart), 1);
    const pieces = Array.from({ length: PIECES }, (_, p) => rest.filter((t) => pieceOf(t) === p)).filter((g) => g.length);
    return apart === null ? { groups: pieces, waiting: false } : { groups: [...pieces, [apart]], waiting: true };
  }, [shown, mine, hand, apart]);

  const isApart = (g: number) => waiting && g === groups.length - 1;
  /** Your layout without the waiting tile, so that one still finds its own group later. */
  const placed = waiting ? groups.slice(0, -1) : groups;
  const throwPicked = (tile: Kind, at: Spot) => {
    // The very tile you tapped goes, not another copy of it from one of your groups.
    if (shown === 'mine') setMine({ seed, groups: removeAt(placed, at) });
    setPicked(null);
    onThrow(tile);
  };
  useImperativeHandle(throwRef, () => () => { if (selected !== null && picked) throwPicked(selected, picked); });
  const tap = (tile: Kind, at: Spot) => {
    if (selected === tile && picked?.group === at.group && picked.index === at.index) return throwPicked(tile, at);
    setPicked(at);
    onSelect(tile);
  };

  /** What the pointer is over: a place in a group, the gap beside one, or the + at the end. */
  const dropAt = (x: number, y: number): Drop | null => {
    const slots = [...(row.current?.querySelectorAll<HTMLElement>('[data-at]') ?? [])];
    const plus = row.current?.querySelector('.new-group')?.getBoundingClientRect();
    if (plus && x > plus.left - 6 && x < plus.right + 30 && y > plus.top - 10 && y < plus.bottom + 10) return { to: 'new', at: groups.length };
    let near: { el: HTMLElement; box: DOMRect; far: number } | null = null;
    for (const el of slots) {
      const box = el.getBoundingClientRect();
      const dx = Math.max(box.left - x, 0, x - box.right);
      const dy = Math.max(box.top - y, 0, y - box.bottom);
      const far = dx + dy * 3; // stay on the row you're pointing at
      if (!near || far < near.far) near = { el, box, far };
    }
    if (!near || near.far > 160) return null; // dropped well away from the hand: leave it where it was
    const [group, index] = near.el.dataset.at!.split('-').map(Number);
    return { to: 'group', group, index: index + (x > near.box.left + near.box.width / 2 ? 1 : 0) };
  };

  const onDown = (e: ReactPointerEvent) => {
    justDragged.current = false;
    const at = (e.target as HTMLElement).closest<HTMLElement>('[data-at]')?.dataset.at;
    if (!at || ended || e.button !== 0 || press.current) return;
    const [group, index] = at.split('-').map(Number);
    press.current = { x: e.clientX, y: e.clientY, from: { group, index }, id: e.pointerId };
  };
  const onMove = (e: ReactPointerEvent) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    const now = live.current;
    if (!now) {
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < DRAG_FROM) return;
      const tile = groups[p.from.group]?.[p.from.index];
      if (tile === undefined) { press.current = null; return; }
      row.current!.setPointerCapture(e.pointerId); // from here on the hand gets every move, wherever the finger goes
      // The layout is yours from the first drag, so a bot's move can't rearrange it under your finger.
      setMine({ seed, groups: placed });
      setMode('mine');
      setPicked(null);
      onSelect(null);
      setDrag({ from: p.from, tile, drop: null });
      return;
    }
    if (ghost.current) ghost.current.style.transform = `translate(${e.clientX}px, ${e.clientY}px) translate(-50%, -70%) scale(1.12)`;
    const drop = dropAt(e.clientX, e.clientY);
    if (JSON.stringify(drop) !== JSON.stringify(now.drop)) setDrag({ ...now, drop });
  };
  const finish = (e: ReactPointerEvent, cancelled: boolean) => {
    if (press.current?.id !== e.pointerId) return;
    press.current = null;
    const now = live.current;
    if (!now) return;
    justDragged.current = true; // the click that follows a drag isn't a tap
    // If the tile has gone meanwhile (it can't on your turn, but be safe) there is nothing to move.
    if (!cancelled && now.drop && groups[now.from.group]?.[now.from.index] === now.tile) {
      // Moving the waiting tile, or putting something with it, places it; otherwise it goes on waiting.
      const { from, drop } = now;
      const settles = isApart(from.group) || (drop.to === 'group' && isApart(drop.group));
      setMine({ seed, groups: moveTile(settles ? groups : placed, from, settles || drop.to === 'group' ? drop : { to: 'new', at: Math.min(drop.at, placed.length) }) });
    }
    setDrag(null);
  };

  const mark = (g: number, i: number, last: boolean) => {
    const d = drag?.drop;
    if (d?.to !== 'group' || d.group !== g) return '';
    return d.index === i ? ' drop-before' : last && d.index === i + 1 ? ' drop-after' : '';
  };
  const slot = (tile: Kind, g: number, i: number, last: boolean) => (
    <span
      key={i} data-at={`${g}-${i}`}
      className={`slot${drag?.from.group === g && drag.from.index === i ? ' lifted' : ''}${mark(g, i, last)}`}
    >
      <ChessTile
        kind={tile} size="hand"
        fx={won && isApart(g) ? 'win' : undefined}
        selected={selected === tile && picked?.group === g && picked.index === i}
        marked={best === tile ? 'best' : undefined}
        onClick={myTurn && canThrow(tile) ? () => tap(tile, { group: g, index: i }) : undefined} // generals can't even be picked up
      />
    </span>
  );

  return (
    <>
      <div
        ref={row} aria-label="Your hand"
        className={`hand-row${myTurn && selected === null && !drag ? ' your-move' : ''}${drag ? ' dragging' : ''}`}
        onPointerDown={onDown} onPointerMove={onMove}
        onPointerUp={(e) => finish(e, false)} onPointerCancel={(e) => finish(e, true)}
        onClickCapture={(e) => { if (justDragged.current) { e.stopPropagation(); justDragged.current = false; } }}
      >
        {groups.map((g, i) => (
          <span
            key={i}
            className={`hand-set${isApart(i) ? ' drawn' : ''}${g.length > 4 ? ' long' : shown === 'piece' || isSet(g) ? '' : ' loose'}`}
          >
            {g.map((t, j) => slot(t, i, j, j === g.length - 1))}
          </span>
        ))}
        {drag && <span className={`new-group${drag.drop?.to === 'new' ? ' over' : ''}`} aria-hidden="true">+</span>}
      </div>
      {drag && <div className="drag-ghost" ref={ghost} style={{ transform: 'translate(-200px, -200px)' }}><ChessTile kind={drag.tile} size="hand" /></div>}
      {!ended && (
        <div className="hand-tools">
          <button type="button" className="btn small" aria-pressed={shown === 'piece'} onClick={() => { setMode('piece'); setPicked(null); onSelect(null); }}>Sort by piece</button>
          <button type="button" className="btn small" aria-pressed={shown === 'sets'} onClick={() => { setMode('sets'); setPicked(null); onSelect(null); }}>Group into sets</button>
          <span className="muted">Drag tiles to arrange them yourself</span>
        </div>
      )}
    </>
  );
}
