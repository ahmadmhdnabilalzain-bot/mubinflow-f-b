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

/** The selling firm of whoever is asking: which company writes its invoices, and how its customers reach it. */
async function firm(staff: StaffCtx) {
  const { resellerId } = staff.staff
  return resellerId
    ? staff.tx
        .selectFrom('operator.reseller')
        .selectAll()
        .where('id', '=', resellerId)
        .executeTakeFirstOrThrow()
    : settings(staff)
}

export async function sellerBusiness(staff: StaffCtx, licenceKey: string): Promise<SellerBusiness> {
  staff.require('customers_view')
  const [row, rules] = [await firm(staff), await settings(staff)]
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
    trialDays: rules.trialDays,
    pausePercent: rules.pausePercent,
    supportPhone: row.supportPhone,
    supportEmail: row.supportEmail,
    supportHours: row.supportHours,
    supportUrgentHours: row.supportUrgentHours,
    supportNormalHours: row.supportNormalHours,
    uptimeTargetPercent: rules.uptimeTargetPercent === null ? null : Number(rules.uptimeTargetPercent),
    licenceKey: staff.staff.resellerId ? '' : licenceKey,
  }
}

/**
 * The seller's own business is a company like any other, so that its invoices, VAT return and books are the product's
 * own. It is made here the first time, and nobody signs in to it until its owner is given a password.
 */
export async function ensureSeller(
  services: Services,
  input: SellerBusinessInput,
  resellerId: string | null,
): Promise<void> {
  const existing = await withSystem(services.side, (tx) =>
    resellerId
      ? tx
          .selectFrom('operator.reseller')
          .select('sellerCompanyId')
          .where('id', '=', resellerId)
          .executeTakeFirstOrThrow()
      : tx.selectFrom('operator.business').select('sellerCompanyId').executeTakeFirstOrThrow(),
  )
  if (existing.sellerCompanyId) return
  const id = newId(services.clock.now().getTime())
  const { companyId, branchId } = await createCompany(
    services,
    {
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
    },
    services.side,
  )
  await withSystem(services.side, async (tx) => {
    const books = { sellerCompanyId: companyId, sellerBranchId: branchId }
    if (resellerId) {
      await tx
        .updateTable('operator.reseller')
        .set(books)
        .where('id', '=', resellerId)
        .where('sellerCompanyId', 'is', null)
        .execute()
    } else {
      await tx.updateTable('operator.business').set(books).where('sellerCompanyId', 'is', null).execute()
    }
    // Should the trial have started already: the seller does not bill itself.
    await tx.deleteFrom('operator.subscription').where('companyId', '=', companyId).execute()
  })
}

export async function saveSellerBusiness(staff: StaffCtx, input: SellerBusinessInput) {
  staff.require('business')
  const { sellerCompanyId, sellerBranchId } = await firm(staff)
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
  const contact = {
    supportPhone: input.supportPhone ?? null,
    supportEmail: input.supportEmail ?? null,
    supportHours: input.supportHours ?? null,
    supportUrgentHours: input.supportUrgentHours ?? null,
    supportNormalHours: input.supportNormalHours ?? null,
  }
  const { resellerId } = staff.staff
  if (resellerId) {
    // The trial and the price of a pause are the seller's rules, for every customer.
    await staff.tx.updateTable('operator.reseller').set(contact).where('id', '=', resellerId).execute()
  } else {
    await staff.tx
      .updateTable('operator.business')
      .set({
        trialDays: input.trialDays,
        pausePercent: input.pausePercent,
        uptimeTargetPercent: input.uptimeTargetPercent?.toString() ?? null,
        ...contact,
      })
      .execute()
  }
  await staff.log('business_saved')
  return ok
}

export async function saveBooksLogin(staff: StaffCtx, input: { email: string; password: string }) {
  staff.require('business')
  const { sellerCompanyId } = await firm(staff)
  if (!sellerCompanyId) throw conflict('no_seller', 'Set up your own business first')
  await staff.inCompany(sellerCompanyId, (ctx) => setOwnerSignIn(ctx, input))
  await staff.log('books_login_set', { details: { email: input.email } })
  return ok
}
