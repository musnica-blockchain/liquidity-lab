const NS = 'http://www.w3.org/2000/svg';
let count = 0;

const TANK = { top: 60, bottom: 260, h: 200 };
const COIN_X = 28;
const CASH_X = 226;
const W = 106;

function wave(id) {
  let d = `M-110 8`;
  for (let i = 0; i < 4; i++) {
    const x = -110 + i * 110;
    d += ` C${x + 27} 0 ${x + 28} 0 ${x + 55} 8 S${x + 83} 16 ${x + 110} 8`;
  }
  d += ` V400 H-110 Z`;
  return `<path class="wave" d="${d}"/>`;
}

export function createPool(host, opts = {}) {
  const id = `pool${++count}`;
  host.innerHTML = `
<svg class="pool-svg" viewBox="0 0 360 360" role="img" aria-label="${opts.label || 'The trading pool'}">
  <defs>
    <clipPath id="${id}c"><rect x="${COIN_X + 3}" y="${TANK.top + 3}" width="${W - 6}" height="${TANK.h - 6}" rx="11"/></clipPath>
    <clipPath id="${id}d"><rect x="${CASH_X + 3}" y="${TANK.top + 3}" width="${W - 6}" height="${TANK.h - 6}" rx="11"/></clipPath>
    <clipPath id="${id}b"><rect x="43" y="8" width="76" height="30" rx="7"/></clipPath>
    <clipPath id="${id}j"><rect x="243" y="302" width="76" height="48" rx="9"/></clipPath>
  </defs>
  <rect class="pipe" x="130" y="236" width="100" height="12" rx="4"/>
  <line class="stream stream-in" x1="58" y1="40" x2="58" y2="120"/>
  <line class="stream stream-out" x1="279" y1="262" x2="279" y2="304"/>
  <g clip-path="url(#${id}b)"><g class="liq coin bag-liq"><rect x="30" y="0" width="100" height="60"/></g></g>
  <rect class="glass" x="41" y="6" width="80" height="34" rx="8"/>
  <text class="tag" x="131" y="28">your coins</text>
  <g clip-path="url(#${id}c)"><g class="liq coin coin-liq" transform="translate(${COIN_X} 0)">${wave()}</g></g>
  <rect class="glass" x="${COIN_X}" y="${TANK.top}" width="${W}" height="${TANK.h}" rx="14"/>
  <g clip-path="url(#${id}d)"><g class="liq cash cash-liq" transform="translate(${CASH_X} 0)">${wave()}</g></g>
  <rect class="glass" x="${CASH_X}" y="${TANK.top}" width="${W}" height="${TANK.h}" rx="14"/>
  <text class="tank-name" x="81" y="84">coins</text>
  <text class="tank-name" x="279" y="84">dollars</text>
  <text class="price-tag" x="180" y="196">price</text>
  <text class="price-val" x="180" y="218"></text>
  <rect class="tap" x="272" y="258" width="14" height="8" rx="2"/>
  <g clip-path="url(#${id}j)"><g class="liq cash jar-liq"><rect x="236" y="0" width="100" height="60"/></g></g>
  <rect class="glass" x="241" y="300" width="80" height="52" rx="10"/>
  <text class="tag end" x="231" y="332">your cash</text>
</svg>`;
  const svg = host.querySelector('svg');
  const coin = svg.querySelector('.coin-liq');
  const cash = svg.querySelector('.cash-liq');
  const bag = svg.querySelector('.bag-liq');
  const jar = svg.querySelector('.jar-liq');
  const inStream = svg.querySelector('.stream-in');
  const outStream = svg.querySelector('.stream-out');
  const priceVal = svg.querySelector('.price-val');
  let surface = TANK.top + TANK.h * 0.6;
  let timer = null;

  function level(el, frac, x) {
    const f = Math.min(0.97, Math.max(0.03, frac));
    const y = TANK.bottom - 8 - (TANK.h - 10) * f;
    el.style.transform = `translate(${x}px, ${y}px)`;
    return y;
  }

  function update(s, fmtPrice) {
    surface = level(coin, (0.4 * s.T) / s.T0, COIN_X);
    level(cash, (0.4 * s.C) / s.C0, CASH_X);
    inStream.setAttribute('y2', String(surface + 6));
    const b = Math.max(0, Math.min(1, s.bag / s.bag0));
    bag.style.transform = `translateY(${8 + 30 * (1 - b)}px)`;
    const j = Math.max(0, Math.min(1, s.cash / s.level.goal));
    jar.style.transform = `translateY(${302 + 48 * (1 - j)}px)`;
    if (fmtPrice) priceVal.textContent = fmtPrice(s.C / s.T);
  }

  function pour() {
    svg.classList.remove('pouring');
    void svg.getBoundingClientRect();
    svg.classList.add('pouring');
    clearTimeout(timer);
    timer = setTimeout(() => svg.classList.remove('pouring'), 900);
  }

  return { update, pour, svg };
}
