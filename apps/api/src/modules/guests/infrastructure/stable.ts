import { sql } from 'kysely'

/** The same id on every server for the same thing, so that making it twice makes one row. */
export const stableId = (...parts: string[]) =>
  sql<string>`platform.stable_id(${sql.join(parts.map((part) => sql`${part}::text`))})`
