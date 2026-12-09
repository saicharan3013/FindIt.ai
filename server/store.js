import './env.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoClient } from 'mongodb';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
export const DATA_DIR = isServerless
  ? path.join(os.tmpdir(), 'campusconnect', 'data')
  : path.join(__dirname, 'data');
// UPLOAD_DIR can be pointed at a mounted persistent volume on hosts where the
// application directory is wiped on every deploy (Render disks, Railway
// volumes, Fly volumes). Without it, uploaded images would disappear.
export const UPLOAD_DIR = process.env.UPLOAD_DIR
  ? path.resolve(process.env.UPLOAD_DIR)
  : (isServerless ? path.join(os.tmpdir(), 'campusconnect', 'uploads') : path.join(__dirname, 'uploads'));
export const STORE_PATH = path.join(DATA_DIR, 'store.json');

let mongoClient;
let storeCollection;
let uploadsCollection;
let connectPromise = null;
let ephemeralStore = null;
let storageMode = 'mongodb';
let saveQueue = Promise.resolve();
const STORE_DOCUMENT_ID = 'campusconnect';
const MIME_BY_EXT = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif'
};

const ago = (days, hours = 0) => new Date(Date.now() - days * 86400000 - hours * 3600000).toISOString();
const dateAgo = (days) => new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);

export function createSeedStore() {
  const items = [
    {
      id: 'demo-item-1', type: 'lost', title: 'Black wireless earbuds case', category: 'Electronics',
      description: 'Small matte black oval charging case for wireless earbuds. Tiny green indicator on the front. Might have slipped from my pocket.',
      location: 'Central Library · 2nd floor', itemDate: dateAgo(1), contactInfo: '',
      imageUrl: '/demo/earbuds.svg', status: 'open', createdAt: ago(1, 2), ownerName: 'Aarav Menon', ownerEmail: 'aarav.demo@campus.edu',
      aiAttributes: { object: 'wireless earbuds charging case', color: 'black', visibleFeatures: ['oval case', 'small front indicator', 'matte finish'], visualSummary: 'A small matte black oval wireless earbuds charging case with a tiny front indicator.', keywords: ['earbuds', 'charging case', 'black', 'oval'], confidence: 0.92, source: 'demo' }
    },
    {
      id: 'demo-item-2', type: 'found', title: 'Black earbuds case found', category: 'Electronics',
      description: 'Found a dark oval earbud case on a desk near the reading area. No name visible. Handed in for owner verification.',
      location: 'Central Library · Reading area', itemDate: dateAgo(1), contactInfo: '',
      imageUrl: '/demo/earbuds.svg', status: 'open', createdAt: ago(1, 1), ownerName: 'Mira Shah', ownerEmail: 'mira.demo@campus.edu',
      aiAttributes: { object: 'earbuds charging case', color: 'black', visibleFeatures: ['oval case', 'front status light', 'compact'], visualSummary: 'A compact dark black oval wireless earbud case with a small status light.', keywords: ['earbud case', 'black', 'oval', 'charging'], confidence: 0.89, source: 'demo' }
    },

  ];

  return {
    items,
    claims: [
      { id: 'demo-claim-1', itemId: 'demo-item-2', claimantName: 'Aarav Menon', claimantEmail: 'aarav.demo@campus.edu', verificationAnswer: 'It has a small green indicator light.', status: 'pending', createdAt: ago(0, 5), assessment: { confidence: 0.74, note: 'Potential match; ask owner to confirm a private detail.', source: 'demo' } },
      { id: 'demo-claim-2', itemId: 'demo-item-2', claimantName: 'Nisha Varma', claimantEmail: 'nisha.demo@campus.edu', verificationAnswer: 'Mine has a scratch near the lower edge.', status: 'pending', createdAt: ago(0, 3), assessment: { confidence: 0.8, note: 'Description contains a distinguishing feature; human confirmation required.', source: 'demo' } }
    ],
    matchReviews: [],
    notifications: [
      { id: 'demo-notif-1', title: 'Strong possible match', message: 'Your black earbuds report has a promising match near the library.', kind: 'match', read: false, createdAt: ago(0, 4), itemId: 'demo-item-1' },
      { id: 'demo-notif-2', title: 'New claim needs review', message: 'A student submitted a claim on Black earbuds case found.', kind: 'claim', read: false, createdAt: ago(0, 3), itemId: 'demo-item-2' },
      { id: 'demo-notif-3', title: 'Campus recovery pulse', message: 'Four report pairs are worth reviewing today.', kind: 'agent', read: true, createdAt: ago(0, 1), itemId: null }
    ],
    agentRuns: [
      { id: 'run-demo-1', agent: 'Visual Identification Agent', status: 'completed', summary: 'Identified an earbuds charging case and extracted 4 visible attributes.', source: 'demo', createdAt: ago(0, 5), durationMs: 620 },
      { id: 'run-demo-2', agent: 'Matchmaking Agent', status: 'completed', summary: 'Ranked 5 opposite-type reports; 2 candidates exceeded the review threshold.', source: 'demo', createdAt: ago(0, 5), durationMs: 340 },
      { id: 'run-demo-3', agent: 'Recovery Workflow Agent', status: 'completed', summary: 'Prepared student notification and kept the hand-off pending human review.', source: 'demo', createdAt: ago(0, 4), durationMs: 210 },
      { id: 'run-demo-4', agent: 'Claim Safety Agent', status: 'completed', summary: 'Flagged a claim for owner verification. No claim was auto-approved.', source: 'demo', createdAt: ago(0, 3), durationMs: 180 },
      { id: 'run-demo-5', agent: 'Campus Intelligence Agent', status: 'completed', summary: 'Library and student centre are the most active areas in the sample data.', source: 'demo', createdAt: ago(0, 1), durationMs: 270 }
    ]
  };
}

