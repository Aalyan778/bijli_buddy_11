import { initConfig } from '../../src/config/env.js';
import { authenticateRequest } from '../../src/auth/verifyFirebaseToken.js';
import { createDatabaseClient } from '../../src/db/firestoreClient.js';
import {
  createHouseholdRepository,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../src/db/householdRepository.js';
import { sendJson, readJsonBody } from '../../src/utils/httpHelpers.js';

export function createHouseholdByIdHandler(deps = {}) {
  return async function handler(req, res) {
    const projectRoot = deps.projectRoot || process.cwd();
    const config = deps.config || initConfig(projectRoot);
    const auth = await authenticateRequest(req, config, { verifyToken: deps.verifyToken });

    if (!auth.ok) {
      sendJson(res, auth.statusCode, {
        ok: false,
        error: auth.errorCode,
        message: auth.message,
      });
      return;
    }

    const db = deps.db !== undefined ? deps.db : createDatabaseClient(config);
    if (!db) {
      sendJson(res, 503, {
        ok: false,
        error: 'DB_NOT_CONFIGURED',
        message: 'Cloud Firestore is not configured on this server.',
      });
      return;
    }

    const householdId = req.query?.id;
    if (!householdId || typeof householdId !== 'string') {
      sendJson(res, 400, { ok: false, error: 'VALIDATION_ERROR', message: 'Missing household ID.' });
      return;
    }

    const householdRepo = createHouseholdRepository(db);

    try {
      if (req.method === 'GET') {
        const household = await householdRepo.getHouseholdById(auth.uid, householdId);
        sendJson(res, 200, { ok: true, household });
        return;
      }

      if (req.method === 'PATCH') {
        const body = await readJsonBody(req);
        const household = await householdRepo.updateHousehold(auth.uid, householdId, body);
        sendJson(res, 200, { ok: true, household });
        return;
      }

      if (req.method === 'DELETE') {
        const result = await householdRepo.deleteHousehold(auth.uid, householdId);
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      sendJson(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' });
    } catch (err) {
      if (err instanceof ForbiddenError || err instanceof NotFoundError || err instanceof ValidationError) {
        sendJson(res, err.statusCode, { ok: false, error: err.errorCode, message: err.message });
        return;
      }
      sendJson(res, 500, { ok: false, error: 'INTERNAL_ERROR', message: 'An unexpected server error occurred.' });
    }
  };
}

export default createHouseholdByIdHandler();
