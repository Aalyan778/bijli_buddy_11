import crypto from 'node:crypto';

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts = null;
let certsExpiresAtMs = 0;

/**
 * Decodes a Base64URL string into a UTF-8 string or Buffer.
 * @param {string} segment
 * @param {'utf8'|'buffer'} [encoding]
 * @returns {string|Buffer}
 */
function decodeBase64Url(segment, encoding = 'utf8') {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const buf = Buffer.from(padded + '='.repeat(padLen), 'base64');
  return encoding === 'buffer' ? buf : buf.toString('utf8');
}

/**
 * Fetches and caches Google's public x509 certificates for Firebase ID tokens.
 * @param {{ forceRefresh?: boolean }} [options]
 * @returns {Promise<Record<string, string>>}
 */
export async function fetchGoogleSecureTokenCerts({ forceRefresh = false } = {}) {
  const nowMs = Date.now();
  if (!forceRefresh && cachedCerts && nowMs < certsExpiresAtMs) {
    return cachedCerts;
  }

  const response = await fetch(GOOGLE_CERTS_URL);
  if (!response.ok) {
    throw new Error(`Failed to fetch Firebase public certificates: HTTP ${response.status}`);
  }

  const cacheControl = response.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number.parseInt(maxAgeMatch[1], 10) : 300;

  cachedCerts = await response.json();
  certsExpiresAtMs = nowMs + maxAgeSec * 1000;
  return cachedCerts;
}

/**
 * Extracts a Bearer token from the Authorization header.
 * @param {string|undefined} authHeader
 * @returns {string|null}
 */
export function extractBearerToken(authHeader) {
  if (typeof authHeader !== 'string') {
    return null;
  }
  const match = authHeader.match(/^Bearer\s+([^\s]+)$/i);
  return match ? match[1] : null;
}

/**
 * Cryptographically verifies a Firebase ID token (RS256 JWT) per Firebase Auth specs.
 * @param {string} idToken
 * @param {string} projectId
 * @param {{ getCerts?: () => Promise<Record<string, string>>, nowSec?: number }} [options]
 * @returns {Promise<{ uid: string, email: string|null, claims: object }>}
 */
export async function verifyFirebaseIdToken(idToken, projectId, options = {}) {
  if (!projectId) {
    throw new Error('FIREBASE_PROJECT_ID is required for token verification');
  }

  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT structure');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  let header;
  let payload;
  try {
    header = JSON.parse(decodeBase64Url(headerB64));
    payload = JSON.parse(decodeBase64Url(payloadB64));
  } catch {
    throw new Error('Invalid JWT encoding');
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Unsupported JWT algorithm or missing key ID');
  }

  const getCerts = options.getCerts || fetchGoogleSecureTokenCerts;
  let certs = await getCerts({ forceRefresh: false });
  let certPem = certs[header.kid];
  if (!certPem) {
    // Key rotation safeguard: force-refresh certificates once on unknown kid.
    certs = await getCerts({ forceRefresh: true });
    certPem = certs[header.kid];
  }
  if (!certPem) {
    throw new Error('Unknown signing key ID');
  }

  const signature = decodeBase64Url(signatureB64, 'buffer');
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();

  const isSignatureValid = verifier.verify(certPem, signature);
  if (!isSignatureValid) {
    throw new Error('Invalid token signature');
  }

  const nowSec = options.nowSec ?? Math.floor(Date.now() / 1000);
  const clockSkewSec = 60;

  if (typeof payload.exp !== 'number' || payload.exp <= nowSec - clockSkewSec) {
    throw new Error('Token has expired');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + clockSkewSec) {
    throw new Error('Token issued-at time is invalid');
  }
  if (typeof payload.auth_time !== 'number' || payload.auth_time > nowSec + clockSkewSec) {
    throw new Error('Token auth_time is invalid');
  }
  if (payload.aud !== projectId) {
    throw new Error('Token audience mismatch');
  }
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;
  if (payload.iss !== expectedIssuer) {
    throw new Error('Token issuer mismatch');
  }
  if (typeof payload.sub !== 'string' || payload.sub.length === 0 || payload.sub.length > 128) {
    throw new Error('Token subject (uid) is invalid');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : null,
    claims: payload,
  };
}

/**
 * Authenticates an HTTP request using a Firebase ID token.
 * @param {import('node:http').IncomingMessage} req
 * @param {object} config
 * @param {{ verifyToken?: typeof verifyFirebaseIdToken }} [deps]
 */
export async function authenticateRequest(req, config, deps = {}) {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    return {
      ok: false,
      statusCode: 401,
      errorCode: 'UNAUTHORIZED',
      message: 'Missing or malformed Bearer token.',
    };
  }

  if (!config.isFirebaseConfigured) {
    return {
      ok: false,
      statusCode: 503,
      errorCode: 'AUTH_NOT_CONFIGURED',
      message: 'Firebase Authentication is not configured on this server.',
    };
  }

  try {
    const verifyFn = deps.verifyToken || verifyFirebaseIdToken;
    const verified = await verifyFn(token, config.firebaseProjectId);
    return {
      ok: true,
      uid: verified.uid,
      email: verified.email,
      claims: verified.claims || {},
    };
  } catch (err) {
    return {
      ok: false,
      statusCode: 401,
      errorCode: 'INVALID_TOKEN',
      message: err instanceof Error ? err.message : 'Invalid or expired Firebase ID token.',
    };
  }
}
