import type { LegalEntity, TaxGroup } from '@mubinflow/contracts'
import { sql } from 'kysely'
import { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { listLegalEntities } from '../../identity/index.ts'

const GROUP_KEY = 'tax.group'
const Group = z.object({
  answer: z.enum(['unasked', 'separate', 'group']),
  trn: z.string().nullable(),
  members: z.array(z.string()),
})

export const taxGroup = (ctx: Ctx): Promise<TaxGroup> =>
  ctx.setting(GROUP_KEY, Group, { answer: 'unasked', trn: null, members: [] })

export async function saveTaxGroup(ctx: Ctx, input: TaxGroup): Promise<TaxGroup> {
  const known = new Set((await listLegalEntities(ctx)).map((e) => e.id))
  const members = [...new Set(input.members)].filter((id) => known.has(id))
  if (input.answer === 'group' && (members.length < 2 || !input.trn)) {
    throw invalid('group_incomplete', 'A tax group needs its number and at least two companies')
  }
  const saved: TaxGroup =
    input.answer === 'group'
      ? { answer: 'group', trn: input.trn, members }
      : { answer: input.answer, trn: null, members: [] }
  await ctx.saveSetting(GROUP_KEY, saved, null)
  await ctx.audit('tax.group_saved', { details: { ...saved } })
  await ctx.live('tax', { branchId: null })
  return saved
}

/** Whose records one return or one audit file covers. VAT is never added up over two tax numbers. */
export interface TaxScope {
  /** Who files: the entity asked for, or the first member of its tax group. */
  head: LegalEntity
  /** The entities covered. */
  ids: string[]
  trn: string | null
  grouped: boolean
  /** More than one company exists, so that screens and files say which one they are about. */
  several: boolean
}

export async function taxScope(ctx: Ctx, entityId?: string | null): Promise<TaxScope> {
  const entities = await listLegalEntities(ctx)
  const asked = entityId ? entities.find((e) => e.id === entityId) : entities[0]
  if (!asked) throw notFound('Company')
  const group = await taxGroup(ctx)
  const grouped = group.answer === 'group' && group.members.includes(asked.id)
  const head = grouped ? (entities.find((e) => group.members.includes(e.id)) as LegalEntity) : asked
  return {
    head,
    ids: grouped ? group.members : [asked.id],
    trn: grouped ? group.trn : asked.trn,
    grouped,
    several: entities.length > 1,
  }
}

/** Records written before there were several companies, and by venues that do not know of them, are the company's own. */
export const ofEntities = (ctx: Ctx, column: string, ids: readonly string[]) =>
  sql<boolean>`coalesce(${sql.ref(column)}::text, ${ctx.companyId}::text) = any(${[...ids]}::text[])`

export const soldBy = (ctx: Ctx, seller: string, ids: readonly string[]) =>
  sql<boolean>`coalesce(${sql.ref(seller)} ->> 'entityId', ${ctx.companyId}::text) = any(${[...ids]}::text[])`

/** As stored on a record: nothing for the company itself. */
export const stored = (ctx: Ctx, entity: { id: string }): string | null =>
  entity.id === ctx.companyId ? null : entity.id
