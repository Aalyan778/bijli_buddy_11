import { ValidationError } from '../db/householdRepository.js';

export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com; frame-ancestors 'none'; base-uri 'self';",
};

export function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

/**
 * Reads a bounded JSON body from a Node.js IncomingMessage or Vercel request.
 * Supports pre-parsed req.body if provided by Vercel's runtime.
 * @param {import('node:http').IncomingMessage & { body?: unknown }} req
 * @param {number} [maxBytes]
 * @returns {Promise<object>}
 */
export function readJsonBody(req, maxBytes = 65536) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body, 'utf8') > maxBytes) {
        return Promise.reject(new ValidationError('Request body too large.'));
      }
      try {
        return Promise.resolve(req.body ? JSON.parse(req.body) : {});
      } catch {
        return Promise.reject(new ValidationError('Invalid JSON payload.'));
      }
    }
    if (typeof req.body === 'object') {
      const serialized = JSON.stringify(req.body);
      if (Buffer.byteLength(serialized, 'utf8') > maxBytes) {
        return Promise.reject(new ValidationError('Request body too large.'));
      }
      return Promise.resolve(req.body);
    }
    return Promise.reject(new ValidationError('Invalid JSON payload.'));
  }

  return new Promise((resolve, reject) => {
    let totalBytes = 0;
    let settled = false;
    const chunks = [];
    req.on('data', (chunk) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        settled = true;
        req.pause();
        reject(new ValidationError('Request body too large.'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new ValidationError('Invalid JSON payload.'));
      }
    });
    req.on('error', () => {
      if (settled) return;
      settled = true;
      reject(new ValidationError('Failed to read request body.'));
    });
  });
}
