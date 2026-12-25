import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config/env.js';
import { verifyFirebaseIdToken } from '../src/auth/verifyFirebaseToken.js';
import { InMemoryFirestore } from '../src/db/inMemoryStore.js';
import { createProvenanceRepository } from '../src/db/provenanceRepository.js';
import { createAppServer } from '../src/localServer.js';

const __filename = fileURLToPath(import.meta.url);
const projectRoot = path.resolve(path.dirname(__filename), '..');

const PROJECT_ID = 'bijli-buddy-test';
const KEY_ID = 'test-key-1';

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

function toBase64Url(objOrBuf) {
  const buf = Buffer.isBuffer(objOrBuf) ? objOrBuf : Buffer.from(JSON.stringify(objOrBuf), 'utf8');
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function signTestJwt(payloadOverrides = {}, headerOverrides = {}) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT', kid: KEY_ID, ...headerOverrides };
  const payload = {
    aud: PROJECT_ID,
    iss: `https://securetoken.google.com/${PROJECT_ID}`,
    sub: 'user-a',
    email: 'usera@example.com',
    iat: nowSec - 10,
    auth_time: nowSec - 10,
    exp: nowSec + 3600,
    ...payloadOverrides,
  };

  const signingInput = `${toBase64Url(header)}.${toBase64Url(payload)}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = signer.sign(privateKey);
  return `${signingInput}.${toBase64Url(signature)}`;
}

const mockGetCerts = async () => ({ [KEY_ID]: publicKey });

test('verifyFirebaseIdToken validates real RS256 signatures and rejects invalid claims', async () => {
  const validToken = signTestJwt({ sub: 'uid-123', email: 'test@example.com' });
  const verified = await verifyFirebaseIdToken(validToken, PROJECT_ID, { getCerts: mockGetCerts });
  assert.equal(verified.uid, 'uid-123');
  assert.equal(verified.email, 'test@example.com');

  // Expired token
  const expiredToken = signTestJwt({ exp: Math.floor(Date.now() / 1000) - 300 });
  await assert.rejects(
    () => verifyFirebaseIdToken(expiredToken, PROJECT_ID, { getCerts: mockGetCerts }),
    /expired/i
  );

  // Wrong audience
  const wrongAudToken = signTestJwt({ aud: 'other-project' });
  await assert.rejects(
    () => verifyFirebaseIdToken(wrongAudToken, PROJECT_ID, { getCerts: mockGetCerts }),
    /audience/i
  );

  // Wrong issuer
  const wrongIssToken = signTestJwt({ iss: 'https://evil.example.com' });
  await assert.rejects(
    () => verifyFirebaseIdToken(wrongIssToken, PROJECT_ID, { getCerts: mockGetCerts }),
    /issuer/i
  );

  // Unknown kid
  const unknownKidToken = signTestJwt({}, { kid: 'unknown-kid' });
  await assert.rejects(
    () => verifyFirebaseIdToken(unknownKidToken, PROJECT_ID, { getCerts: mockGetCerts }),
    /Unknown signing key/i
  );

  // Tampered payload
  const [h, , s] = validToken.split('.');
  const tamperedToken = `${h}.${toBase64Url({ sub: 'attacker', aud: PROJECT_ID })}.${s}`;
  await assert.rejects(
    () => verifyFirebaseIdToken(tamperedToken, PROJECT_ID, { getCerts: mockGetCerts }),
    /signature/i
  );
});

test('Household endpoints enforce Firebase token auth and strict ownerUserId isolation', async () => {
  const config = loadConfig({
    NODE_ENV: 'development',
    DEMO_MODE: 'false',
    FIREBASE_PROJECT_ID: PROJECT_ID,
  });
  const db = new InMemoryFirestore();
  const verifyToken = (token, projectId) =>
    verifyFirebaseIdToken(token, projectId, { getCerts: mockGetCerts });

  const server = createAppServer({ projectRoot, config, db, verifyToken });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const tokenA = signTestJwt({ sub: 'user-a', email: 'a@example.com' });
  const tokenB = signTestJwt({ sub: 'user-b', email: 'b@example.com' });

  try {
    // 1. Unauthenticated access rejected
    const unauthRes = await fetch(`${baseUrl}/api/households`);
    assert.equal(unauthRes.status, 401);

    // 2. Session check succeeds with valid Firebase ID token
    const sessionRes = await fetch(`${baseUrl}/api/auth/session-check`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(sessionRes.status, 200);
    const sessionJson = await sessionRes.json();
    assert.equal(sessionJson.uid, 'user-a');

    // 3. User A creates a household
    const createRes = await fetch(`${baseUrl}/api/households`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        householdName: 'Clifton Home',
        utilityCode: 'KE',
        city: 'Karachi',
        areaName: 'Clifton Block 5',
        feederNameUserText: 'FDR-CLIFTON-01',
      }),
    });
    assert.equal(createRes.status, 201);
    const { household } = await createRes.json();
    assert.equal(household.ownerUserId, 'user-a');
    assert.equal(household.householdName, 'Clifton Home');

    // 4. User A lists households -> sees 1; User B lists -> sees 0
    const listARes = await fetch(`${baseUrl}/api/households`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const listA = await listARes.json();
    assert.equal(listA.households.length, 1);

    const listBRes = await fetch(`${baseUrl}/api/households`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    const listB = await listBRes.json();
    assert.equal(listB.households.length, 0);

    // 5. User B cannot read, update, or delete User A's household (403 FORBIDDEN)
    const getBRes = await fetch(`${baseUrl}/api/households/${household.id}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(getBRes.status, 403);

    const patchBRes = await fetch(`${baseUrl}/api/households/${household.id}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${tokenB}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ householdName: 'Hacked' }),
    });
    assert.equal(patchBRes.status, 403);

    const delBRes = await fetch(`${baseUrl}/api/households/${household.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(delBRes.status, 403);

    // 6. User A updates own household (cannot spoof ownerUserId)
    const patchARes = await fetch(`${baseUrl}/api/households/${household.id}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ householdName: 'Clifton Main', ownerUserId: 'user-b' }),
    });
    assert.equal(patchARes.status, 200);
    const updated = await patchARes.json();
    assert.equal(updated.household.householdName, 'Clifton Main');
    assert.equal(updated.household.ownerUserId, 'user-a');

    // 7. User A deletes own household -> 200, then 404
    const delARes = await fetch(`${baseUrl}/api/households/${household.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(delARes.status, 200);

    const getAfterDel = await fetch(`${baseUrl}/api/households/${household.id}`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(getAfterDel.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('provenanceRepository blocks sample data in production', async () => {
  const prodConfig = loadConfig({ NODE_ENV: 'production', DEMO_MODE: 'true' });
  const db = new InMemoryFirestore();
  const devRepo = createProvenanceRepository(db, loadConfig({ NODE_ENV: 'development', DEMO_MODE: 'true' }));
  const prodRepo = createProvenanceRepository(db, prodConfig);

  await devRepo.saveDataSource('SRC-LIVE-1', {
    authority: 'NEPRA',
    sourceType: 'OFFICIAL',
    isSample: false,
  });
  await devRepo.saveDataSource('SRC-SAMPLE-1', {
    authority: 'SAMPLE',
    sourceType: 'SAMPLE_SYNTHETIC',
    isSample: true,
  });

  await assert.rejects(
    () => prodRepo.saveDataSource('SRC-BAD', { authority: 'SAMPLE', sourceType: 'SAMPLE_SYNTHETIC', isSample: true }),
    /production/i
  );

  const prodList = await prodRepo.listDataSources({ includeSample: true });
  assert.equal(prodList.length, 1);
  assert.equal(prodList[0].id, 'SRC-LIVE-1');
  assert.equal(prodList[0].isSample, false);
});
