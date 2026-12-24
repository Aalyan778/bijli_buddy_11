import fs from 'node:fs';
import path from 'node:path';
import { ValidationError } from '../db/householdRepository.js';

export const ALLOWED_SCHEDULE_TYPES = ['SCHEDULED_LOAD_SHEDDING', 'PLANNED_MAINTENANCE'];
export const ALLOWED_WEEKDAYS = [
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
  'SUNDAY',
];

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Converts HH:MM to minutes since 00:00.
 * @param {string} hhmm
 * @returns {number}
 */
function timeToMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/**
 * Adds days to a YYYY-MM-DD calendar date using UTC arithmetic.
 * @param {string} dateStr
 * @param {number} days
 * @returns {string}
 */
function addDaysToDateString(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/**
 * Returns the current YYYY-MM-DD calendar date in Asia/Karachi (PKT).
 * @param {Date} [nowDate]
 * @returns {string}
 */
export function getKarachiDateString(nowDate = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(nowDate);
}

/**
 * Validates and normalizes a manual schedule entry.
 * @param {object} input
 * @returns {object}
 */
export function validateScheduleInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Schedule payload must be a JSON object.');
  }

  const utilityCode = typeof input.utilityCode === 'string' && input.utilityCode.trim()
    ? input.utilityCode.trim().toUpperCase().slice(0, 20)
    : 'KE';

  const feederName = typeof input.feederName === 'string' ? input.feederName.trim().slice(0, 100) : '';
  const areaName = typeof input.areaName === 'string' ? input.areaName.trim().slice(0, 100) : '';

  if (!feederName && !areaName) {
    throw new ValidationError('Please provide at least a feederName or areaName.');
  }

  if (!ALLOWED_SCHEDULE_TYPES.includes(input.scheduleType)) {
    throw new ValidationError('scheduleType must be SCHEDULED_LOAD_SHEDDING or PLANNED_MAINTENANCE.');
  }

  const weekday = input.weekday ? String(input.weekday).trim().toUpperCase() : null;
  const eventDate = input.eventDate ? String(input.eventDate).trim() : null;

  if (!weekday && !eventDate) {
    throw new ValidationError('Provide either a recurring weekday or a specific eventDate (YYYY-MM-DD).');
  }
  if (weekday && !ALLOWED_WEEKDAYS.includes(weekday)) {
    throw new ValidationError('weekday must be MONDAY through SUNDAY.');
  }
  if (eventDate && !DATE_RE.test(eventDate)) {
    throw new ValidationError('eventDate must be in YYYY-MM-DD format.');
  }

  const startTime = typeof input.startTime === 'string' ? input.startTime.trim() : '';
  const endTime = typeof input.endTime === 'string' ? input.endTime.trim() : '';
  if (!TIME_RE.test(startTime) || !TIME_RE.test(endTime)) {
    throw new ValidationError('startTime and endTime must be in HH:MM (24-hour) format.');
  }
  if (startTime === endTime) {
    throw new ValidationError('Schedule duration cannot be zero (startTime and endTime must differ).');
  }

  const startMin = timeToMinutes(startTime);
  const endMin = timeToMinutes(endTime);
  const crossesMidnight = endMin < startMin;
  const durationMinutes = crossesMidnight ? 1440 - startMin + endMin : endMin - startMin;
  const endDate = eventDate ? addDaysToDateString(eventDate, crossesMidnight ? 1 : 0) : null;

  const validFrom = input.validFrom ? String(input.validFrom).trim() : null;
  const validTo = input.validTo ? String(input.validTo).trim() : null;
  if (validFrom && !DATE_RE.test(validFrom)) {
    throw new ValidationError('validFrom must be in YYYY-MM-DD format.');
  }
  if (validTo && !DATE_RE.test(validTo)) {
    throw new ValidationError('validTo must be in YYYY-MM-DD format.');
  }
  if (validFrom && validTo && validTo < validFrom) {
    throw new ValidationError('validTo cannot be earlier than validFrom.');
  }

  return {
    utilityCode,
    feederName,
    areaName,
    scheduleType: input.scheduleType,
    weekday,
    eventDate,
    endDate,
    startTime,
    endTime,
    crossesMidnight,
    durationMinutes,
    timezone: 'Asia/Karachi',
    validFrom,
    validTo,
  };
}

