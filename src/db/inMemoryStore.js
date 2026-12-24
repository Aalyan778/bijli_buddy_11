import crypto from 'node:crypto';

/**
 * Minimal Firestore-compatible in-memory store for automated unit/integration tests.
 * Never used in production when Cloud Firestore is configured.
 */
export class InMemoryFirestore {
  constructor() {
    this.collections = new Map();
    this._txQueue = Promise.resolve();
  }

  /**
   * Serializes transactions atomically to mirror Firestore transaction guarantees in tests.
   * @template T
   * @param {(tx: { get: Function, set: Function, update: Function, delete: Function }) => Promise<T>} updateFn
   * @returns {Promise<T>}
   */
  runTransaction(updateFn) {
    const run = this._txQueue.then(async () => {
      const tx = {
        get: (docRef) => docRef.get(),
        set: (docRef, payload, options) => docRef.set(payload, options),
        update: (docRef, patch) => docRef.update(patch),
        delete: (docRef) => docRef.delete(),
      };
      return updateFn(tx);
    });
    this._txQueue = run.catch(() => {});
    return run;
  }

  _getCollectionMap(name) {
    if (!this.collections.has(name)) {
      this.collections.set(name, new Map());
    }
    return this.collections.get(name);
  }

  collection(name) {
    const colMap = this._getCollectionMap(name);
    const filters = [];

    const api = {
      doc(id) {
        const docId = id || crypto.randomUUID();
        return {
          id: docId,
          async get() {
            const data = colMap.get(docId);
            return {
              id: docId,
              exists: data !== undefined,
              data: () => (data ? structuredClone(data) : undefined),
            };
          },
          async set(payload, options = {}) {
            if (options.merge && colMap.has(docId)) {
              const existing = colMap.get(docId);
              colMap.set(docId, { ...existing, ...structuredClone(payload) });
            } else {
              colMap.set(docId, structuredClone(payload));
            }
          },
          async update(patch) {
            if (!colMap.has(docId)) {
              throw new Error(`Document ${name}/${docId} does not exist`);
            }
            const existing = colMap.get(docId);
            colMap.set(docId, { ...existing, ...structuredClone(patch) });
          },
          async delete() {
            colMap.delete(docId);
          },
        };
      },
      where(field, op, value) {
        if (op !== '==') {
          throw new Error(`Unsupported operator in InMemoryFirestore: ${op}`);
        }
        filters.push({ field, value });
        return api;
      },
      async get() {
        const docs = [];
        for (const [docId, data] of colMap.entries()) {
          const matches = filters.every((f) => data[f.field] === f.value);
          if (matches) {
            docs.push({
              id: docId,
              exists: true,
              data: () => structuredClone(data),
            });
          }
        }
        return { docs };
      },
    };

    return api;
  }
}
