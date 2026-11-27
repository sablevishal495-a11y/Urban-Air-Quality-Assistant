/**
 * Serve files from the public folder for local runs and Docker. On Vercel the
 * platform serves public/ itself and only /api reaches the Node handler.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HttpError, withSecurityHeaders } from './http.js';

export const PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

/** File types we serve; anything else is a 404. */
const MIME = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
});

/** Pages are revalidated on every load; assets are cached for an hour. */
const HTML_CACHE = 'no-cache';
const ASSET_CACHE = 'public, max-age=3600';

/**
 * Map a URL path to a file inside `publicDir`, refusing anything that escapes it.
 * @param {string} pathname  URL path, still percent-encoded
 * @param {string} publicDir absolute path
 * @returns {string} absolute file path
 */
export function resolvePublicFile(pathname, publicDir) {
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    throw new HttpError(400, 'Bad path');
  }
  // NUL bytes and backslashes never appear in our URLs. Refusing backslashes everywhere
  // gives the same answer on Windows (where they are separators) and Linux (where they are not).
  if (rel.includes('\0') || rel.includes('\\')) throw new HttpError(400, 'Bad path');
  if (rel.endsWith('/')) rel += 'index.html';

  const file = path.resolve(publicDir, `.${path.posix.normalize(rel)}`);
  const insidePublic = file === publicDir || file.startsWith(publicDir + path.sep);
  if (!insidePublic || path.basename(file).startsWith('.')) throw new HttpError(404, 'Not found');
  return file;
}

/**
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {string} pathname
 * @param {string} publicDir
 */
export async function serveStatic(req, res, pathname, publicDir) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
  const file = resolvePublicFile(pathname, publicDir);
  const type = MIME[path.extname(file).toLowerCase()];
  if (!type) throw new HttpError(404, 'Not found');

  let data;
  try {
    data = await readFile(file);
  } catch {
    throw new HttpError(404, 'Not found');
  }
  const cache = type.startsWith('text/html') ? HTML_CACHE : ASSET_CACHE;
  res.writeHead(200, withSecurityHeaders({ 'content-type': type, 'content-length': data.length, 'cache-control': cache }));
  res.end(req.method === 'HEAD' ? undefined : data);
}
