import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { estimateBatteryBackup } from '../src/calculations/batteryPlanner.js';
import { calculateHouseholdEnergyScore } from '../src/calculations/energyScore.js';
import { ValidationError } from '../src/db/householdRepository.js';
import { loadConfig } from '../src/config/env.js';
import { createAppServer } from '../src/localServer.js';

const __filename = fileURLToPath(import.meta.url);
const projectRoot = path.resolve(path.dirname(__filename), '..');

test('estimateBatteryBackup calculates 12V x 100Ah = 1200Wh nominal and responds to health, DoD, efficiency, and load', () => {
  // Exact parameters: 12V * 100Ah = 1200Wh; 0.8 health * 0.5 DoD * 0.85 eff = 408 Wh usable AC
  const base = estimateBatteryBackup({
    chemistry: 'TUBULAR',
    voltageV: 12,
    capacityAh: 100,
    healthFactor: 0.8,
    usableDod: 0.5,
    inverterEfficiency: 0.85,
    inverterContinuousWatts: 1000,
    loads: [
      { name: 'Wi-Fi Router', watts: 12, quantity: 1, priority: 'CRITICAL' },
      { name: 'Ceiling Fan', watts: 90, quantity: 1, priority: 'ESSENTIAL' },
    ],
  });

  assert.equal(base.estimateKind, 'ESTIMATE_RANGE_NOT_GUARANTEED');
  assert.equal(base.nominalWh, 1200);
  assert.equal(base.usableAcWhRange.min, 408);
  assert.equal(base.usableAcWhRange.max, 408);
  assert.equal(base.totalLoadWatts, 102);
  assert.equal(base.runtimeRange.minHours, 4);
  assert.equal(base.priorityPlan.criticalOnly.loadWatts, 12);
  assert.equal(base.priorityPlan.criticalOnly.minHours, 34);
  assert.ok(base.safetyNotice.includes('qualified electrician'));

  // Increasing load must reduce runtime
  const heavier = estimateBatteryBackup({
    chemistry: 'TUBULAR',
    voltageV: 12,
    capacityAh: 100,
    healthFactor: 0.8,
    usableDod: 0.5,
    inverterEfficiency: 0.85,
    inverterContinuousWatts: 1000,
    loads: [
      { name: 'Wi-Fi Router', watts: 12, quantity: 1, priority: 'CRITICAL' },
      { name: 'Ceiling Fans', watts: 90, quantity: 4, priority: 'ESSENTIAL' },
    ],
  });
  assert.equal(heavier.totalLoadWatts, 372);
  assert.ok(heavier.runtimeRange.minHours < base.runtimeRange.minHours);
});

test('estimateBatteryBackup handles default ranges, zero loads, overload, and motor surge warnings', () => {
  // Zero loads & omitted optional factors -> uses chemistry range
  const noLoad = estimateBatteryBackup({
    chemistry: 'LFP',
    voltageV: 24,
    capacityAh: 100,
    loads: [],
  });
  assert.equal(noLoad.nominalWh, 2400);
  assert.ok(noLoad.usableAcWhRange.min < noLoad.usableAcWhRange.max);
  assert.equal(noLoad.runtimeRange.minHours, null);
  assert.equal(noLoad.assumptions.usedDefaultAssumptions, true);

  // Overload + motor surge warnings
  const overloaded = estimateBatteryBackup({
    chemistry: 'LEAD_ACID',
    voltageV: 12,
    capacityAh: 150,
    inverterContinuousWatts: 800,
    inverterSurgeWatts: 1500,
    loads: [
      { name: 'Water Pump', watts: 750, quantity: 1, priority: 'ESSENTIAL', isMotorOrCompressor: true },
      { name: 'Fans', watts: 160, quantity: 1, priority: 'ESSENTIAL' },
    ],
  });
  assert.ok(overloaded.warnings.some((w) => w.code === 'INVERTER_OVERLOAD'));
  assert.ok(overloaded.warnings.some((w) => w.code === 'SURGE_CAPACITY_WARNING'));
});

test('estimateBatteryBackup rejects invalid inputs', () => {
  assert.throws(() => estimateBatteryBackup({ chemistry: 'NUCLEAR', voltageV: 12, capacityAh: 100 }), ValidationError);
  assert.throws(() => estimateBatteryBackup({ chemistry: 'TUBULAR', voltageV: 0, capacityAh: 100 }), ValidationError);
  assert.throws(() => estimateBatteryBackup({ chemistry: 'TUBULAR', voltageV: 12, capacityAh: -50 }), ValidationError);
  assert.throws(() => estimateBatteryBackup({ chemistry: 'TUBULAR', voltageV: 12, capacityAh: 100, healthFactor: 1.5 }), ValidationError);
  assert.throws(() => estimateBatteryBackup({ chemistry: 'TUBULAR', voltageV: 12, capacityAh: 100, inverterContinuousWatts: 1000, inverterSurgeWatts: 500 }), ValidationError);
  assert.throws(() => estimateBatteryBackup({ chemistry: 'TUBULAR', voltageV: 12, capacityAh: 100, loads: [{ name: 'Bad', watts: -10 }] }), ValidationError);
  assert.throws(() => estimateBatteryBackup({ chemistry: 'TUBULAR', voltageV: 12, capacityAh: 100, loads: 'not-an-array' }), ValidationError);

  const dualBattery = estimateBatteryBackup({
    chemistry: 'TUBULAR',
    voltageV: 12,
    capacityAh: 100,
    batteryCount: 2,
    loads: [],
  });
  assert.equal(dualBattery.nominalWh, 2400);
});

