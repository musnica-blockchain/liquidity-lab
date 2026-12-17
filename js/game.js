import {
  LEVELS,
  SCREEN_USD,
  TOTAL_TICKS,
  TPS,
  POOL_FEE,
  SLIPPAGES,
  STRATEGIES,
  createGame,
  levelById,
  price,
  quoteFor,
  requestSell,
  screenValue,
  setSlippage,
  simulate,
  step
} from './engine.js';
import { createPool } from './pool.js';
import { createChart } from './chart.js';

const $ = id => document.getElementById(id);
const STORE_KEY = 'liquidity-lab-v1';
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

const usd = v => `${v < 0 ? '−' : ''}$${Math.round(Math.abs(v)).toLocaleString('en-US')}`;
const pct = (v, d = 0) => `${(v * 100).toFixed(d)}%`;
const signed = v => `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v * 100))}%`;

function tokens(n) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(n >= 1e10 ? 0 : 1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}K`;
  return Math.round(n).toLocaleString('en-US');
}

function fullTokens(n) {
  return Math.round(n).toLocaleString('en-US');
}

function money(p) {
  if (p >= 1) return `$${p.toFixed(2)}`;
  const digits = Math.max(2, 2 - Math.floor(Math.log10(p)));
  return `$${p.toFixed(Math.min(8, digits))}`;
}

function clock(tick) {
  const left = Math.max(0, Math.ceil((TOTAL_TICKS - tick) / TPS));
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
}

function stamp(tick) {
  const sec = Math.floor(tick / TPS);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

function load() {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY)) || { best: {} };
  } catch {
    return { best: {} };
  }
}

function save(data) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(data));
  } catch {}
}

const store = load();
const BLURB = {
  1: 'Lots of cash in the pool. Learn how one sale moves the price.',
  2: 'A thinner pool, and holders who panic when the price drops fast.',
  3: 'A tiny pool and a bot that jumps in front of your sales.'
};
const NEW_RULE = {
  1: 'Watch the tanks: each sale pours your coins in and takes dollars out.',
  2: 'New here: when the price drops fast, other holders panic and sell too.',
  3: 'New here: a bot. Your max slippage is how much it can take from each sale.'
};

let game = null;
let current = { level: 1, seed: 1 };
let share = 0.25;
let raf = 0;
let lastTime = 0;
let acc = 0;
let paused = false;
let seenEvents = 0;
let lastQuoteTick = -1;

const playPool = createPool($('playPool'), { label: 'Trading pool' });
const heroPool = createPool($('heroPool'), { label: 'A trading pool' });
const chart = createChart($('chart'));
const resultChart = createChart($('resultChart'));

function randomSeed() {
  return 1 + Math.floor(Math.random() * 999999);
}

function show(id) {
  for (const el of document.querySelectorAll('.screen')) el.hidden = el.id !== id;
  document.querySelector('.bar-game').hidden = id !== 'play';
  document.body.dataset.screen = id;
  if (id !== 'play') cancelAnimationFrame(raf);
  if (id === 'home') startHero();
  else stopHero();
  window.scrollTo(0, 0);
}

function renderLevels() {
  const list = $('levelList');
  list.innerHTML = '';
  for (const L of LEVELS) {
    const best = store.best[L.id];
    const li = document.createElement('li');
    li.className = 'level-row';
    const met = best && best >= L.goal;
    li.innerHTML = `
      <span class="level-no">${L.id}</span>
      <div class="level-info">
        <h3>${L.name} <span class="coin-name">${L.coin}</span></h3>
        <p>${BLURB[L.id]}</p>
      </div>
      <div class="level-score">
        <span class="label">Goal ${usd(L.goal)}</span>
        <strong class="num ${met ? 'met' : ''}">${best ? `Best ${usd(best)}` : 'Not played yet'}</strong>
      </div>
      <button class="btn ${L.id === nextLevel() ? 'btn-primary' : ''}" type="button" data-level="${L.id}">Play ${L.name.toLowerCase()}</button>`;
    list.appendChild(li);
  }
}

function nextLevel() {
  for (const L of LEVELS) if (!(store.best[L.id] >= L.goal)) return L.id;
  return 3;
}

function openBrief(levelId, seed) {
  const L = levelById(levelId);
  current = { level: L.id, seed: seed || randomSeed() };
  const g = createGame(L.id, current.seed);
  $('briefStep').textContent = `Market ${L.id} of ${LEVELS.length}`;
  $('briefTitle').textContent = `${L.name}: ${L.coin}`;
  $('briefText').textContent = `You hold ${fullTokens(g.bag0)} ${L.coin}, a made-up coin. You need the cash today: whatever is not sold when the clock hits zero gets sold in one go.`;
  $('briefFacts').innerHTML = `
    <div><dt>Wallet shows</dt><dd class="num">${usd(SCREEN_USD)}</dd></div>
    <div><dt>Cash in the pool</dt><dd class="num">${usd(g.C0)}</dd></div>
    <div><dt>Time</dt><dd class="num">60 seconds</dd></div>`;
  $('briefNew').textContent = NEW_RULE[L.id];
  $('briefGoal').innerHTML = `Goal: keep <strong class="num">${usd(L.goal)}</strong>`;
  history.replaceState(null, '', `#m=${L.id}-${current.seed}`);
  show('brief');
  $('startBtn').focus({ preventScroll: true });
}

