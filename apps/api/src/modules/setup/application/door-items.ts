import type { Ctx } from '../../../platform/context.ts'
import { conflict } from '../../../platform/errors.ts'
import { importItems, listMenus } from '../../catalog/index.ts'
import { readNightSettings, saveNightSettings } from '../../nightlife/index.ts'

const ITEMS = [
  { key: 'entryItemId', name: 'Entry', nameAr: 'رسم الدخول' },
  { key: 'shortfallItemId', name: 'Minimum spend top-up', nameAr: 'استكمال الحد الأدنى' },
] as const

/**
 * The door charges entry, and a table that spent too little pays the rest, as dishes whose price is typed in. They
 * are made here once, on the menu the venue sells from, and chosen in the night settings.
 */
export async function makeDoorItems(ctx: Ctx): Promise<void> {
  ctx.require('nightlife.manage')
  ctx.require('catalog.manage_menu')
  await ctx.lock('setup.door_items')
  const settings = await readNightSettings(ctx)
  const missing = ITEMS.filter((item) => !settings[item.key])
  if (missing.length === 0) return
  const menus = (await listMenus(ctx)).filter((m) => m.status !== 'archived')
  const menu = menus.find((m) => m.status === 'live') ?? menus[0]
  if (!menu) throw conflict('menu_first', 'Make a menu first')
  const made = new Map<number, string>()
  const result = await importItems(
    ctx,
    {
      brandId: menu.brandId,
      menuId: menu.id,
      apply: true,
      rows: missing.map(({ name, nameAr }) => ({
        section: 'Door',
        sectionAr: 'المدخل',
        name,
        nameAr,
        type: 'service',
        soldBy: 'open',
        prepArea: 'none',
        allergensConfirmed: 'yes',
      })),
    },
    async ({ row, id }) => {
      made.set(row, id)
    },
  )
  if (result.rows.some((r) => r.action === 'skip')) {
    throw conflict(
      'door_items_failed',
      'These could not be made. Add them in the menu and choose them under Settings',
    )
  }
  await saveNightSettings(ctx, {
    ...settings,
    ...Object.fromEntries(missing.map((item, i) => [item.key, made.get(i + 1)])),
  })
}
