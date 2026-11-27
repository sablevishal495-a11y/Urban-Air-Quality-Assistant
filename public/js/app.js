import { SCALES, toPm25, bandFor, cigaretteEquivalent, WHO_24H_PM25 } from './core/aqi.js';
import { estimateRoom, toCfm, SEAL_OPTIONS, SOURCE_OPTIONS } from './core/room.js';
import { HOUSEHOLD, COMMUTE, HEATING, COOKING, OUTDOOR, LIMITS } from './core/options.js';
import { EXAMPLE_PLAN } from './core/examplePlan.js';
import { el, fmt, fillSelect } from './dom.js';
import { renderPlanSection, TAB_IDS } from './render.js';

const $ = (id) => document.getElementById(id);
const BAND_INK = { good: '#10261a', moderate: '#2a2200', sensitive: '#2a1400' };
const STORAGE_KEY = 'smog-assistant-profile-v1';

const state = {
  plan: EXAMPLE_PLAN,
  tab: 'routine',
  chat: /** @type {{role:'user'|'assistant', text:string}[]} */ ([]),
  busy: false,
};

/* ---------- Build controls from the shared vocabulary ---------- */
fillSelect($('scale'), SCALES, 'in');
fillSelect($('commute'), COMMUTE, 'car');
fillSelect($('heating'), HEATING, 'electric');
fillSelect($('cooking'), COOKING, 'lpg');
fillSelect($('outdoor'), OUTDOOR, 'morning');
fillSelect($('ach'), Object.fromEntries(SEAL_OPTIONS.map((o) => [o.value, o.label])), '0.7');
fillSelect($('source'), Object.fromEntries(SOURCE_OPTIONS.map((o) => [o.value, o.label])), '0');
for (const [key, label] of Object.entries(HOUSEHOLD)) {
  const input = el('input');
  Object.assign(input, { type: 'checkbox', name: 'household', value: key, id: `h-${key}`, checked: key === 'children' || key === 'respiratory' });
  const lab = el('label', 'chk');
  lab.htmlFor = input.id;
  lab.append(input, document.createTextNode(label));
  $('household').append(lab);
}

/* ---------- Profile ---------- */
const PROFILE_FIELDS = ['city', 'reading', 'scale', 'commute', 'commuteMinutes', 'heating', 'cooking', 'outdoor', 'notes', 'areaM2', 'ceilingM', 'ach', 'cadr', 'source'];

function readProfile() {
  return {
    city: $('city').value.trim(),
    reading: Number($('reading').value),
    scale: $('scale').value,
    household: [...document.querySelectorAll('input[name="household"]:checked')].map((i) => i.value),
    commute: $('commute').value,
    commuteMinutes: Number($('commuteMinutes').value) || 0,
    heating: $('heating').value,
    cooking: $('cooking').value,
    outdoor: $('outdoor').value,
    notes: $('notes').value.trim().slice(0, LIMITS.notesMax),
    room: readRoom(),
  };
}

function readRoom() {
  return {
    areaM2: Number($('areaM2').value),
    ceilingM: Number($('ceilingM').value),
    ach: Number($('ach').value),
    cadr: Number($('cadr').value),
    sourceUgPerHour: Number($('source').value),
  };
}

function outdoorPm() {
  const max = LIMITS.readingMax[$('scale').value] ?? 1500;
  const v = Math.min(max, Math.max(0, Number($('reading').value) || 0));
  return toPm25(v, $('scale').value);
}

function saveProfile() {
  try {
    const data = Object.fromEntries(PROFILE_FIELDS.map((f) => [f, $(f).value]));
    data.household = readProfile().household;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch { /* storage unavailable: nothing to do */ }
}

function loadProfile() {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (!data || typeof data !== 'object') return;
    for (const f of PROFILE_FIELDS) if (typeof data[f] === 'string' && $(f)) $(f).value = data[f];
    if (Array.isArray(data.household)) {
      document.querySelectorAll('input[name="household"]').forEach((i) => { i.checked = data.household.includes(i.value); });
    }
  } catch { /* corrupt or blocked storage: keep defaults */ }
}

