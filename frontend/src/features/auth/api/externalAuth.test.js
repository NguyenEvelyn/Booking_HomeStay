import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { test } from 'node:test';
import { createExternalChallenge, takeExternalCallback } from './externalAuth.js';

test('generates a fresh verifier and sends its SHA-256 challenge', async () => {
  const { verifier, challenge } = await createExternalChallenge(webcrypto);
  assert.match(verifier, /^[\w-]{43}$/);
  assert.equal(challenge, createHash('sha256').update(verifier).digest('base64url'));
  assert.notEqual((await createExternalChallenge(webcrypto)).verifier, verifier);
});

test('reports when the browser cannot generate a challenge', async () => {
  await assert.rejects(createExternalChallenge({}), /HTTPS hoặc localhost/);
});

test('takes the callback once and removes its grant and verifier', (t) => {
  const location = { hash: '#tripio-oauth?status=exchange&grant=sample', pathname: '/', search: '?keep=1' };
  const history = {
    state: {},
    replaceState(_state, _title, url) {
      assert.equal(url, '/?keep=1');
      location.hash = '';
    }
  };
  const storage = new Map([['tripio-oauth-verifier', 'test-verifier']]);
  globalThis.window = { location, history };
  globalThis.sessionStorage = { getItem: (key) => storage.get(key), removeItem: (key) => storage.delete(key) };
  t.after(() => {
    delete globalThis.window;
    delete globalThis.sessionStorage;
  });
  assert.deepEqual(takeExternalCallback(), { status: 'exchange', grant: 'sample', verifier: 'test-verifier' });
  assert.equal(storage.size, 0);
  assert.equal(takeExternalCallback(), null);
});
