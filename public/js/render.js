/** Renders plan sections as lists. Text is set with textContent only. */
import { el } from './dom.js';

/** @typedef {'routine' | 'indoor' | 'swaps' | 'community'} SectionId */

/** Plan sections, in tab order. @type {readonly SectionId[]} */
export const TAB_IDS = Object.freeze(['routine', 'indoor', 'swaps', 'community']);

/**
 * Render one plan section as a DOM fragment.
 * @param {SectionId} section
 * @param {any[]} items
 */
export function renderPlanSection(section, items) {
  if (!items.length) return el('p', 'note', 'Nothing in this section yet.');
  if (section === 'routine') return renderRoutine(items);
  const list = el('ul', 'cards');
  for (const item of items) list.append(section === 'swaps' ? swapCard(item) : actionCard(item));
  return list;
}

function renderRoutine(items) {
  const list = el('ol', 'timeline');
  for (const s of items) {
    const li = el('li', `slot exp-${s.exposure}`);
    const time = el('time', 't', s.time);
    if (s.time) time.dateTime = s.time;
    const body = el('div');
    body.append(el('span', 'exp', `${s.exposure} exposure`), el('h3', null, s.activity), el('p', 'note', s.why));
    li.append(time, el('span', 'dot'), body);
    list.append(li);
  }
  return list;
}

function impactLine(text) {
  const p = el('p', 'impact');
  p.append(el('strong', null, 'Impact: '), document.createTextNode(text || ''));
  return p;
}

function actionCard(item) {
  const li = el('li', 'card');
  li.append(el('h3', null, item.title), el('p', 'note', item.how), impactLine(item.impact));
  return li;
}

function swapCard(item) {
  const li = el('li', 'card');
  const h = el('h3', 'swap');
  const from = el('s', null, item.from);
  h.append(el('span', 'sr-only', 'Instead of '), from, document.createTextNode(' → '), el('span', null, item.to));
  li.append(h, el('span', 'effort', `${item.effort} change`), el('p', 'note', item.impact), impactLine(item.emissionCut));
  return li;
}
