import { pkrToPaisa, formatPaisaAsPkr } from '../utils/scaledMath.js';
import { ValidationError } from '../db/householdRepository.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;

/**
 * Masks an account, reference, or meter number so full identifiers are never stored or logged.
 * @param {string|null|undefined} rawValue
 * @returns {string|null}
 */
export function maskReferenceNumber(rawValue) {
  if (typeof rawValue !== 'string' || !rawValue.trim()) {
    return null;
  }
  const clean = rawValue.trim();
  if (clean.includes('XXXX')) {
    return clean.slice(0, 24);
  }
  const visiblePrefix = clean.slice(0, 4);
  return `${visiblePrefix}-XXXX-XXXX`;
}

function optionalNonNegativeNumber(val, fieldName) {
  if (val === undefined || val === null || val === '') {
    return null;
  }
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) {
    throw new ValidationError(`${fieldName} must be a non-negative number.`);
  }
  return num;
}

/**
 * Validates and normalizes user-confirmed or manual bill fields.
 * @param {object} input
 * @returns {object}
 */
export function validateBillInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Bill payload must be a JSON object.');
  }

  const billingMonth = typeof input.billingMonth === 'string' && input.billingMonth.trim()
    ? input.billingMonth.trim()
    : null;
  if (billingMonth && !MONTH_RE.test(billingMonth)) {
    throw new ValidationError('billingMonth must be in YYYY-MM format.');
  }

  const issueDate = input.issueDate ? String(input.issueDate).trim() : null;
  const dueDate = input.dueDate ? String(input.dueDate).trim() : null;
  if (issueDate && !DATE_RE.test(issueDate)) {
    throw new ValidationError('issueDate must be in YYYY-MM-DD format.');
  }
  if (dueDate && !DATE_RE.test(dueDate)) {
    throw new ValidationError('dueDate must be in YYYY-MM-DD format.');
  }

  const previousReading = optionalNonNegativeNumber(input.previousReading, 'previousReading');
  const presentReading = optionalNonNegativeNumber(input.presentReading, 'presentReading');
  const unitsBilled = optionalNonNegativeNumber(input.unitsBilled, 'unitsBilled');
  const peakUnits = optionalNonNegativeNumber(input.peakUnits, 'peakUnits');
  const offpeakUnits = optionalNonNegativeNumber(input.offpeakUnits, 'offpeakUnits');
  const sanctionedLoadKw = optionalNonNegativeNumber(input.sanctionedLoadKw, 'sanctionedLoadKw');
  const arrearsPkr = optionalNonNegativeNumber(input.arrearsPkr, 'arrearsPkr') ?? 0;
  const creditsPkr = optionalNonNegativeNumber(input.creditsPkr, 'creditsPkr') ?? 0;
  const totalDuePkr = optionalNonNegativeNumber(input.totalDuePkr, 'totalDuePkr');

  const rawLineItems = Array.isArray(input.lineItems) ? input.lineItems : [];
  if (rawLineItems.length > 50) {
    throw new ValidationError('Too many bill line items (max 50).');
  }

  const lineItems = rawLineItems.map((item, idx) => {
    if (!item || typeof item !== 'object') {
      throw new ValidationError(`Line item at index ${idx} must be an object.`);
    }
    const label = typeof item.label === 'string' && item.label.trim() ? item.label.trim().slice(0, 80) : `Item ${idx + 1}`;
    const code = typeof item.code === 'string' ? item.code.trim().toUpperCase().slice(0, 24) : 'OTHER';
    const amountPkr = Number(item.amountPkr);
    if (!Number.isFinite(amountPkr)) {
      throw new ValidationError(`Line item "${label}" amountPkr must be a valid number.`);
    }
    return {
      code,
      label,
      amountPkr,
      userConfirmed: Boolean(item.userConfirmed ?? true),
    };
  });

  return {
    utilityCode: typeof input.utilityCode === 'string' && input.utilityCode.trim()
      ? input.utilityCode.trim().toUpperCase().slice(0, 20)
      : 'KE',
    maskedReference: maskReferenceNumber(input.maskedReference),
    billingMonth,
    issueDate,
    dueDate,
    tariffCategory: typeof input.tariffCategory === 'string' && input.tariffCategory.trim()
      ? input.tariffCategory.trim().slice(0, 60)
      : null,
    sanctionedLoadKw,
    previousReading,
    presentReading,
    unitsBilled,
    peakUnits,
    offpeakUnits,
    arrearsPkr,
    creditsPkr,
    totalDuePkr,
    lineItems,
    userConfirmed: Boolean(input.userConfirmed),
    sourceType: input.sourceType === 'GEMINI_EXTRACTED_CONFIRMED' ? 'GEMINI_EXTRACTED_CONFIRMED' : 'USER_ENTERED',
  };
}

