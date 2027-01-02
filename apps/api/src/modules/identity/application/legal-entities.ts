import type { BranchEntity, BranchEntityInput, LegalEntity, LegalEntityInput } from '@mubinflow/contracts'
import { businessDay, localDate } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { getBranch } from './branches.ts'

/** The companies that sell: the company itself first, then the others it trades through. */
export async function listLegalEntities(ctx: Ctx): Promise<LegalEntity[]> {
  const company = await ctx.tx
    .selectFrom('identity.company')
    .selectAll()
    .where('id', '=', ctx.companyId)
    .executeTakeFirstOrThrow()
  const others = await ctx.tx.selectFrom('identity.legalEntity').selectAll().orderBy('createdAt').execute()
  return [
    {
      id: company.id,
      name: company.legalName,
      nameAr: company.legalNameAr,
      trn: company.trn,
      vatRegisteredOn: company.vatRegisteredOn,
      tradeLicenceNo: company.tradeLicenceNo,
      address: company.registeredAddress,
      addressAr: company.registeredAddressAr,
      emirate: company.registeredEmirate as LegalEntity['emirate'],
      primary: true,
    },
    ...others.map((e) => ({
      id: e.id,
      name: e.name,
      nameAr: e.nameAr,
      trn: e.trn,
      vatRegisteredOn: e.vatRegisteredOn,
      tradeLicenceNo: e.tradeLicenceNo,
      address: e.address,
      addressAr: e.addressAr,
      emirate: e.emirate as LegalEntity['emirate'],
      primary: false,
    })),
  ]
}

export async function listBranchEntities(ctx: Ctx): Promise<BranchEntity[]> {
  const rows = await ctx.tx
    .selectFrom('identity.branchEntity')
    .select(['ofBranchId', 'entityId', 'fromDate'])
    .orderBy('fromDate')
    .execute()
  return rows.map((r) => ({ branchId: r.ofBranchId, entityId: r.entityId, from: r.fromDate }))
}

/**
 * The entity a branch belongs to on a day, today when none is given. Work of no branch belongs to the company itself.
 * Documents keep the entity they were written under, so a later move never changes them.
 */
export async function entityAt(ctx: Ctx, branchId: string | null, date?: string): Promise<LegalEntity> {
  const entities = await listLegalEntities(ctx)
  const own = entities[0] as LegalEntity
  if (entities.length === 1 || !branchId) return own
  const day = date ?? businessDay(ctx.now, (await getBranch(ctx, branchId)).closingHour)
  const move = await ctx.tx
    .selectFrom('identity.branchEntity')
    .select('entityId')
    .where('ofBranchId', '=', branchId)
    .where('fromDate', '<=', day)
    .orderBy('fromDate', 'desc')
    .limit(1)
    .executeTakeFirst()
  return entities.find((e) => e.id === move?.entityId) ?? own
}

export async function saveLegalEntity(ctx: Ctx, id: string, input: LegalEntityInput): Promise<LegalEntity[]> {
  await ctx.lock('identity.legal_entity')
  const entities = await listLegalEntities(ctx)
  if (input.trn && entities.some((e) => e.id !== id && e.trn === input.trn)) {
    throw conflict('trn_taken', 'Another of your companies already has this tax number')
  }
  const values = {
    nameAr: input.nameAr ?? null,
    trn: input.trn ?? null,
    vatRegisteredOn: input.vatRegisteredOn ?? null,
    tradeLicenceNo: input.tradeLicenceNo ?? null,
  }
  const address = { address: input.address ?? null, addressAr: input.addressAr ?? null }
  if (id === ctx.companyId) {
    await ctx.tx
      .updateTable('identity.company')
      .set({
        ...values,
        legalName: input.name,
        legalNameAr: values.nameAr,
        registeredAddress: address.address,
        registeredAddressAr: address.addressAr,
        registeredEmirate: input.emirate,
      })
      .where('id', '=', id)
      .execute()
  } else {
    await ctx.tx
      .insertInto('identity.legalEntity')
      .values({
        id,
        companyId: ctx.companyId,
        name: input.name,
        emirate: input.emirate,
        ...values,
        ...address,
      })
      .onConflict((c) =>
        c.column('id').doUpdateSet({ name: input.name, emirate: input.emirate, ...values, ...address }),
      )
      .execute()
  }
  await ctx.audit('identity.legal_entity_saved', {
    entity: 'legal_entity',
    entityId: id,
    details: { name: input.name, trn: input.trn ?? null },
  })
  await ctx.live('identity', { branchId: null })
  return listLegalEntities(ctx)
}

/** Puts a branch under another entity from a day on. Never in the past, where documents have been written. */
export async function moveBranch(ctx: Ctx, branchId: string, input: BranchEntityInput): Promise<void> {
  await ctx.lock('identity.legal_entity')
  const branch = await getBranch(ctx, branchId)
  const entities = await listLegalEntities(ctx)
  if (!entities.some((e) => e.id === input.entityId)) throw notFound('Company')
  const today = businessDay(ctx.now, branch.closingHour)
  if (input.from < today && input.from < localDate(ctx.now)) {
    throw invalid('move_in_past', 'Choose today or a later day')
  }
  // A move planned for later is replaced by the new one.
  await ctx.tx
    .deleteFrom('identity.branchEntity')
    .where('ofBranchId', '=', branchId)
    .where('fromDate', '>=', input.from)
    .execute()
  await ctx.tx
    .insertInto('identity.branchEntity')
    .values({
      id: sql<string>`platform.stable_id('identity.branch_entity', ${branchId}::text, ${input.from}::text)`,
      companyId: ctx.companyId,
      ofBranchId: branchId,
      entityId: input.entityId,
      fromDate: input.from,
    })
    .execute()
  await ctx.audit('identity.branch_moved', {
    entity: 'branch',
    entityId: branchId,
    details: { entityId: input.entityId, from: input.from },
  })
  await ctx.emit('identity.branch_moved', { branchId, entityId: input.entityId })
  await ctx.live('identity', { branchId: null })
}