export function ensureDirectories() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

function normalizeStore(parsed) {
  return {
    items: Array.isArray(parsed.items) ? parsed.items : [],
    claims: Array.isArray(parsed.claims) ? parsed.claims : [],
    notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
    matchReviews: Array.isArray(parsed.matchReviews) ? parsed.matchReviews : [],
    agentRuns: Array.isArray(parsed.agentRuns) ? parsed.agentRuns : []
  };
}

export function loadStore() {
  ensureDirectories();
  if (!fs.existsSync(STORE_PATH)) {
    return createSeedStore();
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
    return normalizeStore(parsed);
  } catch (error) {
    console.error('The local data file could not be read. Starting with sample data.', error.message);
    return createSeedStore();
  }
}

export function getStorageInfo() {
  if (storageMode === 'ephemeral') {
    return { mode: 'ephemeral', label: 'Demo (temporary — set MONGODB_URI for persistence)' };
  }
  return { mode: 'mongodb', label: 'MongoDB' };
}

async function readOrInitializeMongoStore() {
  const existing = await storeCollection.findOne({ _id: STORE_DOCUMENT_ID });
  if (existing) return normalizeStore(existing);

  const initial = loadStore();
  await saveStore(initial);
  console.log('Initialized MongoDB from the local store or demo seed data.');
  return initial;
}