test('calculateHouseholdEnergyScore produces explainable 0-100 breakdown and handles edge cases', () => {
  // Full progress household with 15% unit reduction
  const strong = calculateHouseholdEnergyScore({
    hasHouseholdProfile: true,
    hasPowerSchedule: true,
    applianceCount: 10,
    verifiedEfficientApplianceCount: 8,
    confirmedBillCount: 2,
    latestBillUnits: 210,
    previousBillUnits: 250,
    completedActionsCount: 3,
    totalActionsCount: 4,
  });
  assert.equal(strong.isOfficialRating, false);
  assert.equal(strong.maxScore, 100);
  // 25 completeness + 30 trend (-16%) + 20 efficiency (8/10*25) + 15 actions (3/4*20) = 90
  assert.equal(strong.score, 90);
  assert.equal(strong.gradeLabel, 'Strong Progress');
  assert.equal(strong.dimensions.length, 4);
  assert.ok(strong.disclaimer.includes('not an official NEPRA or utility rating'));

  // Empty/minimal baseline (< 2 bills -> 0 trend points so missing data never inflates score)
  const minimal = calculateHouseholdEnergyScore({});
  assert.equal(minimal.score, 0);
  assert.equal(minimal.gradeLabel, 'Getting Started');
  assert.ok(minimal.missingData.length >= 4);

  // Real increasing-usage bills score >= missing trend (5 > 0)
  const increasingUsage = calculateHouseholdEnergyScore({
    confirmedBillCount: 2,
    latestBillUnits: 300,
    previousBillUnits: 200,
  });
  const trendDim = increasingUsage.dimensions.find((d) => d.key === 'consumptionTrend');
  assert.equal(trendDim.score, 5);
  assert.ok(trendDim.score > minimal.dimensions.find((d) => d.key === 'consumptionTrend').score);

  // Invalid counts rejected
  assert.throws(
    () => calculateHouseholdEnergyScore({ applianceCount: 2, verifiedEfficientApplianceCount: 5 }),
    ValidationError
  );
  assert.throws(
    () => calculateHouseholdEnergyScore({ completedActionsCount: 3, totalActionsCount: 1 }),
    ValidationError
  );
});

test('Backup and Score HTTP endpoints enforce POST, validate inputs, and return deterministic payloads', async () => {
  const config = loadConfig({ NODE_ENV: 'development', DEMO_MODE: 'false' });
  const server = createAppServer({ projectRoot, config, db: null });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // Non-POST rejected with 405
    assert.equal((await fetch(`${baseUrl}/api/backup/estimate`)).status, 405);
    assert.equal((await fetch(`${baseUrl}/api/score/calculate`)).status, 405);

    // Valid backup estimate
    const backupRes = await fetch(`${baseUrl}/api/backup/estimate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chemistry: 'TUBULAR',
        voltageV: 12,
        capacityAh: 150,
        inverterContinuousWatts: 1000,
        loads: [{ name: 'Fan + LEDs', watts: 100, quantity: 1, priority: 'ESSENTIAL' }],
      }),
    });
    assert.equal(backupRes.status, 200);
    const backupJson = await backupRes.json();
    assert.equal(backupJson.ok, true);
    assert.equal(backupJson.nominalWh, 1800);
    assert.ok(backupJson.runtimeRange.minHours > 0);

    // Invalid backup payload -> 400
    const badBackupRes = await fetch(`${baseUrl}/api/backup/estimate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ voltageV: -12, capacityAh: 100 }),
    });
    assert.equal(badBackupRes.status, 400);

    // Valid score calculation
    const scoreRes = await fetch(`${baseUrl}/api/score/calculate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        hasHouseholdProfile: true,
        applianceCount: 4,
        verifiedEfficientApplianceCount: 2,
      }),
    });
    assert.equal(scoreRes.status, 200);
    const scoreJson = await scoreRes.json();
    assert.equal(scoreJson.ok, true);
    assert.equal(scoreJson.isOfficialRating, false);
    assert.ok(scoreJson.score >= 0 && scoreJson.score <= 100);

    // Oversized JSON body (> 64 KB) rejected with 400
    const oversizedPayload = JSON.stringify({
      chemistry: 'TUBULAR',
      voltageV: 12,
      capacityAh: 100,
      pad: 'x'.repeat(70000),
    });
    const oversizedBackupRes = await fetch(`${baseUrl}/api/backup/estimate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: oversizedPayload,
    });
    assert.equal(oversizedBackupRes.status, 400);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
