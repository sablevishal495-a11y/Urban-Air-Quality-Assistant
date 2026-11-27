/**
 * Shared Vercel serverless entry. Each file in /api re-exports this handler,
 * so Vercel routes /api/health, /api/plan and /api/chat to the same code the
 * standalone server runs. Files starting with "_" are not deployed as routes.
 *
 * The handler and its rate limiter are created once per warm instance.
 */
import { createHandler, depsFromEnv } from '../src/server.js';

const handler = createHandler(depsFromEnv(process.env));

export default function vercelHandler(req, res) {
  return handler(req, res);
}