/* ---------- Header reading ---------- */
function renderReading() {
  const pm = outdoorPm();
  const band = bandFor(pm);
  $('rdLoc').textContent = `Today in ${$('city').value.trim() || 'your area'}`;
  $('rdValue').textContent = `${$('reading').value || 0}`;
  const pill = $('rdBand');
  pill.textContent = band.label;
  pill.style.setProperty('--band', `var(--${band.key})`);
  pill.style.setProperty('--band-ink', BAND_INK[band.key] ?? '#ffffff');
  $('rdPm').textContent = fmt(pm);
  $('rdWho').textContent = fmt(pm / WHO_24H_PM25, 1);
  $('rdCig').textContent = fmt(cigaretteEquivalent(pm), 1);
}

/* ---------- Room calculator ---------- */
function renderRoom() {
  const out = outdoorPm();
  const room = readRoom();
  const cadrOut = $('cadrValue');
  cadrOut.textContent = room.cadr ? `${room.cadr} m³/h (about ${toCfm(room.cadr)} CFM)` : 'No purifier';
  let r;
  try {
    r = estimateRoom({ outdoorPm: out, ...room });
  } catch {
    $('calcSay').textContent = 'Enter a floor area and ceiling height above zero.';
    return;
  }
  const max = Math.max(out, r.indoorPm, 60) * 1.08;
  paintBar($('bOut'), $('vOut'), $('w1'), out, max);
  paintBar($('bIn'), $('vIn'), $('w2'), r.indoorPm, max);
  $('kCut').textContent = r.reductionPct >= 0 ? `${r.reductionPct}%` : `${-r.reductionPct}% more`;
  $('kCig').textContent = fmt(cigaretteEquivalent(Math.max(0, out - r.indoorPm), 8), 1);
  $('kNeed').textContent = r.cadrForWho === 0 ? 'Already met' : `${fmt(r.cadrForWho)} m³/h`;

  let say;
  if (r.meetsWho) say = 'This room meets the WHO guideline. Keep the purifier on and the door shut while people sleep.';
  else if (r.cadrForWho <= room.cadr * 1.6) say = 'Close. Sealing window gaps or running the purifier one setting higher would bring this room under 15 µg/m³.';
  else say = `The purifier is undersized for this room on a day like today. It needs about ${fmt(r.cadrForWho)} m³/h of clean air; sealing the windows lowers that a lot.`;
  if (r.sourcePm > 0) say += ` The indoor smoke adds about ${fmt(r.sourcePm)} µg/m³ while it lasts.`;
  $('calcSay').textContent = say;
}

function paintBar(bar, label, who, value, max) {
  const band = bandFor(value);
  bar.style.width = `${Math.min(100, (value / max) * 100)}%`;
  bar.style.background = `var(--${band.key})`;
  label.textContent = `${fmt(value)} µg/m³`;
  who.style.left = `${(WHO_24H_PM25 / max) * 100}%`;
}

/* ---------- Plan ---------- */
function renderPlan() {
  const plan = state.plan;
  $('planTitle').textContent = plan.title;
  $('planSummary').textContent = plan.summary;
  for (const id of TAB_IDS) {
    const panel = $(`panel-${id}`);
    panel.replaceChildren(renderPlanSection(id, plan[id] ?? []));
  }
  const list = $('watchList');
  list.replaceChildren(...(plan.watchFor ?? []).map((w) => el('li', null, w)));
  $('watchBox').hidden = !(plan.watchFor ?? []).length;
  selectTab(state.tab, false);
}

function selectTab(id, focus) {
  state.tab = id;
  for (const t of TAB_IDS) {
    const tab = $(`tab-${t}`);
    const on = t === id;
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
    $(`panel-${t}`).hidden = !on;
  }
  if (focus) $(`tab-${id}`).focus();
}

document.querySelector('.tabs').addEventListener('click', (e) => {
  const tab = e.target.closest('[role="tab"]');
  if (tab) selectTab(tab.id.slice(4), false);
});
document.querySelector('.tabs').addEventListener('keydown', (e) => {
  const i = TAB_IDS.indexOf(state.tab);
  const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TAB_IDS.length - 1 }[e.key];
  if (next === undefined) return;
  e.preventDefault();
  selectTab(TAB_IDS[(next + TAB_IDS.length) % TAB_IDS.length], true);
});

async function postJson(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Something went wrong. Please try again.');
    err.details = data.details;
    throw err;
  }
  return data;
}

function showFormError(message) {
  const box = $('formError');
  box.textContent = message;
  box.hidden = !message;
}

