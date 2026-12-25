'use client';

// Review of a finished chess round on the board: a slider through every move, a coloured marker for each of your
// decisions, and what each choice makes on average (src/chess/review.ts). Markers appear as they are worked out.

import { useState } from 'react';
import { Action, ChessState, Choice, ReviewItem, sameAction, wallLeft } from '../../chess';
import { rmShort } from '../format';
import { Leftover } from './ChessResult';
import { ChessTile } from './ChessTile';
import { ChessTable, MoveLabel, winningTile } from './ChessTable';
import { ReviewRound, useReview } from './useReview';

const LABEL = { best: 'Best', fine: 'Fine', mistake: 'Mistake', 'big mistake': 'Big mistake' } as const;
const cls = (it: ReviewItem) => `v-${it.verdict.replace(' ', '-')}`;
const average = (c: Choice) => `${rmShort(Math.round(c.sen))} a round, winning ${Math.round(c.win * 100)}%`;
const isPass = (a: Action) => a.type === 'pass';

function Item({ item, state, onShow }: { item: ReviewItem; state: ChessState; onShow?: () => void }) {
  const offered = state.pending?.tile;
  const better = item.verdict !== 'best';
  return (
    <li className={`review-item ${cls(item)}`}>
      <div className="review-head">
        <span className="chip">{LABEL[item.verdict]}</span>
        <span className="muted">{wallLeft(state)} left</span>
        {offered !== undefined && <span>Offered <ChessTile kind={offered} /></span>}
      </div>
      <table className="choices">
        <tbody>
          <tr><th>You</th><td className="review-move"><MoveLabel action={item.played.action} offered={offered} /></td><td>{average(item.played)}</td></tr>
          {better && <tr><th>Better</th><td className="review-move"><MoveLabel action={item.best.action} offered={offered} /></td><td>{average(item.best)}</td></tr>}
        </tbody>
      </table>
      <p className="why">
        {better
          ? <>{isPass(item.best.action) ? 'Letting it go' : 'The better move'} makes RM{(item.lost / 100).toFixed(2)} more on average, give or take RM{(item.margin / 100).toFixed(2)}.</>
          : <>Nothing was clearly better than your move.{item.ai && !sameAction(item.ai, item.played.action) && <> The AI would have gone for <span className="review-move"><MoveLabel action={item.ai} offered={offered} /></span>, but it&apos;s too close to call.</>}</>}
      </p>
      {onShow && <button type="button" className="btn small" onClick={onShow}>Show on the board</button>}
    </li>
  );
}

/** Your hand at a decision: the better throw outlined green, yours red. */
function MarkedHand({ state, item }: { state: ChessState; item?: ReviewItem }) {
  const { hand } = state.players[0];
  const tileOf = (c?: Choice) => (c && (c.action.type === 'discard' || c.action.type === 'addKong') ? hand.indexOf(c.action.tile) : -1);
  const best = item ? tileOf(item.best) : -1;
  const bad = item && !sameAction(item.best.action, item.played.action) ? tileOf(item.played) : -1;
  const won = state.result?.winner === 0 ? hand.lastIndexOf(winningTile(state)!) : -1;
  return (
    <div className="hand-row">
      {hand.map((k, i) => <ChessTile key={i} kind={k} size="hand" marked={i === best ? 'best' : i === bad ? 'bad' : undefined} fx={i === won ? 'win' : undefined} />)}
    </div>
  );
}

