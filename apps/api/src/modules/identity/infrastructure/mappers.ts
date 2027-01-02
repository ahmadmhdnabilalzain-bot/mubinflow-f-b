import type { Branch, Brand, Company, Device } from '@mubinflow/contracts'
import type { Selectable } from 'kysely'
import type {
  IdentityBranch,
  IdentityBrand,
  IdentityCompany,
  IdentityDevice,
} from '../../../platform/db-types.ts'

export const toCompany = (r: Selectable<IdentityCompany>, twoStepRequired: boolean): Company => ({
  twoStepRequired,
  id: r.id,
  name: r.name,
  legalName: r.legalName,
  legalNameAr: r.legalNameAr,
  trn: r.trn,
  tradeLicenceNo: r.tradeLicenceNo,
  language: r.language,
  largeTaxpayer: r.largeTaxpayer,
  status: r.status,
  setupCompletedAt: r.setupCompletedAt,
  demo: r.demo,
})

export const toBranch = (r: Selectable<IdentityBranch>): Branch => ({
  id: r.id,
  name: r.name,
  nameAr: r.nameAr,
  emirate: r.emirate,
  zone: r.zone,
  area: r.area,
  address: r.address,
  addressAr: r.addressAr,
  phone: r.phone,
  email: r.email,
  tradeLicenceNo: r.tradeLicenceNo,
  venueTypes: r.venueTypes as Branch['venueTypes'],
  insideHotel: r.insideHotel,
  openedOn: r.openedOn,
  alcoholLicensed: r.alcoholLicensed,
  shishaLicensed: r.shishaLicensed,
  seats: r.seats,
  closingHour: r.closingHour,
  runMode: r.runMode,
  status: r.status,
})

export const toBrand = (r: Selectable<IdentityBrand>): Brand => ({
  id: r.id,
  name: r.name,
  nameAr: r.nameAr,
  logoFileId: r.logoFileId,
  color: r.color,
})

export const toDevice = (r: Selectable<IdentityDevice>): Device => ({
  id: r.id,
  branchId: r.branchId,
  name: r.name,
  kind: r.kind,
  config: r.config as Record<string, unknown>,
  pairedAt: r.pairedAt,
  lastSeenAt: r.lastSeenAt,
})
