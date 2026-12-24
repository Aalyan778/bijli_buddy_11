import { whToKwh, formatPaisaAsPkr, pkrToPaisa } from '../utils/scaledMath.js';
import { ValidationError } from '../db/householdRepository.js';

/**
 * Validates a single appliance input item and normalizes defaults.
 * Uses integer/scaled-integer math (Wh) to avoid binary floating-point drift.
 * @param {object} item
 * @param {number} index
 */
function validateApplianceItem(item, index) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    throw new ValidationError(`Appliance item at index ${index} must be an object.`);
  }

  const name = typeof item.name === 'string' ? item.name.trim() : '';
  if (!name || name.length > 80) {
    throw new ValidationError(`Appliance item at index ${index} must have a name (1-80 chars).`);
  }

  const category = typeof item.category === 'string' && item.category.trim() ? item.category.trim().toLowerCase() : 'general';
  const quantity = Number(item.quantity);
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 100) {
    throw new ValidationError(`Quantity for "${name}" must be between 1 and 100.`);
  }

  const daysPerMonth = item.daysPerMonth === undefined ? 30 : Number(item.daysPerMonth);
  if (!Number.isFinite(daysPerMonth) || daysPerMonth < 1 || daysPerMonth > 31) {
    throw new ValidationError(`daysPerMonth for "${name}" must be between 1 and 31.`);
  }

  // Cycling appliances (e.g., refrigerator) may provide manufacturer annualKwh instead of constant watts * hours.
  if (item.annualKwh !== undefined && item.annualKwh !== null && item.annualKwh !== '') {
    const annualKwh = Number(item.annualKwh);
    if (!Number.isFinite(annualKwh) || annualKwh < 0 || annualKwh > 50000) {
      throw new ValidationError(`annualKwh for "${name}" must be between 0 and 50000.`);
    }
    const monthlyWh = Math.round((annualKwh * 1000 * quantity) / 12);
    const dailyWh = Math.round(monthlyWh / daysPerMonth);
    return {
      name,
      category,
      quantity,
      watts: null,
      hoursPerDay: null,
      daysPerMonth,
      annualKwh,
      calculationMode: 'ANNUAL_LABEL_KWH',
      dailyWh,
      monthlyWh,
    };
  }

  const watts = Number(item.watts);
  if (!Number.isFinite(watts) || watts <= 0 || watts > 25000) {
    throw new ValidationError(`Wattage for "${name}" must be between 1 and 25000 W.`);
  }

  const hoursPerDay = Number(item.hoursPerDay);
  if (!Number.isFinite(hoursPerDay) || hoursPerDay < 0 || hoursPerDay > 24) {
    throw new ValidationError(`hoursPerDay for "${name}" must be between 0 and 24.`);
  }

  // Integer watt-hours: watts * quantity * hoursPerDay (rounded to nearest Wh)
  const dailyWh = Math.round(watts * quantity * hoursPerDay);
  const monthlyWh = Math.round(dailyWh * daysPerMonth);

  return {
    name,
    category,
    quantity,
    watts,
    hoursPerDay,
    daysPerMonth,
    annualKwh: null,
    calculationMode: 'CONSTANT_POWER',
    dailyWh,
    monthlyWh,
  };
}

/**
 * Generates deterministic, quantified energy-saving recommendations based on actual inputs.
 * Never invents guaranteed savings or unverified PKR amounts.
 * @param {Array<object>} calculatedItems
 * @returns {Array<object>}
 */
function buildRecommendations(calculatedItems) {
  const recommendations = [];

  for (const item of calculatedItems) {
    if (item.calculationMode !== 'CONSTANT_POWER' || item.monthlyWh <= 0) {
      continue;
    }

    // 1. Conventional ceiling fan (>= 60W) -> 35W BLDC fan comparison
    const lowerName = item.name.toLowerCase();
    if ((item.category === 'ventilation' || lowerName.includes('fan')) && item.watts >= 60) {
      const targetWatts = 35;
      const savedWatts = item.watts - targetWatts;
      const savedMonthlyWh = Math.round(savedWatts * item.quantity * item.hoursPerDay * item.daysPerMonth);
      if (savedMonthlyWh > 0) {
        recommendations.push({
          applianceName: item.name,
          actionType: 'EQUIPMENT_EFFICIENCY',
          title: `Replace ${item.watts}W fan with a 35W BLDC fan`,
          estimatedMonthlyKwhSaved: whToKwh(savedMonthlyWh),
          estimatedAnnualKwhSaved: whToKwh(savedMonthlyWh * 12),
          assumptions: `Assumes ${item.quantity}x unit(s) running ${item.hoursPerDay}h/day for ${item.daysPerMonth} days/month.`,
          confidence: 'MEDIUM',
        });
      }
    }

    // 2. High-load cooling (AC / > 500W cooling) -> reduce 1 hour/day
    if (item.category === 'cooling' && item.watts >= 500 && item.hoursPerDay >= 2) {
      const savedMonthlyWh = Math.round(item.watts * item.quantity * 1 * item.daysPerMonth);
      recommendations.push({
        applianceName: item.name,
        actionType: 'BEHAVIOURAL_USAGE',
        title: `Reduce "${item.name}" runtime by 1 hour/day`,
        estimatedMonthlyKwhSaved: whToKwh(savedMonthlyWh),
        estimatedAnnualKwhSaved: whToKwh(savedMonthlyWh * 12),
        assumptions: `Assumes constant ${item.watts}W draw; inverter ACs vary with room temperature and thermostat setting.`,
        confidence: 'LOW',
      });
    }

    // 3. High-wattage intermittent appliances (iron, microwave, water pump) -> 15 min/day reduction if >= 1h/day
    if (item.watts >= 750 && item.hoursPerDay >= 1 && item.category !== 'cooling') {
      const savedMonthlyWh = Math.round(item.watts * item.quantity * 0.25 * item.daysPerMonth);
      if (savedMonthlyWh > 0) {
        recommendations.push({
          applianceName: item.name,
          actionType: 'BEHAVIOURAL_USAGE',
          title: `Trim "${item.name}" usage by 15 minutes/day`,
          estimatedMonthlyKwhSaved: whToKwh(savedMonthlyWh),
          estimatedAnnualKwhSaved: whToKwh(savedMonthlyWh * 12),
          assumptions: `Based on ${item.watts}W rated input over ${item.daysPerMonth} days/month.`,
          confidence: 'LOW',
        });
      }
    }
  }

  return recommendations.sort((a, b) => b.estimatedMonthlyKwhSaved - a.estimatedMonthlyKwhSaved);
}