export async function connectStore() {
  ensureDirectories();
  const configuredUri = process.env.MONGODB_URI?.trim();

  // In serverless deployments (e.g. Vercel) without MONGODB_URI configured yet,
  // avoid hanging on 127.0.0.1:27017 and serve the seed dataset from /tmp.
  if (isServerless && !configuredUri) {
    storageMode = 'ephemeral';
    if (!ephemeralStore) {
      ephemeralStore = loadStore();
      if (!fs.existsSync(STORE_PATH)) {
        fs.writeFileSync(STORE_PATH, JSON.stringify(ephemeralStore, null, 2));
      }
    }
    return structuredClone(ephemeralStore);
  }

  storageMode = 'mongodb';
  if (storeCollection) {
    return readOrInitializeMongoStore();
  }
  if (connectPromise) {
    return connectPromise;
  }

  const uri = configuredUri || 'mongodb://127.0.0.1:27017/campusconnect';
  connectPromise = (async () => {
    const client = new MongoClient(uri, {
      serverSelectionTimeoutMS: isServerless ? 5000 : 30000
    });
    try {
      await client.connect();
      const database = client.db(process.env.MONGODB_DB_NAME || 'campusconnect');
      mongoClient = client;
      storeCollection = database.collection('applicationState');
      uploadsCollection = database.collection('uploads');
      return await readOrInitializeMongoStore();
    } catch (error) {
      await client.close().catch(() => {});
      mongoClient = null;
      storeCollection = null;
      uploadsCollection = null;
      throw error;
    } finally {
      connectPromise = null;
    }
  })();

  return connectPromise;
}

export function saveStore(store) {
  const snapshot = structuredClone(normalizeStore(store));
  if (storageMode === 'ephemeral') {
    ephemeralStore = snapshot;
    const save = saveQueue.then(() => {
      ensureDirectories();
      fs.writeFileSync(STORE_PATH, JSON.stringify(snapshot, null, 2));
    });
    saveQueue = save.catch(() => {});
    return save;
  }

  if (!storeCollection) throw new Error('MongoDB storage is not connected.');
  const save = saveQueue.then(() => storeCollection.replaceOne(
    { _id: STORE_DOCUMENT_ID },
    { _id: STORE_DOCUMENT_ID, ...snapshot },
    { upsert: true }
  ));
  saveQueue = save.catch(() => {});
  return save;
}

function sanitizeUploadName(filename) {
  const raw = String(filename || '');
  const safeName = path.basename(raw);
  if (!safeName || safeName !== raw || safeName === '.' || safeName === '..') {
    return null;
  }
  return safeName;
}

export async function saveUpload(filename, buffer, contentType) {
  const safeName = sanitizeUploadName(filename);
  if (!safeName) throw new Error('Invalid upload filename.');

  ensureDirectories();
  fs.writeFileSync(path.join(UPLOAD_DIR, safeName), buffer);
  if (uploadsCollection) {
    await uploadsCollection.replaceOne(
      { _id: safeName },
      { _id: safeName, contentType: contentType || 'application/octet-stream', data: buffer, createdAt: new Date() },
      { upsert: true }
    );
  }
}

export async function readUpload(filename) {
  const safeName = sanitizeUploadName(filename);
  if (!safeName) return null;

  const diskPath = path.join(UPLOAD_DIR, safeName);
  if (fs.existsSync(diskPath)) {
    const ext = path.extname(safeName).toLowerCase();
    return {
      buffer: fs.readFileSync(diskPath),
      contentType: MIME_BY_EXT[ext] || 'application/octet-stream'
    };
  }

  if (uploadsCollection) {
    const doc = await uploadsCollection.findOne({ _id: safeName });
    if (doc?.data) {
      const buffer = Buffer.isBuffer(doc.data)
        ? doc.data
        : Buffer.from(doc.data.buffer || doc.data);
      return {
        buffer,
        contentType: doc.contentType || MIME_BY_EXT[path.extname(safeName).toLowerCase()] || 'application/octet-stream'
      };
    }
  }

  return null;
}

export async function deleteUpload(filename) {
  const safeName = sanitizeUploadName(filename);
  if (!safeName) return;

  const diskPath = path.join(UPLOAD_DIR, safeName);
  if (fs.existsSync(diskPath)) {
    fs.unlinkSync(diskPath);
  }
  if (uploadsCollection) {
    await uploadsCollection.deleteOne({ _id: safeName });
  }
}

export async function closeStore() {
  ephemeralStore = null;
  connectPromise = null;
  if (mongoClient) {
    await mongoClient.close();
    mongoClient = null;
    storeCollection = null;
    uploadsCollection = null;
  }
}
