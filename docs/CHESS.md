# The Sabah chess game (象棋麻将, Four Colour tiles)

The second game on mahjong.schuahsolutions.com. Rules from Sean and the family's points sheet (2026-12-24).
Code: `src/chess/` (rules, bots), `src/ui/chess/` (screens). Tests: `tests/chess.test.ts`, and in a browser
`node scripts/chess-check.mjs` after a build. Simulator: `npx tsx scripts/chess-sim.ts`.
Online rooms work as in the main game (docs/MULTIPLAYER.md); `src/chess/seat.ts` is what each player is sent.

**Tiles:** 7 pieces (general, advisor, elephant, car, horse, cannon, soldier) x 4 colours x 4 copies = 112. With a
normal mahjong set: the winds are the generals; 1-4 and 6-9 of each suit are the other six pieces.

**Play:** 3 players hold 21 tiles and win on the 22nd. Chow only from the player before you, pong and kong from
anyone, then throw a tile. No replacement tile after a kong. Generals can't be thrown. The dealer stays after winning; when
someone else wins, the next player deals. (Assumed: the dealer also stays when nobody wins.)
With 5 tiles left nobody draws any more: the last throw can still be won on, then the round ends without a winner.

**Winning:** every tile is in a set, a pair or is a general, and the sets reach 22 points before any bonus.

| Set | Outside | Inside |
|---|---|---|
| Pair, same colour | 0 | 0 |
| Three the same | 1 | 3 |
| Four the same | 6 | 8 |
| One piece in 3 / 4 colours | 1 / 4 | 1 / 4 |
| 將士象 or 車馬包 in one colour | 1 | 1 |
| Generals: single / three the same / four the same or four colours | 1 / 5 / 10 | 1 / 5 / 10 |

A set finished by someone's discard is outside, also when it wins. Every set's points are odd exactly when its
tile count is, so a 22-tile hand always scores even.

**Bonuses** (added after reaching 22, and they add up): winning on your own draw 自摸 +2, pong pong hu +6, kang kang hu +12 (instead of the +6), only
three colours in the whole hand, generals included, +12, no generals at all (not even in a line) +6.

**Last tile:** after a win the winner turns over the last tile. Each of their sets of that same piece (any colour) adds
points: one piece in four colours +4, four the same +6, inside or outside. Two such sets pay twice. Like the bonuses, it
can't help to reach 22.

**Payment:** each loser pays the winner the chart amount, whoever threw the tile: 22 = 1.00, 24 = 1.40, 26 = 1.60,
28 = 1.80, 30 = 2.00, 32 = 3.00, 34 = 4.00, 36 = 5.00, 38 = 6.00, 40 and up = 10.00. Then every pair of players,
the winner included, settles the difference in side points at 20 sen, also when nobody wins: each general 1,
four the same 2 outside or 4 inside.

Example: 22 points, side points 3 (winner), 6 and 1: +1.80, +0.60, -2.40.

## Assumptions, not confirmed

- Kang kang hu is 坎坎胡: every three and four the same is inside.
- A pong or kang hu may include pairs and single generals, and needs at least four sets of three or four the same.
- Mixed-colour sets are claimed like chows: only from the player before you.
- An added kong can't be robbed.
- Four generals of one colour earn the usual +6 for the last tile (Sean confirmed +4 for the four colours). The last tile isn't a side point.
- A colour can't be added later to a shown set of three colours.
- With only generals left in hand, one may be thrown (nobody can take it).

## Review

`src/chess/review.ts` plays your best few choices to the end, up to 1,600 times each, and compares the average money. A
difference only counts once luck can't explain it (2.5 standard errors); otherwise the move counts as best. The hidden
tiles are dealt again at random each time (tested: the verdict doesn't depend on the real hidden hands), and all three
seats then play as the normal bot (the AI only picks which moves are compared: it is too slow to play thousands of rounds). A move counts as a mistake from RM0.35 lost on average, a big one from RM0.90. It runs in
background workers (`src/ui/chess/useReview.ts`).

Following its picks (a quicker version, 2026-12-24, 2,800 duplicate rounds) made RM0.25 a round more than the Normal bot,
+/- RM0.15. Saved rounds keep the rules they were played under, so they still replay after a rule changes.

## The players (2026-12-25/26)

**The bots** (`src/chess/bots.ts`) are rules with a few numbers for style, tuned by playing (`scripts/chess-tune.ts`). The
tuned "normal" bot makes RM0.53 a round more than the first one: it never calls for a single point.

**The AI** (`src/chess/ai.ts`, weights in `public/ai/chess1-*.bin`) plays every seat not set to Easy, gives the hints and
picks the moves the review compares. How it was made:

1. Self-play from nothing (`training/train.py --game chess`, run chess1) stalled at RM0.20 a round below the tuned bot.
2. It then copied the tuned bot (`training/imitate.py`, 7 minutes: level with it) and went on with self-play (run chess2,
   1,084 updates): +0.13.
3. Lessons: 571,000 positions from its own games, each of its best six moves played out 48 times
   (`scripts/chess-teach.ts`, `training/improve.py`): **+0.156 +/- 0.014** over 120,000 rounds (chess3).
4. A second batch from the stronger version, 638,000 positions, learned together with the first: **+0.172 +/- 0.012** over
   180,000 rounds (chess4, the one in the game). Each batch adds less (+0.025, then +0.013), so it stopped there.

A bot that plays every choice out hundreds of times before moving makes about +0.20 +/- 0.12 on the same scale, so little is
left. Against two of the first bots the AI makes +0.73 +/- 0.03 and wins 40.5% of rounds.

**How it plays** (`scripts/chess-habits.ts`): kongs almost always (98%); one piece in four colours only a quarter of the time
it's offered; 1-point pongs 10%, 1-point chows never; never turns down a win. 41% of its winning points are generals and
32% one piece in four colours.
