// The night round. A Sprites automation wakes the fridge once a night and runs
// this: it looks at its owner's fridge again, notes what changed while nobody
// was looking, freezes a copy of the disk, and lets the Sprite go back to sleep.
//
//   node rounds.mjs            (on the Sprite, from the automation)

import { loadConfig } from './lib/config.mjs';
import { makeGitHub } from './lib/github.mjs';
import { makeModel, makeBudget } from './lib/model.mjs';
import { makeStore } from './lib/store.mjs';
import { makeFridges } from './lib/fridge.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const ORDER = ['good', 'turning', 'fuzzy', 'fossil'];

// What changed between two reads of the same fridge.
export function changes(before, after) {
  if (!before) return [];
  const was = new Map(Object.values(before.shelves).flat().concat(Object.values(before.behind || {}).flat()).map((b) => [b.name, b]));
  const out = [];
  for (const box of Object.values(after.shelves).flat().concat(Object.values(after.behind || {}).flat())) {
    const old = was.get(box.name);
    if (!old) { out.push({ box: box.name, what: 'new' }); continue; }
    if (old.last !== box.last) out.push({ box: box.name, what: 'touched' });
    else if (ORDER.indexOf(box.state) > ORDER.indexOf(old.state) && ORDER.includes(old.state)) out.push({ box: box.name, what: box.state });
  }
  return out;
}

export function line(owner, fridge, changed, frozen) {
  const bits = [`checked ${fridge.counts.boxes} boxes`];
  const turned = changed.filter((c) => ORDER.includes(c.what)).length;
  const touched = changed.filter((c) => c.what === 'touched').length;
  if (turned) bits.push(`${turned} turned`);
  if (touched) bits.push(`${touched} touched`);
  if (!turned && !touched) bits.push('nothing moved');
  if (frozen) bits.push(`froze ${frozen}`);
  return bits.join(' · ');
}

async function main() {
  const cfg = await loadConfig();
  const store = makeStore(cfg.dataDir);
  const github = makeGitHub(cfg.github);
  const model = makeModel(cfg.model, makeBudget(20, 60));
  const fridges = makeFridges({ github, model, store });

  const house = (await store.read('house', 'state')) || {};
  const owner = process.env.LEFTOVERS_OWNER || house.fridges?.[0];
  if (!owner) { console.log('no fridge has been opened yet'); return; }

  const before = await store.read('fridges', owner.toLowerCase());
  await fridges.open(owner, { force: true });
  const after = await store.read('fridges', owner.toLowerCase());
  await fridges.sniff(owner);
  const changed = changes(before, after);

  let frozen = '';
  if (cfg.onSprite) {
    try {
      const { stdout } = await run('sprite-env', ['checkpoints', 'create', '--comment', 'leftovers: night round'], { timeout: 60000 });
      frozen = /\bv\d+\b/.exec(stdout)?.[0] || '';
      if (frozen) {
        house.freezer = [{ id: frozen, at: Date.now() }, ...(house.freezer || [])].slice(0, 12);
        await store.write('house', 'state', house);
      }
    } catch (err) {
      console.log('no checkpoint:', String(err.message || err).slice(0, 120));
    }
  }

  const note = { at: Date.now(), owner, changed: changed.slice(0, 12), frozen, line: line(owner, after, changed, frozen) };
  await store.write('house', 'night', note);
  console.log(note.line);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
