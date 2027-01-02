import type { Ctx } from '../../../platform/context.ts'
import { branchesRunHere } from '../../../platform/responsibility.ts'
import { entityAt } from '../../identity/index.ts'
import { ofEntities, stored } from './scope.ts'

/**
 * The branch's own prefix, so numbers stay unique across branches and servers. Given out in one place only: the cloud
 * reserves it before a venue server takes over, because two servers that cannot see each other could choose the same.
 * A branch has one for each of the companies it has belonged to; entity is the one of today when none is given.
 */
export async function reserveSeries(ctx: Ctx, branchId: string, entity?: { id: string }): Promise<string> {
  const entityId = stored(ctx, entity ?? (await entityAt(ctx, branchId)))
  const find = () =>
    ctx.tx
      .selectFrom('tax.numberSeries')
      .select('prefix')
      .where('branchId', '=', branchId)
      .where(ofEntities(ctx, 'legalEntityId', [entityId ?? ctx.companyId]))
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
    .values({ id: ctx.newId(), companyId: ctx.companyId, branchId, legalEntityId: entityId, prefix })
    .execute()
  return prefix
}

/** Document numbers such as B1-000042 and B1-CN-000007. Given inside the transaction, so there are no gaps. */
export async function nextDocumentNumber(
  ctx: Ctx,
  document: 'invoice' | 'credit_note',
  entity: { id: string },
): Promise<string> {
  const prefix = await reserveSeries(ctx, ctx.branch, entity)
  const own = stored(ctx, entity)
  const counter = own ? `tax.${document}.${own}` : `tax.${document}`
  const number = String(await ctx.nextNumber(counter)).padStart(6, '0')
  return document === 'invoice' ? `${prefix}-${number}` : `${prefix}-CN-${number}`
}

/**
 * After a backup was put back, sales made since then are unknown here, but guests hold their invoices. So every branch
 * goes on with a new prefix. It carries the time, because the same backup can be put back twice: B1R2701312205.
 */
export async function startSeriesAfterRestore(ctx: Ctx): Promise<void> {
  const here = await branchesRunHere(ctx)
  if (here.length === 0) return
  const stamp = ctx.now.toISOString().replace(/\D/g, '').slice(2, 12)
  const all = await ctx.tx
    .selectFrom('tax.numberSeries')
    .select(['id', 'prefix'])
    .where('branchId', 'in', here)
    .forUpdate()
    .execute()
  for (const { id, prefix } of all) {
    const base = prefix.replace(/R\d{10}[A-Z]*$/, '')
    await ctx.tx
      .updateTable('tax.numberSeries')
      .set({ prefix: `${base}R${stamp}` })
      .where('id', '=', id)
      .execute()
  }
}

/** Changes the branch's prefixes, for when a lost server may have used numbers nobody here knows about. */
export async function startNewSeries(ctx: Ctx, branchId: string): Promise<void> {
  const all = await ctx.tx
    .selectFrom('tax.numberSeries')
    .select(['id', 'prefix'])
    .where('branchId', '=', branchId)
    .forUpdate()
    .execute()
  for (const current of all) {
    // B1, B1A, B1B ... B1Z, B1AA.
    const [, base = current.prefix, letters = ''] = /^(.*?\d)([A-Z]*)$/.exec(current.prefix) ?? []
    const next = letters.endsWith('Z') || !letters ? `${letters.replace(/Z$/, 'A')}A` : nextLetter(letters)
    await ctx.tx
      .updateTable('tax.numberSeries')
      .set({ prefix: `${base}${next}` })
      .where('id', '=', current.id)
      .execute()
  }
}

const nextLetter = (letters: string) =>
  letters.slice(0, -1) + String.fromCharCode(letters.charCodeAt(letters.length - 1) + 1)
