import crypto from 'node:crypto';
import { initConfig } from '../../src/config/env.js';
import { authenticateRequest, extractBearerToken } from '../../src/auth/verifyFirebaseToken.js';
import { createDatabaseClient } from '../../src/db/firestoreClient.js';
import { ForbiddenError, ValidationError } from '../../src/db/householdRepository.js';
import { createBillRepository } from '../../src/db/billRepository.js';
import { reconcileBill, validateBillInput } from '../../src/calculations/billReconciler.js';
import { readJsonBody, sendJson } from '../../src/utils/httpHelpers.js';

export function createBillsIndexHandler(deps = {}) {
  return async function handler(req, res) {
    const projectRoot = deps.projectRoot || process.cwd();
    const config = deps.config || initConfig(projectRoot);
    const db = deps.db !== undefined ? deps.db : createDatabaseClient(config);

    try {
      if (req.method === 'GET') {
        const auth = await authenticateRequest(req, config, { verifyToken: deps.verifyToken });
        if (!auth.ok) {
          sendJson(res, auth.statusCode, { ok: false, error: auth.errorCode, message: auth.message });
          return;
        }
        if (!db) {
          sendJson(res, 503, { ok: false, error: 'DB_NOT_CONFIGURED', message: 'Cloud Firestore is not configured.' });
          return;
        }
        const billRepo = createBillRepository(db);
        const bills = await billRepo.listBillsForUser(auth.uid);
        sendJson(res, 200, { ok: true, bills });
        return;
      }

      if (req.method === 'POST') {
        const body = await readJsonBody(req);

        if (extractBearerToken(req.headers.authorization)) {
          const auth = await authenticateRequest(req, config, { verifyToken: deps.verifyToken });
          if (!auth.ok) {
            sendJson(res, auth.statusCode, { ok: false, error: auth.errorCode, message: auth.message });
            return;
          }
          if (!db) {
            sendJson(res, 503, { ok: false, error: 'DB_NOT_CONFIGURED', message: 'Cloud Firestore is not configured.' });
            return;
          }
          const billRepo = createBillRepository(db);
          const bill = await billRepo.saveConfirmedBill(auth.uid, body);
          sendJson(res, 201, { ok: true, persisted: true, bill });
          return;
        }

        // Guest preview: still enforces userConfirmed=true and runs deterministic reconciliation in memory.
        const clean = validateBillInput(body);
        if (!clean.userConfirmed) {
          throw new ValidationError('Extracted or entered bill fields must be confirmed by the user before saving.');
        }
        const reconciliation = reconcileBill(clean);
        sendJson(res, 201, {
          ok: true,
          persisted: false,
          bill: {
            id: `local-${crypto.randomUUID()}`,
            ...clean,
            reconciliation,
            isSample: false,
            createdAt: new Date().toISOString(),
          },
        });
        return;
      }

      sendJson(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' });
    } catch (err) {
      if (err instanceof ForbiddenError || err instanceof ValidationError) {
        sendJson(res, err.statusCode, { ok: false, error: err.errorCode, message: err.message });
        return;
      }
      sendJson(res, 500, { ok: false, error: 'INTERNAL_ERROR', message: 'An unexpected server error occurred.' });
    }
  };
}

export default createBillsIndexHandler();
