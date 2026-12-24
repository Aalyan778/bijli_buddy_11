import { initConfig } from '../../src/config/env.js';
import { ADMIN_ROLES, APPROVER_ROLES, requireAdminRole } from '../../src/auth/adminAuth.js';
import { createDatabaseClient } from '../../src/db/firestoreClient.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../../src/db/householdRepository.js';
import { createAdminGovernanceRepository } from '../../src/db/adminGovernanceRepository.js';
import { readJsonBody, sendJson } from '../../src/utils/httpHelpers.js';

export function createAdminSourcesHandler(deps = {}) {
  return async function handler(req, res) {
    const projectRoot = deps.projectRoot || process.cwd();
    const config = deps.config || initConfig(projectRoot);
    const db = deps.db !== undefined ? deps.db : createDatabaseClient(config);

    const allowedRoles = req.method === 'PATCH' ? APPROVER_ROLES : ADMIN_ROLES;
    const admin = await requireAdminRole(req, config, db, allowedRoles, { verifyToken: deps.verifyToken });
    if (!admin.ok) {
      sendJson(res, admin.statusCode, { ok: false, error: admin.errorCode, message: admin.message });
      return;
    }

    const repo = createAdminGovernanceRepository(db, config);

    try {
      if (req.method === 'GET') {
        const sources = await repo.listSources({ includeSample: req.query?.includeSample === 'true' });
        sendJson(res, 200, { ok: true, sources });
        return;
      }

      if (req.method === 'POST') {
        const body = await readJsonBody(req);
        const source = await repo.createSourceDraft(admin, body);
        sendJson(res, 201, { ok: true, source });
        return;
      }

      if (req.method === 'PATCH') {
        const body = await readJsonBody(req);
        if (!body.sourceId || typeof body.sourceId !== 'string') {
          throw new ValidationError('sourceId is required.');
        }
        const source = await repo.approveSource(admin, body.sourceId, {
          decision: body.decision === 'REJECT' ? 'REJECT' : 'APPROVE',
          reason: body.reason || '',
        });
        sendJson(res, 200, { ok: true, source });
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

export default createAdminSourcesHandler();
