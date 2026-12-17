const http = require('http');
const fs = require('fs');
const path = require('path');
const { MongoClient, ObjectId } = require('mongodb');

const root = __dirname;
const port = Number(process.env.PORT) || 8000;
const mongoUri = process.env.MONGODB_URI;
const databaseName = process.env.MONGODB_DATABASE || 'Demomantissa';
const collections = {
  prayerRequests: 'prayerRequests',
  announcements: 'announcements',
  directory: 'directory',
  sermonsEvents: 'sermonsEvents'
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

async function handleApi(req, res, url) {
  if (!db) return sendJson(res, 503, { error: 'MongoDB is not configured or unavailable' });

  const parts = url.pathname.split('/').filter(Boolean);
  const collectionName = parts[1];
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
