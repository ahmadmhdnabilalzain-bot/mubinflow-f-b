import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'

/** The same id for the same thing on every server of the company. */
export async function stableId(ctx: Ctx, ...parts: string[]): Promise<string> {
  const { rows } = await sql<{ id: string }>`select platform.stable_id(${ctx.companyId}::text, ${sql.join(
    parts.map((p) => sql`${p}::text`),
  )}) as id`.execute(ctx.tx)
  return (rows[0] as { id: string }).id
}
