import { authenticateRequest } from './verifyFirebaseToken.js';

export const ADMIN_ROLES = ['DATA_EDITOR', 'DATA_APPROVER', 'SUPER_ADMIN'];
export const APPROVER_ROLES = ['DATA_APPROVER', 'SUPER_ADMIN'];

/**
 * Resolves the authenticated user's role from Firestore `users/{uid}` or verified token claims.
 * Defaults to HOUSEHOLD_OWNER (non-admin).
 * @param {object} db
 * @param {string} uid
 * @param {object} claims
 * @returns {Promise<string>}
 */
export async function resolveUserRole(db, uid, claims = {}) {
  if (db) {
    const userSnap = await db.collection('users').doc(uid).get();
    if (userSnap.exists) {
      const data = userSnap.data();
      if (typeof data.role === 'string' && data.role.trim()) {
        return data.role.trim().toUpperCase();
      }
    }
  }
  if (typeof claims.role === 'string' && claims.role.trim()) {
    return claims.role.trim().toUpperCase();
  }
  return 'HOUSEHOLD_OWNER';
}

/**
 * Enforces Firebase authentication + admin RBAC on admin endpoints.
 * @param {import('node:http').IncomingMessage} req
 * @param {object} config
 * @param {object|null} db
 * @param {Array<string>} allowedRoles
 * @param {{ verifyToken?: Function }} [deps]
 */
export async function requireAdminRole(req, config, db, allowedRoles = ADMIN_ROLES, deps = {}) {
  const auth = await authenticateRequest(req, config, { verifyToken: deps.verifyToken });
  if (!auth.ok) {
    return auth;
  }

  if (!db) {
    return {
      ok: false,
      statusCode: 503,
      errorCode: 'DB_NOT_CONFIGURED',
      message: 'Cloud Firestore is not configured on this server.',
    };
  }

  const role = await resolveUserRole(db, auth.uid, auth.claims);
  if (!allowedRoles.includes(role)) {
    return {
      ok: false,
      statusCode: 403,
      errorCode: 'FORBIDDEN',
      message: `Admin role required (${allowedRoles.join(' or ')}).`,
    };
  }

  return {
    ok: true,
    uid: auth.uid,
    email: auth.email,
    role,
  };
}
