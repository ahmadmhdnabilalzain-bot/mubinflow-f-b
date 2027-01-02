import { sql } from 'kysely'

/** The same on every server and every run, so that counting something twice is impossible. */
export const stableId = (...parts: string[]) =>
  sql<string>`platform.stable_id(${sql.join(parts.map((p) => sql`${p}::text`))})`
