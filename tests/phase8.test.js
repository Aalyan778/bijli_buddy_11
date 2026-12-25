import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config/env.js';
import { verifyFirebaseIdToken } from '../src/auth/verifyFirebaseToken.js';
import { InMemoryFirestore } from '../src/db/inMemoryStore.js';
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

function signTestJwt(sub) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT', kid: KEY_ID };
  const payload = {
    aud: PROJECT_ID,
    iss: `https://securetoken.google.com/${PROJECT_ID}`,
    sub,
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

test('Admin endpoints enforce RBAC, separation of duties, immutable approved tariffs, and audit logs', async () => {
  const config = loadConfig({ NODE_ENV: 'development', DEMO_MODE: 'true', FIREBASE_PROJECT_ID: PROJECT_ID });
  const db = new InMemoryFirestore();
  await db.collection('users').doc('user-regular').set({ role: 'HOUSEHOLD_OWNER' });
  await db.collection('users').doc('admin-editor').set({ role: 'DATA_EDITOR' });
  await db.collection('users').doc('admin-approver').set({ role: 'DATA_APPROVER' });

  const verifyToken = (token, projectId) =>
    verifyFirebaseIdToken(token, projectId, { getCerts: async () => ({ [KEY_ID]: publicKey }) });

  const server = createAppServer({ projectRoot, config, db, verifyToken });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const regularToken = signTestJwt('user-regular');
  const editorToken = signTestJwt('admin-editor');
  const approverToken = signTestJwt('admin-approver');

  try {
    // 1. Unauthenticated (401) and non-admin (403) rejected
    assert.equal((await fetch(`${baseUrl}/api/admin/sources`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/admin/tariffs`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/admin/audit-logs`)).status, 401);

    assert.equal(
      (await fetch(`${baseUrl}/api/admin/sources`, { headers: { Authorization: `Bearer ${regularToken}` } })).status,
      403
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/admin/tariffs`, { headers: { Authorization: `Bearer ${regularToken}` } })).status,
      403
    );

    // 2. DATA_EDITOR creates a PENDING_REVIEW data source
    const createSourceRes = await fetch(`${baseUrl}/api/admin/sources`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${editorToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        authority: 'NEPRA',
        sourceType: 'OFFICIAL',
        sourceUrl: 'https://nepra.org.pk/tariff/Distribution%20K-Electric.php/',
        documentTitle: 'KE Residential Tariff Schedule 2026',
        documentDate: '2026-12-09',
        validFrom: '2026-12-01',
        validTo: '2027-02-28',
        confidence: 0.95,
        reason: 'Official NEPRA PDF reviewed',
      }),
    });
    assert.equal(createSourceRes.status, 201);
    const { source } = await createSourceRes.json();
    assert.equal(source.verificationStatus, 'PENDING_REVIEW');

    // 3. DATA_EDITOR cannot approve source (403 separation of duties)
    const editorApproveSource = await fetch(`${baseUrl}/api/admin/sources`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${editorToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceId: source.id, decision: 'APPROVE' }),
    });
    assert.equal(editorApproveSource.status, 403);

    // 4. DATA_EDITOR drafts a tariff referencing the source
    const draftTariffRes = await fetch(`${baseUrl}/api/admin/tariffs`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${editorToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        utilityCode: 'KE',
        consumerCategory: 'RESIDENTIAL_UNPROTECTED',
        meteringType: 'NON_TOU',
        effectiveFrom: '2026-12-01',
        notificationRef: 'SRO-TEST-2026-01',
        sourceId: source.id,
        slabs: [
          { minUnits: 1, maxUnits: 100, ratePkrPerKwh: 18.5, fixedChargePkr: 0 },
          { minUnits: 101, maxUnits: 200, ratePkrPerKwh: 22.0, fixedChargePkr: 0 },
        ],
      }),
    });
    assert.equal(draftTariffRes.status, 201);
    const { tariffVersion: draft1 } = await draftTariffRes.json();
    assert.equal(draft1.reviewStatus, 'DRAFT');

    // 5. Cannot approve tariff while linked source is still PENDING_REVIEW (400)
    const prematureApprove = await fetch(`${baseUrl}/api/admin/tariffs`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${approverToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ tariffId: draft1.id }),
    });
    assert.equal(prematureApprove.status, 400);

    // 6. DATA_APPROVER verifies the source, then approves tariff draft1
    const approveSourceRes = await fetch(`${baseUrl}/api/admin/sources`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${approverToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceId: source.id, decision: 'APPROVE', reason: 'Verified against NEPRA PDF' }),
    });
    assert.equal(approveSourceRes.status, 200);
    assert.equal((await approveSourceRes.json()).source.verificationStatus, 'VERIFIED');

    const approveTariff1 = await fetch(`${baseUrl}/api/admin/tariffs`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${approverToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ tariffId: draft1.id, reason: 'Slabs verified' }),
    });
    assert.equal(approveTariff1.status, 200);
    assert.equal((await approveTariff1.json()).tariffVersion.reviewStatus, 'APPROVED');

    // 7. Re-approving an already APPROVED tariff fails (immutable)
    const reApprove = await fetch(`${baseUrl}/api/admin/tariffs`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${approverToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ tariffId: draft1.id }),
    });
    assert.equal(reApprove.status, 400);

    // 8. Approving a newer draft supersedes draft1 while preserving history
    const draft2Res = await fetch(`${baseUrl}/api/admin/tariffs`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${editorToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        utilityCode: 'KE',
        consumerCategory: 'RESIDENTIAL_UNPROTECTED',
        meteringType: 'NON_TOU',
        effectiveFrom: '2027-01-01',
        notificationRef: 'SRO-TEST-2027-01',
        sourceId: source.id,
        slabs: [{ minUnits: 1, maxUnits: 100, ratePkrPerKwh: 19.0 }],
      }),
    });
    const { tariffVersion: draft2 } = await draft2Res.json();

    const approveTariff2 = await fetch(`${baseUrl}/api/admin/tariffs`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${approverToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ tariffId: draft2.id, reason: 'New effective version' }),
    });
    assert.equal(approveTariff2.status, 200);

    const listTariffs = await (
      await fetch(`${baseUrl}/api/admin/tariffs`, { headers: { Authorization: `Bearer ${approverToken}` } })
    ).json();
    const v1After = listTariffs.tariffVersions.find((t) => t.id === draft1.id);
    const v2After = listTariffs.tariffVersions.find((t) => t.id === draft2.id);
    assert.equal(v1After.reviewStatus, 'SUPERSEDED');
    assert.equal(v2After.reviewStatus, 'APPROVED');

    // 9. Sample sources cannot be approved
    const sampleSourceRes = await fetch(`${baseUrl}/api/admin/sources`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${editorToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ authority: 'DEMO', sourceType: 'SAMPLE_SYNTHETIC', isSample: true }),
    });
    const { source: sampleSource } = await sampleSourceRes.json();
    const approveSample = await fetch(`${baseUrl}/api/admin/sources`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${approverToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceId: sampleSource.id, decision: 'APPROVE' }),
    });
    assert.equal(approveSample.status, 400);

    // 10. Audit logs capture all governance actions
    const logsRes = await fetch(`${baseUrl}/api/admin/audit-logs`, {
      headers: { Authorization: `Bearer ${approverToken}` },
    });
    assert.equal(logsRes.status, 200);
    const { auditLogs } = await logsRes.json();
    const actions = auditLogs.map((l) => l.action);
    assert.ok(actions.includes('CREATE_SOURCE_DRAFT'));
    assert.ok(actions.includes('APPROVE_SOURCE'));
    assert.ok(actions.includes('CREATE_TARIFF_DRAFT'));
    assert.ok(actions.includes('APPROVE_TARIFF'));
    assert.ok(actions.includes('SUPERSEDE_TARIFF'));

    // 11. Admin UI forms and CSP allow Firebase Auth without exposing server secrets
    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    const csp = htmlRes.headers.get('content-security-policy');
    assert.ok(csp.includes('https://identitytoolkit.googleapis.com'));
    const html = await htmlRes.text();
    assert.ok(html.includes('id="adminAuthForm"'));
    assert.ok(html.includes('id="adminSourceForm"'));
    assert.ok(html.includes('id="adminTariffForm"'));
    assert.ok(html.includes('id="adminAuditLogsList"'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
