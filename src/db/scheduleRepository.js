import crypto from 'node:crypto';
import { ForbiddenError, NotFoundError } from './householdRepository.js';
import { validateScheduleInput } from '../services/powerPlanner.js';

/**
 * Repository for user-entered schedules in Cloud Firestore.
 * Enforces strict ownerUserId isolation on every operation.
 */
export function createScheduleRepository(db) {
  const collectionName = 'userSchedules';

  return {
    async createManualSchedule(uid, input) {
      if (!uid) {
        throw new ForbiddenError('Authenticated user ID is required.');
      }
      const clean = validateScheduleInput(input);
      const id = crypto.randomUUID();
      const now = new Date().toISOString();

      const record = {
        ...clean,
        ownerUserId: uid,
        sourceType: 'USER_ENTERED',
        verificationStatus: 'USER_ENTERED',
        confidence: 'UNVERIFIED_PERSONAL',
        sourceLabel: 'Added by you — not verified by utility',
        verifiedAt: now,
        isSample: false,
        createdAt: now,
        updatedAt: now,
      };

      await db.collection(collectionName).doc(id).set(record);
      return { id, ...record };
    },

    async listSchedulesForUser(uid) {
      if (!uid) {
        throw new ForbiddenError('Authenticated user ID is required.');
      }
      const snapshot = await db.collection(collectionName).where('ownerUserId', '==', uid).get();
      return snapshot.docs
        .map((doc) => ({ id: doc.id, ...doc.data() }))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    },

    async deleteManualSchedule(uid, scheduleId) {
      if (!uid) {
        throw new ForbiddenError('Authenticated user ID is required.');
      }
      const docRef = db.collection(collectionName).doc(scheduleId);
      const snap = await docRef.get();
      if (!snap.exists) {
        throw new NotFoundError('Schedule not found.');
      }
      const data = snap.data();
      if (data.ownerUserId !== uid) {
        throw new ForbiddenError('Access denied: schedule belongs to another user.');
      }
      await docRef.delete();
      return { deleted: true, id: scheduleId };
    },
  };
}
