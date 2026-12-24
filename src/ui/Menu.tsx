'use client';

// The main menu: the game's name and buttons over the mahjong table (MenuScene).

import { useState } from 'react';
import { rmShort } from './format';
import { MenuScene } from './MenuScene';
import { MULTIPLAYER_LIVE } from './online/useRoom';
import type { GameKind } from './storage';

/** iPhones only deliver tilt after the person allows it, from a tap (DeviceOrientationEvent.requestPermission). */
type IOSOrientation = { requestPermission?: () => Promise<'granted' | 'denied'> };
const tiltNeedsPermission = () => matchMedia('(pointer: coarse)').matches &&
  typeof DeviceOrientationEvent !== 'undefined' && typeof (DeviceOrientationEvent as unknown as IOSOrientation).requestPermission === 'function';

export function Menu({ kind, onKind, inRound, rounds, tally, onPlay, onFriends, onHistory, onSettings }: {
  /** Which game the buttons are for. */
  kind: GameKind;
  onKind: (k: GameKind) => void;
  /** A round is under way: the first button continues it. */
  inRound: boolean;
  rounds: number;
  tally: number;
  onPlay: () => void;
  onFriends: () => void;
  onHistory: () => void;
  onSettings: () => void;
}) {
  // iPhone: show "Tilt to look around" until motion access is allowed (Android and others need no prompt).
  const [askTilt, setAskTilt] = useState(() => tiltNeedsPermission() && sessionStorage.getItem('mj3p.tilt') !== 'granted');
  const enableTilt = () => {
    (DeviceOrientationEvent as unknown as IOSOrientation).requestPermission?.()
      .then((r) => { if (r === 'granted') { sessionStorage.setItem('mj3p.tilt', 'granted'); setAskTilt(false); } })
      .catch(() => setAskTilt(false));
  };

  return (
    <div className="menu">
      <MenuScene kind={kind} />

      <div className="menu-front">
        <h2 className="menu-title">{kind === 'chess' ? 'Chess Mahjong' : '3P Mahjong'}</h2>
        <p className="menu-sub">{kind === 'chess' ? 'Sabah chess-piece mahjong · 象棋麻將' : 'Malaysian three-player mahjong · 三人麻將'}</p>
        <div className="game-pick" role="group" aria-label="Choose a game">
          <button type="button" aria-pressed={kind === 'dots'} onClick={() => onKind('dots')}>3P Mahjong</button>
          <button type="button" aria-pressed={kind === 'chess'} onClick={() => onKind('chess')}>Chess Mahjong</button>
        </div>
        <div className="menu-buttons">
          <button type="button" className="btn primary cta wide" onClick={onPlay}>{inRound ? 'Continue round' : 'Quick play'}</button>
          {/* Rooms and saved hands are only for the dots game so far. */}
          {kind === 'dots' && (MULTIPLAYER_LIVE || new URLSearchParams(location.search).has('server')) && (
            <button type="button" className="btn wide" onClick={onFriends}>Play with friends</button>
          )}
          {kind === 'dots' && <button type="button" className="btn" onClick={onHistory}>History</button>}
          <button type="button" className="btn" onClick={onSettings}>Settings</button>
        </div>
        {askTilt && <button type="button" className="btn small quiet tilt-btn" onClick={enableTilt}>Tilt to look around</button>}
        {rounds > 0 && (
          <p className="menu-tally">
            {rounds} round{rounds === 1 ? '' : 's'} played · your tally <span className={`money ${tally < 0 ? 'neg' : ''}`}>{rmShort(tally)}</span>
          </p>
        )}
      </div>
    </div>
  );
}
