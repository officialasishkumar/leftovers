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
import { frozenId } from './lib/house.mjs';
import { check } from './lib/results.mjs';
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

// Tonight's special: the two boxes the cook tries together, unasked. The pick
// changes with the date, and leans toward what has sat longest.
export function pickSpecial(fridge, day) {
  const boxes = ['fossil', 'fuzzy', 'turning', 'good'].flatMap((k) => fridge.shelves[k] || []).filter((b) => !b.empty);
  if (boxes.length < 2) return boxes.map((b) => b.name);
  const a = boxes[day % boxes.length];
  const rest = boxes.filter((b) => b !== a);
  const b = rest.find((x) => x.language && x.language === a.language) || rest[(day * 7) % rest.length];
  return [a.name, b.name];
}

// Ask the taster whether a box still holds together. On a Sprite the taster is
// another Sprite, reached over the private network; on a laptop it runs here.
async function tasteOne(box, cfg) {
  const url = process.env.LEFTOVERS_TASTER || '';
  const ask = { full: box.full, branch: box.branch, sizeKb: box.size };
  if (url) {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ask), signal: AbortSignal.timeout(170000) });
    if (!res.ok) throw new Error(`taster said ${res.status}`);
    return res.json();
  }
  if (cfg.onSprite) return null;                 // never taste on the fridge's own Sprite
  const { taste } = await import('./lib/taste.mjs');
  return taste(ask.full, ask);
}

export function line(owner, fridge, changed, frozen, tasted = 0) {
  const bits = [`checked ${fridge.counts.boxes} boxes`];
  const turned = changed.filter((c) => ORDER.includes(c.what)).length;
  const touched = changed.filter((c) => c.what === 'touched').length;
  if (turned) bits.push(`${turned} turned`);
  if (touched) bits.push(`${touched} touched`);
  if (!turned && !touched) bits.push('nothing moved');
  if (tasted) bits.push(`tasted ${tasted}`);
  if (frozen) bits.push(`froze ${frozen}`);
  return bits.join(' · ');
}

async function main() {
  const cfg = await loadConfig();
  const store = makeStore(cfg.dataDir);
  const github = makeGitHub(cfg.github);
  const model = makeModel(cfg.model, await makeBudget({ hour: 20, day: 60 }));
  const fridges = makeFridges({ github, model, store });

  // Once the contest's results are published the fridge closes itself and the round has nothing left to do.
  // `node rounds.mjs --results` only looks and says what it would do: it closes nothing.
  const looking = process.argv.includes('--results');
  if (!looking && (await store.read('house', 'closed'))) { console.log('closed: the results are out'); return; }
  if (looking || process.env.LEFTOVERS_STAY_OPEN !== '1') {
    const r = await check({ store, model });
    console.log('results:', r.published ? `PUBLISHED on ${r.source}: "${r.quote}" (${r.winners.join(', ')})` : `not published. ${r.seen.join('; ')}`);
    if (looking) return;
    if (r.published) {
      await store.write('house', 'closed', { at: Date.now(), source: r.source, quote: r.quote, winners: r.winners });
      console.log('closed the fridge');
      return;
    }
  }

  const house = (await store.read('house', 'state')) || {};
  const owner = process.env.LEFTOVERS_OWNER || house.fridges?.[0];
  if (!owner) { console.log('no fridge has been opened yet'); return; }

  const before = await store.read('fridges', owner.toLowerCase());
  await fridges.open(owner, { force: true });
  const after = await store.read('fridges', owner.toLowerCase());
  await fridges.sniff(owner);
  const changed = changes(before, after);

  // The night is long: a checkpoint or a recipe that fails is tried again a little later.
  const again = async (times, gap, job) => {
    for (let i = 0; i < times; i += 1) {
      const out = await job();
      if (out) return out;
      if (i < times - 1) await new Promise((r) => setTimeout(r, gap));
    }
    return null;
  };

  // Freeze the disk as it stands tonight. Run by hand this works at once. Run by the
  // Sprite's own automation it is refused (one operation at a time), so leave a note:
  // the web server takes the checkpoint as soon as this run is over.
  let frozen = '';
  if (cfg.onSprite) {
    try {
      const { stdout } = await run('sprite-env', ['checkpoint', 'create', '--comment', 'leftovers: night round'], { timeout: 60000 });
      frozen = frozenId(stdout);
    } catch {
      await store.write('house', 'wanted', { comment: 'leftovers: night round', at: Date.now(), tries: 0 });
    }
  }

  // Nobody asked: the cook tries two of the owner's boxes together and leaves the card out.
  let special = null;
  const pair = pickSpecial(after, Math.floor(Date.now() / 86400000));
  if (pair.length) {
    const card = await again(3, 12000, async () => {
      const made = await fridges.cook(owner, pair);
      return made && !made.error ? made : null;
    });
    if (card) special = { id: card.id, dish: card.dish, boxes: card.boxes.map((b) => b.name) };
  }

  // Taste up to three boxes that have not been tasted this week, oldest tasting first.
  let tasted = 0;
  const week = 7 * 86400000;
  const fresh = await store.read('fridges', owner.toLowerCase());
  const due = Object.values(fresh.shelves).flat()
    .filter((b) => !b.empty && b.state !== 'frozen' && (!b.tasted || Date.now() - b.tasted.at > week))
    .sort((a, b) => (a.tasted?.at || 0) - (b.tasted?.at || 0))
    .slice(0, Number(process.env.LEFTOVERS_TASTES || 3));
  for (const box of due) {
    try {
      const out = await tasteOne(box, cfg);
      if (!out || out.error) continue;
      box.tasted = { at: Date.now(), good: out.good, line: out.line, kind: out.kind, facts: (out.facts || []).slice(0, 4) };
      tasted += 1;
    } catch (err) {
      console.log(`could not taste ${box.name}:`, String(err.message || err).slice(0, 120));
    }
  }
  if (tasted) await store.write('fridges', owner.toLowerCase(), fresh);

  const note = { at: Date.now(), owner, changed: changed.slice(0, 12), frozen, special, tasted, line: line(owner, after, changed, frozen, tasted) };
  await store.write('house', 'night', note);
  console.log(note.line);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
