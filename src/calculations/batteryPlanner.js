import { ValidationError } from '../db/householdRepository.js';

export const BATTERY_CHEMISTRIES = {
  LEAD_ACID: {
    label: 'Flooded Lead-Acid',
    defaultHealthRange: [0.7, 0.9],
    defaultDodRange: [0.45, 0.55],
  },
  TUBULAR: {
    label: 'Tall Tubular Lead-Acid',
    defaultHealthRange: [0.75, 0.92],
    defaultDodRange: [0.5, 0.6],
  },
  AGM: {
    label: 'AGM / Gel',
    defaultHealthRange: [0.75, 0.92],
    defaultDodRange: [0.5, 0.65],
  },
  LFP: {
    label: 'Lithium Iron Phosphate (LiFePO4)',
    defaultHealthRange: [0.88, 0.98],
    defaultDodRange: [0.8, 0.9],
  },
};

const DEFAULT_EFFICIENCY_RANGE = [0.8, 0.88];
const ALLOWED_PRIORITIES = new Set(['CRITICAL', 'ESSENTIAL', 'OPTIONAL']);

function validateUnitFactor(value, fieldName, minVal = 0.1, maxVal = 1.0) {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < minVal || num > maxVal) {
    throw new ValidationError(`${fieldName} must be between ${minVal} and ${maxVal}.`);
  }
  return num;
}

