import { OrderingSettings } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'

const DEFAULTS: OrderingSettings = {
  staffDiscountBp: 1_000,
  managerDiscountBp: 10_000,
  lateAfterMinutes: 15,
  tableMinutes: 0,
  acceptGuestOrders: false,
  releaseLeadMinutes: 20,
  serveWaitMinutes: 30,
  curbside: false,
  driveThru: false,
  orderWaitMinutes: 15,
  busyTickets: 0,
  lockAfterMinutes: 0,
  favouriteItemIds: [],
  popularThisHour: false,
  billWaitMinutes: 10,
  childrenFirst: true,
  childrenHeadStartMinutes: 5,
  recipeCards: false,
  cookTogether: false,
  packCheck: false,
  packExtras: [
    { name: 'Cutlery', nameAr: 'أدوات المائدة' },
    { name: 'Napkins', nameAr: 'مناديل' },
    { name: 'Sauces', nameAr: 'الصلصات' },
  ],
}
const KEY = 'ordering.settings'

export const readSettings = (ctx: Ctx) => ctx.setting(KEY, OrderingSettings, DEFAULTS)

export async function saveSettings(ctx: Ctx, input: OrderingSettings): Promise<OrderingSettings> {
  await ctx.saveSetting(KEY, input)
  await ctx.audit('ordering.settings_saved', { details: { ...input } })
  await ctx.live('ordering')
  return input
}
