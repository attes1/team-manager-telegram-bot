import { type Kysely, sql } from 'kysely';

export const up = async <T>(db: Kysely<T>) => {
  await sql`
    ALTER TABLE config ADD COLUMN public_command_menu TEXT NOT NULL DEFAULT 'on'
    CHECK(public_command_menu IN ('on', 'off'))
  `.execute(db);
};

export const down = async <T>(db: Kysely<T>) => {
  await sql`ALTER TABLE config DROP COLUMN public_command_menu`.execute(db);
};
