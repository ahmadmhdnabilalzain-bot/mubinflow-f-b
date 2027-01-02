import type { BodyOf, Branch, BranchInput, Brand, Company, identityApi } from '@mubinflow/contracts'
import { z } from 'zod'
import { TWO_STEP_SETTING } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { once } from '../../../platform/remember.ts'
import { toBranch, toBrand, toCompany } from '../infrastructure/mappers.ts'

const columns = (input: BranchInput) => ({
  name: input.name,
  nameAr: input.nameAr ?? null,
  emirate: input.emirate,
  zone: input.zone,
  area: input.area ?? null,
  address: input.address ?? null,
  addressAr: input.addressAr ?? null,
  phone: input.phone ?? null,
  email: input.email ?? null,
  tradeLicenceNo: input.tradeLicenceNo ?? null,
  venueTypes: input.venueTypes,
  insideHotel: input.insideHotel,
  // Left out keeps what was there.
  ...(input.openedOn === undefined ? {} : { openedOn: input.openedOn }),
  alcoholLicensed: input.alcoholLicensed,
  shishaLicensed: input.shishaLicensed,
  seats: input.seats ?? null,
  closingHour: input.closingHour,
  status: input.status,
})

export async function createBranch(ctx: Ctx, input: BranchInput): Promise<Branch> {
  const row = await ctx.tx
    .insertInto('identity.branch')
    .values({ id: ctx.newId(), companyId: ctx.companyId, ...columns(input) })
    .returningAll()
    .executeTakeFirstOrThrow()
  await ctx.emit('identity.branch_created', { branchId: row.id })
  await ctx.audit('identity.branch_created', {
    entity: 'branch',
    entityId: row.id,
    details: { name: row.name },
  })
  return toBranch(row)
}

export async function updateBranch(ctx: Ctx, id: string, input: BranchInput): Promise<Branch> {
  // The right has to be held for the branch that is changed, not for some other one.
  ctx.inBranch(id).require('identity.manage_company')
  const row = await ctx.tx
    .updateTable('identity.branch')
    .set(columns(input))
    .where('id', '=', id)
    .where('deletedAt', 'is', null)
    .returningAll()
    .executeTakeFirst()
  if (!row) throw notFound('Branch')
  await ctx.audit('identity.branch_updated', { entity: 'branch', entityId: id, details: { ...input } })
  await ctx.emit('identity.branch_updated', { branchId: id })
  await ctx.live('identity', { id, branchId: null })
  return toBranch(row)
}

/** One branch, for other modules that need its emirate, licences or closing hour. */
export async function getBranch(ctx: Ctx, id: string = ctx.branch): Promise<Branch> {
  const row = await once(ctx.tx, 'identity.branch', `row ${ctx.companyId} ${id}`, () =>
    ctx.tx
      .selectFrom('identity.branch')
      .selectAll()
      .where('id', '=', id)
      .where('deletedAt', 'is', null)
      .executeTakeFirst(),
  )
  if (!row) throw notFound('Branch')
  return toBranch(row)
}

/**
 * Refuses to sell anything in a paused branch. Money already owed can still be taken. A closed branch is refused by
 * the account's own rules, which say so in their own words.
 */
export async function assertSelling(ctx: Ctx): Promise<void> {
  if ((await getBranch(ctx)).status === 'paused') {
    throw conflict('branch_paused', 'This branch is paused and is not selling')
  }
}

export async function listBranches(ctx: Ctx): Promise<Branch[]> {
  const rows = await ctx.tx
    .selectFrom('identity.branch')
    .selectAll()
    .where('deletedAt', 'is', null)
    .orderBy('createdAt')
    .execute()
  return rows.map(toBranch)
}

export async function getCompany(ctx: Ctx): Promise<Company> {
  const row = await ctx.tx
    .selectFrom('identity.company')
    .selectAll()
    .where('id', '=', ctx.companyId)
    .executeTakeFirst()
  if (!row) throw notFound('Company')
  return toCompany(row, await ctx.setting(TWO_STEP_SETTING, z.boolean(), false))
}

export async function updateCompany(
  ctx: Ctx,
  input: BodyOf<typeof identityApi.updateCompany>,
): Promise<Company> {
  await ctx.tx
    .updateTable('identity.company')
    .set({
      name: input.name,
      legalName: input.legalName,
      legalNameAr: input.legalNameAr ?? null,
      trn: input.trn ?? null,
      tradeLicenceNo: input.tradeLicenceNo ?? null,
      language: input.language,
      largeTaxpayer: input.largeTaxpayer,
    })
    .where('id', '=', ctx.companyId)
    .execute()
  await ctx.audit('identity.company_updated', {
    entity: 'company',
    entityId: ctx.companyId,
    details: { ...input },
  })
  await ctx.live('identity', { branchId: null })
  return getCompany(ctx)
}

/** The company has said that it now sells with the system. Only the first time counts. */
export async function markSetupComplete(ctx: Ctx): Promise<void> {
  await ctx.tx
    .updateTable('identity.company')
    .set({ setupCompletedAt: ctx.now.toISOString() })
    .where('id', '=', ctx.companyId)
    .where('setupCompletedAt', 'is', null)
    .execute()
  await ctx.live('identity', { branchId: null })
}

export async function listBrands(ctx: Ctx): Promise<Brand[]> {
  const rows = await ctx.tx
    .selectFrom('identity.brand')
    .selectAll()
    .where('deletedAt', 'is', null)
    .orderBy('createdAt')
    .execute()
  return rows.map(toBrand)
}

export async function saveBrand(
  ctx: Ctx,
  id: string,
  input: BodyOf<typeof identityApi.saveBrand>,
): Promise<Brand> {
  const values = {
    name: input.name,
    nameAr: input.nameAr ?? null,
    logoFileId: input.logoFileId ?? null,
    color: input.color ?? null,
  }
  const row = await ctx.tx
    .insertInto('identity.brand')
    .values({ id, companyId: ctx.companyId, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .returningAll()
    .executeTakeFirstOrThrow()
  await ctx.audit('identity.brand_saved', { entity: 'brand', entityId: id, details: values })
  await ctx.live('identity', { id, branchId: null })
  return toBrand(row)
}
