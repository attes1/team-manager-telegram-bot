import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

import Database from 'better-sqlite3';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { backUp, bucketFromEnv } from '@/db/backup';

const ENV = {
  BACKUP_ENDPOINT: 'https://t3.storageapi.dev',
  BACKUP_BUCKET: 'backups-abc123',
  BACKUP_REGION: 'auto',
  BACKUP_ACCESS_KEY_ID: 'key-id',
  BACKUP_SECRET_ACCESS_KEY: 'secret',
};

const folder = () => mkdtempSync(join(tmpdir(), 'backup-spec-'));

function bucket(status = 200) {
  const uploads: Request[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    uploads.push(request);
    return new Response(null, { status });
  });
  const configured = bucketFromEnv(ENV);
  if (!configured) {
    throw new Error('The test bucket is not configured');
  }
  return { bucket: configured, uploads };
}

function spots(count: number) {
  const db = new Database(join(folder(), 'app.db'));
  db.exec('CREATE TABLE spots (id INTEGER PRIMARY KEY, notes TEXT)');
  const insert = db.prepare('INSERT INTO spots (notes) VALUES (?)');
  // One transaction, as each would otherwise wait for the disk
  db.transaction(() => Array.from({ length: count }, (_, i) => insert.run(`spot ${i}`)))();
  return db;
}

async function restoredNotes(upload: Request) {
  const file = join(folder(), 'restored.db');
  writeFileSync(file, gunzipSync(await upload.arrayBuffer()));
  return new Database(file).prepare('SELECT notes FROM spots').pluck().all();
}

// SQLite copies a few pages at a time, between real timers
vi.useRealTimers();

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('backUp', () => {
  it('uploads a gzipped copy that opens as the same database', async () => {
    const { bucket: target, uploads } = bucket();

    const { key } = await backUp(spots(3), target);

    expect(key).toMatch(/^db\/\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d{3}Z\.sqlite\.gz$/);
    expect(uploads.map(({ method, url }) => `${method} ${url}`)).toEqual([
      `PUT https://backups-abc123.t3.storageapi.dev/${key}`,
    ]);
    expect(await Promise.all(uploads.map(restoredNotes))).toEqual([['spot 0', 'spot 1', 'spot 2']]);
  });

  it('fails when the bucket refuses the copy', async () => {
    await expect(backUp(spots(1), bucket(403).bucket)).rejects.toThrow(/refused db\/.+: 403/);
  });

  it.each([200, 403])('leaves no copy on the disk when the bucket answers %i', async (status) => {
    const db = spots(1);
    const temporary = folder();
    vi.stubEnv('TMPDIR', temporary);

    await Promise.allSettled([backUp(db, bucket(status).bucket)]);

    expect(readdirSync(temporary)).toEqual([]);
  });

  it('uploads nothing from an empty database', async () => {
    const { bucket: target, uploads } = bucket();

    await expect(backUp(new Database(':memory:'), target)).rejects.toThrow('empty');
    expect(uploads).toEqual([]);
  });

  it('uploads nothing from a damaged database', async () => {
    const { bucket: target, uploads } = bucket();
    const db = spots(2000);
    db.exec('CREATE INDEX spots_notes ON spots (notes)');
    // An index that no longer matches its rows: every page still reads, and only the check notices
    db.unsafeMode();
    db.pragma('writable_schema = ON');
    db.exec(
      "UPDATE sqlite_master SET sql = 'CREATE INDEX spots_notes ON spots (id)' WHERE name = 'spots_notes'",
    );

    await expect(backUp(db, target)).rejects.toThrow('damaged');
    expect(uploads).toEqual([]);
  });
});

it.each(Object.keys(ENV))('has no bucket without %s', (name) => {
  expect(bucketFromEnv({ ...ENV, [name]: undefined })).toBeUndefined();
});
