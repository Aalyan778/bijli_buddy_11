/**
 * Per-user rate limiter supporting shared persistent Cloud Firestore atomic transactions
 * (required across horizontally scaled Vercel serverless instances), with an in-memory
 * fallback only when no Firestore client is configured in local development.
 */

/**
 * Process-local fallback limiter (for local dev without Firestore only).
 * @param {{ maxRequests?: number, windowMs?: number }} [options]
 */
export function createRateLimiter({ maxRequests = 10, windowMs = 15 * 60 * 1000 } = {}) {
  const buckets = new Map();

  return {
    isShared: false,
    async check(key, nowMs = Date.now()) {
      const entry = buckets.get(key);
      if (!entry || nowMs >= entry.resetAtMs) {
        const resetAtMs = nowMs + windowMs;
        buckets.set(key, { count: 1, resetAtMs });
        return { allowed: true, remaining: maxRequests - 1, retryAfterSec: 0 };
      }

      if (entry.count >= maxRequests) {
        const retryAfterSec = Math.max(1, Math.ceil((entry.resetAtMs - nowMs) / 1000));
        return { allowed: false, remaining: 0, retryAfterSec };
      }

      entry.count += 1;
      return { allowed: true, remaining: maxRequests - entry.count, retryAfterSec: 0 };
    },
  };
}

/**
 * Shared persistent Firestore rate limiter using atomic transactions.
 * Prevents race-condition bypasses across concurrent requests and multiple Vercel instances.
 * @param {{ db: object, collectionName?: string, maxRequests?: number, windowMs?: number }} options
 */
export function createFirestoreRateLimiter({
  db,
  collectionName = 'rateLimits',
  maxRequests = 10,
  windowMs = 15 * 60 * 1000,
}) {
  if (!db || typeof db.runTransaction !== 'function') {
    throw new Error('A Firestore-compatible db with runTransaction is required.');
  }

  return {
    isShared: true,
    async check(key, nowMs = Date.now()) {
      const safeKey = String(key).replace(/[^a-zA-Z0-9_-]/g, '_');
      const docRef = db.collection(collectionName).doc(safeKey);

      return db.runTransaction(async (tx) => {
        const snap = await tx.get(docRef);
        const data = snap.exists ? snap.data() : null;

        if (!data || typeof data.resetAtMs !== 'number' || nowMs >= data.resetAtMs) {
          const resetAtMs = nowMs + windowMs;
          await tx.set(docRef, {
            count: 1,
            resetAtMs,
            updatedAt: new Date(nowMs).toISOString(),
          });
          return { allowed: true, remaining: maxRequests - 1, retryAfterSec: 0 };
        }

        if (data.count >= maxRequests) {
          const retryAfterSec = Math.max(1, Math.ceil((data.resetAtMs - nowMs) / 1000));
          return { allowed: false, remaining: 0, retryAfterSec };
        }

        const nextCount = data.count + 1;
        await tx.set(docRef, {
          count: nextCount,
          resetAtMs: data.resetAtMs,
          updatedAt: new Date(nowMs).toISOString(),
        });
        return { allowed: true, remaining: maxRequests - nextCount, retryAfterSec: 0 };
      });
    },
  };
}
