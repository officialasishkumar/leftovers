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

// The container a language comes in.
const CONTAINERS = {
  JavaScript: 'takeaway',
  TypeScript: 'bento',
  Python: 'jar',
  'Jupyter Notebook': 'flask',
  Rust: 'pot',
  Go: 'lunchbox',
  HTML: 'pizza',
  CSS: 'pizza',
  Java: 'casserole',
  Kotlin: 'casserole',
  C: 'tin',
  'C++': 'tin',
  'C#': 'tin',
  Shell: 'foil',
  Dockerfile: 'foil',
  Ruby: 'bowl',
  PHP: 'bowl',
  Swift: 'carton',
  Dart: 'carton',
  Elixir: 'bottle',
};

export function containerOf(language) {
  return CONTAINERS[language] || 'tub';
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
  if (years < 1.75) return '1½ years';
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
      container: containerOf(r.language),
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

// How many containers a shelf shows before the rest go "to the back".
export const SHELF_ROOM = { good: 5, turning: 5, fuzzy: 5, fossil: 4, frozen: 4 };

export function arrange(inFridge) {
  const shelves = { good: [], turning: [], fuzzy: [], fossil: [], frozen: [] };
  const back = { good: 0, turning: 0, fuzzy: 0, fossil: 0, frozen: 0 };
  for (const item of inFridge) {
    if (shelves[item.state].length < SHELF_ROOM[item.state]) shelves[item.state].push(item);
    else back[item.state] += 1;
  }
  return { shelves, back };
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
