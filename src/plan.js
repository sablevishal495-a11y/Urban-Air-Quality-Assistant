/**
 * Normalise a model-generated plan: keep only known fields, coerce types,
 * cap lengths and counts. The browser renders with textContent, but the
 * server still refuses to pass through anything it did not expect.
 */

export class PlanShapeError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'PlanShapeError';
  }
}

/** @typedef {'low' | 'medium' | 'high'} Exposure */
/** @typedef {'easy' | 'medium' | 'hard'} Effort */
/** @typedef {{ time: string, activity: string, exposure: Exposure, why: string }} RoutineStep */
/** @typedef {{ title: string, how: string, impact: string }} ActionCard */
/** @typedef {{ from: string, to: string, impact: string, emissionCut: string, effort: Effort }} Swap */
/**
 * @typedef {object} Plan
 * @property {string} title
 * @property {string} summary
 * @property {RoutineStep[]} routine
 * @property {ActionCard[]} indoor
 * @property {Swap[]} swaps
 * @property {ActionCard[]} community
 * @property {string[]} watchFor
 */

/** Most items kept per section, and longest text kept per field. */
const MAX_ITEMS = Object.freeze({ routine: 10, indoor: 8, swaps: 8, community: 6, watchFor: 6 });
const MAX_CHARS = Object.freeze({ title: 120, summary: 800, heading: 160, activity: 200, short: 200, text: 400 });

/** @type {readonly Exposure[]} */
const EXPOSURES = ['low', 'medium', 'high'];
/** @type {readonly Effort[]} */
const EFFORTS = ['easy', 'medium', 'hard'];
const TIME_24H = /^([01]\d|2[0-3]):[0-5]\d$/;

/** @param {unknown} v @param {number} [max] */
const str = (v, max = MAX_CHARS.text) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
/** @template T @param {unknown} v @param {readonly T[]} allowed @param {T} fallback @returns {T} */
const oneOf = (v, allowed, fallback) => (allowed.includes(/** @type {T} */ (v)) ? /** @type {T} */ (v) : fallback);
/** @param {unknown} v @param {number} max @returns {any[]} */
const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);

/**
 * @param {unknown} raw  parsed JSON from the model
 * @returns {Plan}
 */
export function normalizePlan(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new PlanShapeError('Plan is not an object');
  const source = /** @type {Record<string, unknown>} */ (raw);

  /** @type {Plan} */
  const plan = {
    title: str(source.title, MAX_CHARS.title) || 'Your smog plan',
    summary: str(source.summary, MAX_CHARS.summary),
    routine: list(source.routine, MAX_ITEMS.routine)
      .map(toRoutineStep)
      .filter((s) => s.activity)
      .sort((a, b) => a.time.localeCompare(b.time)),
    indoor: list(source.indoor, MAX_ITEMS.indoor)
      .map(toActionCard)
      .filter((c) => c.title),
    swaps: list(source.swaps, MAX_ITEMS.swaps)
      .map(toSwap)
      .filter((s) => s.from && s.to),
    community: list(source.community, MAX_ITEMS.community)
      .map(toActionCard)
      .filter((c) => c.title),
    watchFor: list(source.watchFor, MAX_ITEMS.watchFor)
      .map((w) => str(w, MAX_CHARS.short))
      .filter(Boolean),
  };

  if (!plan.routine.length && !plan.indoor.length && !plan.swaps.length) {
    throw new PlanShapeError('Plan has no usable sections');
  }
  return plan;
}

/** @param {any} s @returns {RoutineStep} */
function toRoutineStep(s) {
  const time = str(s?.time, 5);
  return {
    time: TIME_24H.test(time) ? time : '',
    activity: str(s?.activity, MAX_CHARS.activity),
    exposure: oneOf(s?.exposure, EXPOSURES, 'medium'),
    why: str(s?.why),
  };
}

/** @param {any} c @returns {ActionCard} */
function toActionCard(c) {
  return { title: str(c?.title, MAX_CHARS.heading), how: str(c?.how), impact: str(c?.impact) };
}

/** @param {any} s @returns {Swap} */
function toSwap(s) {
  return {
    from: str(s?.from, MAX_CHARS.heading),
    to: str(s?.to, MAX_CHARS.heading),
    impact: str(s?.impact),
    emissionCut: str(s?.emissionCut, MAX_CHARS.short),
    effort: oneOf(s?.effort, EFFORTS, 'medium'),
  };
}

/**
 * Chat replies are shown as plain text. Remove Markdown emphasis, headings
 * and code fences the model sometimes adds, keeping list numbers and line breaks.
 * @param {string} text
 */
export function toPlainText(text) {
  return String(text)
    .replace(/```[a-z]*\n?/gi, '') // code fences
    .replace(/^#{1,6}\s+/gm, '') // headings
    .replace(/(\*\*|__)(.+?)\1/g, '$2') // **bold** and __bold__
    .replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s).,:;!?]|$)/gm, '$1$2') // *italic* and _italic_
    .replace(/^[ \t]*[*-][ \t]+/gm, '• ') // bullet markers
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