/**
 * Computes slab-based PKR energy charge only when an approved, non-sample tariff is supplied.
 * Uses integer paisa math.
 * @param {number} totalMonthlyWh
 * @param {object|null} verifiedTariff
 * @returns {{ available: boolean, estimatedEnergyChargePkr: string|null, reason: string }}
 */
function calculateVerifiedTariffCost(totalMonthlyWh, verifiedTariff) {
  if (!verifiedTariff) {
    return {
      available: false,
      estimatedEnergyChargePkr: null,
      reason: 'No verified production tariff is loaded yet. Showing kWh unit estimates only.',
    };
  }
  if (verifiedTariff.isSample === true || verifiedTariff.reviewStatus !== 'APPROVED') {
    return {
      available: false,
      estimatedEnergyChargePkr: null,
      reason: 'Synthetic or unapproved tariffs cannot be used for real bill estimates.',
    };
  }

  const totalUnitsKwh = whToKwh(totalMonthlyWh);
  const slabs = Array.isArray(verifiedTariff.slabs) ? verifiedTariff.slabs : [];
  if (slabs.length === 0) {
    return {
      available: false,
      estimatedEnergyChargePkr: null,
      reason: 'Approved tariff contains no slabs.',
    };
  }

  let remainingKwh = totalUnitsKwh;
  let totalPaisa = 0;
  let previousUpper = 0;

  for (const slab of slabs) {
    if (remainingKwh <= 0) break;
    const maxUnits = slab.maxUnits === null || slab.maxUnits === undefined ? Infinity : Number(slab.maxUnits);
    const slabSpan = maxUnits === Infinity ? Infinity : Math.max(0, maxUnits - previousUpper);
    const unitsInSlab = Math.min(remainingKwh, slabSpan);
    const ratePaisa = pkrToPaisa(slab.ratePkrPerKwh);
    totalPaisa += Math.round(unitsInSlab * ratePaisa);
    remainingKwh -= unitsInSlab;
    previousUpper = maxUnits;
  }

  return {
    available: true,
    estimatedEnergyChargePkr: formatPaisaAsPkr(totalPaisa),
    reason: `Calculated using approved tariff (${verifiedTariff.notificationRef || 'verified'}). Excludes unreviewed adjustments/taxes unless specified.`,
  };
}

/**
 * Deterministic Energy Simulator entry point.
 * @param {Array<object>} rawAppliances
 * @param {{ verifiedTariff?: object|null }} [options]
 */
export function simulateHouseholdEnergy(rawAppliances, options = {}) {
  if (!Array.isArray(rawAppliances)) {
    throw new ValidationError('appliances must be an array.');
  }
  if (rawAppliances.length > 100) {
    throw new ValidationError('Cannot simulate more than 100 appliances at once.');
  }

  const validated = rawAppliances.map((item, idx) => validateApplianceItem(item, idx));
  const totalDailyWh = validated.reduce((sum, item) => sum + item.dailyWh, 0);
  const totalMonthlyWh = validated.reduce((sum, item) => sum + item.monthlyWh, 0);

  // Rank appliances highest monthly consumption first.
  const ranked = [...validated]
    .sort((a, b) => b.monthlyWh - a.monthlyWh)
    .map((item, idx) => {
      const sharePercent = totalMonthlyWh > 0 ? Math.round((item.monthlyWh * 1000) / totalMonthlyWh) / 10 : 0;
      return {
        rank: idx + 1,
        ...item,
        dailyKwh: whToKwh(item.dailyWh),
        monthlyKwh: whToKwh(item.monthlyWh),
        sharePercent,
      };
    });

  const tariffCost = calculateVerifiedTariffCost(totalMonthlyWh, options.verifiedTariff || null);
  const recommendations = buildRecommendations(ranked);

  return {
    estimateKind: 'ESTIMATE_NOT_ACTUAL_METER_READING',
    disclaimer: 'This is a mathematical estimate based on your entered wattage and usage hours—not an actual utility meter reading or official bill.',
    totalDailyKwh: whToKwh(totalDailyWh),
    totalMonthlyKwh: whToKwh(totalMonthlyWh),
    applianceCount: ranked.length,
    appliances: ranked,
    recommendations,
    costEstimate: tariffCost,
  };
}
