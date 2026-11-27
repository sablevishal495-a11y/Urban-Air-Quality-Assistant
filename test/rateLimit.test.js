import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRateLimiter } from '../src/rateLimit.js';

test('allows up to the limit, then blocks until the window resets', () => {
  let t = 0;
  const rl = createRateLimiter({ limit: 2, windowMs: 1000, now: () => t });
  assert.equal(rl.take('a').allowed, true);
  assert.equal(rl.take('a').allowed, true);
  const blocked = rl.take('a');
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSec, 1);
  assert.equal(rl.take('b').allowed, true, 'other clients are unaffected');
  t = 1000;
  assert.equal(rl.take('a').allowed, true);
});

test('memory stays bounded under many distinct clients', () => {
  const rl = createRateLimiter({ limit: 1, windowMs: 60_000, maxKeys: 100, now: () => 0 });
  for (let i = 0; i < 1000; i++) rl.take(`ip-${i}`);
  assert.ok(rl.size() <= 100);
});