export function ChessReview({ round, names, onClose }: { round: ReviewRound; names: string[]; onClose: () => void }) {
  const { states, items, total, done } = useReview(round);
  const [chosen, setChosen] = useState<number | null>(null);
  const [reveal, setReveal] = useState(true);
  const max = states.length - 1;
  // Until you move it, the slider rests on the costliest mistake found so far.
  const worst = items.reduce<ReviewItem | null>((a, b) => (b.lost > (a?.lost ?? 0) ? b : a), null);
  const step = chosen ?? (worst ?? items[0])?.actionIndex ?? 0;
  const s = states[step];
  const current = items.find((x) => x.actionIndex === step);
  const prev = [...items].reverse().find((x) => x.actionIndex < step);
  const next = items.find((x) => x.actionIndex > step);
  const count = (v: ReviewItem['verdict']) => items.filter((x) => x.verdict === v).length;
  const lost = items.reduce((a, x) => a + x.lost, 0);

  const move = (i: number) => {
    const a = round.actions[i];
    const who = names[a.player];
    return <>{who}: <MoveLabel action={a} offered={states[i].pending?.tile} /></>;
  };

  return (
    <div className="panel review chess">
      <div className="panel-head">
        <h2>Review</h2>
        <button type="button" className="btn small" onClick={onClose}>Close</button>
      </div>
      {total === 0 ? <p className="lead">You had no decisions to make this round.</p> : (
        <p className="lead" aria-live="polite">
          {done ? (['best', 'fine', 'mistake', 'big mistake'] as const).map((v) => `${count(v)} ${LABEL[v].toLowerCase()}${v.endsWith('mistake') && count(v) !== 1 ? 's' : ''}`).join(' · ')
            : `Playing out your choices… ${items.length} of ${total}`}
          {done && lost > 0 && <span className="muted"> (about RM{(lost / 100).toFixed(2)} given away)</span>}
        </p>
      )}

      <div className="replay-controls">
        <button type="button" className="btn small" onClick={() => setChosen(Math.max(0, step - 1))} disabled={step === 0}>Back</button>
        <div className="scrub">
          <div className="review-track">
            {items.map((it) => (
              <button
                key={it.actionIndex} type="button" className={`mark ${cls(it)}${it.actionIndex === step ? ' on' : ''}`}
                style={{ left: `calc(9px + (100% - 18px) * ${it.actionIndex / Math.max(1, max)})` }}
                aria-label={`${LABEL[it.verdict]} with ${wallLeft(states[it.actionIndex])} left`} title={LABEL[it.verdict]}
                onClick={() => setChosen(it.actionIndex)}
              />
            ))}
          </div>
          <input type="range" min={0} max={max} value={step} aria-label="Move through the hand" onChange={(e) => setChosen(Number(e.target.value))} />
        </div>
        <button type="button" className="btn small" onClick={() => setChosen(Math.min(max, step + 1))} disabled={step === max}>Next</button>
      </div>

      <div className="status-line">
        <span className="review-move">{step}/{max}: {current ? <>Next, {move(step)}</> : step > 0 ? move(step - 1) : 'The deal'}</span>
        <label className="muted"><input type="checkbox" checked={reveal} onChange={(e) => setReveal(e.target.checked)} /> Show all hands</label>
      </div>
      <div className="review-nav">
        <button type="button" className="btn small" disabled={!prev} onClick={() => prev && setChosen(prev.actionIndex)}>‹ Previous decision</button>
        <button type="button" className="btn small" disabled={!next} onClick={() => next && setChosen(next.actionIndex)}>Next decision ›</button>
      </div>
      {current ? <ol className="review-list"><Item item={current} state={s} /></ol>
        : items.length > 0 && <p className="muted review-hint">Not one of your decisions. Tap a coloured marker above the slider to jump to one.</p>}

      <ChessTable game={s} names={names} reveal={reveal || s.phase === 'ended'} hand={<MarkedHand state={s} item={current} />} />
      {s.phase === 'ended' && <Leftover game={s} />}

      <p className="note">Each choice was played to the end up to 1,600 times against strong bots. The tiles you couldn&apos;t see were dealt at random each time, so luck and the others&apos; real hands don&apos;t count against you.</p>
      <details className="legend">
        <summary>Every decision as a list</summary>
        <ol className="review-list">
          {items.map((it) => (
            <Item key={it.actionIndex} item={it} state={states[it.actionIndex]} onShow={() => { setChosen(it.actionIndex); scrollTo({ top: 0, behavior: 'smooth' }); }} />
          ))}
        </ol>
      </details>
    </div>
  );
}
