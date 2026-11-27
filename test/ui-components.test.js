/**
 * Front-end modules, tested against the real index.html in jsdom.
 * Covers safe rendering, the form, the live views, accessible tabs and chat.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPage, stubFetch, waitFor } from './helpers/browser.js';
import { validateProfile } from '../src/validation.js';
import { normalizePlan } from '../src/plan.js';
import { COMMUTE, HOUSEHOLD } from '../public/js/core/options.js';
import { EXAMPLE_PLAN } from '../public/js/core/examplePlan.js';
import { modelPlan } from './fixtures.js';

const fetchStub = stubFetch({
  'POST /api/chat': ({ question }) =>
    question.includes('fail')
      ? { status: 503, body: { error: 'The AI service is overloaded right now. Please try again in a minute.' } }
      : { body: { answer: `Answer: ${question}` } },
});
const window = loadPage({ fetch: fetchStub });
const { document } = window;

// Imported after the page exists; the modules look elements up when called.
const dom = await import('../public/js/dom.js');
const { renderPlanSection } = await import('../public/js/render.js');
const profile = await import('../public/js/profile.js');
const views = await import('../public/js/views.js');
const planView = await import('../public/js/plan-view.js');
const chat = await import('../public/js/chat.js');
const api = await import('../public/js/api.js');

let chatBusy = false;
profile.buildControls();
planView.bindTabs();
chat.bindChat({
  getProfile: profile.readProfile,
  getPlanSummary: () => EXAMPLE_PLAN.summary,
  isBusy: () => chatBusy,
  setBusy: (busy) => {
    chatBusy = busy;
  },
});

const $ = (id) => document.getElementById(id);
/** Set a form field and fire the events a user's edit would. */
function setField(id, value) {
  const field = $(id);
  if (field.type === 'checkbox') field.checked = value;
  else field.value = String(value);
  field.dispatchEvent(new window.Event('input', { bubbles: true }));
  field.dispatchEvent(new window.Event('change', { bubbles: true }));
}
const press = (key) => document.querySelector('.tabs').dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true }));
const selectedTab = () => document.querySelector('[role="tab"][aria-selected="true"]').id;

// ---------- dom.js ----------

test('el() sets text, never markup', () => {
  const node = dom.el('p', 'note', '<img src=x onerror="alert(1)">');
  assert.equal(node.querySelector('img'), null);
  assert.equal(node.textContent, '<img src=x onerror="alert(1)">');
  assert.equal(node.className, 'note');
});

