import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server-core';

function installedMongod() {
  if (process.env.MONGOMS_SYSTEM_BINARY) return process.env.MONGOMS_SYSTEM_BINARY;
  const root = 'C:/Program Files/MongoDB/Server';
  const windows = fs.existsSync(root) ? fs.readdirSync(root).sort().reverse().map((v) => `${root}/${v}/bin/mongod.exe`) : [];
  return [...windows, '/usr/bin/mongod', '/usr/local/bin/mongod', '/opt/homebrew/bin/mongod'].find(fs.existsSync);
}

// Always the same folder for a port, emptied at the start. On Windows the tests are ended without a chance to
// clean up, and a new folder each time would leave 200 MB behind on every run.
const FOLDER = fileURLToPath(new URL(`../node_modules/.cache/e2e-mongo-${process.env.E2E_API_PORT ?? 'tests'}`, import.meta.url));

/** Starts a private, temporary MongoDB. It never touches a database you already run. */
export function startTemporaryMongo() {
  fs.rmSync(FOLDER, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  fs.mkdirSync(FOLDER, { recursive: true });
  const systemBinary = installedMongod(); // otherwise one is downloaded
  return MongoMemoryServer.create({
    binary: { ...(systemBinary ? { systemBinary } : {}), checkMD5: false },
    instance: { storageEngine: 'wiredTiger', dbPath: FOLDER },
  });
}
