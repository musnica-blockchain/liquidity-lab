export const SCREEN_USD = 40000;
export const SECONDS = 60;
export const TPS = 10;
export const TOTAL_TICKS = SECONDS * TPS;
export const POOL_FEE = 0.003;
export const NETWORK_FEE = 0.1;
export const DELAY_TICKS = 3;
export const SLIPPAGES = [0.01, 0.03, 0.1];
const DRAWS = 12;
const PEAK_TICKS = 8 * TPS;

export const LEVELS = [
  {
    id: 1,
    name: 'Deep pool',
    coin: 'Kelp',
    price0: 0.04,
    bagRatio: 0.15,
    decay: 0.08,
    recover: 0.12,
    noise: 0.002,
    whale: 0.0015,
    panic: null,
    bot: false,
    slippage: 0.03,
    goal: 36000
  },
  {
    id: 2,
    name: 'Small coin',
    coin: 'Pebble',
    price0: 0.0125,
    bagRatio: 0.5,
    decay: 0.16,
    recover: 0.09,
    noise: 0.003,
    whale: 0.002,
    panic: { drop: 0.12, rate: 0.6, size: [0.03, 0.07] },
    bot: false,
    slippage: 0.03,
    goal: 32000
  },
  {
    id: 3,
    name: 'Memecoin',
    coin: 'Gizmo',
    price0: 0.00042,
    bagRatio: 1.2,
    decay: 0.22,
    recover: 0.08,
    noise: 0.005,
    whale: 0.003,
    panic: { drop: 0.1, rate: 0.9, size: [0.03, 0.08] },
    bot: true,
    slippage: 0.1,
    goal: 24000
  }
];

export function levelById(id) {
  return LEVELS.find(l => l.id === id) || LEVELS[0];
}

export function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(a, b) {
  return Math.sqrt(-2 * Math.log(a || 1e-12)) * Math.cos(2 * Math.PI * b);
}

export function quoteSell(C, T, tokens) {
  const eff = tokens * (1 - POOL_FEE);
  const out = (C * eff) / (T + eff);
  return { out, after: (C - out) / (T + tokens) };
}

export function quoteBuy(C, T, usd) {
  const eff = usd * (1 - POOL_FEE);
  const got = (T * eff) / (C + eff);
  return { got, after: (C + usd) / (T - got) };
}

export function price(s) {
  return s.C / s.T;
}

function poolSell(s, tokens) {
  const { out } = quoteSell(s.C, s.T, tokens);
  s.C -= out;
  s.T += tokens;
  return out;
}

function poolBuy(s, usd) {
  const { got } = quoteBuy(s.C, s.T, usd);
  s.C += usd;
  s.T -= got;
  return got;
}

export function createGame(levelId, seed, opts = {}) {
  const level = levelById(levelId);
  const bag = SCREEN_USD / level.price0;
  const T = bag / level.bagRatio;
  const C = T * level.price0;
  return {
    level,
    seed,
    rand: makeRng(seed),
    tick: 0,
    C,
    T,
    C0: C,
    T0: T,
    bag,
    bag0: bag,
    cash: 0,
    p0: level.price0,
    walk: 1,
    sold: 0,
    slippage: opts.slippage ?? level.slippage,
    botInventory: T * 0.5,
    history: [level.price0],
    marks: [],
    events: [],
    pending: null,
    lastPanic: -999,
    lastSaleTick: null,
    lowSinceSale: null,
    recoveredNoted: true,
    finalDump: null,
    stats: {
      fees: 0,
      netFees: 0,
      botTake: 0,
      sales: 0,
      fails: 0,
      panics: 0,
      panicTokens: 0,
      biggest: null,
      saleLog: []
    },
    done: false,
    result: null
  };
}

export function quoteFor(s, tokens) {
  const before = price(s);
  const q = quoteSell(s.C, s.T, tokens);
  return { out: q.out, after: q.after, impact: 1 - q.after / before };
}

export function screenValue(s) {
  return s.bag * price(s);
}

export function setSlippage(s, value) {
  if (SLIPPAGES.includes(value)) s.slippage = value;
}

export function requestSell(s, tokens) {
  if (s.done || s.pending) return false;
  const amount = Math.min(tokens, s.bag);
  if (!(amount > 0)) return false;
  const q = quoteSell(s.C, s.T, amount);
  s.bag -= amount;
  s.pending = {
    tokens: amount,
    quote: q.out,
    minOut: q.out * (1 - s.slippage),
    at: s.tick + DELAY_TICKS,
    slippage: s.slippage,
    asked: s.tick
  };
  return true;
}

