// One small door to a language model. On a Sprite each door is a connector's
// gateway URL and there is no key to send. There can be more than one door:
// they are tried in order, so one busy provider does not leave the cook silent.

// Two sizes: a quick one for the tape, a better one for recipe cards. Each is a
// list, tried in order. On OpenRouter these are free models, and a free model
// can be busy or limited at any moment.
const DEFAULT_MODELS = {
  // The lite models write a card in two seconds; the bigger ones think for half a minute.
  gemini: { quick: 'gemini-flash-lite-latest,gemini-3.1-flash-lite', good: 'gemini-flash-lite-latest,gemini-3.1-flash-lite' },
  // Measured from the Sprite on 1 Jan 2027: the two NVIDIA models answer in three to
  // seven seconds with thinking off; Gemma is quicker but refuses most calls; GLM takes fifteen.
  openrouter: {
    quick: 'nvidia/nemotron-3-ultra-550b-a55b:free,nvidia/nemotron-3.5-super-vl:free,google/gemma-4-31b-it:free,z-ai/glm-5.3:free',
    good: 'nvidia/nemotron-3-ultra-550b-a55b:free,nvidia/nemotron-3.5-super-vl:free,google/gemma-4-31b-it:free,z-ai/glm-5.3:free',
  },
  '': { quick: 'gemini-flash-lite-latest', good: 'gemini-flash-latest' },
};
// These think before they write and spend the whole allowance doing it; they can be told not to.
const NO_THINKING = /^nvidia\//;
const list = (s) => String(s || '').split(',').map((m) => m.trim()).filter(Boolean);

// How long a model is left alone after it fails.
const REST = { limited: 7000, slow: 45000, unreadable: 20000 };
// The longest one model is waited for. A free model is slow when it is working at all.
const WAIT = { gemini: 9000, openrouter: 9000 };
const SLOW = /glm/; // answers well, in fifteen seconds

