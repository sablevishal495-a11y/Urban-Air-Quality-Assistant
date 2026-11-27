/**
 * Minimal Gemini API client over the REST endpoint (no SDK dependency).
 * https://ai.google.dev/api/generate-content
 */

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

export class AiError extends Error {
  /**
   * @param {string} message  safe to show to users
   * @param {number} status   HTTP status our API should return
   * @param {string} code     machine-readable reason
   */
  constructor(message, status = 502, code = 'upstream_error') {
    super(message);
    this.name = 'AiError';
    this.status = status;
    this.code = code;
  }
}

/**
 * Stable models to try, in order. Flash-Lite comes first: Google recommends it for new
 * projects, and on the live site it returned full plans in about 5 s while the larger
 * Flash models were overloaded. The larger models remain as fallbacks. Google also
 * retires model names (gemini-2.5-flash now returns 404 for new keys), so a missing
 * model moves the client down this list instead of failing.
 * https://aistudio.google.com/docs/models
 */
export const FALLBACK_MODELS = Object.freeze(['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-flash-latest']);
export const DEFAULT_MODEL = FALLBACK_MODELS[0];

const MODEL_NAME = /^[\w.-]+$/;
/** Upstream statuses worth retrying on another model (overloaded, internal error). */
const TRANSIENT = new Set([500, 503]);
/** Don't start another model attempt with less time than this left. */
const MIN_RETRY_MS = 3_000;
/**
 * Longest wait for one model before trying the next. Overloaded models have been seen
 * to hang for 90 s and then return 503, which would otherwise use up the whole budget.
 */
export const ATTEMPT_TIMEOUT_MS = 45_000;
/** After a model times out or reports overload, send requests elsewhere for this long. */
export const COOLDOWN_MS = 120_000;

/**
 * Request body for generateContent (only the fields this app sends).
 * @typedef {object} GenerateRequest
 * @property {{ parts: { text: string }[] }} systemInstruction
 * @property {{ role: 'user' | 'model', parts: { text: string }[] }[]} contents
 * @property {Record<string, unknown>} generationConfig
 */

/**
 * One call to the Gemini API, reported so latency and fallbacks are visible.
 * @typedef {object} Attempt
 * @property {string} model
 * @property {number | string} status  HTTP status, or 'timeout' / 'network'
 * @property {number} ms
 * @property {string} thinking  the thinking level sent, or 'default'
 */
/** @typedef {(attempt: Attempt) => void} AttemptListener */

/**
 * @typedef {object} GeminiClient
 * @property {string} model  the model requests currently go to
 * @property {(args: { system: string, prompt: string, schema: object, onAttempt?: AttemptListener }) => Promise<unknown>} generateJson
 * @property {(args: { system: string, contents: GenerateRequest['contents'], onAttempt?: AttemptListener }) => Promise<string>} generateText
 */

/**
 * @param {object} options
 * @param {string} options.apiKey
 * @param {string} [options.model]  preferred model; fallbacks are tried after it on 404
 * @param {typeof fetch} [options.fetchImpl]  injectable for tests
 * @param {number} [options.timeoutMs]  budget for one request, across all model attempts
 * @param {number} [options.attemptTimeoutMs]  longest wait for one model before trying the next
 * @param {number} [options.cooldownMs]  how long to avoid a model after it times out or is overloaded
 * @returns {GeminiClient}
 */
