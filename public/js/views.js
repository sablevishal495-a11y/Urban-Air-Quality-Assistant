/**
 * Read-only views that redraw from the form: today's reading in the header
 * and the bedroom air calculator.
 */
import { bandFor, cigaretteEquivalent, WHO_24H_PM25 } from './core/aqi.js';
import { estimateRoom, toCfm } from './core/room.js';
import { byId, inputById, fmt } from './dom.js';
import { outdoorPm, readRoom } from './profile.js';

/** Dark text on the light band colours, white on the rest, for contrast. */
const BAND_INK = Object.freeze({ good: '#10261a', moderate: '#2a2200', sensitive: '#2a1400' });
const LIGHT_INK = '#ffffff';
/** Bars always leave room to show the WHO line, even on clean days. */
const MIN_BAR_SCALE = 60;
const BAR_HEADROOM = 1.08;
/** A purifier within this factor of the target counts as "close". */
const CLOSE_ENOUGH_FACTOR = 1.6;
const NIGHT_HOURS = 8;

/** Header: today's reading, band, PM2.5 and cigarette-equivalent. */
export function renderReading() {
  const pm = outdoorPm();
  const band = bandFor(pm);
  byId('rdLoc').textContent = `Today in ${inputById('city').value.trim() || 'your area'}`;
  byId('rdValue').textContent = inputById('reading').value || '0';
  const pill = byId('rdBand');
  pill.textContent = band.label;
  pill.style.setProperty('--band', `var(--${band.key})`);
  pill.style.setProperty('--band-ink', BAND_INK[band.key] ?? LIGHT_INK);
  byId('rdPm').textContent = fmt(pm);
  byId('rdWho').textContent = fmt(pm / WHO_24H_PM25, 1);
  byId('rdCig').textContent = fmt(cigaretteEquivalent(pm), 1);
}

/** Room calculator: bars, key figures and a plain-language verdict. */
export function renderRoom() {
  const out = outdoorPm();
  const room = readRoom();
  byId('cadrValue').textContent = room.cadr ? `${room.cadr} m³/h (about ${toCfm(room.cadr)} CFM)` : 'No purifier';

  let result;
  try {
    result = estimateRoom({ outdoorPm: out, ...room });
  } catch {
    byId('calcSay').textContent = 'Enter a floor area and ceiling height above zero.';
    return;
  }

  const scaleMax = Math.max(out, result.indoorPm, MIN_BAR_SCALE) * BAR_HEADROOM;
  paintBar('Out', out, scaleMax, 'w1');
  paintBar('In', result.indoorPm, scaleMax, 'w2');
  byId('kCut').textContent = result.reductionPct >= 0 ? `${result.reductionPct}%` : `${-result.reductionPct}% more`;
  byId('kCig').textContent = fmt(cigaretteEquivalent(Math.max(0, out - result.indoorPm), NIGHT_HOURS), 1);
  byId('kNeed').textContent = result.cadrForWho === 0 ? 'Already met' : `${fmt(result.cadrForWho)} m³/h`;
  byId('calcSay').textContent = roomVerdict(result, room.cadr);
}

/**
 * @param {ReturnType<typeof estimateRoom>} result
 * @param {number} cadr  the purifier the household has
 */
function roomVerdict(result, cadr) {
  let say;
  if (result.meetsWho) say = 'This room meets the WHO guideline. Keep the purifier on and the door shut while people sleep.';
  else if (result.cadrForWho <= cadr * CLOSE_ENOUGH_FACTOR) {
    say = 'Close. Sealing window gaps or running the purifier one setting higher would bring this room under 15 µg/m³.';
  } else {
    say = `The purifier is undersized for this room on a day like today. It needs about ${fmt(result.cadrForWho)} m³/h of clean air; sealing the windows lowers that a lot.`;
  }
  if (result.sourcePm > 0) say += ` The indoor smoke adds about ${fmt(result.sourcePm)} µg/m³ while it lasts.`;
  return say;
}

/**
 * @param {'Out' | 'In'} which  suffix of the bar's element ids
 * @param {number} value  µg/m³
 * @param {number} scaleMax
 * @param {string} whoMarkId
 */
function paintBar(which, value, scaleMax, whoMarkId) {
  const bar = byId(`b${which}`);
  bar.style.width = `${Math.min(100, (value / scaleMax) * 100)}%`;
  bar.style.background = `var(--${bandFor(value).key})`;
  byId(`v${which}`).textContent = `${fmt(value)} µg/m³`;
  byId(whoMarkId).style.left = `${(WHO_24H_PM25 / scaleMax) * 100}%`;
}
