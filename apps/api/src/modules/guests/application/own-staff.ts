import { normalisePhone } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { listUsers } from '../../identity/index.ts'
import { listStaff } from '../../people/index.ts'
import { phonesOf } from './profiles.ts'

/** Whether a guest is one of the company's own people, recognised by the phone number. */
export async function isOwnStaff(ctx: Ctx, guestId: string): Promise<boolean> {
  const theirs = new Set((await phonesOf(ctx, [guestId])).get(guestId) ?? [])
  if (theirs.size === 0) return false
  const works = [
    ...(await listUsers(ctx)).filter((u) => u.status === 'active').map((u) => u.phone),
    ...(await listStaff(ctx)).filter((s) => !s.endDate).map((s) => s.phone),
  ]
  return works.some((phone) => {
    const number = phone && normalisePhone(phone)
    return number ? theirs.has(number) : false
  })
}
