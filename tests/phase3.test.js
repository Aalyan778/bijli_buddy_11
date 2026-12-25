import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyFirebaseIdToken } from '../src/auth/verifyFirebaseToken.js';
import { readJsonBody } from '../src/utils/httpHelpers.js';
import { ValidationError } from '../src/db/householdRepository.js';
import { loadConfig } from '../src/config/env.js';
import { createAppServer } from '../src/localServer.js';

const __filename = fileURLToPath(import.meta.url);
const projectRoot = path.resolve(path.dirname(__filename), '..');

const PROJECT_ID = 'bijli-buddy-test';
const NEW_KEY_ID = 'rotated-key-2';

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

function toBase64Url(objOrBuf) {
  const buf = Buffer.isBuffer(objOrBuf) ? objOrBuf : Buffer.from(JSON.stringify(objOrBuf), 'utf8');
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function signTokenWithKid(kid) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT', kid };
  const payload = {
    aud: PROJECT_ID,
    iss: `https://securetoken.google.com/${PROJECT_ID}`,
    sub: 'user-rotated',
    email: 'rotated@example.com',
    iat: nowSec - 10,
    auth_time: nowSec - 10,
    exp: nowSec + 3600,
  };
  const signingInput = `${toBase64Url(header)}.${toBase64Url(payload)}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  return `${signingInput}.${toBase64Url(signer.sign(privateKey))}`;
}

test('verifyFirebaseIdToken refreshes certificates once on unknown kid (key rotation)', async () => {
  const token = signTokenWithKid(NEW_KEY_ID);
  const calls = [];

  const getCerts = async ({ forceRefresh } = {}) => {
    calls.push(Boolean(forceRefresh));
    if (!forceRefresh) {
      return { 'old-key-1': publicKey };
    }
    return { 'old-key-1': publicKey, [NEW_KEY_ID]: publicKey };
  };

  const verified = await verifyFirebaseIdToken(token, PROJECT_ID, { getCerts });
  assert.equal(verified.uid, 'user-rotated');
  assert.deepEqual(calls, [false, true]);

  // If still missing after forceRefresh, reject cleanly
  const missingToken = signTokenWithKid('non-existent-kid');
  await assert.rejects(
    () => verifyFirebaseIdToken(missingToken, PROJECT_ID, { getCerts }),
    /Unknown signing key ID/i
  );
});

test('readJsonBody enforces 64 KB limit even when req.body is already parsed by Vercel', async () => {
  const oversizedString = JSON.stringify({ data: 'x'.repeat(70000) });
  await assert.rejects(
    () => readJsonBody({ body: oversizedString }),
    (err) => err instanceof ValidationError && /too large/i.test(err.message)
  );

  const oversizedObject = { data: 'y'.repeat(70000) };
  await assert.rejects(
    () => readJsonBody({ body: oversizedObject }),
    (err) => err instanceof ValidationError && /too large/i.test(err.message)
  );

  const validObject = { householdName: 'Test Home' };
  const parsed = await readJsonBody({ body: validObject });
  assert.deepEqual(parsed, validObject);
});

test('Phase 3 UI shell, onboarding views, assets, and research endpoint serve cleanly', async () => {
  const config = loadConfig({ NODE_ENV: 'development', DEMO_MODE: 'false' });
  const server = createAppServer({ projectRoot, config, db: null });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes('id="onboardingForm"'));
    assert.ok(html.includes('id="view-methodology"'));
    assert.ok(html.includes('id="view-privacy"'));
    assert.ok(html.includes('id="demoBanner"'));
    assert.ok(html.includes('never force your 13-digit KE account number'));
    assert.ok(html.includes('name="description"'));
    assert.ok(html.includes('property="og:description"'));

    const faviconRes = await fetch(`${baseUrl}/favicon.svg`);
    assert.equal(faviconRes.status, 200);
    assert.ok(faviconRes.headers.get('content-type').includes('image/svg+xml'));

    const cssRes = await fetch(`${baseUrl}/css/styles.css`);
    assert.equal(cssRes.status, 200);
    assert.ok(cssRes.headers.get('content-type').includes('text/css'));

    const jsRes = await fetch(`${baseUrl}/js/app.js`);
    assert.equal(jsRes.status, 200);
    assert.ok(jsRes.headers.get('content-type').includes('application/javascript'));

    const factsRes = await fetch(`${baseUrl}/api/research/facts`);
    assert.equal(factsRes.status, 200);
    const facts = await factsRes.json();
    assert.equal(facts.ok, true);
    assert.equal(facts.isSample, false);
    assert.ok(facts.records.length > 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
