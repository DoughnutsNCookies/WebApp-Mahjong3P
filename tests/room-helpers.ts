import { makeRng } from '../src/engine';
import { RoomState, ServerMsg } from '../src/server/protocol';
import { Deps } from '../src/server/room';

/** A fake clock: timers run when time is advanced. */
export function fakeDeps(seed = 1): Deps & { advance(ms: number): void; t: number } {
  let t = 0;
  let id = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const rng = makeRng(seed);
  return {
    get t() { return t; },
    now: () => t,
    setTimeout: (fn, ms) => { timers.set(++id, { at: t + ms, fn }); return id; },
    clearTimeout: (h) => { timers.delete(h as number); },
    random: rng,
    model: null,
    advance(ms: number) {
      const end = t + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        t = due[1].at;
        due[1].fn();
      }
      t = end;
    },
  };
}

/** A person's connection: keeps the last state and every message. */
export function person() {
  const got: ServerMsg[] = [];
  return {
    got,
    send: (m: ServerMsg) => got.push(m),
    get state(): RoomState { return [...got].reverse().find((m) => m.t === 'state')!.room as RoomState; },
  };
}
