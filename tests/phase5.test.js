import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  validateScheduleInput,
  evaluateScheduleFreshness,
  loadSamplePowerFixtures,
} from '../src/services/powerPlanner.js';
import { ValidationError } from '../src/db/householdRepository.js';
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

test('validateScheduleInput supports overnight schedules, normal schedules, and rejects zero-duration/invalid intervals', () => {
  // Normal same-day schedule
  const normal = validateScheduleInput({
    utilityCode: 'KE',
    feederName: 'FDR-CLIFTON-01',
    scheduleType: 'SCHEDULED_LOAD_SHEDDING',
    weekday: 'monday',
    startTime: '10:00',
    endTime: '11:30',
  });
  assert.equal(normal.weekday, 'MONDAY');
  assert.equal(normal.timezone, 'Asia/Karachi');
  assert.equal(normal.crossesMidnight, false);
  assert.equal(normal.durationMinutes, 90);

  // Overnight schedule crossing midnight (23:00-01:00 = 120 min, endDate = next day)
  const overnight = validateScheduleInput({
    utilityCode: 'KE',
    feederName: 'FDR-CLIFTON-01',
    scheduleType: 'PLANNED_MAINTENANCE',
    eventDate: '2026-12-31',
    startTime: '23:00',
    endTime: '01:00',
  });
  assert.equal(overnight.crossesMidnight, true);
  assert.equal(overnight.durationMinutes, 120);
  assert.equal(overnight.endDate, '2027-01-01');

  // Zero-duration interval rejected
  assert.throws(
    () => validateScheduleInput({ feederName: 'F1', scheduleType: 'SCHEDULED_LOAD_SHEDDING', weekday: 'MONDAY', startTime: '10:00', endTime: '10:00' }),
    ValidationError
  );
  // Invalid time format rejected
  assert.throws(
    () => validateScheduleInput({ feederName: 'F1', scheduleType: 'SCHEDULED_LOAD_SHEDDING', weekday: 'MONDAY', startTime: '25:00', endTime: '01:00' }),
    ValidationError
  );
  assert.throws(
    () => validateScheduleInput({ feederName: 'F1', scheduleType: 'UNPLANNED_OUTAGE', weekday: 'MONDAY', startTime: '10:00', endTime: '11:00' }),
    ValidationError
  );
  assert.throws(
    () => validateScheduleInput({ scheduleType: 'SCHEDULED_LOAD_SHEDDING', weekday: 'MONDAY', startTime: '10:00', endTime: '11:00' }),
    ValidationError
  );
  assert.throws(
    () => validateScheduleInput({ feederName: 'F1', scheduleType: 'PLANNED_MAINTENANCE', eventDate: '2026-12-26', startTime: '10:00', endTime: '11:00', validFrom: '2026-12-28', validTo: '2026-12-25' }),
    ValidationError
  );
});

test('evaluateScheduleFreshness marks expired schedules as STALE_DATA in Asia/Karachi', () => {
  const refNow = new Date('2026-12-25T10:00:00+05:00');
  const stale = evaluateScheduleFreshness({ validTo: '2026-12-24' }, refNow);
  assert.equal(stale.isStale, true);
  assert.equal(stale.freshness, 'STALE_DATA');

  const current = evaluateScheduleFreshness({ validTo: '2026-12-25' }, refNow);
  assert.equal(current.isStale, false);
  assert.equal(current.freshness, 'CURRENT');
});

test('loadSamplePowerFixtures isolates sample schedules/outages from production', () => {
  const prod = loadSamplePowerFixtures(projectRoot, loadConfig({ NODE_ENV: 'production', DEMO_MODE: 'true' }));
  assert.equal(prod.sampleSchedules.length, 0);
  assert.equal(prod.sampleOutages.length, 0);

  const demo = loadSamplePowerFixtures(projectRoot, loadConfig({ NODE_ENV: 'development', DEMO_MODE: 'true' }));
  assert.ok(demo.sampleSchedules.length > 0);
  assert.equal(demo.sampleSchedules[0].isSample, true);
  assert.ok(demo.sampleOutages.length > 0);
  assert.equal(demo.sampleOutages[0].isSample, true);
});

test('Power Planner API provides honest KE unavailable fallback, manual entry, and ownership isolation', async () => {
  const config = loadConfig({ NODE_ENV: 'development', DEMO_MODE: 'false', FIREBASE_PROJECT_ID: PROJECT_ID });
  const db = new InMemoryFirestore();
  const verifyToken = (token, projectId) =>
    verifyFirebaseIdToken(token, projectId, { getCerts: async () => ({ [KEY_ID]: publicKey }) });

  const server = createAppServer({ projectRoot, config, db, verifyToken });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const tokenA = signTestJwt('user-a');
  const tokenB = signTestJwt('user-b');

  try {
    // 1. Unauthenticated GET returns API_NOT_AVAILABLE and official KE link, zero fake outages
    const getRes = await fetch(`${baseUrl}/api/power/schedules`);
    assert.equal(getRes.status, 200);
    const getJson = await getRes.json();
    assert.equal(getJson.providerStatus.status, 'API_NOT_AVAILABLE');
    assert.equal(getJson.providerStatus.officialLookupUrl, 'https://ke.com.pk/load-shed-schedule/');
    assert.equal(getJson.unplannedOutages.length, 0);

    // 2. Guest manual entry validates & returns USER_ENTERED without DB persistence
    const guestPost = await fetch(`${baseUrl}/api/power/schedules/manual`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        feederName: 'FDR-GUEST',
        scheduleType: 'SCHEDULED_LOAD_SHEDDING',
        weekday: 'TUESDAY',
        startTime: '14:00',
        endTime: '15:30',
      }),
    });
    assert.equal(guestPost.status, 201);
    const guestData = await guestPost.json();
    assert.equal(guestData.persisted, false);
    assert.equal(guestData.schedule.sourceType, 'USER_ENTERED');
    assert.equal(guestData.schedule.freshness, 'CURRENT');

    // 3. Authenticated User A creates & persists a manual schedule
    const authPost = await fetch(`${baseUrl}/api/power/schedules/manual`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        feederName: 'FDR-CLIFTON-01',
        scheduleType: 'PLANNED_MAINTENANCE',
        eventDate: '2026-12-28',
        startTime: '09:00',
        endTime: '12:00',
        validTo: '2026-12-28',
      }),
    });
    assert.equal(authPost.status, 201);
    const created = await authPost.json();
    assert.equal(created.persisted, true);
    assert.equal(created.schedule.ownerUserId, 'user-a');

    // 4. User A sees it; User B does not see it and gets 403 on DELETE
    const listA = await (await fetch(`${baseUrl}/api/power/schedules`, { headers: { Authorization: `Bearer ${tokenA}` } })).json();
    assert.equal(listA.plannedMaintenance.length, 1);

    const listB = await (await fetch(`${baseUrl}/api/power/schedules`, { headers: { Authorization: `Bearer ${tokenB}` } })).json();
    assert.equal(listB.plannedMaintenance.length, 0);

    const delB = await fetch(`${baseUrl}/api/power/schedules/${created.schedule.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(delB.status, 403);

    const delA = await fetch(`${baseUrl}/api/power/schedules/${created.schedule.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(delA.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
