/** Shared test data. Not a test file itself (no `.test.` in the name). */
export const goodProfile = () => ({
  city: 'New Delhi',
  reading: 380,
  scale: 'in',
  household: ['children', 'respiratory'],
  commute: 'car',
  commuteMinutes: 40,
  heating: 'electric',
  cooking: 'lpg',
  outdoor: 'morning',
  notes: 'Ground floor near a busy road.',
  room: { areaM2: 14, ceilingM: 2.8, ach: 0.7, cadr: 250, sourceUgPerHour: 0 },
});

export const modelPlan = () => ({
  title: 'Test plan',
  summary: 'Stay in during the morning peak.',
  routine: [
    { time: '18:00', activity: 'Cook with the fan on', exposure: 'low', why: 'Less smoke' },
    { time: '07:00', activity: 'Walk to school with N95', exposure: 'medium', why: '95% filtered' },
  ],
  indoor: [{ title: 'Seal windows', how: 'Tape', impact: 'Halves leakage' }],
  swaps: [{ from: 'Car', to: 'Metro', impact: 'Cleaner street', emissionCut: '4 kg CO₂/day', effort: 'medium' }],
  community: [{ title: 'No-burning watch', how: 'Talk to guards', impact: 'Fewer fires' }],
  watchFor: ['Wheezing at rest'],
});

/** A fake fetch that records calls and returns a canned Gemini response. */
export function fakeGeminiFetch(payload, { status = 200 } = {}) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    return new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } });
  };
  fn.calls = calls;
  return fn;
}

export const geminiReply = (text, finishReason = 'STOP') => ({
  candidates: [{ content: { parts: [{ text }] }, finishReason }],
});
