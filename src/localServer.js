import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { initConfig } from './config/env.js';
import { createDatabaseClient } from './db/firestoreClient.js';
import { SECURITY_HEADERS, sendJson } from './utils/httpHelpers.js';
import { createHealthHandler } from '../handlers/health.js';
import { createIntegrationsStatusHandler } from '../handlers/integrations/status.js';
import { createResearchFactsHandler } from '../handlers/research/facts.js';
import { createSessionCheckHandler } from '../handlers/auth/session-check.js';
import { createHouseholdsIndexHandler } from '../handlers/households/index.js';
import { createHouseholdByIdHandler } from '../handlers/households/[id].js';
import { createSimulatorAppliancesHandler } from '../handlers/simulator/appliances.js';
import { createSimulatorEstimateHandler } from '../handlers/simulator/estimate.js';
import { createPowerSchedulesHandler } from '../handlers/power/schedules/index.js';
import { createManualScheduleHandler } from '../handlers/power/schedules/manual.js';
import { createScheduleByIdHandler } from '../handlers/power/schedules/[id].js';
import { createBillsExtractHandler } from '../handlers/bills/extract.js';
import { createBillsIndexHandler } from '../handlers/bills/index.js';
import { createBillByIdHandler } from '../handlers/bills/[id].js';
import { createBackupEstimateHandler } from '../handlers/backup/estimate.js';
import { createScoreCalculateHandler } from '../handlers/score/calculate.js';
import { createAdminSourcesHandler } from '../handlers/admin/sources.js';
import { createAdminTariffsHandler } from '../handlers/admin/tariffs.js';
import { createAdminAuditLogsHandler } from '../handlers/admin/audit-logs.js';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function serveStaticFile(res, publicDir, requestPathname) {
  const relativePath = requestPathname === '/' ? 'index.html' : requestPathname.replace(/^\/+/, '');
  const resolvedPath = path.resolve(publicDir, relativePath);

  if (resolvedPath !== publicDir && !resolvedPath.startsWith(publicDir + path.sep)) {
    sendJson(res, 403, { error: 'FORBIDDEN', message: 'Invalid path.' });
    return;
  }

  if (!fs.existsSync(resolvedPath) || fs.statSync(resolvedPath).isDirectory()) {
    sendJson(res, 404, { error: 'NOT_FOUND', message: 'Resource not found.' });
    return;
  }

  const ext = path.extname(resolvedPath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const content = fs.readFileSync(resolvedPath);

  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': contentType,
  });
  res.end(content);
}

/**
 * Local development & test server that dispatches /api/* to the Vercel Serverless
 * Functions in api/ and serves static files from public/.
 * @param {{ projectRoot: string, config: object, db?: object|null, verifyToken?: Function }} options
 * @returns {http.Server}
 */
