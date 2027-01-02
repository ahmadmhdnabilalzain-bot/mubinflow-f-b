import { CustomReport } from '@mubinflow/contracts'
import { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'

const KEY = 'insights.custom_reports'
const Saved = z.array(CustomReport)
const LIMIT = 30

export const listCustomReports = (ctx: Ctx) => ctx.setting(KEY, Saved, [])

async function change(ctx: Ctx, next: (saved: CustomReport[]) => CustomReport[]): Promise<void> {
  // Two people saving at once would otherwise lose one of the two.
  await ctx.lock(KEY)
  await ctx.saveSetting(KEY, next(await listCustomReports(ctx)).slice(-LIMIT), null)
}

export async function saveCustomReport(ctx: Ctx, report: CustomReport): Promise<void> {
  await change(ctx, (saved) => [...saved.filter((r) => r.id !== report.id), report])
  await ctx.audit('insights.custom_report_saved', { details: { name: report.name } })
}

export async function removeCustomReport(ctx: Ctx, id: string): Promise<void> {
  await change(ctx, (saved) => saved.filter((r) => r.id !== id))
}
