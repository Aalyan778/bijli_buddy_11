import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  validateBillFileUpload,
  createGeminiBillReader,
  normalizeGeminiExtraction,
} from '../src/adapters/geminiBillReader.js';
import {
  reconcileBill,
  compareBills,
  validateBillInput,
  maskReferenceNumber,
} from '../src/calculations/billReconciler.js';
import { ValidationError } from '../src/db/householdRepository.js';
import { loadConfig } from '../src/config/env.js';
import { verifyFirebaseIdToken } from '../src/auth/verifyFirebaseToken.js';
import { InMemoryFirestore } from '../src/db/inMemoryStore.js';
import { createFirestoreRateLimiter } from '../src/utils/rateLimiter.js';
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

const VALID_PNG_BASE64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]).toString('base64');
const VALID_PDF_BASE64 = Buffer.from('%PDF-1.4\n%test', 'ascii').toString('base64');

test('validateBillFileUpload checks magic bytes and rejects spoofed or unsupported files', () => {
  const okPng = validateBillFileUpload({ mimeType: 'image/png', base64Data: VALID_PNG_BASE64 });
  assert.equal(okPng.mimeType, 'image/png');

  const okPdf = validateBillFileUpload({ mimeType: 'application/pdf', base64Data: VALID_PDF_BASE64 });
  assert.equal(okPdf.mimeType, 'application/pdf');

  // Spoofed PDF (plain text)
  const fakePdf = Buffer.from('not a real pdf file', 'utf8').toString('base64');
  assert.throws(
    () => validateBillFileUpload({ mimeType: 'application/pdf', base64Data: fakePdf }),
    ValidationError
  );

  // Unsupported MIME
  assert.throws(
    () => validateBillFileUpload({ mimeType: 'text/html', base64Data: fakePdf }),
    ValidationError
  );

  // PDF exceeding 5-page limit rejected
  const sixPagePdf = Buffer.from(
    '%PDF-1.4\n/Type /Pages\n/Type /Page\n/Type /Page\n/Type /Page\n/Type /Page\n/Type /Page\n/Type /Page\n',
    'ascii'
  ).toString('base64');
  assert.throws(
    () => validateBillFileUpload({ mimeType: 'application/pdf', base64Data: sixPagePdf }),
    (err) => err instanceof ValidationError && /5-page limit/i.test(err.message)
  );
});

test('Gemini bill reader extracts fields via server-side header, masks reference, and flags low confidence', async () => {
  let capturedHeaders = null;
  const mockFetch = async (_url, opts) => {
    capturedHeaders = opts.headers;
    return {
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    utilityCode: 'KE',
                    maskedReference: '4000123456789',
                    billingMonth: '2026-11',
                    previousReading: 12000,
                    presentReading: 12250,
                    unitsBilled: 250,
                    totalDuePkr: 6300,
                    tariffCategory: null,
                    confidence: {
                      utilityCode: 0.98,
                      maskedReference: 0.9,
                      billingMonth: 0.95,
                      previousReading: 0.92,
                      presentReading: 0.65,
                      unitsBilled: 0.91,
                      totalDuePkr: 0.88,
                    },
                    warnings: ['Present reading slightly blurred'],
                  }),
                },
              ],
            },
          },
        ],
      }),
    };
  };

  const reader = createGeminiBillReader({ apiKey: 'secret-gemini-key', fetchFn: mockFetch });
  const result = await reader.extractBill({ mimeType: 'image/png', base64Data: VALID_PNG_BASE64 });

  assert.equal(capturedHeaders['x-goog-api-key'], 'secret-gemini-key');
  assert.equal(result.candidate.maskedReference, '4000-XXXX-XXXX');
  assert.equal(result.candidate.tariffCategory, null);
  assert.equal(result.requiresHumanConfirmation, true);

  // presentReading (0.65 < 0.75) and null tariffCategory must be flagged for review
  const flaggedFields = result.fieldsRequiringReview.map((f) => f.field);
  assert.ok(flaggedFields.includes('presentReading'));
  assert.ok(flaggedFields.includes('tariffCategory'));

  // Timeout aborts hung Gemini requests cleanly
  const slowFetch = (_url, opts) =>
    new Promise((_resolve, reject) => {
      opts.signal.addEventListener('abort', () => reject(new Error('Aborted due to timeout')));
    });
  const timeoutReader = createGeminiBillReader({ apiKey: 'secret', fetchFn: slowFetch, timeoutMs: 25 });
  await assert.rejects(
    () => timeoutReader.extractBill({ mimeType: 'image/png', base64Data: VALID_PNG_BASE64 }),
    /Aborted/i
  );
});

