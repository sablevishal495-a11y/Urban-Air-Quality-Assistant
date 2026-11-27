/**
 * Follow-up chat. The conversation lives only in this page; each question is
 * sent with the profile, the plan summary and the last few turns.
 */
import { LIMITS } from './core/options.js';
import { el, byId, inputById, buttonById } from './dom.js';
import { postJson } from './api.js';

/** @typedef {import('../../src/validation.js').ChatTurn} ChatTurn */

/** @type {ChatTurn[]} */
let history = [];

/** Forget the conversation, e.g. when a new plan replaces the old one. */
export function resetChat() {
  history = [];
  byId('msgs').replaceChildren();
}

/**
 * @param {'user' | 'assistant'} role
 * @param {string} text
 * @returns {Text} the message's text node, so a pending reply can be filled in
 */
function addMessage(role, text) {
  const bubble = el('div', `msg ${role}`);
  const body = document.createTextNode(text);
  bubble.append(el('span', 'sr-only', role === 'user' ? 'You said: ' : 'Assistant: '), body);
  const log = byId('msgs');
  log.append(bubble);
  log.scrollTop = log.scrollHeight;
  return body;
}

/**
 * Wire the chat form and suggestion chips.
 * @param {object} context
 * @param {() => import('../../src/validation.js').Profile} context.getProfile
 * @param {() => string} context.getPlanSummary
 * @param {() => boolean} context.isBusy
 * @param {(busy: boolean) => void} context.setBusy
 */
export function bindChat({ getProfile, getPlanSummary, isBusy, setBusy }) {
  /** @param {string} raw */
  async function ask(raw) {
    const question = raw.trim().slice(0, LIMITS.questionMax);
    if (!question || isBusy()) return;
    setBusy(true);
    buttonById('askBtn').disabled = true;
    inputById('askIn').value = '';
    addMessage('user', question);
    const reply = addMessage('assistant', 'Thinking…');
    try {
      const { answer } = await postJson('/api/chat', {
        question,
        profile: getProfile(),
        history: history.slice(-LIMITS.historyTurns),
        planSummary: getPlanSummary(),
      });
      reply.textContent = answer;
      history.push({ role: 'user', text: question }, { role: 'assistant', text: answer });
    } catch (err) {
      reply.textContent = err instanceof Error ? err.message : 'Something went wrong. Please try again.';
    } finally {
      setBusy(false);
      buttonById('askBtn').disabled = false;
    }
  }

  byId('askForm').addEventListener('submit', (event) => {
    event.preventDefault();
    ask(inputById('askIn').value);
  });
  byId('chips').addEventListener('click', (event) => {
    if (event.target instanceof HTMLButtonElement) ask(event.target.textContent ?? '');
  });
}

/** Hide chat when the server has no Gemini key. */
export function showChatUnavailable() {
  const note = byId('chatNote');
  note.hidden = false;
  note.textContent = 'Demo mode: the server has no Gemini API key, so plans show the example and chat is off.';
  byId('askForm').hidden = true;
  byId('chips').hidden = true;
}
