import fs from 'node:fs';
import path from 'node:path';

/**
 * Loads key=value pairs from a local .env file into process.env if not already set.
 * Keeps configuration dependency-free using Node.js built-in modules.
 * @param {string} envFilePath
 */
export function loadDotEnv(envFilePath) {
  if (!fs.existsSync(envFilePath)) {
    return;
  }

  const lines = fs.readFileSync(envFilePath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const separatorIndex = line.indexOf('=');
    if (separatorIndex === -1) {
      continue;
    }
    const key = line.slice(0, separatorIndex).trim();
    const value = line.slice(separatorIndex + 1).trim();
    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

/**
 * Validates and normalizes server configuration for Vercel Serverless Functions & local dev.
 * Never exposes secrets to client-side code.
 * @param {NodeJS.ProcessEnv} [rawEnv]
 * @returns {object}
 */
export function loadConfig(rawEnv = process.env) {
  const isProd = rawEnv.NODE_ENV === 'production' || rawEnv.VERCEL_ENV === 'production';
  const nodeEnv = isProd ? 'production' : 'development';
  const parsedPort = Number.parseInt(rawEnv.PORT ?? '3000', 10);
  const port = Number.isInteger(parsedPort) && parsedPort >= 0 && parsedPort <= 65535 ? parsedPort : 3000;

  // Release rule: demo/sample mode must never be active in production.
  const requestedDemoMode = rawEnv.DEMO_MODE === 'true';
  const demoMode = nodeEnv === 'production' ? false : requestedDemoMode;

  const appBaseUrl = (rawEnv.APP_BASE_URL || (rawEnv.VERCEL_URL ? `https://${rawEnv.VERCEL_URL}` : `http://localhost:${port}`)).trim();
  const firebaseProjectId = (rawEnv.FIREBASE_PROJECT_ID || '').trim();
  const firebaseClientEmail = (rawEnv.FIREBASE_CLIENT_EMAIL || '').trim();
  const firebasePrivateKey = (rawEnv.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
  const firebaseWebApiKey = (rawEnv.FIREBASE_WEB_API_KEY || '').trim();
  const geminiApiKey = (rawEnv.GEMINI_API_KEY || '').trim();

  return {
    nodeEnv,
    port,
    demoMode,
    appBaseUrl,
    firebaseProjectId,
    firebaseWebApiKey,
    isFirebaseConfigured: firebaseProjectId.length > 0,
    hasFirestoreCredentials: firebaseProjectId.length > 0 && firebaseClientEmail.length > 0 && firebasePrivateKey.length > 0,
    isGeminiConfigured: geminiApiKey.length > 0,
    // Secrets are intentionally kept out of public status payloads.
    getFirebaseCredentials() {
      if (!firebaseClientEmail || !firebasePrivateKey) {
        return null;
      }
      return {
        client_email: firebaseClientEmail,
        private_key: firebasePrivateKey,
      };
    },
    getGeminiApiKey() {
      return geminiApiKey;
    },
  };
}

export function initConfig(projectRoot = process.cwd()) {
  loadDotEnv(path.join(projectRoot, '.env'));
  return loadConfig(process.env);
}
