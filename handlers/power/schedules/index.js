import { initConfig } from '../../../src/config/env.js';
import { authenticateRequest, extractBearerToken } from '../../../src/auth/verifyFirebaseToken.js';
import { createDatabaseClient } from '../../../src/db/firestoreClient.js';
import { createScheduleRepository } from '../../../src/db/scheduleRepository.js';
import {
  buildPowerPlannerPayload,
  loadSamplePowerFixtures,
} from '../../../src/services/powerPlanner.js';
import { sendJson } from '../../../src/utils/httpHelpers.js';

export function createPowerSchedulesHandler(deps = {}) {
  return async function handler(req, res) {
    if (req.method !== 'GET') {
      sendJson(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' });
      return;
    }

    const projectRoot = deps.projectRoot || process.cwd();
    const config = deps.config || initConfig(projectRoot);
    const db = deps.db !== undefined ? deps.db : createDatabaseClient(config);

    let userSchedules = [];
    if (extractBearerToken(req.headers.authorization)) {
      const auth = await authenticateRequest(req, config, { verifyToken: deps.verifyToken });
      if (!auth.ok) {
        sendJson(res, auth.statusCode, { ok: false, error: auth.errorCode, message: auth.message });
        return;
      }
      if (db) {
        const scheduleRepo = createScheduleRepository(db);
        userSchedules = await scheduleRepo.listSchedulesForUser(auth.uid);
      }
    }

    const { sampleSchedules, sampleOutages } = loadSamplePowerFixtures(projectRoot, config);
    const payload = buildPowerPlannerPayload({
      userSchedules,
      sampleSchedules,
      sampleOutages,
      nowDate: deps.nowDate,
    });

    sendJson(res, 200, { ok: true, ...payload });
  };
}

export default createPowerSchedulesHandler();
