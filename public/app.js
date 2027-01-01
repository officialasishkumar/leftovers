// Leftovers: what happens when you touch the fridge.
(function () {
  const $ = (id) => document.getElementById(id);
  const kitchen = $('kitchen');
  const who = $('who');
  const letters = $('letters');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const SHELVES = ['good', 'turning', 'fuzzy', 'fossil'];
  const NAME = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;

  // Fridges worth a look before you open your own.
  const SNAPS = [
    { login: 'superfly', label: 'fly.io’s', img: 'https://avatars.githubusercontent.com/u/22525303?v=4&s=160', r: -5, m1: '#c9b6ff', m2: '#7a55d6' },
    { login: 'officialasishkumar', label: 'asish’s', img: 'https://avatars.githubusercontent.com/u/87874775?v=4&s=160', r: 4, m1: '#ffe28a', m2: '#e0a21b' },
  ];

  let fridge = null;      // what the server read
  let words = null;       // the tape: { verdict, sniff }
  let held = null;        // the box in your hand
  let counter = [];       // boxes waiting to be cooked
  let house = null;       // what the fridge knows about its computer
  let page = {};          // which four of each shelf are at the front
  let lastTalk = Date.now();
  let lightTimer = 0;

  // ---------- talking to the fridge ----------
  async function ask(path, body) {
    const t0 = performance.now();
    const wasDark = kitchen.dataset.light === 'off';
    const res = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    const took = performance.now() - t0;
    lastTalk = Date.now();
    // The light going off was the page's guess. The Sprite itself says whether it slept.
    const slept = Number(res.headers.get('x-slept')) || 0;
    if (slept) wokeIn(took, slept);
    else if (wasDark) led('awake');
    armLight();
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || 'broken'), { status: res.status, data });
    return data;
  }

  // A Sprite goes to sleep about thirty seconds after the last request. The
  // light goes off with it, and the next request is timed as the wake.
  function armLight() {
    clearTimeout(lightTimer);
    kitchen.dataset.light = 'on';
    if (!house?.sprite) return;
    lightTimer = setTimeout(() => { kitchen.dataset.light = 'off'; led('asleep'); }, 34000);
  }
  // One display, one voice: how long the wake took, then how long it had slept,
  // a few times over, then back to "awake".
  let flip = 0;
  function wokeIn(ms, slept) {
    const a = `slept ${span(slept)}`;
    const b = `woke in ${(ms / 1000).toFixed(1)}s`;
    clearInterval(flip);
    led(b);
    let n = 0;
    flip = setInterval(() => {
      n += 1;
      if (kitchen.dataset.light === 'off') { clearInterval(flip); return; }
      if (n > 5) { clearInterval(flip); led('awake'); return; }
      led(n % 2 ? a : b);
    }, 2400);
  }
  function led(text) { $('ledText').textContent = text; }

  function toast(text, ms = 2600) {
    document.querySelector('.toast')?.remove();
    const t = document.createElement('p');
    t.className = 'toast';
    t.textContent = text;
    document.body.append(t);
    setTimeout(() => t.remove(), ms);
  }

  // Cut a line at a word, never in the middle of one.
  const short = (text, most) => {
    if (text.length <= most) return text;
    const cut = text.slice(0, most + 1);
    return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), most - 12)).replace(/[\s(#:,-]+$/, '')}…`;
  };

  const span = (s) => {
    s = Math.max(0, Math.round(s));
    if (s < 90) return `${s}s`;
    if (s < 5400) return `${Math.round(s / 60)}m`;
    if (s < 129600) return `${Math.floor(s / 3600)}h ${Math.round((s % 3600) / 60)}m`;
    return `${Math.round(s / 86400)}d`;
  };

  // ---------- what you decided, kept on this device ----------
  const memo = {
    key: (login) => `leftovers:${login.toLowerCase()}`,
    read(login) { try { return JSON.parse(localStorage.getItem(this.key(login))) || {}; } catch { return {}; } },
    write(login, m) { try { localStorage.setItem(this.key(login), JSON.stringify(m)); } catch { /* private window */ } },
    add(login, list, value) { const m = this.read(login); m[list] = [...new Set([...(m[list] || []), value])]; this.write(login, m); return m; },
  };

  // ---------- the door ----------
  function spell() {
    const text = who.value.replace(/[^a-z\d-]/gi, '').slice(0, 39);
    if (text !== who.value) who.value = text;
    letters.className = `letters${text.length > 20 ? ' longer' : text.length > 11 ? ' long' : ''}`;
    // Only a new letter clacks on; the ones already there stay put.
    const have = [...letters.querySelectorAll('b')].map((b) => b.dataset.ch).join('');
    if (text && have && text.startsWith(have) && letters.querySelector('.caret')) {
      letters.querySelector('.caret').insertAdjacentHTML('beforebegin', [...text.slice(have.length)].map((ch, i) => Boxes.letter(esc(ch), have.length + i)).join(''));
    } else if (text && have.startsWith(text)) {
      [...letters.querySelectorAll('b')].slice(text.length).forEach((b) => b.remove());
    } else {
      letters.innerHTML = text
        ? [...text].map((ch, i) => Boxes.letter(esc(ch), i)).join('') + '<i class="caret"></i>'
        : '<i class="caret"></i><span class="ghost">octocat</span>';
    }
    // once there is a name, the handle asks to be pulled
    clearTimeout(spell.nudge);
    $('pull').classList.remove('wiggle');
    $('go').classList.toggle('ready', Boolean(text));
    if (text) spell.nudge = setTimeout(() => $('pull').classList.add('wiggle'), 700);
  }

  function dress() {
    $('snaps').innerHTML = SNAPS.map((s) =>
      `<button class="snap" type="button" data-login="${s.login}" style="--r:${s.r}deg;--m1:${s.m1};--m2:${s.m2}" aria-label="Open ${esc(s.label)}'s fridge"><img src="${s.img}" alt="" loading="lazy" width="80" height="80">${esc(s.label)}</button>`).join('');
    // A few magnets nobody asked for.
    $('magnets').innerHTML = `
      <svg style="right:21%;top:7%;width:15%;rotate:9deg" viewBox="0 0 60 70"><path d="M30 4c14 0 24 10 24 23 0 12-10 20-17 27H23C16 47 6 39 6 27 6 14 16 4 30 4z" fill="#ff7a59"/><path d="M30 4c5 6 7 14 7 23s-2 20-7 27M30 4c-5 6-7 14-7 23s2 20 7 27" fill="none" stroke="#ffd7c9" stroke-width="2.4"/><path d="M23 54h14v5H23z" fill="#8a5a3a"/><rect x="24" y="60" width="12" height="8" rx="1.5" fill="#c98a4f"/></svg>
      <svg style="right:20%;bottom:25%;width:17%;rotate:-7deg" viewBox="0 0 64 64"><rect x="4" y="8" width="56" height="52" rx="4" fill="#fff"/><rect x="4" y="8" width="56" height="16" rx="4" fill="#e2443a"/><circle cx="18" cy="8" r="3.5" fill="#8b949a"/><circle cx="46" cy="8" r="3.5" fill="#8b949a"/><text x="32" y="51" text-anchor="middle" font-family="Fredoka, sans-serif" font-weight="600" font-size="26" fill="#23201c">1</text><text x="32" y="20.5" text-anchor="middle" font-family="Fredoka, sans-serif" font-weight="600" font-size="10" fill="#fff" letter-spacing="1">JAN</text></svg>
      <svg style="left:66%;bottom:9%;width:13%;rotate:14deg" viewBox="0 0 60 60"><path d="M6 10q24-10 48 0L30 56z" fill="#f6c453" stroke="#d18f2c" stroke-width="3" stroke-linejoin="round"/><path d="M6 10q24-10 48 0" fill="none" stroke="#b66a2c" stroke-width="6" stroke-linecap="round"/><circle cx="24" cy="22" r="4.5" fill="#d2402f"/><circle cx="37" cy="26" r="4" fill="#d2402f"/><circle cx="30" cy="38" r="3.6" fill="#d2402f"/></svg>`;
  }

  function showMenu(login) {
    const m = memo.read(login || '');
    const dishes = (m.menu || []).slice(-3);
    const note = $('menu');
    if (!dishes.length) { note.hidden = true; return; }
    note.innerHTML = `<b>January</b>${dishes.map((d) => esc(d.dish)).join('<br>')}`;
    note.hidden = false;
    $('snaps').hidden = true;
    $('peek').hidden = true;
  }

  async function knock(login) {
    login = (login || '').trim();
    if (!NAME.test(login)) { refuse(); return; }
    kitchen.dataset.door = 'ajar';
    who.blur();
    try {
      fridge = await ask(`/api/fridge/${encodeURIComponent(login)}`);
    } catch (err) {
      kitchen.dataset.door = 'shut';
      if (err.status === 404) refuse();
      else { $('mainDoor').classList.add('shake'); toast(err.status === 429 ? 'Easy. One door at a time.' : 'GitHub is busy. Try again in a minute.'); setTimeout(() => $('mainDoor').classList.remove('shake'), 600); }
      return;
    }
    words = fridge.sniff ? { verdict: fridge.verdict, sniff: fridge.sniff } : null;
    page = {};
    stock();
    kitchen.dataset.door = 'open';
    $('shut').hidden = false;
    $('bin').hidden = false;
    document.title = `${fridge.owner.name} · Leftovers`;
    if (location.pathname.slice(1).toLowerCase() !== fridge.owner.login.toLowerCase()) history.pushState({}, '', `/${fridge.owner.login}`);
    if (!words) {
      try { words = await ask(`/api/fridge/${encodeURIComponent(fridge.owner.login)}/sniff`); } catch { words = { verdict: '', sniff: {} }; }
    }
    verdict();
    if (held) showHeld();
    again(fridge.owner.login, 0);
  }

  // The cook was busy, so the words are the plain ones. Ask for the tape again, twice.
  function again(login, n) {
    if (!words || words.written !== false || n >= 2) return;
    setTimeout(async () => {
      const here = () => fridge && fridge.owner.login === login && kitchen.dataset.door === 'open';
      if (!here()) return;
      try {
        const next = await ask(`/api/fridge/${encodeURIComponent(login)}/sniff`);
        if (!here()) return;
        if (next.written) {
          words = next;
          verdict();
          if (held) showHeld();
          return;
        }
      } catch { /* still busy */ }
      again(login, n + 1);
    }, n ? 20000 : 7000);
  }

  function refuse() {
    const door = $('mainDoor');
    door.classList.add('shake');
    [...letters.querySelectorAll('b')].forEach((b, i) => b.style.setProperty('--n', i));
    letters.classList.add('fall');
    setTimeout(() => { door.classList.remove('shake'); who.value = ''; spell(); who.focus({ preventScroll: true }); }, 800);
  }

  function shut() {
    kitchen.dataset.door = 'shut';
    kitchen.dataset.freezer = 'shut';
    $('shut').hidden = true;
    $('verdict').hidden = true;
    $('owner').hidden = true;
    $('frozenTag').hidden = true;
    $('bin').hidden = true;
    $('counter').hidden = true;
    counter = [];
    if (fridge) showMenu(fridge.owner.login);
    history.pushState({}, '', '/');
    document.title = 'Leftovers';
    setTimeout(() => { if (kitchen.dataset.door === 'shut') who.focus({ preventScroll: true }); }, 900);
  }

  // ---------- the shelves ----------
  const tilt = (name) => ((Boxes.hash(name) % 9) - 4) * 0.9;

  function boxButton(item, i, withDate) {
    return `<button class="item" type="button" data-box="${esc(item.name)}" style="--i:${i}" aria-label="${esc(item.name)}, untouched for ${esc(item.age)}">
      ${Boxes.draw(item)}<span class="tape${item.name.length > 11 ? ' long' : ''}" style="--r:${tilt(item.name)}deg">${esc(item.name)}${withDate ? `<small>${esc(item.last)}</small>` : ''}</span></button>`;
  }

  const ROOM = 4;
  function gone() {
    const m = memo.read(fridge.owner.login);
    return new Set([...(m.bin || []), ...(m.keep || [])]);
  }

  function fill(shelf, from = 0) {
    const row = document.querySelector(`[data-shelf="${shelf}"] .row`);
    const out = gone();
    const have = fridge.shelves[shelf].filter((b) => !out.has(b.name));
    const at = (page[shelf] || 0) * ROOM;
    const front = have.slice(at, at + ROOM);
    const more = have.length - front.length + (fridge.back[shelf] || 0);
    row.innerHTML = front.map((b, i) => boxButton(b, from + i)).join('') +
      (more > 0 ? `<button class="behind" type="button" data-behind="${shelf}" aria-label="${more} more at the back">${more} more</button>` : '');
    // An empty shelf says so, and keeps its place: it is part of the picture.
    if (!front.length && more <= 0) row.innerHTML = '<span class="none">nothing here</span>';
    return front.length;
  }

  // Reach to the back: the next four come forward.
  async function reach(shelf) {
    const out = gone();
    const have = fridge.shelves[shelf].filter((b) => !out.has(b.name));
    const next = ((page[shelf] || 0) + 1) * ROOM;
    if (next >= have.length && fridge.back[shelf] > 0) {
      const tag = document.querySelector(`[data-behind="${shelf}"]`);
      if (tag) tag.disabled = true;
      try {
        const more = await ask(`/api/fridge/${encodeURIComponent(fridge.owner.login)}/behind/${shelf}`, {});
        fridge.shelves[shelf].push(...more.items);
        fridge.back[shelf] = more.left;
        if (words) Object.assign(words.sniff, more.sniff);
      } catch { toast('Stuck at the back. Try again.'); if (tag) tag.disabled = false; return; }
    }
    const total = fridge.shelves[shelf].filter((b) => !out.has(b.name)).length;
    page[shelf] = next >= total ? 0 : (page[shelf] || 0) + 1;
    fill(shelf, -6);
  }

  function stock() {
    const m = memo.read(fridge.owner.login);
    let i = 0;
    for (const shelf of SHELVES) i += fill(shelf, i);
    // the freezer: what GitHub calls archived, and what you put there yourself
    const kept = all().filter((b) => (m.keep || []).includes(b.name)).map((b) => ({ ...b, state: 'frozen' }));
    $('frozenRow').innerHTML = [...kept, ...fridge.shelves.frozen].slice(0, 4).map((b, n) => boxButton(b, n)).join('');
    const frozen = kept.length + fridge.counts.frozen;
    $('frozenTag').textContent = `freezer · ${frozen}`;
    $('frozenTag').hidden = frozen === 0;
    $('binCount').textContent = (m.bin || []).length || '';
    $('verdict').hidden = true;
    $('owner').textContent = fridge.owner.login;
    $('owner').hidden = false;
    tray();
  }

  let picked = false;     // until the first box is lifted, the fridge says how
  function verdict() {
    const note = $('verdict');
    const boxes = fridge.counts.boxes;
    note.textContent = words?.verdict || (boxes ? `${boxes} projects in here.` : 'Nothing left over. Suspicious.');
    // What the cook did here last night, unasked: only on the fridge it looks after.
    const night = house?.night;
    if (night?.special && night.owner?.toLowerCase() === fridge.owner.login.toLowerCase()) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'overnight';
      b.textContent = `cooked overnight: ${night.special.dish}`;
      b.onclick = async () => { try { serve(await ask(`/api/recipe/${night.special.id}`)); } catch { toast('That card has gone.'); } };
      note.append(b);
    }
    if (boxes && !picked) {
      note.insertAdjacentHTML('beforeend', '<small>pick one up</small>');
      document.querySelector('#inside .item')?.classList.add('ask');
    }
    note.hidden = false;
  }

  const all = () => Object.values(fridge?.shelves || {}).flat();

  function tray() {
    const cubes = (house?.freezer || []).slice(0, 6);
    // Off a Sprite there are no checkpoints, so there is no ice tray either.
    if (!house?.sprite && !cubes.length) { $('tray').innerHTML = ''; return; }
    $('tray').innerHTML = Array.from({ length: 6 }, (_, n) => cubes[n]
      ? `<span class="cube" title="Checkpoint ${esc(cubes[n].id)}">${esc(cubes[n].id)}</span>` : '<span class="cube empty"></span>').join('');
  }

  // ---------- a box in your hand ----------
  function pick(name) {
    held = all().find((b) => b.name === name);
    if (!held) return;
    if (!picked) {
      picked = true;
      $('verdict').querySelector('small')?.remove();
      document.querySelector('.item.ask')?.classList.remove('ask');
    }
    showHeld();
    if (!$('hand').open) $('hand').showModal();
  }

  function showHeld() {
    $('held').innerHTML = `${Boxes.draw(held)}<span class="tape" style="--r:${tilt(held.name)}deg">${esc(held.name)}<small>${esc(held.last)}</small></span>`;
    const line = words?.sniff?.[held.name];
    $('sniff').textContent = line || '…';
    $('sniff').classList.toggle('wait', !line);
    const bits = [];
    if (held.commits != null) bits.push(`<span>${held.commits} commit${held.commits === 1 ? '' : 's'}</span>`);
    bits.push(`<span>untouched ${esc(held.age)}</span>`);
    if (held.language) bits.push(`<span>in ${esc(held.language)}</span>`);
    if (held.lastWords) bits.push(`<span>last: <q>${esc(short(held.lastWords, 42))}</q></span>`);
    // the taster's word, when it has tried this one on its own Sprite
    if (held.tasted) bits.push(`<span class="tasted ${held.tasted.good === true ? 'good' : held.tasted.good === false ? 'off' : ''}">tasted ${span((Date.now() - held.tasted.at) / 1000)} ago: ${esc(held.tasted.line)}</span>`);
    $('facts').innerHTML = bits.join('');
    $('out').href = held.url;
    const onCounter = counter.some((b) => b.name === held.name);
    document.querySelector('[data-fate="cook"] span').textContent = onCounter ? 'On the counter' : 'Cook';
  }

  function shelfButton(name) { return document.querySelector(`#inside [data-box="${CSS.escape(name)}"], #frozenRow [data-box="${CSS.escape(name)}"]`); }

  async function fate(kind) {
    const box = held;
    const login = fridge.owner.login;
    $('hand').close();
    if (!box) return;

    if (kind === 'cook') {
      if (counter.some((b) => b.name === box.name)) return;
      if (counter.length >= 3) { toast('The counter holds three.'); return; }
      counter.push(box);
      shelfButton(box.name)?.classList.add('gone');
      lay();
      return;
    }

    if (kind === 'keep') {
      shelfButton(box.name)?.classList.add('gone');
      memo.add(login, 'keep', box.name);
      kitchen.dataset.freezer = 'open';
      setTimeout(() => { SHELVES.forEach((s) => fill(s, -6)); stock(); }, 450);
      try {
        const out = await ask('/api/freeze', {});
        if (house) house.freezer = out.freezer;
        tray();
        if (out.real && out.fresh) { $('tray').firstElementChild?.classList.add('new'); toast(`Frozen. Checkpoint ${out.freezer[0].id}.`); }
      } catch { /* the box is in the freezer either way */ }
      return;
    }

    if (kind === 'bin') {
      shelfButton(box.name)?.classList.add('gone');
      $('bin').classList.add('open');
      const m = memo.add(login, 'bin', box.name);
      $('binCount').textContent = m.bin.length;
      setTimeout(() => $('bin').classList.remove('open'), 900);
      try {
        const card = await ask('/api/bin', { user: login, box: box.name });
        $('epitaph').innerHTML = `<h3>here lies</h3><h4>${esc(card.name)}</h4><small>${esc(card.made)} – ${esc(card.last)}</small><p class="words">${esc(card.facts)}</p><p>${esc(card.taught)}</p><button type="button" id="undo">take it back</button>`;
        $('undo').onclick = (e) => {
          e.stopPropagation();
          const m2 = memo.read(login);
          m2.bin = (m2.bin || []).filter((n) => n !== box.name);
          memo.write(login, m2);
          $('binCount').textContent = m2.bin.length || '';
          $('stone').close();
          SHELVES.forEach((k) => fill(k, -6));
        };
        $('stone').showModal();
      } catch { /* binned without a word */ }
    }
  }

  // ---------- the counter ----------
  function lay() {
    $('counter').hidden = counter.length === 0;
    $('board').innerHTML = counter.map((b, i) => boxButton(b, i)).join('');
  }

  function putBack(name) {
    counter = counter.filter((b) => b.name !== name);
    shelfButton(name)?.classList.remove('gone');
    lay();
  }

  async function cook() {
    if (!counter.length) return;
    const knob = $('cook');
    knob.disabled = true;
    $('pan').hidden = false;
    const login = fridge.owner.login;
    try {
      // A card kept from an earlier visit comes back at once; let the pan steam a moment anyway.
      const [card] = await Promise.all([ask('/api/cook', { user: login, boxes: counter.map((b) => b.name) }), new Promise((r) => setTimeout(r, 1100))]);
      serve(card);
      const m = memo.read(login);
      m.menu = [...(m.menu || []).filter((d) => d.id !== card.id), { id: card.id, dish: card.dish }];
      memo.write(login, m);
      counter.forEach((b) => shelfButton(b.name)?.classList.remove('gone'));
      counter = [];
      lay();
    } catch (err) {
      toast(err.status === 429 ? 'One pan at a time.' : 'The cook has gone home. Try again soon.');
    } finally {
      knob.disabled = false;
      $('pan').hidden = true;
    }
  }

  function markdown(card) {
    return [
      `## ${card.dish}`, '', card.becomes, '',
      card.keep.length ? `**Keep:** ${card.keep.map((k) => `\`${k.repo}/${k.file}\` (${k.why})`).join(', ')}` : '',
      '', `- [ ] **Tonight:** ${card.tonight}`, ...card.steps.map((s) => `- [ ] ${s}`), '',
      card.skip ? `**Skip:** ${card.skip}` : '', `**Time:** ${card.time}`, '',
      `_From the fridge: ${location.origin}/${card.owner}_`,
    ].filter((l) => l !== '').join('\n');
  }

  function serve(card) {
    const first = card.boxes[0];
    const issue = `${first.url}/issues/new?title=${encodeURIComponent(`Finish it: ${card.dish}`)}&body=${encodeURIComponent(markdown(card))}`;
    $('recipe').innerHTML = `
      <h2>${esc(card.dish)}</h2>
      <p class="becomes">${esc(card.becomes)} <span class="time">${esc(card.time)}</span></p>
      ${card.keep.length ? `<p class="line keep"><b>keep</b><span>${card.keep.map((k) => `<code title="${esc(k.why)}">${esc(k.file)}</code>`).join('')}<small>✓ real files</small></span></p>` : ''}
      <p class="line"><b>tonight</b><span>${esc(card.tonight)}</span></p>
      <ol>${card.steps.map((s) => `<li><span>${esc(s)}</span></li>`).join('')}</ol>
      ${card.skip ? `<p class="line skip"><b>leave out</b><span>${esc(card.skip.replace(/^skip\s+/i, '').replace(/^./, (c) => c.toUpperCase()))}</span></p>` : ''}
      <div class="acts">
        <a class="act pin" href="${esc(issue)}" target="_blank" rel="noopener">Open as a GitHub issue</a>
        <button class="act copy" type="button" id="copy">Copy</button>
      </div>`;
    $('copy').onclick = async () => {
      try { await navigator.clipboard.writeText(markdown(card)); $('copy').textContent = 'Copied'; } catch { $('copy').textContent = 'Select and copy'; }
    };
    $('card').showModal();
  }

  // ---------- the plate on the back ----------
  function plate() {
    const h = house || {};
    const rows = [];
    const on = Boolean(h.sprite);
    rows.push(['Runs on', on ? `a Fly.io Sprite (${esc(h.sprite)})` : 'a laptop, for now']);
    rows.push(['Connectors', on ? esc((h.connectors || []).join(', ') || 'none yet') : 'none off a Sprite']);
    rows.push(['Keys inside', on ? '0' : 'yours']);
    if (h.cook) rows.push(['Cook', esc(h.cook.split('/').pop().replace(/:free$/, ''))]);
    // the facts were read at h.at (this browser's clock); count on from there
    const since = h.at ? (Date.now() - h.at) / 1000 : 0;
    if (on && h.nap) rows.push(['Last sleep', `${span(h.nap.seconds)}, ${span((h.now - h.nap.wokeAt) / 1000 + since)} ago`]);
    rows.push(['Freezer', on ? `${(h.freezer || []).length} checkpoint${(h.freezer || []).length === 1 ? '' : 's'} of this disk` : 'no checkpoints off a Sprite']);
    if (h.night) rows.push(['Night round', `${esc(h.night.line)}${h.night.special ? `, cooked “${esc(h.night.special.dish)}”` : ''} (${span((h.now - h.night.at) / 1000 + since)} ago, for ${esc(h.night.owner)})`]);
    if (h.calls && Number.isFinite(h.calls.month)) rows.push(['Model calls left', `${h.calls.day} today, ${h.calls.month} this month`]);
    rows.push(['Doors opened', String(h.opened ?? 0)]);
    rows.push(['Source', '<a href="https://github.com/officialasishkumar/leftovers" target="_blank" rel="noopener">github.com/officialasishkumar/leftovers</a>']);
    $('plateList').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
    $('plate').showModal();
  }

  async function meet() {
    try { house = await ask('/api/house'); house.at = Date.now(); } catch { return; }
    tray();
    if (!house.sprite) { led('cold'); return; }
    // Did this visit wake it? Then say for how long it slept and how long the wake took:
    // the wait for the page's first byte, connection included, since a Sprite wakes
    // while the connection is being made. A wait too short to be a wake is not called one.
    const nav = performance.getEntriesByType('navigation')[0];
    const justWoke = house.nap && house.now - house.nap.wokeAt < 20000;
    const wake = nav ? Math.max(0, nav.responseStart - nav.fetchStart) : 0;
    if (justWoke && wake >= 300) wokeIn(wake, house.nap.seconds);
    else led('awake');
    armLight();
  }

  // ---------- wiring ----------
  who.addEventListener('input', spell);
  letters.addEventListener('click', () => who.focus({ preventScroll: true }));
  $('knock').addEventListener('submit', (e) => { e.preventDefault(); knock(who.value); });
  $('knock').addEventListener('click', (e) => {
    const snap = e.target.closest('.snap');
    if (snap) { who.value = snap.dataset.login; spell(); knock(snap.dataset.login); return; }
    if (!e.target.closest('button')) who.focus({ preventScroll: true });
  });
  $('shut').addEventListener('click', shut);
  $('led').addEventListener('click', plate);
  // Dark means the Sprite is probably asleep. The first touch anywhere knocks, so it is
  // already waking while you decide what to pick up, and the display can time the wake.
  let knocking = false;
  kitchen.addEventListener('pointerdown', () => {
    if (kitchen.dataset.light !== 'off' || !house?.sprite || knocking) return;
    knocking = true;
    ask('/api/house').then((h) => { house = h; house.at = Date.now(); tray(); }).catch(() => {}).finally(() => { knocking = false; });
  }, true);
  $('freezerPull').addEventListener('click', () => { kitchen.dataset.freezer = 'open'; });
  $('frozenTag').addEventListener('click', () => { kitchen.dataset.freezer = 'open'; });
  $('freezerInside').addEventListener('click', (e) => { if (!e.target.closest('.item')) kitchen.dataset.freezer = 'shut'; });
  $('cook').addEventListener('click', cook);
  $('board').addEventListener('click', (e) => { const b = e.target.closest('.item'); if (b) putBack(b.dataset.box); });
  $('fridge').addEventListener('click', (e) => {
    const more = e.target.closest('[data-behind]');
    if (more) { reach(more.dataset.behind); return; }
    const b = e.target.closest('#inside .item, #frozenRow .item');
    if (b) pick(b.dataset.box);
  });
  document.querySelectorAll('.fates button').forEach((b) => b.addEventListener('click', () => fate(b.dataset.fate)));
  document.querySelectorAll('dialog').forEach((d) => d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-close]')) d.close(); }));
  $('stone').addEventListener('click', () => $('stone').close());
  $('hand').addEventListener('close', () => { held = null; });
  window.addEventListener('popstate', () => {
    const name = location.pathname.slice(1);
    if (name && NAME.test(name)) { who.value = name; spell(); knock(name); } else if (kitchen.dataset.door !== 'shut') shut();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && kitchen.dataset.door === 'open' && !document.querySelector('dialog[open]')) shut();
  });

  dress();
  spell();
  meet();
  const first = decodeURIComponent(location.pathname.slice(1));
  if (first && NAME.test(first)) { who.value = first; spell(); knock(first); }
  else if (matchMedia('(pointer: fine)').matches) who.focus({ preventScroll: true });
})();
