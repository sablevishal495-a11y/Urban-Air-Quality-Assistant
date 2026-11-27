import { WHO_24H_PM25, round1 } from './aqi.js';

/** Fraction of outdoor PM2.5 that survives passing through a closed building shell. */
export const PENETRATION_CLOSED = 0.8;
/** Gravitational settling / deposition loss rate for PM2.5, per hour. */
export const DEPOSITION_PER_HOUR = 0.2;
/** Air-change rate at or above which we treat windows as open (no shell filtering). */
export const OPEN_WINDOW_ACH = 5;

export const SEAL_OPTIONS = Object.freeze([
  { value: 0.3, label: 'Sealed with tape or weatherstrip (0.3 air changes/h)' },
  { value: 0.7, label: 'Closed, typical flat (0.7 air changes/h)' },
  { value: 1.5, label: 'Closed but drafty (1.5 air changes/h)' },
  { value: 5, label: 'Windows open (5 air changes/h)' },
]);

/** Indoor PM2.5 emission while the activity is happening, µg/h (rough literature midpoints). */
export const SOURCE_OPTIONS = Object.freeze([
  { value: 0, label: 'None' },
  { value: 1_000, label: 'Candle (about 1 mg/h)' },
  { value: 5_000, label: 'Frying without an exhaust hood (about 5 mg/h)' },
  { value: 10_000, label: 'Incense or agarbatti (about 10 mg/h)' },
  { value: 20_000, label: 'Someone smoking indoors (about 20 mg/h)' },
  { value: 30_000, label: 'Kerosene or coal heater (about 30 mg/h)' },
]);

/**
 * Steady-state single-zone mass balance for one room.
 *
 *   C_in = (P·a·C_out + E/V) / (a + k + CADR/V)
 *
 * @param {object} input
 * @param {number} input.outdoorPm  outdoor PM2.5, µg/m³
 * @param {number} input.areaM2     floor area, m²
 * @param {number} input.ceilingM   ceiling height, m
 * @param {number} input.ach        air changes per hour with the outside
 * @param {number} input.cadr       purifier clean-air delivery rate, m³/h
 * @param {number} [input.sourceUgPerHour=0] indoor emission while active, µg/h
 */
export function estimateRoom({ outdoorPm, areaM2, ceilingM, ach, cadr, sourceUgPerHour = 0 }) {
  for (const [name, v] of Object.entries({ outdoorPm, areaM2, ceilingM, ach, cadr, sourceUgPerHour })) {
    if (!Number.isFinite(v) || v < 0) throw new RangeError(`${name} must be a non-negative number`);
  }
  const volume = areaM2 * ceilingM;
  if (volume <= 0) throw new RangeError('Room volume must be greater than zero');

  const penetration = ach >= OPEN_WINDOW_ACH ? 1 : PENETRATION_CLOSED;
  const lossPerHour = ach + DEPOSITION_PER_HOUR + cadr / volume;
  const fromOutside = (penetration * ach * outdoorPm) / lossPerHour;
  const fromSource = sourceUgPerHour / volume / lossPerHour;
  const indoor = fromOutside + fromSource;

  // Purifier size that would bring this room to the WHO guideline.
  const needed = ((penetration * ach * outdoorPm + sourceUgPerHour / volume) / WHO_24H_PM25 - ach - DEPOSITION_PER_HOUR) * volume;

  return {
    volume: round1(volume),
    indoorPm: round1(indoor),
    sourcePm: round1(fromSource),
    reductionPct: outdoorPm > 0 ? Math.round((1 - indoor / outdoorPm) * 100) : 0,
    cadrForWho: needed <= 0 ? 0 : Math.ceil(needed / 10) * 10,
    meetsWho: indoor <= WHO_24H_PM25,
  };
}

/** m³/h → cubic feet per minute, the unit printed on many purifier boxes. */
export const toCfm = (m3h) => Math.round(m3h / 1.699);
