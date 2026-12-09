import dotenv from 'dotenv';

// Load the project's .env before anything else. Locally it should win over
// machine-level variables, so a stale global GEMINI_API_KEY / MONGODB_URI
// cannot silently shadow the configuration committed to this project's setup.
// When deployed, the hosting platform's environment variables (PORT,
// MONGODB_URI, GEMINI_API_KEY, ...) must win over any .env file in the repo,
// otherwise the platform-injected PORT is ignored and the health check fails.
const isDeployed = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

dotenv.config({ override: !isDeployed });