function buildSlippage() {
  const box = $('slipGroup');
  box.innerHTML = '';
  for (const v of SLIPPAGES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.dataset.slip = String(v);
    b.textContent = pct(v);
    box.appendChild(b);
  }
}

function syncSlippage() {
  for (const b of $('slipGroup').querySelectorAll('button')) {
    b.setAttribute('aria-checked', String(Number(b.dataset.slip) === game.slippage));
  }
}

function syncAmount() {
  for (const b of $('amountGroup').querySelectorAll('button')) {
    b.setAttribute('aria-checked', String(Number(b.dataset.share) === share));
  }
  lastQuoteTick = -1;
  if (game) renderQuote();
}

function start() {
  const L = levelById(current.level);
  game = createGame(L.id, current.seed);
  seenEvents = 0;
  lastQuoteTick = -1;
  paused = false;
  chart.reset();
  $('feed').innerHTML = '';
  $('barLevel').textContent = `${L.name}: ${L.coin}`;
  $('slipBox').hidden = !L.bot;
  if (L.bot) syncSlippage();
  $('goalNote').textContent = `goal ${usd(L.goal)}`;
  const mark = $('goalMark');
  mark.style.left = '100%';
  show('play');
  chart.size();
  render();
  lastTime = performance.now();
  acc = 0;
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(loop);
  $('sellBtn').focus({ preventScroll: true });
}

function loop(now) {
  raf = requestAnimationFrame(loop);
  if (paused) {
    lastTime = now;
    return;
  }
  acc += Math.min(250, now - lastTime);
  lastTime = now;
  const dt = 1000 / TPS;
  let moved = false;
  while (acc >= dt && !game.done) {
    step(game);
    acc -= dt;
    moved = true;
  }
  if (moved) render();
  if (game.done) {
    cancelAnimationFrame(raf);
    setTimeout(showResult, 700);
  }
}

function renderQuote() {
  const L = game.level;
  const amount = game.bag * share;
  const btn = $('sellBtn');
  if (game.pending) {
    btn.disabled = true;
    btn.textContent = 'Sending…';
    $('quote').textContent = `Selling ${tokens(game.pending.tokens)} ${L.coin}. You asked for at least ${usd(game.pending.minOut)}.`;
    return;
  }
  if (game.bag <= 0 || game.done) {
    btn.disabled = true;
    btn.textContent = game.done ? 'Done' : 'Bag empty';
    $('quote').textContent = game.done ? '' : 'All sold. Wait for the clock.';
    return;
  }
  btn.disabled = false;
  btn.textContent = `Sell ${tokens(amount)} ${L.coin}`;
  const q = quoteFor(game, amount);
  const botNote = L.bot ? ` A bot can take up to ${pct(game.slippage)} of it.` : '';
  $('quote').innerHTML = `You get about <strong class="num">${usd(q.out)}</strong>. Price drops <strong class="num">${pct(q.impact, q.impact < 0.1 ? 1 : 0)}</strong>.${botNote}`;
}

