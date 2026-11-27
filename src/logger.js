/**
 * Structured JSON logs, one object per line, readable by Vercel and Cloud Logging.
 * Callers never pass request bodies, so user notes and API keys stay out of logs.
 * @param {Record<string, unknown>} entry
 */
export function logJson(entry) {
  console.log(JSON.stringify({ time: new Date().toISOString(), ...entry }));
}
