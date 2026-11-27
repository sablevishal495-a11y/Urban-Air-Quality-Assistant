/**
 * Turn environment variables into the server's dependencies. Used by the
 * standalone server and the Vercel functions in /api, so both behave the same.
 */
import { createGeminiClient } from './gemini.js';
import { createRateLimiter } from './rateLimit.js';
import { logJson } from './logger.js';

/** Default per-client limit on AI requests. */
const DEFAULT_RATE_LIMIT_PER_MIN = 10;
/** Gemini budget per request. Leaves headroom under the 120 s function limit in vercel.json. */
export const DEFAULT_GEMINI_TIMEOUT_MS = 100_000;

/**
 * @param {Record<string, string | undefined>} [env]
 */
export function depsFromEnv(env = process.env) {
  const apiKey = env.GEMINI_API_KEY?.trim();
  const ai = apiKey
    ? createGeminiClient({
        apiKey,
        model: env.GEMINI_MODEL?.trim() || undefined,
        timeoutMs: Number(env.GEMINI_TIMEOUT_MS) || DEFAULT_GEMINI_TIMEOUT_MS,
      })
    : null;
  return {
    ai,
    limiter: createRateLimiter({ limit: Number(env.RATE_LIMIT_PER_MIN) || DEFAULT_RATE_LIMIT_PER_MIN }),
    // Vercel and Cloud Run sit behind a proxy that sets X-Forwarded-For.
    trustProxy: env.TRUST_PROXY === '1' || Boolean(env.VERCEL),
    version: env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
    log: logJson,
  };
}