function eventText(e, coin) {
  switch (e.kind) {
    case 'you':
      return `You sold ${tokens(e.tokens)} ${coin} for ${usd(e.usd)}. Price ${signed(-e.impact)}.`;
    case 'bot':
      return `A bot sold just before you and bought back after. It took ${usd(e.usd)}.`;
    case 'fail':
      return `Sale cancelled: the price moved more than your ${pct(e.slippage)} limit. Nothing sold.`;
    case 'panic':
      return `Another holder panicked and sold ${tokens(e.tokens)} ${coin}. Price ${signed(-e.impact)}.`;
    case 'whale':
      return `A big buyer came in. Price ${signed(e.impact)}.`;
    case 'recover':
      return `Buyers came back. Price ${signed(e.impact)} from the low.`;
    case 'dump':
      return `Time is up. The rest sold in one go for ${usd(e.usd)}. Price ${signed(-e.impact)}.`;
    default:
      return '';
  }
}

function renderFeed() {
  const feed = $('feed');
  const coin = game.level.coin;
  while (seenEvents < game.events.length) {
    const e = game.events[seenEvents++];
    const li = document.createElement('li');
    li.className = `ev ev-${e.kind}`;
    li.innerHTML = `<time class="num">${stamp(e.t)}</time><span>${eventText(e, coin)}</span>`;
    feed.prepend(li);
    if (e.kind === 'you') playPool.pour();
  }
  while (feed.children.length > 4) feed.lastChild.remove();
}

function render() {
  const g = game;
  const L = g.level;
  const p = price(g);
  $('clock').textContent = clock(g.tick);
  $('clock').classList.toggle('late', TOTAL_TICKS - g.tick <= 10 * TPS);
  $('priceNow').textContent = money(p);
  const d = p / g.p0 - 1;
  const delta = $('priceDelta');
  delta.textContent = signed(d);
  delta.classList.toggle('down', d < -0.005);
  delta.classList.toggle('up', d > 0.005);
  $('bagNow').textContent = `${tokens(g.bag + (g.pending ? g.pending.tokens : 0))} ${L.coin}`;
  $('bagWorth').textContent = `wallet shows ${usd(screenValue(g) + (g.pending ? g.pending.tokens * p : 0))}`;
  $('cashNow').textContent = usd(Math.max(0, g.cash));
  $('goalFill').style.width = `${Math.min(100, (Math.max(0, g.cash) / L.goal) * 100)}%`;
  playPool.update(g, money);
  chart.draw(g);
  renderFeed();
  if (g.tick !== lastQuoteTick) {
    lastQuoteTick = g.tick;
    renderQuote();
  }
}

function sell() {
  if (!game || game.done || document.body.dataset.screen !== 'play') return;
  if (requestSell(game, game.bag * share)) {
    lastQuoteTick = -1;
    render();
  }
}

function lessonsFor(r, s) {
  const L = s.level;
  const out = [];
  if (r.finalDump && r.finalDump.share > 0.05) {
    out.push(`The clock ran out with ${pct(r.finalDump.share)} of your bag left. It sold in one go and pushed the price down ${pct(r.finalDump.impact)}.`);
  }
  if (r.botTake > 50) {
    out.push(`Bots took ${usd(r.botTake)}. Your max slippage was ${pct(s.slippage)}, so that is how much room they had on every sale. Try 1%.`);
  }
  if (r.fails > 0) {
    out.push(`${r.fails} ${r.fails === 1 ? 'sale was' : 'sales were'} cancelled because the price moved past your limit before it went through.`);
  }
  if (r.biggest && !r.biggest.forced && r.biggest.impact > 0.08) {
    out.push(`Your biggest sale (${tokens(r.biggest.tokens)} ${L.coin}) moved the price down ${pct(r.biggest.impact)} by itself. Smaller pieces move it less.`);
  }
  if (r.panics > 0) {
    out.push(`Sharp drops scared other holders ${r.panics} ${r.panics === 1 ? 'time' : 'times'}. Their selling pushed the price down before your next sale.`);
  }
  const recoveries = s.events.filter(e => e.kind === 'recover').length;
  if (recoveries > 1 && out.length < 3) {
    out.push(`Buyers came back ${recoveries} times after your sales. Waiting between sales lets the price recover.`);
  }
  if (r.sales <= 1 && !r.finalDump && out.length < 3) {
    out.push(`You sold everything in one sale. In a pool this size, that alone cost ${usd(r.priceLoss)}.`);
  }
  if (!out.length) out.push('Clean selling: small pieces, with time for buyers to come back in between.');
  return out.slice(0, 3);
}

