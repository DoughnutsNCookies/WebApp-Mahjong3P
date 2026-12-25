// Draws the chess AI's progress from the runs' logs: node training/chess_graph.mjs   (writes training/runs/chess-progress.html)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const RUNS = [
  { id: 'chess1', name: 'Run 1: learned from nothing', short: 'Run 1', color: 'var(--a)' },
  { id: 'chess2', name: 'Run 2: copied the improved bot first', short: 'Run 2', color: 'var(--b)' },
].map((r) => {
  const f = `training/runs/${r.id}/console.log`;
  const text = existsSync(f) ? readFileSync(f, 'utf8') : '';
  return { ...r, points: [...text.matchAll(/^update (\d+): vs \w+ bots ([+-][\d.]+) RM\/round \+\/- ([\d.]+)/gm)].map((m) => m.slice(1).map(Number)) };
}).filter((r) => r.points.length);
const LINES = [[0, 'Improved bot (0.00)'], [-0.49, 'Old Normal bot (-0.49)']];

const W = 920, H = 460, L = 62, R = 150, T = 18, B = 48;
const xMax = Math.max(...RUNS.flatMap((r) => r.points.map((p) => p[0])));
const lo = -0.7, hi = Math.max(0.2, ...RUNS.flatMap((r) => r.points.map((p) => p[1] + p[2] + 0.03)));
const x = (u) => L + (u / xMax) * (W - L - R);
const y = (v) => T + ((hi - v) / (hi - lo)) * (H - T - B);
const rm = (v) => `${v < 0 ? '-' : '+'}RM${Math.abs(v).toFixed(2)}`;
const step = [50, 100, 200, 250, 500, 1000].find((s) => xMax / s <= 8) ?? 2000;
let s = '';
for (let v = Math.ceil(lo * 10) / 10; v <= hi + 1e-9; v += 0.2) s += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="tick" x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v.toFixed(1).replace('-0.0', '0.0')}</text>`;
for (let u = 0; u <= xMax; u += step) s += `<text class="tick" x="${x(u)}" y="${H - B + 20}" text-anchor="middle">${u}</text>`;
for (const [v, name] of LINES) s += `<line class="base" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="label" x="${L + 6}" y="${y(v) + 15}">${name}</text>`;
for (const r of RUNS) {
  const band = [...r.points.map((p) => [x(p[0]), y(p[1] + p[2])]), ...[...r.points].reverse().map((p) => [x(p[0]), y(p[1] - p[2])])];
  const end = r.points.at(-1);
  s += `<polygon points="${band.map((p) => p.join()).join(' ')}" fill="${r.color}" opacity=".14"/>`;
  s += `<polyline points="${r.points.map((p) => `${x(p[0])},${y(p[1])}`).join(' ')}" fill="none" stroke="${r.color}" stroke-width="2"/>`;
  s += r.points.map((p) => `<circle cx="${x(p[0])}" cy="${y(p[1])}" r="4" fill="${r.color}" class="dot"/><circle cx="${x(p[0])}" cy="${y(p[1])}" r="12" fill="transparent" data-tip="${r.short}, update ${p[0]}: ${rm(p[1])} a round (give or take RM${p[2].toFixed(2)})"/>`).join('');
  s += `<text class="end" x="${x(end[0]) + 12}" y="${y(end[1]) + 4}">${r.short}: ${rm(end[1])}</text>`;
}
const html = `<!doctype html><meta charset="utf-8"><title>Chess Mahjong AI progress</title><meta name="viewport" content="width=device-width">
<style>
:root{--bg:#faf8f3;--ink:#1f1d1a;--mute:#6b665c;--line:#ddd6c6;--a:#c2570c;--b:#1f6fc9;color-scheme:light}
@media(prefers-color-scheme:dark){:root{--bg:#1c1a16;--ink:#ece4d2;--mute:#a49a85;--line:#3a352b;--a:#ee8b4a;--b:#6aa9f5;color-scheme:dark}}
body{margin:0;padding:28px;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,sans-serif}main{max-width:940px;margin:auto}
h1{font-size:1.35rem;margin:0}p{margin:4px 0 14px;color:var(--mute)}svg{width:100%;height:auto;display:block}
.grid{stroke:var(--line)}.base{stroke:var(--mute);stroke-dasharray:5 4}.tick,.label{fill:var(--mute);font-size:12px}.end{fill:var(--ink);font-size:13px;font-weight:600}
.dot{stroke:var(--bg);stroke-width:2}.key{display:flex;flex-wrap:wrap;gap:6px 20px;margin-bottom:6px}.key i{display:inline-block;width:16px;height:3px;margin-right:7px;vertical-align:middle}
#tip{position:fixed;pointer-events:none;background:var(--ink);color:var(--bg);padding:5px 9px;border-radius:6px;font-size:13px;opacity:0}
table{border-collapse:collapse;margin-top:8px}td,th{padding:3px 18px 3px 0;text-align:left;font-variant-numeric:tabular-nums}summary{cursor:pointer;margin-top:14px}
</style><main><h1>Chess Mahjong AI: money per round against two improved bots</h1>
<p>Above the 0.00 line means the AI is winning money from the bots. The shaded band is how far off each score could be. Drawn ${new Date().toLocaleString('en-MY')}.</p>
<div class="key">${RUNS.map((r) => `<span><i style="background:${r.color}"></i>${r.name}</span>`).join('')}</div>
<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Line graph of the AI's money per round as training went on">${s}
<text class="tick" x="${(L + W - R) / 2}" y="${H - 6}" text-anchor="middle">Training updates</text><text class="tick" transform="translate(14 ${(T + H - B) / 2}) rotate(-90)" text-anchor="middle">RM per round</text></svg>
<details><summary>The numbers</summary><table><tr><th>Run</th><th>Update</th><th>RM per round</th><th>Give or take</th></tr>${RUNS.flatMap((r) => r.points.map((p) => `<tr><td>${r.short}</td><td>${p[0]}</td><td>${rm(p[1])}</td><td>RM${p[2].toFixed(2)}</td></tr>`)).join('')}</table></details></main><div id="tip"></div>
<script>const t=document.getElementById('tip');document.querySelectorAll('[data-tip]').forEach(c=>{c.onpointermove=e=>{t.textContent=c.dataset.tip;t.style.opacity=1;t.style.left=Math.min(e.clientX+12,innerWidth-t.offsetWidth-8)+'px';t.style.top=e.clientY-38+'px'};c.onpointerleave=()=>t.style.opacity=0})</script>`;
writeFileSync('training/runs/chess-progress.html', html);
console.log(RUNS.map((r) => `${r.short}: ${r.points.map((p) => p[1].toFixed(2)).join(' ')}`).join('\n'));
