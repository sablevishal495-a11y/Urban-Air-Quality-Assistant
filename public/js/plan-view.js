/**
 * The plan panel: title, summary, four ARIA tabs and the warning-signs box.
 * Tabs follow the WAI-ARIA pattern: roving tabindex, Arrow/Home/End keys.
 */
import { el, byId } from './dom.js';
import { renderPlanSection, TAB_IDS } from './render.js';

/** @typedef {import('../../src/plan.js').Plan} Plan */
/** @typedef {import('./render.js').SectionId} TabId */

/** @type {TabId} */
let activeTab = 'routine';

/** @param {Plan} plan */
export function renderPlan(plan) {
  byId('planTitle').textContent = plan.title;
  byId('planSummary').textContent = plan.summary;
  for (const id of TAB_IDS) byId(`panel-${id}`).replaceChildren(renderPlanSection(id, plan[id] ?? []));

  const warnings = plan.watchFor ?? [];
  byId('watchList').replaceChildren(...warnings.map((w) => el('li', null, w)));
  byId('watchBox').hidden = warnings.length === 0;
  selectTab(activeTab, false);
}

/** Show a loading message in the visible tab while a plan is generated. */
export function showPlanLoading() {
  const note = el('p', 'thinking');
  note.append(el('span', 'spin'), el('span', null, 'Reading your profile and today’s air…'));
  byId(`panel-${activeTab}`).replaceChildren(note);
}

/** @param {TabId} id */
export function resetTab(id = 'routine') {
  activeTab = id;
}

/**
 * @param {TabId} id
 * @param {boolean} moveFocus
 */
function selectTab(id, moveFocus) {
  activeTab = id;
  for (const tabId of TAB_IDS) {
    const tab = byId(`tab-${tabId}`);
    const selected = tabId === id;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    byId(`panel-${tabId}`).hidden = !selected;
  }
  if (moveFocus) byId(`tab-${id}`).focus();
}

/** Keyboard key → index change within the tab list. */
const KEY_MOVES = Object.freeze({ ArrowRight: 1, ArrowLeft: -1 });

/** Wire click and keyboard handling for the tab list. Call once. */
export function bindTabs() {
  const list = /** @type {HTMLElement} */ (document.querySelector('.tabs'));
  list.addEventListener('click', (event) => {
    const tab = /** @type {HTMLElement} */ (event.target).closest('[role="tab"]');
    if (tab) selectTab(/** @type {TabId} */ (tab.id.slice('tab-'.length)), false);
  });
  list.addEventListener('keydown', (event) => {
    const last = TAB_IDS.length - 1;
    const current = TAB_IDS.indexOf(activeTab);
    let next;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = last;
    else if (event.key in KEY_MOVES) next = (current + KEY_MOVES[event.key] + TAB_IDS.length) % TAB_IDS.length;
    else return;
    event.preventDefault();
    selectTab(TAB_IDS[next], true);
  });
}
