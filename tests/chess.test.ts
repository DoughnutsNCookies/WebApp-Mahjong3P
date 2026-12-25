import { describe, expect, it } from 'vitest';
import {
  Action, applyAction, applyActionInPlace, botAction, chartPayout, chartSen, ChessState, counts, fullSet, isGeneral, Kind, KINDS, legalActions,
  makeSplitter, IMPOSSIBLE, Meld, newRound, parse, replay, scoreWin, sidePayout, sidePoints, waitingFor,
} from '../src/chess';
import { makeRng } from '../src/engine';

const meld = (type: Meld['type'], tiles: string): Meld => ({ type, tiles: parse(tiles), claimed: parse(tiles)[0], from: 1 });
const [Cr, Sr] = parse('Cr Sr');

/** Puts tiles in a player's hand in the middle of a round, for one situation at a time. */
function table(hands: string[], turn = 0): ChessState {
  const s = newRound(1, 0);
  s.players.forEach((p, i) => { p.hand = parse(hands[i]).sort((a, b) => a - b); });
  s.turn = turn;
  return s;
}

describe('chess tiles', () => {
  it('has 112 tiles, 4 of each of 28 kinds', () => {
    expect(fullSet()).toHaveLength(112);
    expect(counts(fullSet()).every((n) => n === 4)).toBe(true);
  });

  it('deals 21 each and 22 to the dealer, leaving 48 to draw', () => {
    const s = newRound(7, 2);
    expect(s.players.map((p) => p.hand.length)).toEqual([21, 21, 22]);
    expect(s.wall.length - s.head).toBe(48);
  });
});

