# Bijli Buddy

**Understand your electricity. Plan your power. Reduce avoidable costs.**

Bijli Buddy is a household electricity intelligence and planning assistant (Karachi-first, K-Electric-aware, utility-generic). It is an independent tool—not affiliated with K-Electric, NEPRA, PITC, or any government body.

## Tech Stack
- **Frontend:** Plain HTML, CSS, and Vanilla JavaScript (`public/`)
- **Backend:** One Vercel Node.js Serverless Function (`api/[...path].js`) dispatches route handlers from `handlers/`
- **Hosting:** Vercel
- **Database:** Cloud Firestore
- **Auth:** Firebase Authentication (ID token verification on backend)
- **AI Bill Extraction (Phase 6):** Server-side Gemini API (in-memory file processing; no persistent bill file storage) with deterministic JavaScript validation

## Running Locally
1. Ensure Node.js `>=20.0.0` is installed (`node --version`).
2. Optionally copy `.env.example` to `.env`.
3. Start the local dev server (routes `/api/*` to the Vercel serverless handlers and serves `public/`):
   ```bash
   npm run local
   ```
4. Open `http://localhost:3000` in your browser.

## Running Tests
```bash
npm test
```
