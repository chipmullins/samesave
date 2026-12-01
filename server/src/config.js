// Reads settings from environment variables (or a .env file) in one place,
// so the rest of the code never touches process.env directly.
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const isTest = process.env.NODE_ENV === 'test';

function required(name, fallback) {
  const value = process.env[name] ?? fallback;
  if (value === undefined) throw new Error(`Missing environment variable ${name}`);
  return value;
}

module.exports = {
  port: Number(process.env.PORT || 4000),
  // Tests use their own database so they can wipe it freely.
  databaseUrl: isTest
    ? required('TEST_DATABASE_URL', 'postgres://samesave:samesave@localhost:5432/samesave_test')
    : required('DATABASE_URL'),
  jwtSecret: required('JWT_SECRET', isTest ? 'test-secret' : undefined),
  // Secret used to sign upload/download links for the local storage driver.
  storageSecret: required('STORAGE_SECRET', isTest ? 'test-storage-secret' : undefined),
  storageDir: process.env.STORAGE_DIR || path.join(__dirname, '..', 'storage-data'),
  publicUrl: process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 4000}`,
  // How long a "playing on this device" lease lasts without a heartbeat.
  leaseSeconds: Number(process.env.LEASE_SECONDS || 120),
  maxUploadBytes: Number(process.env.MAX_UPLOAD_BYTES || 1024 * 1024 * 1024), // 1 GB
};
