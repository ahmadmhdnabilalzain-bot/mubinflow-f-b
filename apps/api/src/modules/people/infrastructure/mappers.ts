import type { Job, Person, Shift, Staff } from '@mubinflow/contracts'
import type { Selectable } from 'kysely'
import type { PeopleShift, PeopleStaff } from '../../../platform/db-types.ts'
import { shiftMinutes } from '../domain/time.ts'

export type StaffRow = Selectable<PeopleStaff> & {
  nationality: string | null
  skilled: boolean
  tipPoints: number
  commissionBp: number
}
export type ShiftRow = Selectable<PeopleShift>

export const toPerson = (r: StaffRow): Person => ({
  id: r.id,
  name: r.name,
  nameAr: r.nameAr,
  job: r.job as Job,
})

export const toStaff = (r: StaffRow, nextExpiry: Staff['nextExpiry'] = null): Staff => ({
  id: r.id,
  name: r.name,
  nameAr: r.nameAr,
  userId: r.userId,
  job: r.job as Job,
  homeBranchId: r.homeBranchId,
  branchIds: r.branchIds,
  startDate: r.startDate,
  endDate: r.endDate,
  contractType: r.contractType as Staff['contractType'],
  weeklyHours: r.weeklyHours,
  dailyHours: r.dailyHours,
  restDay: r.restDay,
  shiftWorker: r.shiftWorker,
  outdoor: r.outdoor,
  nationality: r.nationality as Staff['nationality'],
  skilled: r.skilled,
  birthDate: r.birthDate,
  phone: r.phone,
  tipPoints: r.tipPoints,
  commissionBp: r.commissionBp,
  nextExpiry,
})

export const toShift = (r: ShiftRow): Shift => ({
  id: r.id,
  branchId: r.branchId,
  staffId: r.staffId,
  day: r.day,
  from: r.startTime,
  to: r.endTime,
  breakMinutes: r.breakMinutes,
  job: r.job as Job,
  minutes: shiftMinutes(r.startTime, r.endTime, r.breakMinutes),
  published: r.publishedAt !== null,
})
