const { MongoClient } = require('mongodb');

let cachedClient;
let cachedDb;

const collections = {
  prayerRequests: 'prayerRequests',
  announcements: 'announcements',
  directory: 'directory',
  sermonsEvents: 'sermonsEvents'
};

async function getDatabase() {
  if (cachedDb) return cachedDb;
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is not configured');
  cachedClient = cachedClient || new MongoClient(uri);
  await cachedClient.connect();
  cachedDb = cachedClient.db(process.env.MONGODB_DATABASE || 'Demomantissa');
  return cachedDb;
}

async function readJson(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  let body = '';
  for await (const chunk of req) body += chunk;
  return body ? JSON.parse(body) : {};
}

function sendJson(res, status, value) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(value));
}

module.exports = async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const parts = url.pathname.split('/').filter(Boolean);
    const collectionKey = parts[1];
    if (!Object.prototype.hasOwnProperty.call(collections, collectionKey)) {
      sendJson(res, 404, { error: 'Unknown collection' });
      return;
    }
    const db = await getDatabase();
    const collection = db.collection(collections[collectionKey]);

    if (req.method === 'GET') {
      const items = await collection.find({}).sort({ createdAt: -1, _id: -1 }).limit(200).toArray();
      sendJson(res, 200, items);
      return;
    }
    if (req.method === 'POST') {
      const body = await readJson(req);
      const document = { ...body, createdAt: new Date() };
      const result = await collection.insertOne(document);
      sendJson(res, 201, { _id: result.insertedId.toString(), ...document });
      return;
    }
    sendJson(res, 405, { error: 'Method not allowed' });
  } catch (error) {
    sendJson(res, 500, { error: error.message });
  }
};
