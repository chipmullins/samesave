// What each request body must look like. Routes pass these to validate().
const { z } = require('zod');

const sha256 = z.string().regex(/^[0-9a-f]{64}$/, 'Must be a sha256 hex string');

module.exports = {
  credentials: z.object({
    email: z.email().max(254).transform((e) => e.toLowerCase()),
    password: z.string().min(8, 'Use at least 8 characters').max(200),
  }),
  newDevice: z.object({
    name: z.string().trim().min(1).max(60),
    platform: z.enum(['windows', 'macos', 'linux']),
  }),
  renameDevice: z.object({
    name: z.string().trim().min(1).max(60),
  }),
  newGame: z.object({
    name: z.string().trim().min(1).max(120),
    manifestKey: z.string().max(200).optional(),
  }),
  updateGame: z.object({
    archived: z.boolean(),
  }),
  newVersion: z.object({
    // null when this is the game's very first upload
    expectedParentId: z.uuid().nullable(),
    contentHash: sha256,
    storageKey: z.string().max(200),
    resolvedConflict: z.boolean().optional(),
  }),
  setBase: z.object({
    versionId: z.uuid(),
  }),
  lease: z.object({
    force: z.boolean().optional(),
  }),
};