export function createGeminiClient({
  apiKey,
  model = DEFAULT_MODEL,
  fetchImpl = globalThis.fetch,
  timeoutMs = 60_000,
  attemptTimeoutMs = ATTEMPT_TIMEOUT_MS,
  cooldownMs = COOLDOWN_MS,
}) {
  if (!apiKey) throw new Error('GEMINI_API_KEY is required');
  if (!MODEL_NAME.test(model)) throw new Error('GEMINI_MODEL contains invalid characters');
  const candidates = [...new Set([model, ...FALLBACK_MODELS])];
  // Index of the first model that has not returned 404; shared by all requests on this instance.
  let current = 0;
  // Gemini 3 models think at a high level by default, which can take close to a minute.
  // Low thinking keeps plans well inside a serverless time limit. If a model rejects
  // the setting (400), stop sending it.
  let thinkingSupported = true;
  /** @type {Map<string, number>} model → time until which it is skipped after overload or timeout */
  const coolingUntil = new Map();

  /** Index of the first model to try: the preferred one, unless it is cooling down. */
  function firstCandidate() {
    const now = Date.now();
    for (let j = current; j < candidates.length; j++) {
      if ((coolingUntil.get(candidates[j]) ?? 0) <= now) return j;
    }
    return current; // every model is cooling down: try the preferred one anyway
  }

  /** @param {string} modelName */
  function coolDown(modelName) {
    if (cooldownMs > 0) coolingUntil.set(modelName, Date.now() + cooldownMs);
  }

  /**
   * @param {GenerateRequest} body
   * @param {'low'|'high'} [thinkingLevel]
   * @param {AttemptListener} [onAttempt]  told about every API call, including failed ones
   * @returns {Promise<{ text: string, finishReason: string }>}
   */
  async function generate(body, thinkingLevel, onAttempt = () => {}) {
    // One time budget for the whole request, however many models it tries.
    const deadline = Date.now() + timeoutMs;
    let i = firstCandidate();
    let attempts = 0;
    /** @type {AiError | null} why the last model was given up on, if it was overloaded or slow */
    let lastTransient = null;
    let skipThinking = !thinkingSupported;

    while (i < candidates.length) {
      const remaining = deadline - Date.now();
      if (attempts > 0 && remaining < MIN_RETRY_MS) break;
      attempts += 1;
      // Every model but the last gets a capped share, so one slow model cannot use up the budget.
      const isLastModel = i === candidates.length - 1;
      const budget = isLastModel ? remaining : Math.min(remaining, attemptTimeoutMs);

      const withThinking = Boolean(thinkingLevel) && !skipThinking;
      const payload = withThinking ? { ...body, generationConfig: { ...body.generationConfig, thinkingConfig: { thinkingLevel } } } : body;
      const modelName = candidates[i];
      const thinking = withThinking ? thinkingLevel : 'default';
      const started = Date.now();
      let res;
      try {
        res = await send(modelName, payload, budget);
      } catch (err) {
        onAttempt({ model: modelName, status: err?.code ?? 'network', ms: Date.now() - started, thinking });
        if (err instanceof AiError && err.code === 'timeout') {
          // Too slow: avoid it for a while and give the next model the time that is left.
          coolDown(modelName);
          lastTransient = err;
          i += 1;
          continue;
        }
        throw err;
      }
      onAttempt({ model: modelName, status: res.status, ms: Date.now() - started, thinking });

      if (res.status === 404) {
        // Model retired or not enabled for this key: skip it from now on.
        if (i === current) current += 1;
        i += 1;
        continue;
      }
      if (res.status === 400 && withThinking) {
        skipThinking = true; // maybe this model does not accept thinkingLevel: retry once without it
        continue;
      }
      if (TRANSIENT.has(res.status)) {
        // Overloaded or internal error: avoid it for a while and try the next model.
        coolDown(modelName);
        lastTransient = new AiError('The AI service is overloaded right now. Please try again in a minute.', 503, 'overloaded');
        i += 1;
        continue;
      }
      if (res.ok) coolingUntil.delete(modelName);
      // Only stop sending thinkingLevel once a request without it has succeeded,
      // so an unrelated 400 cannot switch every later request to slow default thinking.
      if (res.ok && skipThinking && thinkingLevel) thinkingSupported = false;
      return parse(res);
    }
    if (lastTransient) throw lastTransient;
    throw new AiError('No supported Gemini model is available for this API key.', 502, 'model_not_found');
  }

  async function send(modelName, body, budgetMs) {
    try {
      return await fetchImpl(`${API_BASE}/models/${modelName}:generateContent`, {
        method: 'POST',
        // Key goes in a header, never the URL, so it stays out of proxy and access logs.
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(Math.max(1, budgetMs)),
      });
    } catch (err) {
      if (err?.name === 'TimeoutError') throw new AiError('The AI service took too long. Please try again.', 504, 'timeout');
      throw new AiError('Could not reach the AI service. Please try again.', 502, 'network');
    }
  }

  async function parse(res) {
    if (res.status === 429) throw new AiError('The AI service is busy. Wait a minute and try again.', 429, 'rate_limited');
    if (res.status === 401 || res.status === 403) throw new AiError('The AI service rejected the server’s API key.', 502, 'key_rejected');
    if (!res.ok) throw new AiError('The AI service returned an error. Please try again.', 502, `http_${res.status}`);

    const data = await res.json().catch(() => null);
    if (data?.promptFeedback?.blockReason) {
      throw new AiError('The request was blocked by the AI safety filter. Try rephrasing.', 422, 'blocked');
    }
    const candidate = data?.candidates?.[0];
    const text = candidate?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    if (!text.trim()) {
      const code = candidate?.finishReason === 'SAFETY' ? 'blocked' : 'empty';
      throw new AiError('The AI service returned no answer. Try rephrasing.', 502, code);
    }
    return { text, finishReason: candidate.finishReason };
  }

  return {
    /** The model requests currently go to (changes after a 404 fallback). */
    get model() {
      return candidates[Math.min(current, candidates.length - 1)];
    },
    /**
     * Ask for a JSON object constrained by a response schema.
     * @param {{ system: string, prompt: string, schema: object, onAttempt?: AttemptListener }} args
     */
    async generateJson({ system, prompt, schema, onAttempt }) {
      // Temperature is left at the model default: Gemini 3 can loop when it is lowered.
      const { text, finishReason } = await generate(
        {
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json', responseSchema: schema, maxOutputTokens: 8192 },
        },
        'low',
        onAttempt,
      );
      if (finishReason === 'MAX_TOKENS') throw new AiError('The plan was cut short. Please try again.', 502, 'truncated');
      try {
        return JSON.parse(text);
      } catch {
        throw new AiError('The AI returned an unreadable plan. Please try again.', 502, 'invalid_json');
      }
    },

    /**
     * Free-text answer for a multi-turn conversation.
     * @param {{ system: string, contents: GenerateRequest['contents'], onAttempt?: AttemptListener }} args
     */
    async generateText({ system, contents, onAttempt }) {
      const { text } = await generate(
        {
          systemInstruction: { parts: [{ text: system }] },
          contents,
          generationConfig: { maxOutputTokens: 2048 },
        },
        'low',
        onAttempt,
      );
      return text.trim();
    },
  };
}
