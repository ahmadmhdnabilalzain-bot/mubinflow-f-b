import { type Database, withSystem } from '../../../platform/db.ts'

/** Says that these companies were made to show the product. Only the demo seed does this. */
export async function markAsDemo(db: Database, companyIds: readonly string[]): Promise<void> {
  if (companyIds.length === 0) return
  await withSystem(db, (tx) =>
    tx.updateTable('identity.company').set({ demo: true }).where('id', 'in', companyIds).execute(),
  )
}

export const allCompanyIds = async (db: Database): Promise<string[]> =>
  (await withSystem(db, (tx) => tx.selectFrom('identity.company').select('id').execute())).map((c) => c.id)

/** Which of these addresses somebody signs in with. */
export async function accountsThere(db: Database, emails: readonly string[]): Promise<Set<string>> {
  const rows = await withSystem(db, (tx) =>
    tx.selectFrom('identity.appUser').select('email').where('email', 'in', emails).execute(),
  )
  return new Set(rows.flatMap((r) => (r.email ? [r.email] : [])))
}
