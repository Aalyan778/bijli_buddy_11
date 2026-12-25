# Bijli Buddy — Vercel Deployment & Firebase Setup Guide

This guide explains how to deploy **Bijli Buddy** to **Vercel** with **Firebase Authentication**, **Cloud Firestore**, and the **Gemini API** (server-side only).

---

## 1. Prerequisites
- A **Vercel** account connected to your Git repository (or Vercel CLI).
- A **Firebase** project (with **Authentication** and **Cloud Firestore** in Native mode enabled).
- A **Google AI Studio / Gemini API** key (for Bill Detective AI extraction).

---

## 2. Firebase & Firestore Setup
1. In the **Firebase Console**, enable **Authentication** → **Sign-in method** → **Email/Password**.
2. Create a **Cloud Firestore** database (Native mode, e.g. `asia-south1` Mumbai or nearest region).
3. Deploy the security rules and indexes from this repository:
   - `firestore.rules` (deny-by-default; restricts client access to owned households/users only)
   - `firestore.indexes.json`
4. Generate a **Service Account Key** (`Project Settings → Service Accounts → Generate new private key`). Note:
   - `project_id` → `FIREBASE_PROJECT_ID`
   - `client_email` → `FIREBASE_CLIENT_EMAIL`
   - `private_key` → `FIREBASE_PRIVATE_KEY`
5. Copy your public **Web API Key** (`Project Settings → General → Web API Key`) → `FIREBASE_WEB_API_KEY`.
6. *(Optional for Admin Governance)*: Create an admin user in Firebase Auth, then in Firestore create `users/{uid}` with `{ "role": "DATA_APPROVER" }` (or `"DATA_EDITOR"` / `"SUPER_ADMIN"`).

---

## 3. Required Vercel Environment Variables
In **Vercel Dashboard → Project Settings → Environment Variables**, add the following for **Production** (and **Preview** if desired):

| Variable | Required | Where to Set | Notes |
| :--- | :--- | :--- | :--- |
| `NODE_ENV` | Yes | Server | Set to `production` |
| `DEMO_MODE` | Yes | Server | Set to `false` in Production |
| `FIREBASE_PROJECT_ID` | Yes | Server | Firebase Project ID |
| `FIREBASE_CLIENT_EMAIL` | Yes | Server | Service account email |
| `FIREBASE_PRIVATE_KEY` | Yes | Server (Sensitive) | Service account private key (keep `\n` or multiline) |
| `FIREBASE_WEB_API_KEY` | Recommended | Server → Public client | Enables browser email/password sign-in in Admin UI |
| `GEMINI_API_KEY` | Yes (for OCR) | Server (Sensitive) | Server-side only; never exposed to browser |

> **Security Note:** Never prefix `FIREBASE_PRIVATE_KEY` or `GEMINI_API_KEY` with a public prefix or commit `.env` to Git.

---

## 4. Deploy to Vercel
1. Push this repository (`Bijli-Buddy/`) to GitHub/GitLab/Bitbucket and import it in **Vercel** (Root Directory: `./`). `vercel.json` selects the **Other** framework preset and configures `public/` as the static output directory.
2. `vercel.json` automatically:
   - Serves static HTML/CSS/JS from `public/`; `src/server.js` exports the HTTP server for Vercel's Node.js runtime.
   - Deploys `api/**/*.js` as Vercel Node.js Serverless Functions with `fixtures/**` bundled.
   - Applies `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy` headers.
3. Click **Deploy**.

---

## 5. Post-Deployment Verification Checklist (Manual)
After your first Vercel deployment, verify these live endpoints on your deployment URL:
- [ ] `GET /api/health` returns `ok: true`, `hosting: "vercel"`, `demoMode: false`, `firebaseConfigured: true`, `firestoreConnected: true`, and `geminiConfigured: true`.
- [ ] `GET /api/integrations/status` returns `KELECTRIC` as `API_NOT_AVAILABLE` (confirms `fixtures/` bundled properly).
- [ ] `GET /api/households` without a token returns `401 UNAUTHORIZED`.
- [ ] Sign in with a real Firebase user, create a household, and confirm it appears in Cloud Firestore under `households`.
- [ ] Test **Energy Simulator**, **Power Planner**, **Bill Detective** (with a real bill image), **Backup Planner**, and **Energy Score** on both desktop and a `360px` mobile viewport.
