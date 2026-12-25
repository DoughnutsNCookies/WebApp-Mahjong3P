'use client';

// End of a chess round: the winning sets, the bonuses and every payment. Also the points table under the game.

import { chartSen, ChessState, RoundResult, SetType } from '../../chess';
import { rmShort } from '../format';
import { ChessTile } from './ChessTile';

export const SET_NAMES: Record<SetType, string> = {
  general: 'General', pair: 'Pair', three: 'Three the same', four: 'Four the same', mixed3: 'One piece, 3 colours', mixed4: 'One piece, 4 colours', line: 'Line',
};

/** Every tile nobody drew, in the order they would have come, once the round is over. */
export function Leftover({ game }: { game: ChessState }) {
  const tiles = game.wall.slice(game.head);
  const turned = game.result?.lastTile !== undefined; // after a win the last one was turned over for its bonus
  return (
    <section className="leftover" aria-label="Leftover tiles">
      <p className="note">Leftover tiles ({tiles.length}), in the order they would have been drawn{turned ? '. The last one was turned over.' : '.'}</p>
      <div className="zone-tiles">
        {tiles.map((t, i) => <ChessTile key={i} kind={t} fx={turned && i === tiles.length - 1 ? 'win' : undefined} />)}
      </div>
    </section>
  );
}

export function ChessResult({ game, names, onNext, onReview }: { game: ChessState; names: string[]; onNext: () => void; onReview: () => void }) {
  const r: RoundResult = game.result!;
  const cell = (x: number) => (x ? rmShort(x) : '–');
  return (
    <div className="panel result" role="dialog" aria-label="Round result">
      <p className="lead">
        {r.type === 'draw' ? 'No more tiles to draw, and nobody won. Side points are still settled.'
          : `${names[r.winner!]} won with ${r.score!.points} points${r.from === undefined ? ', self-drawn' : ` off ${r.from === 0 ? 'your' : `${names[r.from]}'s`} throw`}.`}
      </p>
      {r.score && (
        <ul className="fan-items chess-sets">
          {r.score.sets.map((s, i) => (
            <li key={i}>
              <span className="meld">{s.tiles.map((t, j) => <ChessTile key={j} kind={t} />)}</span>
              <span className="muted">{SET_NAMES[s.type]}{s.type === 'three' || s.type === 'four' ? (s.outside ? ', outside' : ', inside') : ''}</span>
              <span>{s.points}</span>
            </li>
          ))}
          {r.lastTile !== undefined && (
            <li>
              <span className="meld"><span className="arrive last-tile"><ChessTile kind={r.lastTile} /></span></span>
              <span className="muted">Last tile turned over{r.score.bonuses.some((b) => b.label.startsWith('Last tile')) ? '' : ': no bonus'}</span>
            </li>
          )}
          {r.score.bonuses.map((b, i) => <li key={`${b.label} ${i}`}><span>Bonus: {b.label.toLowerCase()}</span><span>+{b.points}</span></li>)}
          <li className="total"><span>Total: each loser pays RM{(chartSen(r.score.points) / 100).toFixed(2)}</span><span>{r.score.points}</span></li>
        </ul>
      )}
      <table className="money-table">
        <thead><tr><th></th>{names.map((n) => <th key={n}>{n}</th>)}</tr></thead>
        <tbody>
          {r.type === 'win' && <tr><th>Winning hand</th>{r.chart.map((x, p) => <td key={p}>{cell(x)}</td>)}</tr>}
          <tr><th>Side points</th>{r.side.map((s, p) => <td key={p}>{s.total}</td>)}</tr>
          <tr><th>Side points settled</th>{r.sidePay.map((x, p) => <td key={p}>{cell(x)}</td>)}</tr>
          <tr className="total"><th>This round</th>{r.total.map((x, p) => <td key={p}>{rmShort(x)}</td>)}</tr>
        </tbody>
      </table>
      <p className="note">Side points: 1 for every general, and 2 (outside) or 4 (inside) for four the same. Every two players settle the difference at RM0.20 a point.</p>
      <Leftover game={game} />
      <div className="actions">
        <button type="button" className="btn" onClick={onReview}>Review my play</button>
        <button type="button" className="btn primary cta" onClick={onNext}>Next round</button>
      </div>
    </div>
  );
}

export function ChessRulesPanel() {
  return (
    <details className="legend">
      <summary>Points and rules</summary>
      <table>
        <thead><tr><th>Set</th><th>Outside</th><th>Inside</th></tr></thead>
        <tbody>
          <tr><td>Pair, same colour</td><td>0</td><td>0</td></tr>
          <tr><td>Three the same</td><td>1</td><td>3</td></tr>
          <tr><td>Four the same</td><td>6</td><td>8</td></tr>
          <tr><td>One piece in 3 colours</td><td>1</td><td>1</td></tr>
          <tr><td>One piece in 4 colours</td><td>4</td><td>4</td></tr>
          <tr><td>Line: 將士象 or 車馬包 in one colour</td><td>1</td><td>1</td></tr>
          <tr><td>General 將, single</td><td>–</td><td>1</td></tr>
          <tr><td>Generals, three the same</td><td>–</td><td>5</td></tr>
          <tr><td>Generals, four the same or all four colours</td><td>–</td><td>10</td></tr>
        </tbody>
      </table>
      <p>Put all 22 tiles into sets, pairs or generals worth at least 22 points. Chow only from the player before you. Generals can&apos;t be thrown, and a kong draws no extra tile. The round ends when 5 tiles are left.</p>
      <p>Bonuses once you have 22: winning on your own draw 自摸 +2, pong pong hu +6, kang kang hu (all inside) +12, only three colours in the whole hand +12, no generals at all +6.</p>
      <p>After a win the last tile is turned over. Each of the winner&apos;s sets of that piece pays extra: one piece in 4 colours +4, four the same +6, inside or outside. Generals count too.</p>
    </details>
  );
}
