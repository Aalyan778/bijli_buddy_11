/**
 * Provenance repository for external data sources.
 * Enforces strict isolation of sample records (isSample: true) from production queries.
 */
export function createProvenanceRepository(db, config) {
  const collectionName = 'dataSources';

  return {
    async saveDataSource(sourceId, record) {
      if (config.nodeEnv === 'production' && record.isSample === true) {
        throw new Error('Sample data sources cannot be written in production.');
      }
      const payload = {
        authority: record.authority,
        sourceType: record.sourceType,
        sourceUrl: record.sourceUrl || null,
        documentTitle: record.documentTitle || null,
        documentDate: record.documentDate || null,
        retrievedAt: record.retrievedAt || null,
        verifiedAt: record.verifiedAt || null,
        validFrom: record.validFrom || null,
        validTo: record.validTo || null,
        checksum: record.checksum || null,
        verificationStatus: record.verificationStatus || 'PENDING_REVIEW',
        notes: record.notes || null,
        isSample: Boolean(record.isSample),
        createdAt: record.createdAt || new Date().toISOString(),
      };
      await db.collection(collectionName).doc(sourceId).set(payload);
      return { id: sourceId, ...payload };
    },

    async listDataSources({ includeSample = false } = {}) {
      // Production never returns sample records, even if requested.
      const allowSample = config.nodeEnv !== 'production' && config.demoMode && includeSample;
      const snapshot = allowSample
        ? await db.collection(collectionName).get()
        : await db.collection(collectionName).where('isSample', '==', false).get();

      return snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
    },
  };
}
