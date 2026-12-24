import crypto from 'node:crypto';
import { ForbiddenError, NotFoundError, ValidationError } from './householdRepository.js';
import { APPROVER_ROLES } from '../auth/adminAuth.js';
import { getKarachiDateString } from '../services/powerPlanner.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ALLOWED_SOURCE_TYPES = new Set([
  'OFFICIAL',
  'OFFICIAL_UTILITY',
  'MANUFACTURER_DATASHEET',
  'NEECA_LABEL',
  'SAMPLE_SYNTHETIC',
]);

function validateOptionalDate(value, fieldName) {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  const str = String(value).trim();
  if (!DATE_RE.test(str)) {
    throw new ValidationError(`${fieldName} must be in YYYY-MM-DD format.`);
  }
  return str;
}

function validateSlabs(slabs) {
  if (!Array.isArray(slabs) || slabs.length === 0 || slabs.length > 30) {
    throw new ValidationError('slabs must be a non-empty array (max 30 slabs).');
  }
  return slabs.map((s, idx) => {
    if (!s || typeof s !== 'object') {
      throw new ValidationError(`Slab at index ${idx} must be an object.`);
    }
    const minUnits = Number(s.minUnits);
    const maxUnits = s.maxUnits === undefined || s.maxUnits === null || s.maxUnits === '' ? null : Number(s.maxUnits);
    const ratePkrPerKwh = Number(s.ratePkrPerKwh);
    const fixedChargePkr = s.fixedChargePkr === undefined || s.fixedChargePkr === null || s.fixedChargePkr === '' ? 0 : Number(s.fixedChargePkr);

    if (!Number.isFinite(minUnits) || minUnits < 0) {
      throw new ValidationError(`Slab ${idx} minUnits must be >= 0.`);
    }
    if (maxUnits !== null && (!Number.isFinite(maxUnits) || maxUnits < minUnits)) {
      throw new ValidationError(`Slab ${idx} maxUnits must be >= minUnits.`);
    }
    if (!Number.isFinite(ratePkrPerKwh) || ratePkrPerKwh < 0) {
      throw new ValidationError(`Slab ${idx} ratePkrPerKwh must be >= 0.`);
    }
    if (!Number.isFinite(fixedChargePkr) || fixedChargePkr < 0) {
      throw new ValidationError(`Slab ${idx} fixedChargePkr must be >= 0.`);
    }

    return {
      minUnits,
      maxUnits,
      ratePkrPerKwh,
      fixedChargePkr,
    };
  });
}

/**
 * Admin governance repository for dataSources, immutable tariffVersions, and auditLogs.
 */
