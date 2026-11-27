/** Thin client for the app's own API. Errors carry a user-facing message. */

export class ApiError extends Error {
  /** @param {string} message @param {string[]} [details] */
  constructor(message, details = []) {
    super(message);
    this.name = 'ApiError';
    this.details = details;
  }
}

/**
 * POST JSON and return the parsed response, or throw an ApiError with the server's message.
 * @param {string} url
 * @param {unknown} body
 * @returns {Promise<any>}
 */
export async function postJson(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error || 'Something went wrong. Please try again.', data.details);
  return data;
}

/**
 * @returns {Promise<{ ok: boolean, mode: 'live' | 'demo', model: string | null } | null>} null if unreachable
 */
export async function getHealth() {
  try {
    const res = await fetch('/api/health');
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}
