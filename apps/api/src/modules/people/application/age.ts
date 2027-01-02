import { localDate } from '@mubinflow/core'
import { ALCOHOL_SERVICE_AGE } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { ageOn } from '../domain/time.ts'
import { myStaff } from './common.ts'

/** Whether whoever is signed in is a staff member too young to sell, serve or handle alcohol. */
export async function underAlcoholAge(ctx: Ctx): Promise<boolean> {
  const me = await myStaff(ctx)
  return !!me?.birthDate && ageOn(me.birthDate, localDate(ctx.now)) < ALCOHOL_SERVICE_AGE.age
}
