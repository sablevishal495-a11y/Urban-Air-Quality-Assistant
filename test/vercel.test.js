import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { depsFromEnv, SECURITY_HEADERS } from '../src/server.js';
import { DEFAULT_GEMINI_TIMEOUT_MS } from '../src/config.js';
import { goodProfile } from './fixtures.js';

// api/_handler.js reads process.env when imported. Clear the key so these tests never
// call the real Gemini API, even when a developer has GEMINI_API_KEY in their shell.
delete process.env.GEMINI_API_KEY;
delete process.env.VERCEL_GIT_COMMIT_SHA;

const readVercelConfig = async () => JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));

test('depsFromEnv runs in demo mode without a key and live mode with one', () => {
  assert.equal(depsFromEnv({}).ai, null);
  assert.equal(depsFromEnv({ GEMINI_API_KEY: '   ' }).ai, null);
  const live = depsFromEnv({ GEMINI_API_KEY: 'k', GEMINI_MODEL: 'gemini-2.5-pro' });
  assert.equal(live.ai.model, 'gemini-2.5-pro');
});

test('depsFromEnv trusts the proxy on Vercel only', () => {
  assert.equal(depsFromEnv({}).trustProxy, false);
  assert.equal(depsFromEnv({ VERCEL: '1' }).trustProxy, true);
  assert.equal(depsFromEnv({ TRUST_PROXY: '1' }).trustProxy, true);
});

test('every Vercel route file exports the shared handler', async () => {
  const shared = (await import('../api/_handler.js')).default;
  for (const route of ['health', 'plan', 'chat']) {
    const mod = await import(`../api/${route}.js`);
    assert.equal(mod.default, shared, `api/${route}.js`);
  }
});

test('the Vercel handler serves the API end to end', async () => {
  const { default: handler } = await import('../api/_handler.js');
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const health = await (await fetch(`${base}/api/health`)).json();
    assert.equal(health.ok, true);
    const res = await fetch(`${base}/api/plan`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(goodProfile()),
    });
    assert.equal(res.status, 200);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('the Gemini time budget fits inside the Vercel function limit, with headroom to reply', async () => {
  const config = await readVercelConfig();
  const functionLimitMs = config.functions['api/*.js'].maxDuration * 1000;
  assert.ok(DEFAULT_GEMINI_TIMEOUT_MS + 10_000 <= functionLimitMs, `${DEFAULT_GEMINI_TIMEOUT_MS} ms vs ${functionLimitMs} ms`);
  assert.ok(functionLimitMs <= 300_000, 'Vercel Hobby allows at most 300 s');
});

test('vercel.json serves /public and repeats the server security headers', async () => {
  const config = await readVercelConfig();
  assert.equal(config.outputDirectory, 'public');
  const headers = Object.fromEntries(config.headers[0].headers.map((h) => [h.key.toLowerCase(), h.value]));
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    if (key === 'cross-origin-resource-policy') continue;
    assert.equal(headers[key], value, key);
  }
});
