import Database from 'better-sqlite3';
import { CamelCasePlugin, Kysely, SqliteDialect } from 'kysely';
import { env } from '../env';
import type { DB } from '../types/db';

export const sqlite = new Database(env.DB_PATH);

const dialect = new SqliteDialect({
  database: sqlite,
});

export const db = new Kysely<DB>({
  dialect,
  plugins: [new CamelCasePlugin()],
});
