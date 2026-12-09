# FindIt.ai

**A multimodal, agentic lost-and-found recovery system for campus communities.** This project is a standalone React + JavaScript frontend with a Node.js/Express backend. It is not connected to Lovable and does not need a Lovable account.

## What is included

- **Campus dashboard** with item totals, possible matches, recent reports and agent activity.
- **Lost/found reporting** with photo uploads, image previews, category/location/date information and an AI-assisted report form.
- **Visual Identification Agent** that uses a configured vision model to propose an object title, category, color, visible features and keywords.
- **Matchmaking Agent** that ranks opposite-type reports using model-extracted attributes, description overlap, category, date proximity and location. Each candidate includes reasons and a score breakdown.
- **Recovery Workflow Agent** that records workflow events and creates in-app suggestions when candidates cross the configured threshold.
- **Claim Safety Agent** that produces a claim triage note and evidence signal. It never auto-approves a claim.
- **Campus Intelligence Agent** that summarizes report locations and categories.
- **Claim review queue**, manual match review states, notifications, campus analytics, execution history and a data-grounded assistant panel.
- **MongoDB persistence** in the `campusconnect` database; uploaded photographs are stored in `server/uploads/`. Existing JSON data is imported automatically when the database is empty. Example records appear automatically on first run.
- The internal MongoDB database name remains `campusconnect` to preserve existing data; the displayed product brand is FindIt.ai.
- **Demo mode** works without an AI key, using seed data and transparent rule-based analysis/matching. Live image understanding and natural-language assistant responses are enabled when a Google Gemini API key is configured.

## Requirements

- Node.js 20 or later (Node 22 recommended)
- npm
- MongoDB Community Server running locally, or a MongoDB Atlas connection URI
- MongoDB Compass (optional; use it to view the database)
- Internet access when first installing dependencies
- Optional: a Google Gemini API key for live image analysis and model-backed assistant/claim triage

## Run locally

1. Extract the ZIP and open the project folder in VS Code.
2. Open a terminal at the project root.
3. Install packages:

   ```bash
   npm install
   ```

4. Optional but recommended for live model-powered image analysis: copy `.env.example` to `.env` and add your API key:

   **Windows PowerShell**
   ```powershell
   Copy-Item .env.example .env
   ```

   **macOS/Linux**
   ```bash
   cp .env.example .env
   ```

   Edit `.env` and set `GEMINI_API_KEY`. Keep this key server-side and never commit the real `.env` file. The model can be changed with `GEMINI_MODEL` (default `gemini-2.5-flash`).

5. Make sure MongoDB is running. The default connection is `mongodb://127.0.0.1:27017/campusconnect`. To use another local instance or Atlas, set `MONGODB_URI` in `.env`; optionally set `MONGODB_DB_NAME` to select the database. Keep database credentials private.

   On startup, FindIt.ai imports the existing `server/data/store.json` data if MongoDB has not been initialized yet. New changes are written to MongoDB before the API reports success.

6. Start the frontend and backend together:

   ```bash
   npm run dev
   ```

7. Open `http://localhost:5173` in your browser. The API runs at `http://localhost:3001`.

In MongoDB Compass, connect to the same URI and open the `campusconnect` database and `applicationState` collection. The collection holds the app state in a document with `_id: "campusconnect"`.

The app binds to localhost for development. Use synthetic details when testing.

## Production build (local preview)

```bash
npm run build
npm start
```

Then visit `http://localhost:3001`.

## Deploying

### Vercel (frontend + serverless API)

`vercel.json` and `api/index.js` allow FindIt.ai to run directly on Vercel:

- Static React assets build into `dist/` via `npm run build` and are served from Vercel's CDN.
- `/api/*` and `/uploads/*` requests rewrite to the Express serverless entrypoint at `api/index.js`.
- In **Vercel Project Settings → Environment Variables**, set `MONGODB_URI` (your MongoDB Atlas connection string, with Atlas Network Access allowing connections from Vercel) for persistent reports and uploaded images, plus `GEMINI_API_KEY` for live Gemini AI analysis. Without `MONGODB_URI`, the Vercel deployment falls back to temporary `/tmp` demo storage seeded with sample records.

### Render / Node hosts (blueprint included)

The app also deploys as a **single web service**: `npm run build` compiles the React client into `dist/`, and `npm start` serves that build and the API from the same port. There is no separate client host and no CORS setup to maintain.

`render.yaml` in the repo root configures the build, start command, health check and environment variables:

1. Push this repo to GitHub.
2. In Render, choose **New → Blueprint** and select the repo.
3. When prompted, paste `MONGODB_URI` (your Atlas connection string) and `GEMINI_API_KEY`. Leave `CLIENT_ORIGIN` blank for a single-origin deploy.
4. Deploy. Render builds the client, starts the service and checks `/api/health`.

