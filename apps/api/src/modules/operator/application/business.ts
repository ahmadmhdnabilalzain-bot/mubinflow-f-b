import type { SellerBusiness, SellerBusinessInput } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { newToken } from '../../../platform/crypto.ts'
import { withSystem } from '../../../platform/db.ts'
import { conflict } from '../../../platform/errors.ts'
import type { Services } from '../../../platform/services.ts'
import {
  createCompany,
  getBranch,
  getCompany,
  ownerOf,
  setOwnerSignIn,
  updateBranch,
  updateCompany,
} from '../../identity/index.ts'
import type { StaffCtx } from './staff-context.ts'

const ok = { ok: true as const }

const settings = (staff: StaffCtx) =>
  staff.tx.selectFrom('operator.business').selectAll().executeTakeFirstOrThrow()

export async function sellerBusiness(staff: StaffCtx, licenceKey: string): Promise<SellerBusiness> {
  staff.require('customers_view')
  const row = await settings(staff)
  const own = row.sellerCompanyId
    ? await staff.inCompany(row.sellerCompanyId, async (ctx) => ({
        company: await getCompany(ctx),
        branch: await getBranch(ctx, row.sellerBranchId as string),
        owner: await ownerOf(ctx),
      }))
    : null
  return {
    companyName: own?.company.name ?? null,
    legalName: own?.company.legalName ?? null,
    trn: own?.company.trn ?? null,
    address: own?.branch.address ?? null,
    emirate: own?.branch.emirate ?? null,
    // The address made up for a company nobody signs in to yet is not one.
    booksEmail: own?.owner?.email?.endsWith('@seller.invalid') ? null : (own?.owner?.email ?? null),
    trialDays: row.trialDays,
    pausePercent: row.pausePercent,
    supportPhone: row.supportPhone,
    supportEmail: row.supportEmail,
    supportHours: row.supportHours,
    licenceKey,
  }
}

/**
 * The seller's own business is a company like any other, so that its invoices, VAT return and books are the product's
 * own. It is made here the first time, and nobody signs in to it until its owner is given a password.
 */
export async function ensureSeller(services: Services, input: SellerBusinessInput): Promise<void> {
  const existing = await withSystem(services.db, (tx) =>
    tx.selectFrom('operator.business').select('sellerCompanyId').executeTakeFirstOrThrow(),
  )
  if (existing.sellerCompanyId) return
  const id = newId(services.clock.now().getTime())
  const { companyId, branchId } = await createCompany(services, {
    companyName: input.companyName,
    ownerName: input.companyName,
    email: `books-${id}@seller.invalid`,
    password: newToken(),
    language: 'en',
    branch: {
      name: input.companyName,
      emirate: input.emirate,
      zone: 'mainland',
      address: input.address,
      venueTypes: ['catering'],
      insideHotel: false,
      alcoholLicensed: false,
      shishaLicensed: false,
      closingHour: 0,
      status: 'active',
    },
  })
  await withSystem(services.db, async (tx) => {
    await tx
      .updateTable('operator.business')
      .set({ sellerCompanyId: companyId, sellerBranchId: branchId })
      .where('sellerCompanyId', 'is', null)
      .execute()
    // Should the trial have started already: the seller does not bill itself.
    await tx.deleteFrom('operator.subscription').where('companyId', '=', companyId).execute()
  })
}

export async function saveSellerBusiness(staff: StaffCtx, input: SellerBusinessInput) {
  staff.require('business')
  const row = await settings(staff)
  const { sellerCompanyId, sellerBranchId } = row
  if (!sellerCompanyId || !sellerBranchId) throw new Error('The seller business is made before it is saved')
  await staff.inCompany(
    sellerCompanyId,
    async (ctx) => {
      const branch = await getBranch(ctx, sellerBranchId)
      await updateCompany(ctx, {
        name: input.companyName,
        legalName: input.legalName,
        trn: input.trn ?? null,
        language: 'en',
        largeTaxpayer: false,
      })
      await updateBranch(ctx, sellerBranchId, {
        ...branch,
        name: input.companyName,
        emirate: input.emirate,
        address: input.address,
      })
    },
    sellerBranchId,
  )
  await staff.tx
    .updateTable('operator.business')
    .set({
      trialDays: input.trialDays,
      pausePercent: input.pausePercent,
      supportPhone: input.supportPhone ?? null,
      supportEmail: input.supportEmail ?? null,
      supportHours: input.supportHours ?? null,
    })
    .execute()
  await staff.log('business_saved')
  return ok
}

export async function saveBooksLogin(staff: StaffCtx, input: { email: string; password: string }) {
  staff.require('business')
  const { sellerCompanyId } = await settings(staff)
  if (!sellerCompanyId) throw conflict('no_seller', 'Set up your own business first')
  await staff.inCompany(sellerCompanyId, (ctx) => setOwnerSignIn(ctx, input))
  await staff.log('books_login_set', { details: { email: input.email } })
  return ok
}
