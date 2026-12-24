import fs from 'node:fs';
import path from 'node:path';
import { parseSimpleCsv } from '../../src/utils/fixtures.js';
import { sendJson } from '../../src/utils/httpHelpers.js';

export function createSimulatorAppliancesHandler(deps = {}) {
  return async function handler(req, res) {
    if (req.method !== 'GET') {
      sendJson(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' });
      return;
    }

    const projectRoot = deps.projectRoot || process.cwd();
    const csvPath = path.join(projectRoot, 'fixtures', 'sample', 'appliances.sample.csv');
    const rows = parseSimpleCsv(fs.readFileSync(csvPath, 'utf8'));

    const appliances = rows.map((row) => ({
      id: row.id,
      name: row.appliance,
      category: row.category,
      illustrativeWatts: Number(row.illustrativeWatts),
      minWatts: Number(row.minWatts),
      maxWatts: Number(row.maxWatts),
      sourceType: row.sourceType,
      notes: row.notes,
      isSample: row.isSample.toLowerCase() === 'true',
    }));

    sendJson(res, 200, {
      ok: true,
      note: 'Generic illustrative wattages for convenience. Use your appliance nameplate or NEECA label where available.',
      appliances,
    });
  };
}

export default createSimulatorAppliancesHandler();