test('reconcileBill and compareBills perform deterministic integer paisa checks with neutral findings', () => {
  assert.equal(maskReferenceNumber('4000999988881'), '4000-XXXX-XXXX');

  const cleanBill = validateBillInput({
    billingMonth: '2026-11',
    previousReading: 12000,
    presentReading: 12250,
    unitsBilled: 250,
    totalDuePkr: 6300,
    lineItems: [
      { code: 'ENERGY', label: 'Energy Charges', amountPkr: 5000 },
      { code: 'TAX', label: 'Taxes', amountPkr: 1300 },
    ],
    userConfirmed: true,
  });
  const okRec = reconcileBill(cleanBill);
  assert.equal(okRec.status, 'RECONCILED');
  assert.equal(okRec.findings.length, 0);

  const mismatchBill = validateBillInput({
    billingMonth: '2026-12',
    previousReading: 12250,
    presentReading: 12500,
    unitsBilled: 270, // mismatch: 250 vs 270
    totalDuePkr: 7000,
    lineItems: [
      { code: 'ENERGY', label: 'Energy Charges', amountPkr: 5500 },
      { code: 'TAX', label: 'Taxes', amountPkr: 1100 },
    ], // sum 6600 vs 7000
    userConfirmed: true,
  });
  const badRec = reconcileBill(mismatchBill);
  assert.equal(badRec.status, 'NEEDS_REVIEW');
  assert.ok(badRec.findings.some((f) => f.code === 'READING_UNIT_MISMATCH'));
  assert.ok(badRec.findings.some((f) => f.code === 'LINE_ITEM_SUM_MISMATCH'));
  assert.ok(badRec.disclaimer.includes('not proof of utility overbilling'));

  const diff = compareBills(mismatchBill, cleanBill);
  assert.equal(diff.unitsDelta, 20);
  assert.equal(diff.amountDeltaPkr, '700.00');

  // Arrears/credits in lineItems must NOT be double-counted with top-level arrearsPkr/creditsPkr
  const billWithItemizedArrears = validateBillInput({
    billingMonth: '2026-12',
    arrearsPkr: 500,
    creditsPkr: 100,
    totalDuePkr: 2400,
    lineItems: [
      { code: 'ENERGY', label: 'Energy', amountPkr: 2000 },
      { code: 'ARREARS', label: 'Previous Dues', amountPkr: 500 },
      { code: 'CREDIT', label: 'Adjustment Credit', amountPkr: -100 },
    ],
    userConfirmed: true,
  });
  const noDoubleCountRec = reconcileBill(billWithItemizedArrears);
  assert.equal(noDoubleCountRec.status, 'RECONCILED');
  assert.equal(noDoubleCountRec.findings.length, 0);
});

