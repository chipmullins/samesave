// Handles the signed upload/download links made by storageService (local
// development only; with S3 the links go straight to Amazon instead).
// The signature in the link is the permission, so no login header is needed.
const storage = require('../services/storageService');
const { HttpError } = require('../middleware/errors');

async function put(req, res) {
  const { key, expires, sig } = req.query;
  storage.checkLink({ op: 'put', key, expires, sig });
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw new HttpError(400, 'Empty upload');
  await storage.writeObject(key, req.body);
  res.status(204).end();
}

async function get(req, res) {
  const { key, expires, sig } = req.query;
  storage.checkLink({ op: 'get', key, expires, sig });
  if ((await storage.objectSize(key)) === null) throw new HttpError(404, 'File not found');
  res.type('application/zip').sendFile(storage.filePath(key));
}

module.exports = { put, get };