describe('chess scoring', () => {
  const score = (hand: string, melds: Meld[] = [], discard?: Kind) => scoreWin({ hand: parse(hand), melds, discard });

  it('scores inside and outside sets', () => {
    // Inside: four cars 8, four horses 8, three cannons 3, three soldiers 3; then three generals 5 and 5 singles... 22 tiles.
    const s = score('Cr Cr Cr Cr Hy Hy Hy Hy Pg Pg Pg Sw Sw Sw Gr Gr Gr Gy Ar Ar Er Er')!;
    expect(s.base).toBe(8 + 8 + 3 + 3 + 5 + 1);
    // The same with the cars and cannons shown: 6 and 1.
    const t = score('Hy Hy Hy Hy Sw Sw Sw Gr Gr Gr Gy Ar Ar Er Er', [meld('four', 'Cr Cr Cr Cr'), meld('three', 'Pg Pg Pg')])!;
    expect(t.base).toBe(6 + 8 + 1 + 3 + 5 + 1);
  });

  it('needs 22 points before any bonus', () => {
    // Pong hu shape worth 1+1+1+1+3+3 = 10 and two pairs: +6 doesn't make it a win.
    const melds = [meld('three', 'Cr Cr Cr'), meld('three', 'Hy Hy Hy'), meld('three', 'Pg Pg Pg'), meld('three', 'Sw Sw Sw')];
    expect(score('Ar Ar Ar Ey Ey Ey Cg Cg Hw Hw', melds)).toBeNull();
  });

  it('is null for a hand with a tile left over', () => {
    expect(score('Cr Cr Cr Cr Hy Hy Hy Hy Pg Pg Pg Pg Sw Sw Sw Sw Ar Ar Er Er Sy Hr')).toBeNull();
  });

  it('a three completed by a discard is outside, one drawn is inside', () => {
    const rest = 'Hy Hy Hy Hy Pg Pg Pg Pg Sw Sw Sw Ar Ar Ar Er Er Er Er';
    expect(score(`Cr Cr Cr Gr ${rest}`)!.base - score(`Cr Cr Gr ${rest}`, [], Cr)!.base).toBe(2);
  });

  it('counts the fourth tile onto a shown three as four the same outside, in hand or won on', () => {
    const melds = [meld('three', 'Cr Cr Cr')];
    const rest = 'Hy Hy Hy Hy Pg Pg Pg Pg Sw Sw Sw Sw Ar Ar Er Er Gr Gy';
    expect(score(`Cr ${rest}`, melds)!.base).toBe(6 + 24 + 2);
    expect(score(rest, melds, Cr)!.base).toBe(6 + 24 + 2);
  });

  it('generals: three different colours are three singles; four colours are 10; in a line, 1 for the line', () => {
    const rest = 'Hy Hy Hy Hy Pg Pg Pg Pg Sw Sw Sw Sw';
    expect(score(`${rest} Gr Gy Gg Ar Ar Er Er Cg Cg Cg`)!.base).toBe(24 + 3 + 3);
    expect(score(`${rest} Gr Gy Gg Gw Ar Ar Er Er Cg Cg`)!.base).toBe(24 + 10);
    expect(score(`${rest} Gr Ar Er Ay Ay Ey Ey Cg Cg Cg`)!.base).toBe(24 + 1 + 3);
  });

  it('adds kang hu +12, pong hu +6 and three colours +12, and they add up', () => {
    const inside = 'Cr Cr Cr Cr Hy Hy Hy Hy Pg Pg Pg Pg Sg Sg Sg Ar Ar Er Er Gr Gy Gg';
    const kang = score(inside)!;
    expect(kang.bonuses.map((b) => b.points)).toEqual([2, 12, 12]);
    expect(kang.points).toBe(24 + 3 + 3 + 2 + 24);
    const pong = score(inside.replace('Sg Sg Sg ', ''), [meld('three', 'Sg Sg Sg')])!;
    expect(pong.bonuses.map((b) => b.points)).toEqual([2, 6, 12]);
    // A white general spoils the three colours.
    expect(score(inside.replace('Gg', 'Gw'))!.bonuses.map((b) => b.points)).toEqual([2, 12]);
  });

  it('自摸 is +2 on top of 22, never on a discard, and never helps to reach 22', () => {
    // Fours of cars and horses, three cannons, two generals, and pairs: 8 + 8 + 3 + 2 = 21, plus a line worth 1.
    const hand = 'Cr Cr Cr Cr Hy Hy Hy Hy Pg Pg Pg Gr Gy Ag Eg Gg Sw Sw Ar Ar Er';
    const drawn = score(`${hand} Er`)!;
    expect([drawn.base, drawn.points]).toEqual([22, 24]);
    const [Er] = parse('Er');
    const thrown = score(hand, [], Er)!;
    expect([thrown.base, thrown.points]).toEqual([22, 22]);
    // One line fewer is 20 points: the +2 doesn't rescue it.
    expect(score('Cr Cr Cr Cr Hy Hy Hy Hy Pg Pg Pg Gr Ag Ag Eg Eg Sw Sw Ar Ar Er Er')).toBeNull();
  });

  it('no generals at all is +6, once the hand has 22', () => {
    const bare = 'Cr Cr Cr Cr Hy Hy Hy Hy Pg Pg Pg Sg Sg Sg Ar Ar Er Er Sw Sw Aw Aw'; // 8 + 8 + 3 + 3
    const s = score(bare)!;
    expect([s.base, s.points]).toEqual([22, 42]);
    expect(s.bonuses.map((b) => b.label)).toEqual(['Self-drawn 自摸', 'Kang kang hu', 'No generals']);
    // One general, even inside a line that was shown, and it's gone.
    expect(score('Cr Cr Cr Cr Hy Hy Hy Hy Pg Pg Pg Sg Sg Sg Ar Ar Er Er Sw', [meld('line', 'Gw Aw Ew')])).toBeNull();
    expect(score('Cr Cr Cr Cr Hy Hy Hy Hy Pg Pg Pg Pg Sg Sg Sg Ar Ar Er Er', [meld('line', 'Gw Aw Ew')])!.bonuses.map((b) => b.label)).not.toContain('No generals');
  });

  it('the last tile pays extra for full sets of its piece', () => {
    const last = (hand: string, tile: string, melds: Meld[] = [], discard?: Kind) =>
      scoreWin({ hand: parse(hand), melds, discard, lastTile: parse(tile)[0] })!.bonuses.filter((b) => b.label.startsWith('Last tile')).map((b) => b.points);
    const twice = 'Sr Sr Sy Sy Sg Sg Sw Sw Cr Cr Cr Cr Hy Hy Hy Hy Gr Gy Ar Ar Er Er';
    expect(last(twice, 'Sr')).toEqual([4, 4]); // two sets of the soldier in four colours
    expect(last(twice, 'Cg')).toEqual([6]); // four red cars inside; the last car is another colour
    expect(last(twice, 'Pg')).toEqual([]);
    const shown = [meld('four', 'Cr Cr Cr Cr')];
    const rest = twice.replace('Cr Cr Cr Cr ', '');
    expect(last(rest, 'Cg', shown)).toEqual([6]); // the same four outside
    expect(last(rest, 'Cg', [meld('three', 'Cr Cr Cr')], Cr)).toEqual([6]);
    // Sean's hand of 2026-12-25: 22 points; a horse as the last tile makes it 28, an advisor nothing.
    const sean = (tile: string) => scoreWin({
      hand: parse('Py Pw Gy Gy Gy Gg Gg Gw Er Ey Eg Sy Sy'), melds: [meld('four', 'Hy Hy Hy Hy'), meld('four', 'Cy Cy Cy Cy')],
      discard: parse('Pr')[0], lastTile: parse(tile)[0],
    })!.points;
    expect([sean('Hr'), sean('Ay')]).toEqual([28, 22]);
    // Generals count too: the four colours are +4, four of one colour +6.
    const generals = 'Gr Gy Gg Gw Cr Cr Cr Cr Hy Hy Hy Hy Ar Ar Er Er Sr Sr Sy Sy Pg Pg';
    expect(last(generals, 'Gr')).toEqual([4]);
    expect(last(generals.replace('Gr Gy Gg Gw', 'Gr Gr Gr Gr'), 'Gy')).toEqual([6]);
    // Bot 2's hand in Sean's screenshot of 2026-12-25: 24 points, and a red general came up.
    const bot = scoreWin({
      hand: parse('Gr Gy Gg Gw Ar Ay Aw Cr Hr Hr Hy Hg Hw Pr Sr Sy Sg'), melds: [meld('mixed4', 'Er Ey Eg Ew')],
      discard: parse('Ag')[0], lastTile: parse('Gr')[0],
    })!;
    expect([bot.base, bot.points]).toEqual([24, 28]);
  });

  it('the last tile never rescues a hand under 22', () => {
    const hand = parse('Sr Sy Sg Sw Cr Cr Cr Cr Hy Hy Hy Gr Gy Pg Pg Er Er Ar Ar Ag Ag Hw');
    hand[21] = parse('Hy')[0]; // 4 + 8 + 8 + 2 = 22
    expect(scoreWin({ hand, melds: [], lastTile: parse('Sr')[0] })!.points).toBe(22 + 2 + 4);
    const less = parse('Sr Sy Sg Sw Cr Cr Cr Cr Hy Hy Hy Gr Pg Pg Er Er Ar Ar Ag Ag Hw Hw'); // 4 + 8 + 3 + 1
    expect(scoreWin({ hand: less, melds: [], lastTile: parse('Sr')[0] })).toBeNull();
  });

  it('agrees with a brute-force search on thousands of random hands', () => {
    // Every set by the rules, written out separately from the tables in sets.ts.
    const sets: { need: [Kind, number][]; low: Kind; points: number }[] = [];
    const add = (points: number, ...tiles: Kind[]) => {
      const n = counts(tiles);
      sets.push({ points, low: Math.min(...tiles), need: n.flatMap((c, k): [Kind, number][] => (c ? [[k, c]] : [])) });
    };
    for (let k = 0; k < KINDS; k++) {
      const g = k < 4;
      if (g) add(1, k); else add(0, k, k);
      add(g ? 5 : 3, k, k, k);
      add(g ? 10 : 8, k, k, k, k);
      if ((k >> 2) % 3 === 0 && k < 24) add(1, k, k + 4, k + 8);
    }
    for (let k = 0; k < KINDS; k += 4) {
      add(k ? 4 : 10, k, k + 1, k + 2, k + 3);
      for (let skip = 0; skip < 4; skip++) add(k ? 1 : 3, ...[0, 1, 2, 3].filter((c) => c !== skip).map((c) => k + c));
    }
    const brute = (n: number[]): number => {
      const i = n.findIndex((x) => x > 0);
      if (i < 0) return 0;
      let best = -1;
      for (const s of sets) {
        if (s.low !== i || s.need.some(([k, c]) => n[k] < c)) continue;
        s.need.forEach(([k, c]) => { n[k] -= c; });
        const r = brute(n);
        if (r >= 0) best = Math.max(best, r + s.points);
        s.need.forEach(([k, c]) => { n[k] += c; });
      }
      return best;
    };
    const fast = makeSplitter({ loose: IMPOSSIBLE, point: 1 });
    const rng = makeRng(99);
    let complete = 0;
    for (let i = 0; i < 3000; i++) {
      const n = new Array<number>(KINDS).fill(0);
      for (let j = 0; j < 5; j++) {
        const s = sets[Math.floor(rng() * sets.length)];
        if (s.need.every(([k, c]) => n[k] + c <= 4)) s.need.forEach(([k, c]) => { n[k] += c; });
      }
      if (i % 3 === 0) { const k = Math.floor(rng() * KINDS); if (n[k] < 4) n[k]++; }
      const b = brute(n);
      expect(Math.max(-1, fast.value(n))).toBe(b);
      if (b < 0) continue;
      complete++;
      expect(fast.split(n).sets.flatMap((s) => s.tiles).sort((x, y) => x - y)).toEqual(n.flatMap((c, k) => new Array(c).fill(k)));
    }
    expect(complete).toBeGreaterThan(1500);
  });
});

