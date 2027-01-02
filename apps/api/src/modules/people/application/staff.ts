import type {
  BankInput,
  DocumentInput,
  DocumentKind,
  Establishment,
  PayInput,
  Sensitive,
  Staff,
  StaffDetail,
  StaffImportResult,
  StaffImportRow,
  TeamOverview,
} from '@mubinflow/contracts'
import { StaffInput } from '@mubinflow/contracts'
import { addDays, daysBetween, localDate } from '@mubinflow/core'
import { emiratiRules, JUVENILE } from '@mubinflow/uae-rules'
import type { Selectable } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import type { DB } from '../../../platform/db-types.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { protectFile } from '../../../platform/files.ts'
import { followsCloud } from '../../../platform/responsibility.ts'
import { entityAt, listBranches, listLegalEntities, listNames } from '../../identity/index.ts'
import { emiratisation } from '../domain/emiratis.ts'
import { readDate, readDirhams, readJob } from '../domain/import.ts'
import { ageOn } from '../domain/time.ts'
import { type StaffRow, toStaff } from '../infrastructure/mappers.ts'
import {
  allStaff,
  branchesWith,
  findStaff,
  myStaff,
  reaches,
  refuseOwn,
  requireStaff,
  staffFor,
  unsealEach,
} from './common.ts'
import { payrollSettings } from './settings.ts'

const documents = (ctx: Ctx) =>
  ctx.tx.selectFrom('people.document').where('removedAt', 'is', null).orderBy('expiresOn')

export async function listStaff(ctx: Ctx): Promise<Staff[]> {
  const rows = await staffFor(ctx, 'people.view_staff')
  const expiring = await documents(ctx)
    .select(['staffId', 'kind', 'expiresOn'])
    .where('expiresOn', 'is not', null)
    .execute()
  return rows.map((row) => {
    const first = expiring.find((d) => d.staffId === row.id)
    return toStaff(row, first ? { kind: first.kind as DocumentKind, on: first.expiresOn as string } : null)
  })
}

export async function listAccounts(ctx: Ctx) {
  const names = await listNames(ctx)
  const linked = new Set(
    (await ctx.tx.selectFrom('people.staff').select('userId').where('userId', 'is not', null).execute()).map(
      (r) => r.userId,
    ),
  )
  return names
    .filter((n) => n.active)
    .map((n) => ({ id: n.id, name: n.name, nameAr: n.nameAr, linked: linked.has(n.id) }))
}

const toDocument = (d: Selectable<DB['people.document']>): StaffDetail['documents'][number] => ({
  id: d.id,
  staffId: d.staffId,
  kind: d.kind as DocumentKind,
  issuedOn: d.issuedOn,
  expiresOn: d.expiresOn,
  fileId: d.fileId,
  hasNumber: !!d.numberSealed,
  course: d.course as StaffDetail['documents'][number]['course'],
  provider: d.provider,
})

export async function getStaff(ctx: Ctx, id: string): Promise<StaffDetail> {
  const row = await requireStaff(ctx, id, 'people.view_staff')
  const rows = await documents(ctx).selectAll().where('staffId', '=', id).execute()
  const next = rows.find((d) => d.expiresOn)
  return {
    ...toStaff(row, next ? { kind: next.kind as DocumentKind, on: next.expiresOn as string } : null),
    documents: rows.map(toDocument),
  }
}

