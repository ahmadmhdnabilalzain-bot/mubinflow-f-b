import { localDate } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { tells } from '../infrastructure/apps.ts'
import { sendMenu } from './menu.ts'
import { branchAccounts } from './shared.ts'

/**
 * After a price change the apps that were given a menu are given it again, so that nobody has to remember to. An app
 * that takes its menu through its own website cannot be given one, so whoever manages the apps is told.
 */
export async function sendNewPrices(ctx: Ctx): Promise<void> {
  const apps = await ctx.tx
    .selectFrom('channels.app')
    .select('branchId')
    .distinct()
    .where('archivedAt', 'is', null)
    .execute()
  for (const { branchId } of apps) {
    const here = ctx.inBranch(branchId)
    for (const app of await branchAccounts(here)) {
      // Only the test app takes a menu from us today; every other one is changed on the app's own website.
      if (app.mode !== 'test') {
        await here.notify({
          kind: 'channels.prices_by_hand',
          permission: 'channels.manage',
          params: { app: app.name },
          link: '/delivery-apps',
          // One reminder a day is enough however many prices change.
          dedupeKey: `channels.prices_by_hand:${app.id}:${localDate(here.now)}`,
        })
        continue
      }
      if (!tells(here.services.config, app.mode)) continue
      const sent = await here.tx
        .selectFrom('channels.appSeen')
        .select('menuSentAt')
        .where('appId', '=', app.id)
        .executeTakeFirst()
      if (sent?.menuSentAt) await sendMenu(here, app.id)
    }
  }
}
