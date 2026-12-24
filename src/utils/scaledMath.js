/**
 * Deterministic integer and scaled-integer arithmetic helpers.
 * Avoids binary floating-point rounding drift for PKR money and kWh energy.
 *
 * Conventions:
 * - Money: integer paisa (1 PKR = 100 paisa)
 * - Energy: integer watt-hours (1 kWh = 1000 Wh)
 */

/**
 * Converts a PKR number or numeric string to integer paisa.
 * @param {number|string} pkrAmount
 * @returns {number}
 */
export function pkrToPaisa(pkrAmount) {
  const num = Number(pkrAmount);
  if (!Number.isFinite(num)) {
    throw new RangeError('Invalid PKR amount');
  }
  return Math.round(num * 100);
}

/**
 * Formats integer paisa as a PKR string with 2 decimal places for display only.
 * @param {number} paisa
 * @returns {string}
 */
export function formatPaisaAsPkr(paisa) {
  if (!Number.isSafeInteger(paisa)) {
    throw new RangeError('Paisa value must be a safe integer');
  }
  const sign = paisa < 0 ? '-' : '';
  const absPaisa = Math.abs(paisa);
  const whole = Math.floor(absPaisa / 100);
  const remainder = String(absPaisa % 100).padStart(2, '0');
  return `${sign}${whole}.${remainder}`;
}

/**
 * Converts watt-hours (integer Wh) to kWh rounded to 3 decimal places for display.
 * @param {number} wattHours
 * @returns {number}
 */
export function whToKwh(wattHours) {
  if (!Number.isFinite(wattHours) || wattHours < 0) {
    throw new RangeError('Watt-hours must be a non-negative finite number');
  }
  return Math.round(wattHours) / 1000;
}

/**
 * Multiplies two scaled integers and divides by a scale factor using integer rounding.
 * Useful for rate * units or percentage calculations without float drift.
 * @param {number} valueA
 * @param {number} valueB
 * @param {number} divisor
 * @returns {number}
 */
export function scaledMultiplyDivide(valueA, valueB, divisor) {
  if (!Number.isSafeInteger(valueA) || !Number.isSafeInteger(valueB) || !Number.isSafeInteger(divisor) || divisor <= 0) {
    throw new RangeError('Arguments must be safe integers with a positive divisor');
  }
  return Math.round((valueA * valueB) / divisor);
}
