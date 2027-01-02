import type { BodyOf, Fine, FineStep, FinesBook, finesApi } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { protectFile } from '../../../platform/files.ts'
import { listNames } from '../../identity/index.ts'
import { earlierSameKind, fineState } from '../domain/fines.ts'
import { visibleBranches } from './items.ts'
import { idOf } from './setup.ts'
import { checkFiles, today } from './shared.ts'

async function keepPapers(ctx: Ctx, ids: readonly string[]): Promise<void> {
  await checkFiles(ctx, ids)
  for (const id of ids) await protectFile(ctx, id, 'compliance.view')
}

/** Fines of these branches with their steps, as rows. */
export async function fineRows(ctx: Ctx, branchIds: readonly string[]) {
  if (branchIds.length === 0) return []
  const fines = await ctx.tx
    .selectFrom('compliance.fine')
    .selectAll()
    .where('branchId', 'in', [...branchIds])
    .orderBy('issuedOn', 'desc')
    .orderBy('id', 'desc')
    .execute()
  if (fines.length === 0) return []
  const steps = await ctx.tx
    .selectFrom('compliance.fineStep')
    .selectAll()
    .where(
      'fineId',
      'in',
      fines.map((f) => f.id),
    )
    .orderBy('createdAt')
    .orderBy('id')
    .execute()
  const day = today(ctx)
  return fines.map((fine) => {
    const own = steps.filter((s) => s.fineId === fine.id)
    const facts = own.map((s) => ({
      kind: s.kind as FineStep['kind'],
      outcome: s.outcome as FineStep['outcome'],
      amountFils: s.amountFils,
      payBy: s.payBy,
    }))
    return { fine, steps: own, state: fineState(fine, facts, day) }
  })
}

export async function finesBook(ctx: Ctx): Promise<FinesBook> {
  const rows = await fineRows(ctx, await visibleBranches(ctx))
  const names = await listNames(ctx)
  const name = new Map(names.map((p) => [p.id, p.name]))
  const yearAgo = addDays(today(ctx), -365)
  // A withdrawn entry is no fine, so it makes nothing a repeat.
  const real = rows
    .filter((r) => r.state.status !== 'withdrawn' && r.state.status !== 'cancelled')
    .map((r) => r.fine)
  const fines: Fine[] = rows.map(({ fine, steps, state }) => ({
    id: fine.id,
    branchId: fine.branchId,
    visitViolationId: fine.visitViolationId,
    authority: fine.authority,
    reference: fine.reference,
    category: fine.category as Fine['category'],
    what: fine.what,
    place: fine.place,
    issuedOn: fine.issuedOn,
    amountFils: state.amountFils,
    originalFils: fine.amountFils,
    payBy: state.payBy,
    objectBy: fine.objectBy,
    status: state.status,
    overdue: state.overdue,
    daysLeft: state.daysLeft,
    next: state.next,
    fileIds: fine.fileIds,
    prevention: fine.prevention,
    preventionUserId: fine.preventionUserId,
    preventionUserName: fine.preventionUserId ? (name.get(fine.preventionUserId) ?? null) : null,
    preventionDue: fine.preventionDue,
    preventionDone: state.prevented,
    earlierSameKind: earlierSameKind(fine, real),
    steps: steps.map((s) => ({
      kind: s.kind as FineStep['kind'],
      on: s.happenedOn,
      outcome: s.outcome as FineStep['outcome'],
      amountFils: s.amountFils,
      paidFrom: s.paidFrom as FineStep['paidFrom'],
      reference: s.reference,
      note: s.note,
      proofIds: s.proofIds,
      byName: s.byName,
    })),
  }))
  const open = fines.filter((f) => f.status === 'to_pay' || f.status === 'objected')
  return {
    openFils: open.reduce((sum, f) => sum + f.amountFils, 0),
    overdueCount: fines.filter((f) => f.overdue).length,
    paidYearFils: fines
      .flatMap((f) => f.steps)
      .filter((s) => s.kind === 'paid' && s.on >= yearAgo)
      .reduce((sum, s) => sum + (s.amountFils ?? 0), 0),
    // What waits comes first, the soonest day on top.
    fines: fines.sort(
      (a, b) =>
        Number(b.next !== null) - Number(a.next !== null) ||
        Number(b.overdue) - Number(a.overdue) ||
        (a.daysLeft ?? 99_999) - (b.daysLeft ?? 99_999) ||
        b.issuedOn.localeCompare(a.issuedOn),
    ),
    people: names.filter((p) => p.active).map(({ id, name }) => ({ id, name })),
  }
}