describe('chess money', () => {
  it('pays by the chart, staying at the top above 40', () => {
    expect([20, 22, 24, 30, 32, 38, 40, 54].map((p) => chartSen(p))).toEqual([0, 100, 140, 200, 300, 600, 1000, 1000]);
  });

  it("settles Sean's example: 22 points, side points 3, 6 and 1", () => {
    const total = (side: number[]) => chartPayout(0, 22).map((x, p) => x + sidePayout(side)[p]);
    expect(total([3, 6, 1])).toEqual([180, 60, -240]);
    // With 9 side points, loser A gets 20 sen from the winner.
    expect(chartSen(22) + (3 - 9) * 20).toBe(-20);
  });

  it('side points: generals 1 each however used, fours 2 outside and 4 inside, nothing else', () => {
    expect(sidePoints(parse('Gr Gr Gr Gy Cr Cr Cr Hr Hr Hr Hr'), [meld('four', 'Pg Pg Pg Pg'), meld('line', 'Gw Aw Ew')]).total).toBe(5 + 4 + 2);
    expect(sidePoints(parse('Cr'), [meld('three', 'Cr Cr Cr')]).total).toBe(2);
    expect(sidePoints(parse('Cr Cr Cr'), [], Cr).total).toBe(2);
  });
});

describe('chess round', () => {
  const filler = 'Ar Ay Er Ey Cg Cy Hr Hw Pw Pr Sg Sy Aw Eg Cw Hg Py Ag';

  it("generals can't be thrown, unless nothing else is left", () => {
    const s = newRound(3, 0);
    expect(legalActions(s, 0).some((a) => a.type === 'discard' && isGeneral(a.tile))).toBe(false);
    s.players[0].hand = parse('Gr Gy');
    expect(legalActions(s, 0).filter((a) => a.type === 'discard')).toHaveLength(2);
  });

  it('chow only from the player before you; pong from anyone; no replacement after a kong', () => {
    const s = table([`${filler} Cr Cg Cy Sw`, `${filler} Hr Pr Sw`, `${filler} Cr Cr Cr`]);
    const t = applyAction(s, { type: 'discard', player: 0, tile: Cr });
    expect(t.pending!.options[1].some((a) => a.type === 'chow')).toBe(true);
    expect(t.pending!.options[2].some((a) => a.type === 'chow')).toBe(false);
    expect(t.pending!.options[2].some((a) => a.type === 'pong')).toBe(true);
    const wall = t.head;
    // Player 1's chow waits for player 2, whose kong beats it.
    const chow = t.pending!.options[1].find((a) => a.type === 'chow')!;
    const u = applyAction(applyAction(t, chow), { type: 'claimKong', player: 2 });
    expect(u.players[2].melds[0]).toMatchObject({ type: 'four', from: 0 });
    expect(u.players[2].hand).toHaveLength(18);
    expect(u.head).toBe(wall);
    expect([u.phase, u.turn, u.turnDrew]).toEqual(['turn', 2, false]);
  });

  it('when both others can win on a discard, the next player in turn wins', () => {
    const ready = 'Hy Hy Hy Hy Pg Pg Pg Pg Aw Aw Aw Aw Er Er Gr Gy Ey Ey Sr';
    const s = table([`${filler} Sr Cr Cg Sw`, `${ready} Gg Gw`, `${ready} Gg Gw`]);
    const t = applyAction(s, { type: 'discard', player: 0, tile: Sr });
    const u = applyAction(applyAction(t, { type: 'win', player: 2 }), { type: 'win', player: 1 });
    expect(u.result).toMatchObject({ type: 'win', winner: 1, from: 0, nextDealer: 1 });
    expect(u.players[1].hand).toHaveLength(22);
  });

  it('stops with 5 tiles left: the last throw can only be won on, then nobody wins', () => {
    const at = (left: number) => {
      const s = table([`${filler} Cr Cg Cy Sw`, `${filler} Hr Pr Sw`, `${filler} Cr Cr Cr`]);
      s.head = s.wall.length - left;
      return applyAction(s, { type: 'discard', player: 0, tile: Cr });
    };
    expect(at(6).phase).toBe('claim'); // one more tile can be drawn, so a pong is still on
    const end = at(5);
    expect(end.result).toMatchObject({ type: 'draw', chart: [0, 0, 0], nextDealer: 0 }); // nobody won: the dealer stays
    expect(end.wall.length - end.head).toBe(5);
    // A winning throw still counts.
    const s = table([`${filler} Sr Cr Cg Sw`, 'Hy Hy Hy Hy Pg Pg Pg Pg Aw Aw Aw Aw Er Er Gr Gy Ey Ey Sr Gg Gw', `${filler} Hr Pr Sw`]);
    s.head = s.wall.length - 5;
    expect(applyAction(s, { type: 'discard', player: 0, tile: Sr }).pending!.options[1].map((a) => a.type)).toEqual(['win', 'pass']);
  });

  it('plays whole rounds: tiles and money balance, points are even, and the log replays to the same end', () => {
    const rng = makeRng(5);
    let wins = 0;
    for (let i = 0; i < 150; i++) {
      const s = newRound(i, i % 3);
      while (s.phase !== 'ended') {
        const p = waitingFor(s)[0];
        const legal = legalActions(s, p);
        // Mostly bot moves, with random legal ones mixed in to reach odd corners.
        const a: Action = rng() < 0.1 ? legal[Math.floor(rng() * legal.length)] : botAction(s, p, 'normal');
        applyActionInPlace(s, a);
        const all = [...s.players.flatMap((x) => [...x.hand, ...x.melds.flatMap((m) => m.tiles), ...x.discards]), ...s.wall.slice(s.head)];
        expect(counts(all).every((n) => n === 4)).toBe(true);
      }
      const r = s.result!;
      expect(s.wall.length - s.head).toBeGreaterThanOrEqual(5);
      expect(r.total.reduce((x, y) => x + y, 0)).toBe(0);
      expect(r.nextDealer).toBe(r.winner === undefined || r.winner === i % 3 ? i % 3 : (i + 1) % 3);
      if (r.type === 'win') {
        wins++;
        expect(r.lastTile).toBe(s.wall[s.wall.length - 1]);
        expect(r.score!.points % 2).toBe(0);
        expect(r.score!.base).toBeGreaterThanOrEqual(22);
        expect(r.score!.sets.flatMap((x) => x.tiles)).toHaveLength(22);
      }
      expect(replay(i, i % 3, s.actions).result).toEqual(r);
    }
    expect(wins).toBeGreaterThan(60);
  });
});
