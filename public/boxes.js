// The containers, drawn by hand in SVG. What is inside takes the colour of the
// language; how far gone it is shows as spots, fur, cobwebs or frost.
(function () {
  const FOOD = {
    JavaScript: '#e9d44c', TypeScript: '#4b86c9', Python: '#4a7fb0', Rust: '#d39a70', Go: '#3bb6d6',
    HTML: '#e0603c', CSS: '#7e5bb0', Java: '#b98032', Kotlin: '#a483ef', C: '#8a8f94', 'C++': '#e5668f',
    'C#': '#3f9a3a', Shell: '#93cf62', Ruby: '#9c2f33', PHP: '#6873ad', Swift: '#ee6a4a', Dart: '#2fb3aa',
    Elixir: '#80589a', 'Jupyter Notebook': '#de7a3a', Dockerfile: '#55707a', Vue: '#4bb583', Lua: '#3a3f9a',
  };
  const LIDS = ['#e8604c', '#3f9fb5', '#f2b63c', '#6aa86b', '#d9739a', '#5b7bd0'];

  const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

  // Height of what is inside, for see-through containers: top y of the food.
  const level = (fill, top, bottom) => bottom - (bottom - top) * [0.2, 0.2, 0.42, 0.68, 0.9][fill || 2];

  const glass = 'fill="rgba(240,249,252,.62)" stroke="#9fb3bd" stroke-width="1.6"';
  const shine = (x, y, h) => `<path d="M${x} ${y}v${h}" stroke="rgba(255,255,255,.85)" stroke-width="3" stroke-linecap="round"/>`;

  const SHAPES = {
    tub(f, lid, y) {
      return `<clipPath id="C"><path d="M20 32h60l-7 62a3 3 0 0 1-3 2H30a3 3 0 0 1-3-2z"/></clipPath>
        <path d="M20 32h60l-7 62a3 3 0 0 1-3 2H30a3 3 0 0 1-3-2z" ${glass}/>
        <rect x="10" y="${level(f, 38, 96)}" width="80" height="70" fill="${y}" clip-path="url(#C)" opacity=".92"/>
        <rect x="15" y="23" width="70" height="11" rx="4.5" fill="${lid}"/><rect x="15" y="30" width="70" height="4" rx="2" fill="rgba(0,0,0,.14)"/>
        ${shine(30, 42, 40)}`;
    },
    bento(f, lid, y) {
      return `<clipPath id="C"><rect x="10" y="46" width="80" height="50" rx="7"/></clipPath>
        <rect x="10" y="46" width="80" height="50" rx="7" ${glass}/>
        <rect x="6" y="${level(f, 52, 96)}" width="90" height="60" fill="${y}" clip-path="url(#C)" opacity=".92"/>
        <rect x="6" y="36" width="88" height="13" rx="5" fill="${lid}"/>
        <rect x="2" y="40" width="8" height="16" rx="3" fill="${lid}"/><rect x="90" y="40" width="8" height="16" rx="3" fill="${lid}"/>
        <rect x="6" y="45" width="88" height="4" rx="2" fill="rgba(0,0,0,.14)"/>${shine(20, 56, 28)}`;
    },
    jar(f, lid, y) {
      return `<clipPath id="C"><path d="M26 42q0-10 8-10h32q8 0 8 10v46q0 8-8 8H34q-8 0-8-8z"/></clipPath>
        <path d="M26 42q0-10 8-10h32q8 0 8 10v46q0 8-8 8H34q-8 0-8-8z" ${glass}/>
        <rect x="20" y="${level(f, 40, 96)}" width="60" height="70" fill="${y}" clip-path="url(#C)" opacity=".92"/>
        <rect x="28" y="18" width="44" height="15" rx="3" fill="#d2a546"/><path d="M28 23h44M28 28h44" stroke="#a97f2a" stroke-width="1.4"/>
        ${shine(34, 46, 36)}`;
    },
    takeaway(f, lid, y) {
      return `<path d="M25 38Q50-2 75 38" fill="none" stroke="#8d979c" stroke-width="2"/>
        <path d="M20 36h60l-9 58a3 3 0 0 1-3 2H32a3 3 0 0 1-3-2z" fill="#fbf9f1" stroke="#cfc9b8" stroke-width="1.6"/>
        <path d="M20 36l13-12h34l13 12z" fill="#f1eee2" stroke="#cfc9b8" stroke-width="1.6"/>
        <circle cx="50" cy="66" r="13" fill="none" stroke="${y}" stroke-width="3"/><path d="M42 66h16M50 58v16" stroke="${y}" stroke-width="3" stroke-linecap="round"/>`;
    },
    pizza(f, lid, y) {
      return `<path d="M6 74h88v20a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z" fill="#d6ad76" stroke="#b08a57" stroke-width="1.6"/>
        <path d="M6 74l6-8h76l6 8z" fill="#e3bf8c" stroke="#b08a57" stroke-width="1.6"/>
        <path d="M6 82h88" stroke="#b08a57" stroke-width="1.2"/><circle cx="70" cy="88" r="4" fill="rgba(120,80,30,.28)"/>
        <rect x="18" y="84" width="22" height="7" rx="2" fill="${y}" opacity=".85"/>`;
    },
    foil(f, lid, y) {
      return `<ellipse cx="50" cy="91" rx="44" ry="5.5" fill="#fbfbf8" stroke="#cfd4d6" stroke-width="1.4"/>
        <path d="M10 90Q12 54 50 50q38 4 40 40z" fill="#cfd6da" stroke="#9aa5ab" stroke-width="1.6"/>
        <path d="M22 86l8-22 9 18 8-26 9 24 8-16 10 22" fill="none" stroke="#f4f7f8" stroke-width="1.8" stroke-linejoin="round"/>
        <path d="M30 88l6-12M62 88l5-14" stroke="#8f9aa0" stroke-width="1.2"/>`;
    },
    pot(f, lid, y) {
      return `<rect x="4" y="56" width="14" height="7" rx="3.5" fill="#23272a"/><rect x="82" y="56" width="14" height="7" rx="3.5" fill="#23272a"/>
        <rect x="16" y="48" width="68" height="48" rx="9" fill="#33393d"/>
        <rect x="12" y="40" width="76" height="11" rx="5.5" fill="#444b50"/><circle cx="50" cy="35" r="6" fill="${lid}"/>
        <path d="M24 56v30" stroke="rgba(255,255,255,.22)" stroke-width="3" stroke-linecap="round"/>
        <rect x="16" y="78" width="68" height="6" fill="${y}" opacity=".55"/>`;
    },
    tin(f, lid, y) {
      return `<rect x="26" y="36" width="48" height="60" rx="4" fill="#c3cacd" stroke="#8f989c" stroke-width="1.6"/>
        <rect x="26" y="48" width="48" height="34" fill="${y}"/><rect x="34" y="58" width="32" height="13" rx="2" fill="rgba(255,255,255,.8)"/>
        <path d="M26 42h48M26 88h48" stroke="#8f989c" stroke-width="1.2"/>
        <ellipse cx="50" cy="36" rx="24" ry="4.5" fill="#dfe4e6" stroke="#8f989c" stroke-width="1.4"/>
        <path d="M72 35q10-14-8-20" fill="none" stroke="#8f989c" stroke-width="1.6"/><ellipse cx="60" cy="14" rx="13" ry="3.6" fill="#dfe4e6" stroke="#8f989c" stroke-width="1.4" transform="rotate(-18 60 14)"/>`;
    },
    bottle(f, lid, y) {
      return `<clipPath id="C"><path d="M38 96V54q0-8 6-12V24h12v18q6 4 6 12v42z"/></clipPath>
        <path d="M38 96V54q0-8 6-12V24h12v18q6 4 6 12v42z" fill="rgba(215,240,225,.7)" stroke="#86ab97" stroke-width="1.6"/>
        <rect x="30" y="${level(f, 46, 96)}" width="40" height="60" fill="${y}" clip-path="url(#C)" opacity=".9"/>
        <rect x="43" y="14" width="14" height="11" rx="2.5" fill="#b98958"/>${shine(43, 58, 28)}`;
    },
    carton(f, lid, y) {
      return `<path d="M28 42h44v52a2 2 0 0 1-2 2H30a2 2 0 0 1-2-2z" fill="#fbfaf4" stroke="#c9c4b4" stroke-width="1.6"/>
        <path d="M28 42l14-18h16l14 18z" fill="#efece0" stroke="#c9c4b4" stroke-width="1.6"/><rect x="42" y="17" width="16" height="8" rx="1.5" fill="#e4e0d2" stroke="#c9c4b4" stroke-width="1.4"/>
        <rect x="28" y="58" width="44" height="22" fill="${y}"/><circle cx="50" cy="69" r="7" fill="rgba(255,255,255,.85)"/>`;
    },
    flask(f, lid, y) {
      return `<clipPath id="C"><path d="M42 22h16v24l24 44q3 6-4 6H22q-7 0-4-6l24-44z"/></clipPath>
        <path d="M42 22h16v24l24 44q3 6-4 6H22q-7 0-4-6l24-44z" ${glass}/>
        <rect x="10" y="${level(f, 50, 96)}" width="80" height="60" fill="${y}" clip-path="url(#C)" opacity=".9"/>
        <rect x="39" y="17" width="22" height="6" rx="3" fill="#9fb3bd"/>
        <circle cx="44" cy="84" r="3" fill="rgba(255,255,255,.6)"/><circle cx="57" cy="78" r="2" fill="rgba(255,255,255,.6)"/>`;
    },
    casserole(f, lid, y) {
      return `<rect x="2" y="66" width="12" height="7" rx="3.5" fill="#d8cfbd"/><rect x="86" y="66" width="12" height="7" rx="3.5" fill="#d8cfbd"/>
        <path d="M10 64h80l-6 28a4 4 0 0 1-4 4H20a4 4 0 0 1-4-4z" fill="#f1eadb" stroke="#cbbfa6" stroke-width="1.6"/>
        <path d="M14 74h72" stroke="${y}" stroke-width="5"/>
        <path d="M12 64q38-34 76 0z" fill="rgba(240,249,252,.62)" stroke="#9fb3bd" stroke-width="1.6"/><circle cx="50" cy="44" r="5" fill="${lid}"/>`;
    },
    bowl(f, lid, y) {
      return `<path d="M12 58h76q-3 38-38 38T12 58z" fill="#f6f1e7" stroke="#cbbfa6" stroke-width="1.6"/>
        <ellipse cx="50" cy="58" rx="38" ry="8" fill="${y}" stroke="#cbbfa6" stroke-width="1.6"/>
        <path d="M14 58q36-16 72 0" fill="rgba(255,255,255,.4)" stroke="rgba(255,255,255,.9)" stroke-width="1.4"/>
        <path d="M16 70q34 10 68 0" fill="none" stroke="#5f8fc4" stroke-width="2.4"/>`;
    },
  };
  SHAPES.lunchbox = SHAPES.bento;

  // What time does to food.
  const TIME = {
    turning: () => `<g class="spots"><circle cx="40" cy="60" r="3.4" fill="#7c8a4e"/><circle cx="58" cy="70" r="2.4" fill="#7c8a4e"/><circle cx="48" cy="78" r="1.8" fill="#6c7a44"/></g>`,
    fuzzy: () => {
      const patch = (x, y, r, c) => `<g><circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>${Array.from({ length: 12 }, (_, k) => {
        const t = (k / 12) * Math.PI * 2; const x1 = x + Math.cos(t) * r * 0.9; const y1 = y + Math.sin(t) * r * 0.9;
        return `<path d="M${x1.toFixed(1)} ${y1.toFixed(1)}l${(Math.cos(t) * 2.6).toFixed(1)} ${(Math.sin(t) * 2.6).toFixed(1)}" stroke="${c}" stroke-width="1.1" stroke-linecap="round"/>`;
      }).join('')}<circle cx="${x - r * 0.25}" cy="${y - r * 0.25}" r="${r * 0.32}" fill="rgba(255,255,255,.45)"/></g>`;
      return `<g class="fur">${patch(36, 40, 7, '#8fa58a')}${patch(56, 36, 9, '#9db7c0')}${patch(68, 46, 5.5, '#8fa58a')}${patch(46, 52, 4.5, '#c9d6cf')}</g>
      <g class="flies" fill="#2b2b2b"><g><circle cx="24" cy="16" r="1.9"/><path d="M24 16l-4-3M24 16l4-3" stroke="#6b6b6b" stroke-width="1.2" stroke-linecap="round"/></g>
        <g><circle cx="78" cy="10" r="1.9"/><path d="M78 10l-4-3M78 10l4-3" stroke="#6b6b6b" stroke-width="1.2" stroke-linecap="round"/></g>
        <g><circle cx="54" cy="6" r="1.6"/><path d="M54 6l-3.4-2.6M54 6l3.4-2.6" stroke="#6b6b6b" stroke-width="1.1" stroke-linecap="round"/></g></g>`;
    },
    fossil: () => {
      // a corner web: threads out from one point, rings across them, and a spider on a line
      const o = [2, 8]; const ends = [[44, 8], [42, 24], [34, 38], [20, 46], [4, 48]];
      const spokes = ends.map(([x, y]) => `M${o[0]} ${o[1]}L${x} ${y}`).join('');
      const ring = (f) => `M${ends.map(([x, y]) => `${(o[0] + (x - o[0]) * f).toFixed(1)} ${(o[1] + (y - o[1]) * f).toFixed(1)}`).join('Q')}`
        .replace(/Q([^Q]+)Q/g, 'L$1L').replaceAll('Q', 'L');
      return `<g class="web" fill="none" stroke="rgba(110,105,96,.85)" stroke-width="1" stroke-linecap="round"><path d="${spokes}"/><path d="${ring(0.38)}"/><path d="${ring(0.66)}"/><path d="${ring(0.94)}"/>
        <path d="M30 31v12"/></g><g fill="#3a3530"><circle cx="30" cy="45" r="2.6"/><path d="M30 45l-4-2M30 45l4-2M30 45l-4 2.4M30 45l4 2.4" stroke="#3a3530" stroke-width=".9" stroke-linecap="round"/></g>
      <path d="M56 54l-4 10 7 7-5 12" fill="none" stroke="rgba(70,60,50,.5)" stroke-width="1.3"/>`;
    },
    frozen: () => `<rect x="4" y="14" width="92" height="84" rx="10" fill="rgba(214,238,250,.42)"/>
      <g fill="#fff" opacity=".9">${[[22, 50], [70, 44], [36, 76], [62, 84], [82, 68], [18, 84], [48, 58]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.7"/>`).join('')}</g>
      <g fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity=".95"><path d="M28 24v10M23 29h10M24.5 25.5l7 7M31.5 25.5l-7 7"/><path d="M76 30v8M72 34h8M73.2 31.2l5.6 5.6M78.8 31.2l-5.6 5.6"/></g>`,
  };

  let n = 0;
  function draw(item) {
    const shape = SHAPES[item.container] || SHAPES.tub;
    const h = hash(item.name);
    const lid = LIDS[h % LIDS.length];
    const food = FOOD[item.language] || '#c9ad82';
    n += 1;
    // clip-path ids must be unique on the page
    const body = shape(item.fill || 2, lid, food).replaceAll('id="C"', `id="C${n}"`).replaceAll('url(#C)', `url(#C${n})`);
    const time = TIME[item.state] ? TIME[item.state]() : '';
    return `<svg class="ware ${item.container} is-${item.state}" viewBox="0 0 100 100" aria-hidden="true">${body}${time}</svg>`;
  }

  // Colourful plastic letters for the door.
  const PLASTIC = ['#e9503f', '#f3b52f', '#3f8fd0', '#4fae5b', '#e8793a', '#9461c9', '#e05a9c'];
  function letter(ch, i) {
    const h = hash(ch + i);
    const tilt = ((h % 13) - 6) * 1.3;
    const lift = ((h >>> 4) % 7) - 3;
    return `<b data-ch="${ch}" style="--c:${PLASTIC[(h >>> 2) % PLASTIC.length]};--t:${tilt}deg;--y:${lift}px">${ch === '-' ? '–' : ch}</b>`;
  }

  window.Boxes = { draw, letter, hash };
})();
