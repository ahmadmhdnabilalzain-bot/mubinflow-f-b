import type { Buyer } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { houseAccountCompanies } from '../../ledger/index.ts'

/**
 * Who the till has dealt with: accounts that pay later first, then companies on earlier invoices, newest details first.
 * A venue server knows its own branch's invoices.
 */
export async function knownBuyers(ctx: Ctx, search: string): Promise<Buyer[]> {
  const like = `%${search.replace(/[\\%_]/g, '\\$&')}%`
  const { rows } = await sql<{ buyer: Buyer }>`
    select buyer from tax.invoice
     where buyer is not null and (buyer ->> 'name' ilike ${like} or buyer ->> 'trn' like ${like})
     order by issued_at desc
     limit 200`.execute(ctx.tx)
  const found = new Map<string, Buyer>()
  for (const buyer of [...(await houseAccountCompanies(ctx, search)), ...rows.map((r) => r.buyer)]) {
    const key = buyer.trn || buyer.name.trim().toLowerCase()
    const known = found.get(key)
    // An account entered without an address takes it from the last invoice.
    if (!known) found.set(key, buyer)
    else if (!known.address && buyer.address) {
      found.set(key, { ...known, address: buyer.address, emirate: buyer.emirate })
    }
  }
  return [...found.values()].slice(0, 8)
}
