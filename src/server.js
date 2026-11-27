/**
 * The request handler and the standalone server entry point.
 * Routes live in routes.js, HTTP helpers in http.js, static files in static.js
 * and environment wiring in config.js.
 */
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ValidationError } from './validation.js';
import { PlanShapeError } from './plan.js';
import { AiError } from './gemini.js';
import { createRateLimiter } from './rateLimit.js';
import { createRoutes, serverTiming } from './routes.js';
import { HttpError, clientIp, sendJson, sendText } from './http.js';
import { serveStatic, PUBLIC_DIR } from './static.js';
import { depsFromEnv } from './config.js';

export { SECURITY_HEADERS } from './http.js';
export { PUBLIC_DIR } from './static.js';
export { depsFromEnv } from './config.js';

const DEFAULT_PORT = 8080;
const HEADERS_TIMEOUT_MS = 20_000;
const REQUEST_TIMEOUT_MS = 130_000;

/**
 * Build the request handler. Everything external is injected so tests can run offline.
 * @param {object} deps
 * @param {import('./gemini.js').GeminiClient | null} deps.ai  null = demo mode (example plan)
 * @param {ReturnType<typeof createRateLimiter>} [deps.limiter]
 * @param {string} [deps.publicDir]
 * @param {boolean} [deps.trustProxy]  read client IP from X-Forwarded-For (Cloud Run, Vercel)
 * @param {string | null} [deps.version]  deployed commit, shown by /api/health
 * @param {(entry: Record<string, unknown>) => void} [deps.log]
 * @returns {(req: http.IncomingMessage, res: http.ServerResponse) => Promise<void>}
 */
export function createHandler({
  ai,
  limiter = createRateLimiter(),
  publicDir = PUBLIC_DIR,
  trustProxy = false,
  version = null,
  log = () => {},
}) {
  const routes = createRoutes({ ai, version });

  return async function handler(req, res) {
    const started = Date.now();
    const { pathname } = new URL(req.url ?? '/', 'http://localhost');
    const isApi = pathname.startsWith('/api/');
    try {
      if (isApi) await handleApi(req, res, pathname);
      else await serveStatic(req, res, pathname, publicDir);
    } catch (err) {
      const { status, body, headers } = toErrorResponse(err);
      if (status >= 500) {
        log({ level: 'error', path: pathname, status, code: err?.code ?? err?.name, message: err?.message, attempts: err?.attempts });
      }
      if (isApi || status !== 404) sendJson(res, status, body, headers);
      else sendText(res, 404, 'Not found');
    } finally {
      log({ level: 'info', method: req.method, path: pathname, status: res.statusCode, ms: Date.now() - started });
    }
  };

  /**
   * @param {http.IncomingMessage} req
   * @param {http.ServerResponse} res
   * @param {string} pathname
   */
  async function handleApi(req, res, pathname) {
    const route = routes[`${req.method} ${pathname}`];
    if (!route) {
      const pathExists = Object.keys(routes).some((key) => key.endsWith(` ${pathname}`));
      throw pathExists ? new HttpError(405, 'Method not allowed') : new HttpError(404, 'Not found');
    }
    if (req.method === 'POST') {
      const verdict = limiter.take(clientIp(req, trustProxy));
      if (!verdict.allowed) {
        throw new HttpError(429, 'Too many requests. Wait a minute and try again.', { 'retry-after': String(verdict.retryAfterSec) });
      }
    }
    const { status, body, headers } = await route(req);
    sendJson(res, status, body, headers);
  }
}

/**
 * Map any thrown error to a safe response. Unknown errors never leak details.
 * @param {unknown} err
 * @returns {{ status: number, body: Record<string, unknown>, headers?: Record<string, string> }}
 */
export function toErrorResponse(err) {
  if (err instanceof ValidationError) return { status: 400, body: { error: 'Please check the form.', details: err.details } };
  if (err instanceof HttpError) return { status: err.status, body: { error: err.message }, headers: err.headers };
  if (err instanceof AiError) return { status: err.status, body: { error: err.message, code: err.code }, headers: attemptHeaders(err) };
  if (err instanceof PlanShapeError) return { status: 502, body: { error: 'The AI returned an incomplete plan. Please try again.' } };
  return { status: 500, body: { error: 'Something went wrong on our side. Please try again.' } };
}

/**
 * A Server-Timing header for errors that carry the Gemini attempts behind them.
 * @param {Error & { attempts?: import('./gemini.js').Attempt[] }} err
 * @returns {Record<string, string> | undefined}
 */
function attemptHeaders(err) {
  return err.attempts?.length ? { 'server-timing': serverTiming(err.attempts) } : undefined;
}

/**
 * Wire up from environment variables and listen.
 * @param {Record<string, string | undefined>} [env]
 */
export function start(env = process.env) {
  const deps = depsFromEnv(env);
  const server = http.createServer(createHandler(deps));
  server.headersTimeout = HEADERS_TIMEOUT_MS;
  server.requestTimeout = REQUEST_TIMEOUT_MS;
  const port = Number(env.PORT) || DEFAULT_PORT;
  server.listen(port, () => {
    const mode = deps.ai ? `Gemini ${deps.ai.model}` : 'demo mode: no GEMINI_API_KEY';
    deps.log({ level: 'info', message: `Smog Season Assistant on http://localhost:${port} (${mode})` });
  });
  const stop = () => server.close(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) start();
