import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { listBranchEntities } from '../../identity/index.ts'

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