/**
 * Runs deterministic arithmetic reconciliation on a bill using integer paisa math.
 * Flags mismatches neutrally as needs_review; never claims utility fraud or overbilling.
 * @param {object} bill
 * @returns {object}
 */
export function reconcileBill(bill) {
  const findings = [];

  // 1. Meter reading delta vs. billed units
  if (bill.previousReading !== null && bill.presentReading !== null && bill.unitsBilled !== null) {
    const readingDelta = Math.round((bill.presentReading - bill.previousReading) * 1000) / 1000;
    if (readingDelta < 0) {
      findings.push({
        code: 'NEGATIVE_READING_DELTA',
        severity: 'needs_review',
        message: 'Present reading is lower than previous reading. Please check for meter rollover, reset, or extraction typo.',
      });
    } else if (Math.abs(readingDelta - bill.unitsBilled) > 1) {
      findings.push({
        code: 'READING_UNIT_MISMATCH',
        severity: 'needs_review',
        message: `Meter reading difference (${readingDelta} units) differs from billed units (${bill.unitsBilled}). This may reflect a meter multiplier, estimated billing, or a reading typo.`,
      });
    }
  }

  // 2. Peak + Off-Peak vs. Total billed units (for ToU)
  if (bill.peakUnits !== null && bill.offpeakUnits !== null && bill.unitsBilled !== null) {
    const touSum = Math.round((bill.peakUnits + bill.offpeakUnits) * 1000) / 1000;
    if (Math.abs(touSum - bill.unitsBilled) > 1) {
      findings.push({
        code: 'TOU_UNIT_MISMATCH',
        severity: 'needs_review',
        message: `Peak + off-peak units (${touSum}) differ from total billed units (${bill.unitsBilled}). Please verify both fields.`,
      });
    }
  }

  // 3. Line-item sum + arrears - credits vs. totalDuePkr (integer paisa math)
  // Guard against double-counting if ARREARS or CREDIT is already itemized in lineItems.
  let lineItemsSumPkr = null;
  if (bill.lineItems.length > 0 && bill.totalDuePkr !== null) {
    const itemsPaisa = bill.lineItems.reduce((sum, item) => sum + pkrToPaisa(item.amountPkr), 0);
    const hasArrearsItem = bill.lineItems.some((item) => item.code === 'ARREARS' || item.code === 'PREVIOUS_DUES');
    const hasCreditItem = bill.lineItems.some((item) => item.code === 'CREDIT' || item.code === 'CREDITS');

    const arrearsPaisa = hasArrearsItem ? 0 : pkrToPaisa(bill.arrearsPkr || 0);
    const creditsPaisa = hasCreditItem ? 0 : pkrToPaisa(bill.creditsPkr || 0);
    const expectedTotalPaisa = itemsPaisa + arrearsPaisa - creditsPaisa;
    const billedTotalPaisa = pkrToPaisa(bill.totalDuePkr);
    const diffPaisa = billedTotalPaisa - expectedTotalPaisa;

    lineItemsSumPkr = formatPaisaAsPkr(itemsPaisa);

    // Allow +/- 1.00 PKR (100 paisa) rounding tolerance
    if (Math.abs(diffPaisa) > 100) {
      findings.push({
        code: 'LINE_ITEM_SUM_MISMATCH',
        severity: 'needs_review',
        message: `Sum of entered line items + arrears - credits (PKR ${formatPaisaAsPkr(expectedTotalPaisa)}) differs from total due (PKR ${formatPaisaAsPkr(billedTotalPaisa)}) by PKR ${formatPaisaAsPkr(Math.abs(diffPaisa))}. Please review unparsed charges, late-payment surcharge, or rounding.`,
      });
    }
  }

  return {
    status: findings.length > 0 ? 'NEEDS_REVIEW' : 'RECONCILED',
    lineItemsSumPkr,
    findings,
    disclaimer: 'Reconciliation checks your entered/confirmed numbers only. Anomaly flags indicate items to review, not proof of utility overbilling.',
  };
}

/**
 * Compares current bill against an immediately prior bill using exact integer paisa math.
 * @param {object} currentBill
 * @param {object|null} previousBill
 */
export function compareBills(currentBill, previousBill) {
  if (!previousBill) {
    return null;
  }

  const unitsDelta =
    currentBill.unitsBilled !== null && previousBill.unitsBilled !== null
      ? Math.round((currentBill.unitsBilled - previousBill.unitsBilled) * 1000) / 1000
      : null;

  let amountDeltaPkr = null;
  if (currentBill.totalDuePkr !== null && previousBill.totalDuePkr !== null) {
    const diffPaisa = pkrToPaisa(currentBill.totalDuePkr) - pkrToPaisa(previousBill.totalDuePkr);
    amountDeltaPkr = formatPaisaAsPkr(diffPaisa);
  }

  return {
    previousBillingMonth: previousBill.billingMonth,
    unitsDelta,
    amountDeltaPkr,
  };
}
