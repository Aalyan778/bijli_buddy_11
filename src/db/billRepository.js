import crypto from 'node:crypto';
import { ForbiddenError, NotFoundError, ValidationError } from './householdRepository.js';
import { validateBillInput, reconcileBill, compareBills } from '../calculations/billReconciler.js';

/**
 * Firestore repository for user-confirmed household bills.
 * Enforces strict ownerUserId isolation and never stores raw bill files.
 */
export function createBillRepository(db) {
  const collectionName = 'bills';

  return {
    async saveConfirmedBill(uid, input) {
      if (!uid) {
        throw new ForbiddenError('Authenticated user ID is required.');
      }
      const clean = validateBillInput(input);
      if (!clean.userConfirmed) {
        throw new ValidationError('Extracted or entered bill fields must be confirmed by the user before saving.');
      }

      const reconciliation = reconcileBill(clean);
      const id = crypto.randomUUID();
      const now = new Date().toISOString();

      const record = {
        ...clean,
        ownerUserId: uid,
        reconciliation,
        isSample: false,
        createdAt: now,
        updatedAt: now,
      };

      await db.collection(collectionName).doc(id).set(record);
      return { id, ...record };
    },

    async listBillsForUser(uid) {
      if (!uid) {
        throw new ForbiddenError('Authenticated user ID is required.');
      }
      const snapshot = await db.collection(collectionName).where('ownerUserId', '==', uid).get();
      const bills = snapshot.docs
        .map((doc) => ({ id: doc.id, ...doc.data() }))
        .sort((a, b) => (b.billingMonth || b.createdAt || '').localeCompare(a.billingMonth || a.createdAt || ''));

      return bills.map((bill, idx) => ({
        ...bill,
        comparisonWithPrevious: compareBills(bill, bills[idx + 1] || null),
      }));
    },

    async deleteBill(uid, billId) {
      if (!uid) {
        throw new ForbiddenError('Authenticated user ID is required.');
      }
      const docRef = db.collection(collectionName).doc(billId);
      const snap = await docRef.get();
      if (!snap.exists) {
        throw new NotFoundError('Bill not found.');
      }
      if (snap.data().ownerUserId !== uid) {
        throw new ForbiddenError('Access denied: bill belongs to another user.');
      }
      await docRef.delete();
      return { deleted: true, id: billId };
    },
  };
}
