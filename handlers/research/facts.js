import { loadVerifiedResearchFacts } from '../../src/utils/fixtures.js';
import { sendJson } from '../../src/utils/httpHelpers.js';

export function createResearchFactsHandler(deps = {}) {
  return async function handler(req, res) {
    if (req.method !== 'GET') {
      sendJson(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' });
      return;
    }

    const projectRoot = deps.projectRoot || process.cwd();
    const facts = loadVerifiedResearchFacts(projectRoot);

    sendJson(res, 200, {
      ok: true,
      isSample: false,
      ...facts,
    });
  };
}

export default createResearchFactsHandler();
