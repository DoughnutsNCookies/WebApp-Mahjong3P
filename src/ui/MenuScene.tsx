'use client';

// The menu's background: a mahjong table at night (or in the sun), seen from low over the felt. Rendered in Blender
// as layers by distance (art/menu) and moved like a real camera would see them. It leans towards the mouse, follows a
// drag or the phone's tilt, and drifts a little when left alone.
//
// The camera is level, so its movement is exact in 2D: something standing on the felt moves sideways in proportion to
// how far below the horizon its foot is, and the felt itself shears about the horizon. Nothing slides or tears.

import { useEffect, useRef, useSyncExternalStore } from 'react';
import data from './menu-layers.json';
import type { GameKind } from './storage';

interface Layer { name: string; file: string; foot: number; box: number[] }
const scenes = data.scenes as Record<string, Layer[]>;

const SIDE = 0.13; // furthest the camera moves sideways, in camera heights
const RISE = 0.05; // and up or down
const MARGIN = 0.06; // how much bigger than the screen the picture is, on each side, so its edges never show

function subscribe(update: () => void) {
  const tall = matchMedia('(max-aspect-ratio: 4/5)');
  const look = new MutationObserver(update);
  tall.addEventListener('change', update);
  look.observe(document.documentElement, { attributes: true, attributeFilter: ['data-mode', 'data-theme'] });
  return () => { tall.removeEventListener('change', update); look.disconnect(); };
}
/** Which picture fits: upright or wide, night or day. The Macau table is always at night: its text is light. */
function current(): string {
  const { mode, theme } = document.documentElement.dataset;
  return `${matchMedia('(max-aspect-ratio: 4/5)').matches ? 'tall' : 'wide'}-${mode === 'night' || theme === 'macau' ? 'night' : 'day'}`;
}

export function MenuScene({ kind }: { kind: GameKind }) {
  const look = useSyncExternalStore(subscribe, current);
  const layers = scenes[`${look}-${kind}`];
  const shape = data.shapes[look.startsWith('tall') ? 'tall' : 'wide'];
  const scene = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scene.current;
    if (!el) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Where the camera is and where it is heading, each -1 to 1; it eases over, like something with weight.
    const target = { x: 0, y: 0 };
    const now = { x: 0, y: 0 };
    let height = el.clientHeight;
    let lastInput = -1e9;
    let drag: { x: number; y: number; tx: number; ty: number } | null = null;
    let level: { b: number; g: number } | null = null;
    let raf = 0;
    const clamp = (v: number) => Math.max(-1, Math.min(1, v));

    const place = () => {
      const k = now.x * SIDE;
      const v = now.y * RISE;
      // The camera turns as it moves, to keep looking at the main tiles.
      const main = layers.find((l) => l.name === 'main')!.foot - shape.horizon;
      const cx = k * main * 0.6 * height;
      const cy = -v * main * 0.6 * height;
      layers.forEach((l, i) => {
        const node = el.children[i] as HTMLElement;
        if (l.name === 'felt') {
          node.style.transform = `matrix(1, 0, ${-k}, ${1 + v}, ${cx}, ${cy})`;
          return;
        }
        const depth = (l.foot - shape.horizon) * height;
        node.style.transform = `translate3d(${cx - k * depth}px, ${cy + v * depth}px, 0)`;
      });
    };

    const onMove = (e: PointerEvent) => {
      if (drag) {
        target.x = clamp(drag.tx - (e.clientX - drag.x) / 220);
        target.y = clamp(drag.ty + (e.clientY - drag.y) / 260);
      } else if (e.pointerType === 'mouse') {
        target.x = clamp((e.clientX / innerWidth - 0.5) * 2);
        target.y = clamp((0.5 - e.clientY / innerHeight) * 2);
      } else return;
      lastInput = performance.now();
    };
    const onDown = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest('button')) return;
      drag = { x: e.clientX, y: e.clientY, tx: target.x, ty: target.y };
    };
    const onUp = () => { drag = null; };
    // Tilt: whatever angle the phone is held at counts as level, slowly following a change of grip.
    const onTilt = (e: DeviceOrientationEvent) => {
      if (e.beta === null || e.gamma === null || drag || still) return;
      const angle = (screen.orientation?.angle ?? 0) % 360; // in landscape the phone's axes swap
      const [b, g] = angle === 90 ? [-e.gamma, e.beta] : angle === 270 || angle === -90 ? [e.gamma, -e.beta] : [e.beta, e.gamma];
      if (!level) level = { b, g };
      level.b += (b - level.b) * 0.004;
      level.g += (g - level.g) * 0.004;
      target.x = clamp((g - level.g) / 22);
      target.y = clamp((b - level.b) / 22);
      lastInput = performance.now();
    };

    const frame = (t: number) => {
      if (!drag && t - lastInput > 4000) {
        target.x = Math.sin(t / 5200) * 0.55;
        target.y = Math.sin(t / 7300) * 0.35;
      }
      now.x += (target.x - now.x) * 0.045;
      now.y += (target.y - now.y) * 0.045;
      place();
      raf = requestAnimationFrame(frame);
    };
    const run = () => {
      cancelAnimationFrame(raf);
      if (still) place();
      else if (!document.hidden) raf = requestAnimationFrame(frame);
    };
    const resized = new ResizeObserver(() => { height = el.clientHeight; if (still) place(); });
    resized.observe(el);

    addEventListener('pointermove', onMove);
    addEventListener('pointerdown', onDown);
    addEventListener('pointerup', onUp);
    addEventListener('pointercancel', onUp);
    addEventListener('deviceorientation', onTilt);
    document.addEventListener('visibilitychange', run);
    run();
    return () => {
      cancelAnimationFrame(raf);
      resized.disconnect();
      removeEventListener('pointermove', onMove);
      removeEventListener('pointerdown', onDown);
      removeEventListener('pointerup', onUp);
      removeEventListener('pointercancel', onUp);
      removeEventListener('deviceorientation', onTilt);
      document.removeEventListener('visibilitychange', run);
    };
  }, [layers, shape]);

  // Covers the screen from the bottom up (the tiles are at the bottom), with a margin all round to move in.
  const w = `max(${100 * (1 + 2 * MARGIN)}vw, ${100 * (1 + 2 * MARGIN) * shape.aspect}lvh)`;
  const pct = (v: number) => `${v * 100}%`;
  return (
    <div className={`menu-stage ${look}`} aria-hidden="true">
      <div className="menu-scene" ref={scene} style={{ width: w, aspectRatio: shape.aspect, bottom: `${-100 * MARGIN}lvh` }}>
        {layers.map((l) => (
          // Plain images: already the right size and format, and the export has no image server.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={l.file} src={`/menu/${l.file}`} alt="" draggable={false} className={`layer-${l.name}`}
            style={{
              left: pct(l.box[0]), top: pct(l.box[1]), width: pct(l.box[2]), height: pct(l.box[3]),
              // The felt shears about the horizon line.
              transformOrigin: l.name === 'felt' ? `0 ${pct((shape.horizon - l.box[1]) / l.box[3])}` : undefined,
            }}
          />
        ))}
      </div>
    </div>
  );
}