function formatHours(hours) {
  if (hours === null || !Number.isFinite(hours)) {
    return null;
  }
  const totalMinutes = Math.round(hours * 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${h}h ${m}m`;
}

/**
 * Deterministic UPS & Battery runtime and load-priority estimator.
 * Uses integer Wh arithmetic and returns ranges whenever health, DoD, or efficiency are estimated.
 * @param {object} input
 */
export function estimateBatteryBackup(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Backup estimate payload must be a JSON object.');
  }

  const chemistryKey = typeof input.chemistry === 'string' && input.chemistry.trim()
    ? input.chemistry.trim().toUpperCase()
    : 'TUBULAR';
  const chemistrySpec = BATTERY_CHEMISTRIES[chemistryKey];
  if (!chemistrySpec) {
    throw new ValidationError(`chemistry must be one of: ${Object.keys(BATTERY_CHEMISTRIES).join(', ')}.`);
  }

  const voltageV = Number(input.voltageV);
  if (!Number.isFinite(voltageV) || voltageV <= 0 || voltageV > 120) {
    throw new ValidationError('voltageV must be between 1 and 120 V.');
  }

  const capacityAh = Number(input.capacityAh);
  if (!Number.isFinite(capacityAh) || capacityAh <= 0 || capacityAh > 2000) {
    throw new ValidationError('capacityAh must be between 1 and 2000 Ah.');
  }

  const batteryCount = input.batteryCount === undefined ? 1 : Number(input.batteryCount);
  if (!Number.isInteger(batteryCount) || batteryCount < 1 || batteryCount > 16) {
    throw new ValidationError('batteryCount must be an integer between 1 and 16.');
  }

  const customHealth = validateUnitFactor(input.healthFactor, 'healthFactor', 0.1, 1.0);
  const customDod = validateUnitFactor(input.usableDod, 'usableDod', 0.1, 1.0);
  const customEff = validateUnitFactor(input.inverterEfficiency, 'inverterEfficiency', 0.5, 0.99);

  const healthRange = customHealth !== null ? [customHealth, customHealth] : chemistrySpec.defaultHealthRange;
  const dodRange = customDod !== null ? [customDod, customDod] : chemistrySpec.defaultDodRange;
  const effRange = customEff !== null ? [customEff, customEff] : DEFAULT_EFFICIENCY_RANGE;

  let inverterContinuousWatts = null;
  if (input.inverterContinuousWatts !== undefined && input.inverterContinuousWatts !== null && input.inverterContinuousWatts !== '') {
    inverterContinuousWatts = Number(input.inverterContinuousWatts);
    if (!Number.isFinite(inverterContinuousWatts) || inverterContinuousWatts <= 0 || inverterContinuousWatts > 50000) {
      throw new ValidationError('inverterContinuousWatts must be between 1 and 50000 W.');
    }
  }

  let inverterSurgeWatts = null;
  if (input.inverterSurgeWatts !== undefined && input.inverterSurgeWatts !== null && input.inverterSurgeWatts !== '') {
    inverterSurgeWatts = Number(input.inverterSurgeWatts);
    if (!Number.isFinite(inverterSurgeWatts) || inverterSurgeWatts <= 0 || inverterSurgeWatts > 100000) {
      throw new ValidationError('inverterSurgeWatts must be between 1 and 100000 W.');
    }
    if (inverterContinuousWatts !== null && inverterSurgeWatts < inverterContinuousWatts) {
      throw new ValidationError('inverterSurgeWatts cannot be less than inverterContinuousWatts.');
    }
  }

  if (input.loads !== undefined && !Array.isArray(input.loads)) {
    throw new ValidationError('loads must be an array when provided.');
  }
  const rawLoads = input.loads || [];
  if (rawLoads.length > 50) {
    throw new ValidationError('Cannot evaluate more than 50 connected loads.');
  }

  const loads = rawLoads.map((item, idx) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new ValidationError(`Load item at index ${idx} must be an object.`);
    }
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    if (!name || name.length > 80) {
      throw new ValidationError(`Load item at index ${idx} must have a name (1-80 chars).`);
    }
    const watts = Number(item.watts);
    if (!Number.isFinite(watts) || watts <= 0 || watts > 25000) {
      throw new ValidationError(`Wattage for "${name}" must be between 1 and 25000 W.`);
    }
    const quantity = item.quantity === undefined ? 1 : Number(item.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 100) {
      throw new ValidationError(`Quantity for "${name}" must be between 1 and 100.`);
    }
    const priority = typeof item.priority === 'string' ? item.priority.trim().toUpperCase() : 'ESSENTIAL';
    if (!ALLOWED_PRIORITIES.has(priority)) {
      throw new ValidationError(`Priority for "${name}" must be CRITICAL, ESSENTIAL, or OPTIONAL.`);
    }
    const totalWatts = Math.round(watts * quantity);
    return {
      name,
      watts,
      quantity,
      totalWatts,
      priority,
      isMotorOrCompressor: Boolean(item.isMotorOrCompressor),
    };
  });

  // Integer Wh calculation: V * Ah * count
  const nominalWh = Math.round(voltageV * capacityAh * batteryCount);
  const usableAcWhMin = Math.round(nominalWh * healthRange[0] * dodRange[0] * effRange[0]);
  const usableAcWhMax = Math.round(nominalWh * healthRange[1] * dodRange[1] * effRange[1]);

  const totalLoadWatts = loads.reduce((sum, l) => sum + l.totalWatts, 0);
  const criticalWatts = loads.filter((l) => l.priority === 'CRITICAL').reduce((s, l) => s + l.totalWatts, 0);
  const essentialPlusCriticalWatts = loads
    .filter((l) => l.priority === 'CRITICAL' || l.priority === 'ESSENTIAL')
    .reduce((s, l) => s + l.totalWatts, 0);

  function computeRuntimeForWatts(watts) {
    if (watts <= 0) {
      return { minHours: null, maxHours: null, minFormatted: null, maxFormatted: null };
    }
    const minHours = Math.round((usableAcWhMin * 100) / watts) / 100;
    const maxHours = Math.round((usableAcWhMax * 100) / watts) / 100;
    return {
      minHours,
      maxHours,
      minFormatted: formatHours(minHours),
      maxFormatted: formatHours(maxHours),
    };
  }

  const runtimeAllLoads = computeRuntimeForWatts(totalLoadWatts);
  const runtimeCriticalOnly = computeRuntimeForWatts(criticalWatts);
  const runtimeCriticalAndEssential = computeRuntimeForWatts(essentialPlusCriticalWatts);

  const warnings = [];
  if (inverterContinuousWatts !== null) {
    if (totalLoadWatts > inverterContinuousWatts) {
      warnings.push({
        code: 'INVERTER_OVERLOAD',
        severity: 'high',
        message: `Connected load (${totalLoadWatts}W) exceeds inverter continuous rating (${inverterContinuousWatts}W). Remove optional loads to prevent tripping or damage.`,
      });
    } else if (totalLoadWatts > Math.round(inverterContinuousWatts * 0.8)) {
      warnings.push({
        code: 'HIGH_INVERTER_UTILIZATION',
        severity: 'medium',
        message: `Connected load (${totalLoadWatts}W) is above 80% of inverter continuous rating (${inverterContinuousWatts}W), leaving minimal surge headroom.`,
      });
    }
  }

  const motorLoads = loads.filter((l) => l.isMotorOrCompressor);
  if (motorLoads.length > 0) {
    const estimatedSurgeWatts = totalLoadWatts + motorLoads.reduce((s, l) => s + l.totalWatts * 2, 0);
    if (inverterSurgeWatts !== null && estimatedSurgeWatts > inverterSurgeWatts) {
      warnings.push({
        code: 'SURGE_CAPACITY_WARNING',
        severity: 'high',
        message: `Motor/compressor startup surge (est. ~${estimatedSurgeWatts}W) may exceed inverter surge rating (${inverterSurgeWatts}W).`,
      });
    } else {
      warnings.push({
        code: 'MOTOR_SURGE_NOTICE',
        severity: 'info',
        message: 'Motor/compressor loads draw 2x–3x startup surge; verify inverter surge rating before connecting.',
      });
    }
  }

  return {
    estimateKind: 'ESTIMATE_RANGE_NOT_GUARANTEED',
    chemistry: chemistryKey,
    chemistryLabel: chemistrySpec.label,
    nominalWh,
    usableAcWhRange: { min: usableAcWhMin, max: usableAcWhMax },
    totalLoadWatts,
    runtimeRange: runtimeAllLoads,
    priorityPlan: {
      criticalOnly: { loadWatts: criticalWatts, ...runtimeCriticalOnly },
      criticalAndEssential: { loadWatts: essentialPlusCriticalWatts, ...runtimeCriticalAndEssential },
      allLoads: { loadWatts: totalLoadWatts, ...runtimeAllLoads },
    },
    assumptions: {
      healthFactorRange: healthRange,
      usableDodRange: dodRange,
      inverterEfficiencyRange: effRange,
      usedDefaultAssumptions: customHealth === null || customDod === null || customEff === null,
    },
    warnings,
    safetyNotice:
      'Estimate only: actual backup runtime depends on battery age, temperature, and charging state. Do not attempt DIY mains or changeover wiring—consult a qualified electrician.',
  };
}