function pushEvent(s, e) {
  s.events.push({ t: s.tick, ...e });
}

function frontRunOut(C, T, front, tokens) {
  const a = quoteSell(C, T, front);
  return quoteSell(C - a.out, T + front, tokens).out;
}

function sandwichSize(s, tokens, minOut) {
  const cap = s.botInventory;
  if (frontRunOut(s.C, s.T, cap, tokens) >= minOut) return cap;
  let lo = 0;
  let hi = cap;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (frontRunOut(s.C, s.T, mid, tokens) >= minOut) lo = mid;
    else hi = mid;
  }
  return lo;
}

function execute(s, pend) {
  const before = price(s);
  const plain = quoteSell(s.C, s.T, pend.tokens).out;
  s.cash -= NETWORK_FEE;
  s.stats.netFees += NETWORK_FEE;
  if (plain < pend.minOut) {
    s.bag += pend.tokens;
    s.stats.fails++;
    s.marks.push({ t: s.tick, kind: 'fail', p: before });
    pushEvent(s, { kind: 'fail', tokens: pend.tokens, slippage: pend.slippage });
    return;
  }
  let out;
  let botTake = 0;
  let Cb = s.C;
  let Tb = s.T;
  const front = s.level.bot ? sandwichSize(s, pend.tokens, pend.minOut) : 0;
  if (front > 0) {
    const botUsd = poolSell(s, front);
    const Cf = s.C;
    const Tf = s.T;
    out = poolSell(s, pend.tokens);
    const back = poolBuy(s, botUsd);
    const profitUsd = (back - front) * price(s);
    if (profitUsd < 5) {
      s.C = Cb;
      s.T = Tb;
      out = poolSell(s, pend.tokens);
    } else {
      s.botInventory += back - front;
      botTake = Math.max(0, plain - out);
      Cb = Cf;
      Tb = Tf;
    }
  } else {
    out = poolSell(s, pend.tokens);
  }
  const after = price(s);
  const impact = 1 - after / before;
  const fee = (out * POOL_FEE) / (1 - POOL_FEE);
  s.cash += out;
  s.sold += pend.tokens;
  s.stats.fees += fee;
  s.stats.botTake += botTake;
  s.stats.sales++;
  const sale = { t: s.tick, tokens: pend.tokens, usd: out, impact, priceBefore: before, priceAfter: after, botTake, Cbefore: Cb, Tbefore: Tb };
  s.stats.saleLog.push(sale);
  if (!s.stats.biggest || impact > s.stats.biggest.impact) s.stats.biggest = sale;
  s.marks.push({ t: s.tick, kind: 'you', p: after, impact, usd: out });
  pushEvent(s, { kind: 'you', tokens: pend.tokens, usd: out, impact });
  if (botTake > 0) {
    s.marks.push({ t: s.tick, kind: 'bot', p: after, usd: botTake });
    pushEvent(s, { kind: 'bot', usd: botTake, slippage: pend.slippage });
  }
  s.lastSaleTick = s.tick;
  s.lowSinceSale = after;
  s.recoveredNoted = false;
}

function peak(s) {
  let m = 0;
  const h = s.history;
  for (let i = Math.max(0, h.length - PEAK_TICKS); i < h.length; i++) if (h[i] > m) m = h[i];
  return m;
}

export function fairPrice(s) {
  return s.p0 * s.walk * Math.max(0.05, 1 - (s.level.decay * s.sold) / s.bag0);
}

