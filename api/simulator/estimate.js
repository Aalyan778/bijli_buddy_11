import { simulateHouseholdEnergy } from '../../src/calculations/energySimulator.js';
import { ValidationError } from '../../src/db/householdRepository.js';
import { readJsonBody, sendJson } from '../../src/utils/httpHelpers.js';

export function createSimulatorEstimateHandler() {
  return async function handler(req, res) {
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' });
      return;
    }

    try {
      const body = await readJsonBody(req);
      // Production never accepts client-supplied or synthetic tariffs for real cost estimates.
      const result = simulateHouseholdEnergy(body.appliances, { verifiedTariff: null });
      sendJson(res, 200, { ok: true, ...result });
    } catch (err) {
      if (err instanceof ValidationError) {
        sendJson(res, err.statusCode, { ok: false, error: err.errorCode, message: err.message });
        return;
      }
      sendJson(res, 500, { ok: false, error: 'INTERNAL_ERROR', message: 'An unexpected server error occurred.' });
    }
  };
}

export default createSimulatorEstimateHandler();