export function createAdminGovernanceRepository(db, config) {
  async function writeAuditLog({ actor, action, targetCollection, targetId, before, after, reason }) {
    const id = crypto.randomUUID();
    const entry = {
      actorUserId: actor.uid,
      actorRole: actor.role,
      action,
      targetCollection,
      targetId,
      before: before || null,
      after: after || null,
      reason: typeof reason === 'string' ? reason.trim().slice(0, 300) : '',
      timestamp: new Date().toISOString(),
    };
    await db.collection('auditLogs').doc(id).set(entry);
    return { id, ...entry };
  }

  return {
    async createSourceDraft(actor, input) {
      if (!input || typeof input !== 'object' || Array.isArray(input)) {
        throw new ValidationError('Source payload must be a JSON object.');
      }
      const authority = typeof input.authority === 'string' ? input.authority.trim() : '';
      if (!authority || authority.length > 80) {
        throw new ValidationError('authority is required (1-80 chars).');
      }
      const sourceType = typeof input.sourceType === 'string' ? input.sourceType.trim().toUpperCase() : '';
      if (!ALLOWED_SOURCE_TYPES.has(sourceType)) {
        throw new ValidationError(`sourceType must be one of: ${Array.from(ALLOWED_SOURCE_TYPES).join(', ')}.`);
      }

      const isSample = Boolean(input.isSample) || sourceType === 'SAMPLE_SYNTHETIC';
      if (config.nodeEnv === 'production' && isSample) {
        throw new ValidationError('Sample data sources cannot be created in production.');
      }

      const documentDate = validateOptionalDate(input.documentDate, 'documentDate');
      const validFrom = validateOptionalDate(input.validFrom, 'validFrom');
      const validTo = validateOptionalDate(input.validTo, 'validTo');
      if (validFrom && validTo && validTo < validFrom) {
        throw new ValidationError('validTo cannot be earlier than validFrom.');
      }

      let confidence = null;
      if (input.confidence !== undefined && input.confidence !== null && input.confidence !== '') {
        confidence = Number(input.confidence);
        if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
          throw new ValidationError('confidence must be between 0 and 1.');
        }
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const record = {
        authority,
        sourceType,
        sourceUrl: typeof input.sourceUrl === 'string' ? input.sourceUrl.trim().slice(0, 500) : null,
        documentTitle: typeof input.documentTitle === 'string' ? input.documentTitle.trim().slice(0, 200) : null,
        documentDate,
        retrievedAt: now,
        verifiedAt: null,
        validFrom,
        validTo,
        checksum: typeof input.checksum === 'string' ? input.checksum.trim().slice(0, 128) : null,
        confidence,
        verificationStatus: isSample ? 'SAMPLE' : 'PENDING_REVIEW',
        notes: typeof input.notes === 'string' ? input.notes.trim().slice(0, 500) : null,
        isSample,
        createdBy: actor.uid,
        createdAt: now,
      };

      await db.collection('dataSources').doc(id).set(record);
      await writeAuditLog({
        actor,
        action: 'CREATE_SOURCE_DRAFT',
        targetCollection: 'dataSources',
        targetId: id,
        before: null,
        after: { authority, sourceType, verificationStatus: record.verificationStatus, isSample },
        reason: input.reason || 'Admin source draft created',
      });

      return { id, ...record };
    },

    async approveSource(actor, sourceId, { decision = 'APPROVE', reason = '' } = {}) {
      if (!APPROVER_ROLES.includes(actor.role)) {
        throw new ForbiddenError('Only DATA_APPROVER or SUPER_ADMIN can approve or reject data sources.');
      }
      const docRef = db.collection('dataSources').doc(sourceId);
      const snap = await docRef.get();
      if (!snap.exists) {
        throw new NotFoundError('Data source not found.');
      }
      const existing = snap.data();
      if (existing.isSample) {
        throw new ValidationError('Sample data sources cannot be approved as verified production sources.');
      }

      const nextStatus = decision === 'REJECT' ? 'REJECTED' : 'VERIFIED';
      const now = new Date().toISOString();
      const patch = {
        verificationStatus: nextStatus,
        verifiedAt: nextStatus === 'VERIFIED' ? now : existing.verifiedAt,
        reviewedBy: actor.uid,
        reviewedAt: now,
      };

      await docRef.update(patch);
      await writeAuditLog({
        actor,
        action: nextStatus === 'VERIFIED' ? 'APPROVE_SOURCE' : 'REJECT_SOURCE',
        targetCollection: 'dataSources',
        targetId: sourceId,
        before: { verificationStatus: existing.verificationStatus },
        after: { verificationStatus: nextStatus },
        reason: reason || `Source ${nextStatus.toLowerCase()} by approver`,
      });

      return { id: sourceId, ...existing, ...patch };
    },

    async listSources({ includeSample = false } = {}) {
      const allowSample = config.nodeEnv !== 'production' && config.demoMode && includeSample;
      const snapshot = allowSample
        ? await db.collection('dataSources').get()
        : await db.collection('dataSources').where('isSample', '==', false).get();

      const todayPkt = getKarachiDateString();
      return snapshot.docs
        .map((doc) => {
          const data = doc.data();
          const isStale = Boolean(data.validTo && data.validTo < todayPkt);
          return {
            id: doc.id,
            ...data,
            isStale,
            freshness: isStale ? 'STALE_DATA' : 'CURRENT',
          };
        })
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    },

    async createTariffDraft(actor, input) {
      if (!input || typeof input !== 'object' || Array.isArray(input)) {
        throw new ValidationError('Tariff payload must be a JSON object.');
      }

      const utilityCode = typeof input.utilityCode === 'string' && input.utilityCode.trim()
        ? input.utilityCode.trim().toUpperCase().slice(0, 20)
        : 'KE';
      const consumerCategory = typeof input.consumerCategory === 'string' ? input.consumerCategory.trim() : '';
      if (!consumerCategory || consumerCategory.length > 60) {
        throw new ValidationError('consumerCategory is required (1-60 chars).');
      }
      const meteringType = typeof input.meteringType === 'string' ? input.meteringType.trim().toUpperCase() : '';
      if (meteringType !== 'NON_TOU' && meteringType !== 'TOU') {
        throw new ValidationError('meteringType must be NON_TOU or TOU.');
      }

      const effectiveFrom = validateOptionalDate(input.effectiveFrom, 'effectiveFrom');
      if (!effectiveFrom) {
        throw new ValidationError('effectiveFrom (YYYY-MM-DD) is required.');
      }
      const effectiveTo = validateOptionalDate(input.effectiveTo, 'effectiveTo');
      if (effectiveTo && effectiveTo < effectiveFrom) {
        throw new ValidationError('effectiveTo cannot be earlier than effectiveFrom.');
      }

      const notificationRef = typeof input.notificationRef === 'string' ? input.notificationRef.trim() : '';
      if (!notificationRef || notificationRef.length > 100) {
        throw new ValidationError('notificationRef (e.g. SRO number) is required.');
      }

      const sourceId = typeof input.sourceId === 'string' ? input.sourceId.trim() : '';
      if (!sourceId) {
        throw new ValidationError('sourceId referencing a dataSources document is required.');
      }
      const sourceSnap = await db.collection('dataSources').doc(sourceId).get();
      if (!sourceSnap.exists) {
        throw new ValidationError('Referenced sourceId does not exist in dataSources.');
      }
      if (sourceSnap.data().isSample) {
        throw new ValidationError('Production tariff drafts cannot reference a sample data source.');
      }

      const isSample = Boolean(input.isSample);
      if (config.nodeEnv === 'production' && isSample) {
        throw new ValidationError('Sample tariff versions cannot be created in production.');
      }

      const slabs = validateSlabs(input.slabs);
      const id = crypto.randomUUID();
      const now = new Date().toISOString();

      const record = {
        utilityCode,
        consumerCategory,
        meteringType,
        effectiveFrom,
        effectiveTo,
        notificationRef,
        sourceId,
        slabs,
        reviewStatus: 'DRAFT',
        approvedBy: null,
        approvedAt: null,
        isSample,
        createdBy: actor.uid,
        createdAt: now,
      };

      await db.collection('tariffVersions').doc(id).set(record);
      await writeAuditLog({
        actor,
        action: 'CREATE_TARIFF_DRAFT',
        targetCollection: 'tariffVersions',
        targetId: id,
        before: null,
        after: { utilityCode, consumerCategory, meteringType, effectiveFrom, notificationRef, reviewStatus: 'DRAFT' },
        reason: input.reason || 'Tariff version draft created',
      });

      return { id, ...record };
    },

    async approveTariffVersion(actor, tariffId, { reason = '' } = {}) {
      if (!APPROVER_ROLES.includes(actor.role)) {
        throw new ForbiddenError('Only DATA_APPROVER or SUPER_ADMIN can approve and publish tariff versions.');
      }

      const docRef = db.collection('tariffVersions').doc(tariffId);
      const snap = await docRef.get();
      if (!snap.exists) {
        throw new NotFoundError('Tariff version not found.');
      }
      const target = snap.data();

      if (target.isSample) {
        throw new ValidationError('Sample tariff versions cannot be approved for production.');
      }
      if (target.reviewStatus === 'APPROVED') {
        throw new ValidationError('Approved tariff versions are immutable. Create a new draft version for changes.');
      }
      if (target.reviewStatus !== 'DRAFT') {
        throw new ValidationError(`Only DRAFT tariff versions can be approved (current: ${target.reviewStatus}).`);
      }

      const sourceSnap = await db.collection('dataSources').doc(target.sourceId).get();
      if (!sourceSnap.exists || sourceSnap.data().verificationStatus !== 'VERIFIED') {
        throw new ValidationError('Linked data source must be VERIFIED before approving a tariff version.');
      }

      // Supersede any currently APPROVED version for the same utility/category/meteringType
      const existingApproved = await db
        .collection('tariffVersions')
        .where('utilityCode', '==', target.utilityCode)
        .get();

      const now = new Date().toISOString();
      for (const priorDoc of existingApproved.docs) {
        if (priorDoc.id === tariffId) continue;
        const prior = priorDoc.data();
        if (
          prior.reviewStatus === 'APPROVED' &&
          prior.consumerCategory === target.consumerCategory &&
          prior.meteringType === target.meteringType
        ) {
          await db.collection('tariffVersions').doc(priorDoc.id).update({
            reviewStatus: 'SUPERSEDED',
            supersededBy: tariffId,
            supersededAt: now,
          });
          await writeAuditLog({
            actor,
            action: 'SUPERSEDE_TARIFF',
            targetCollection: 'tariffVersions',
            targetId: priorDoc.id,
            before: { reviewStatus: 'APPROVED' },
            after: { reviewStatus: 'SUPERSEDED', supersededBy: tariffId },
            reason: reason || `Superseded by ${tariffId}`,
          });
        }
      }

      const approvalPatch = {
        reviewStatus: 'APPROVED',
        approvedBy: actor.uid,
        approvedAt: now,
      };
      await docRef.update(approvalPatch);
      await writeAuditLog({
        actor,
        action: 'APPROVE_TARIFF',
        targetCollection: 'tariffVersions',
        targetId: tariffId,
        before: { reviewStatus: 'DRAFT' },
        after: { reviewStatus: 'APPROVED', notificationRef: target.notificationRef },
        reason: reason || 'Tariff version approved for production',
      });

      return { id: tariffId, ...target, ...approvalPatch };
    },

    async listTariffVersions() {
      const snapshot = await db.collection('tariffVersions').where('isSample', '==', false).get();
      return snapshot.docs
        .map((doc) => ({ id: doc.id, ...doc.data() }))
        .sort((a, b) => (b.effectiveFrom || '').localeCompare(a.effectiveFrom || ''));
    },

    async listAuditLogs({ limit = 50 } = {}) {
      const snapshot = await db.collection('auditLogs').get();
      return snapshot.docs
        .map((doc) => ({ id: doc.id, ...doc.data() }))
        .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''))
        .slice(0, limit);
    },
  };
}
