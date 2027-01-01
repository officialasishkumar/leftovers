// What counts as a leftover, and how far gone it is. Code decides all of this;
// the model only writes the words on the tape.

const DAY = 86400000;

// How long since anyone touched it decides the shelf.
//   warm    under 3 weeks   still on the stove, not in the fridge
//   good    3 weeks – 4 mo  top shelf
//   turning 4 mo – 1 year   middle shelf
//   fuzzy   1 – 3 years     bottom shelf
//   fossil  over 3 years    the drawer nobody opens
//   frozen  archived        the freezer
export function stateOf(repo, now) {
  if (repo.archived) return 'frozen';
  const days = (now - Date.parse(repo.pushed_at)) / DAY;
  if (days < 21) return 'warm';
  if (days < 120) return 'good';
  if (days < 365) return 'turning';
  if (days < 1095) return 'fuzzy';
  return 'fossil';
}

// The containers a language comes in. Each repository picks one of its
// language's few by its own name, so a shelf of C is not a row of tins.
const CONTAINERS = {
  JavaScript: ['takeaway', 'tub', 'bowl'],
  TypeScript: ['bento', 'tub', 'carton'],
  Python: ['jar', 'tub', 'bowl'],
  'Jupyter Notebook': ['flask'],
  Rust: ['pot', 'tin', 'casserole'],
  Go: ['lunchbox', 'bottle', 'tub'],
  HTML: ['pizza', 'foil', 'takeaway'],
  CSS: ['pizza', 'foil', 'takeaway'],
  Java: ['casserole', 'pot', 'carton'],
  Kotlin: ['casserole', 'pot', 'carton'],
  C: ['tin', 'pot', 'jar'],
  'C++': ['tin', 'pot', 'jar'],
  'C#': ['tin', 'casserole', 'jar'],
  Shell: ['foil', 'tin', 'bottle'],
  Dockerfile: ['foil', 'tin', 'bottle'],
  Ruby: ['bowl', 'jar', 'casserole'],
  PHP: ['bowl', 'jar', 'casserole'],
  Swift: ['carton', 'bento', 'bottle'],
  Dart: ['carton', 'bento', 'bottle'],
  Elixir: ['bottle', 'flask', 'jar'],
};
const ANY = ['tub', 'bowl', 'foil', 'carton'];

function hash(s) {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

export function containerOf(language, name = '') {
  const kinds = CONTAINERS[language] || ANY;
  return kinds[hash(name) % kinds.length];
}

// How much is in the box, from 1 (a smear) to 4 (full), by commits.
export function fillOf(commits) {
  if (commits <= 2) return 1;
  if (commits <= 10) return 2;
  if (commits <= 50) return 3;
  return 4;
}

export function ageWords(days) {
  if (days < 45) return `${Math.round(days / 7)} weeks`;
  if (days < 340) return `${Math.round(days / 30)} months`;
  const years = days / 365;
  if (years < 1.25) return '1 year';
  if (years < 1.75) return '18 months';
  return `${Math.round(years)} years`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function tapeDate(iso) {
  const d = new Date(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ’${String(d.getUTCFullYear()).slice(2)}`;
}

// Turn GitHub's list into what is in the fridge.
export function sortFridge(repos, now = Date.now()) {
  const own = repos.filter((r) => !r.fork && !r.private && !r.disabled);
  const items = own.map((r) => {
    const state = stateOf(r, now);
    const days = Math.max(0, (now - Date.parse(r.pushed_at)) / DAY);
    return {
      name: r.name,
      full: r.full_name,
      url: r.html_url,
      about: (r.description || '').slice(0, 140),
      language: r.language || '',
      container: containerOf(r.language, r.name),
      state,
      days: Math.round(days),
      age: ageWords(days),
      made: tapeDate(r.created_at),
      last: tapeDate(r.pushed_at),
      stars: r.stargazers_count || 0,
      issues: r.open_issues_count || 0,
      size: r.size || 0,
      branch: r.default_branch || 'main',
      empty: (r.size || 0) === 0,
    };
  });

  const warm = items.filter((i) => i.state === 'warm');
  const inFridge = items.filter((i) => i.state !== 'warm');
  // Within a shelf, what people liked most comes to the front.
  inFridge.sort((a, b) => b.stars - a.stars || a.days - b.days);
  return { warm, inFridge, forks: repos.length - own.length };
}

// A shelf shows four boxes; the rest sit behind them.
export const SHELF_ROOM = 4;

// Which four come to the front: the two that people know (most stars), then
// the ones with the least in them, because those are the true leftovers.
export function frontOf(items, room = SHELF_ROOM) {
  const known = [...items].filter((i) => i.stars >= 10).sort((a, b) => b.stars - a.stars).slice(0, 2);
  const rest = items.filter((i) => !known.includes(i)).sort((a, b) => Number(a.empty) - Number(b.empty) || a.size - b.size);
  const front = [...known, ...rest].slice(0, room);
  const behind = [...known, ...rest].slice(room);
  return { front, behind };
}

export function arrange(inFridge) {
  const shelves = {};
  const behind = {};
  for (const state of ['good', 'turning', 'fuzzy', 'fossil', 'frozen']) {
    const { front, behind: back } = frontOf(inFridge.filter((i) => i.state === state));
    shelves[state] = front;
    behind[state] = back;
  }
  return { shelves, behind };
}

// Words for when there is no model to write them.
export function plainSniff(item) {
  if (item.state === 'frozen') return `Frozen solid since ${item.last}.`;
  if (item.commits === 0 || item.empty) return 'An empty box with a label on it.';
  const much = ['', 'Barely started', 'A few helpings', 'A good portion', 'Nearly a full meal'][item.fill || 2];
  const smell = {
    good: 'still smells fine',
    turning: 'starting to turn',
    fuzzy: 'growing a coat',
    fossil: 'now a fossil',
  }[item.state];
  return `${much}, ${smell}.`;
}
