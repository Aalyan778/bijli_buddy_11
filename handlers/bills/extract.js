import { initConfig } from '../../src/config/env.js';
import { authenticateRequest } from '../../src/auth/verifyFirebaseToken.js';
import { createDatabaseClient } from '../../src/db/firestoreClient.js';
import { ValidationError } from '../../src/db/householdRepository.js';
import {
  createGeminiBillReader,
  validateBillFileUpload,
} from '../../src/adapters/geminiBillReader.js';
import {
  createFirestoreRateLimiter,
  createRateLimiter,
} from '../../src/utils/rateLimiter.js';
import { readJsonBody, sendJson } from '../../src/utils/httpHelpers.js';

const MAX_EXTRACT_JSON_BYTES = 6 * 1024 * 1024; // ~4 MB binary in base64
const fallbackLocalLimiter = createRateLimiter({ maxRequests: 10, windowMs: 15 * 60 * 1000 });

export function createBillsExtractHandler(deps = {}) {
  return async function handler(req, res) {
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' });
      return;
    }

    const projectRoot = deps.projectRoot || process.cwd();
    const config = deps.config || initConfig(projectRoot);

    // Require Firebase Authentication before any file parsing or Gemini API call.
    const auth = await authenticateRequest(req, config, { verifyToken: deps.verifyToken });
    if (!auth.ok) {
      sendJson(res, auth.statusCode, { ok: false, error: auth.errorCode, message: auth.message });
      return;
    }

    const db = deps.db !== undefined ? deps.db : createDatabaseClient(config);
    const rateLimiter =
      deps.rateLimiter ||
      (db
        ? createFirestoreRateLimiter({ db, maxRequests: 10, windowMs: 15 * 60 * 1000 })
        : fallbackLocalLimiter);

    const rate = await rateLimiter.check(`bill_extract_${auth.uid}`);
    if (!rate.allowed) {
      sendJson(res, 429, {
        ok: false,
        error: 'RATE_LIMITED',
        retryAfterSec: rate.retryAfterSec,
        message: 'Too many bill extraction requests. Please wait or enter your bill fields manually.',
      });
      return;
    }

    try {
      const body = await readJsonBody(req, MAX_EXTRACT_JSON_BYTES);
      const validatedFile = validateBillFileUpload(body);

      if (!config.isGeminiConfigured && !deps.geminiReader) {
        sendJson(res, 503, {
          ok: false,
          status: 'ACCESS_NOT_CONFIGURED',
          fallback: 'MANUAL_ENTRY',
          message: 'Gemini API key is not configured on the server. Please enter your bill fields manually.',
        });
        return;
      }

      const reader =
        deps.geminiReader ||
        createGeminiBillReader({
          apiKey: config.getGeminiApiKey(),
          fetchFn: deps.fetchFn,
        });

      const extraction = await reader.extractBill({
        mimeType: validatedFile.mimeType,
        base64Data: validatedFile.base64Data,
      });

      sendJson(res, 200, {
        ok: true,
        status: 'NEEDS_USER_CONFIRMATION',
        fileProcessedInMemory: true,
        fileRetained: false,
        ...extraction,
      });
    } catch (err) {
      if (err instanceof ValidationError) {
        sendJson(res, err.statusCode, { ok: false, error: err.errorCode, message: err.message });
        return;
      }
      sendJson(res, 502, {
        ok: false,
        status: 'UPSTREAM_UNAVAILABLE',
        fallback: 'MANUAL_ENTRY',
        message: 'Gemini bill extraction failed. Please enter or edit your bill fields manually.',
      });
    }
  };
}

export default createBillsExtractHandler();
