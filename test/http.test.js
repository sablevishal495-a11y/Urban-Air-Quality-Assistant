import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { HttpError } from '../src/http.js';
import { resolvePublicFile, PUBLIC_DIR } from '../src/static.js';
import { toErrorResponse } from '../src/server.js';
import { ValidationError } from '../src/validation.js';
import { AiError } from '../src/gemini.js';
import { PlanShapeError } from '../src/plan.js';

test('resolvePublicFile maps URL paths inside the public folder', () => {
  assert.equal(resolvePublicFile('/', PUBLIC_DIR), path.join(PUBLIC_DIR, 'index.html'));
  assert.equal(resolvePublicFile('/js/core/aqi.js', PUBLIC_DIR), path.join(PUBLIC_DIR, 'js', 'core', 'aqi.js'));
  assert.equal(resolvePublicFile('/css/../favicon.svg', PUBLIC_DIR), path.join(PUBLIC_DIR, 'favicon.svg'));
});

test('resolvePublicFile refuses escapes, dotfiles and bad encodings', () => {
  const status = (p) => {
    try {
      resolvePublicFile(p, PUBLIC_DIR);
      return 200;
    } catch (e) {
      assert.ok(e instanceof HttpError);
      return e.status;
    }
  };
  assert.equal(status('/..%5c..%5csrc%5cserver.js'), 400);
  assert.equal(status('/js\\app.js'), 400);
  // Leading ../ segments are clamped at the public root rather than escaping it.
  assert.equal(resolvePublicFile('/../../src/server.js', PUBLIC_DIR), path.join(PUBLIC_DIR, 'src', 'server.js'));
  assert.equal(status('/.env'), 404);
  assert.equal(status('/%E0%A4%A'), 400);
  assert.equal(status('/a%00.js'), 400);
});

test('toErrorResponse maps each error type to a safe status and message', () => {
  assert.equal(toErrorResponse(new ValidationError(['x'])).status, 400);
  assert.deepEqual(toErrorResponse(new HttpError(429, 'slow', { 'retry-after': '5' })).headers, { 'retry-after': '5' });
  assert.deepEqual(toErrorResponse(new AiError('busy', 503, 'overloaded')).body, { error: 'busy', code: 'overloaded' });
  assert.equal(toErrorResponse(new PlanShapeError('empty')).status, 502);

  const unknown = toErrorResponse(new Error('database password is hunter2'));
  assert.equal(unknown.status, 500);
  assert.doesNotMatch(JSON.stringify(unknown.body), /hunter2/);
});
