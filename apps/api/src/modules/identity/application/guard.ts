import type { Database } from '../../../platform/db.ts'
import { AppError } from '../../../platform/errors.ts'

const WINDOW_MINUTES = 15
const MAX_FAILURES = 8

/**
 * Slows down guessing. Failures are written outside the request's own transaction, so a rollback cannot hide them:
 * noteFailure takes `services.aside`. The other two take the transaction, where there is one.
 */
export async function refuseIfGuessing(db: Database, subject: string, now: Date): Promise<void> {
  const since = new Date(now.getTime() - WINDOW_MINUTES * 60_000).toISOString()
  const { count } = await db
    .selectFrom('identity.loginAttempt')
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .where('subject', '=', subject)
    .where('at', '>', since)
    .executeTakeFirstOrThrow()
  if (count >= MAX_FAILURES) {
    throw new AppError(429, 'too_many_attempts', `Too many attempts. Try again in ${WINDOW_MINUTES} minutes.`)
  }
}

export async function noteFailure(db: Database, subject: string, now: Date): Promise<void> {
  await db.insertInto('identity.loginAttempt').values({ subject, at: now.toISOString() }).execute()
}

export async function clearFailures(db: Database, subject: string): Promise<void> {
  await db.deleteFrom('identity.loginAttempt').where('subject', '=', subject).execute()
}