/**
 * Evaluates schedule freshness against the current Asia/Karachi calendar date.
 * @param {object} schedule
 * @param {Date} [nowDate]
 * @returns {object}
 */
export function evaluateScheduleFreshness(schedule, nowDate = new Date()) {
  const todayPkt = getKarachiDateString(nowDate);
  const validTo = schedule.validTo || null;
  const isStale = Boolean(validTo && validTo < todayPkt);

  return {
    ...schedule,
    isStale,
    freshness: isStale ? 'STALE_DATA' : 'CURRENT',
    checkedAt: nowDate.toISOString(),
    checkedDatePkt: todayPkt,
  };
}

/**
 * Loads synthetic sample schedules and outages ONLY when non-production demoMode is enabled.
 * @param {string} projectRoot
 * @param {object} config
 * @returns {{ sampleSchedules: Array<object>, sampleOutages: Array<object> }}
 */
export function loadSamplePowerFixtures(projectRoot, config) {
  if (config.nodeEnv === 'production' || !config.demoMode) {
    return { sampleSchedules: [], sampleOutages: [] };
  }

  const schedPath = path.join(projectRoot, 'fixtures', 'sample', 'schedules.sample.json');
  const outagePath = path.join(projectRoot, 'fixtures', 'sample', 'outages.sample.json');

  const rawSchedules = JSON.parse(fs.readFileSync(schedPath, 'utf8'));
  const rawOutages = JSON.parse(fs.readFileSync(outagePath, 'utf8'));

  const sampleSchedules = rawSchedules.map((s) => ({
    id: s.id,
    utilityCode: 'KE',
    feederName: s.feeder_id,
    areaName: 'Demo Area',
    scheduleType: s.schedule_type,
    weekday: s.weekday,
    eventDate: null,
    startTime: s.start_time,
    endTime: s.end_time,
    timezone: s.timezone || 'Asia/Karachi',
    validFrom: s.valid_from,
    validTo: s.valid_to,
    sourceType: 'SAMPLE_SYNTHETIC',
    verificationStatus: 'SAMPLE',
    confidence: 'SAMPLE_ONLY',
    sourceLabel: s.display_label || 'SAMPLE SCHEDULE — NOT OFFICIAL',
    verifiedAt: null,
    isSample: true,
  }));

  const sampleOutages = rawOutages.map((o) => ({
    id: o.id,
    utilityCode: 'KE',
    feederName: o.feeder_name,
    areaName: o.area_name,
    eventType: 'UNPLANNED_OUTAGE',
    reportType: o.report_type,
    startedAt: o.started_at,
    restoredAt: o.restored_at,
    confirmationCount: o.confirmation_count,
    sourceType: 'SAMPLE_SYNTHETIC',
    verificationStatus: 'SAMPLE',
    sourceLabel: o.display_label || 'SYNTHETIC DEMO EVENT',
    isSample: true,
  }));

  return { sampleSchedules, sampleOutages };
}

/**
 * Builds the complete Power Planner response with honest official API status,
 * separated event types, and freshness metadata.
 */
export function buildPowerPlannerPayload({
  userSchedules = [],
  sampleSchedules = [],
  sampleOutages = [],
  nowDate = new Date(),
}) {
  const evaluatedSchedules = [...userSchedules, ...sampleSchedules].map((item) =>
    evaluateScheduleFreshness(item, nowDate)
  );

  return {
    timezone: 'Asia/Karachi',
    providerStatus: {
      provider: 'KELECTRIC',
      service: 'FEEDER_SCHEDULE',
      status: 'API_NOT_AVAILABLE',
      mode: 'MANUAL_FALLBACK',
      officialLookupUrl: 'https://ke.com.pk/load-shed-schedule/',
      officialChannelsUrl: 'https://ke.com.pk/faqs/',
      message: 'Schedule unavailable from live API — check official K-Electric page or enter your feeder schedule manually.',
      isSample: false,
    },
    scheduledLoadShedding: evaluatedSchedules.filter((s) => s.scheduleType === 'SCHEDULED_LOAD_SHEDDING'),
    plannedMaintenance: evaluatedSchedules.filter((s) => s.scheduleType === 'PLANNED_MAINTENANCE'),
    unplannedOutages: sampleOutages,
  };
}
