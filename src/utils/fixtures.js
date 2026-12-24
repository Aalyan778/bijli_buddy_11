import fs from 'node:fs';
import path from 'node:path';

/**
 * Parses a simple CSV file without quoted multiline fields into camelCase objects.
 * @param {string} csvText
 * @returns {Array<Record<string, string>>}
 */
export function parseSimpleCsv(csvText) {
  const lines = csvText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length < 2) {
    return [];
  }

  const headers = lines[0].split(',').map((h) => toCamelCase(h.trim()));
  const rows = [];

  for (let i = 1; i < lines.length; i += 1) {
    const values = lines[i].split(',').map((v) => v.trim());
    const row = {};
    for (let j = 0; j < headers.length; j += 1) {
      row[headers[j]] = values[j] ?? '';
    }
    rows.push(row);
  }

  return rows;
}

/**
 * Converts snake_case or kebab-case header names to camelCase.
 * @param {string} input
 * @returns {string}
 */
export function toCamelCase(input) {
  return input.replace(/[-_]+([a-zA-Z0-9])/g, (_, char) => char.toUpperCase());
}

/**
 * Recursively normalizes snake_case object keys to camelCase.
 * Keeps raw fixture files intact while enforcing camelCase in JS/Firestore.
 * @param {unknown} value
 * @returns {unknown}
 */
export function normalizeKeysToCamelCase(value) {
  if (Array.isArray(value)) {
    return value.map(normalizeKeysToCamelCase);
  }
  if (value !== null && typeof value === 'object') {
    const normalized = {};
    for (const [key, val] of Object.entries(value)) {
      normalized[toCamelCase(key)] = normalizeKeysToCamelCase(val);
    }
    return normalized;
  }
  return value;
}

/**
 * Loads verified public research facts from fixtures/verified/public_research_facts.json.
 * @param {string} projectRoot
 * @returns {object}
 */
export function loadVerifiedResearchFacts(projectRoot) {
  const filePath = path.join(projectRoot, 'fixtures', 'verified', 'public_research_facts.json');
  const raw = fs.readFileSync(filePath, 'utf8');
  return normalizeKeysToCamelCase(JSON.parse(raw));
}
