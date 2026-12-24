import crypto from 'node:crypto';

export class ForbiddenError extends Error {
  constructor(message = 'You do not have permission to access this household.') {
    super(message);
    this.name = 'ForbiddenError';
    this.statusCode = 403;
    this.errorCode = 'FORBIDDEN';
  }
}

export class NotFoundError extends Error {
  constructor(message = 'Household not found.') {
    super(message);
    this.name = 'NotFoundError';
    this.statusCode = 404;
    this.errorCode = 'NOT_FOUND';
  }
}

export class ValidationError extends Error {
  constructor(message = 'Invalid household input.') {
    super(message);
    this.name = 'ValidationError';
    this.statusCode = 400;
    this.errorCode = 'VALIDATION_ERROR';
  }
}

/**
 * Validates and sanitizes household creation/update fields.
 * Never requires or stores full utility account numbers.
 * @param {object} input
 * @param {boolean} isCreate
 * @returns {object}
 */
function sanitizeHouseholdInput(input, isCreate) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Request body must be a JSON object.');
  }

  const sanitized = {};

  if (isCreate || input.householdName !== undefined) {
    if (typeof input.householdName !== 'string' || input.householdName.trim().length < 1 || input.householdName.trim().length > 80) {
      throw new ValidationError('householdName must be between 1 and 80 characters.');
    }
    sanitized.householdName = input.householdName.trim();
  }

  if (isCreate || input.utilityCode !== undefined) {
    const code = typeof input.utilityCode === 'string' && input.utilityCode.trim() ? input.utilityCode.trim().toUpperCase() : 'KE';
    sanitized.utilityCode = code;
  }

  if (isCreate || input.city !== undefined) {
    const city = typeof input.city === 'string' && input.city.trim() ? input.city.trim() : 'Karachi';
    sanitized.city = city;
  }

  if (input.areaName !== undefined) {
    sanitized.areaName = typeof input.areaName === 'string' ? input.areaName.trim().slice(0, 100) : '';
  } else if (isCreate) {
    sanitized.areaName = '';
  }

  if (input.feederNameUserText !== undefined) {
    sanitized.feederNameUserText = typeof input.feederNameUserText === 'string' ? input.feederNameUserText.trim().slice(0, 100) : '';
  } else if (isCreate) {
    sanitized.feederNameUserText = '';
  }

  if (input.consumerCategory !== undefined) {
    sanitized.consumerCategory = typeof input.consumerCategory === 'string' ? input.consumerCategory.trim().slice(0, 60) : null;
  } else if (isCreate) {
    sanitized.consumerCategory = null;
  }

  if (input.meteringType !== undefined) {
    const allowed = ['NON_TOU', 'TOU', null];
    if (!allowed.includes(input.meteringType)) {
      throw new ValidationError('meteringType must be NON_TOU, TOU, or null.');
    }
    sanitized.meteringType = input.meteringType;
  } else if (isCreate) {
    sanitized.meteringType = null;
  }

  return sanitized;
}

/**
 * Household repository enforcing strict ownerUserId isolation on every operation.
 */
export function createHouseholdRepository(db) {
  const collectionName = 'households';

  async function requireOwnedHousehold(uid, householdId) {
    if (!uid) {
      throw new ForbiddenError('Authenticated user ID is required.');
    }
    const docRef = db.collection(collectionName).doc(householdId);
    const snap = await docRef.get();
    if (!snap.exists) {
      throw new NotFoundError('Household not found.');
    }
    const data = snap.data();
    if (data.ownerUserId !== uid) {
      throw new ForbiddenError('Access denied: household belongs to another user.');
    }
    return { docRef, data: { id: snap.id, ...data } };
  }

  return {
    async createHousehold(uid, input) {
      if (!uid) {
        throw new ForbiddenError('Authenticated user ID is required.');
      }
      const clean = sanitizeHouseholdInput(input, true);
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const record = {
        ...clean,
        ownerUserId: uid,
        createdAt: now,
        updatedAt: now,
      };
      await db.collection(collectionName).doc(id).set(record);
      return { id, ...record };
    },

    async listHouseholdsForUser(uid) {
      if (!uid) {
        throw new ForbiddenError('Authenticated user ID is required.');
      }
      const snapshot = await db.collection(collectionName).where('ownerUserId', '==', uid).get();
      return snapshot.docs
        .map((doc) => ({ id: doc.id, ...doc.data() }))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    },

    async getHouseholdById(uid, householdId) {
      const { data } = await requireOwnedHousehold(uid, householdId);
      return data;
    },

    async updateHousehold(uid, householdId, patch) {
      const { docRef, data: existing } = await requireOwnedHousehold(uid, householdId);
      const cleanPatch = sanitizeHouseholdInput(patch, false);
      const updated = {
        ...cleanPatch,
        ownerUserId: existing.ownerUserId,
        updatedAt: new Date().toISOString(),
      };
      await docRef.update(updated);
      return { ...existing, ...updated };
    },

    async deleteHousehold(uid, householdId) {
      const { docRef } = await requireOwnedHousehold(uid, householdId);
      await docRef.delete();
      return { deleted: true, id: householdId };
    },
  };
}
