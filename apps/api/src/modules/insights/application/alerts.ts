import { ALERT_KINDS, type AlertKind, type AlertRule } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { listNames } from '../../identity/index.ts'
import { ALERT_DEFAULTS } from '../domain/alerts.ts'
import { stableId } from './ids.ts'

export async function alertRules(ctx: Ctx): Promise<AlertRule[]> {
  const rows = await ctx.tx.selectFrom('insights.alertRule').selectAll().execute()
  return ALERT_KINDS.map((kind) => {
    const row = rows.find((r) => r.kind === kind)
    const usual = ALERT_DEFAULTS[kind]
    return {
      kind,
      enabled: row?.enabled ?? usual.enabled,
      threshold: usual.threshold === null ? null : Number(row?.threshold ?? usual.threshold),
      userId: row?.userId ?? null,
    }
  })
}

export const alertRule = async (ctx: Ctx, kind: AlertKind): Promise<AlertRule> =>
  (await alertRules(ctx)).find((r) => r.kind === kind) as AlertRule

export async function alertSettings(ctx: Ctx) {
  const people = (await listNames(ctx)).filter((p) => p.active)
  return {
    rules: await alertRules(ctx),
    people: people.map(({ id, name, nameAr }) => ({ id, name, nameAr })),
  }
}

export async function saveAlertRule(
  ctx: Ctx,
  kind: AlertKind,
  input: Omit<AlertRule, 'kind'>,
): Promise<void> {
  if (input.userId && !(await listNames(ctx)).some((p) => p.id === input.userId && p.active)) {
    throw invalid('unknown_person', 'Choose somebody who works here')
  }
  const values = {
    enabled: input.enabled,
    threshold:
      ALERT_DEFAULTS[kind].threshold === null ? null : (input.threshold ?? ALERT_DEFAULTS[kind].threshold),
    userId: input.userId,
  }
  // The same rule saved for the first time twice at once would clash on its fixed id.
  await ctx.lock(`insights.alert:${kind}`)
  await ctx.tx
    .insertInto('insights.alertRule')
    .values({ id: stableId(ctx.companyId, 'alert', kind), companyId: ctx.companyId, kind, ...values })
    .onConflict((c) => c.columns(['companyId', 'kind']).doUpdateSet(values))
    .execute()
  await ctx.audit('insights.alert_rule_saved', { details: { kind, ...values } })
}

export interface Raise {
  branchId: string | null
  /** The same key is told once, however often the thing happens. */
  once: string
  params: Record<string, string | number>
}

/** Sends an alert to the person the rule names, or to everyone who may receive alerts. */
export async function raise(ctx: Ctx, rule: AlertRule, about: Raise): Promise<void> {
  if (!rule.enabled) return
  const { severity, link } = ALERT_DEFAULTS[rule.kind]
  await ctx.notify({
    kind: `insights.${rule.kind}`,
    severity,
    params: about.params,
    link,
    branchId: about.branchId,
    dedupeKey: `insights.${rule.kind}:${about.once}`,
    ...(rule.userId ? { userId: rule.userId } : { permission: 'insights.receive_alerts' }),
  })
}