function showResult() {
  const s = game;
  const r = s.result;
  const L = s.level;
  const prev = store.best[L.id] || 0;
  if (r.kept > prev) store.best[L.id] = Math.round(r.kept);
  save(store);
  const patient = simulate(L.id, s.seed, STRATEGIES.patient).result;
  const dump = simulate(L.id, s.seed, STRATEGIES.dump).result;
  $('resultKicker').textContent = r.goalMet
    ? `${L.name}: goal reached${r.kept > prev && prev ? ', new best' : ''}`
    : `${L.name}: ${usd(L.goal - r.kept)} short of the goal`;
  $('resultTitle').innerHTML = `You kept <span class="num">${usd(r.kept)}</span>`;
  $('resultSub').textContent = `of the ${usd(SCREEN_USD)} your wallet showed. That is ${pct(r.pct, 1)}.`;
  const parts = [
    { key: 'kept', label: 'You kept', v: Math.max(0, r.kept) },
    { key: 'drop', label: 'Lost to the falling price', v: r.priceLoss },
    { key: 'bots', label: 'Taken by bots', v: r.botTake },
    { key: 'fees', label: 'Pool and network fees', v: r.fees }
  ].filter(p => p.v > 0.5);
  $('split').innerHTML = parts.map(p => `<span class="seg seg-${p.key}" style="flex-grow:${p.v}"></span>`).join('');
  $('splitLegend').innerHTML = parts.map(p => `<li><i class="dot seg-${p.key}"></i><span>${p.label}</span><strong class="num">${usd(p.v)}</strong></li>`).join('');
  const rows = [
    { name: 'You', note: `${r.sales} ${r.sales === 1 ? 'sale' : 'sales'}`, v: r.kept, you: true },
    { name: 'Patient seller', note: '12 equal sales, one every 5 seconds', v: patient.kept },
    { name: 'Sold all at once', note: 'one sale at the start', v: dump.kept }
  ];
  $('versus').innerHTML = rows
    .map(
      x => `<li class="${x.you ? 'you' : ''}">
        <div class="vs-head"><span>${x.name}</span><strong class="num">${usd(x.v)}</strong></div>
        <div class="vs-bar"><span style="width:${Math.max(2, (x.v / SCREEN_USD) * 100)}%"></span><i style="left:${(L.goal / SCREEN_USD) * 100}%"></i></div>
        <span class="vs-note">${x.note}</span>
      </li>`
    )
    .join('');
  $('lessons').innerHTML = lessonsFor(r, s).map(t => `<li>${t}</li>`).join('');
  renderMaths(r, s);
  $('maths').open = false;
  const nextId = L.id < LEVELS.length ? L.id + 1 : null;
  $('nextBtn').hidden = !nextId;
  $('nextBtn').textContent = nextId ? `Next: ${levelById(nextId).name.toLowerCase()}` : '';
  $('copied').textContent = '';
  show('result');
  resultChart.reset();
  resultChart.size();
  resultChart.draw(s, true);
  $('againBtn').focus({ preventScroll: true });
}

function renderMaths(r, s) {
  const b = r.biggest;
  const coin = s.level.coin;
  if (!b) {
    $('mathsBody').innerHTML = '<p>No sale happened this round.</p>';
    return;
  }
  const k = b.Cbefore * b.Tbefore;
  const eff = b.tokens * (1 - POOL_FEE);
  const newT = b.Tbefore + eff;
  const newC = k / newT;
  const got = b.Cbefore - newC;
  const p1 = b.Cbefore / b.Tbefore;
  const p2 = newC / (b.Tbefore + b.tokens);
  $('mathsBody').innerHTML = `
    <ol class="steps">
      <li>Before the sale the pool held <strong class="num">${fullTokens(b.Tbefore)} ${coin}</strong> and <strong class="num">${usd(b.Cbefore)}</strong>. Price = dollars ÷ coins = <strong class="num">${money(p1)}</strong>.</li>
      <li>You sold <strong class="num">${fullTokens(b.tokens)} ${coin}</strong>. ${pct(POOL_FEE, 1)} stays in the pool as a fee, so <strong class="num">${fullTokens(eff)}</strong> are swapped.</li>
      <li>Coins × dollars must stay the same: <span class="num">${fullTokens(b.Tbefore)} × ${fullTokens(b.Cbefore)} = ${k.toExponential(3).replace('e+', ' × 10^')}</span>.</li>
      <li>With <strong class="num">${fullTokens(newT)}</strong> coins in the swap, the dollar tank must drop to <strong class="num">${usd(newC)}</strong>.</li>
      <li>So you got <strong class="num">${usd(got)}</strong>, not the <strong class="num">${usd(b.tokens * p1)}</strong> your wallet showed for those coins. The new price is <strong class="num">${money(p2)}</strong> (${signed(p2 / p1 - 1)}).</li>
    </ol>
    ${b.botTake > 0 ? `<p>A bot sold first, so the pool above is the one you met after the bot. It took ${usd(b.botTake)} of this sale.</p>` : ''}
    ${b.forced ? '<p>This was the forced sale when the clock ran out.</p>' : ''}`;
}

