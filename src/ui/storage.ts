// Everything is kept in the browser's localStorage: settings, the running tally, the round in progress
// (as seed + actions, so it resumes exactly after a refresh) and the saved hand logs.

import type { BotLevel } from '../bots';
import type { Action as ChessAction, ChessRules } from '../chess';
import type { Action } from '../engine';

export type Speed = 'slow' | 'normal' | 'fast';
export type Theme = 'ink' | 'macau';
export type Night = 'off' | 'on' | 'auto';
export type Effects = 'full' | 'calm';
export type Music = 'off' | 'chill' | 'teahouse' | 'upbeat';

/** Which game Quick play opens: the 3-player dots game, or the Sabah chess game. */
export type GameKind = 'dots' | 'chess';
/** The chess game's tiles: chess pieces, or the normal mahjong tiles standing in for them. */
export type ChessTiles = 'chess' | 'mahjong';

/** Who sits in a bot seat: a rule-based bot, or the trained AI (src/ai/web.ts). */
export type Opponent = BotLevel | 'ai';

export interface Settings {
  /** Stake per fan in sen (RM0.20 = 20). */
  unitSen: number;
  /** Levels of the two bots (players 1 and 2). */
  levels: [Opponent, Opponent];
  speed: Speed;
  /** Table style, night mode (auto follows the phone), big effects, and sound (off until turned on). */
  /** Your name at online tables. */
  name: string;
  theme: Theme;
  night: Night;
  effects: Effects;
  sound: boolean;
  music: Music;
  game: GameKind;
  chessTiles: ChessTiles;
}

export const DEFAULT_SETTINGS: Settings = {
  unitSen: 20, levels: ['normal', 'normal'], speed: 'normal', name: '', theme: 'ink', night: 'auto', effects: 'full', sound: false, music: 'off',
  game: 'dots', chessTiles: 'chess',
};

export interface MatchState {
  /** Net sen per player since the tally was last reset. Player 0 is you. */
  tally: number[];
  rounds: number;
  dealer: number;
  /** The round whose result is already in the tally (so live money isn't counted twice). */
  lastSeed?: number;
}

export const NEW_MATCH: MatchState = { tally: [0, 0, 0], rounds: 0, dealer: 0 };

export interface CurrentRound {
  seed: number;
  dealer: number;
  unitSen: number;
  actions: Action[];
}

export interface SavedRound {
  id: string;
  date: string;
  seed: number;
  dealer: number;
  unitSen: number;
  levels: [Opponent, Opponent];
  /** Online rounds: everyone's name as seen from your seat (you first). */
  names?: string[];
  actions: Action[];
  /** Short summary for the list. */
  summary: { type: 'win' | 'draw'; winner?: number; fan?: number; myTotal: number };
}

const KEYS = { settings: 'mj3p.v1.settings', match: 'mj3p.v1.match', current: 'mj3p.v1.current', logs: 'mj3p.v1.logs', chessMatch: 'mj3p.v1.chess.match', chessCurrent: 'mj3p.v1.chess.current', chessLogs: 'mj3p.v1.chess.logs' };
const MAX_LOGS = 300;

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked (private browsing): the game still works, it just won't be saved.
  }
}

export function loadSettings(): Settings {
  const s = { ...DEFAULT_SETTINGS, ...read<Partial<Settings>>(KEYS.settings, {}) };
  // Levels no longer offered (advanced, hard) play as normal.
  s.levels = s.levels.map((l) => (l === 'easy' || l === 'ai' ? l : 'normal')) as Settings['levels'];
  return s;
}
export const saveSettings = (s: Settings) => write(KEYS.settings, s);
export const loadMatch = () => read<MatchState>(KEYS.match, NEW_MATCH);
export const saveMatch = (m: MatchState) => write(KEYS.match, m);
export const loadCurrent = () => read<CurrentRound | null>(KEYS.current, null);
export const saveCurrent = (c: CurrentRound | null) => write(KEYS.current, c);
export interface ChessRound { seed: number; dealer: number; actions: ChessAction[] }
export const loadChessMatch = () => ({ ...read<MatchState>(KEYS.chessMatch, NEW_MATCH) });
export const saveChessMatch = (m: MatchState) => write(KEYS.chessMatch, m);
export const loadChessCurrent = () => read<ChessRound | null>(KEYS.chessCurrent, null);
export const saveChessCurrent = (c: ChessRound) => write(KEYS.chessCurrent, c);
/** A finished chess round. It keeps its rules, so it still replays after a rule changes. */
export interface ChessSaved extends ChessRound {
  id: string;
  date: string;
  rules: ChessRules;
  /** Online rounds: everyone's name as seen from your seat. */
  names?: string[];
  summary: { winner?: number; points?: number; myTotal: number };
}
export const loadChessLogs = () => read<ChessSaved[]>(KEYS.chessLogs, []);
export const addChessLog = (r: ChessSaved) => write(KEYS.chessLogs, [r, ...loadChessLogs()].slice(0, MAX_LOGS));
export const deleteChessLog = (id: string) => write(KEYS.chessLogs, loadChessLogs().filter((l) => l.id !== id));
export const loadLogs = () => read<SavedRound[]>(KEYS.logs, []);

export function addLog(r: SavedRound) {
  const logs = loadLogs();
  logs.unshift(r);
  write(KEYS.logs, logs.slice(0, MAX_LOGS));
}

export function deleteLog(id: string) {
  write(KEYS.logs, loadLogs().filter((l) => l.id !== id));
}

/** Downloads every saved hand as one JSON file (for keeping, or for checking bot findings later). */
export function exportLogs() {
  const blob = new Blob([JSON.stringify(loadLogs(), null, 1)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `mahjong-hands-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function randomSeed(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0];
}
