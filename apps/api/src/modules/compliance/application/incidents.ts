import type { BodyOf, complianceApi, EventPayload, Incident, IncidentInput } from '@mubinflow/contracts'
import { EMERGENCY_CONTACTS, INCIDENT_GUIDES, INCIDENT_KINDS } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { protectFile } from '../../../platform/files.ts'
import { checkFiles } from './shared.ts'

export function guides() {
  return {
    guides: INCIDENT_KINDS.map((kind) => {
      const guide = INCIDENT_GUIDES[kind]
      return { ...guide, steps: [...guide.steps], facts: [...guide.facts], followUp: [...guide.followUp] }
    }),
    contacts: [...EMERGENCY_CONTACTS],
    incidents: [] as Incident[],
  }
}

export async function listIncidents(ctx: Ctx, period?: { from: string; to: string }): Promise<Incident[]> {
  let query = ctx.tx.selectFrom('compliance.incident').selectAll().where('branchId', '=', ctx.branch)
  if (period) {
    query = query
      .where('happenedAt', '>=', `${period.from}T00:00:00+04:00`)
      .where('happenedAt', '<=', `${period.to}T23:59:59+04:00`)
  }
  const rows = await query.orderBy('happenedAt', 'desc').limit(500).execute()
  if (rows.length === 0) return []
  const notes = await ctx.tx
    .selectFrom('compliance.incidentNote')
    .selectAll()
    .where(
      'incidentId',
      'in',
      rows.map((r) => r.id),
    )
    .orderBy('at')
    .orderBy('id')
    .execute()
  const read = await opener(ctx, [
    ...rows.flatMap((r) => [r.summarySealed, r.guestPhoneSealed, r.factsSealed]),
    ...notes.map((n) => n.textSealed),
  ])
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    kind: r.kind,
    happenedAt: r.happenedAt,
    summary: read(r.summarySealed) ?? r.summary ?? '',
    guestName: r.guestName,
    guestPhone: read(r.guestPhoneSealed) ?? r.guestPhone,
    orderRef: r.orderRef,
    facts: factsOf(r, read),
    stepsDone: r.stepsDone,
    status: r.status,
    notes: notes
      .filter((n) => n.incidentId === r.id)
      .map((n) => ({
        id: n.id,
        text: read(n.textSealed) ?? n.text ?? '',
        fileIds: n.fileIds,
        byName: n.byName,
        at: n.at,
      })),
  }))
}

/** Decrypts many values at once and hands out each by what was stored. Empty for what was never sealed. */
async function opener(ctx: Ctx, sealed: (string | null)[]): Promise<(value: string | null) => string | null> {
  const values = [...new Set(sealed.filter((s): s is string => s !== null))]
  const plain = await ctx.unseal(values)
  const known = new Map(values.map((v, i) => [v, plain[i] ?? '']))
  return (value) => (value === null ? null : (known.get(value) ?? null))
}

/** Rows from before encryption have their facts in the open column. */
function factsOf(
  row: { facts: unknown; factsSealed: string | null },
  read: (value: string | null) => string | null,
): Record<string, string> {
  const sealed = read(row.factsSealed)
  return (sealed ? JSON.parse(sealed) : row.facts) as Record<string, string>
}

async function addNote(ctx: Ctx, incidentId: string, text: string, fileIds: string[] = []) {
  await ctx.tx
    .insertInto('compliance.incidentNote')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      incidentId,
      textSealed: await ctx.seal(text),
      fileIds,
      byName: ctx.actor.name,
      at: ctx.now.toISOString(),
    })
    .execute()
}

const RETURNED_AS = { foreign_object: 'foreign_object', allergy: 'allergic_reaction' } as const

