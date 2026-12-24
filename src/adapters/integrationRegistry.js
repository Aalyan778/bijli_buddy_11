import fs from 'node:fs';
import path from 'node:path';
import { parseSimpleCsv } from '../utils/fixtures.js';

/**
 * Reads the integration registry seed and builds honest, typed ProviderResult envelopes.
 * Never fabricates a CONNECTED state when no authorized integration exists.
 * @param {string} projectRoot
 * @param {object} config
 * @returns {Array<object>}
 */
export function getIntegrationStatuses(projectRoot, config) {
  const csvPath = path.join(projectRoot, 'fixtures', 'sample', 'integration_registry.csv');
  const rawCsv = fs.readFileSync(csvPath, 'utf8');
  const rows = parseSimpleCsv(rawCsv);

  return rows.map((row) => {
    const provider = row.provider;
    const service = row.service;
    let status = row.initialStatus;
    let mode = status === 'MANUAL_FALLBACK' ? 'MANUAL_FALLBACK' : 'UNAVAILABLE';
    let message = row.fallback;

    // Reflect server-side Gemini key presence without claiming a live API call succeeded.
    if (provider === 'GEMINI' && service === 'BILL_EXTRACTION' && config.isGeminiConfigured) {
      status = 'ACCESS_NOT_CONFIGURED';
      mode = 'CONFIGURED_READY_FOR_TEST';
      message = 'Server-side Gemini key is present; extraction adapter will be enabled in Phase 6.';
    }

    return {
      provider,
      service,
      status,
      mode,
      data: null,
      sourceType: 'NONE',
      retrievedAt: null,
      validUntil: null,
      message,
      isSample: false,
    };
  });
}
