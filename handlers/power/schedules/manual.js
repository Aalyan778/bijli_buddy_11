import crypto from 'node:crypto';
import { initConfig } from '../../../src/config/env.js';
import { authenticateRequest, extractBearerToken } from '../../../src/auth/verifyFirebaseToken.js';
import { createDatabaseClient } from '../../../src/db/firestoreClient.js';
import { ValidationError } from '../../../src/db/householdRepository.js';
import { createScheduleRepository } from '../../../src/db/scheduleRepository.js';
import { evaluateScheduleFreshness, validateScheduleInput } from '../../../src/services/powerPlanner.js';
import { readJsonBody, sendJson } from '../../../src/utils/httpHelpers.js';

export function createManualScheduleHandler(deps = {}) {
  return async function handler(req, res) {
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' });
      return;
    }

    const projectRoot = deps.projectRoot || process.cwd();
    const config = deps.config || initConfig(projectRoot);
    const db = deps.db !== undefined ? deps.db : createDatabaseClient(config);

    try {
      const body = await readJsonBody(req);

      if (extractBearerToken(req.headers.authorization)) {
        const auth = await authenticateRequest(req, config, { verifyToken: deps.verifyToken });
        if (!auth.ok) {
          sendJson(res, auth.statusCode, { ok: false, error: auth.errorCode, message: auth.message });
          return;
        }
        if (!db) {
          sendJson(res, 503, {
            ok: false,
            error: 'DB_NOT_CONFIGURED',
            message: 'Cloud Firestore is not configured on this server.',
          });
          return;
        }
        const scheduleRepo = createScheduleRepository(db);
        const created = await scheduleRepo.createManualSchedule(auth.uid, body);
        sendJson(res, 201, {
          ok: true,
          persisted: true,
          schedule: evaluateScheduleFreshness(created, deps.nowDate),
        });
        return;
      }

      // Guest / local fallback: validate and return a USER_ENTERED record without Firestore persistence.
      const clean = validateScheduleInput(body);
      const now = (deps.nowDate || new Date()).toISOString();
      const guestSchedule = evaluateScheduleFreshness(
        {
          id: `local-${crypto.randomUUID()}`,
          ...clean,
          sourceType: 'USER_ENTERED',
          verificationStatus: 'USER_ENTERED',
          confidence: 'UNVERIFIED_PERSONAL',
          sourceLabel: 'Added by you — not verified by utility',
          verifiedAt: now,
          isSample: false,
        },
        deps.nowDate
      );

      sendJson(res, 201, { ok: true, persisted: false, schedule: guestSchedule });
    } catch (err) {
      if (err instanceof ValidationError) {
        sendJson(res, err.statusCode, { ok: false, error: err.errorCode, message: err.message });
        return;
      }
      sendJson(res, 500, { ok: false, error: 'INTERNAL_ERROR', message: 'An unexpected server error occurred.' });
    }
  };
}

export default createManualScheduleHandler();
