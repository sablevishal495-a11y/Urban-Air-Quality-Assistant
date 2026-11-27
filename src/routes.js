/**
 * The API's routes. Each handler takes the request and returns `{ status, body }`;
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
/** @typedef {{ status: number, body: unknown }} RouteResult */
/** @typedef {(req: import('node:http').IncomingMessage) => Promise<RouteResult>} Route */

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
      const raw = await ai.generateJson({ system: SYSTEM_INSTRUCTION, prompt: buildPlanPrompt(profile), schema: PLAN_SCHEMA });
      return { status: 200, body: { source: 'gemini', facts, plan: normalizePlan(raw) } };
    },

    'POST /api/chat': async (req) => {
      const chat = validateChat(await readJson(req));
      if (!ai) throw new HttpError(503, 'The assistant is in demo mode. Set GEMINI_API_KEY on the server to enable chat.');
      const answer = await ai.generateText({ system: SYSTEM_INSTRUCTION, contents: buildChatContents(chat) });
      return { status: 200, body: { answer: toPlainText(answer).slice(0, MAX_ANSWER_CHARS) } };
    },
  };
}
