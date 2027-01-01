// What the fridge knows about the computer it lives on: when it last slept,
// what is in the freezer (real Sprite checkpoints), what the night round did.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const FREEZE_EVERY = 10 * 60000; // at most one real checkpoint per ten minutes

// `sprite-env checkpoint create` answers in JSON; the short name (v3) is "local_id".
export function frozenId(out) {
  return /"local_id"\s*:\s*"(v\d+)"/.exec(String(out))?.[1] || /(?:^|[\s:])(v\d+)\b/.exec(String(out))?.[1] || '';
}

export async function makeHouse({ cfg, store, budget = null }) {
  const bootAt = Date.now();
  const kept = (await store.read('house', 'state')) || {};
  const state = {
    opened: kept.opened || 0,
    fridges: kept.fridges || [],
    lastSeen: kept.lastSeen || 0,
    freezer: kept.freezer || [],
    naps: kept.naps || 0,
  };

  // A Sprite that was stopped starts this process again: the gap is a sleep.
  let nap = state.lastSeen ? { seconds: Math.round((bootAt - state.lastSeen) / 1000), wokeAt: bootAt, kind: 'stopped' } : null;

  // A suspended Sprite freezes this process mid-tick: a late tick is a sleep.
  // The request that wakes it can arrive before the next tick does, so both look.
  let tick = Date.now();
  let told = true;               // has the last sleep been reported to a visitor yet?
  const notice = () => {
    const now = Date.now();
    if (now - tick > 5000) {
      nap = { seconds: Math.round((now - tick) / 1000), wokeAt: now, kind: 'suspended' };
      state.naps += 1;
      told = false;
    }
    tick = now;
  };
  const clock = setInterval(notice, 1000);
  clock.unref();
  if (nap) told = false;

  let dirty = false;
  const saver = setInterval(() => {
    if (!dirty) return;
    dirty = false;
    store.write('house', 'state', state).catch(() => {});
  }, 4000);
  saver.unref();

  async function spriteEnv(args, timeout = 20000) {
    const { stdout } = await run('sprite-env', args, { timeout });
    return stdout;
  }

  return {
    // Every request knocks. The first knock after a sleep is told how long it was.
    knock() {
      notice();
      state.lastSeen = Date.now();
      dirty = true;
      if (told || !nap) return 0;
      told = true;
      return nap.seconds;
    },

    opened(login) {
      state.opened += 1;
      state.fridges = [login, ...state.fridges.filter((f) => f !== login)].slice(0, 12);
      dirty = true;
    },

    async report() {
      const night = await store.read('house', 'night');
      return {
        sprite: cfg.onSprite ? cfg.sprite || 'sprite' : '',
        github: cfg.github.via,
        model: cfg.model.via,
        connectors: cfg.connectors.map((c) => c.provider),
        upSince: bootAt,
        nap,
        naps: state.naps,
        opened: state.opened,
        freezer: state.freezer.slice(0, 6),
        night,
        calls: budget ? budget.left() : null,
        now: Date.now(),
      };
    },

    // Take a real checkpoint of this Sprite's disk. Off a Sprite, say so.
    async freeze(comment = 'leftovers: freezer') {
      const last = state.freezer[0];
      if (!cfg.onSprite) return { real: false, freezer: state.freezer.slice(0, 6) };
      if (last && Date.now() - last.at < FREEZE_EVERY) return { real: true, fresh: false, freezer: state.freezer.slice(0, 6) };
      try {
        const out = await spriteEnv(['checkpoint', 'create', '--comment', comment]);
        const id = frozenId(out);
        if (!id) throw new Error(`no checkpoint id in: ${out.slice(0, 80)}`);
        state.freezer = [{ id, at: Date.now() }, ...state.freezer].slice(0, 12);
        dirty = true;
        await store.write('house', 'state', state);
        return { real: true, fresh: true, freezer: state.freezer.slice(0, 6) };
      } catch (err) {
        return { real: true, fresh: false, failed: String(err.message || err).slice(0, 160), freezer: state.freezer.slice(0, 6) };
      }
    },

    async close() {
      clearInterval(clock);
      clearInterval(saver);
      state.lastSeen = Date.now();
      await store.write('house', 'state', state).catch(() => {});
    },
  };
}