const same = (text: string | null | undefined) => (text ?? '').trim().toLowerCase()

export async function addFine(ctx: Ctx, input: BodyOf<typeof finesApi.add>) {
  const day = today(ctx)
  if (input.issuedOn > day) throw invalid('date_in_future', 'The date cannot be in the future')
  if ((input.payBy && input.payBy < input.issuedOn) || (input.objectBy && input.objectBy < input.issuedOn)) {
    throw invalid('fine_date_order', 'The last day cannot be before the day of the fine')
  }
  await keepPapers(ctx, input.fileIds)
  if (input.reference) {
    // Taken one at a time, so that two people with one notice in hand make one entry.
    await ctx.lock('compliance.fine_reference')
    const rows = await ctx.tx
      .selectFrom('compliance.fine')
      .select(['id', 'authority', 'reference', 'branchId'])
      .execute()
    const matches = rows.filter(
      (r) => same(r.reference) === same(input.reference) && same(r.authority) === same(input.authority),
    )
    if (matches.length > 0) {
      const withdrawn = await ctx.tx
        .selectFrom('compliance.fineStep')
        .select('fineId')
        .where('kind', '=', 'withdrawn')
        .where(
          'fineId',
          'in',
          matches.map((m) => m.id),
        )
        .execute()
      if (matches.length > withdrawn.length) {
        throw conflict('fine_already_recorded', 'This notice is in the book already')
      }
    }
  }
  const id = ctx.newId()
  await ctx.tx
    .insertInto('compliance.fine')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      authority: input.authority,
      reference: input.reference || null,
      category: input.category,
      what: input.what,
      place: input.place || null,
      issuedOn: input.issuedOn,
      amountFils: input.amountFils,
      payBy: input.payBy ?? null,
      objectBy: input.objectBy ?? null,
      fileIds: input.fileIds,
      recordedByName: ctx.actor.name,
    })
    .execute()
  await ctx.audit('compliance.fine_added', {
    entity: 'fine',
    entityId: id,
    details: { authority: input.authority, amountFils: input.amountFils },
  })
  await ctx.live('compliance')
  return { id }
}

/** A violation that came with a fine goes into the book by itself, once. */
export async function finesOfViolations(
  ctx: Ctx,
  visit: { authority: string; visitedOn: string },
  violations: readonly { id: string; text: string; fineFils: number; photoIds: string[] }[],
): Promise<void> {
  const fined = violations.filter((v) => v.fineFils > 0)
  if (fined.length === 0) return
  await ctx.tx
    .insertInto('compliance.fine')
    .values(
      fined.map((v) => ({
        id: idOf(ctx, 'compliance.fine', v.id),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        visitViolationId: v.id,
        authority: visit.authority,
        category: 'food_safety',
        what: v.text,
        issuedOn: visit.visitedOn,
        amountFils: v.fineFils,
        fileIds: v.photoIds,
        recordedByName: ctx.actor.name,
      })),
    )
    .onConflict((c) => c.doNothing())
    .execute()
}

async function ownFine(ctx: Ctx, id: string) {
  const row = await ctx.tx
    .selectFrom('compliance.fine')
    .selectAll()
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Fine')
  return row
}

