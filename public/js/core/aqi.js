/**
 * Air-quality conversions shared by the browser and the server.
 *
 * Breakpoints map an index value to a PM2.5 concentration (µg/m³, 24-hour).
 *  - US EPA, 2024 revision of the PM2.5 NAAQS breakpoints.
 *  - India CPCB National Air Quality Index.
 */

/** @typedef {[number, number, number, number]} Breakpoint [indexLow, indexHigh, concLow, concHigh] */

/** @type {readonly Breakpoint[]} */
export const US_BREAKPOINTS = Object.freeze([
  [0, 50, 0, 9.0],
  [51, 100, 9.1, 35.4],
  [101, 150, 35.5, 55.4],
  [151, 200, 55.5, 125.4],
  [201, 300, 125.5, 225.4],
  [301, 500, 225.5, 325.4],
]);

/** @type {readonly Breakpoint[]} */
export const INDIA_BREAKPOINTS = Object.freeze([
  [0, 50, 0, 30],
  [51, 100, 31, 60],
  [101, 200, 61, 90],
  [201, 300, 91, 120],
  [301, 400, 121, 250],
  [401, 500, 251, 380],
]);

/** WHO 2021 24-hour PM2.5 guideline, µg/m³. */
export const WHO_24H_PM25 = 15;

/** Berkeley Earth rule of thumb: 22 µg/m³ PM2.5 breathed for 24 h ≈ one cigarette. */
export const PM25_PER_CIGARETTE = 22;

export const SCALES = Object.freeze({
  in: 'India AQI',
  us: 'US AQI',
  pm: 'PM2.5 µg/m³',
});

/**
 * Convert a reading on one of the supported scales to PM2.5 µg/m³.
 * Values above the top breakpoint are extrapolated along the last segment.
 * @param {number} value
 * @param {'in'|'us'|'pm'} scale
 * @returns {number}
 */
export function toPm25(value, scale) {
  const v = Number(value);
  if (!Number.isFinite(v) || v < 0) throw new RangeError('Reading must be a non-negative number');
  if (scale === 'pm') return v;
  const table = scale === 'us' ? US_BREAKPOINTS : scale === 'in' ? INDIA_BREAKPOINTS : null;
  if (!table) throw new RangeError(`Unknown scale: ${scale}`);
  const segment = table.find(([, hi]) => v <= hi) ?? table[table.length - 1];
  const [il, ih, cl, ch] = segment;
  return round1(cl + ((v - il) * (ch - cl)) / (ih - il));
}

const BANDS = Object.freeze([
  { max: 9.0, key: 'good', label: 'Good' },
  { max: 35.4, key: 'moderate', label: 'Moderate' },
  { max: 55.4, key: 'sensitive', label: 'Unhealthy for sensitive groups' },
  { max: 125.4, key: 'unhealthy', label: 'Unhealthy' },
  { max: 225.4, key: 'very-unhealthy', label: 'Very unhealthy' },
  { max: Infinity, key: 'hazardous', label: 'Hazardous' },
]);

/**
 * Health band for a PM2.5 concentration (US EPA 2024 categories).
 * @param {number} pm
 * @returns {{key: string, label: string}}
 */
export function bandFor(pm) {
  const { key, label } = BANDS.find((b) => pm <= b.max);
  return { key, label };
}

/**
 * Cigarettes-equivalent of breathing this air for `hours`.
 * @param {number} pm
 * @param {number} [hours=24]
 */
export function cigaretteEquivalent(pm, hours = 24) {
  return round1((Math.max(0, pm) / PM25_PER_CIGARETTE) * (hours / 24));
}

export function round1(n) {
  return Math.round(n * 10) / 10;
}
