import { sql } from 'kysely'
import type { Database } from '../../../platform/db.ts'
import { AppError } from '../../../platform/errors.ts'

const WINDOW_MINUTES = 15
const MAX_FAILURES = 8

/** One thing that is being guessed at, and how much guessing it takes. */
export interface Guarded {
  subject: string
  /** Wrong tries allowed in 15 minutes. */
  max?: number
  /** Wrong tries allowed in 24 hours. For short secrets such as PINs, which patience alone would find. */
  day?: number
}

/**
 * Counts one try before the secret is looked at, so that tries sent all at once cannot all slip under the limit.
 * Runs in a transaction of its own, so that a rollback cannot hide it. Call forgive() when the try was right.
 */
export async function attempt(db: Database, guarded: Guarded[], now: Date): Promise<string[]> {
  return db.transaction().execute(async (tx) => {
    const ids: string[] = []
    // Always in the same order, so that two requests cannot wait for each other.
    for (const { subject, max = MAX_FAILURES, day } of [...guarded].sort((a, b) =>
      a.subject.localeCompare(b.subject),
    )) {
      await sql`select pg_advisory_xact_lock(hashtextextended(${`guess:${subject}`}, 0))`.execute(tx)
      const since = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString()
      await tx
        .deleteFrom('identity.loginAttempt')
        .where('subject', '=', subject)
        .where('at', '<=', since(24 * 60))
        .execute()
      const { recent, today } = await tx
        .selectFrom('identity.loginAttempt')
        .select([
          sql<number>`count(*) filter (where at > ${since(WINDOW_MINUTES)})`.as('recent'),
          sql<number>`count(*)`.as('today'),
        ])
        .where('subject', '=', subject)
        .executeTakeFirstOrThrow()
      if (recent >= max) {
        throw new AppError(
          429,
          'too_many_attempts',
          `Too many attempts. Try again in ${WINDOW_MINUTES} minutes.`,
        )
      }
      if (day !== undefined && today >= day) {
        throw new AppError(429, 'locked_for_today', 'Too many wrong attempts. Try again tomorrow.')
      }
      const row = await tx
        .insertInto('identity.loginAttempt')
        .values({ subject, at: now.toISOString() })
        .returning('id')
        .executeTakeFirstOrThrow()
      ids.push(row.id)
    }
    return ids
  })
}

/** The try was right after all: it does not count. */
export async function forgive(db: Database, ids: string[]): Promise<void> {
  await db.deleteFrom('identity.loginAttempt').where('id', 'in', ids).execute()
}

export async function clearFailures(db: Database, subject: string): Promise<void> {
  await db.deleteFrom('identity.loginAttempt').where('subject', '=', subject).execute()
}