export function createAppServer({ projectRoot, config, db, verifyToken }) {
  const publicDir = path.resolve(projectRoot, 'public');
  const database = db !== undefined ? db : createDatabaseClient(config);
  const deps = { projectRoot, config, db: database, verifyToken };

  const healthHandler = createHealthHandler(deps);
  const integrationsHandler = createIntegrationsStatusHandler(deps);
  const researchFactsHandler = createResearchFactsHandler(deps);
  const sessionCheckHandler = createSessionCheckHandler(deps);
  const householdsIndexHandler = createHouseholdsIndexHandler(deps);
  const householdByIdHandler = createHouseholdByIdHandler(deps);
  const simulatorAppliancesHandler = createSimulatorAppliancesHandler(deps);
  const simulatorEstimateHandler = createSimulatorEstimateHandler(deps);
  const powerSchedulesHandler = createPowerSchedulesHandler(deps);
  const manualScheduleHandler = createManualScheduleHandler(deps);
  const scheduleByIdHandler = createScheduleByIdHandler(deps);
  const billsExtractHandler = createBillsExtractHandler(deps);
  const billsIndexHandler = createBillsIndexHandler(deps);
  const billByIdHandler = createBillByIdHandler(deps);
  const backupEstimateHandler = createBackupEstimateHandler(deps);
  const scoreCalculateHandler = createScoreCalculateHandler(deps);
  const adminSourcesHandler = createAdminSourcesHandler(deps);
  const adminTariffsHandler = createAdminTariffsHandler(deps);
  const adminAuditLogsHandler = createAdminAuditLogsHandler(deps);

  return http.createServer(async (req, res) => {
    try {
      const method = req.method || 'GET';
      const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = decodeURIComponent(parsedUrl.pathname);

      req.query = Object.fromEntries(parsedUrl.searchParams.entries());

      if (pathname.startsWith('/api/')) {
        if (pathname === '/api/health') {
          await healthHandler(req, res);
          return;
        }
        if (pathname === '/api/integrations/status') {
          await integrationsHandler(req, res);
          return;
        }
        if (pathname === '/api/research/facts') {
          await researchFactsHandler(req, res);
          return;
        }
        if (pathname === '/api/auth/session-check') {
          await sessionCheckHandler(req, res);
          return;
        }
        if (pathname === '/api/households') {
          await householdsIndexHandler(req, res);
          return;
        }
        const householdMatch = pathname.match(/^\/api\/households\/([^/]+)$/);
        if (householdMatch) {
          req.query.id = householdMatch[1];
          await householdByIdHandler(req, res);
          return;
        }
        if (pathname === '/api/simulator/appliances') {
          await simulatorAppliancesHandler(req, res);
          return;
        }
        if (pathname === '/api/simulator/estimate') {
          await simulatorEstimateHandler(req, res);
          return;
        }
        if (pathname === '/api/power/schedules') {
          await powerSchedulesHandler(req, res);
          return;
        }
        if (pathname === '/api/power/schedules/manual') {
          await manualScheduleHandler(req, res);
          return;
        }
        const scheduleMatch = pathname.match(/^\/api\/power\/schedules\/([^/]+)$/);
        if (scheduleMatch) {
          req.query.id = scheduleMatch[1];
          await scheduleByIdHandler(req, res);
          return;
        }
        if (pathname === '/api/bills/extract') {
          await billsExtractHandler(req, res);
          return;
        }
        if (pathname === '/api/bills') {
          await billsIndexHandler(req, res);
          return;
        }
        const billMatch = pathname.match(/^\/api\/bills\/([^/]+)$/);
        if (billMatch) {
          req.query.id = billMatch[1];
          await billByIdHandler(req, res);
          return;
        }
        if (pathname === '/api/backup/estimate') {
          await backupEstimateHandler(req, res);
          return;
        }
        if (pathname === '/api/score/calculate') {
          await scoreCalculateHandler(req, res);
          return;
        }
        if (pathname === '/api/admin/sources') {
          await adminSourcesHandler(req, res);
          return;
        }
        if (pathname === '/api/admin/tariffs') {
          await adminTariffsHandler(req, res);
          return;
        }
        if (pathname === '/api/admin/audit-logs') {
          await adminAuditLogsHandler(req, res);
          return;
        }

        sendJson(res, 404, { error: 'NOT_FOUND', message: 'API route not found.' });
        return;
      }

      if (method !== 'GET' && method !== 'HEAD') {
        sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' });
        return;
      }

      serveStaticFile(res, publicDir, pathname);
    } catch {
      sendJson(res, 500, {
        ok: false,
        error: 'INTERNAL_ERROR',
        message: 'An unexpected server error occurred.',
      });
    }
  });
}

const currentFilePath = fileURLToPath(import.meta.url);
const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  const projectRoot = path.resolve(path.dirname(currentFilePath), '..');
  const config = initConfig(projectRoot);
  const server = createAppServer({ projectRoot, config });
  server.listen(config.port, () => {
    console.log(`Bijli Buddy local dev server listening on http://localhost:${config.port} (${config.nodeEnv})`);
  });
}
