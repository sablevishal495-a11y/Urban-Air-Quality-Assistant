import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHandler } from '../src/server.js';
import { createRateLimiter } from '../src/rateLimit.js';
import { createGeminiClient, DEFAULT_MODEL } from '../src/gemini.js';
import { goodProfile, modelPlan, fakeGeminiFetch, geminiReply } from './fixtures.js';

/** Start a server on a random port and return its base URL plus a closer. */
async function serve(deps) {
  const server = http.createServer(createHandler({ limiter: createRateLimiter({ limit: 1000 }), ...deps }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) };
}

const post = (base, path, body, headers = {}) =>
  fetch(base + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

let demo, live, liveFetch;
before(async () => {
  demo = await serve({ ai: null });
  liveFetch = fakeGeminiFetch(geminiReply(JSON.stringify(modelPlan())));
  live = await serve({ ai: createGeminiClient({ apiKey: 'k', fetchImpl: liveFetch }) });
});
after(async () => {
  await demo.close();
  await live.close();
});

test('serves the app with strict security headers', async () => {
  const res = await fetch(demo.base + '/');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.match(res.headers.get('content-security-policy'), /script-src 'self'/);
  assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.match(await res.text(), /<html lang="en">/);
});

test('serves shared ES modules with a JavaScript type', async () => {
  const res = await fetch(demo.base + '/js/core/aqi.js');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/javascript/);
});

test('blocks path traversal and dotfiles', async (t) => {
  for (const p of ['/../src/server.js', '/%2e%2e/src/server.js', '/..%2fsrc%2fserver.js', '/..%5csrc%5cserver.js', '/.env', '/js/%00.js']) {
    await t.test(p, async () => {
      const res = await fetch(demo.base + p);
      assert.ok([400, 404].includes(res.status), `${p} returned ${res.status}`);
      assert.doesNotMatch(await res.text(), /createHandler/);
    });
  }
});

test('health reports demo or live mode', async () => {
  assert.deepEqual(await (await fetch(demo.base + '/api/health')).json(), { ok: true, mode: 'demo', model: null, version: null });
  assert.equal((await (await fetch(live.base + '/api/health')).json()).mode, 'live');
});

test('demo mode returns the labelled example plan and computed facts', async () => {
  const res = await post(demo.base, '/api/plan', goodProfile());
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.source, 'example');
  assert.ok(data.plan.routine.length > 0);
  assert.equal(data.facts.band, 'Very unhealthy');
});

test('live mode asks Gemini and returns a normalised plan', async () => {
  const res = await post(live.base, '/api/plan', goodProfile());
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.source, 'gemini');
  assert.deepEqual(
    data.plan.routine.map((s) => s.time),
    ['07:00', '18:00'],
  );
  assert.match(liveFetch.calls.at(-1).body.contents[0].parts[0].text, /New Delhi/);
  assert.match(res.headers.get('server-timing'), new RegExp(`^gemini-1;dur=\\d+;desc="${DEFAULT_MODEL} 200 thinking:low"$`));
});

test('chat works live and is refused in demo mode', async () => {
  const chatFetch = fakeGeminiFetch(geminiReply('Keep her indoors until noon.'));
  const s = await serve({ ai: createGeminiClient({ apiKey: 'k', fetchImpl: chatFetch }) });
  try {
    const body = { question: 'School today?', profile: goodProfile(), history: [] };
    const res = await post(s.base, '/api/chat', body);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).answer, 'Keep her indoors until noon.');
    assert.equal((await post(demo.base, '/api/chat', body)).status, 503);
  } finally {
    await s.close();
  }
});

test('rejects invalid input with field details', async () => {
  const res = await post(demo.base, '/api/plan', { ...goodProfile(), scale: 'nope' });
  assert.equal(res.status, 400);
  assert.ok((await res.json()).details.length > 0);
});

test('rejects malformed JSON, wrong content type and oversized bodies', async () => {
  assert.equal((await post(demo.base, '/api/plan', '{bad')).status, 400);
  assert.equal((await post(demo.base, '/api/plan', '{}', { 'content-type': 'text/plain' })).status, 415);
  const big = JSON.stringify({ ...goodProfile(), notes: 'x'.repeat(20_000) });
  assert.equal((await post(demo.base, '/api/plan', big)).status, 413);
});

test('unknown API routes and wrong methods', async () => {
  assert.equal((await fetch(demo.base + '/api/nope')).status, 404);
  assert.equal((await fetch(demo.base + '/api/plan')).status, 405);
});

test('upstream AI failures surface as safe errors', async () => {
  const s = await serve({ ai: createGeminiClient({ apiKey: 'secret-key', fetchImpl: fakeGeminiFetch({}, { status: 429 }) }) });
  try {
    const res = await post(s.base, '/api/plan', goodProfile());
    const text = await res.text();
    assert.equal(res.status, 429);
    assert.doesNotMatch(text, /secret-key/);
    assert.match(res.headers.get('server-timing'), new RegExp(`^gemini-1;dur=\\d+;desc="${DEFAULT_MODEL} 429 thinking:low"$`));
  } finally {
    await s.close();
  }
});

test('behind a proxy, rate limits key on the forwarded client address', async () => {
  const s = await serve({ ai: null, trustProxy: true, limiter: createRateLimiter({ limit: 1 }) });
  try {
    const from = (ip) => post(s.base, '/api/plan', goodProfile(), { 'x-forwarded-for': `${ip}, 10.0.0.1` });
    assert.equal((await from('203.0.113.7')).status, 200);
    assert.equal((await from('203.0.113.7')).status, 429, 'same client is limited');
    assert.equal((await from('198.51.100.4')).status, 200, 'a different client is not');
  } finally {
    await s.close();
  }
});

test('rate limits AI endpoints per client', async () => {
  const s = await serve({ ai: null, limiter: createRateLimiter({ limit: 2 }) });
  try {
    const statuses = [];
    for (let i = 0; i < 3; i++) statuses.push((await post(s.base, '/api/plan', goodProfile())).status);
    assert.deepEqual(statuses, [200, 200, 429]);
    const res = await post(s.base, '/api/plan', goodProfile());
    assert.ok(Number(res.headers.get('retry-after')) > 0);
  } finally {
    await s.close();
  }
});
