import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';

import { AwsClient } from 'aws4fetch';
import Database from 'better-sqlite3';

/** The bucket for the copies, or undefined where it isn't set up: dev, tests and CI */
export function bucketFromEnv(env: NodeJS.ProcessEnv = process.env) {
  const { BACKUP_ENDPOINT, BACKUP_BUCKET, BACKUP_REGION } = env;
  const { BACKUP_ACCESS_KEY_ID: accessKeyId, BACKUP_SECRET_ACCESS_KEY: secretAccessKey } = env;
  if (!BACKUP_ENDPOINT || !BACKUP_BUCKET || !BACKUP_REGION || !accessKeyId || !secretAccessKey) {
    return undefined;
  }
  return {
    client: new AwsClient({ accessKeyId, secretAccessKey, region: BACKUP_REGION, service: 's3' }),
    url: `https://${BACKUP_BUCKET}.${new URL(BACKUP_ENDPOINT).host}`,
  };
}

type Bucket = NonNullable<ReturnType<typeof bucketFromEnv>>;

/** Puts a checked, gzipped copy of the database in the bucket. The app can go on using it meanwhile. */
export async function backUp(db: Database.Database, { client, url }: Bucket) {
  const folder = await mkdtemp(join(tmpdir(), 'backup-'));
  try {
    const file = join(folder, 'copy.db');
    await db.backup(file);
    check(file);
    // shortcut: holds the whole copy in memory, stream it if the database grows to hundreds of MB
    const body = await promisify(gzip)(await readFile(file));
    const key = `db/${new Date().toISOString().replaceAll(':', '-')}.sqlite.gz`;
    const response = await client.fetch(`${url}/${key}`, { method: 'PUT', body });
    if (!response.ok) {
      throw new Error(`The bucket refused ${key}: ${response.status}`);
    }
    return { key, bytes: body.length };
  } finally {
    await rm(folder, { recursive: true });
  }
}

function check(file: string) {
  const copy = new Database(file);
  try {
    if (copy.pragma('integrity_check', { simple: true }) !== 'ok') {
      throw new Error('The copy of the database is damaged');
    }
    if (!copy.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table'").get()) {
      throw new Error('The copy of the database is empty');
    }
  } finally {
    copy.close();
  }
}
