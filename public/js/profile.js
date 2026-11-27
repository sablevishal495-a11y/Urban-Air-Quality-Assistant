/**
 * The household form: builds its controls from the shared vocabulary, reads
 * it into a profile, validates it, and remembers it in this browser.
 */
import { SCALES, toPm25 } from './core/aqi.js';
import { SEAL_OPTIONS, SOURCE_OPTIONS } from './core/room.js';
import { HOUSEHOLD, COMMUTE, HEATING, COOKING, OUTDOOR, LIMITS } from './core/options.js';
import { el, byId, inputById, selectById, textareaById, fillSelect } from './dom.js';

const STORAGE_KEY = 'smog-assistant-profile-v1';
/** Household members ticked in the example profile. */
const DEFAULT_HOUSEHOLD = ['children', 'respiratory'];
/** Fields saved to and restored from browser storage, by element id. */
const STORED_FIELDS = [
  'city',
  'reading',
  'scale',
  'commute',
  'commuteMinutes',
  'heating',
  'cooking',
  'outdoor',
  'notes',
  'areaM2',
  'ceilingM',
  'ach',
  'cadr',
  'source',
];

/** @typedef {import('../../src/validation.js').Profile} Profile */
/** @typedef {import('../../src/validation.js').Room} Room */

/** Fill the selects and household checkboxes. Call once at start-up. */
export function buildControls() {
  fillSelect(selectById('scale'), SCALES, 'in');
  fillSelect(selectById('commute'), COMMUTE, 'car');
  fillSelect(selectById('heating'), HEATING, 'electric');
  fillSelect(selectById('cooking'), COOKING, 'lpg');
  fillSelect(selectById('outdoor'), OUTDOOR, 'morning');
  fillSelect(selectById('ach'), Object.fromEntries(SEAL_OPTIONS.map((o) => [o.value, o.label])), '0.7');
  fillSelect(selectById('source'), Object.fromEntries(SOURCE_OPTIONS.map((o) => [o.value, o.label])), '0');

  const group = byId('household');
  for (const [key, label] of Object.entries(HOUSEHOLD)) {
    const box = el('input');
    box.type = 'checkbox';
    box.name = 'household';
    box.value = key;
    box.id = `h-${key}`;
    box.checked = DEFAULT_HOUSEHOLD.includes(key);
    const wrapper = el('label', 'chk');
    wrapper.htmlFor = box.id;
    wrapper.append(box, document.createTextNode(label));
    group.append(wrapper);
  }
}

/** @returns {HTMLInputElement[]} */
function householdBoxes() {
  return [...document.querySelectorAll('input[name="household"]')].map((n) => /** @type {HTMLInputElement} */ (n));
}

/** @returns {Room} */
export function readRoom() {
  return {
    areaM2: Number(inputById('areaM2').value),
    ceilingM: Number(inputById('ceilingM').value),
    ach: Number(selectById('ach').value),
    cadr: Number(inputById('cadr').value),
    sourceUgPerHour: Number(selectById('source').value),
  };
}

/** @returns {Profile} */
export function readProfile() {
  return {
    city: inputById('city').value.trim(),
    reading: Number(inputById('reading').value),
    scale: /** @type {Profile['scale']} */ (selectById('scale').value),
    household: householdBoxes()
      .filter((b) => b.checked)
      .map((b) => b.value),
    commute: selectById('commute').value,
    commuteMinutes: Number(inputById('commuteMinutes').value) || 0,
    heating: selectById('heating').value,
    cooking: selectById('cooking').value,
    outdoor: selectById('outdoor').value,
    notes: textareaById('notes').value.trim().slice(0, LIMITS.notesMax),
    room: readRoom(),
  };
}

/** Outdoor PM2.5 from the form, clamped to the selected scale's range. */
export function outdoorPm() {
  const scale = /** @type {Profile['scale']} */ (selectById('scale').value);
  const max = LIMITS.readingMax[scale] ?? LIMITS.readingMax.pm;
  const reading = Math.min(max, Math.max(0, Number(inputById('reading').value) || 0));
  return toPm25(reading, scale);
}

/**
 * Check the fields the server requires and mark invalid ones for assistive tech.
 * @returns {string[]} problems, empty when the form is valid
 */
export function validateForm() {
  const problems = [];
  const city = inputById('city');
  const cityOk = Boolean(city.value.trim());
  city.setAttribute('aria-invalid', String(!cityOk));
  if (!cityOk) problems.push('Enter your city or neighbourhood.');

  const reading = inputById('reading');
  const max = LIMITS.readingMax[selectById('scale').value];
  const value = Number(reading.value);
  const readingOk = reading.value !== '' && value >= 0 && value <= max;
  reading.setAttribute('aria-invalid', String(!readingOk));
  if (!readingOk) problems.push(`Enter a reading from 0 to ${max}.`);
  return problems;
}

/** Remember the form in this browser. Storage may be blocked; that is fine. */
export function saveProfile() {
  try {
    const data = Object.fromEntries(STORED_FIELDS.map((id) => [id, /** @type {HTMLInputElement} */ (byId(id)).value]));
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...data, household: readProfile().household }));
  } catch {
    /* storage unavailable: nothing to do */
  }
}

/** Restore a saved form, ignoring anything missing or malformed. */
export function loadProfile() {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (!data || typeof data !== 'object') return;
    for (const id of STORED_FIELDS) {
      const field = document.getElementById(id);
      if (field && typeof data[id] === 'string') /** @type {HTMLInputElement} */ (field).value = data[id];
    }
    if (Array.isArray(data.household)) {
      for (const box of householdBoxes()) box.checked = data.household.includes(box.value);
    }
  } catch {
    /* corrupt or blocked storage: keep defaults */
  }
}