test('Bill Detective API supports manual fallback, requires confirmation, and enforces ownership', async () => {
  const configNoGemini = loadConfig({ NODE_ENV: 'development', FIREBASE_PROJECT_ID: PROJECT_ID });
  const db = new InMemoryFirestore();
  const verifyToken = (token, projectId) =>
    verifyFirebaseIdToken(token, projectId, { getCerts: async () => ({ [KEY_ID]: publicKey }) });

  const server = createAppServer({ projectRoot, config: configNoGemini, db, verifyToken });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const tokenA = signTestJwt('user-a');
  const tokenB = signTestJwt('user-b');

  try {
    // 0. Unauthenticated extract rejected with 401
    const unauthExtractRes = await fetch(`${baseUrl}/api/bills/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mimeType: 'image/png', base64Data: VALID_PNG_BASE64 }),
    });
    assert.equal(unauthExtractRes.status, 401);

    // 1. Authenticated extract without Gemini key returns honest ACCESS_NOT_CONFIGURED + MANUAL_ENTRY fallback
    const extractRes = await fetch(`${baseUrl}/api/bills/extract`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ mimeType: 'image/png', base64Data: VALID_PNG_BASE64 }),
    });
    assert.equal(extractRes.status, 503);
    const extractJson = await extractRes.json();
    assert.equal(extractJson.status, 'ACCESS_NOT_CONFIGURED');
    assert.equal(extractJson.fallback, 'MANUAL_ENTRY');

    // 1b. Per-user rate limit returns 429 after 10 requests
    let lastStatus = 503;
    for (let i = 0; i < 10; i += 1) {
      const r = await fetch(`${baseUrl}/api/bills/extract`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenA}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ mimeType: 'image/png', base64Data: VALID_PNG_BASE64 }),
      });
      lastStatus = r.status;
    }
    assert.equal(lastStatus, 429);

    // 2. Unconfirmed bill rejected
    const unconfirmedRes = await fetch(`${baseUrl}/api/bills`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ billingMonth: '2026-12', unitsBilled: 200, totalDuePkr: 4000, userConfirmed: false }),
    });
    assert.equal(unconfirmedRes.status, 400);

    // 3. Confirmed bill saved by User A
    const saveRes = await fetch(`${baseUrl}/api/bills`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        billingMonth: '2026-12',
        previousReading: 1000,
        presentReading: 1200,
        unitsBilled: 200,
        totalDuePkr: 4500,
        userConfirmed: true,
      }),
    });
    assert.equal(saveRes.status, 201);
    const saved = await saveRes.json();
    assert.equal(saved.persisted, true);
    assert.equal(saved.bill.ownerUserId, 'user-a');

    // 4. GET /api/bills requires auth (401) and isolates User B (0 bills, 403 on DELETE)
    assert.equal((await fetch(`${baseUrl}/api/bills`)).status, 401);

    const listB = await (await fetch(`${baseUrl}/api/bills`, { headers: { Authorization: `Bearer ${tokenB}` } })).json();
    assert.equal(listB.bills.length, 0);

    const delB = await fetch(`${baseUrl}/api/bills/${saved.bill.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(delB.status, 403);

    const delA = await fetch(`${baseUrl}/api/bills/${saved.bill.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(delA.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('createFirestoreRateLimiter enforces shared 10/15m limit across concurrent requests, separate instances, and resets after window', async () => {
  const sharedDb = new InMemoryFirestore();
  const windowMs = 15 * 60 * 1000;
  const startMs = 1_700_000_000_000;

  // Simulate two separate Vercel serverless instances sharing one Firestore DB.
  const instanceA = createFirestoreRateLimiter({ db: sharedDb, maxRequests: 10, windowMs });
  const instanceB = createFirestoreRateLimiter({ db: sharedDb, maxRequests: 10, windowMs });

  assert.equal(instanceA.isShared, true);
  assert.equal(instanceB.isShared, true);

  // Fire 14 concurrent requests split across Instance A and Instance B for the same user.
  const concurrentCalls = [];
  for (let i = 0; i < 14; i += 1) {
    const limiter = i % 2 === 0 ? instanceA : instanceB;
    concurrentCalls.push(limiter.check('bill_extract_user-concurrent', startMs));
  }
  const results = await Promise.all(concurrentCalls);

  const allowedCount = results.filter((r) => r.allowed).length;
  const blockedCount = results.filter((r) => !r.allowed).length;
  assert.equal(allowedCount, 10);
  assert.equal(blockedCount, 4);

  // Another user has an independent bucket and is still allowed.
  const otherUserRes = await instanceB.check('bill_extract_user-other', startMs);
  assert.equal(otherUserRes.allowed, true);
  assert.equal(otherUserRes.remaining, 9);

  // Before 15 minutes pass, user-concurrent remains blocked.
  const beforeReset = await instanceA.check('bill_extract_user-concurrent', startMs + windowMs - 1000);
  assert.equal(beforeReset.allowed, false);
  assert.equal(beforeReset.retryAfterSec, 1);

  // At or after 15 minutes, the window resets cleanly.
  const afterReset = await instanceA.check('bill_extract_user-concurrent', startMs + windowMs);
  assert.equal(afterReset.allowed, true);
  assert.equal(afterReset.remaining, 9);
});
