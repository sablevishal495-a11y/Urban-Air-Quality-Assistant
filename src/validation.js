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
 * Strip control characters (keeping newlines and tabs), normalise whitespace and cap length.
 * @param {unknown} value
 * @param {number} max
 */
export function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFKC')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁦-⁩]/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

function pickEnum(value, allowed, name, errors) {
  if (typeof value === 'string' && own(allowed, value)) return value;
  errors.push(`${name} must be one of: ${Object.keys(allowed).join(', ')}`);
  return undefined;
}

function pickNumber(value, min, max, name, errors) {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max) return n;
  errors.push(`${name} must be a number from ${min} to ${max}`);
  return undefined;
}

/**
 * Validate the household profile sent by the form. Unknown fields are dropped.
 * @param {unknown} input
 * @returns {{city:string, reading:number, scale:'in'|'us'|'pm', household:string[], commute:string,
 *   commuteMinutes:number, heating:string, cooking:string, outdoor:string, notes:string,
 *   room?: {areaM2:number, ceilingM:number, ach:number, cadr:number, sourceUgPerHour:number}}}
 */
export function validateProfile(input) {
  const errors = [];
  if (!isPlainObject(input)) throw new ValidationError(['profile must be an object']);

  const city = cleanText(input.city, LIMITS.cityMax);
  if (!city) errors.push('city is required');

  const scale = pickEnum(input.scale, SCALES, 'scale', errors);
  const reading = pickNumber(input.reading, 0, LIMITS.readingMax[scale] ?? 1500, 'reading', errors);

  let household = [];
  if (input.household !== undefined) {
    if (!Array.isArray(input.household) || input.household.length > Object.keys(HOUSEHOLD).length) {
      errors.push('household must be a short list');
    } else {
      household = [...new Set(input.household)].filter((h) => typeof h === 'string' && own(HOUSEHOLD, h));
      if (household.length !== new Set(input.household).size) errors.push('household contains an unknown value');
    }
  }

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
        areaM2: pickNumber(input.room.areaM2, 2, 500, 'room.areaM2', errors),
        ceilingM: pickNumber(input.room.ceilingM, 2, 8, 'room.ceilingM', errors),
        ach: pickNumber(input.room.ach, 0, 20, 'room.ach', errors),
        cadr: pickNumber(input.room.cadr, 0, 3000, 'room.cadr', errors),
        sourceUgPerHour: pickNumber(input.room.sourceUgPerHour ?? 0, 0, 100_000, 'room.sourceUgPerHour', errors),
      };
    }
  }

  if (errors.length) throw new ValidationError(errors);
  return profile;
}

/**
 * Validate a follow-up chat request.
 * @param {unknown} input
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

  const planSummary = cleanText(input.planSummary, 1000);
  if (errors.length) throw new ValidationError(errors);
  return { question, profile, history, planSummary };
}
