// Opening a fridge: read the account, sort what is in it, write the tape.

import { sortFridge, arrange, fillOf } from './leftovers.mjs';
import { sniffAll, recipe, eulogy } from './chef.mjs';
import { pool, keyOf } from './store.mjs';

const FRESH_FOR = 6 * 3600000; // a fridge is re-read from GitHub after six hours
const LOGIN = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;

export const validLogin = (s) => typeof s === 'string' && LOGIN.test(s);

export function makeFridges({ github, model, store }) {
  const opening = new Map(); // one read per account at a time

  async function read(login, now) {
    const owner = await github.owner(login);
    const repos = await github.repos(owner.login);
    const { warm, inFridge, forks } = sortFridge(repos, now);
    const { shelves, back } = arrange(inFridge);
    const shown = Object.values(shelves).flat();

    await pool(shown, 6, async (item) => {
      try {
        const w = await github.lastWords(item.full);
        item.commits = w.commits;
        item.lastWords = w.message;
      } catch {
        item.commits = null;
        item.lastWords = '';
      }
      item.fill = fillOf(item.commits ?? 3);
    });

    const counts = {
      boxes: inFridge.length,
      good: inFridge.filter((i) => i.state === 'good').length,
      turning: inFridge.filter((i) => i.state === 'turning').length,
      fuzzy: inFridge.filter((i) => i.state === 'fuzzy').length,
      fossil: inFridge.filter((i) => i.state === 'fossil').length,
      frozen: inFridge.filter((i) => i.state === 'frozen').length,
      on_the_stove: warm.length,
    };
    const oldest = inFridge.filter((i) => i.state !== 'frozen').sort((a, b) => b.days - a.days)[0];

    return {
      at: now,
      owner,
      shelves,
      back,
      counts,
      forks,
      stove: warm.slice(0, 3).map((w) => ({ name: w.name, url: w.url })),
      oldest: oldest ? { name: oldest.name, age: oldest.age } : null,
      sniff: null,
      verdict: '',
    };
  }

  async function open(login, { now = Date.now(), force = false } = {}) {
    const key = login.toLowerCase();
    const kept = await store.read('fridges', key);
    if (kept && !force && now - kept.at < FRESH_FOR) return { ...kept, remembered: true };
    if (opening.has(key)) return opening.get(key);
    const job = read(login, now)
      .then((fridge) => store.write('fridges', key, { ...fridge, before: kept ? summary(kept) : null }))
      .finally(() => opening.delete(key));
    opening.set(key, job);
    return job;
  }

  const summary = (f) => ({ at: f.at, boxes: f.counts.boxes, good: f.counts.good });

  // The words on the tape. Written once per read of the fridge.
  async function sniff(login) {
    const key = login.toLowerCase();
    const fridge = await store.read('fridges', key);
    if (!fridge) return null;
    if (fridge.sniff) return { verdict: fridge.verdict, sniff: fridge.sniff, written: fridge.written };
    const items = Object.values(fridge.shelves).flat();
    const out = await sniffAll(model, fridge.owner, items, fridge.counts);
    // Only keep the model's words; plain ones are cheap to make again.
    if (out.written) await store.write('fridges', key, { ...fridge, ...out });
    return out;
  }

  function find(fridge, names) {
    const all = Object.values(fridge.shelves).flat();
    return names.map((n) => all.find((i) => i.name === n)).filter(Boolean);
  }

  async function cook(login, names) {
    const key = login.toLowerCase();
    const fridge = await store.read('fridges', key);
    if (!fridge) return { error: 'closed' };
    const boxes = find(fridge, names).slice(0, 3);
    if (!boxes.length) return { error: 'empty' };

    const id = keyOf(key, ...boxes.map((b) => b.name).sort());
    const kept = await store.read('recipes', id);
    if (kept) return kept;

    const full = await pool(boxes, 3, async (b) => {
      const [readme, files, recent, issues] = await Promise.all([
        github.readme(b.full).catch(() => ''),
        github.tree(b.full, b.branch).catch(() => []),
        github.recentCommits(b.full).catch(() => []),
        github.openIssues(b.full).catch(() => []),
      ]);
      return { ...b, readme, files, recent, issues };
    });

    const card = await recipe(model, full);
    if (!card) return { error: 'no-cook', boxes: boxes.map((b) => b.name) };
    const saved = { id, owner: fridge.owner.login, boxes: boxes.map((b) => ({ name: b.name, url: b.url })), ...card, at: Date.now() };
    return store.write('recipes', id, saved);
  }

  async function bin(login, name) {
    const key = login.toLowerCase();
    const fridge = await store.read('fridges', key);
    if (!fridge) return { error: 'closed' };
    const [box] = find(fridge, [name]);
    if (!box) return { error: 'empty' };
    const id = keyOf(key, box.name);
    const kept = await store.read('eulogies', id);
    if (kept) return kept;
    const words = await eulogy(model, box);
    const card = { name: box.name, url: box.url, made: box.made, last: box.last, ...words };
    if (words.written) await store.write('eulogies', id, card);
    return card;
  }

  return { open, sniff, cook, bin };
}
