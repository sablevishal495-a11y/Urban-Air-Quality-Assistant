/**
 * Normalise a model-generated plan: keep only known fields, coerce types,
 * cap lengths and counts. The browser renders with textContent, but the
 * server still refuses to pass through anything it did not expect.
 */

export class PlanShapeError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PlanShapeError';
  }
}

const str = (v, max = 400) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const oneOf = (v, allowed, fallback) => (allowed.includes(v) ? v : fallback);
const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** @param {unknown} raw */
export function normalizePlan(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new PlanShapeError('Plan is not an object');

  const plan = {
    title: str(raw.title, 120) || 'Your smog plan',
    summary: str(raw.summary, 800),
    routine: list(raw.routine, 10)
      .map((s) => ({
        time: TIME.test(str(s?.time, 5)) ? str(s.time, 5) : '',
        activity: str(s?.activity, 200),
        exposure: oneOf(s?.exposure, ['low', 'medium', 'high'], 'medium'),
        why: str(s?.why),
      }))
      .filter((s) => s.activity)
      .sort((a, b) => a.time.localeCompare(b.time)),
    indoor: list(raw.indoor, 8).map(card).filter((c) => c.title),
    swaps: list(raw.swaps, 8)
      .map((s) => ({
        from: str(s?.from, 160),
        to: str(s?.to, 160),
        impact: str(s?.impact),
        emissionCut: str(s?.emissionCut, 200),
        effort: oneOf(s?.effort, ['easy', 'medium', 'hard'], 'medium'),
      }))
      .filter((s) => s.from && s.to),
    community: list(raw.community, 6).map(card).filter((c) => c.title),
    watchFor: list(raw.watchFor, 6).map((w) => str(w, 200)).filter(Boolean),
  };

  if (!plan.routine.length && !plan.indoor.length && !plan.swaps.length) {
    throw new PlanShapeError('Plan has no usable sections');
  }
  return plan;
}

/**
 * Chat replies are shown as plain text. Remove Markdown emphasis, headings
 * and code fences the model sometimes adds, keeping list numbers and line breaks.
 * @param {string} text
 */
export function toPlainText(text) {
  return String(text)
    .replace(/```[a-z]*\n?/gi, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s).,:;!?]|$)/gm, '$1$2')
    .replace(/^[ \t]*[*-][ \t]+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function card(c) {
  return { title: str(c?.title, 160), how: str(c?.how), impact: str(c?.impact) };
}
