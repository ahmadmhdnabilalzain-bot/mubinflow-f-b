import type { Tx } from '../../../platform/db.ts'

/** The companies that write invoices for selling the system: the seller's own, and each reseller's. */
export async function sellerCompanies(tx: Tx): Promise<string[]> {
  const own = await tx.selectFrom('operator.business').select('sellerCompanyId').execute()
  const resellers = await tx.selectFrom('operator.reseller').select('sellerCompanyId').execute()
  return [...own, ...resellers].flatMap((r) => (r.sellerCompanyId ? [r.sellerCompanyId] : []))
}
