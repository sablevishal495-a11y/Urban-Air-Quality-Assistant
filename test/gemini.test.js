import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGeminiClient, AiError, DEFAULT_MODEL, FALLBACK_MODELS } from '../src/gemini.js';
import { fakeGeminiFetch, geminiReply } from './fixtures.js';

const client = (fetchImpl, extra = {}) => createGeminiClient({ apiKey: 'test-key', fetchImpl, ...extra });
const modelOf = (url) => url.match(/models\/([^:]+):generateContent$/)[1];

/** Fake fetch that 404s for the listed models and answers for any other. */
function retiredModels(retired, text = 'ok') {
  const calls = [];
  const fn = async (url) => {
    calls.push(modelOf(url));
    if (retired.includes(modelOf(url))) return new Response('{"error":{"code":404}}', { status: 404 });
    return new Response(JSON.stringify(geminiReply(text)), { status: 200 });
  };
  fn.calls = calls;
  return fn;
}

test('sends the key in a header, never in the URL', async () => {
  const fetchImpl = fakeGeminiFetch(geminiReply('{"a":1}'));
  await client(fetchImpl).generateJson({ system: 's', prompt: 'p', schema: { type: 'OBJECT' } });
  const { url, init } = fetchImpl.calls[0];
  assert.equal(url.includes('test-key'), false);
  assert.equal(init.headers['x-goog-api-key'], 'test-key');
  assert.equal(modelOf(url), DEFAULT_MODEL);
});

test('falls back to the next model when one is retired, and remembers it', async () => {
  const fetchImpl = retiredModels(['gemini-2.5-flash', FALLBACK_MODELS[0]]);
  const ai = client(fetchImpl, { model: 'gemini-2.5-flash' });
  assert.equal(await ai.generateText({ system: 's', contents: [] }), 'ok');
  assert.deepEqual(fetchImpl.calls, ['gemini-2.5-flash', FALLBACK_MODELS[0], FALLBACK_MODELS[1]]);
  assert.equal(ai.model, FALLBACK_MODELS[1]);

  await ai.generateText({ system: 's', contents: [] });
  assert.equal(fetchImpl.calls.at(-1), FALLBACK_MODELS[1], 'later calls skip the retired models');
  assert.equal(fetchImpl.calls.length, 4);
});

test('reports model_not_found when every model is retired', async () => {
  const fetchImpl = retiredModels(['custom-model', ...FALLBACK_MODELS]);
  await assert.rejects(client(fetchImpl, { model: 'custom-model' }).generateText({ system: 's', contents: [] }), {
    code: 'model_not_found',
    status: 502,
  });
  assert.equal(fetchImpl.calls.length, FALLBACK_MODELS.length + 1);
});

test('asks for low thinking and keeps the default temperature', async () => {
  const fetchImpl = fakeGeminiFetch(geminiReply('{"a":1}'));
  await client(fetchImpl).generateJson({ system: 's', prompt: 'p', schema: {} });
  const { generationConfig } = fetchImpl.calls[0].body;
  assert.deepEqual(generationConfig.thinkingConfig, { thinkingLevel: 'low' });
  assert.equal('temperature' in generationConfig, false);
});

test('drops thinkingLevel for good if a model rejects it with 400', async () => {
  const bodies = [];
  const fetchImpl = async (_url, init) => {
    const body = JSON.parse(init.body);
    bodies.push(body);
    if (body.generationConfig.thinkingConfig) return new Response('{}', { status: 400 });
    return new Response(JSON.stringify(geminiReply('fine')), { status: 200 });
  };
  const ai = client(fetchImpl);
  assert.equal(await ai.generateText({ system: 's', contents: [] }), 'fine');
  await ai.generateText({ system: 's', contents: [] });
  assert.deepEqual(bodies.map((b) => Boolean(b.generationConfig.thinkingConfig)), [true, false, false]);
});

test('a plain 400 without thinking is an error, not a loop', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return new Response('{}', { status: 400 }); };
  await assert.rejects(client(fetchImpl).generateText({ system: 's', contents: [] }), { code: 'http_400' });
  assert.equal(calls, 2, 'one try with thinking, one without');
});

test('a rejected key is reported as such, without falling back', async () => {
  const fetchImpl = fakeGeminiFetch({}, { status: 403 });
  await assert.rejects(client(fetchImpl).generateText({ system: 's', contents: [] }), { code: 'key_rejected' });
  assert.equal(fetchImpl.calls.length, 1);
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
