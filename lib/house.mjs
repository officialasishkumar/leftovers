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

export async function makeHouse({ cfg, store, budget = null, model = null }) {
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
  let beats = 0;
  const clock = setInterval(() => {
    notice();
    beats += 1;
    if (beats % 3 === 0) owed().catch(() => {});
  }, 1000);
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

  // What is in the freezer is what the Sprite says it holds: its own list of
  // checkpoints, the night round's included. Asked at most twice a minute.
  let listed = { at: 0, items: null };
  async function freezerNow() {
    if (!cfg.onSprite) return state.freezer.slice(0, 6);
    if (listed.items && Date.now() - listed.at < 30000) return listed.items;
    try {
      const out = JSON.parse(await spriteEnv(['checkpoint', 'list'], 8000));
      const items = (out.checkpoints || [])
        .filter((c) => String(c.name || '').startsWith('leftovers'))
        .map((c) => ({ id: c.local_id, at: c.created_at, name: c.name }))
        .sort((a, b) => b.at - a.at)
        .slice(0, 6);
      listed = { at: Date.now(), items };
      return items;
    } catch {
      return state.freezer.slice(0, 6);
    }
  }

  // A Sprite refuses a checkpoint while its own automation is running, so the
  // night round cannot take one. It leaves a note instead, and this process,
  // which outlives the automation, takes the checkpoint a few seconds later.
  let owing = false;
  async function owed() {
    if (owing || !cfg.onSprite) return;
    owing = true;
    try {
      const want = await store.read('house', 'wanted');
      if (!want || want.done || want.tries >= 15) return;
      try {
        const id = frozenId(await spriteEnv(['checkpoint', 'create', '--comment', want.comment || 'leftovers: night round'], 30000));
        if (!id) throw new Error('no checkpoint id');
        await store.write('house', 'wanted', { ...want, done: true, id });
        const night = await store.read('house', 'night');
        if (night && !night.frozen) await store.write('house', 'night', { ...night, frozen: id, line: `${night.line} · froze ${id}` });
        listed.at = 0;
      } catch {
        await store.write('house', 'wanted', { ...want, tries: (want.tries || 0) + 1 });
      }
    } finally {
      owing = false;
    }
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
        cook: model?.stats.last || '',
        upSince: bootAt,
        nap,
        naps: state.naps,
        opened: state.opened,
        freezer: await freezerNow(),
        night,
        calls: budget ? budget.left() : null,
        now: Date.now(),
      };
    },

    // Take a real checkpoint of this Sprite's disk. Off a Sprite, say so.
    async freeze(comment = 'leftovers: freezer') {
      const last = state.freezer[0];
      if (!cfg.onSprite) return { real: false, freezer: state.freezer.slice(0, 6) };
      if (last && Date.now() - last.at < FREEZE_EVERY) return { real: true, fresh: false, freezer: await freezerNow() };
      try {
        const out = await spriteEnv(['checkpoint', 'create', '--comment', comment]);
        const id = frozenId(out);
        if (!id) throw new Error(`no checkpoint id in: ${out.slice(0, 80)}`);
        state.freezer = [{ id, at: Date.now() }, ...state.freezer].slice(0, 12);
        dirty = true;
        listed.at = 0;
        await store.write('house', 'state', state);
        return { real: true, fresh: true, freezer: await freezerNow() };
      } catch (err) {
        return { real: true, fresh: false, failed: String(err.message || err).slice(0, 160), freezer: await freezerNow() };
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