Locally the server binds `127.0.0.1`; with `NODE_ENV=production` it binds `0.0.0.0` so the platform can route to it, and platform variables win over any `.env` file.

### Uploaded images

The free plan has an **ephemeral** filesystem. Report records live in MongoDB and survive restarts, but uploaded photos are lost on each deploy and their URLs then return 404. To keep images, move to a paid instance and uncomment the `disk` block in `render.yaml`; `UPLOAD_DIR` is already wired to `/var/data/uploads`.

### Environment variables

| Variable | Required | Notes |
| --- | --- | --- |
| `MONGODB_URI` | yes | Atlas connection string. The local default points at `127.0.0.1`. |
| `GEMINI_API_KEY` | no | Without it the app runs in explicitly labelled demo mode. |
| `MONGODB_DB_NAME` | no | Defaults to `campusconnect`. |
| `PORT` | host | Injected by the platform; do not set it in production. |
| `UPLOAD_DIR` | no | Point at a persistent volume to keep uploaded images. |
| `HOST` | no | Defaults to `0.0.0.0` in production, `127.0.0.1` locally. |
| `CLIENT_ORIGIN` | no | Comma-separated allowlist, only needed if the client is hosted separately. |

Other hosts that run a Node server work the same way — Railway, Fly.io, a VPS with PM2, or any container platform. Set the same variables and run `npm run build` before `npm start`.

### Before making it public

See [Data and security notes](#data-and-security-notes). There is no authentication layer, so anyone with the URL can reach the operator screens.

## How the agents work

The backend orchestrates named specialist steps whenever a new report is submitted or the workflow is re-run:

1. **Visual Identification** calls the configured vision model on the uploaded photo. With no key, it explicitly marks output as demo heuristics rather than claiming a real visual recognition result.
2. **Matchmaking** compares the extracted visual description/attributes and report fields with opposite-type records and sorts candidate pairs.
3. **Recovery Workflow** records candidates, prepares in-app notifications for high-scoring candidates, and tracks human review status.
4. **Claim Safety** compares a claimant's private answer with the description/attributes and provides a triage summary. A human reviewer must approve or reject a claim.
5. **Campus Intelligence** summarizes report counts by location/category.

The initial matcher uses text/attribute similarity plus category, date and location signals. It does **not** currently store raw image embeddings or use a vector database. That can be a follow-on enhancement if you want to add pgvector or another multimodal embedding service.

## Data and security notes

This is a **working local prototype**, not a production-ready campus service. It uses MongoDB for application state and local disk for uploaded files; it has no real authentication/authorization layer. All claim review screens are demo operator screens; the backend endpoints must be protected before publishing this to a public server. Do not enter real student IDs, phone numbers, sensitive documents, passwords or other private information into the demo. Before deployment, add authenticated accounts, role-based access control, private image storage/signed URLs, row-level authorization, rate limiting, retention policies and audit controls. Never publish the `.env` file or commit an API key or database credentials.

The model is instructed not to transcribe personal information from ID/document photos, but this instruction is not a substitute for access controls and safe data handling.

## Project structure

```text
findit-ai/
├── client/
│   ├── public/demo/       # Local illustrative item images
│   └── src/
│       ├── App.jsx        # React app and views
│       ├── api.js         # API helper and formatting utilities
│       ├── main.jsx       # React entry point
│       └── styles.css     # Responsive UI system
├── server/
│   ├── agents.js          # Specialist analysis, ranking and agent logs
│   ├── index.js           # Express API routes and file uploads
│   ├── store.js           # Local JSON persistence and example data
│   ├── data/              # Created at runtime
│   └── uploads/           # Uploaded images, created at runtime
├── .env.example
├── package.json
└── README.md
```

## Matcher evaluation

`eval/dataset.json` is a synthetic, labelled test set: 10 known lost/found pairs plus unrelated reports that share confusable features (other black cases, other backpacks, other notebooks). It contains no real student data. Run:

```bash
npm run eval:matcher
```

The runner scores the real `findMatches` implementation and a keyword-only baseline (title + description token Jaccard) over the same candidates, prints a comparison, and writes `eval/results.json`. It reports top-1 accuracy, Recall@5, surfaced-pair recall and precision, false-match rate at the 45-point notification threshold, and median matcher runtime.

Use `npm run eval:matcher:check` in CI. It runs the same evaluation and exits non-zero when a metric falls outside the bounds in `eval/thresholds.json` (minimum accuracy/recall/precision, maximum false-match rate and runtime), printing a PASS/FAIL line per metric.

Two caveats: the scores are candidate-ranking scores, not calibrated probabilities of ownership; and human-confirmed recovery rate cannot be measured offline, because it depends on reviewer decisions in the running app. The dataset is small and synthetic, so treat these numbers as a regression baseline rather than a benchmark.
