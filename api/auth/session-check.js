import { initConfig } from '../../src/config/env.js';
import { authenticateRequest } from '../../src/auth/verifyFirebaseToken.js';
import { sendJson } from '../../src/utils/httpHelpers.js';

export function createSessionCheckHandler(deps = {}) {
  return async function handler(req, res) {
    if (req.method !== 'GET') {
      sendJson(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' });
      return;
    }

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

    sendJson(res, 200, { ok: true, uid: auth.uid, email: auth.email });
  };
}

export default createSessionCheckHandler();
