import type { Reason, ReasonInput, StationInput } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'

export async function saveStation(ctx: Ctx, id: string, input: StationInput): Promise<void> {
  const existing = await ctx.tx
    .selectFrom('ordering.station')
    .select(['branchId', 'position'])
    .where('id', '=', id)
    .executeTakeFirst()
  if (existing && existing.branchId !== ctx.branch) throw notFound('Station')
  await ctx.lock(`ordering.stations:${ctx.branch}`)
  const values = {
    name: input.name,
    nameAr: input.nameAr || null,
    areas: input.areas,
    printer: input.printer || null,
    backupPrinter: input.backupPrinter || null,
    ...(input.takesPork === undefined ? {} : { takesPork: input.takesPork }),
    archivedAt: input.archived ? ctx.now.toISOString() : null,
  }
  // An area is made in one place: giving it to a station takes it from the others.
  if (input.areas.length > 0 && !input.archived) {
    await ctx.tx
      .updateTable('ordering.station')
      .set({
        areas: sql`array(select unnest(areas) except select unnest(${sql.val(input.areas)}::text[]))`,
      })
      .where('branchId', '=', ctx.branch)
      .where('id', '<>', id)
      .execute()
  }
  // Pork is prepared in one place.
  if (input.takesPork && !input.archived) {
    await ctx.tx
      .updateTable('ordering.station')
      .set({ takesPork: false })
      .where('branchId', '=', ctx.branch)
      .where('id', '<>', id)
      .where('takesPork', '=', true)
      .execute()
  }
  const { count } = await ctx.tx
    .selectFrom('ordering.station')
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .where('branchId', '=', ctx.branch)
    .executeTakeFirstOrThrow()
  await ctx.tx
    .insertInto('ordering.station')
    .values({ id, companyId: ctx.companyId, branchId: ctx.branch, position: Number(count), ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
  await ctx.audit('ordering.station_saved', {
    entity: 'station',
    entityId: id,
    details: { name: input.name, areas: input.areas, archived: input.archived },
  })
  await ctx.live('ordering')
}

export async function listReasons(ctx: Ctx): Promise<Reason[]> {
  return ctx.tx
    .selectFrom('ordering.reason')
    .select(['id', 'kind', 'name', 'nameAr'])
    .where('archivedAt', 'is', null)
    .orderBy('position')
    .orderBy('name')
    .execute()
}

export async function saveReason(ctx: Ctx, id: string, input: ReasonInput): Promise<void> {
  const values = {
    kind: input.kind,
    name: input.name,
    nameAr: input.nameAr || null,
    archivedAt: input.archived ? ctx.now.toISOString() : null,
  }
  await ctx.tx
    .insertInto('ordering.reason')
    .values({ id, companyId: ctx.companyId, position: 100, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
  await ctx.audit('ordering.reason_saved', { entity: 'reason', entityId: id, details: { ...input } })
  await ctx.live('ordering', { branchId: null })
}

const STARTING_REASONS = [
  ['cancel', 'Guest changed their mind', 'غيّر الضيف رأيه'],
  ['cancel', 'Entered by mistake', 'أُدخل بالخطأ'],
  ['cancel', 'Took too long', 'تأخر كثيرًا'],
  ['cancel', 'Not good enough', 'لم يكن بالمستوى'],
  ['cancel', 'Ran out', 'نفد الصنف'],
  ['discount', 'Regular guest', 'ضيف دائم'],
  ['discount', 'Making up for a problem', 'تعويض عن خطأ'],
  ['discount', 'Staff meal', 'وجبة موظف'],
  ['discount', "Manager's gift", 'ضيافة من المدير'],
  ['discount', 'Offer', 'عرض'],
] as const

/** Whether a cancel reason is "Entered by mistake", under whatever name the company gave it since. */
export async function isMistake(ctx: Ctx, reason: string): Promise<boolean> {
  const row = await ctx.tx
    .selectFrom('ordering.reason')
    .select(['name', 'nameAr'])
    .where(
      'id',
      '=',
      sql<string>`platform.stable_id(${ctx.companyId}::text, 'ordering.reason', 'Entered by mistake'::text)`,
    )
    .executeTakeFirst()
  return reason === (row?.name ?? 'Entered by mistake') || reason === row?.nameAr
}

/** Every new company starts with the usual reasons, which it can change. Safe to run twice. */
export async function addStartingReasons(ctx: Ctx): Promise<void> {
  await ctx.tx
    .insertInto('ordering.reason')
    .values(
      STARTING_REASONS.map(([kind, name, nameAr], position) => ({
        // The same name gives the same id on every server.
        id: sql<string>`platform.stable_id(${ctx.companyId}::text, 'ordering.reason', ${name}::text)`,
        companyId: ctx.companyId,
        kind,
        name,
        nameAr,
        position,
      })),
    )
    .onConflict((c) => c.column('id').doNothing())
    .execute()
}