/** A dish came back with something in it, or hurt somebody with an allergy: that is an incident to follow up. */
export async function incidentForReturn(
  ctx: Ctx,
  dish: EventPayload<'ordering.dish_returned'>,
  happenedAt: string,
): Promise<void> {
  if (dish.problem !== 'foreign_object' && dish.problem !== 'allergy') return
  await ctx.lock(`compliance.incident:${dish.returnId}`)
  const opened = await ctx.tx
    .selectFrom('compliance.incident')
    .select('id')
    .where('sourceId', '=', dish.returnId)
    .executeTakeFirst()
  if (opened) return
  await reportIncident(
    ctx,
    {
      kind: RETURNED_AS[dish.problem],
      happenedAt: new Date(happenedAt).toISOString(),
      // What the guest said is health data and stays with the return, where it is sealed.
      summary: `Came back on order #${dish.orderNumber}: ${dish.name}. Recorded by ${dish.byName}.`,
      orderRef: `#${dish.orderNumber}`,
    },
    dish.returnId,
  )
}

export async function reportIncident(ctx: Ctx, input: IncidentInput, sourceId?: string) {
  const happened = new Date(input.happenedAt)
  if (happened.getTime() > ctx.now.getTime() + 60_000) {
    throw invalid('date_in_future', 'The date cannot be in the future')
  }
  const id = ctx.newId()
  const number = await ctx.nextNumber('compliance.incident')
  await ctx.tx
    .insertInto('compliance.incident')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      number,
      kind: input.kind,
      happenedAt: happened.toISOString(),
      // Illness and how to reach the guest are health data, sealed like allergies.
      summarySealed: await ctx.seal(input.summary),
      guestName: input.guestName || null,
      guestPhoneSealed: input.guestPhone ? await ctx.seal(input.guestPhone) : null,
      orderRef: input.orderRef || null,
      factsSealed: await ctx.seal(JSON.stringify(input.facts ?? {})),
      sourceId: sourceId ?? null,
    })
    .execute()
  const name = INCIDENT_GUIDES[input.kind].name
  await ctx.notify({
    kind: 'compliance.incident_reported',
    severity: input.kind === 'complaint' ? 'warning' : 'critical',
    params: { what: name.en, whatAr: name.ar, number },
    link: '/compliance/incidents',
    permission: 'compliance.manage',
    dedupeKey: `compliance.incident:${id}`,
  })
  await ctx.audit('compliance.incident_reported', {
    entity: 'incident',
    entityId: id,
    details: { kind: input.kind, number },
  })
  await ctx.live('compliance')
  return { id, number }
}

export async function updateIncident(
  ctx: Ctx,
  id: string,
  body: BodyOf<typeof complianceApi.updateIncident>,
) {
  const row = await ctx.tx
    .selectFrom('compliance.incident')
    .selectAll()
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Incident')
  await checkFiles(ctx, body.fileIds)
  // Doctor's notes and reports about a guest's or a colleague's health.
  for (const fileId of body.fileIds) await protectFile(ctx, fileId, 'compliance.manage')
  const facts = factsOf(row, await opener(ctx, [row.factsSealed]))
  const changed: string[] = []
  // The history keeps what a fact said before it was changed.
  for (const [key, value] of Object.entries(body.facts ?? {})) {
    if ((facts[key] ?? '') !== value) changed.push(`${key}: "${facts[key] ?? ''}" → "${value}"`)
  }
  const values = {
    ...(body.facts
      ? { factsSealed: await ctx.seal(JSON.stringify({ ...facts, ...body.facts })), facts: json({}) }
      : {}),
    ...(body.stepsDone ? { stepsDone: body.stepsDone } : {}),
    ...(body.status ? { status: body.status } : {}),
  }
  if (Object.keys(values).length > 0) {
    await ctx.tx.updateTable('compliance.incident').set(values).where('id', '=', id).execute()
  }
  if (body.status && body.status !== row.status) changed.push(body.status === 'closed' ? '✓' : '↺')
  const text = [body.note, ...changed].filter(Boolean).join('\n')
  if (text || body.fileIds.length) await addNote(ctx, id, text || '+', body.fileIds)
  await ctx.audit('compliance.incident_updated', {
    entity: 'incident',
    entityId: id,
    // Which facts changed, never what they say: the activity log is not encrypted.
    details: { status: body.status, changed: Object.keys(body.facts ?? {}), steps: body.stepsDone },
  })
  await ctx.live('compliance')
  return { ok: true as const }
}
