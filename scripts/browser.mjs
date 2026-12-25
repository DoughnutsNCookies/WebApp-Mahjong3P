// Opens a Playwright browser for the checks. If Playwright's own copy isn't on this PC, falls back to the installed
// Edge and says so: phone checks then have the right screen size but not Safari's engine.
import { chromium } from 'playwright';

/** How many moves the round saved under `key` has. */
export const movesIn = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{"actions":[]}').actions.length, key);

/**
 * Clicks something that may rightly vanish first: a bot's pong settles a tile you were still choosing about. Returns
 * whether it was clicked; throws if it couldn't be and the round still has `before` saved moves (see movesIn).
 * Forced, because the Hu button pulses and never counts as "stable"; the click still lands at its real position.
 */
export async function clickOrMovedOn(page, locator, key, before) {
  try {
    // Into the middle of the screen first: a forced click on something under the sticky top bar would hit the bar.
    await locator.evaluate((el) => el.scrollIntoView({ block: 'center' }), null, { timeout: 1500 });
    await locator.click({ timeout: 1500, force: true });
    return true;
  } catch (e) {
    if ((await movesIn(page, key)) === before) throw e;
    return false;
  }
}

export async function launch(type) {
  try {
    return await type.launch();
  } catch (e) {
    if (!String(e.message).includes("Executable doesn't exist")) throw e;
    console.log(`(${type.name()} isn't installed for Playwright: using Edge instead)`);
    return chromium.launch({ channel: 'msedge' });
  }
}
