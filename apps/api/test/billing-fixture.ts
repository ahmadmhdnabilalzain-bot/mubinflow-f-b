import { sql } from 'kysely'
import { withSystem } from '../src/platform/db.ts'
import type { Services } from '../src/platform/services.ts'

/** Makes the next invoice of a customer due today, as if its free days had just ended. */
export const endFreeDays = (services: Services, companyId: string) =>
  withSystem(services.db, (tx) =>
    sql`update operator.subscription set billed_through = current_date - 1 where company_id = ${companyId}`.execute(
      tx,
    ),
  )
