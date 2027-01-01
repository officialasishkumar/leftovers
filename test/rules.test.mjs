import test from 'node:test';
import assert from 'node:assert/strict';

import { stateOf, sortFridge, arrange, frontOf, containerOf, fillOf, ageWords, tapeDate, plainSniff } from '../lib/leftovers.mjs';
import { parseLoose, makeBudget, makeModel } from '../lib/model.mjs';
import { makeStore } from '../lib/store.mjs';
import { mkdtemp, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { recipe, sniffAll, eulogy } from '../lib/chef.mjs';
import { validLogin } from '../lib/fridge.mjs';
import { frozenId } from '../lib/house.mjs';
import { textOf, sentences, candidates, confirmed, check, NOT_BEFORE } from '../lib/results.mjs';
import { changes, line, pickSpecial } from '../rounds.mjs';

const NOW = Date.parse('2027-01-01T00:00:00Z');
const DAY = 86400000;
const repo = (name, daysAgo, extra = {}) => ({
  name, full_name: `me/${name}`, html_url: `https://github.com/me/${name}`, description: '', language: 'Go',
  pushed_at: new Date(NOW - daysAgo * DAY).toISOString(), created_at: new Date(NOW - (daysAgo + 10) * DAY).toISOString(),
  stargazers_count: 0, open_issues_count: 0, size: 10, default_branch: 'main', fork: false, archived: false, ...extra,
});

test('how long it sat decides the shelf', () => {
  assert.equal(stateOf(repo('a', 5), NOW), 'warm');
  assert.equal(stateOf(repo('a', 21), NOW), 'good');
  assert.equal(stateOf(repo('a', 119), NOW), 'good');
  assert.equal(stateOf(repo('a', 120), NOW), 'turning');
  assert.equal(stateOf(repo('a', 365), NOW), 'fuzzy');
  assert.equal(stateOf(repo('a', 1095), NOW), 'fossil');
  assert.equal(stateOf(repo('a', 5, { archived: true }), NOW), 'frozen');
});

test('forks and private repositories never reach the fridge', () => {
  const { inFridge, warm, forks } = sortFridge([repo('mine', 200), repo('fork', 200, { fork: true }), repo('secret', 200, { private: true }), repo('new', 2)], NOW);
  assert.deepEqual(inFridge.map((i) => i.name), ['mine']);
  assert.deepEqual(warm.map((i) => i.name), ['new']);
  assert.equal(forks, 2);
});

test('the front of a shelf: two that people know, then the least built', () => {
  const items = sortFridge([
    repo('famous', 400, { stargazers_count: 900, size: 5000 }), repo('known', 400, { stargazers_count: 40, size: 800 }),
    repo('third', 400, { stargazers_count: 30, size: 700 }), repo('tiny', 400, { size: 3 }), repo('small', 400, { size: 20 }),
    repo('big', 400, { size: 9000 }), repo('empty', 400, { size: 0 }),
  ], NOW).inFridge;
  const { front, behind } = frontOf(items);
  assert.deepEqual(front.map((i) => i.name), ['famous', 'known', 'tiny', 'small']);
  assert.equal(behind.length, 3);
  assert.equal(behind.at(-1).name, 'empty');
  const { shelves } = arrange(items);
  assert.equal(shelves.fuzzy.length, 4);
  assert.equal(shelves.good.length, 0);
});

test('a repository keeps the same container every time', () => {
  assert.equal(containerOf('Rust', 'abc'), containerOf('Rust', 'abc'));
  assert.ok(['pot', 'tin', 'casserole'].includes(containerOf('Rust', 'abc')));
  assert.ok(['tub', 'bowl', 'foil', 'carton'].includes(containerOf(null, 'abc')));
});

test('small helpers', () => {
  assert.deepEqual([0, 2, 3, 10, 11, 50, 51].map(fillOf), [1, 1, 2, 2, 3, 3, 4]);
  assert.equal(ageWords(30), '4 weeks');
  assert.equal(ageWords(200), '7 months');
  assert.equal(ageWords(400), '1 year');
  assert.equal(ageWords(1500), '4 years');
  assert.equal(tapeDate('2025-03-07T10:00:00Z'), '7 Mar ’25');
  assert.equal(plainSniff({ state: 'fuzzy', fill: 1, commits: 2 }), 'Barely started, growing a coat.');
});

test('account names are checked before anything is fetched', () => {
  for (const ok of ['a', 'torvalds', 'a-b', 'A1-b2']) assert.ok(validLogin(ok), ok);
  for (const bad of ['', '-a', 'a-', 'a--b', 'a/b', '../x', 'a b', 'x'.repeat(40), null]) assert.ok(!validLogin(bad), String(bad));
});

test('a model answer is read even when wrapped', () => {
  assert.deepEqual(parseLoose('```json\n{"a":1}\n```'), { a: 1 });
  assert.equal(parseLoose('no object here'), null);
  assert.equal(parseLoose('{broken'), null);
});

test('the budget stops model calls by the hour, the day and the month, and remembers', async () => {
  const b = await makeBudget({ hour: 2, day: 3, month: 4 });
  const t = Date.parse('2027-01-10T10:00:00Z');
  assert.ok(b.spend(t));
  assert.ok(b.spend(t));
  assert.ok(!b.spend(t));                                 // the hour is spent
  assert.ok(b.spend(t + 3600000));
  assert.ok(!b.spend(t + 2 * 3600000));                   // the day is spent
  assert.ok(b.spend(t + 86400000));
  assert.ok(!b.spend(t + 86400000 + 3600000));            // the month is spent
  assert.deepEqual(b.left(Date.parse('2027-02-01T00:00:00Z')), { hour: 2, day: 3, month: 4 });

  const root = await mkdtemp(path.join(tmpdir(), 'leftovers-budget-'));
  const store = makeStore(root);
  await store.write('house', 'budget', { day: { at: Math.floor(t / 86400000), n: 3 }, month: { at: '2027-01', n: 3 } });
  const again = await makeBudget({ hour: 9, day: 3, month: 4 }, store);
  assert.ok(!again.spend(t));                             // a restart does not hand out more
});

const fake = (answer) => ({ json: async () => answer });

test('a recipe keeps only files that exist in the box', async () => {
  const boxes = [{ name: 'fsm', about: '', language: 'Go', commits: 2, age: '2 years', readme: '', files: ['fsm.go', 'go.mod'], recent: [], issues: [] }];
  const card = await recipe(fake({
    dish: 'State soup', becomes: 'A tiny state machine library.', tonight: 'Run go test in fsm.go.',
    keep: [{ repo: 'fsm', file: 'fsm.go', why: 'core' }, { repo: 'fsm', file: 'invented.go', why: 'made up' }, { repo: 'other', file: 'fsm.go', why: 'wrong box' }],
    steps: ['Write a test.', 'Tag v0.1.', 'Publish it.'], skip: 'codegen', time: 'one evening',
  }), boxes);
  assert.deepEqual(card.keep, [{ repo: 'fsm', file: 'fsm.go', why: 'core' }]);
  assert.equal(card.time, 'one evening');
});

test('a recipe with no first step is refused', async () => {
  const boxes = [{ name: 'x', files: [], recent: [], issues: [] }];
  assert.equal(await recipe(fake({ dish: 'x', steps: ['a', 'b'] }), boxes), null);
  assert.equal(await recipe(fake(null), boxes), null);
});

test('with no model the tape still has plain words', async () => {
  const items = [{ name: 'a', state: 'good', fill: 2, commits: 5 }];
  const out = await sniffAll(fake(null), { name: 'Me', kind: 'person' }, items, { boxes: 1, good: 1 });
  assert.equal(out.written, false);
  assert.equal(out.sniff.a, 'A few helpings, still smells fine.');
  assert.equal(out.verdict, '1 project, most still good.');
  const bye = await eulogy(fake(null), { name: 'a', commits: 5, lastWords: 'wip' });
  assert.equal(bye.written, false);
  assert.equal(bye.facts, '5 commits. Last words: “wip”');
});

test('a remark that only repeats the commit message is dropped', async () => {
  const items = [{ name: 'a', state: 'fuzzy', fill: 3, commits: 36, lastWords: 'Merge pull request #45 from someone/main' }];
  const out = await sniffAll(fake({ verdict: 'One project.', sniff: { a: 'Merge pull request #45 from someone/main.' } }), { name: 'Me', kind: 'person' }, items, { boxes: 1, good: 0 });
  assert.equal(out.sniff.a, 'A good portion, growing a coat.');
});

test('the count on the note is written by code, never by the model', async () => {
  const items = [{ name: 'a', state: 'good', fill: 2, commits: 5 }];
  const me = { name: 'Me', kind: 'person' };
  const one = await sniffAll(fake({ verdict: 'sitting in the dark.', sniff: {} }), me, items, { boxes: 123, good: 4 });
  assert.equal(one.verdict, '123 projects sitting in the dark.');
  const echoed = await sniffAll(fake({ verdict: '123 projects and a smell.', sniff: {} }), me, items, { boxes: 123, good: 4 });
  assert.equal(echoed.verdict, '123 projects and a smell.');
  const wrong = await sniffAll(fake({ verdict: 'ninety nine and 7 more.', sniff: {} }), me, items, { boxes: 123, good: 4 });
  assert.equal(wrong.verdict, '123 projects, most still good.');
  const listed = await sniffAll(fake({ verdict: 'most left to gather frost.', sniff: {} }), me, items, { boxes: 83, good: 4 });
  assert.equal(listed.verdict, '83 projects, most left to gather frost.');
  const where = await sniffAll(fake({ verdict: 'waiting on the bottom shelf.', sniff: {} }), me, items, { boxes: 10, good: 1, fossil: 7 });
  assert.equal(where.verdict, '10 projects, most left over 3 years.');
});

test('a model with no address answers nothing and spends nothing', async () => {
  const m = makeModel({ base: '', provider: '' }, await makeBudget({ hour: 1, day: 1 }));
  assert.equal(await m.json('s', 'u'), null);
  assert.equal(m.stats.calls, 0);
});

// A stand-in model provider: answers each named model the way the table says.
async function provider(table) {
  const { createServer } = await import('node:http');
  const seen = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const gemini = req.url.includes(':generateContent');
      const name = gemini ? decodeURIComponent(req.url.split('/models/')[1].split(':generateContent')[0]) : JSON.parse(raw).model;
      seen.push(name);
      const say = table[name];
      if (typeof say === 'number') return res.writeHead(say).end('{"error":{"message":"busy"}}');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(gemini ? { candidates: [{ content: { parts: [{ text: say }] } }] } : { choices: [{ message: { content: say } }] }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { base: `http://127.0.0.1:${server.address().port}`, seen, close: () => { server.closeAllConnections?.(); server.close(); } };
}

test('a busy model is passed over, rested, and costs nothing', async (t) => {
  const p = await provider({ first: 429, second: '```json\n{"ok": 2}\n```' });
  t.after(p.close);
  const budget = await makeBudget({ hour: 10, day: 10 });
  const m = makeModel({ base: p.base, provider: 'openrouter', name: 'first,second' }, budget);
  assert.deepEqual(await m.json('s', 'u'), { ok: 2 });
  assert.equal(m.stats.last, 'second');
  assert.equal(budget.left().hour, 9, 'the refused call was handed back');
  await m.json('s', 'u');
  assert.deepEqual(p.seen, ['first', 'second', 'second'], 'the busy model is left alone for a while');
});

test('when every model is busy the cook waits and asks again, inside the time given', async (t) => {
  let n = 0;
  const p = await provider({ get only() { n += 1; return n < 2 ? 429 : '{"ok": "second knock"}'; }, other: 429 });
  t.after(p.close);
  const m = makeModel({ base: p.base, provider: 'openrouter', name: 'only,other' }, await makeBudget({ hour: 10, day: 10 }));
  const began = Date.now();
  assert.equal(await m.json('s', 'u', { within: 4000 }), null, 'no time to wait for a rested model');
  assert.ok(Date.now() - began < 2000);
  assert.deepEqual(await m.json('s', 'u', { within: 15000 }), { ok: 'second knock' });
});

test('a second connector answers when the first cannot', async (t) => {
  const gem = await provider({ 'gemini-flash-lite-latest': 503, 'gemini-3.1-flash-lite': 503 });
  const open = await provider({ 'google/gemma-4-31b-it:free': '{"ok": "free"}' });
  t.after(gem.close);
  t.after(open.close);
  const doors = [
    { provider: 'gemini', base: gem.base },
    { provider: 'openrouter', base: open.base },
  ];
  const m = makeModel({ doors }, await makeBudget({ hour: 10, day: 10 }));
  assert.deepEqual(await m.json('s', 'u'), { ok: 'free' });
  assert.deepEqual(gem.seen, ['gemini-flash-lite-latest', 'gemini-3.1-flash-lite']);
});

test('the Gemini connector is spoken to in its own shape', async (t) => {
  const gem = await provider({ 'gemini-flash-lite-latest': '{"line": "still warm"}' });
  t.after(gem.close);
  const m = makeModel({ doors: [{ provider: 'gemini', base: gem.base }] }, await makeBudget({ hour: 10, day: 10 }));
  assert.deepEqual(await m.json('s', 'u'), { line: 'still warm' });
});

test('the freezer reads the checkpoint name from what the Sprite answers', () => {
  const said = '{"checkpoint_id":"cp:czItQWNq-v9x_Fa654-rootfs:v3","drives":[{"id":"cp:czItQWNq:v3","local_id":"v3","name":"leftovers: freezer"}]}';
  assert.equal(frozenId(said), 'v3');
  assert.equal(frozenId('Created checkpoint v12'), 'v12');
  assert.equal(frozenId('nothing here'), '');
});

// ---- the fridge closes itself when the contest's results are published
const RULES = `<html><head><style>p{color:red}</style></head><body><h1>Hack-mas</h1>
<p>Build an agent on a Sprite over the holiday week. Three winners get cash prizes.</p>
<p>We'll announce all the winners by January 7. The tackiest agent could win $1,000.</p></body></html>`;
const RESULTS = RULES.replace('</body>', `<h2>The results are in</h2>
<p>First place and the grand prize goes to FridgeBot by Jane Doe.</p><p>The winners were hard to choose, thank you all.</p></body>`);
const memory = () => { const kept = {}; return { kept, read: async (k, n) => kept[`${k}/${n}`] ?? null, write: async (k, n, v) => { kept[`${k}/${n}`] = v; return v; } }; };
const reader = (answer) => ({ asked: 0, async json() { this.asked += 1; return answer; } });
const YES = { published: true, quote: 'First place and the grand prize goes to FridgeBot by Jane Doe.', winners: ['FridgeBot', 'Jane Doe'] };
const AFTER = NOT_BEFORE + 86400000;

test('the results watch reads a page as lines and ignores winners still to come', () => {
  const text = textOf(RULES);
  assert.ok(!text.includes('color:red'));
  assert.ok(sentences(text).some((l) => l.startsWith("We'll announce all the winners")));
  assert.deepEqual(candidates(text, []), ['Three winners get cash prizes.'], 'future winners are not a result');
  const before = sentences(text).map((l) => l.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim());
  assert.deepEqual(candidates(textOf(RESULTS), before), [YES.quote, 'The winners were hard to choose, thank you all.']);
});

test('a result counts only with a quoted new line and names that are on the page', () => {
  const text = textOf(RESULTS);
  const lines = [YES.quote];
  assert.deepEqual(confirmed(YES, lines, text), { quote: YES.quote, winners: ['FridgeBot', 'Jane Doe'] });
  assert.equal(confirmed({ ...YES, published: false }, lines, text), null);
  assert.equal(confirmed({ ...YES, quote: 'FridgeBot won.' }, lines, text), null, 'the quote must be a line from the page');
  assert.equal(confirmed({ ...YES, winners: ['Leftovers'] }, lines, text), null, 'a name that is not on the page');
  assert.equal(confirmed({ ...YES, winners: [] }, lines, text), null);
  assert.equal(confirmed(null, lines, text), null);
});

test('the fridge stays open until a page names the winners, and then closes once', async () => {
  const store = memory();
  const one = ['https://fly.io/hackmas/'];
  const page = (html) => async () => html;
  // first sight of a page: remembered, nothing decided, the model not asked
  const m0 = reader(YES);
  assert.equal((await check({ store, model: m0, now: AFTER, fetchPage: page(RESULTS), sources: one })).published, false);
  assert.equal(m0.asked, 0);
  // before the results are due the page is only remembered again, whatever it says
  delete store.kept['house/results-base'];
  await check({ store, model: m0, now: NOT_BEFORE - 1000, fetchPage: page(RULES), sources: one });
  assert.equal((await check({ store, model: m0, now: NOT_BEFORE - 500, fetchPage: page(RULES), sources: one })).published, false);
  assert.equal(m0.asked, 0);
  // the same page later: nothing new
  assert.equal((await check({ store, model: m0, now: AFTER, fetchPage: page(RULES), sources: one })).published, false);
  assert.equal(m0.asked, 0);
  // a page that cannot be read, and a model that does not answer or says no
  assert.equal((await check({ store, model: m0, now: AFTER, fetchPage: async () => { throw new Error('down'); }, sources: one })).published, false);
  assert.equal((await check({ store, model: reader(null), now: AFTER, fetchPage: page(RESULTS), sources: one })).published, false);
  assert.equal((await check({ store, model: reader({ published: false }), now: AFTER, fetchPage: page(RESULTS), sources: one })).published, false);
  // the winners are named: closed, with the line it quotes
  const out = await check({ store, model: reader(YES), now: AFTER, fetchPage: page(RESULTS), sources: one });
  assert.equal(out.published, true);
  assert.equal(out.quote, YES.quote);
  assert.deepEqual(out.winners, ['FridgeBot', 'Jane Doe']);
});

test('the night round notes what moved', () => {
  const box = (name, state, last) => ({ name, state, last });
  const before = { shelves: { good: [box('a', 'good', '1 Dec'), box('b', 'good', '1 Dec')], fuzzy: [box('c', 'fuzzy', '1 Jan')] }, behind: {} };
  const after = { counts: { boxes: 4 }, shelves: { good: [box('b', 'good', '30 Dec')], turning: [box('a', 'turning', '1 Dec')], fuzzy: [box('c', 'fuzzy', '1 Jan'), box('d', 'fuzzy', '2 Jan')] }, behind: {} };
  const moved = changes(before, after);
  assert.deepEqual(moved, [{ box: 'b', what: 'touched' }, { box: 'a', what: 'turning' }, { box: 'd', what: 'new' }]);
  assert.equal(line('me', after, moved, 'v7'), 'checked 4 boxes · 1 turned · 1 touched · froze v7');
  assert.equal(line('me', after, [], ''), 'checked 4 boxes · nothing moved');
  assert.equal(line('me', after, [], 'v2', 3), 'checked 4 boxes · nothing moved · tasted 3 · froze v2');
});

test('tonight\'s special picks two different boxes and changes with the day', () => {
  const box = (name, language) => ({ name, language, empty: false });
  const fridge = { shelves: { fossil: [box('a', 'Go'), box('b', 'Rust')], fuzzy: [box('c', 'Go')], turning: [], good: [box('d', 'C'), { name: 'e', language: 'C', empty: true }] } };
  assert.deepEqual(pickSpecial(fridge, 0), ['a', 'c']);          // same language goes together
  assert.notDeepEqual(pickSpecial(fridge, 1), pickSpecial(fridge, 0));
  for (let day = 0; day < 12; day += 1) { const [x, y] = pickSpecial(fridge, day); assert.notEqual(x, y); assert.ok(!['e'].includes(x) && !['e'].includes(y)); }
  assert.deepEqual(pickSpecial({ shelves: { good: [box('only', 'Go')] } }, 3), ['only']);
});

test('the shelves on disk are pruned oldest first', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'leftovers-test-'));
  const store = makeStore(root);
  for (let i = 0; i < 12; i += 1) {
    await store.write('fridges', `f${i}`, { i });
    const when = new Date(Date.now() - (12 - i) * 60000);
    await utimes(path.join(root, 'fridges', `f${i}.json`), when, when);
  }
  assert.equal(await store.prune('fridges', 20), 0);
  const gone = await store.prune('fridges', 10);
  assert.equal(gone, 3);                                   // down to ten, less a tenth of headroom
  const left = await store.keys('fridges');
  assert.ok(!left.includes('f0') && !left.includes('f2') && left.includes('f3') && left.includes('f11'));
  assert.equal(await store.read('fridges', 'f0'), null);
});

test('an empty fridge gets a plain line and no model call', async () => {
  let called = 0;
  const out = await sniffAll({ json: async () => { called += 1; return { verdict: 'are empty and cold.' }; } }, { name: 'Ghost', kind: 'person' }, [], { boxes: 0, good: 0 });
  assert.equal(called, 0);
  assert.equal(out.verdict, 'Nothing left over. Suspicious.');
});
