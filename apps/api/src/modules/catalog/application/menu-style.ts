import { MenuStyle } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'

const KEY = 'catalog.menu_style'
const USUAL: MenuStyle = { price: 'decimals', signs: [], noteEn: '', noteAr: '' }

/** Guests see the logo on their own phones, so it has to be a picture anybody may open. */
async function publicImage(ctx: Ctx, id: string) {
  const file = await ctx.tx
    .selectFrom('platform.file')
    .select(['mime', 'isPublic'])
    .where('id', '=', id)
    .executeTakeFirst()
  if (!file?.mime.startsWith('image/') || !file.isPublic) {
    throw invalid('not_a_picture', 'Upload a picture first')
  }
}

export async function branchesHoldingHealthyRule(ctx: Ctx): Promise<string[]> {
  const rows = await ctx.tx
    .selectFrom('platform.setting')
    .select(['branchId', 'value'])
    .where('key', '=', KEY)
    .execute()
  return rows.flatMap((r) => (r.branchId && MenuStyle.parse(r.value).holdHealthyRule ? [r.branchId] : []))
}

export const menuStyle = (ctx: Ctx) => ctx.setting(KEY, MenuStyle, USUAL)

export async function saveMenuStyle(ctx: Ctx, input: MenuStyle) {
  if (input.healthyLogoFileId) await publicImage(ctx, input.healthyLogoFileId)
  await ctx.saveSetting(KEY, input)
  await ctx.audit('catalog.menu_style_saved', { details: { price: input.price, signs: input.signs.length } })
  await ctx.live('catalog')
  return { ok: true as const }
}