export function step(s) {
  if (s.done) return;
  s.tick++;
  const r = new Array(DRAWS);
  for (let i = 0; i < DRAWS; i++) r[i] = s.rand();
  const L = s.level;
  s.walk *= Math.exp(0.0015 * gauss(r[0], r[1]));
  const fair = fairPrice(s);
  const gap = (fair - price(s)) / fair;
  const flow = (L.recover * s.C * Math.abs(gap) * (0.5 + r[2])) / TPS;
  if (gap > 0) poolBuy(s, flow);
  else if (gap < 0) poolSell(s, flow / price(s));
  if (r[3] < 0.5) {
    const size = Math.abs(gauss(r[4], r[5])) * L.noise * s.C;
    if (r[6] < 0.5) poolBuy(s, size);
    else poolSell(s, size / price(s));
  }
  if (r[7] < L.whale) {
    const usd = s.C * (0.03 + 0.04 * r[8]);
    const before = price(s);
    poolBuy(s, usd);
    s.marks.push({ t: s.tick, kind: 'whale', p: price(s) });
    pushEvent(s, { kind: 'whale', usd, impact: price(s) / before - 1 });
  }
  if (L.panic && s.tick - s.lastPanic > 15) {
    const drop = 1 - price(s) / peak(s);
    if (drop > L.panic.drop) {
      const chance = (L.panic.rate * (1 + 4 * (drop - L.panic.drop))) / TPS;
      if (r[9] < chance) {
        const tokens = s.T * (L.panic.size[0] + (L.panic.size[1] - L.panic.size[0]) * r[10]);
        const before = price(s);
        poolSell(s, tokens);
        s.lastPanic = s.tick;
        s.stats.panics++;
        s.stats.panicTokens += tokens;
        s.marks.push({ t: s.tick, kind: 'panic', p: price(s) });
        pushEvent(s, { kind: 'panic', tokens, impact: 1 - price(s) / before });
      }
    }
  }
  if (s.pending && s.tick >= s.pending.at) {
    const pend = s.pending;
    s.pending = null;
    execute(s, pend);
  }
  const p = price(s);
  if (s.lowSinceSale !== null) {
    if (p < s.lowSinceSale) s.lowSinceSale = p;
    else if (!s.recoveredNoted && p / s.lowSinceSale - 1 >= 0.03 && s.tick - s.lastSaleTick >= 10) {
      s.recoveredNoted = true;
      pushEvent(s, { kind: 'recover', impact: p / s.lowSinceSale - 1 });
    }
  }
  s.history.push(p);
  if (s.tick >= TOTAL_TICKS) finish(s);
}

export function finish(s) {
  if (s.done) return;
  if (s.pending) {
    const pend = s.pending;
    s.pending = null;
    execute(s, pend);
  }
  if (s.bag > 0) {
    const before = price(s);
    const tokens = s.bag;
    const Cb = s.C;
    const Tb = s.T;
    const out = poolSell(s, tokens);
    const fee = (out * POOL_FEE) / (1 - POOL_FEE);
    s.cash += out - NETWORK_FEE;
    s.stats.fees += fee;
    s.stats.netFees += NETWORK_FEE;
    s.sold += tokens;
    s.bag = 0;
    s.finalDump = { tokens, usd: out, impact: 1 - price(s) / before, share: tokens / s.bag0 };
    s.marks.push({ t: s.tick, kind: 'dump', p: price(s) });
    pushEvent(s, { kind: 'dump', tokens, usd: out, impact: s.finalDump.impact });
    if (!s.stats.biggest || s.finalDump.impact > s.stats.biggest.impact) {
      s.stats.biggest = { t: s.tick, tokens, usd: out, impact: s.finalDump.impact, priceBefore: before, priceAfter: price(s), botTake: 0, Cbefore: Cb, Tbefore: Tb, forced: true };
    }
    s.history[s.history.length - 1] = price(s);
  }
  s.done = true;
  s.result = summarize(s);
}

export function summarize(s) {
  const kept = s.cash;
  const { fees, netFees, botTake } = s.stats;
  return {
    kept,
    screen: SCREEN_USD,
    pct: kept / SCREEN_USD,
    fees: fees + netFees,
    botTake,
    priceLoss: Math.max(0, SCREEN_USD - kept - fees - netFees - botTake),
    sales: s.stats.sales,
    fails: s.stats.fails,
    panics: s.stats.panics,
    biggest: s.stats.biggest,
    finalDump: s.finalDump,
    goal: s.level.goal,
    goalMet: kept >= s.level.goal
  };
}

export const STRATEGIES = {
  dump(s) {
    if (s.tick === 0) requestSell(s, s.bag);
  },
  patient(s) {
    if (s.tick % 50 === 0 && s.tick < TOTAL_TICKS - DELAY_TICKS) requestSell(s, s.bag0 / 12);
  }
};

export function simulate(levelId, seed, strategy, opts = {}) {
  const s = createGame(levelId, seed, opts);
  while (!s.done) {
    strategy(s);
    step(s);
  }
  return s;
}
