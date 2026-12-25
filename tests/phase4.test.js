import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { simulateHouseholdEnergy } from '../src/calculations/energySimulator.js';
import { ValidationError } from '../src/db/householdRepository.js';
import { loadConfig } from '../src/config/env.js';
import { createAppServer } from '../src/localServer.js';

const __filename = fileURLToPath(import.meta.url);
const projectRoot = path.resolve(path.dirname(__filename), '..');

test('simulateHouseholdEnergy computes exact daily/monthly kWh and ranks highest first', () => {
  const result = simulateHouseholdEnergy([
    { name: 'Ceiling Fan', category: 'ventilation', watts: 80, quantity: 1, hoursPerDay: 10, daysPerMonth: 30 },
    { name: 'Electric Iron', category: 'laundry', watts: 1000, quantity: 1, hoursPerDay: 2, daysPerMonth: 30 },
  ]);

  assert.equal(result.estimateKind, 'ESTIMATE_NOT_ACTUAL_METER_READING');
  assert.equal(result.totalDailyKwh, 2.8);
  assert.equal(result.totalMonthlyKwh, 84);
  assert.equal(result.costEstimate.available, false);
  assert.equal(result.costEstimate.estimatedEnergyChargePkr, null);

  // Ranked highest first: Iron (60 kWh) then Fan (24 kWh)
  assert.equal(result.appliances[0].rank, 1);
  assert.equal(result.appliances[0].name, 'Electric Iron');
  assert.equal(result.appliances[0].monthlyKwh, 60);
  assert.equal(result.appliances[0].dailyKwh, 2);

  assert.equal(result.appliances[1].rank, 2);
  assert.equal(result.appliances[1].name, 'Ceiling Fan');
  assert.equal(result.appliances[1].monthlyKwh, 24);
  assert.equal(result.appliances[1].dailyKwh, 0.8);

  // Quantified recommendation: 80W fan -> 35W BLDC saves (80-35)*10*30/1000 = 13.5 kWh/month
  const fanRec = result.recommendations.find((r) => r.applianceName === 'Ceiling Fan');
  assert.ok(fanRec);
  assert.equal(fanRec.estimatedMonthlyKwhSaved, 13.5);
  assert.equal(fanRec.estimatedAnnualKwhSaved, 162);
});

test('quantity scales kWh linearly and cycling appliances use annualKwh mode', () => {
  const result = simulateHouseholdEnergy([
    { name: 'Ceiling Fan', category: 'ventilation', watts: 80, quantity: 2, hoursPerDay: 10, daysPerMonth: 30 },
    { name: 'Refrigerator', category: 'cooling', quantity: 1, annualKwh: 360, daysPerMonth: 30 },
  ]);

  assert.equal(result.appliances[0].name, 'Ceiling Fan');
  assert.equal(result.appliances[0].monthlyKwh, 48);
  assert.equal(result.appliances[1].name, 'Refrigerator');
  assert.equal(result.appliances[1].calculationMode, 'ANNUAL_LABEL_KWH');
  assert.equal(result.appliances[1].monthlyKwh, 30);
  assert.equal(result.totalMonthlyKwh, 78);
});

test('synthetic tariffs are blocked while approved non-sample tariffs compute exact PKR', () => {
  const items = [{ name: 'Heater', watts: 1000, quantity: 1, hoursPerDay: 5, daysPerMonth: 30 }]; // 150 kWh

  const sampleTariffResult = simulateHouseholdEnergy(items, {
    verifiedTariff: {
      isSample: true,
      reviewStatus: 'APPROVED',
      slabs: [{ minUnits: 1, maxUnits: 200, ratePkrPerKwh: 10 }],
    },
  });
  assert.equal(sampleTariffResult.costEstimate.available, false);
  assert.equal(sampleTariffResult.costEstimate.estimatedEnergyChargePkr, null);

  const approvedTariffResult = simulateHouseholdEnergy(items, {
    verifiedTariff: {
      isSample: false,
      reviewStatus: 'APPROVED',
      notificationRef: 'TEST-SRO-2026',
      slabs: [
        { minUnits: 1, maxUnits: 100, ratePkrPerKwh: 10 },
        { minUnits: 101, maxUnits: 200, ratePkrPerKwh: 20 },
      ],
    },
  });
  // 100 * 10 + 50 * 20 = 2000.00 PKR
  assert.equal(approvedTariffResult.costEstimate.available, true);
  assert.equal(approvedTariffResult.costEstimate.estimatedEnergyChargePkr, '2000.00');
});

test('simulateHouseholdEnergy handles empty list and rejects invalid inputs', () => {
  const empty = simulateHouseholdEnergy([]);
  assert.equal(empty.totalDailyKwh, 0);
  assert.equal(empty.totalMonthlyKwh, 0);
  assert.equal(empty.recommendations.length, 0);

  assert.throws(
    () => simulateHouseholdEnergy([{ name: 'Bad Fan', watts: -50, quantity: 1, hoursPerDay: 5 }]),
    ValidationError
  );
  assert.throws(
    () => simulateHouseholdEnergy([{ name: 'Bad Hours', watts: 80, quantity: 1, hoursPerDay: 25 }]),
    ValidationError
  );
  assert.throws(
    () => simulateHouseholdEnergy([{ name: 'Bad Qty', watts: 80, quantity: 0, hoursPerDay: 5 }]),
    ValidationError
  );
});

test('Simulator API endpoints serve presets and deterministic estimates', async () => {
  const config = loadConfig({ NODE_ENV: 'development', DEMO_MODE: 'false' });
  const server = createAppServer({ projectRoot, config, db: null });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const presetsRes = await fetch(`${baseUrl}/api/simulator/appliances`);
    assert.equal(presetsRes.status, 200);
    const presets = await presetsRes.json();
    assert.equal(presets.ok, true);
    assert.ok(presets.appliances.length >= 8);
    assert.equal(presets.appliances[0].isSample, true);

    const estRes = await fetch(`${baseUrl}/api/simulator/estimate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        appliances: [
          { name: 'LED Bulb', category: 'lighting', watts: 12, quantity: 5, hoursPerDay: 6, daysPerMonth: 30 },
        ],
      }),
    });
    assert.equal(estRes.status, 200);
    const est = await estRes.json();
    // 12 * 5 * 6 * 30 / 1000 = 10.8 kWh/month
    assert.equal(est.totalMonthlyKwh, 10.8);
    assert.equal(est.costEstimate.available, false);

    const badRes = await fetch(`${baseUrl}/api/simulator/estimate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appliances: [{ name: 'Bad', watts: 0, quantity: 1, hoursPerDay: 5 }] }),
    });
    assert.equal(badRes.status, 400);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
