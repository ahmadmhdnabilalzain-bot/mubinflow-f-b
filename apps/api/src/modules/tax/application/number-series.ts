import type { Ctx } from '../../../platform/context.ts'

/** The branch's own prefix, so numbers stay unique across branches and servers. */
async function prefixOf(ctx: Ctx): Promise<string> {
  const find = () =>
    ctx.tx
      .selectFrom('tax.numberSeries')
      .select('prefix')
      .where('branchId', '=', ctx.branch)
      .executeTakeFirst()
  const existing = await find()
  if (existing) return existing.prefix
  await ctx.lock('tax.number_series')
  const again = await find()
  if (again) return again.prefix
  const { count } = await ctx.tx
    .selectFrom('tax.numberSeries')
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .executeTakeFirstOrThrow()
  const prefix = `B${Number(count) + 1}`
  await ctx.tx
    .insertInto('tax.numberSeries')
    .values({ id: ctx.newId(), companyId: ctx.companyId, branchId: ctx.branch, prefix })
    .execute()
  return prefix
}

/** Document numbers such as B1-000042 and B1-CN-000007. Given inside the transaction, so there are no gaps. */
export async function nextDocumentNumber(ctx: Ctx, document: 'invoice' | 'credit_note'): Promise<string> {
  const prefix = await prefixOf(ctx)
  const number = String(await ctx.nextNumber(`tax.${document}`)).padStart(6, '0')
  return document === 'invoice' ? `${prefix}-${number}` : `${prefix}-CN-${number}`
}
