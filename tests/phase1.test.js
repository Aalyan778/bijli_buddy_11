import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config/env.js';
import { pkrToPaisa, formatPaisaAsPkr, whToKwh, scaledMultiplyDivide } from '../src/utils/scaledMath.js';
import { loadVerifiedResearchFacts, toCamelCase } from '../src/utils/fixtures.js';
import { createAppServer } from '../src/server.js';
import defaultAppServer from '../src/server.js';

const __filename = fileURLToPath(import.meta.url);
const projectRoot = path.resolve(path.dirname(__filename), '..');

test('Vercel server entrypoint exports an HTTP server', () => {
  assert.equal(typeof defaultAppServer.listen, 'function');
});

test('env config forces demoMode=false in production', () => {
  const prodConfig = loadConfig({
    NODE_ENV: 'production',
    DEMO_MODE: 'true',
    PORT: '8080',
  });
  assert.equal(prodConfig.nodeEnv, 'production');
  assert.equal(prodConfig.demoMode, false);
  assert.equal(prodConfig.port, 8080);
});

test('scaledMath performs exact integer paisa and Wh arithmetic', () => {
  assert.equal(pkrToPaisa('6300.50'), 630050);
  assert.equal(formatPaisaAsPkr(630050), '6300.50');
  assert.equal(formatPaisaAsPkr(-1205), '-12.05');
  assert.equal(whToKwh(24000), 24);
  assert.equal(whToKwh(60000), 60);
  // 250 units * 11948 (PKR 1.1948 scaled by 10000) / 100 = 29870 paisa = PKR 298.70
  assert.equal(scaledMultiplyDivide(250, 11948, 100), 29870);
});

test('fixture helpers convert keys to camelCase and load verified facts', () => {
  assert.equal(toCamelCase('initial_status'), 'initialStatus');
  const facts = loadVerifiedResearchFacts(projectRoot);
  assert.ok(Array.isArray(facts.records));
  assert.ok(facts.records.length > 0);
  assert.equal(facts.records[0].isSample, false);
});

test('HTTP server serves health, honest integrations, auth gate, and security headers', async () => {
  const config = loadConfig({
    NODE_ENV: 'development',
    DEMO_MODE: 'false',
    GEMINI_API_KEY: 'test-secret-never-expose',
  });
  const server = createAppServer({ projectRoot, config });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1. Health endpoint & secret isolation
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthText = await healthRes.text();
    assert.equal(healthText.includes('test-secret-never-expose'), false);
    const healthJson = JSON.parse(healthText);
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.geminiConfigured, true);

    // 2. Integration statuses (KE must be API_NOT_AVAILABLE, never connected)
    const intRes = await fetch(`${baseUrl}/api/integrations/status`);
    assert.equal(intRes.status, 200);
    const intJson = await intRes.json();
    const keSchedule = intJson.integrations.find(
      (i) => i.provider === 'KELECTRIC' && i.service === 'FEEDER_SCHEDULE'
    );
    assert.ok(keSchedule);
    assert.equal(keSchedule.status, 'API_NOT_AVAILABLE');
    assert.equal(keSchedule.data, null);
    assert.equal(keSchedule.isSample, false);

    // 3. Protected endpoint rejects unauthenticated requests
    const authRes = await fetch(`${baseUrl}/api/auth/session-check`);
    assert.equal(authRes.status, 401);

    // 4. Static HTML and security headers
    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    assert.equal(htmlRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(htmlRes.headers.get('x-frame-options'), 'DENY');
    assert.ok(htmlRes.headers.get('content-security-policy'));

    // 5. Path traversal protection
    const traversalRes = await fetch(`${baseUrl}/../package.json`);
    assert.notEqual(traversalRes.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
