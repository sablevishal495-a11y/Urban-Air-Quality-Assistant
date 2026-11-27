import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toPm25, bandFor, cigaretteEquivalent } from '../public/js/core/aqi.js';

test('PM2.5 scale passes through unchanged', () => {
  assert.equal(toPm25(42, 'pm'), 42);
});

test('US AQI breakpoints map to the 2024 EPA concentrations', () => {
  assert.equal(toPm25(0, 'us'), 0);
  assert.equal(toPm25(50, 'us'), 9);
  assert.equal(toPm25(100, 'us'), 35.4);
  assert.equal(toPm25(150, 'us'), 55.4);
  assert.equal(toPm25(300, 'us'), 225.4);
});

test('India AQI breakpoints map to CPCB concentrations', () => {
  assert.equal(toPm25(100, 'in'), 60);
  assert.equal(toPm25(300, 'in'), 120);
  assert.equal(toPm25(400, 'in'), 250);
  // Midpoint of the 301-400 segment
  assert.ok(Math.abs(toPm25(350, 'in') - 184.8) < 0.2);
});

test('the same number means different air on different scales', () => {
  assert.ok(toPm25(380, 'us') > toPm25(380, 'in'));
});

test('readings above the top breakpoint extrapolate instead of failing', () => {
  assert.ok(toPm25(600, 'us') > 325.4);
});

test('invalid readings and scales are rejected', () => {
  assert.throws(() => toPm25(-1, 'us'), RangeError);
  assert.throws(() => toPm25(Number.NaN, 'us'), RangeError);
  assert.throws(() => toPm25(10, 'xx'), RangeError);
});

test('bands follow EPA categories at their edges', () => {
  assert.equal(bandFor(9).key, 'good');
  assert.equal(bandFor(9.1).key, 'moderate');
  assert.equal(bandFor(55.5).key, 'unhealthy');
  assert.equal(bandFor(500).key, 'hazardous');
});

test('cigarette equivalence uses 22 µg/m³ per day and scales with hours', () => {
  assert.equal(cigaretteEquivalent(22), 1);
  assert.equal(cigaretteEquivalent(220), 10);
  assert.equal(cigaretteEquivalent(66, 8), 1);
  assert.equal(cigaretteEquivalent(-5), 0);
});
