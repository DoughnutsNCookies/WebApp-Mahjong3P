'use client';

// Finished chess rounds, each with its review (which also replays it move by move).

import { useState } from 'react';
import { rmShort } from '../format';
import { ChessSaved, deleteChessLog, loadChessLogs } from '../storage';
import { ChessReview } from './ChessReview';

export function ChessHistory({ names }: { names: string[] }) {
  const [logs, setLogs] = useState<ChessSaved[]>(loadChessLogs);
  const [open, setOpen] = useState<ChessSaved | null>(null);
  if (open) return <ChessReview round={open} names={open.names ?? names} onClose={() => setOpen(null)} />;
  return (
    <div className="hands">
      <div className="panel-head"><h2>Chess Mahjong rounds</h2></div>
      {!logs.length ? <p className="muted">Finished rounds appear here, so you can review them.</p> : (
        <ul className="log-list">
          {logs.map((l) => (
            <li key={l.id}>
              <div>
                <strong>{l.summary.winner === undefined ? 'Nobody won' : `${(l.names ?? names)[l.summary.winner]} won, ${l.summary.points} points`}</strong>
                <span className={`money ${l.summary.myTotal < 0 ? 'neg' : ''}`}>{rmShort(l.summary.myTotal)}</span>
              </div>
              <div className="muted">{new Date(l.date).toLocaleString()}</div>
              <div className="actions">
                <button type="button" className="btn small" onClick={() => setOpen(l)}>Review</button>
                <button type="button" className="btn small quiet" onClick={() => { if (confirm('Delete this round?')) { deleteChessLog(l.id); setLogs(loadChessLogs()); } }}>Delete</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