export function makeModel(cfg, budget) {
  const doors = (cfg.doors?.length ? cfg.doors : [cfg]).filter((d) => d.base);
  const routes = { quick: [], good: [] };
  doors.forEach((door, i) => {
    const provider = door.provider || '';
    const defaults = DEFAULT_MODELS[provider] || DEFAULT_MODELS[''];
    // Names given by hand belong to the first door only.
    const quick = list((i === 0 && (process.env.LEFTOVERS_MODEL_QUICK || cfg.name)) || defaults.quick);
    const good = list((i === 0 && cfg.name) || defaults.good);
    const base = door.base.replace(/\/$/, '');
    const shape = provider === 'gemini' ? 'gemini' : 'openai';
    // OpenRouter's own paths begin with /v1; most other OpenAI-shaped APIs already have it in their base.
    const path = process.env.LEFTOVERS_MODEL_PATH || (provider === 'openrouter' || provider === 'openai' ? '/v1/chat/completions' : '/chat/completions');
    const make = (name) => ({ name, provider, base, shape, path, devKey: door.devKey || '', key: `${provider}:${name}`, wait: SLOW.test(name) ? 18000 : WAIT[provider] || 20000 });
    routes.quick.push(...quick.map(make));
    routes.good.push(...good.map(make));
  });
  const names = { quick: routes.quick.map((r) => r.name), good: routes.good.map((r) => r.name) };
  // Thinking models spend the token allowance before they write. Ask for little.
  const effort = process.env.LEFTOVERS_MODEL_EFFORT || '';
  const stats = { calls: 0, failures: 0, lastError: '', last: '' };
  const resting = new Map();

  // Ask each model in turn until one gives an answer that can be read, inside one
  // time limit for the lot. A model that fails rests for a while; when every one
  // is resting and there is time left, wait for the first to wake and ask again.
  // A single model is asked once more straight away (unless retry: 0).
  async function json(system, user, opts = {}) {
    const all = routes[opts.size || 'quick'];
    if (!all.length) return null;
    const start = Date.now();
    const within = opts.within ?? 26000;
    const single = all.length === 1;
    let knocks = single ? (opts.retry === 0 ? 1 : 2) : all.length * 3;
    while (knocks > 0) {
      const now = Date.now();
      const left = within - (now - start);
      if (left < 1500) break;
      let route = single ? all[0] : all.find((r) => !(resting.get(r.key) > now));
      if (!route) {
        const nap = Math.min(...all.map((r) => resting.get(r.key))) - now;
        if (nap > left - 3000) break;
        await new Promise((r) => setTimeout(r, nap));
        continue;
      }
      knocks -= 1;
      const out = await once(route, system, user, { ...opts, timeout: Math.min(opts.timeout ?? 20000, route.wait, left) });
      if (out) {
        stats.last = route.name;
        return out;
      }
      if (stats.lastError === 'budget') return null;
    }
    return null;
  }

  function failed(route, why, rest) {
    stats.failures += 1;
    stats.lastError = `${route.name}: ${why}`;
    if (rest) resting.set(route.key, Date.now() + rest);
    return null;
  }

  async function once(route, system, user, { maxTokens = 700, temperature = 0.8, size = 'quick', timeout = 20000 } = {}) {
    if (budget && !budget.spend()) {
      stats.lastError = 'budget';
      return null;
    }
    stats.calls += 1;
    const headers = { 'Content-Type': 'application/json' };
    let url;
    let body;
    if (route.shape === 'gemini') {
      url = `${route.base}/v1beta/models/${encodeURIComponent(route.name)}:generateContent`;
      if (route.devKey) headers['x-goog-api-key'] = route.devKey;
      body = {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { temperature, maxOutputTokens: maxTokens, responseMimeType: 'application/json' },
      };
    } else {
      url = route.base + route.path;
      if (route.devKey) headers.Authorization = `Bearer ${route.devKey}`;
      body = {
        model: route.name,
        temperature,
        max_tokens: maxTokens,
        response_format: { type: 'json_object' },
        ...(route.provider === 'openrouter' && NO_THINKING.test(route.name) ? { reasoning: { enabled: false } } : {}),
        ...(route.provider !== 'openrouter' && size === 'good' && effort ? { reasoning_effort: effort } : {}),
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      };
    }
    try {
      const res = await fetch(url, { method: 'POST', headers, signal: AbortSignal.timeout(timeout), body: JSON.stringify(body) });
      if (!res.ok) {
        const busy = res.status === 429 || res.status >= 500;
        // A model that was too busy to answer did no work: hand the call back.
        if (busy) budget?.back?.();
        return failed(route, `${res.status} ${(await res.text()).slice(0, 160)}`, busy ? REST.limited : REST.unreadable);
      }
      const answer = await res.json();
      const text =
        route.shape === 'gemini'
          ? (answer.candidates?.[0]?.content?.parts || []).map((p) => (p.thought ? '' : p.text || '')).join('')
          : answer.choices?.[0]?.message?.content || '';
      const parsed = parseLoose(text);
      if (parsed) return parsed;
      const why = answer.candidates?.[0]?.finishReason || answer.choices?.[0]?.finish_reason || answer.error?.message || 'no answer';
      return failed(route, `unreadable (${why})`, REST.unreadable);
    } catch (err) {
      return failed(route, err.name, REST.slow);
    }
  }

  return { json, stats, names, ready: routes.quick.length > 0 };
}

// Models wrap JSON in fences or add a sentence before it. Take the object out.
export function parseLoose(text) {
  if (!text) return null;
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

// A ceiling on model calls, so no day and no month can run up a bill. The day's
// and the month's counts are kept on disk: a restart does not hand out more.
export async function makeBudget({ hour: perHour, day: perDay, month: perMonth = Infinity }, store = null) {
  const kept = (store && (await store.read('house', 'budget'))) || {};
  let hour = { at: 0, n: 0 };
  let day = kept.day || { at: 0, n: 0 };
  let month = kept.month || { at: '', n: 0 };
  let dirty = false;
  if (store) {
    const saver = setInterval(() => {
      if (!dirty) return;
      dirty = false;
      store.write('house', 'budget', { day, month }).catch(() => {});
    }, 5000);
    saver.unref();
  }
  const roll = (now) => {
    const h = Math.floor(now / 3600000);
    const d = Math.floor(now / 86400000);
    const m = new Date(now).toISOString().slice(0, 7);
    if (hour.at !== h) hour = { at: h, n: 0 };
    if (day.at !== d) day = { at: d, n: 0 };
    if (month.at !== m) month = { at: m, n: 0 };
  };
  return {
    spend(now = Date.now()) {
      roll(now);
      if (hour.n >= perHour || day.n >= perDay || month.n >= perMonth) return false;
      hour.n += 1;
      day.n += 1;
      month.n += 1;
      dirty = true;
      return true;
    },
    // Undo the last spend: the model refused the call, so nothing was used.
    back() {
      if (hour.n > 0) hour.n -= 1;
      if (day.n > 0) day.n -= 1;
      if (month.n > 0) month.n -= 1;
      dirty = true;
    },
    left(now = Date.now()) {
      roll(now);
      return { hour: perHour - hour.n, day: perDay - day.n, month: perMonth - month.n };
    },
  };
}
