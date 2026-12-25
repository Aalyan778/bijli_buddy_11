import { initConfig } from '../../../src/config/env.js';
import { authenticateRequest } from '../../../src/auth/verifyFirebaseToken.js';
import { createDatabaseClient } from '../../../src/db/firestoreClient.js';
import { ForbiddenError, NotFoundError } from '../../../src/db/householdRepository.js';
import { createScheduleRepository } from '../../../src/db/scheduleRepository.js';
import { sendJson } from '../../../src/utils/httpHelpers.js';

export function createScheduleByIdHandler(deps = {}) {
  return async function handler(req, res) {
    if (req.method !== 'DELETE') {
      sendJson(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' });
      return;
    }

    const projectRoot = deps.projectRoot || process.cwd();
    const config = deps.config || initConfig(projectRoot);
    const auth = await authenticateRequest(req, config, { verifyToken: deps.verifyToken });

    if (!auth.ok) {
      sendJson(res, auth.statusCode, { ok: false, error: auth.errorCode, message: auth.message });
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

    const scheduleId = req.query?.id;
    if (!scheduleId || typeof scheduleId !== 'string') {
      sendJson(res, 400, { ok: false, error: 'VALIDATION_ERROR', message: 'Missing schedule ID.' });
      return;
    }

    const scheduleRepo = createScheduleRepository(db);
    try {
      const result = await scheduleRepo.deleteManualSchedule(auth.uid, scheduleId);
      sendJson(res, 200, { ok: true, ...result });
    } catch (err) {
      if (err instanceof ForbiddenError || err instanceof NotFoundError) {
        sendJson(res, err.statusCode, { ok: false, error: err.errorCode, message: err.message });
        return;
      }
      sendJson(res, 500, { ok: false, error: 'INTERNAL_ERROR', message: 'An unexpected server error occurred.' });
    }
  };
}

export default createScheduleByIdHandler();