let heroGame = null;
let heroTimer = 0;

function startHero() {
  stopHero();
  heroGame = createGame(2, 7);
  heroPool.update(heroGame, money);
  if (reduced.matches) return;
  let n = 0;
  heroTimer = setInterval(() => {
    if (document.hidden) return;
    if (!heroGame || heroGame.done || heroGame.tick > 420) heroGame = createGame(2, 7 + (++n % 5));
    if (heroGame.tick % 40 === 5) {
      requestSell(heroGame, heroGame.bag0 * 0.12);
    }
    const before = heroGame.events.length;
    step(heroGame);
    if (heroGame.events.slice(before).some(e => e.kind === 'you')) heroPool.pour();
    heroPool.update(heroGame, money);
  }, 100);
}

function stopHero() {
  clearInterval(heroTimer);
  heroTimer = 0;
}

function resultText() {
  const r = game.result;
  const L = game.level;
  return `I kept ${usd(r.kept)} of ${usd(SCREEN_USD)} (${pct(r.pct, 1)}) selling a made-up ${L.name.toLowerCase()} coin in Liquidity Lab. Try the same market: ${location.origin}${location.pathname}#m=${L.id}-${game.seed}`;
}

document.addEventListener('click', e => {
  const t = e.target.closest('button, a');
  if (!t) return;
  if (t.dataset.go === 'home') {
    history.replaceState(null, '', location.pathname);
    renderLevels();
    show('home');
  } else if (t.dataset.level) {
    openBrief(Number(t.dataset.level));
  } else if (t.dataset.share) {
    share = Number(t.dataset.share);
    syncAmount();
  } else if (t.dataset.slip && game) {
    setSlippage(game, Number(t.dataset.slip));
    syncSlippage();
    lastQuoteTick = -1;
    renderQuote();
  }
});

$('playFirst').addEventListener('click', () => openBrief(nextLevel()));
$('startBtn').addEventListener('click', start);
$('sellBtn').addEventListener('click', sell);
$('againBtn').addEventListener('click', () => {
  start();
});
$('newBtn').addEventListener('click', () => openBrief(current.level));
$('nextBtn').addEventListener('click', () => openBrief(current.level + 1));
$('copyBtn').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(resultText());
    $('copied').textContent = 'Copied. Paste it anywhere.';
  } catch {
    $('copied').textContent = resultText();
  }
});

document.addEventListener('keydown', e => {
  if (document.body.dataset.screen !== 'play' || e.metaKey || e.ctrlKey || e.altKey) return;
  const n = Number(e.key);
  if (n >= 1 && n <= 4) {
    share = [0.1, 0.25, 0.5, 1][n - 1];
    syncAmount();
    e.preventDefault();
  } else if (e.key === ' ' || e.key === 'Enter') {
    e.preventDefault();
    sell();
  }
});

document.addEventListener('visibilitychange', () => {
  paused = document.hidden;
});

function fromHash() {
  const m = location.hash.match(/^#m=(\d)-(\d{1,7})$/);
  if (m && levelById(Number(m[1])).id === Number(m[1])) {
    openBrief(Number(m[1]), Number(m[2]));
    return true;
  }
  return false;
}

window.addEventListener('hashchange', () => {
  if (document.body.dataset.screen !== 'play') fromHash();
});

buildSlippage();
renderLevels();
if (!fromHash()) show('home');
