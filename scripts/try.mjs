// Open a fridge from the command line: node scripts/try.mjs <login> [cook a,b] [bin a]
import { loadConfig } from '../lib/config.mjs';
import { makeGitHub } from '../lib/github.mjs';
import { makeModel, makeBudget } from '../lib/model.mjs';
import { makeStore } from '../lib/store.mjs';
import { makeFridges } from '../lib/fridge.mjs';

const [login, verb, arg] = process.argv.slice(2);
const cfg = await loadConfig();
const github = makeGitHub(cfg.github);
const model = makeModel(cfg.model, await makeBudget({ hour: 200, day: 2000 }));
const fridges = makeFridges({ github, model, store: makeStore(cfg.dataDir) });

const t0 = Date.now();
const f = await fridges.open(login, { force: process.env.FORCE === '1' });
const t1 = Date.now();
const s = await fridges.sniff(login);
const t2 = Date.now();
console.log(`${f.owner.name} (${f.owner.kind})  read ${t1 - t0} ms, sniff ${t2 - t1} ms, github calls ${github.calls}, model ${JSON.stringify(model.names)} ${JSON.stringify(model.stats)}`);
console.log('counts', JSON.stringify(f.counts), 'back', JSON.stringify(f.back), 'forks', f.forks);
if (verb === 'reach') console.log(JSON.stringify(await fridges.reach(login, arg), null, 1));
console.log('VERDICT:', s.verdict, s.written ? '' : '(plain words)');
for (const [shelf, items] of Object.entries(f.shelves)) {
  console.log(`-- ${shelf}`);
  for (const i of items) console.log(`   ${i.container.padEnd(9)} ${i.name.padEnd(28)} ${String(i.commits).padStart(5)}c fill${i.fill} ${i.age.padEnd(9)} ★${i.stars}  | ${s.sniff[i.name]}  | last: ${i.lastWords}`);
}
if (verb === 'cook') { const t = Date.now(); console.log(JSON.stringify(await fridges.cook(login, arg.split(',')), null, 1)); console.log(`cook ${Date.now() - t} ms via ${model.stats.last} ${JSON.stringify(model.stats)}`); }
if (verb === 'bin') console.log(JSON.stringify(await fridges.bin(login, arg), null, 1));
