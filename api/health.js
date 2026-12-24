import { initConfig } from '../src/config/env.js';
import { createDatabaseClient } from '../src/db/firestoreClient.js';
import { sendJson } from '../src/utils/httpHelpers.js';

export function createHealthHandler(deps = {}) {
  return async function handler(req, res) {
    if (req.method !== 'GET') {
      sendJson(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' });
      return;
    }

    const projectRoot = deps.projectRoot || process.cwd();
    const config = deps.config || initConfig(projectRoot);
    const db = deps.db !== undefined ? deps.db : createDatabaseClient(config);

    sendJson(res, 200, {
      ok: true,
      service: 'bijli-buddy',
      hosting: 'vercel',
      environment: config.nodeEnv,
      demoMode: config.demoMode,
      firebaseConfigured: config.isFirebaseConfigured,
      firebaseWebApiKey: config.firebaseWebApiKey || null,
      firestoreConnected: Boolean(db),
      geminiConfigured: config.isGeminiConfigured,
      timestamp: new Date().toISOString(),
    });
  };
}

export default createHealthHandler();
