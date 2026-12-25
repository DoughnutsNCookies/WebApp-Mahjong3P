'use client';

import { useState } from 'react';
import { JOKER } from '../engine';
import { ChessGame } from './chess/ChessGame';
import { ChessHistory } from './chess/ChessHistory';
import { ChessReview } from './chess/ChessReview';
import { ChessTile, TileStyle } from './chess/ChessTile';
import { useChess } from './chess/useChess';
import { Game } from './Game';
import { Hands } from './Hands';
import { levelName } from './format';
import { Money } from './Money';
import { Menu } from './Menu';
import { Online, roomFromLink } from './online/Online';
import { Review } from './Review';
import { SettingsPanel } from './SettingsPanel';
import { useLook } from './look';
import { Tile } from './Tile';
import { useMatch } from './useMatch';

const CHESS_NAMES = ['You', 'Bot 1', 'Bot 2'];

type Tab = 'home' | 'play' | 'hands' | 'settings' | 'online';
const TABS: [Tab, string][] = [['play', 'Quick play'], ['hands', 'History'], ['settings', 'Settings']];

// Opening the app shows the menu; a refresh keeps you where you were (kept for this browser tab only).
const TAB_KEY = 'mj3p.tab';
const initialTab = (): Tab => {
  try {
    if (roomFromLink()) return 'online'; // opened from a friend's room link
    const t = sessionStorage.getItem(TAB_KEY);
    return t === 'play' || t === 'hands' || t === 'settings' || t === 'online' ? t : 'home';
  } catch {
    return 'home';
  }
};

export function App() {
  const [tab, setTabState] = useState<Tab>(initialTab);
  const m = useMatch(tab === 'play');
  useLook(m.settings);
  const setTab = (t: Tab) => {
    setTabState(t);
    try { sessionStorage.setItem(TAB_KEY, t); } catch { /* private browsing: fine */ }
  };
  const chess = m.settings.game === 'chess';
  const c = useChess(m.settings, chess && tab === 'play');
  const current = chess ? c : m;
  const [reviewing, setReviewing] = useState(false);
  const levels = m.settings.levels.map(levelName);
  const names = ['You', `Bot 1 · ${levels[0]}`, `Bot 2 · ${levels[1]}`];

  return (
    <div className="app">
      <nav className="topbar" aria-label="Main">
        <span className="lanterns" aria-hidden="true"><span className="lantern">福</span><span className="lantern">發</span></span>
        <h1>
          <button type="button" className="home" aria-label="Main menu" aria-current={tab === 'home' ? 'page' : undefined} onClick={() => setTab('home')}>
            <span className="home-mark" aria-hidden="true">{chess ? <ChessTile kind={0} /> : <Tile kind={JOKER} />}</span>
            <span className="home-title">{chess ? 'Chess Mahjong' : '3P Mahjong'}</span>
          </button>
        </h1>
        {TABS.map(([t, text]) => (
          <button key={t} type="button" className={`tab${tab === t ? ' on' : ''}`} aria-current={tab === t ? 'page' : undefined} onClick={() => setTab(t)}>
            {text}
          </button>
        ))}
        <Money key={m.settings.game} value={current.liveTally[0]} title="Your running tally" />
      </nav>

      <main>
        {tab === 'home' && (
          <Menu
            kind={m.settings.game} onKind={(game) => { setReviewing(false); m.setSettings({ ...m.settings, game }); }}
            inRound={!!current.game && current.game.phase !== 'ended' && current.game.actions.length > 0}
            rounds={current.match.rounds} tally={current.match.tally[0]}
            onPlay={() => setTab('play')} onFriends={() => setTab('online')} onHistory={() => setTab('hands')} onSettings={() => setTab('settings')}
          />
        )}
        {tab === 'play' && chess && (
          <TileStyle value={m.settings.chessTiles}>
            {reviewing && c.game.phase === 'ended'
              ? <ChessReview round={c.game} names={CHESS_NAMES} onClose={() => setReviewing(false)} />
              : (
                <ChessGame
                  model={c.model} game={c.game} names={CHESS_NAMES} tally={c.liveTally} settings={m.settings} onAct={c.act} onNext={c.nextRound}
                  onReview={() => setReviewing(true)}
                />
              )}
          </TileStyle>
        )}
        {tab === 'play' && !chess && !m.game && <p className="muted">Shuffling…</p>}
        {tab === 'play' && !chess && m.game && !reviewing && (
          <Game
            game={m.game} names={names} levels={levels} tally={m.liveTally} settings={m.settings}
            onAct={m.act}
            onNext={m.nextRound}
            onReview={() => setReviewing(true)}
          />
        )}
        {tab === 'play' && !chess && m.game && reviewing && (
          <Review
            seed={m.game.seed} dealer={m.game.dealer} actions={m.game.actions} unitSen={m.game.rules.unitSen} names={names}
            onClose={() => setReviewing(false)}
          />
        )}
        {tab === 'online' && <Online settings={m.settings} onSettings={m.setSettings} onClose={() => setTab('home')} />}
        {tab === 'hands' && (chess ? <TileStyle value={m.settings.chessTiles}><ChessHistory names={CHESS_NAMES} /></TileStyle> : <Hands />)}
        {tab === 'settings' && (
          <SettingsPanel
            settings={m.settings} onChange={m.setSettings}
            tally={m.match.tally} rounds={m.match.rounds} onResetTally={m.resetTally}
            chessTally={c.match.tally} chessRounds={c.match.rounds} onResetChessTally={c.resetTally}
            aiStatus={m.aiStatus} aiError={m.aiError}
          />
        )}
      </main>

      <footer className="foot muted">
        {chess ? 'House rules: Sabah chess mahjong, 112 tiles, 22-point minimum, side points RM0.20 each.'
          : `House rules: dots only, jokers (fei), 5-fan minimum, 10-fan cap. Stake RM${(m.settings.unitSen / 100).toFixed(2)} per fan.`}
      </footer>
    </div>
  );
}
