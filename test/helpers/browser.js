/**
 * Load public/index.html into jsdom and expose the browser globals the
 * front-end modules use, so they can be tested in Node without a browser.
 * The page's own <script> is not run; tests import modules themselves.
 */
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const PAGE = readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8');

/** Globals the modules in public/js read at call time. */
const BROWSER_GLOBALS = ['window', 'document', 'localStorage', 'HTMLElement', 'HTMLButtonElement'];

/**
 * Create a fresh page and point the globals at it.
 * @param {{ fetch?: typeof fetch }} [options]  stub for the app's API calls
 * @returns {import('jsdom').DOMWindow}
 */
export function loadPage({ fetch } = {}) {
  const { window } = new JSDOM(PAGE, { url: 'http://localhost/' });
  for (const name of BROWSER_GLOBALS) {
    Object.defineProperty(globalThis, name, { value: name === 'window' ? window : window[name], configurable: true, writable: true });
  }
  if (fetch) globalThis.fetch = fetch;
  return window;
}

/**
 * A fetch stub that answers by "METHOD /path" and records each call.
 * @param {Record<string, (body: any) => { status?: number, body: unknown }>} routes
 */
export function stubFetch(routes) {
  /** @type {{ method: string, path: string, body: any }[]} */
  const calls = [];
  const stub = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const path = new URL(url, 'http://localhost/').pathname;
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, body });
    const route = routes[`${method} ${path}`];
    if (!route) return new Response('{"error":"Not found"}', { status: 404 });
    const reply = route(body);
    return new Response(JSON.stringify(reply.body), { status: reply.status ?? 200, headers: { 'content-type': 'application/json' } });
  };
  stub.calls = calls;
  return stub;
}

/**
 * Wait until `condition()` is truthy, for UI updates that follow an awaited fetch.
 * @param {() => unknown} condition
 */
export async function waitFor(condition, timeoutMs = 2000) {
  const started = Date.now();
  while (!condition()) {
    if (Date.now() - started > timeoutMs) throw new Error('Timed out waiting for the page to update');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
