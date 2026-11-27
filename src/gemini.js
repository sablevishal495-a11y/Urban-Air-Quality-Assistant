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
 * @param {object} options
 * @param {string} options.apiKey
 * @param {string} [options.model]
 * @param {typeof fetch} [options.fetchImpl]  injectable for tests
 * @param {number} [options.timeoutMs]
 */
export function createGeminiClient({ apiKey, model = 'gemini-2.5-flash', fetchImpl = globalThis.fetch, timeoutMs = 60_000 }) {
  if (!apiKey) throw new Error('GEMINI_API_KEY is required');
  if (!/^[\w.-]+$/.test(model)) throw new Error('GEMINI_MODEL contains invalid characters');
  const url = `${API_BASE}/models/${model}:generateContent`;

  async function generate(body) {
    let res;
    try {
      res = await fetchImpl(url, {
        method: 'POST',
        // Key goes in a header, never the URL, so it stays out of proxy and access logs.
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      if (err?.name === 'TimeoutError') throw new AiError('The AI service took too long. Please try again.', 504, 'timeout');
      throw new AiError('Could not reach the AI service. Please try again.', 502, 'network');
    }

    if (res.status === 429) throw new AiError('The AI service is busy. Wait a minute and try again.', 429, 'rate_limited');
    if (!res.ok) throw new AiError('The AI service returned an error. Please try again.', 502, `http_${res.status}`);

    const data = await res.json().catch(() => null);
    if (data?.promptFeedback?.blockReason) throw new AiError('The request was blocked by the AI safety filter. Try rephrasing.', 422, 'blocked');
    const candidate = data?.candidates?.[0];
    const text = candidate?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    if (!text.trim()) {
      const code = candidate?.finishReason === 'SAFETY' ? 'blocked' : 'empty';
      throw new AiError('The AI service returned no answer. Try rephrasing.', 502, code);
    }
    return { text, finishReason: candidate.finishReason };
  }

  return {
    model,
    /**
     * Ask for a JSON object constrained by a response schema.
     * @param {{system: string, prompt: string, schema: object}} args
     */
    async generateJson({ system, prompt, schema }) {
      const { text, finishReason } = await generate({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature: 0.4, maxOutputTokens: 16384 },
      });
      if (finishReason === 'MAX_TOKENS') throw new AiError('The plan was cut short. Please try again.', 502, 'truncated');
      try {
        return JSON.parse(text);
      } catch {
        throw new AiError('The AI returned an unreadable plan. Please try again.', 502, 'invalid_json');
      }
    },

    /**
     * Free-text answer for a multi-turn conversation.
     * @param {{system: string, contents: object[]}} args
     */
    async generateText({ system, contents }) {
      const { text } = await generate({
        systemInstruction: { parts: [{ text: system }] },
        contents,
        generationConfig: { temperature: 0.5, maxOutputTokens: 4096 },
      });
      return text.trim();
    },
  };
}
