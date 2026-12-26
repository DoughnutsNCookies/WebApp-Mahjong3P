// Two-browser multiplayer check (see docs/MULTIPLAYER.md), for both games: a host creates a room on a desktop, a
// friend joins from the link on a phone, the host adds the AI and starts; they chat, send emoji, play a whole round,
// open the review and start the next round. Then the friend drops out.
// Usage: node scripts/multiplayer-check.mjs <screenshot folder> [game address, default http://localhost:3399]

import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, devices, webkit } from 'playwright';
import { launch } from './browser.mjs';

const DIR = process.argv[2] ?? '.ui-check';
// The game and its rooms on one address (the Node server serving out/), default the local one.
const BASE = (process.argv[3] ?? 'http://localhost:3399').replace(/\/$/, '');
await mkdir(DIR, { recursive: true });
const failures = [];

for (const game of [
  { kind: 'chess', other: 'dots', title: 'Chess Mahjong', thrown: 'Thrown' },
  { kind: 'dots', other: 'chess', title: '3P Mahjong', thrown: 'Discards' },
]) {
  const fail = (m) => { failures.push(`${game.kind}: ${m}`); console.log('FAIL', game.kind, m); };
  const open = async (type, ctx, name, savedGame, url) => {
    const browser = await launch(type);
    const page = await (await browser.newContext(ctx)).newPage();
    page.on('pageerror', (e) => { if (!e.message.includes('/cdn-cgi/')) fail(`${name}: ${e.message}`); });
    await page.goto(`${BASE}/`);
    await page.evaluate(([n, g]) => localStorage.setItem('mj3p.v1.settings', JSON.stringify({ name: n, game: g, effects: 'calm', theme: 'ink', night: 'off' })), [name, savedGame]);
    await page.goto(url);
    return { browser, page, name };
  };
  const shot = (who, n) => who.page.screenshot({ path: join(DIR, `mp-${game.kind}-${n}.png`), fullPage: true });
  const fits = async (who, when) => {
    const over = await who.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (over > 1) fail(`${when}: ${who.name}'s page is ${over}px wider than the screen`);
  };

  const host = await open(chromium, { viewport: { width: 1280, height: 900 } }, 'Sean', game.kind, `${BASE}/`);
  await host.page.getByRole('button', { name: 'Play with friends' }).click();
  await host.page.getByRole('button', { name: 'Create a room' }).click();
  const code = (await host.page.locator('.room-code').textContent()).trim();
  // The friend last played the other game: the link must still bring them to this one.
  const friend = await open(webkit, devices['iPhone 13'], 'Ali', game.other, `${BASE}/?room=${code}`);
  await friend.page.getByRole('heading', { name: `${game.title} room` }).waitFor({ timeout: 10000 });
  await host.page.getByText('Ali').first().waitFor();
  await shot(host, '1-lobby-host');
  await shot(friend, '1-lobby-friend');
  await fits(friend, 'lobby');
  await host.page.getByRole('button', { name: 'Add bot' }).click();
  await host.page.getByRole('button', { name: 'Start the game' }).click();
  for (const w of [host, friend]) await w.page.locator('.table').waitFor({ timeout: 10000 });

  const backs = await friend.page.locator('.opp .tile.back').count();
  const open_ = await friend.page.locator('.opp .zone').filter({ hasText: /^Hand/ }).locator('.tile:not(.back)').count();
  if (backs !== 2 || open_) fail(`the friend sees ${open_} of the others' tiles and ${backs} hidden hands`);

  // Chat and emoji.
  await host.page.getByRole('button', { name: /^Chat/ }).click();
  await host.page.getByLabel('Message').fill('gg ali');
  await host.page.getByLabel('Message').press('Enter');
  await friend.page.locator('.chat-btn .badge').waitFor({ timeout: 5000 });
  await host.page.getByRole('button', { name: /^Chat/ }).click();
  // On a phone the emoji row is folded behind one button.
  await friend.page.getByRole('button', { name: 'Show emoji' }).click();
  for (let i = 0; i < 4; i++) await friend.page.getByRole('button', { name: 'Send \u{1F525}' }).click();
  await host.page.locator('.flying-emoji').first().waitFor({ timeout: 5000 });
  await friend.page.getByRole('button', { name: 'Hide emoji' }).click();

  // Both play the round out: win if they can, pass on claims, otherwise throw the first tile that can go.
  const move = (page) => page.evaluate(() => {
    if ([...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Hint')) return 'hint';
    const btns = [...document.querySelectorAll('.controls .btn:not([disabled])')];
    const pick = btns.find((b) => b.classList.contains('win')) ?? btns.find((b) => b.textContent.trim() === 'Pass');
    if (pick) { pick.click(); return 'button'; }
    if (!btns.length && !document.querySelector('.hand-row.your-move')) return null;
    const tile = document.querySelector('.hand-row button.tile.selected') ?? document.querySelector('.hand-row button.tile:not([disabled])');
    tile?.click();
    return tile ? 'tile' : null;
  });
  const result = (w) => w.page.getByRole('dialog', { name: 'Round result' });
  const done = async () => (await result(host).isVisible()) && (await result(friend).isVisible());
  let moves = 0, seen = false;
  const deadline = Date.now() + 360_000;
  while (Date.now() < deadline && !(await done())) {
    for (const w of [host, friend]) {
      if (await result(w).isVisible()) continue;
      const did = await move(w.page);
      if (did === 'hint') { fail(`${w.name} has a Hint button`); break; }
      if (did) moves++;
    }
    if (failures.some((f) => f.includes('Hint button'))) break;
    if (!seen && moves > 12) {
      seen = true;
      const n = await friend.page.locator('.opp').first().locator('.zone', { hasText: game.thrown }).locator('.tile').count();
      if (!n) fail("the friend can't see the host's thrown tiles");
      await shot(host, '2-table-host');
      await shot(friend, '2-table-friend');
      await fits(friend, 'table');
    }
    await host.page.waitForTimeout(120);
  }
  if (!(await done())) { await shot(host, 'stuck-host'); await shot(friend, 'stuck-friend'); fail(`the round did not finish (${moves} clicks)`); }
  else {
    const totals = await host.page.locator('.online-totals').textContent();
    console.log(`${game.kind}: room ${code}, round finished, ${totals}`);
    await shot(friend, '3-result-friend');
    await fits(friend, 'result');
    // The review of a finished round, on the friend's phone, then back.
    await result(friend).getByRole('button', { name: /review/i }).click();
    await friend.page.locator('.table').waitFor({ timeout: 10000 });
    await friend.page.waitForTimeout(1500);
    await shot(friend, '4-review-friend');
    await fits(friend, 'review');
    await friend.page.getByRole('button', { name: /^(Close|Back|Done)/ }).first().click();
    for (const w of [host, friend]) await result(w).getByRole('button', { name: /next/i }).click();
    await host.page.getByText('round 2').waitFor({ timeout: 10000 }).catch(() => fail('round 2 did not start'));
  }
  // The friend drops out: the host's round carries on. Then the host leaves, which closes the room.
  await friend.browser.close();
  await host.page.waitForTimeout(500);
  if (!(await host.page.locator('.table').isVisible())) fail('the table went away when the friend dropped out');
  host.page.on('dialog', (d) => d.accept());
  await host.page.getByRole('button', { name: 'Leave' }).click();
  await host.page.getByRole('button', { name: 'Create a room' }).waitFor({ timeout: 5000 });
  await host.browser.close();
}
console.log(failures.length ? `FAILED:\n${failures.join('\n')}` : 'multiplayer check passed for both games');
process.exit(failures.length ? 1 : 0);
