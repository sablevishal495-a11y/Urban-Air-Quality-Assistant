import { HOUSEHOLD, COMMUTE, HEATING, COOKING, OUTDOOR, LIMITS } from '../public/js/core/options.js';
import { SCALES } from '../public/js/core/aqi.js';

export class ValidationError extends Error {
  /** @param {string[]} details */
  constructor(details) {
    super('Invalid request');
    this.name = 'ValidationError';
    this.details = details;
  }
}

/**
 * Strip control and invisible formatting characters, normalise whitespace and cap length.
 * @param {unknown} value
 * @param {number} max
 */
export function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  return (
    value
      .normalize('NFKC')
      // Drop control (Cc) and invisible format (Cf) characters such as zero-width spaces and
      // bidi overrides, but keep line breaks and tabs.
      .replace(/(?![\n\r\t])[\p{Cc}\p{Cf}]/gu, '')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .slice(0, max)
  );
}

/**
 * @typedef {object} Room
 * @property {number} areaM2
 * @property {number} ceilingM
 * @property {number} ach  air changes per hour
 * @property {number} cadr  purifier clean-air delivery rate, m³/h
 * @property {number} sourceUgPerHour  indoor PM2.5 emission while active
 */

/**
 * A validated household profile. Enum fields hold keys from public/js/core/options.js.
 * @typedef {object} Profile
 * @property {string} city
 * @property {number} reading
 * @property {'in'|'us'|'pm'} scale
 * @property {string[]} household
 * @property {string} commute
 * @property {number} commuteMinutes
 * @property {string} heating
 * @property {string} cooking
 * @property {string} outdoor
 * @property {string} notes
 * @property {Room} [room]
 */

/** @typedef {{ role: 'user' | 'assistant', text: string }} ChatTurn */
/** @typedef {{ question: string, profile: Profile, history: ChatTurn[], planSummary: string }} ChatRequest */

/**
 * Accepted ranges for the room calculator, as [min, max]. Wide enough for real homes,
 * tight enough to reject nonsense before it reaches the model.
 * @type {Readonly<Record<keyof Room, [number, number]>>}
 */
const ROOM_RANGES = Object.freeze({
  areaM2: [2, 500],
  ceilingM: [2, 8],
  ach: [0, 20],
  cadr: [0, 3000],
  sourceUgPerHour: [0, 100_000],
});

/**
 * @param {unknown} v
 * @returns {v is Record<string, any>}
 */
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** @param {object} obj @param {string} key */
const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

/**
 * @param {unknown} value
 * @param {Readonly<Record<string, string>>} allowed
 * @param {string} name
 * @param {string[]} errors  collects problems instead of throwing, so the user sees them all at once
 * @returns {any} the key, or undefined when invalid
 */
function pickEnum(value, allowed, name, errors) {
  if (typeof value === 'string' && own(allowed, value)) return value;
  errors.push(`${name} must be one of: ${Object.keys(allowed).join(', ')}`);
  return undefined;
}

/**
 * Accepts numbers and numeric strings (form fields) within [min, max].
 * @param {unknown} value
 * @param {number} min
 * @param {number} max
 * @param {string} name
 * @param {string[]} errors
 * @returns {number} the number, or undefined when invalid
 */
function pickNumber(value, min, max, name, errors) {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max) return n;
  errors.push(`${name} must be a number from ${min} to ${max}`);
  return undefined;
}

/**
 * Validate the household profile sent by the form. Unknown fields are dropped.
 * @param {unknown} input
 * @returns {Profile}
 */
export function validateProfile(input) {
  const errors = [];
  if (!isPlainObject(input)) throw new ValidationError(['profile must be an object']);

  const city = cleanText(input.city, LIMITS.cityMax);
  if (!city) errors.push('city is required');

  const scale = pickEnum(input.scale, SCALES, 'scale', errors);
  const reading = pickNumber(input.reading, 0, LIMITS.readingMax[scale] ?? LIMITS.readingMax.pm, 'reading', errors);

  let household = [];
  if (input.household !== undefined) {
    if (!Array.isArray(input.household) || input.household.length > Object.keys(HOUSEHOLD).length) {
      errors.push('household must be a short list');
    } else {
      household = [...new Set(input.household)].filter((h) => typeof h === 'string' && own(HOUSEHOLD, h));
      if (household.length !== new Set(input.household).size) errors.push('household contains an unknown value');
    }
  }

  /** @type {Profile} */
  const profile = {
    city,
    reading,
    scale,
    household,
    commute: pickEnum(input.commute, COMMUTE, 'commute', errors),
    commuteMinutes: pickNumber(input.commuteMinutes ?? 0, 0, LIMITS.commuteMinutesMax, 'commuteMinutes', errors),
    heating: pickEnum(input.heating, HEATING, 'heating', errors),
    cooking: pickEnum(input.cooking, COOKING, 'cooking', errors),
    outdoor: pickEnum(input.outdoor, OUTDOOR, 'outdoor', errors),
    notes: cleanText(input.notes, LIMITS.notesMax),
  };

  if (input.room !== undefined) {
    if (!isPlainObject(input.room)) errors.push('room must be an object');
    else {
      profile.room = {
        areaM2: pickNumber(input.room.areaM2, ...ROOM_RANGES.areaM2, 'room.areaM2', errors),
        ceilingM: pickNumber(input.room.ceilingM, ...ROOM_RANGES.ceilingM, 'room.ceilingM', errors),
        ach: pickNumber(input.room.ach, ...ROOM_RANGES.ach, 'room.ach', errors),
        cadr: pickNumber(input.room.cadr, ...ROOM_RANGES.cadr, 'room.cadr', errors),
        sourceUgPerHour: pickNumber(input.room.sourceUgPerHour ?? 0, ...ROOM_RANGES.sourceUgPerHour, 'room.sourceUgPerHour', errors),
      };
    }
  }

  if (errors.length) throw new ValidationError(errors);
  return profile;
}

/**
 * Validate a follow-up chat request.
 * @param {unknown} input
 * @returns {ChatRequest}
 */
export function validateChat(input) {
  if (!isPlainObject(input)) throw new ValidationError(['body must be an object']);
  const errors = [];
  const question = cleanText(input.question, LIMITS.questionMax);
  if (!question) errors.push('question is required');

  let profile;
  try {
    profile = validateProfile(input.profile);
  } catch (e) {
    if (e instanceof ValidationError) errors.push(...e.details.map((d) => `profile: ${d}`));
    else throw e;
  }

  /** @type {ChatTurn[]} */
  const history = [];
  if (input.history !== undefined) {
    if (!Array.isArray(input.history)) errors.push('history must be a list');
    else {
      for (const turn of input.history.slice(-LIMITS.historyTurns)) {
        if (!isPlainObject(turn) || (turn.role !== 'user' && turn.role !== 'assistant')) {
          errors.push('history turns need role user or assistant');
          break;
        }
        const text = cleanText(turn.text, LIMITS.historyTextMax);
        if (text) history.push({ role: turn.role, text });
      }
    }
  }

  const planSummary = cleanText(input.planSummary, LIMITS.planSummaryMax);
  if (errors.length) throw new ValidationError(errors);
  return { question, profile, history, planSummary };
}
