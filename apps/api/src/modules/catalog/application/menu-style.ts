import { MenuStyle } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'

const KEY = 'catalog.menu_style'
const USUAL: MenuStyle = { price: 'decimals', signs: [], noteEn: '', noteAr: '' }

export const menuStyle = (ctx: Ctx) => ctx.setting(KEY, MenuStyle, USUAL)

export async function saveMenuStyle(ctx: Ctx, input: MenuStyle) {
  await ctx.saveSetting(KEY, input)
  await ctx.audit('catalog.menu_style_saved', { details: { price: input.price, signs: input.signs.length } })
  await ctx.live('catalog')
  return { ok: true as const }
}
