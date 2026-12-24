import { initConfig } from '../../src/config/env.js';
import { ADMIN_ROLES, requireAdminRole } from '../../src/auth/adminAuth.js';
import { createDatabaseClient } from '../../src/db/firestoreClient.js';
import { createAdminGovernanceRepository } from '../../src/db/adminGovernanceRepository.js';
import { sendJson } from '../../src/utils/httpHelpers.js';

export function createAdminAuditLogsHandler(deps = {}) {
  return async function handler(req, res) {
    if (req.method !== 'GET') {
      sendJson(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' });
      return;
    }

    const projectRoot = deps.projectRoot || process.cwd();
    const config = deps.config || initConfig(projectRoot);
    const db = deps.db !== undefined ? deps.db : createDatabaseClient(config);

    const admin = await requireAdminRole(req, config, db, ADMIN_ROLES, { verifyToken: deps.verifyToken });
    if (!admin.ok) {
      sendJson(res, admin.statusCode, { ok: false, error: admin.errorCode, message: admin.message });
      return;
    }

    const repo = createAdminGovernanceRepository(db, config);
    const auditLogs = await repo.listAuditLogs({ limit: 50 });
    sendJson(res, 200, { ok: true, auditLogs });
  };
}

export default createAdminAuditLogsHandler();
