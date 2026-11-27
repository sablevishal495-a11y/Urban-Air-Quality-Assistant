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

test('every API call is reported to onAttempt, so fallbacks and latency are visible', async () => {
  const attempts = [];
  const ai = client(retiredModels([DEFAULT_MODEL]));
  await ai.generateText({ system: 's', contents: [], onAttempt: (a) => attempts.push(a) });
  assert.deepEqual(
    attempts.map(({ model, status, thinking }) => ({ model, status, thinking })),
    [
      { model: DEFAULT_MODEL, status: 404, thinking: 'low' },
      { model: FALLBACK_MODELS[1], status: 200, thinking: 'low' },
    ],
  );
  assert.ok(attempts.every((a) => Number.isInteger(a.ms) && a.ms >= 0));

  const failed = [];
  const down = async () => {
    throw new TypeError('fetch failed');
  };
  await assert.rejects(client(down).generateText({ system: 's', contents: [], onAttempt: (a) => failed.push(a) }));
  assert.equal(failed[0].status, 'network');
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
  assert.deepEqual(
    bodies.map((b) => Boolean(b.generationConfig.thinkingConfig)),
    [true, false, false],
  );
});

test('a plain 400 without thinking is an error, not a loop', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return new Response('{}', { status: 400 });
  };
  await assert.rejects(client(fetchImpl).generateText({ system: 's', contents: [] }), { code: 'http_400' });
  assert.equal(calls, 2, 'one try with thinking, one without');
});

test('an unrelated 400 does not switch later requests away from low thinking', async () => {
  const sentThinking = [];
  let failNext = true;
  const fetchImpl = async (_url, init) => {
    sentThinking.push(Boolean(JSON.parse(init.body).generationConfig.thinkingConfig));
    if (failNext) return new Response('{}', { status: 400 }); // e.g. a bad request, not the thinking setting
    return new Response(JSON.stringify(geminiReply('ok')), { status: 200 });
  };
  const ai = client(fetchImpl);
  await assert.rejects(ai.generateText({ system: 's', contents: [] }), { code: 'http_400' });
  failNext = false;
  await ai.generateText({ system: 's', contents: [] });
  assert.deepEqual(sentThinking, [true, false, true], 'the next request asks for low thinking again');
});

test('an overloaded model hands the request to the next one, is skipped for a while, then tried again', async () => {
  const calls = [];
  let overloaded = true;
  const fetchImpl = async (url) => {
    calls.push(modelOf(url));
    if (overloaded && modelOf(url) === DEFAULT_MODEL) return new Response('{}', { status: 503 });
    return new Response(JSON.stringify(geminiReply('answer')), { status: 200 });
  };
  const ai = client(fetchImpl, { cooldownMs: 40 });
  assert.equal(await ai.generateText({ system: 's', contents: [] }), 'answer');
  assert.deepEqual(calls, [DEFAULT_MODEL, FALLBACK_MODELS[1]]);
  assert.equal(ai.model, DEFAULT_MODEL, 'overload is temporary, so the preferred model is not retired');

  await ai.generateText({ system: 's', contents: [] });
  assert.equal(calls.at(-1), FALLBACK_MODELS[1], 'during the cool-down the next request skips the overloaded model');
  assert.equal(calls.length, 3);

  overloaded = false;
  await new Promise((resolve) => setTimeout(resolve, 60));
  await ai.generateText({ system: 's', contents: [] });
  assert.equal(calls.at(-1), DEFAULT_MODEL, 'after the cool-down the preferred model is used again');
});

/** A model that never answers until the request is aborted, like an overloaded backend. */
function hangsUntilAborted(init) {
  return new Promise((_, reject) => {
    const socketStandIn = setTimeout(() => {}, 5_000); // keep the process alive like a real socket
    init.signal.addEventListener('abort', () => {
      clearTimeout(socketStandIn);
      reject(init.signal.reason);
    });
  });
}

test('a model that hangs is abandoned after its share of the time, and the next one answers', async () => {
  const attempts = [];
  const fetchImpl = async (url, init) => {
    if (modelOf(url) === DEFAULT_MODEL) return hangsUntilAborted(init);
    return new Response(JSON.stringify(geminiReply('answer')), { status: 200 });
  };
  // Production shape, scaled down: the total budget leaves more than MIN_RETRY_MS after the first cap.
  const ai = client(fetchImpl, { timeoutMs: 4_000, attemptTimeoutMs: 50 });
  const started = Date.now();
  assert.equal(await ai.generateText({ system: 's', contents: [], onAttempt: (a) => attempts.push(a) }), 'answer');
  assert.ok(Date.now() - started < 2_000, 'did not wait for the whole budget');
  assert.deepEqual(
    attempts.map((a) => [a.model, a.status]),
    [
      [DEFAULT_MODEL, 'timeout'],
      [FALLBACK_MODELS[1], 200],
    ],
  );
});

test('when every model is too slow, the error is a timeout', async () => {
  const ai = client((_url, init) => hangsUntilAborted(init), { timeoutMs: 3_200, attemptTimeoutMs: 100 });
  await assert.rejects(ai.generateText({ system: 's', contents: [] }), { code: 'timeout', status: 504 });
});

test('stops trying more models once the time budget is nearly spent', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 30));
    return new Response('{}', { status: 503 });
  };
  await assert.rejects(client(fetchImpl, { timeoutMs: 40 }).generateText({ system: 's', contents: [] }), { code: 'overloaded' });
  assert.equal(calls, 1);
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
    [fakeGeminiFetch({}, { status: 502 }), 502, 'http_502'],
    [fakeGeminiFetch({}, { status: 503 }), 503, 'overloaded'],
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
  const down = async () => {
    throw new TypeError('fetch failed');
  };
  await assert.rejects(client(down).generateText({ system: 's', contents: [] }), { code: 'network' });

  // A hung request that only ends when the client's timeout aborts it. A real socket keeps the
  // process alive while waiting; AbortSignal.timeout does not, so hold a timer to stand in for it.
  const slow = (_url, init) =>
    new Promise((_, reject) => {
      const socketStandIn = setTimeout(() => {}, 5_000);
      init.signal.addEventListener('abort', () => {
        clearTimeout(socketStandIn);
        reject(init.signal.reason);
      });
    });
  await assert.rejects(client(slow, { timeoutMs: 20 }).generateText({ system: 's', contents: [] }), { code: 'timeout', status: 504 });
});

test('refuses to start without a key or with an unsafe model name', () => {
  assert.throws(() => createGeminiClient({ apiKey: '' }));
  assert.throws(() => createGeminiClient({ apiKey: 'k', model: '../../evil?x=1' }));
});
