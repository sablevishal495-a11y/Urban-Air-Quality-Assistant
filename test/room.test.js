import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimateRoom, toCfm } from '../public/js/core/room.js';

const base = { outdoorPm: 200, areaM2: 14, ceilingM: 2.8, ach: 0.7, cadr: 0, sourceUgPerHour: 0 };

test('a closed room without a purifier filters some outdoor PM2.5', () => {
  const r = estimateRoom(base);
  // 0.8 * 0.7 * 200 / (0.7 + 0.2) = 124.4
  assert.equal(r.indoorPm, 124.4);
  assert.equal(r.reductionPct, 38);
  assert.equal(r.meetsWho, false);
});

test('a purifier lowers indoor PM2.5 and a big enough one meets the WHO guideline', () => {
  const small = estimateRoom({ ...base, cadr: 100 });
  const big = estimateRoom({ ...base, cadr: 800 });
  assert.ok(small.indoorPm < estimateRoom(base).indoorPm);
  assert.ok(big.indoorPm < small.indoorPm);
  assert.equal(big.meetsWho, true);
});

test('the purifier size it recommends actually reaches 15 µg/m³', () => {
  const { cadrForWho } = estimateRoom(base);
  const r = estimateRoom({ ...base, cadr: cadrForWho });
  assert.ok(r.indoorPm <= 15, `expected ≤ 15, got ${r.indoorPm}`);
});

test('sealing windows reduces the purifier needed', () => {
  assert.ok(estimateRoom({ ...base, ach: 0.3 }).cadrForWho < estimateRoom(base).cadrForWho);
});

test('open windows let outdoor air straight in', () => {
  const r = estimateRoom({ ...base, ach: 5 });
  assert.ok(r.indoorPm > 190);
});

test('indoor smoke sources add to the room and are reported separately', () => {
  const r = estimateRoom({ ...base, sourceUgPerHour: 10_000 });
  assert.ok(r.sourcePm > 0);
  assert.ok(r.indoorPm > estimateRoom(base).indoorPm);
});

test('clean outdoor air needs no purifier', () => {
  assert.equal(estimateRoom({ ...base, outdoorPm: 5 }).cadrForWho, 0);
});

test('invalid inputs are rejected', () => {
  assert.throws(() => estimateRoom({ ...base, areaM2: -1 }), RangeError);
  assert.throws(() => estimateRoom({ ...base, areaM2: 0 }), RangeError);
  assert.throws(() => estimateRoom({ ...base, cadr: Number.NaN }), RangeError);
});

test('CFM conversion', () => {
  assert.equal(toCfm(170), 100);
});
