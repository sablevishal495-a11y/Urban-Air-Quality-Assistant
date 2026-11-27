import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { validateProfile, validateChat, ValidationError } from './validation.js';
import { SYSTEM_INSTRUCTION, PLAN_SCHEMA, buildPlanPrompt, buildChatContents, deriveFacts } from './prompts.js';
import { normalizePlan, toPlainText, PlanShapeError } from './plan.js';
import { createGeminiClient, AiError } from './gemini.js';
import { createRateLimiter } from './rateLimit.js';
import { EXAMPLE_PLAN } from '../public/js/core/examplePlan.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
export const PUBLIC_DIR = path.resolve(ROOT, '..', 'public');
const MAX_BODY_BYTES = 16 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
};

export const SECURITY_HEADERS = Object.freeze({
  'content-security-policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
});

class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

/**
 * Build the request handler. Everything external is injected so tests can run offline.
 * @param {object} deps
 * @param {ReturnType<typeof createGeminiClient> | null} deps.ai  null = demo mode (example plan)
 * @param {ReturnType<typeof createRateLimiter>} [deps.limiter]
 * @param {string} [deps.publicDir]
 * @param {boolean} [deps.trustProxy]  read client IP from X-Forwarded-For (Cloud Run, load balancers)
 * @param {string | null} [deps.version]  deployed commit, shown by /api/health
 * @param {(msg: object) => void} [deps.log]
 */
export function createHandler({ ai, limiter = createRateLimiter(), publicDir = PUBLIC_DIR, trustProxy = false, version = null, log = () => {} }) {
  const routes = {
    'GET /api/health': async () => ({ status: 200, body: { ok: true, mode: ai ? 'live' : 'demo', model: ai?.model ?? null, version } }),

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
      return { status: 200, body: { answer: toPlainText(answer).slice(0, 4000) } };
    },
  };

  return async function handler(req, res) {
    const started = Date.now();
    const url = new URL(req.url ?? '/', 'http://localhost');
    const isApi = url.pathname.startsWith('/api/');
    try {
      if (isApi) {
        const route = routes[`${req.method} ${url.pathname}`];
        if (!route) {
          const known = Object.keys(routes).some((r) => r.endsWith(` ${url.pathname}`));
          throw new HttpError(known ? 405 : 404, known ? 'Method not allowed' : 'Not found');
        }
        if (req.method === 'POST') {
          const verdict = limiter.take(clientIp(req, trustProxy));
          if (!verdict.allowed) {
            throw new HttpError(429, 'Too many requests. Wait a minute and try again.', { 'retry-after': String(verdict.retryAfterSec) });
          }
        }
        const { status, body } = await route(req);
        sendJson(res, status, body);
      } else {
        await serveStatic(req, res, url.pathname, publicDir);
      }
    } catch (err) {
      const { status, body, headers } = toErrorResponse(err);
      if (status >= 500) log({ level: 'error', path: url.pathname, status, code: err?.code ?? err?.name, message: err?.message });
      if (isApi || status !== 404) sendJson(res, status, body, headers);
      else sendText(res, 404, 'Not found');
    } finally {
      log({ level: 'info', method: req.method, path: url.pathname, status: res.statusCode, ms: Date.now() - started });
    }
  };
}

function toErrorResponse(err) {
  if (err instanceof ValidationError) return { status: 400, body: { error: 'Please check the form.', details: err.details } };
  if (err instanceof HttpError) return { status: err.status, body: { error: err.message }, headers: err.extra };
  if (err instanceof AiError) return { status: err.status, body: { error: err.message, code: err.code } };
  if (err instanceof PlanShapeError) return { status: 502, body: { error: 'The AI returned an incomplete plan. Please try again.' } };
  return { status: 500, body: { error: 'Something went wrong on our side. Please try again.' } };
}

function clientIp(req, trustProxy) {
  if (trustProxy) {
    const fwd = req.headers['x-forwarded-for'];
    if (typeof fwd === 'string' && fwd) return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress ?? 'unknown';
}

async function readJson(req) {
  const type = String(req.headers['content-type'] ?? '');
  if (!type.toLowerCase().startsWith('application/json')) throw new HttpError(415, 'Send JSON with Content-Type: application/json');
  const declared = Number(req.headers['content-length']);
  if (declared > MAX_BODY_BYTES) throw new HttpError(413, 'Request is too large');

  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'Request is too large');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'Request body is not valid JSON');
  }
}

function baseHeaders(extra = {}) {
  return { ...SECURITY_HEADERS, ...extra };
}

function sendJson(res, status, body, headers = {}) {
  if (res.headersSent) return res.end();
  res.writeHead(status, baseHeaders({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers }));
  res.end(JSON.stringify(body));
}

function sendText(res, status, text) {
  res.writeHead(status, baseHeaders({ 'content-type': 'text/plain; charset=utf-8' }));
  res.end(text);
}

async function serveStatic(req, res, pathname, publicDir) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    throw new HttpError(400, 'Bad path');
  }
  if (rel.includes('\0')) throw new HttpError(400, 'Bad path');
  if (rel.endsWith('/')) rel += 'index.html';

  const file = path.resolve(publicDir, `.${path.posix.normalize(rel)}`);
  // Refuse anything that resolves outside the public folder.
  if (file !== publicDir && !file.startsWith(publicDir + path.sep)) throw new HttpError(404, 'Not found');
  if (path.basename(file).startsWith('.')) throw new HttpError(404, 'Not found');

  const type = MIME[path.extname(file).toLowerCase()];
  if (!type) throw new HttpError(404, 'Not found');

  let data;
  try {
    data = await readFile(file);
  } catch {
    throw new HttpError(404, 'Not found');
  }
  const cache = type.startsWith('text/html') ? 'no-cache' : 'public, max-age=3600';
  res.writeHead(200, baseHeaders({ 'content-type': type, 'content-length': data.length, 'cache-control': cache }));
  res.end(req.method === 'HEAD' ? undefined : data);
}

/**
 * Build the dependencies from environment variables. Used by the standalone
 * server and by the Vercel functions in /api, so both behave the same.
 * @param {Record<string, string | undefined>} env
 */
export function depsFromEnv(env = process.env) {
  const apiKey = env.GEMINI_API_KEY?.trim();
  const ai = apiKey
    ? createGeminiClient({ apiKey, model: env.GEMINI_MODEL?.trim() || undefined, timeoutMs: Number(env.GEMINI_TIMEOUT_MS) || 50_000 })
    : null;
  return {
    ai,
    limiter: createRateLimiter({ limit: Number(env.RATE_LIMIT_PER_MIN) || 10 }),
    // Vercel and Cloud Run sit behind a proxy that sets X-Forwarded-For.
    trustProxy: env.TRUST_PROXY === '1' || Boolean(env.VERCEL),
    version: env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
    log: (entry) => console.log(JSON.stringify({ time: new Date().toISOString(), ...entry })),
  };
}

/** Wire up from environment variables and listen. */
export function start(env = process.env) {
  const deps = depsFromEnv(env);
  const { ai, log } = deps;
  const server = http.createServer(createHandler(deps));
  server.headersTimeout = 20_000;
  server.requestTimeout = 90_000;
  const port = Number(env.PORT) || 8080;
  server.listen(port, () => {
    log({ level: 'info', message: `Smog Season Assistant on http://localhost:${port} (${ai ? `Gemini ${ai.model}` : 'demo mode: no GEMINI_API_KEY'})` });
  });
  const stop = () => server.close(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) start();