export async function changeFine(ctx: Ctx, id: string, body: BodyOf<typeof finesApi.change>) {
  const fine = await ownFine(ctx, id)
  if ((body.payBy && body.payBy < fine.issuedOn) || (body.objectBy && body.objectBy < fine.issuedOn)) {
    throw invalid('fine_date_order', 'The last day cannot be before the day of the fine')
  }
  if (body.preventionUserId && !(await listNames(ctx)).some((p) => p.id === body.preventionUserId)) {
    throw invalid('unknown_person', 'Choose a person who works here')
  }
  const values = {
    payBy: body.payBy,
    objectBy: body.objectBy,
    place: body.place || null,
    prevention: body.prevention || null,
    preventionUserId: body.preventionUserId,
    preventionDue: body.preventionDue,
  }
  await ctx.tx.updateTable('compliance.fine').set(values).where('id', '=', id).execute()
  await ctx.audit('compliance.fine_changed', { entity: 'fine', entityId: id, details: values })
  await ctx.live('compliance', { id })
  return { ok: true as const }
}

export async function addFineStep(ctx: Ctx, id: string, body: BodyOf<typeof finesApi.step>) {
  const fine = await ownFine(ctx, id)
  if (body.on > today(ctx)) throw invalid('date_in_future', 'The date cannot be in the future')
  if (body.on < fine.issuedOn) {
    throw invalid('fine_date_order', 'The last day cannot be before the day of the fine')
  }
  const [row] = await fineRows(ctx, [fine.branchId]).then((rows) => rows.filter((r) => r.fine.id === id))
  if (!row) throw notFound('Fine')
  const { steps, state } = row
  const has = (kind: string) => steps.some((s) => s.kind === kind)
  const waiting = state.status === 'to_pay' || state.status === 'objected'
  if (body.kind !== 'prevented' && !waiting) {
    throw conflict('fine_not_open', 'This fine is paid or closed already')
  }
  if (has(body.kind)) throw conflict('fine_step_done', 'This is recorded already')
  if (body.kind === 'objected' && fine.objectBy && body.on > fine.objectBy) {
    throw invalid('fine_objection_late', 'The last day to object had passed by then')
  }
  if (body.kind === 'decided') {
    if (!has('objected')) throw invalid('fine_not_objected', 'Record the objection first')
    if (body.outcome === 'reduced' && !body.amountFils) {
      throw invalid('fine_new_amount', 'Enter the new amount')
    }
  }
  if (body.kind === 'prevented' && !fine.prevention) {
    throw invalid('fine_no_prevention', 'First write what stops the next one')
  }
  if (body.kind === 'paid') {
    // What is written here goes into the books, so it is held to the fine.
    if (body.amountFils > state.amountFils) {
      throw invalid('fine_overpaid', 'This is more than the fine')
    }
    // The owner's own money is a matter of the whole company.
    if (body.paidFrom === 'owner_capital') await ctx.requireEverywhere('compliance.manage')
  }
  await keepPapers(ctx, body.proofIds)
  await ctx.tx
    .insertInto('compliance.fineStep')
    .values({
      // One of each kind for a fine, on every server: a fine is not paid twice.
      id: idOf(ctx, 'compliance.fine_step', id, body.kind),
      companyId: ctx.companyId,
      branchId: fine.branchId,
      fineId: id,
      kind: body.kind,
      happenedOn: body.on,
      outcome: body.kind === 'decided' ? body.outcome : null,
      amountFils:
        body.kind === 'paid'
          ? body.amountFils
          : body.kind === 'decided' && body.outcome === 'reduced'
            ? (body.amountFils ?? null)
            : null,
      payBy: body.kind === 'decided' ? (body.payBy ?? null) : null,
      paidFrom: body.kind === 'paid' ? body.paidFrom : null,
      reference: body.kind === 'paid' ? body.reference || null : null,
      note: body.note || null,
      proofIds: body.proofIds,
      byName: ctx.actor.name,
    })
    .execute()
  if (body.kind === 'paid' && body.paidFrom !== 'recorded_already') {
    await ctx.emit('compliance.fine_paid', {
      fineId: id,
      branchId: fine.branchId,
      paidOn: body.on,
      amountFils: body.amountFils,
      paidFrom: body.paidFrom,
      authority: fine.authority,
      reference: fine.reference,
    })
  }
  await ctx.audit(`compliance.fine_${body.kind}`, {
    entity: 'fine',
    entityId: id,
    details: { on: body.on, ...(body.kind === 'paid' ? { amountFils: body.amountFils } : {}) },
  })
  await ctx.live('compliance', { id })
  return { ok: true as const }
}
