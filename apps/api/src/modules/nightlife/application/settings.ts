import type { NightSettings, NightSettingsView } from '@mubinflow/contracts'
import { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { runsThisBranch } from '../../../platform/responsibility.ts'
import { getBranch } from '../../identity/index.ts'
import { isPractising } from '../../ordering/index.ts'
import { testHoldAvailable } from '../infrastructure/card-hold.ts'
import { houseItems } from './house.ts'
import { minimumAge, readSettings, SETTINGS_KEY, tradingDay } from './shared.ts'

const MADE = 'nightlife.items_made'

/**
 * The first time somebody who plans nights looks at the settings, the two dishes charges are sold as make
 * themselves. Only once: an owner who then chooses otherwise is not overruled.
 */
async function makeItemsOnce(ctx: Ctx): Promise<void> {
  // Only the server in charge of the branch may write its settings; another one only looks.
  if (!ctx.can('nightlife.manage') || !(await runsThisBranch(ctx))) return
  // Practising leaves nothing behind, so nothing is made while somebody practises.
  if (await isPractising(ctx)) return
  await ctx.lock(MADE)
  if (await ctx.setting(MADE, z.boolean(), false)) return
  const settings = await readSettings(ctx)
  const ids = await houseItems(ctx)
  await ctx.saveSetting(
    SETTINGS_KEY,
    {
      ...settings,
      entryItemId: settings.entryItemId ?? ids.entry,
      shortfallItemId: settings.shortfallItemId ?? ids.shortfall,
    },
    ctx.branch,
  )
  await ctx.saveSetting(MADE, true, ctx.branch)
}

export async function settingsView(ctx: Ctx): Promise<NightSettingsView> {
  await makeItemsOnce(ctx)
  const businessDay = await tradingDay(ctx)
  return {
    settings: await readSettings(ctx),
    businessDay,
    minAge: await minimumAge(ctx, businessDay),
    dry: (await getBranch(ctx, ctx.branch)).emirate === 'SHJ',
    testHoldAvailable: testHoldAvailable(ctx.services),
  }
}

export async function saveSettings(ctx: Ctx, input: NightSettings): Promise<void> {
  if (input.holdProvider === 'test' && !testHoldAvailable(ctx.services)) {
    throw invalid('test_gateway_off', 'The practice gateway is not available on a live system')
  }
  await ctx.saveSetting(SETTINGS_KEY, input, ctx.branch)
  await ctx.audit('nightlife.settings_changed', { entity: 'branch', entityId: ctx.branch })
  await ctx.live('nightlife')
}
