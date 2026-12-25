// Browser check of the chess game (run `npm run build` first): plays a full round on a phone-sized WebKit with
// chess pieces and on a desktop Chromium with mahjong tiles, following the hints, refreshes part-way, and checks
// the result, the tally and that the dots game is untouched. Screenshots go to .ui-check/.
// Usage: node scripts/chess-check.mjs [url]   (no url: serves the local out/ folder)

import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium, devices, webkit } from 'playwright';
import { clickOrMovedOn, launch, movesIn } from './browser.mjs';

const OUT = join(process.cwd(), 'out');
const SHOTS = join(process.cwd(), '.ui-check');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '');
  if (!path || /[/\\]$/.test(path)) path += 'index.html';
  try {
    const body = await readFile(join(OUT, path));
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
});
const target = process.argv[2];
if (!target) await new Promise((r) => server.listen(0, r));
const base = target ?? `http://localhost:${server.address().port}/`;
await mkdir(SHOTS, { recursive: true });

const failures = [];
const KEY = 'mj3p.v1.chess.current';
for (const run of [
  { name: 'phone', browser: webkit, context: devices['iPhone 13'], look: { chessTiles: 'chess', theme: 'ink', night: 'off' } },
  { name: 'small-phone', browser: webkit, context: { ...devices['iPhone SE'] }, look: { chessTiles: 'mahjong', theme: 'macau', night: 'on' } },
  { name: 'desktop', browser: chromium, context: { viewport: { width: 1280, height: 900 } }, look: { chessTiles: 'mahjong', theme: 'ink', night: 'off' } },
]) {
  const browser = await launch(run.browser);
  const page = await (await browser.newContext(run.context)).newPage();
  const fail = (m) => failures.push(`${run.name}: ${m}`);
  const errors = [];
  const aiLoads = [];
  page.on('response', (r) => { if (/\/ai\/chess/.test(r.url())) aiLoads.push(r.status()); });
  page.on('pageerror', (e) => { if (!e.message.includes('/cdn-cgi/')) errors.push(e.message); });
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('/cdn-cgi/')) errors.push(m.text()); });
  const shot = (n) => page.screenshot({ path: join(SHOTS, `chess-${run.name}-${n}.png`), fullPage: true });
  const fits = async (when) => {
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (over > 1) fail(`${when}: page is ${over}px wider than the screen`);
  };

  await page.goto(base);
  await page.evaluate((look) => localStorage.setItem('mj3p.v1.settings', JSON.stringify({ speed: 'fast', effects: 'calm', levels: ['normal', 'ai'], ...look })), run.look);
  // A dots round where a bot holds all four fei: it would win at once if that table played on in the background.
  await page.evaluate(() => {
    localStorage.removeItem('mj3p.v1.match');
    localStorage.setItem('mj3p.v1.current', JSON.stringify({ seed: 35, dealer: 0, unitSen: 20, actions: [] }));
  });
  await page.reload();
  await page.getByRole('group', { name: 'Choose a game' }).getByRole('button', { name: 'Chess Mahjong' }).click();
  await page.getByRole('heading', { name: 'Chess Mahjong' }).waitFor();
  await shot('0-menu');
  await fits('menu');
  await page.locator('.menu-buttons .btn').first().click();
  await page.locator('.chess .hand-row').waitFor();
  const rows = await page.evaluate(() => new Set([...document.querySelectorAll('.chess .hand-row .tile')].map((t) => Math.round(t.getBoundingClientRect().bottom))).size);
  if (rows > (run.name === 'desktop' ? 3 : 4)) fail(`the hand takes ${rows} rows`);
  // Sorted by piece: one kind of piece per group (the drawn tile stands alone), with a clear gap between groups.
  const gap = await page.locator('.hand-row > .hand-set').evaluateAll((gs) => Math.min(...gs.slice(1).map((g, i) => {
    const [a, b] = [gs[i].getBoundingClientRect(), g.getBoundingClientRect()];
    return Math.abs(a.top - b.top) < 2 ? b.left - a.right : 99;
  })));
  if (gap < 8) fail(`only ${gap}px between pieces`);

  let moves = 0;
  let lost = 0; // hints that were gone before they could be read (a bot moved)
  let refreshed = false;
  let mine = false; // the hand is in our own layout
  const result = page.getByRole('dialog', { name: 'Round result' });
  const deadline = Date.now() + 240_000;
  while (Date.now() < deadline && !(await result.isVisible())) {
    const at = await movesIn(page, KEY);
    const hintBtn = page.getByRole('button', { name: 'Hint', exact: true });
    if (!(await hintBtn.isVisible())) { await page.waitForTimeout(100); continue; }
    if (moves === 4) await shot('1-play');
    // Generals stay in the hand: they must not be buttons (unless nothing else is left to throw).
    const tappable = await page.locator('.chess .hand-row button.tile').evaluateAll((ts) => ts.map((t) => t.getAttribute('aria-label')));
    const isGeneral = (n) => /general$|^(East|South|West|North)$/.test(n);
    if (tappable.some(isGeneral) && !tappable.every(isGeneral)) fail('a general can be tapped');
    if (moves === 5) {
      await page.getByRole('button', { name: 'Group into sets' }).click();
      await shot('2-grouped');
      await fits('grouped hand');
      // Drag the last tile into the first group, then on to a new group of its own.
      const groups = () => page.locator('.hand-row > .hand-set').evaluateAll((gs) => gs.map((g) => [...g.querySelectorAll('.tile')].map((t) => t.getAttribute('aria-label'))));
      const drag = async (from, to, name) => {
        await from.evaluate((el) => el.scrollIntoView({ block: 'center' })); // clear of the sticky top bar
        const [f, t] = [await from.boundingBox(), await to()];
        await page.mouse.move(f.x + f.width / 2, f.y + f.height / 2);
        await page.mouse.down();
        await page.mouse.move(f.x + f.width / 2 + 12, f.y + f.height / 2, { steps: 3 });
        const x = f.x + f.width / 2, y = f.y + f.height / 2;
        // The drag has been drawn. If it never starts, say what was really under the pointer.
        await page.locator('.new-group').waitFor({ timeout: 4000 }).catch(async () => {
          throw new Error(`drag didn't start: ${JSON.stringify(await page.evaluate(([px, py]) => {
            const at = document.elementFromPoint(px, py);
            const slot = document.querySelector('[data-at="0-0"]')?.getBoundingClientRect();
            return { under: at?.className, text: at?.textContent?.slice(0, 20), pointer: [px, py], firstTile: slot && [slot.left, slot.top], scroll: scrollY, screen: [innerWidth, innerHeight], ended: !!document.querySelector('.result'), caption: document.querySelector('.caption')?.textContent };
          }, [x, y]))}`);
        });
        const end = await to() ?? t;
        await page.mouse.move(end.x + 3, end.y + end.height / 2, { steps: 8 });
        if (name) await shot(name);
        await page.mouse.up();
      };
      const before = await groups();
      const tiles = before.flat().length;
      const last = before.at(-1).at(-1);
      await page.locator('.hand-row').scrollIntoViewIfNeeded();
      await drag(page.locator('.hand-row [data-at]').last(), () => page.locator('.hand-row [data-at="0-0"]').boundingBox(), '2b-dragging');
      const moved = await groups();
      if (moved[0][0] !== last || moved.flat().length !== tiles) fail(`dragging into a group went wrong: ${JSON.stringify(moved.slice(0, 2))}`);
      await drag(page.locator('.hand-row [data-at="0-0"]'), async () => (await page.locator('.new-group').count()) ? page.locator('.new-group').boundingBox() : null);
      const split = await groups();
      if (split.at(-1).join() !== last || split.flat().length !== tiles) fail(`dragging to a new group went wrong: ${JSON.stringify(split.slice(-2))}`);
      if (await page.locator('.hand-row .tile.selected').count()) fail('a drag also picked the tile');
      // A flick: press, move and let go all at once must not leave a tile hanging in the air.
      await page.locator('.hand-row [data-at]').first().evaluate((el) => {
        const { left, top } = el.getBoundingClientRect();
        const send = (type, x) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, clientX: x, clientY: top + 5 }));
        Element.prototype.setPointerCapture = function () {}; // these made-up pointers can't be captured
        send('pointerdown', left + 5); send('pointermove', left + 40); send('pointerup', left + 40);
      });
      await page.waitForTimeout(50);
      if (await page.locator('.drag-ghost').count()) fail('a flick left a tile in mid-drag');
      await fits('rearranged hand');
      // Your own layout from the sorted hand: later draws must join their piece, not pile up as single tiles.
      await page.getByRole('button', { name: 'Sort by piece' }).click();
      const second = page.locator('.hand-row > .hand-set').first().locator('[data-at]');
      if (await second.count() > 1) await drag(second.last(), () => second.first().boundingBox());
      else await drag(second.first(), async () => (await page.locator('.new-group').count()) ? page.locator('.new-group').boundingBox() : null);
      mine = true;
    }
    if (mine && moves > 6) {
      const sets = await page.locator('.hand-row > .hand-set:not(.drawn)').evaluateAll((gs) => gs.map((g) => [...g.querySelectorAll('.tile')].map((x) => x.className.match(/piece-/) ? x.textContent : null)));
      const singles = sets.filter((s) => s.length === 1 && s[0]).map((s) => s[0]);
      if (singles.some((s) => sets.filter((g) => g.length && g.every((x) => x === s)).length > 1)) fail(`a new tile didn't join its group: ${sets.map((s) => s.join('')).join(' ')}`);
    }
    if (!(await clickOrMovedOn(page, hintBtn, KEY, at))) continue;
    // Every call shows the set it would make.
    for (const [text, tiles] of await page.locator('.chess .controls .btn').evaluateAll((bs) => bs.map((b) => [b.textContent.trim(), b.querySelectorAll('.tile').length]))) {
      const want = text.startsWith('Pong') ? [3] : text.startsWith('Kong') ? [4] : text.startsWith('Chow') ? [3, 4] : null;
      if (want && !want.includes(tiles)) fail(`${text} shows ${tiles} tiles`);
      if (want && text.match(/^(Pong|Kong)/)) { await shot(`call-${text.slice(0, 4).toLowerCase()}`); await fits('calls'); }
    }
    const button = page.locator('.btn.hinted');
    const tile = page.locator('.hand-row .tile.mark-best').first();
    if (await button.count()) {
      if (await page.locator('.prompt').isVisible() && !(await button.first().textContent({ timeout: 500 }).catch(() => 'Pass')).includes('Pass')) await shot('3-claim');
      if (!(await clickOrMovedOn(page, button.first(), KEY, at))) continue;
    } else if (await tile.count()) {
      if (!(await clickOrMovedOn(page, tile, KEY, at))) continue;
      if (!(await clickOrMovedOn(page, tile, KEY, at))) continue;
    } else if (await hintBtn.isVisible()) {
      if (++lost > 20) {
        const seen = await page.evaluate(() => [...document.querySelectorAll('.controls .btn')].map((b) => {
          const r = b.getBoundingClientRect();
          return `${b.textContent} [${b.className}] at ${Math.round(r.top)}, on top: ${document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.className}`;
        }));
        await shot('stuck');
        fail(`the hint points at nothing: ${seen.join('; ')}; ${await page.evaluate((k) => localStorage.getItem(k), KEY)}`);
        break;
      }
      continue;
    } else continue;
    moves++;
    if (!refreshed && moves === 12) { // late enough to have drawn a few tiles into our own layout
      refreshed = true;
      mine = false;
      await page.waitForTimeout(100);
      const throws = () => page.evaluate(() => JSON.parse(localStorage.getItem('mj3p.v1.chess.current')).actions.length);
      const before = await throws();
      await page.reload();
      await page.locator('.chess .hand-row').waitFor();
      if ((await throws()) < before) fail('refresh lost the round');
    }
  }
  if (!(await result.isVisible())) fail('the round did not finish');
  else {
    await shot('4-result');
    await fits('result');
    const saved = await page.evaluate(() => ({ chess: JSON.parse(localStorage.getItem('mj3p.v1.chess.match')), dots: localStorage.getItem('mj3p.v1.match'), dotsRound: JSON.parse(localStorage.getItem('mj3p.v1.current')) }));
    if (saved.chess?.rounds !== 1) fail(`${saved.chess?.rounds} rounds counted instead of 1`);
    if (saved.chess?.tally.reduce((a, b) => a + b, 0) !== 0) fail('the tally does not balance');
    if (saved.dots || saved.dotsRound.seed !== 35 || saved.dotsRound.actions.length) fail('the dots game was touched');
    const left = await page.evaluate(() => [document.querySelectorAll('.result .leftover .tile').length, Number(document.querySelector('.status-line .wall').textContent.match(/\d+/)[0])]);
    if (left[0] !== left[1] || left[0] < 5) fail(`${left[0]} leftover tiles shown, ${left[1]} left`);
    // Review the round, then find it again in History.
    const review = async (from) => {
      const start = Date.now();
      await page.getByRole('heading', { name: 'Review' }).waitFor();
      await page.locator('.review .lead').filter({ hasNotText: 'Playing out' }).waitFor({ timeout: 90_000 }).catch(() => fail(`${from}: the review never finished`));
      const marks = await page.locator('.review-track .mark').count();
      if (!marks && !(await page.getByText('no decisions to make').count())) fail(`${from}: no decisions marked`);
      if (marks) {
        await page.locator('.review-track .mark').first().click({ force: true });
        if (!(await page.locator('.review-item').first().isVisible())) fail(`${from}: a marker shows no verdict`);
      }
      await fits(from);
      return `${marks} decisions in ${((Date.now() - start) / 1000).toFixed(1)} s`;
    };
    await page.getByRole('button', { name: 'Review my play' }).click();
    console.log(`  ${run.name} review: ${await review('review')}`);
    await shot('6-review');
    await page.getByRole('slider', { name: 'Move through the hand' }).fill('0');
    await page.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'History' }).click();
    await shot('7-history');
    await page.getByRole('button', { name: 'Review', exact: true }).first().click();
    await review('review from History');
    await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Quick play' }).click();
    await page.getByRole('button', { name: 'Next round' }).click();
    await result.waitFor({ state: 'detached' });
    await page.getByText('Points and rules').click();
    await page.waitForTimeout(300);
    await shot('5-next');
  }
  if (!aiLoads.includes(200)) fail(`the trained AI didn't load (${aiLoads.join() || 'never asked for'})`);
  for (const e of errors) fail(e);
  console.log(`${run.name}: ${moves} moves, ${errors.length} errors`);
  await browser.close();
}
if (!target) server.close();
if (failures.length) { console.log('\nFAILED:\n' + failures.join('\n')); process.exit(1); }
console.log('\nChess checks passed.');
