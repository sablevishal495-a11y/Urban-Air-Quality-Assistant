import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateProfile, validateChat, cleanText, ValidationError } from '../src/validation.js';
import { goodProfile } from './fixtures.js';

const errorsOf = (fn) => {
  try {
    fn();
  } catch (e) {
    assert.ok(e instanceof ValidationError);
    return e.details;
  }
  assert.fail('expected a ValidationError');
};

test('accepts a complete profile', () => {
  const p = validateProfile(goodProfile());
  assert.equal(p.city, 'New Delhi');
  assert.deepEqual(p.household, ['children', 'respiratory']);
  assert.equal(p.room.cadr, 250);
});

test('drops unknown fields', () => {
  const p = validateProfile({ ...goodProfile(), isAdmin: true, __proto__: { polluted: 1 } });
  assert.equal('isAdmin' in p, false);
  assert.equal(p.polluted, undefined);
});

test('accepts numeric strings from form fields', () => {
  assert.equal(validateProfile({ ...goodProfile(), reading: '120' }).reading, 120);
});

test('rejects enum values that are not in the vocabulary', () => {
  const details = errorsOf(() => validateProfile({ ...goodProfile(), commute: 'rocket', heating: 'toString' }));
  assert.equal(details.length, 2);
});

test('rejects out-of-range numbers per scale', () => {
  errorsOf(() => validateProfile({ ...goodProfile(), reading: 900, scale: 'us' }));
  assert.equal(validateProfile({ ...goodProfile(), reading: 900, scale: 'pm' }).reading, 900);
  errorsOf(() => validateProfile({ ...goodProfile(), reading: Infinity }));
  errorsOf(() => validateProfile({ ...goodProfile(), room: { ...goodProfile().room, areaM2: 0 } }));
});

test('rejects unknown household members and oversized lists', () => {
  errorsOf(() => validateProfile({ ...goodProfile(), household: ['children', 'robot'] }));
  errorsOf(() => validateProfile({ ...goodProfile(), household: new Array(50).fill('children') }));
});

test('requires a city and an object body', () => {
  errorsOf(() => validateProfile({ ...goodProfile(), city: '   ' }));
  errorsOf(() => validateProfile(null));
  errorsOf(() => validateProfile([]));
});

test('cleanText strips control and bidi characters and caps length', () => {
  assert.equal(cleanText('a\u0000b‮c  d', 100), 'abc d');
  assert.equal(cleanText('x'.repeat(900), 500).length, 500);
  assert.equal(cleanText(42, 10), '');
});

test('notes are capped at 500 characters', () => {
  assert.equal(validateProfile({ ...goodProfile(), notes: 'n'.repeat(2000) }).notes.length, 500);
});

test('chat keeps only the last eight valid turns', () => {
  const history = Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: `t${i}` }));
  const c = validateChat({ question: 'Is school safe?', profile: goodProfile(), history });
  assert.equal(c.history.length, 8);
  assert.equal(c.history.at(-1).text, 't19');
});

test('chat rejects bad roles and missing questions', () => {
  errorsOf(() => validateChat({ question: 'q', profile: goodProfile(), history: [{ role: 'system', text: 'x' }] }));
  errorsOf(() => validateChat({ question: '', profile: goodProfile() }));
  const details = errorsOf(() => validateChat({ question: 'q', profile: { ...goodProfile(), scale: 'zz' } }));
  assert.ok(details.some((d) => d.startsWith('profile:')));
});
