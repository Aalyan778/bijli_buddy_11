import { initConfig } from '../../src/config/env.js';
import { getIntegrationStatuses } from '../../src/adapters/integrationRegistry.js';
import { sendJson } from '../../src/utils/httpHelpers.js';

export function createIntegrationsStatusHandler(deps = {}) {
  return async function handler(req, res) {
    if (req.method !== 'GET') {
      sendJson(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' });
      return;
    }

    const projectRoot = deps.projectRoot || process.cwd();
    const config = deps.config || initConfig(projectRoot);
    const integrations = getIntegrationStatuses(projectRoot, config);

    sendJson(res, 200, {
      ok: true,
      timezone: 'Asia/Karachi',
      integrations,
    });
  };
}

export default createIntegrationsStatusHandler();