function validateForm() {
  const problems = [];
  const city = $('city');
  city.setAttribute('aria-invalid', String(!city.value.trim()));
  if (!city.value.trim()) problems.push('Enter your city or neighbourhood.');
  const reading = $('reading');
  const max = LIMITS.readingMax[$('scale').value];
  const ok = reading.value !== '' && Number(reading.value) >= 0 && Number(reading.value) <= max;
  reading.setAttribute('aria-invalid', String(!ok));
  if (!ok) problems.push(`Enter a reading from 0 to ${max}.`);
  return problems;
}

$('profile').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (state.busy) return;
  const problems = validateForm();
  if (problems.length) {
    showFormError(problems.join(' '));
    return;
  }
  showFormError('');
  state.busy = true;
  const btn = $('go');
  btn.disabled = true;
  btn.textContent = 'Building your plan…';
  $('planPanel').setAttribute('aria-busy', 'true');
  $('planStatus').textContent = 'Building your plan. This usually takes 10 to 40 seconds.';
  const panel = $(`panel-${state.tab}`);
  const thinking = el('p', 'thinking');
  thinking.append(el('span', 'spin'), el('span', null, 'Reading your profile and today’s air…'));
  panel.replaceChildren(thinking);

  try {
    const data = await postJson('/api/plan', readProfile());
    state.plan = data.plan;
    state.tab = 'routine';
    state.chat = [];
    $('msgs').replaceChildren();
    const isExample = data.source === 'example';
    $('planTag').textContent = isExample ? 'Demo mode · example plan' : `Generated by Gemini for ${$('city').value.trim()}`;
    $('planTag').classList.toggle('tag-example', isExample);
    renderPlan();
    $('planStatus').textContent = 'Your plan is ready.';
    $('planTitle').focus();
  } catch (err) {
    renderPlan();
    showFormError(err.details?.length ? err.details.join('. ') : err.message);
    $('planStatus').textContent = 'The plan could not be built.';
  } finally {
    state.busy = false;
    btn.disabled = false;
    btn.textContent = 'Build our smog plan';
    $('planPanel').setAttribute('aria-busy', 'false');
  }
});
$('planTitle').tabIndex = -1;

/* ---------- Chat ---------- */
function addMessage(role, text) {
  const m = el('div', `msg ${role}`);
  m.append(el('span', 'sr-only', role === 'user' ? 'You said: ' : 'Assistant: '), document.createTextNode(text));
  $('msgs').append(m);
  $('msgs').scrollTop = $('msgs').scrollHeight;
  return m;
}

async function ask(question) {
  const q = question.trim().slice(0, LIMITS.questionMax);
  if (!q || state.busy) return;
  state.busy = true;
  $('askBtn').disabled = true;
  $('askIn').value = '';
  addMessage('user', q);
  const pending = addMessage('assistant', 'Thinking…');
  try {
    const { answer } = await postJson('/api/chat', {
      question: q,
      profile: readProfile(),
      history: state.chat.slice(-LIMITS.historyTurns),
      planSummary: state.plan.summary,
    });
    pending.lastChild.textContent = answer;
    state.chat.push({ role: 'user', text: q }, { role: 'assistant', text: answer });
  } catch (err) {
    pending.lastChild.textContent = err.message;
  } finally {
    state.busy = false;
    $('askBtn').disabled = false;
  }
}

$('askForm').addEventListener('submit', (e) => {
  e.preventDefault();
  ask($('askIn').value);
});
$('chips').addEventListener('click', (e) => {
  if (e.target instanceof HTMLButtonElement) ask(e.target.textContent);
});

/* ---------- Live updates ---------- */
function onInput(e) {
  if (!(e.target instanceof HTMLElement)) return;
  renderReading();
  renderRoom();
  saveProfile();
}
document.addEventListener('input', onInput);
document.addEventListener('change', onInput);

/* ---------- Boot ---------- */
loadProfile();
renderReading();
renderRoom();
renderPlan();

fetch('/api/health')
  .then((r) => r.json())
  .then((h) => {
    if (h.mode === 'demo') {
      $('chatNote').hidden = false;
      $('chatNote').textContent = 'Demo mode: the server has no Gemini API key, so plans show the example and chat is off.';
      $('askForm').hidden = true;
      $('chips').hidden = true;
    }
  })
  .catch(() => {});
