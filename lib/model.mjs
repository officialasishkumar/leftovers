// One small door to a language model, spoken in the OpenAI chat shape that
// OpenRouter (and most others) accept. On a Sprite the base is a connector's
// gateway URL and there is no key to send.

// Two sizes: a quick one for the tape, a better one for recipe cards. Each is a
// list, tried in order: on OpenRouter these are free models, and a free model
// can be busy or limited at any moment.
const DEFAULT_MODELS = {
  openrouter: {
    quick: 'google/gemma-4-31b-it:free,google/gemma-4-26b-a4b-it:free,z-ai/glm-5.3:free',
    good: 'google/gemma-4-31b-it:free,z-ai/glm-5.3:free,google/gemma-4-26b-a4b-it:free',
  },
  '': { quick: 'gemini-flash-lite-latest', good: 'gemini-flash-latest' },
};
const list = (s) => String(s || '').split(',').map((m) => m.trim()).filter(Boolean);

export function makeModel(cfg, budget) {
  const base = (cfg.base || '').replace(/\/$/, '');
  const defaults = DEFAULT_MODELS[cfg.provider] || DEFAULT_MODELS[''];
  const names = {
    quick: list(process.env.LEFTOVERS_MODEL_QUICK || cfg.name || defaults.quick),
    good: list(cfg.name || defaults.good),
  };
  // OpenRouter's own paths begin with /v1; most other OpenAI-shaped APIs already have it in their base.
  const path = process.env.LEFTOVERS_MODEL_PATH || (cfg.provider === 'openrouter' ? '/v1/chat/completions' : '/chat/completions');
  // Thinking models spend the token allowance before they write. Ask for little.
  const effort = process.env.LEFTOVERS_MODEL_EFFORT || '';
  const stats = { calls: 0, failures: 0, lastError: '' };

  // Ask each model on the list in turn until one gives an answer that can be read.
  // With a single model, an unreadable answer is asked for once more (unless retry: 0).
  async function json(system, user, opts = {}) {
    if (!base) return null;
    const models = names[opts.size || 'quick'];
    const tries = models.length > 1 || opts.retry === 0 ? models : [models[0], models[0]];
    for (const name of tries) {
      const out = await once(name, system, user, opts);
      if (out) { stats.last = name; return out; }
      if (stats.lastError === 'budget') return null;
    }
    return null;
  }

  async function once(name, system, user, { maxTokens = 700, temperature = 0.8, size = 'quick', timeout = 20000 } = {}) {
    if (budget && !budget.spend()) {
      stats.lastError = 'budget';
      return null;
    }
    stats.calls += 1;
    const headers = { 'Content-Type': 'application/json' };
    if (cfg.devKey) headers.Authorization = `Bearer ${cfg.devKey}`;
    try {
      const res = await fetch(base + path, {
        method: 'POST',
        headers,
        signal: AbortSignal.timeout(timeout),
        body: JSON.stringify({
          model: name,
          temperature,
          max_tokens: maxTokens,
          response_format: { type: 'json_object' },
          ...(size === 'good' && effort ? { reasoning_effort: effort } : {}),
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
        }),
      });
      if (!res.ok) {
        stats.failures += 1;
        stats.lastError = `${name}: ${res.status} ${(await res.text()).slice(0, 160)}`;
        return null;
      }
      const body = await res.json();
      const text = body.choices?.[0]?.message?.content || '';
      const parsed = parseLoose(text);
      if (!parsed) {
        stats.failures += 1;
        stats.lastError = `${name}: unreadable (${body.choices?.[0]?.finish_reason || body.error?.message || 'no answer'})`;
      }
      return parsed;
    } catch (err) {
      stats.failures += 1;
      stats.lastError = `${name}: ${err.name}`;
      return null;
    }
  }

  return { json, stats, names, ready: Boolean(base) };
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
    left(now = Date.now()) {
      roll(now);
      return { hour: perHour - hour.n, day: perDay - day.n, month: perMonth - month.n };
    },
  };
}
