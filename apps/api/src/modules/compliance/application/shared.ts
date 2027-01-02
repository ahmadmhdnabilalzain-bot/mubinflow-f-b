import type { Branch } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { foodPenalty } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { getBranch } from '../../identity/index.ts'

export type Text = { en: string; ar: string }
/** Something written by the owner has one language, or two. */
export const own = (en: string, ar?: string | null): Text => ({ en, ar: ar || en })
export const today = (ctx: Ctx): string => localDate(ctx.now)

/** How serious a food safety failure can be, for the text of an alert. */
const aed = (n: number | undefined) => (n ?? 0).toLocaleString('en-US')
export const PENALTY_PARAMS = {
  breachFrom: aed(foodPenalty('technical_rules').fineFromAed),
  breachTo: aed(foodPenalty('technical_rules').fineToAed),
  harmFrom: aed(foodPenalty('harmful_food').fineFromAed),
  harmMonths: foodPenalty('harmful_food').prisonFromMonths ?? 0,
}

/** The branch the request works in. */
export const currentBranch = (ctx: Ctx): Promise<Branch> => getBranch(ctx, ctx.branch)

/** Files must have been uploaded by this company. */
export async function checkFiles(ctx: Ctx, ids: readonly (string | null | undefined)[]): Promise<void> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))]
  if (wanted.length === 0) return
  const found = await ctx.tx.selectFrom('platform.file').select('id').where('id', 'in', wanted).execute()
  if (found.length !== wanted.length) throw invalid('file_missing', 'A file was not found')
}
