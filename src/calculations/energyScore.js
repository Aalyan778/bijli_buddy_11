import { ValidationError } from '../db/householdRepository.js';

/**
 * Computes an explainable 0-100 Household Energy Score.
 * Compares a household only against its own data completeness, usage trend,
 * verified appliance efficiency, and completed actions.
 * Never implies an official NEPRA or utility rating.
 * @param {object} input
 */
export function calculateHouseholdEnergyScore(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Score payload must be a JSON object.');
  }

  const hasHouseholdProfile = Boolean(input.hasHouseholdProfile);
  const hasPowerSchedule = Boolean(input.hasPowerSchedule);
  const applianceCount = Number(input.applianceCount ?? 0);
  const verifiedEfficientApplianceCount = Number(input.verifiedEfficientApplianceCount ?? 0);
  const confirmedBillCount = Number(input.confirmedBillCount ?? 0);
  const completedActionsCount = Number(input.completedActionsCount ?? 0);
  const totalActionsCount = Number(input.totalActionsCount ?? 0);

  if (!Number.isInteger(applianceCount) || applianceCount < 0 || applianceCount > 500) {
    throw new ValidationError('applianceCount must be a non-negative integer.');
  }
  if (
    !Number.isInteger(verifiedEfficientApplianceCount) ||
    verifiedEfficientApplianceCount < 0 ||
    verifiedEfficientApplianceCount > applianceCount
  ) {
    throw new ValidationError('verifiedEfficientApplianceCount cannot exceed applianceCount.');
  }
  if (!Number.isInteger(confirmedBillCount) || confirmedBillCount < 0 || confirmedBillCount > 500) {
    throw new ValidationError('confirmedBillCount must be a non-negative integer.');
  }
  if (!Number.isInteger(completedActionsCount) || completedActionsCount < 0) {
    throw new ValidationError('completedActionsCount must be a non-negative integer.');
  }
  if (!Number.isInteger(totalActionsCount) || totalActionsCount < completedActionsCount || totalActionsCount > 500) {
    throw new ValidationError('totalActionsCount must be an integer >= completedActionsCount (max 500).');
  }

  const latestBillUnits =
    input.latestBillUnits !== undefined && input.latestBillUnits !== null && input.latestBillUnits !== ''
      ? Number(input.latestBillUnits)
      : null;
  const previousBillUnits =
    input.previousBillUnits !== undefined && input.previousBillUnits !== null && input.previousBillUnits !== ''
      ? Number(input.previousBillUnits)
      : null;

  if (latestBillUnits !== null && (!Number.isFinite(latestBillUnits) || latestBillUnits < 0)) {
    throw new ValidationError('latestBillUnits must be a non-negative number.');
  }
  if (previousBillUnits !== null && (!Number.isFinite(previousBillUnits) || previousBillUnits < 0)) {
    throw new ValidationError('previousBillUnits must be a non-negative number.');
  }

  const missingData = [];

  // 1. Data Completeness (0 - 25 pts)
  let completenessScore = 0;
  if (hasHouseholdProfile) completenessScore += 5;
  else missingData.push('Complete household profile');

  if (hasPowerSchedule) completenessScore += 5;
  else missingData.push('Add a manual or verified power schedule');

  if (applianceCount > 0) completenessScore += 8;
  else missingData.push('Add household appliances in Energy Simulator');

  if (confirmedBillCount > 0) completenessScore += 7;
  else missingData.push('Confirm at least one electricity bill in Bill Detective');

  // 2. Own Consumption Trend (0 - 30 pts)
  // Missing bill history scores 0 so incomplete data never beats real usage data.
  let trendScore = 0;
  let trendReason = 'Not scored yet (enter current and previous month units to score trend).';
  if (latestBillUnits !== null && previousBillUnits !== null && previousBillUnits > 0) {
    const changePct = Math.round(((latestBillUnits - previousBillUnits) * 1000) / previousBillUnits) / 10;
    if (changePct <= -10) {
      trendScore = 30;
      trendReason = `Units decreased by ${Math.abs(changePct)}% vs previous bill.`;
    } else if (changePct < 0) {
      trendScore = 24;
      trendReason = `Units decreased by ${Math.abs(changePct)}% vs previous bill.`;
    } else if (changePct <= 5) {
      trendScore = 18;
      trendReason = `Units stayed within +${changePct}% of previous bill.`;
    } else if (changePct <= 15) {
      trendScore = 10;
      trendReason = `Units increased by ${changePct}% vs previous bill (may reflect seasonal cooling).`;
    } else {
      trendScore = 5;
      trendReason = `Units increased by ${changePct}% vs previous bill.`;
    }
  } else {
    missingData.push('Enter two consecutive billing months for consumption trend');
  }

  // 3. Verified Appliance Efficiency (0 - 25 pts)
  let efficiencyScore = 0;
  let efficiencyReason = 'No appliances entered yet.';
  if (applianceCount > 0) {
    efficiencyScore = Math.round((verifiedEfficientApplianceCount * 25) / applianceCount);
    efficiencyReason = `${verifiedEfficientApplianceCount} of ${applianceCount} appliances have verified/high-efficiency profiles.`;
  }

  // 4. Action Progress (0 - 20 pts)
  let actionScore = 0;
  let actionReason = 'No saving actions tracked yet.';
  if (totalActionsCount > 0) {
    actionScore = Math.round((completedActionsCount * 20) / totalActionsCount);
    actionReason = `${completedActionsCount} of ${totalActionsCount} saving actions completed.`;
  }

  const totalScore = Math.min(100, completenessScore + trendScore + efficiencyScore + actionScore);

  let gradeLabel = 'Getting Started';
  if (totalScore >= 80) gradeLabel = 'Strong Progress';
  else if (totalScore >= 55) gradeLabel = 'Steady Progress';
  else if (totalScore >= 30) gradeLabel = 'Building Baseline';

  return {
    score: totalScore,
    maxScore: 100,
    gradeLabel,
    isOfficialRating: false,
    dimensions: [
      {
        key: 'dataCompleteness',
        label: 'Data Completeness',
        score: completenessScore,
        maxScore: 25,
        reason: `${completenessScore}/25 points based on household, schedule, appliance, and bill inputs.`,
      },
      {
        key: 'consumptionTrend',
        label: 'Own Consumption Trend',
        score: trendScore,
        maxScore: 30,
        reason: trendReason,
      },
      {
        key: 'applianceEfficiency',
        label: 'Appliance Efficiency Evidence',
        score: efficiencyScore,
        maxScore: 25,
        reason: efficiencyReason,
      },
      {
        key: 'actionProgress',
        label: 'Action Progress',
        score: actionScore,
        maxScore: 20,
        reason: actionReason,
      },
    ],
    missingData,
    disclaimer:
      'Self-comparison progress indicator only—not an official NEPRA or utility rating, and never compares raw bills across unrelated households.',
  };
}
