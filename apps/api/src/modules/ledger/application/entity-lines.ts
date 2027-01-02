import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { entityAt, listBranchEntities, listLegalEntities } from '../../identity/index.ts'

/**
 * Which lines belong to some of the companies: those that name one of them, and else those of the branches that were
 * theirs on the day of the line. Lines that name none and have no branch belong to the company itself.
 */
export async function ofEntityLines(ctx: Ctx, ids: readonly string[], line: string) {
  const moves = JSON.stringify(await listBranchEntities(ctx))
  return sql<boolean>`coalesce(${sql.ref(`${line}.forEntityId`)}::text, (
      select m.value ->> 'entityId' from jsonb_array_elements(${moves}::jsonb) m
       where m.value ->> 'branchId' = ${sql.ref(`${line}.forBranchId`)}::text
         and m.value ->> 'from' <= ${sql.ref(`${line}.date`)}::text
       order by m.value ->> 'from' desc limit 1), ${ctx.companyId}::text) = any(${[...ids]}::text[])`
}

/** What one company has of a sum that paid for several. */
export interface CompanyShare {
  /** Left out for the business itself, which lines without a branch belong to anyway. */
  entityId: string | undefined
  fils: number
}

/** Adds up amounts by the company of the branch and day each came from. */
export async function byCompany(
  ctx: Ctx,
  parts: readonly { branchId: string | null; date: string; fils: number }[],
): Promise<CompanyShare[]> {
  const shares = new Map<string, number>()
  const one = (await listLegalEntities(ctx)).length === 1
  for (const p of parts) {
    const id = one ? ctx.companyId : (await entityAt(ctx, p.branchId, p.date)).id
    shares.set(id, (shares.get(id) ?? 0) + p.fils)
  }
  return [...shares].map(([id, fils]) => ({ entityId: id === ctx.companyId ? undefined : id, fils }))
}
