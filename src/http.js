/**
 * Low-level HTTP helpers: errors, JSON bodies, responses and security headers.
 * Nothing here knows about the app's routes.
 */

/** @typedef {import('node:http').IncomingMessage} Request */
/** @typedef {import('node:http').ServerResponse} Response */

/** Largest JSON body the API accepts. Profiles are well under 4 KB. */
export const MAX_BODY_BYTES = 16 * 1024;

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

/** An error that maps directly to an HTTP status and a user-facing message. */
export class HttpError extends Error {
  /**
   * @param {number} status
   * @param {string} message  safe to show to users
   * @param {Record<string, string>} [headers]  extra response headers, e.g. Retry-After
   */
  constructor(status, message, headers = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.headers = headers;
  }
}

/**
 * Read and parse a JSON request body, enforcing content type and size.
 * @param {Request} req
 * @returns {Promise<unknown>}
 */
export async function readJson(req) {
  const type = String(req.headers['content-type'] ?? '');
  if (!type.toLowerCase().startsWith('application/json')) throw new HttpError(415, 'Send JSON with Content-Type: application/json');
  if (Number(req.headers['content-length']) > MAX_BODY_BYTES) throw new HttpError(413, 'Request is too large');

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

/**
 * Client address for rate limiting. Only trusts X-Forwarded-For behind a known proxy.
 * @param {Request} req
 * @param {boolean} trustProxy
 */
export function clientIp(req, trustProxy) {
  if (trustProxy) {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded) return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress ?? 'unknown';
}

/** @param {Record<string, string | number>} [extra] */
export function withSecurityHeaders(extra = {}) {
  return { ...SECURITY_HEADERS, ...extra };
}

/**
 * @param {Response} res
 * @param {number} status
 * @param {unknown} body
 * @param {Record<string, string>} [headers]
 */
export function sendJson(res, status, body, headers = {}) {
  if (res.headersSent) {
    res.end();
    return;
  }
  res.writeHead(
    status,
    withSecurityHeaders({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers }),
  );
  res.end(JSON.stringify(body));
}

/**
 * @param {Response} res
 * @param {number} status
 * @param {string} text
 */
export function sendText(res, status, text) {
  res.writeHead(status, withSecurityHeaders({ 'content-type': 'text/plain; charset=utf-8' }));
  res.end(text);
}
