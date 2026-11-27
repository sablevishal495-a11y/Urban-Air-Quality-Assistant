import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGeminiClient, AiError } from '../src/gemini.js';
import { fakeGeminiFetch, geminiReply } from './fixtures.js';

const client = (fetchImpl, extra = {}) => createGeminiClient({ apiKey: 'test-key', fetchImpl, ...extra });

test('sends the key in a header, never in the URL', async () => {
  const fetchImpl = fakeGeminiFetch(geminiReply('{"a":1}'));
  await client(fetchImpl).generateJson({ system: 's', prompt: 'p', schema: { type: 'OBJECT' } });
  const { url, init } = fetchImpl.calls[0];
  assert.equal(url.includes('test-key'), false);
  assert.equal(init.headers['x-goog-api-key'], 'test-key');
  assert.match(url, /models\/gemini-2\.5-flash:generateContent$/);
});

test('requests JSON output constrained by the schema', async () => {
  const fetchImpl = fakeGeminiFetch(geminiReply('{"ok":true}'));
  const out = await client(fetchImpl).generateJson({ system: 'sys', prompt: 'p', schema: { type: 'OBJECT' } });
  assert.deepEqual(out, { ok: true });
  const { body } = fetchImpl.calls[0];
  assert.equal(body.generationConfig.responseMimeType, 'application/json');
  assert.deepEqual(body.generationConfig.responseSchema, { type: 'OBJECT' });
  assert.equal(body.systemInstruction.parts[0].text, 'sys');
});

test('joins multi-part text answers', async () => {
  const payload = { candidates: [{ content: { parts: [{ text: 'Hello ' }, { text: 'there' }] }, finishReason: 'STOP' }] };
  assert.equal(await client(fakeGeminiFetch(payload)).generateText({ system: 's', contents: [] }), 'Hello there');
});

test('maps upstream failures to safe, typed errors', async (t) => {
  const cases = [
    [fakeGeminiFetch({}, { status: 429 }), 429, 'rate_limited'],
    [fakeGeminiFetch({}, { status: 500 }), 502, 'http_500'],
    [fakeGeminiFetch({ promptFeedback: { blockReason: 'SAFETY' } }), 422, 'blocked'],
    [fakeGeminiFetch({ candidates: [{ content: { parts: [] }, finishReason: 'SAFETY' }] }), 502, 'blocked'],
    [fakeGeminiFetch(geminiReply('not json')), 502, 'invalid_json'],
    [fakeGeminiFetch(geminiReply('{"a":', 'MAX_TOKENS')), 502, 'truncated'],
  ];
  for (const [fetchImpl, status, code] of cases) {
    await t.test(code, async () => {
      await assert.rejects(
        client(fetchImpl).generateJson({ system: 's', prompt: 'p', schema: {} }),
        (e) => e instanceof AiError && e.status === status && e.code === code && !e.message.includes('test-key'),
      );
    });
  }
});

test('network failures and timeouts become AiErrors', async () => {
  const down = async () => { throw new TypeError('fetch failed'); };
  await assert.rejects(client(down).generateText({ system: 's', contents: [] }), { code: 'network' });

  const slow = (_url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
  await assert.rejects(client(slow, { timeoutMs: 20 }).generateText({ system: 's', contents: [] }), { code: 'timeout', status: 504 });
});

test('refuses to start without a key or with an unsafe model name', () => {
  assert.throws(() => createGeminiClient({ apiKey: '' }));
  assert.throws(() => createGeminiClient({ apiKey: 'k', model: '../../evil?x=1' }));
});
