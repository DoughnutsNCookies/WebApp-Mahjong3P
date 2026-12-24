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
  page.on('pageerror', (e) => { if (!e.message.includes('/cdn-cgi/')) errors.push(e.message); });
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('/cdn-cgi/')) errors.push(m.text()); });
  const shot = (n) => page.screenshot({ path: join(SHOTS, `chess-${run.name}-${n}.png`), fullPage: true });
  const fits = async (when) => {
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (over > 1) fail(`${when}: page is ${over}px wider than the screen`);
  };

  await page.goto(base);
  await page.evaluate((look) => localStorage.setItem('mj3p.v1.settings', JSON.stringify({ speed: 'fast', effects: 'calm', levels: ['normal', 'ai'], ...look })), run.look);
  await page.reload();
  await page.getByRole('group', { name: 'Choose a game' }).getByRole('button', { name: 'Chess Mahjong' }).click();
  await page.getByRole('heading', { name: 'Chess Mahjong' }).waitFor();
  await shot('0-menu');
  await fits('menu');
  await page.locator('.menu-buttons .btn').first().click();
  await page.locator('.chess .hand-row').waitFor();
  const rows = await page.evaluate(() => new Set([...document.querySelectorAll('.chess .hand-row .tile')].map((t) => Math.round(t.getBoundingClientRect().bottom))).size);
  if (rows > 2) fail(`the hand takes ${rows} rows`);

  let moves = 0;
  let lost = 0; // hints that were gone before they could be read (a bot moved)
  let refreshed = false;
  const result = page.getByRole('dialog', { name: 'Round result' });
  const deadline = Date.now() + 240_000;
  while (Date.now() < deadline && !(await result.isVisible())) {
    const at = await movesIn(page, KEY);
    const hintBtn = page.getByRole('button', { name: 'Hint', exact: true });
    if (!(await hintBtn.isVisible())) { await page.waitForTimeout(100); continue; }
    if (moves === 4) await shot('1-play');
    if (moves === 5) {
      await page.getByRole('button', { name: 'Group into sets' }).click();
      await shot('2-grouped');
      await fits('grouped hand');
      await page.getByRole('button', { name: 'Sort by piece' }).click();
    }
    if (!(await clickOrMovedOn(page, hintBtn, KEY, at))) continue;
    const button = page.locator('.btn.hinted');
    const tile = page.locator('.hand-row .tile.mark-best').first();
    if (await button.count()) {
      if (await page.locator('.prompt').isVisible() && !(await button.textContent()).includes('Pass')) await shot('3-claim');
      if (!(await clickOrMovedOn(page, button.first(), KEY, at))) continue;
    } else if (await tile.count()) {
      await tile.click();
      await tile.click();
    } else if (await hintBtn.isVisible()) {
      if (++lost > 20) { fail('the hint points at nothing'); break; }
      continue;
    } else continue;
    moves++;
    if (!refreshed && moves === 7) {
      refreshed = true;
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
    const saved = await page.evaluate(() => ({ chess: JSON.parse(localStorage.getItem('mj3p.v1.chess.match')), dots: localStorage.getItem('mj3p.v1.match') }));
    if (saved.chess?.rounds !== 1) fail(`${saved.chess?.rounds} rounds counted instead of 1`);
    if (saved.chess?.tally.reduce((a, b) => a + b, 0) !== 0) fail('the tally does not balance');
    if (saved.dots) fail('the dots game was touched');
    await page.getByRole('button', { name: 'Next round' }).click();
    await result.waitFor({ state: 'detached' });
    await page.getByText('Points and rules').click();
    await page.waitForTimeout(300);
    await shot('5-next');
  }
  for (const e of errors) fail(e);
  console.log(`${run.name}: ${moves} moves, ${errors.length} errors`);
  await browser.close();
}
if (!target) server.close();
if (failures.length) { console.log('\nFAILED:\n' + failures.join('\n')); process.exit(1); }
console.log('\nChess checks passed.');