test('byId() fails loudly for a missing element', () => {
  assert.throws(() => dom.byId('no-such-element'), /Missing element #no-such-element/);
});

test('fillSelect() builds options and selects the given value; setMessage() hides empty messages', () => {
  const select = document.createElement('select');
  dom.fillSelect(select, { a: 'Alpha', b: 'Beta' }, 'b');
  assert.deepEqual(
    [...select.options].map((o) => o.textContent),
    ['Alpha', 'Beta'],
  );
  assert.equal(select.value, 'b');

  const box = document.createElement('p');
  dom.setMessage(box, 'Check the form.');
  assert.equal(box.hidden, false);
  dom.setMessage(box, '');
  assert.equal(box.hidden, true);
});

// ---------- render.js ----------

test('the routine renders as an ordered timeline with machine-readable times', () => {
  const list = renderPlanSection('routine', EXAMPLE_PLAN.routine);
  assert.equal(list.tagName, 'OL');
  assert.equal(list.children.length, EXAMPLE_PLAN.routine.length);
  const first = list.children[0];
  assert.ok(first.classList.contains(`exp-${EXAMPLE_PLAN.routine[0].exposure}`));
  assert.equal(first.querySelector('time').dateTime, EXAMPLE_PLAN.routine[0].time);
  assert.equal(first.querySelector('h3').textContent, EXAMPLE_PLAN.routine[0].activity);
});

test('model output containing HTML is shown as text, never run', () => {
  const hostile = '<script>alert(1)</script><b>bold</b>';
  const routine = renderPlanSection('routine', [{ time: '07:00', activity: hostile, exposure: 'low', why: hostile }]);
  const cards = renderPlanSection('indoor', [{ title: hostile, how: hostile, impact: hostile }]);
  for (const node of [routine, cards]) {
    assert.equal(node.querySelector('script, b'), null);
    assert.ok(node.textContent.includes(hostile));
  }
});

test('swaps show the old habit struck through, with words for screen readers', () => {
  const list = renderPlanSection('swaps', EXAMPLE_PLAN.swaps);
  const heading = list.querySelector('h3');
  assert.equal(heading.querySelector('s').textContent, EXAMPLE_PLAN.swaps[0].from);
  assert.equal(heading.querySelector('.sr-only').textContent, 'Instead of ');
  assert.match(list.querySelector('.impact').textContent, /^Impact: /);
});

test('an empty section says so instead of rendering nothing', () => {
  assert.equal(renderPlanSection('community', []).textContent, 'Nothing in this section yet.');
});

// ---------- profile.js ----------

test('the form is built from the shared vocabulary, with every checkbox labelled', () => {
  assert.equal($('commute').options.length, Object.keys(COMMUTE).length);
  const boxes = [...document.querySelectorAll('input[name="household"]')];
  assert.equal(boxes.length, Object.keys(HOUSEHOLD).length);
  for (const box of boxes) assert.equal(box.labels.length, 1, box.id);
});

test('readProfile() produces exactly what the server accepts', () => {
  const sent = profile.readProfile();
  const accepted = validateProfile(sent);
  assert.equal(accepted.city, 'New Delhi (Dwarka)');
  assert.deepEqual(accepted.household, ['children', 'respiratory']);
  assert.equal(accepted.room.cadr, 250);
});

test('validateForm() flags an empty city and an out-of-range reading for assistive tech', () => {
  setField('city', '');
  setField('reading', 900);
  assert.equal(profile.validateForm().length, 2);
  assert.equal($('city').getAttribute('aria-invalid'), 'true');
  assert.equal($('reading').getAttribute('aria-invalid'), 'true');

  setField('city', 'New Delhi (Dwarka)');
  setField('reading', 380);
  assert.deepEqual(profile.validateForm(), []);
  assert.equal($('city').getAttribute('aria-invalid'), 'false');
});

test('the form is remembered in this browser, and bad saved data is ignored', () => {
  setField('city', 'Lahore');
  setField('h-pets', true);
  profile.saveProfile();
  setField('city', 'Somewhere else');
  setField('h-pets', false);
  profile.loadProfile();
  assert.equal($('city').value, 'Lahore');
  assert.equal($('h-pets').checked, true);

  window.localStorage.setItem('smog-assistant-profile-v1', '{not json');
  assert.doesNotThrow(() => profile.loadProfile());
  assert.equal($('city').value, 'Lahore');

  setField('city', 'New Delhi (Dwarka)');
  setField('h-pets', false);
});

// ---------- views.js ----------

test('the header shows the band, PM2.5 and cigarette-equivalent for the reading', () => {
  setField('scale', 'in');
  setField('reading', 380);
  views.renderReading();
  assert.equal($('rdBand').textContent, 'Very unhealthy');
  assert.equal($('rdPm').textContent, '224');
  assert.match($('rdCig').textContent, /^10[.,]2$/);
  assert.equal($('rdLoc').textContent, 'Today in New Delhi (Dwarka)');
});

test('the room calculator says whether the purifier is big enough', () => {
  setField('areaM2', 14);
  setField('ceilingM', 2.8);
  setField('ach', '0.7');

  setField('cadr', 250);
  views.renderRoom();
  assert.equal($('kNeed').textContent, '300 m³/h');
  assert.match($('calcSay').textContent, /^Close\./);

  setField('cadr', 800);
  views.renderRoom();
  assert.match($('calcSay').textContent, /meets the WHO guideline/);
  assert.equal($('kNeed').textContent, '300 m³/h', 'the need depends on the room, not the purifier');

  setField('cadr', 0);
  setField('source', '10000');
  views.renderRoom();
  assert.match($('calcSay').textContent, /undersized/);
  assert.match($('calcSay').textContent, /indoor smoke adds about/);
  assert.equal($('cadrValue').textContent, 'No purifier');

  setField('source', '0');
  setField('cadr', 250);
});

test('an impossible room size gets a message instead of numbers', () => {
  setField('areaM2', 0);
  views.renderRoom();
  assert.equal($('calcSay').textContent, 'Enter a floor area and ceiling height above zero.');
  setField('areaM2', 14);
});

// ---------- plan-view.js ----------

test('renderPlan() fills the title, summary, every tab panel and the warning list', () => {
  const plan = normalizePlan(modelPlan());
  planView.renderPlan(plan);
  assert.equal($('planTitle').textContent, plan.title);
  assert.equal($('planSummary').textContent, plan.summary);
  assert.equal($('panel-routine').querySelectorAll('li').length, plan.routine.length);
  assert.equal($('panel-swaps').querySelectorAll('li').length, plan.swaps.length);
  assert.equal($('watchList').children.length, plan.watchFor.length);
  assert.equal($('watchBox').hidden, false);

  planView.renderPlan({ ...plan, watchFor: [] });
  assert.equal($('watchBox').hidden, true);
});

test('tabs follow the WAI-ARIA pattern: one tab in the tab order, arrows and Home/End move focus', () => {
  planView.renderPlan(EXAMPLE_PLAN);
  $('tab-routine').click();
  assert.equal(selectedTab(), 'tab-routine');

  press('ArrowRight');
  assert.equal(selectedTab(), 'tab-indoor');
  assert.equal(document.activeElement.id, 'tab-indoor');
  assert.equal($('panel-indoor').hidden, false);
  assert.equal($('panel-routine').hidden, true);
  assert.deepEqual(
    [...document.querySelectorAll('[role="tab"]')].map((t) => t.tabIndex),
    [-1, 0, -1, -1],
  );

  press('End');
  assert.equal(selectedTab(), 'tab-community');
  press('ArrowRight');
  assert.equal(selectedTab(), 'tab-routine', 'wraps from last to first');
  press('ArrowLeft');
  assert.equal(selectedTab(), 'tab-community', 'wraps from first to last');
  press('Home');
  assert.equal(selectedTab(), 'tab-routine');

  $('tab-swaps').click();
  assert.equal(selectedTab(), 'tab-swaps');
  $('tab-routine').click();
});

test('showPlanLoading() shows progress in the visible tab', () => {
  planView.showPlanLoading();
  assert.match($('panel-routine').textContent, /Reading your profile/);
  planView.renderPlan(EXAMPLE_PLAN);
});

// ---------- chat.js ----------

/** Ask through the form, as a user would, and wait for the reply. */
async function askViaForm(question) {
  $('askIn').value = question;
  $('askForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await waitFor(() => !$('askBtn').disabled && $('msgs').lastChild?.textContent !== 'Assistant: Thinking…');
  return $('msgs').lastChild.textContent;
}

test('a question is sent with the profile and recent turns, and the answer is shown', async () => {
  chat.resetChat();
  assert.equal(await askViaForm('Is school safe today?'), 'Assistant: Answer: Is school safe today?');
  let sent = fetchStub.calls.at(-1);
  assert.equal(sent.path, '/api/chat');
  assert.equal(sent.body.profile.city, 'New Delhi (Dwarka)');
  assert.deepEqual(sent.body.history, []);
  assert.equal($('askIn').value, '', 'the input is cleared');

  await askViaForm('And tomorrow?');
  sent = fetchStub.calls.at(-1);
  assert.deepEqual(
    sent.body.history.map((t) => t.role),
    ['user', 'assistant'],
  );
});

test('a failed answer shows the server’s message and is not added to the history', async () => {
  chat.resetChat();
  assert.match(await askViaForm('Please fail'), /overloaded right now/);
  await askViaForm('Next question');
  assert.deepEqual(fetchStub.calls.at(-1).body.history, []);
});

test('suggestion chips ask their question; blank questions send nothing', async () => {
  chat.resetChat();
  const before = fetchStub.calls.length;
  $('askIn').value = '   ';
  $('askForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(fetchStub.calls.length, before);

  const chip = document.querySelector('#chips button');
  chip.click();
  await waitFor(() => !$('askBtn').disabled && fetchStub.calls.length === before + 1);
  assert.equal(fetchStub.calls.at(-1).body.question, chip.textContent);
});

test('in demo mode the chat is hidden with an explanation', () => {
  chat.showChatUnavailable();
  assert.equal($('askForm').hidden, true);
  assert.equal($('chips').hidden, true);
  assert.match($('chatNote').textContent, /Demo mode/);
});

// ---------- api.js ----------

test('postJson() turns an error response into an ApiError with the field details', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ error: 'Please check the form.', details: ['city is required'] }), { status: 400 });
  try {
    await assert.rejects(api.postJson('/api/plan', {}), (err) => err instanceof api.ApiError && err.details[0] === 'city is required');
  } finally {
    globalThis.fetch = original;
  }
});

test('getHealth() returns null instead of throwing when the network is down', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new TypeError('fetch failed');
  };
  try {
    assert.equal(await api.getHealth(), null);
  } finally {
    globalThis.fetch = original;
  }
});
