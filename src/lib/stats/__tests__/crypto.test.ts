import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.GSC_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');

const { encryptToken, decryptToken, signState, verifyState } = await import('../crypto.ts');
const { refreshAccessToken } = await import('../google.ts');

test('encrypt/decrypt round-trip', () => {
  const token = 'ya29.test-refresh-token_123';
  const encrypted = encryptToken(token);
  assert.notEqual(encrypted, token);
  assert.equal(decryptToken(encrypted), token);
});

test('tampered ciphertext fails to decrypt', () => {
  const encrypted = Buffer.from(encryptToken('secret'), 'base64');
  encrypted[encrypted.length - 1] ^= 0xff;
  assert.throws(() => decryptToken(encrypted.toString('base64')));
});

test('oauth state verify round-trip', () => {
  const state = signState({ nonce: 'abc123', exp: Math.floor(Date.now() / 1000) + 60 });
  const payload = verifyState(state);
  assert.equal(payload?.nonce, 'abc123');
});

test('expired state rejected', () => {
  const state = signState({ nonce: 'abc123', exp: Math.floor(Date.now() / 1000) - 10 });
  assert.equal(verifyState(state), null);
});

test('tampered state rejected', () => {
  const state = signState({ nonce: 'abc123', exp: Math.floor(Date.now() / 1000) + 60 });
  assert.equal(verifyState(`${state}x`), null);
  const [body] = state.split('.');
  assert.equal(verifyState(`${body}.AAAA`), null);
});

test('google refreshAccessToken maps invalid_grant to reauth_required', async () => {
  const fakeFetch = async () =>
    new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 });
  const result = await refreshAccessToken(
    { refreshToken: 'x', clientId: 'id', clientSecret: 'secret' },
    fakeFetch as typeof fetch
  );
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, 'reauth_required');
});

test('google refreshAccessToken maps 503 to unavailable', async () => {
  const fakeFetch = async () => new Response('down', { status: 503 });
  const result = await refreshAccessToken(
    { refreshToken: 'x', clientId: 'id', clientSecret: 'secret' },
    fakeFetch as typeof fetch
  );
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, 'unavailable');
});
