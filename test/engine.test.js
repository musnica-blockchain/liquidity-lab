import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LEVELS,
  SCREEN_USD,
  POOL_FEE,
  TOTAL_TICKS,
  STRATEGIES,
  createGame,
  quoteSell,
  quoteFor,
  requestSell,
  setSlippage,
  simulate,
  step,
  price
} from '../js/engine.js';

test('a sale follows the constant product rule with the fee kept in the pool', () => {
  const C = 80000;
  const T = 6400000;
  const tokens = 800000;
  const { out, after } = quoteSell(C, T, tokens);
  const eff = tokens * (1 - POOL_FEE);
  assert.ok(Math.abs(((C - out) * (T + eff)) / (C * T) - 1) < 1e-12);
  assert.ok(Math.abs(after - (C - out) / (T + tokens)) < 1e-15);
  assert.ok(out < tokens * (C / T));
});

test('bigger sales get a worse average price', () => {
  const s = createGame(2, 1);
  const small = quoteFor(s, s.bag0 * 0.05);
  const big = quoteFor(s, s.bag0 * 0.5);
  assert.ok(small.out / (s.bag0 * 0.05) > big.out / (s.bag0 * 0.5));
  assert.ok(big.impact > small.impact);
});

test('every level starts with a $40,000 bag at the starting price', () => {
  for (const L of LEVELS) {
    const s = createGame(L.id, 5);
    assert.ok(Math.abs(s.bag * price(s) - SCREEN_USD) < 1e-6);
    assert.ok(Math.abs(s.bag / s.T - L.bagRatio) < 1e-12);
  }
});

test('the same seed gives the same market and the same result', () => {
  const a = simulate(3, 4242, STRATEGIES.patient);
  const b = simulate(3, 4242, STRATEGIES.patient);
  assert.deepEqual(a.history, b.history);
  assert.equal(a.result.kept, b.result.kept);
});

test('the whole bag is always sold by the end and nothing is created from thin air', () => {
  for (const L of LEVELS) {
    for (let seed = 1; seed <= 10; seed++) {
      const s = simulate(L.id, seed, STRATEGIES.patient);
      assert.equal(s.bag, 0);
      assert.ok(Math.abs(s.sold - s.bag0) / s.bag0 < 1e-9);
      assert.ok(s.result.kept > 0 && s.result.kept < SCREEN_USD * 1.2);
      assert.equal(s.tick, TOTAL_TICKS);
    }
  }
});

test('selling in pieces beats dumping everything at once on every level', () => {
  for (const L of LEVELS) {
    let wins = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const dump = simulate(L.id, seed, STRATEGIES.dump).result.kept;
      const patient = simulate(L.id, seed, STRATEGIES.patient).result.kept;
      if (patient > dump) wins++;
    }
    assert.ok(wins >= 28, `level ${L.id}: patient won ${wins}/30`);
  }
});

test('dumping never reaches the goal, patient selling with a tight limit usually does', () => {
  for (const L of LEVELS) {
    let dumpHits = 0;
    let patientHits = 0;
    for (let seed = 1; seed <= 40; seed++) {
      if (simulate(L.id, seed, STRATEGIES.dump).result.goalMet) dumpHits++;
      if (simulate(L.id, seed, STRATEGIES.patient, { slippage: 0.03 }).result.goalMet) patientHits++;
    }
    assert.equal(dumpHits, 0, `level ${L.id}`);
    assert.ok(patientHits >= 20, `level ${L.id}: ${patientHits}/40`);
  }
});

test('only the memecoin has a bot, and a loose limit lets it take more', () => {
  for (const id of [1, 2]) assert.equal(simulate(id, 9, STRATEGIES.patient).result.botTake, 0);
  let loose = 0;
  let tight = 0;
  for (let seed = 1; seed <= 20; seed++) {
    loose += simulate(3, seed, STRATEGIES.patient, { slippage: 0.1 }).result.botTake;
    tight += simulate(3, seed, STRATEGIES.patient, { slippage: 0.01 }).result.botTake;
  }
  assert.ok(loose > 0);
  assert.ok(loose > tight * 3, `loose ${loose} tight ${tight}`);
});

test('a cancelled sale gives the coins back and only costs the network fee', () => {
  let found = false;
  for (let seed = 1; seed <= 200 && !found; seed++) {
    const s = createGame(3, seed, { slippage: 0.01 });
    for (let i = 0; i < TOTAL_TICKS - 5 && !found; i++) {
      if (!s.pending && s.bag > 0) requestSell(s, s.bag0 * 0.02);
      const bagBefore = s.bag + (s.pending ? s.pending.tokens : 0);
      const cashBefore = s.cash;
      const fails = s.stats.fails;
      step(s);
      if (s.stats.fails > fails) {
        found = true;
        assert.ok(Math.abs(s.bag - bagBefore) < 1e-6);
        assert.ok(Math.abs(s.cash - (cashBefore - 0.1)) < 1e-9);
      }
    }
  }
  assert.ok(found, 'no cancelled sale found');
});

test('a sale waits a moment before it goes through and only one can wait at a time', () => {
  const s = createGame(1, 3);
  assert.equal(requestSell(s, s.bag0 * 0.1), true);
  assert.equal(requestSell(s, s.bag0 * 0.1), false);
  assert.equal(s.stats.sales, 0);
  step(s);
  step(s);
  step(s);
  assert.equal(s.stats.sales, 1);
  assert.equal(s.pending, null);
});

test('slippage can only be set to the offered values', () => {
  const s = createGame(3, 1);
  setSlippage(s, 0.5);
  assert.equal(s.slippage, LEVELS[2].slippage);
  setSlippage(s, 0.01);
  assert.equal(s.slippage, 0.01);
});

test('the money adds up: kept + price drop + bots + fees = $40,000', () => {
  for (const L of LEVELS) {
    const r = simulate(L.id, 77, STRATEGIES.patient).result;
    assert.ok(r.priceLoss > 0);
    assert.ok(Math.abs(r.kept + r.priceLoss + r.botTake + r.fees - SCREEN_USD) < 1e-6);
  }
});