export async function saveStaff(ctx: Ctx, id: string, input: StaffInput): Promise<StaffDetail> {
  await ctx.lock(`people.staff:${id}`)
  const before = await findStaff(ctx, id)
  const allowed = branchesWith(ctx, 'people.manage_staff')
  if (before && !reaches(allowed, before)) throw notFound('Staff member')
  // Branches the person saving does not manage stay as they were.
  const outside = allowed ? (before?.branchIds ?? []).filter((b) => !allowed.has(b)) : []
  const branchIds = [
    ...new Set([...input.branchIds, ...outside, ...(input.homeBranchId ? [input.homeBranchId] : [])]),
  ]
  const known = new Set((await listBranches(ctx)).map((b) => b.id))
  if (branchIds.some((b) => !known.has(b))) throw notFound('Branch')
  if (
    allowed &&
    (branchIds.length === 0 || branchIds.some((b) => !allowed.has(b) && !before?.branchIds.includes(b)))
  ) {
    throw invalid('branch_not_yours', 'You can only add staff to branches you manage')
  }
  // Nobody gives themselves someone's payslips or a bigger share.
  const me = ctx.actor.id
  const owner = ctx.actor.everywhere.has('identity.manage_company')
  const takesOver = !!before && input.userId === me && before.userId !== me
  const ownShare =
    before?.userId === me &&
    (before.tipPoints !== input.tipPoints || before.commissionBp !== input.commissionBp)
  if (!owner && (takesOver || ownShare)) {
    throw invalid('own_request', 'Someone else has to change this on your own file')
  }
  if (input.userId) {
    if (!(await listNames(ctx)).some((n) => n.id === input.userId)) throw notFound('Person')
    const taken = await ctx.tx
      .selectFrom('people.staff')
      .select('id')
      .where('userId', '=', input.userId)
      .where('id', '<>', id)
      .executeTakeFirst()
    if (taken) throw conflict('account_taken', 'This sign-in already belongs to another staff file')
  }
  if (input.birthDate && ageOn(input.birthDate, input.startDate) < JUVENILE.minAge) {
    throw invalid('too_young', 'Nobody under 15 may be employed', { age: JUVENILE.minAge })
  }
  const values = {
    userId: input.userId ?? null,
    name: input.name,
    nameAr: input.nameAr || null,
    job: input.job,
    homeBranchId: input.homeBranchId ?? null,
    branchIds,
    startDate: input.startDate,
    contractType: input.contractType,
    weeklyHours: input.weeklyHours,
    dailyHours: input.dailyHours,
    restDay: input.restDay,
    shiftWorker: input.shiftWorker,
    outdoor: input.outdoor,
    birthDate: input.birthDate ?? null,
    phone: input.phone || null,
  }
  const terms = {
    nationality: input.nationality ?? null,
    skilled: input.skilled,
    tipPoints: input.tipPoints,
    commissionBp: input.commissionBp,
  }
  await ctx.tx
    .insertInto('people.staff')
    .values({ id, companyId: ctx.companyId, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
  await ctx.tx
    .insertInto('people.staffTerms')
    .values({ id: ctx.newId(), companyId: ctx.companyId, staffId: id, ...terms })
    .onConflict((c) => c.columns(['companyId', 'staffId']).doUpdateSet(terms))
    .execute()
  // Where they work decides which branch holds their certificates.
  if (before) await ctx.emit('people.certificates_changed', { staffIds: [id] })
  await ctx.audit(before ? 'people.staff_changed' : 'people.staff_added', {
    entity: 'staff',
    entityId: id,
    details: { name: input.name, job: input.job },
  })
  await ctx.live('people', { id, branchId: null })
  return getStaff(ctx, id)
}

/** The person's own file: their terms, what they are paid, where it goes and their papers with numbers. */
export async function staffCopy(ctx: Ctx, me: StaffRow) {
  const rows = await documents(ctx).selectAll().where('staffId', '=', me.id).execute()
  const pay = await ctx.tx
    .selectFrom('people.pay')
    .select(['fromDate', 'basicFils', 'housingFils', 'transportFils', 'otherFils'])
    .where('staffId', '=', me.id)
    .orderBy('fromDate', 'desc')
    .execute()
  const bank = await ctx.tx
    .selectFrom('people.bank')
    .selectAll()
    .where('staffId', '=', me.id)
    .executeTakeFirst()
  const [labourPersonId = null, iban = null, salaryCardNo = null, ...numbers] = await unsealEach(ctx, [
    bank?.labourPersonIdSealed,
    bank?.ibanSealed,
    bank?.salaryCardSealed,
    ...rows.map((d) => d.numberSealed),
  ])
  return {
    staff: toStaff(me, null),
    pay,
    bank: { labourPersonId, routingCode: bank?.routingCode ?? null, iban, salaryCardNo } as BankInput,
    documents: rows.map((d, i) => ({
      ...toDocument(d),
      number: numbers[i] ?? null,
    })),
  }
}

/** Pay, bank details and document numbers. Every opening is written to the activity log. */
export async function openSensitive(ctx: Ctx, id: string): Promise<Sensitive> {
  const staff = await requireStaff(ctx, id, 'people.view_pay')
  await ctx.audit('people.sensitive_opened', { entity: 'staff', entityId: id, details: { name: staff.name } })
  const pay = await ctx.tx
    .selectFrom('people.pay')
    .select(['id', 'fromDate', 'basicFils', 'housingFils', 'transportFils', 'otherFils'])
    .where('staffId', '=', id)
    .orderBy('fromDate', 'desc')
    .orderBy('id', 'desc')
    .execute()
  const bank = await ctx.tx
    .selectFrom('people.bank')
    .select(['labourPersonIdSealed', 'routingCode', 'ibanSealed', 'salaryCardSealed'])
    .where('staffId', '=', id)
    .executeTakeFirst()
  const numbers = await documents(ctx).select(['id', 'numberSealed']).where('staffId', '=', id).execute()
  const [labourPersonId, iban, salaryCardNo] = await unsealEach(ctx, [
    bank?.labourPersonIdSealed,
    bank?.ibanSealed,
    bank?.salaryCardSealed,
  ])
  const opened = await unsealEach(
    ctx,
    numbers.map((n) => n.numberSealed),
  )
  return {
    pay,
    bank: {
      labourPersonId: labourPersonId ?? null,
      routingCode: bank?.routingCode ?? null,
      iban: iban ?? null,
      salaryCardNo: salaryCardNo ?? null,
    },
    documentNumbers: Object.fromEntries(
      numbers.flatMap((n, i) => (opened[i] ? [[n.id, opened[i] as string]] : [])),
    ),
  }
}

export async function addPay(ctx: Ctx, staffId: string, input: PayInput) {
  const staff = await requireStaff(ctx, staffId, 'people.manage_pay')
  refuseOwn(ctx, staff)
  await ctx.lock('people.payroll')
  const closed = await ctx.tx
    .selectFrom('people.payroll')
    .select('month')
    .where('status', '<>', 'draft')
    .where('month', '>=', input.fromDate.slice(0, 7))
    .executeTakeFirst()
  const first = await ctx.tx
    .selectFrom('people.pay')
    .select('id')
    .where('staffId', '=', staffId)
    .executeTakeFirst()
  // A first pay record may reach back, so payroll can be adopted part way through a year.
  if (closed && first) {
    throw invalid(
      'month_closed',
      'Payroll for that month is already approved. Start the new pay in a later month.',
    )
  }
  await ctx.tx
    .insertInto('people.pay')
    .values({ id: ctx.newId(), companyId: ctx.companyId, staffId, ...input })
    .execute()
  await ctx.audit('people.pay_changed', {
    entity: 'staff',
    entityId: staffId,
    details: { name: staff.name, fromDate: input.fromDate },
  })
  await ctx.live('people', { id: staffId, branchId: null })
  return { ok: true as const }
}

export async function saveBank(ctx: Ctx, staffId: string, input: BankInput) {
  const staff = await requireStaff(ctx, staffId, 'people.manage_pay')
  const sealed = async (value: string | null | undefined) => (value ? ctx.seal(value) : null)
  const values = {
    labourPersonIdSealed: await sealed(input.labourPersonId),
    routingCode: input.routingCode || null,
    ibanSealed: await sealed(input.iban),
    salaryCardSealed: await sealed(input.salaryCardNo),
  }
  await ctx.tx
    .insertInto('people.bank')
    .values({ id: ctx.newId(), companyId: ctx.companyId, staffId, ...values })
    .onConflict((c) => c.columns(['companyId', 'staffId']).doUpdateSet(values))
    .execute()
  await ctx.audit('people.bank_changed', {
    entity: 'staff',
    entityId: staffId,
    details: { name: staff.name },
  })
  return { ok: true as const }
}

export async function saveDocument(ctx: Ctx, id: string, input: DocumentInput) {
  const staff = await requireStaff(ctx, input.staffId, 'people.manage_staff')
  const before = await ctx.tx
    .selectFrom('people.document')
    .select(['staffId', 'numberSealed', 'course', 'provider'])
    .where('id', '=', id)
    .executeTakeFirst()
  if (before && before.staffId !== staff.id) throw notFound('Document')
  if (input.fileId) await protectFile(ctx, input.fileId, 'people.view_staff')
  const values = {
    kind: input.kind,
    // Left out keeps the number. Empty removes it.
    numberSealed:
      input.number === undefined || input.number === null
        ? (before?.numberSealed ?? null)
        : input.number
          ? await ctx.seal(input.number)
          : null,
    issuedOn: input.issuedOn ?? null,
    expiresOn: input.expiresOn ?? null,
    fileId: input.fileId ?? null,
    removedAt: null,
    // Left out keeps what was there. Only training records have them.
    course: input.kind === 'food_training' ? (input.course ?? before?.course ?? 'basic_food_safety') : null,
    provider:
      input.kind === 'food_training'
        ? input.provider === undefined
          ? (before?.provider ?? null)
          : input.provider || null
        : null,
  }
  await ctx.tx
    .insertInto('people.document')
    .values({ id, companyId: ctx.companyId, staffId: staff.id, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
  await ctx.audit('people.document_saved', {
    entity: 'staff',
    entityId: staff.id,
    details: { name: staff.name, kind: input.kind, expiresOn: input.expiresOn ?? null },
  })
  if (input.kind === 'health_card' || input.kind === 'food_training' || before?.course) {
    await ctx.emit('people.certificates_changed', { staffIds: [staff.id] })
  }
  await ctx.live('people', { id: staff.id, branchId: null })
  return { ok: true as const }
}

export async function removeDocument(ctx: Ctx, id: string) {
  const row = await ctx.tx
    .selectFrom('people.document')
    .select(['staffId', 'kind'])
    .where('id', '=', id)
    .executeTakeFirst()
  if (!row) throw notFound('Document')
  const staff = await requireStaff(ctx, row.staffId, 'people.manage_staff')
  await ctx.tx
    .updateTable('people.document')
    .set({ removedAt: ctx.now.toISOString() })
    .where('id', '=', id)
    .execute()
  await ctx.audit('people.document_removed', {
    entity: 'staff',
    entityId: staff.id,
    details: { name: staff.name, kind: row.kind },
  })
  if (row.kind === 'health_card' || row.kind === 'food_training') {
    await ctx.emit('people.certificates_changed', { staffIds: [staff.id] })
  }
  await ctx.live('people', { id: staff.id, branchId: null })
  return { ok: true as const }
}

export async function overview(ctx: Ctx): Promise<TeamOverview> {
  const today = localDate(ctx.now)
  const staff = (await staffFor(ctx, 'people.view_staff')).filter((s) => !s.endDate || s.endDate >= today)
  const ids = new Set(staff.map((s) => s.id))
  const emiratis = staff.filter((s) => s.nationality === 'uae').length
  const establishments = await establishmentsOf(ctx, staff)
  // The head of the page speaks for the largest establishment.
  const first = [...establishments].sort((a, b) => b.headcount - a.headcount)[0]
  const { emiratiSector: sector } = await payrollSettings(ctx)
  const rule = first?.rule ?? 'none'
  const needed = first?.needed ?? null
  const docs = await documents(ctx)
    .select(['staffId', 'kind', 'expiresOn'])
    .where('expiresOn', '<=', addDays(today, 90))
    .execute()
  const leave = await ctx.tx
    .selectFrom('people.leaveRequest')
    .select('staffId')
    .where('status', '=', 'requested')
    .execute()
  const corrections = await ctx.tx
    .selectFrom('people.correction')
    .select('staffId')
    .where('status', '=', 'requested')
    .execute()
  return {
    establishments,
    headcount: staff.length,
    emiratis,
    emiratisNeeded: needed,
    emiratisRule: rule,
    emiratisAskSector: rule === 'small' && sector === 'ask',
    expiring: docs.flatMap((d) => {
      const person = staff.find((s) => s.id === d.staffId)
      return person
        ? [
            {
              staffId: person.id,
              name: person.name,
              nameAr: person.nameAr,
              kind: d.kind as DocumentKind,
              expiresOn: d.expiresOn as string,
              daysLeft: daysBetween(today, d.expiresOn as string),
            },
          ]
        : []
    }),
    leaveWaiting: leave.filter((l) => ids.has(l.staffId)).length,
    correctionsWaiting: corrections.filter((c) => ids.has(c.staffId)).length,
  }
}

export async function importStaff(ctx: Ctx, rows: StaffImportRow[]): Promise<StaffImportResult> {
  await ctx.lock('people.staff_import')
  const known = new Set((await allStaff(ctx)).map((s) => s.name.trim().toLowerCase()))
  const maySetPay = ctx.can('people.manage_pay')
  const problems: StaffImportResult['problems'] = []
  const seen = new Set<string>()
  const people = rows.map((row, i) => {
    const name = row.name.trim()
    const job = readJob(row.job)
    const startDate = row.startDate.trim() ? readDate(row.startDate) : localDate(ctx.now)
    const money = [row.basic, row.housing, row.transport].map((cell) => (cell.trim() ? readDirhams(cell) : 0))
    const paid = [row.basic, row.housing, row.transport].some((cell) => cell.trim())
    const problem = (code: StaffImportResult['problems'][number]['code']) =>
      problems.push({ row: i + 1, code })
    const key = name.toLowerCase()
    if (!name || name.length > 120) problem('name')
    else if (known.has(key)) problem('exists')
    else if (seen.has(key)) problem('twice')
    seen.add(key)
    if (!job) problem('job')
    if (!startDate) problem('start')
    if (money.includes(null) || (paid && !money[0])) problem('amount')
    if (paid && !maySetPay) problem('pay_not_allowed')
    return { name, nameAr: row.nameAr.trim(), job, phone: row.phone.trim(), startDate, paid, money }
  })
  if (problems.length > 0) return { added: 0, problems }
  for (const person of people) {
    const id = ctx.newId()
    await saveStaff(
      ctx,
      id,
      StaffInput.parse({
        name: person.name,
        nameAr: person.nameAr || null,
        job: person.job,
        phone: person.phone || null,
        startDate: person.startDate,
        homeBranchId: ctx.branch,
        branchIds: [ctx.branch],
      }),
    )
    if (person.paid) {
      const [basicFils, housingFils, transportFils] = person.money as number[]
      await addPay(ctx, id, {
        fromDate: person.startDate as string,
        basicFils: basicFils ?? 0,
        housingFils: housingFils ?? 0,
        transportFils: transportFils ?? 0,
        otherFils: 0,
      })
    }
  }
  return { added: people.length, problems: [] }
}

/** How early a person is told that one of their own papers runs out. */
const PAPERS_WITHIN_DAYS = 60

export async function myPapers(ctx: Ctx) {
  const me = await myStaff(ctx)
  if (!me) return []
  const today = localDate(ctx.now)
  const rows = await documents(ctx)
    .select(['id', 'kind', 'expiresOn'])
    .where('staffId', '=', me.id)
    .where('expiresOn', '<=', addDays(today, PAPERS_WITHIN_DAYS))
    .execute()
  // A renewed paper of the same kind answers for the old one.
  const renewed = await documents(ctx)
    .select('kind')
    .where('staffId', '=', me.id)
    .where('expiresOn', '>', addDays(today, PAPERS_WITHIN_DAYS))
    .execute()
  const held = new Set(renewed.map((r) => r.kind))
  return rows
    .filter((r) => !held.has(r.kind))
    .map((r) => ({
      id: r.id,
      kind: r.kind as DocumentKind,
      expiresOn: r.expiresOn as string,
      daysLeft: daysBetween(today, r.expiresOn as string),
    }))
}

/** Nationality is not copied to venue servers, so the target is judged in the cloud only. */
export async function establishmentsOf(ctx: Ctx, staff: readonly StaffRow[]): Promise<Establishment[]> {
  if (await followsCloud(ctx.services, ctx.tx)) return []
  const today = localDate(ctx.now)
  const { emiratiSector } = await payrollSettings(ctx)
  const entities = await listLegalEntities(ctx)
  const of = new Map<string | null, string>()
  for (const branch of new Set(staff.map((s) => s.homeBranchId))) {
    of.set(branch, (await entityAt(ctx, branch)).id)
  }
  return entities.flatMap((entity) => {
    const here = staff.filter((s) => of.get(s.homeBranchId) === entity.id)
    if (here.length === 0) return []
    const report = emiratisation(here, emiratiRules(today), Number(today.slice(0, 4)), emiratiSector)
    return [{ id: entity.id, name: entity.name, nameAr: entity.nameAr, ...report }]
  })
}
