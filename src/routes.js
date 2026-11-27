/**
 * The API's routes. Each handler takes the request and returns `{ status, body, headers? }`;
 * errors are thrown and turned into responses by the server.
 */
import { validateProfile, validateChat } from './validation.js';
import { SYSTEM_INSTRUCTION, PLAN_SCHEMA, buildPlanPrompt, buildChatContents, deriveFacts } from './prompts.js';
import { normalizePlan, toPlainText } from './plan.js';
import { HttpError, readJson } from './http.js';
import { EXAMPLE_PLAN } from '../public/js/core/examplePlan.js';

/** Longest chat answer we pass to the browser. */
const MAX_ANSWER_CHARS = 4000;

/** @typedef {import('./gemini.js').GeminiClient} GeminiClient */
/** @typedef {import('./gemini.js').Attempt} Attempt */
/** @typedef {{ status: number, body: unknown, headers?: Record<string, string> }} RouteResult */
/** @typedef {(req: import('node:http').IncomingMessage) => Promise<RouteResult>} Route */

/**
 * Describe Gemini calls in a standard Server-Timing header, so the model used,
 * any fallbacks and their durations are visible in browser dev tools.
 * @param {Attempt[]} attempts
 * @returns {string}
 */
export function serverTiming(attempts) {
  return attempts.map((a, i) => `gemini-${i + 1};dur=${a.ms};desc="${a.model} ${a.status} thinking:${a.thinking}"`).join(', ');
}

/**
 * Run a Gemini call, collecting its attempts. On failure the attempts ride on the
 * error, so the server can still report them.
 * @template T
 * @param {(onAttempt: (attempt: Attempt) => void) => Promise<T>} call
 * @returns {Promise<{ value: T, timing: Record<string, string> }>}
 */
async function withAttempts(call) {
  /** @type {Attempt[]} */
  const attempts = [];
  try {
    const value = await call((attempt) => attempts.push(attempt));
    return { value, timing: { 'server-timing': serverTiming(attempts) } };
  } catch (err) {
    if (err instanceof Error) Object.assign(err, { attempts });
    throw err;
  }
}

/**
 * @param {object} deps
 * @param {GeminiClient | null} deps.ai  null = demo mode
 * @param {string | null} deps.version  deployed commit
 * @returns {Record<string, Route>} keyed by "METHOD /path"
 */
export function createRoutes({ ai, version }) {
  return {
    'GET /api/health': async () => ({
      status: 200,
      body: { ok: true, mode: ai ? 'live' : 'demo', model: ai?.model ?? null, version },
    }),

    'POST /api/plan': async (req) => {
      const profile = validateProfile(await readJson(req));
      const facts = deriveFacts(profile);
      if (!ai) return { status: 200, body: { source: 'example', facts, plan: EXAMPLE_PLAN } };
      const { value: raw, timing } = await withAttempts((onAttempt) =>
        ai.generateJson({ system: SYSTEM_INSTRUCTION, prompt: buildPlanPrompt(profile), schema: PLAN_SCHEMA, onAttempt }),
      );
      return { status: 200, body: { source: 'gemini', facts, plan: normalizePlan(raw) }, headers: timing };
    },

    'POST /api/chat': async (req) => {
      const chat = validateChat(await readJson(req));
      if (!ai) throw new HttpError(503, 'The assistant is in demo mode. Set GEMINI_API_KEY on the server to enable chat.');
      const { value: answer, timing } = await withAttempts((onAttempt) =>
        ai.generateText({ system: SYSTEM_INSTRUCTION, contents: buildChatContents(chat), onAttempt }),
      );
      return { status: 200, body: { answer: toPlainText(answer).slice(0, MAX_ANSWER_CHARS) }, headers: timing };
    },
  };
}
