import { type Kysely, sql } from 'kysely';

export const up = async <T>(db: Kysely<T>) => {
  await sql`
    ALTER TABLE config ADD COLUMN public_rate_limit_seconds INTEGER NOT NULL DEFAULT 300
    CHECK(public_rate_limit_seconds >= 0 AND public_rate_limit_seconds <= 3600)
  `.execute(db);
};

export const down = async <T>(db: Kysely<T>) => {
  await sql`ALTER TABLE config DROP COLUMN public_rate_limit_seconds`.execute(db);
};
