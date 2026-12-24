import { Firestore } from '@google-cloud/firestore';
import { InMemoryFirestore } from './inMemoryStore.js';

/**
 * Creates the Cloud Firestore database client.
 * On Vercel, uses explicit service account credentials (FIREBASE_PROJECT_ID,
 * FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY) stored in server-side env vars.
 * Allows InMemoryFirestore only in non-production tests.
 * @param {object} config
 * @param {{ useInMemoryFallback?: boolean }} [options]
 */
export function createDatabaseClient(config, options = {}) {
  if (config.isFirebaseConfigured) {
    const credentials = typeof config.getFirebaseCredentials === 'function' ? config.getFirebaseCredentials() : null;
    if (credentials) {
      return new Firestore({
        projectId: config.firebaseProjectId,
        credentials,
        ignoreUndefinedProperties: true,
      });
    }
    return new Firestore({
      projectId: config.firebaseProjectId,
      ignoreUndefinedProperties: true,
    });
  }

  if (config.nodeEnv === 'production' || !options.useInMemoryFallback) {
    return null;
  }

  return new InMemoryFirestore();
}
