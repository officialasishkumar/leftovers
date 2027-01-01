// When the contest's results are published, the fridge closes itself.
//
// The night round reads the organisers' pages. It closes the fridge only when it
// can quote a line that was not on the page before and that names who won. A
// date passing is not a result; neither is a page it could not read, a model that
// did not answer, or a sentence about winners still to be announced.

export const SOURCES = ['https://fly.io/hackmas/', 'https://fly.io/blog/'];
// Winners are promised "by January 7". Until the 4th the round only remembers what the pages say now.
export const NOT_BEFORE = Date.UTC(2027, 0, 4);

const WON = /\bwinners?\b|\bwon\b|\bfirst place\b|\bgrand prize\b|\brunners?-up\b/i;
const LATER = /\bwill\b|\bwe(?:'|’)ll\b|\bgoing to\b|\bto be announced\b|\bby january\b|\bstay tuned\b|\bcould win\b|\bcan win\b|\bto win\b|\bchance\b|\bpick(?:s|ing)? (?:the |our )?winners\b/i;
const ABOUT = /hack-?mas/i;

export function textOf(html) {
  return String(html)
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6]|section|article|tr|br|figcaption)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;|&lsquo;/g, "'").replace(/&quot;|&ldquo;|&rdquo;/g, '"').replace(/&[a-z]+;|&#\d+;/g, ' ')
    .replace(/[ \t\r]+/g, ' ');
}

const flat = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function sentences(text) {
  return String(text)
    .split(/\n+|(?<=[.!?])\s+(?=[A-Z0-9"'])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 20 && s.length <= 400);
}

// Lines that were not there before, speak of winning, and are not about later.
export function candidates(nowText, before) {
  const seen = new Set(before || []);
  return sentences(nowText).filter((s) => !seen.has(flat(s)) && WON.test(s) && !LATER.test(s));
}

// The model reads; code decides. The answer counts only if the quote is one of the
// new lines, word for word, and every winner it names is written on the page.
export function confirmed(answer, lines, pageText) {
  if (!answer || answer.published !== true) return null;
  const quote = lines.find((l) => flat(l) === flat(answer.quote || ''));
  const names = Array.isArray(answer.winners) ? answer.winners.map((n) => String(n).trim()).filter((n) => n.length >= 2) : [];
  if (!quote || !names.length) return null;
  const page = flat(pageText);
  if (!names.every((n) => page.includes(flat(n)))) return null;
  return { quote, winners: names.slice(0, 8) };
}

// One look at every source. Returns { published, source, quote, winners } or { published: false, why }.
export async function check({ store, model, now = Date.now(), fetchPage = read, sources = SOURCES }) {
  const base = (await store.read('house', 'results-base')) || {};
  const seen = [];
  let fresh = false;
  for (const url of sources) {
    let text;
    try { text = textOf(await fetchPage(url)); } catch (err) { seen.push(`${url}: could not read (${String(err.message || err).slice(0, 60)})`); continue; }
    // A page met for the first time, or any page before the results are due, is only remembered.
    if (!base[url] || now < NOT_BEFORE) {
      base[url] = sentences(text).map(flat);
      fresh = true;
      seen.push(`${url}: remembered ${base[url].length} lines`);
      continue;
    }
    if (!ABOUT.test(text)) { seen.push(`${url}: says nothing of Hack-mas`); continue; }
    const lines = candidates(text, base[url]).filter((l) => url.includes('hackmas') || ABOUT.test(l) || ABOUT.test(text.slice(Math.max(0, text.indexOf(l) - 600), text.indexOf(l) + 600))).slice(0, 12);
    if (!lines.length) { seen.push(`${url}: no new line about winners`); continue; }
    const answer = await model.json(
      'You check whether a contest has published its results. Answer with one JSON object and nothing else.',
      `These lines are new on ${url}, a page of Fly.io about its Hack-mas contest:\n${lines.map((l, i) => `${i + 1}. ${l}`).join('\n')}\n\nDo they announce who won Hack-mas, naming the winning people or projects? A line that says winners will be chosen or announced later is not a result.\nAnswer {"published": true or false, "quote": the one line that names a winner, copied exactly, "winners": [the names it gives]}`,
      { maxTokens: 300, temperature: 0, within: 40000 },
    );
    const ok = confirmed(answer, lines, text);
    if (ok) {
      if (fresh) await store.write('house', 'results-base', base);
      return { published: true, source: url, ...ok, seen };
    }
    seen.push(`${url}: ${lines.length} new line(s) about winners, not confirmed as a result`);
  }
  if (fresh) await store.write('house', 'results-base', base);
  return { published: false, seen };
}

async function read(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'leftovers-night-round' }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`status ${res.status}`);
  return res.text();
}
