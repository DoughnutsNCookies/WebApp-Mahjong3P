// Tunes a chess bot's style by playing it: npx tsx scripts/chess-tune.ts [deals per comparison] [rounds of search]
// One player with the changed style sits against two with the best style so far, on the same deals in all three seats.
// Result of 2026-12-25 (20,000 deals per comparison): the normal style in src/chess/bots.ts.
// A change is kept only if it wins again, clearly, on new deals.
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { applyActionInPlace, newRound, Style, styleAction, waitingFor } from '../src/chess';

/** Average lead in sen of style a over two of style b, deal by deal. */
export function duel(a: Style, b: Style, from: number, to: number): number[] {
  const out: number[] = [];
  for (let d = from; d < to; d++) {
    let sum = 0;
    for (let seat = 0; seat < 3; seat++) {
      const g = newRound(d, 0);
      while (g.phase !== 'ended') { const p = waitingFor(g)[0]; applyActionInPlace(g, styleAction(g, p, p === seat ? a : b)); }
      sum += g.result!.total[seat];
    }
    out.push(sum / 3);
  }
  return out;
}

const WORKERS = Math.max(1, Math.min(24, availableParallelism() - 6));
export async function compare(a: Style, b: Style, from: number, deals: number): Promise<{ mean: number; error: number }> {
  const step = Math.ceil(deals / WORKERS);
  const parts = await Promise.all(Array.from({ length: WORKERS }, (_, w) => new Promise<number[]>((done, fail) => {
    const p = spawn(process.execPath, ['--import', 'tsx', 'scripts/chess-tune.ts', '--duel', JSON.stringify([a, b, from + w * step, Math.min(from + deals, from + (w + 1) * step)])], { stdio: ['ignore', 'pipe', 'inherit'] });
    let text = '';
    p.stdout.on('data', (x) => { text += x; });
    p.on('exit', (code) => (code ? fail(new Error(`worker ${w} failed`)) : done(JSON.parse(text))));
  })));
  const x = parts.flat();
  const mean = x.reduce((p, q) => p + q, 0) / x.length;
  return { mean, error: 1.96 * Math.sqrt(x.reduce((p, q) => p + (q - mean) ** 2, 0) / (x.length - 1) / x.length) };
}

async function main() {
  const deals = Number(process.argv[2] ?? 12000);
  const passes = Number(process.argv[3] ?? 3);
  const show = (r: { mean: number; error: number }) => `${(r.mean / 100).toFixed(3)} +/- ${(r.error / 100).toFixed(3)}`;
  const old: Style = { point: 0.8, out: 0, small: 0.2, big: 0.2, look: 0.35 };
  const patient: Style = { ...old, small: 9, big: -9 };
  let best = patient;
  console.log('patient vs old normal', show(await compare(patient, old, 1, deals)));
  let from = 1_000_000;
  const tries: Record<keyof Style, ((x: number) => number)[]> = {
    small: [() => 0.6, () => 1, () => 1.5, () => 2.2, (x) => x * 0.7, (x) => x * 1.4],
    big: [() => -1, () => -0.3, () => 0, () => 0.3, (x) => x - 0.3, (x) => x + 0.3],
    out: [() => 0.05, () => 0.1, () => 0.2, (x) => x * 0.6, (x) => x * 1.6, () => 0],
    point: [(x) => x * 0.7, (x) => x * 0.85, (x) => x * 1.15, (x) => x * 1.4],
    look: [(x) => x * 0.5, (x) => x * 2, (x) => x * 4],
  };
  for (let pass = 0; pass < passes; pass++) {
    let changed = false;
    for (const key of ['out', 'small', 'big', 'point', 'look'] as const) {
      let lead: { style: Style; mean: number } | null = null;
      for (const f of tries[key]) {
        const style = { ...best, [key]: Math.round(f(best[key]) * 1000) / 1000 };
        if (style[key] === best[key]) continue;
        const r = await compare(style, best, from, deals);
        console.log(`  ${key} ${style[key]}: ${show(r)}`);
        if (r.mean > (lead?.mean ?? 0)) lead = { style, mean: r.mean };
      }
      from += deals;
      if (!lead) continue;
      const again = await compare(lead.style, best, from, deals * 2); // new deals: the first look picked the luckiest
      from += deals * 2;
      const keep = again.mean > again.error;
      console.log(`${keep ? 'KEEP' : 'drop'} ${key} ${lead.style[key]}: ${show(again)}`);
      if (keep) { best = lead.style; changed = true; }
    }
    console.log(`pass ${pass + 1}: ${JSON.stringify(best)}`);
    if (!changed) break;
  }
  console.log('FINAL', JSON.stringify(best));
  console.log('vs old normal', show(await compare(best, old, 50_000_000, deals * 3)));
  console.log('vs patient', show(await compare(best, patient, 50_000_000, deals * 3)));
}

if (process.argv[2] === '--duel') {
  const [a, b, from, to] = JSON.parse(process.argv[3]);
  console.log(JSON.stringify(duel(a, b, from, to).map((x) => Math.round(x))));
} else void main();
