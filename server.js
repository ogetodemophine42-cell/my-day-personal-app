const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { MongoClient, ObjectId } = require('mongodb');

const root = __dirname;
const port = Number(process.env.PORT) || 8000;
const mongoUri = process.env.MONGODB_URI;
const databaseName = process.env.MONGODB_DATABASE || 'Demomantissa';
const collections = {
  prayerRequests: 'prayerRequests',
  announcements: 'announcements',
  directory: 'directory',
  sermonsEvents: 'sermonsEvents',
  personalApp: 'personalApp'
};
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml'
};

let client;
let db;

const sessionCookieName = 'my_day_session';
const sessionLifetimeMs = 30 * 24 * 60 * 60 * 1000;

async function connectMongo() {
  if (!mongoUri) throw new Error('MONGODB_URI is not configured');
  client = new MongoClient(mongoUri);
  await client.connect();
  db = client.db(databaseName);
}

function sendJson(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}

async function readJson(req) {
  let body = '';
  for await (const chunk of req) body += chunk;
  if (!body) return {};
  return JSON.parse(body);
}

function parseCookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map(part => part.trim().split('=')).filter(pair => pair[0]).map(pair => [pair[0], decodeURIComponent(pair.slice(1).join('='))]));
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, expected] = String(stored || '').split(':');
  if (!salt || !expected) return false;
  const actual = crypto.scryptSync(password, salt, 64);
  const expectedBuffer = Buffer.from(expected, 'hex');
  return expectedBuffer.length === actual.length && crypto.timingSafeEqual(actual, expectedBuffer);
}

function cookieToken(req) {
  return parseCookies(req)[sessionCookieName];
}

function sessionTokenHash(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

async function currentUser(req) {
  const token = cookieToken(req);
  if (!token || !db) return null;
  const session = await db.collection('sessions').findOne({ tokenHash: sessionTokenHash(token), expiresAt: { $gt: new Date() } });
  if (!session) return null;
  return db.collection('users').findOne({ _id: session.userId });
}

async function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  await db.collection('sessions').insertOne({
    tokenHash: sessionTokenHash(token),
    userId,
    expiresAt: new Date(Date.now() + sessionLifetimeMs),
    createdAt: new Date()
  });
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${sessionCookieName}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(sessionLifetimeMs / 1000)}${secure}`);
}

async function handleAuth(req, res, url) {
  if (!db) return sendJson(res, 503, { error: 'MongoDB is not configured or unavailable' });
  const users = db.collection('users');
  const sessions = db.collection('sessions');

  if (url.pathname === '/api/auth/me') {
    const user = await currentUser(req);
    return sendJson(res, 200, user ? { id: user._id.toString(), email: user.email } : null);
  }

  if (req.method === 'POST' && url.pathname === '/api/auth/logout') {
    const token = cookieToken(req);
    if (token) await sessions.deleteOne({ tokenHash: sessionTokenHash(token) });
    res.setHeader('Set-Cookie', `${sessionCookieName}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method !== 'POST' || !['/api/auth/register', '/api/auth/login'].includes(url.pathname)) return false;
  const body = await readJson(req);
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return sendJson(res, 400, { error: 'A valid email is required' });
  if (password.length < 8) return sendJson(res, 400, { error: 'Password must be at least 8 characters' });

  if (url.pathname === '/api/auth/register') {
    if (await users.findOne({ email })) return sendJson(res, 409, { error: 'An account with that email already exists' });
    const result = await users.insertOne({ email, passwordHash: hashPassword(password), createdAt: new Date() });
    await createSession(res, result.insertedId);
    return sendJson(res, 201, { id: result.insertedId.toString(), email });
  }

  const user = await users.findOne({ email });
  if (!user || !verifyPassword(password, user.passwordHash)) return sendJson(res, 401, { error: 'Invalid email or password' });
  await createSession(res, user._id);
  return sendJson(res, 200, { id: user._id.toString(), email: user.email });
}

async function handleApi(req, res, url) {
  if (!db) return sendJson(res, 503, { error: 'MongoDB is not configured or unavailable' });

  if (url.pathname.startsWith('/api/auth/')) {
    const handled = await handleAuth(req, res, url);
    if (handled !== false) return;
  }

  const parts = url.pathname.split('/').filter(Boolean);
  const collectionName = parts[1];
  if (collectionName === 'personalApp') {
    const user = await currentUser(req);
    if (!user) return sendJson(res, 401, { error: 'Sign in required' });
    const collection = db.collection(collections.personalApp);
    if (req.method === 'GET') {
      const snapshot = await collection.findOne({ userId: user._id });
      return sendJson(res, 200, snapshot ? snapshot.data || {} : {});
    }
    if (req.method === 'POST') {
      const body = await readJson(req);
      await collection.updateOne(
        { userId: user._id },
        { $set: { userId: user._id, data: body, updatedAt: new Date() } },
        { upsert: true }
      );
      return sendJson(res, 200, body);
    }
  }
  if (!Object.prototype.hasOwnProperty.call(collections, collectionName)) {
    return sendJson(res, 404, { error: 'Unknown collection' });
  }

  const collection = db.collection(collections[collectionName]);
  if (req.method === 'GET') {
    const items = await collection.find({}).sort({ createdAt: -1, _id: -1 }).limit(200).toArray();
    return sendJson(res, 200, items);
  }

  if (req.method === 'POST') {
    const body = await readJson(req);
    const document = { ...body, createdAt: new Date() };
    const result = await collection.insertOne(document);
    return sendJson(res, 201, { _id: result.insertedId.toString(), ...document });
  }

  return sendJson(res, 405, { error: 'Method not allowed' });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
      return;
    }

    let requestPath = decodeURIComponent(url.pathname);
    if (requestPath === '/') requestPath = '/index.html';
    requestPath = requestPath.replace(/^\/+/, '');
    const filePath = path.resolve(root, requestPath);
    if (filePath !== root && !filePath.startsWith(root + path.sep)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    fs.readFile(filePath, (error, data) => {
      if (error) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': types[path.extname(filePath).toLowerCase()] || 'application/octet-stream' });
      res.end(data);
    });
  } catch (error) {
    sendJson(res, error instanceof SyntaxError ? 400 : 500, { error: error.message });
  }
});

connectMongo().catch(error => console.error(`MongoDB connection failed: ${error.message}`));

server.listen(port, '0.0.0.0', () => {
  console.log(`Mantissa running on port ${port}`);
  console.log(`Local browser: http://127.0.0.1:${port}`);
  console.log(`Database: ${databaseName}`);
});

process.on('SIGINT', async () => {
  if (client) await client.close();
  server.close(() => process.exit(0));
});
