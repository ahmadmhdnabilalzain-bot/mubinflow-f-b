import { addDays, addMonths } from '@mubinflow/core'
import {
  IN_CHARGE_GRACE,
  type Requirement,
  requirement,
  requirementsFor,
  TRAINED_MANAGERS,
} from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { branchesRunHere } from '../../../platform/responsibility.ts'
import { getBranch } from '../../identity/index.ts'
import { type BranchCertificates, certificatesOfBranch, type StaffCertificate } from '../../people/index.ts'
import { idOf, profileOf, storedAnswers } from './setup.ts'
import { today } from './shared.ts'

/**
 * Health cards and training are typed once, in the staff file. This keeps the branch's list in step with them,
 * so inspection and reminders cover them. Numbers and scans stay in the staff file.
 */

/** Who a record from the staff file says it came from. It is also how such a record is recognised. */
const FROM_STAFF_FILE = 'Staff file · ملف الموظف'

/** Why the product itself set an entry aside. Only this reason is undone by itself. */
const NOT_ON_FILE = 'Not in the staff files under this name'

/** Rules each course satisfies. Which of them a branch has depends on its emirate. */
const COURSE_RULES: Record<string, string[]> = {
  basic_food_safety: ['basic_training_dxb', 'efst_auh', 'ghp_shj'],
  good_hygiene: ['ghp_shj'],
  person_in_charge: ['pic_dxb', 'fsi_rak', 'supervisor_ajm'],
}

/** The note on the record that gives the days to replace a person in charge who left. */
export const IN_CHARGE_LEFT = 'The certified person left. Name a replacement within 30 days'

/** Courses that count towards the managers trained in good hygiene practice. */
const MANAGER_COURSES = ['basic_food_safety', 'good_hygiene']

const rulesOf = (c: StaffCertificate): string[] =>
  c.kind === 'health_card' ? ['health_card'] : (COURSE_RULES[c.course ?? ''] ?? [])

interface Item {
  id: string
  ruleKey: string | null
  holderName: string
  dismissedReason: string | null
}

async function ensureItem(
  ctx: Ctx,
  branchId: string,
  items: Item[],
  rule: Requirement,
  holderName: string,
): Promise<Item> {
  const found = items.find((i) => i.ruleKey === rule.key && i.holderName === holderName)
  if (found) return found
  const inserted = await ctx.tx
    .insertInto('compliance.item')
    .values({
      id: idOf(ctx, branchId, 'item', rule.key, ...(holderName ? [holderName] : [])),
      companyId: ctx.companyId,
      branchId,
      ruleKey: rule.key,
      holder: rule.holder,
      holderName,
      essential: rule.essential ?? false,
      leadDays: rule.leadDays,
    })
    .onConflict((c) => c.doNothing())
    .returning(['id', 'ruleKey', 'holderName', 'dismissedReason'])
    .executeTakeFirst()
  const item = inserted ?? { id: '', ruleKey: rule.key, holderName, dismissedReason: null }
  if (inserted) items.push(inserted)
  return item
}

const latestRecord = (ctx: Ctx, itemId: string) =>
  ctx.tx
    .selectFrom('compliance.itemRecord')
    .select(['id', 'expiresOn', 'recordedByName', 'note'])
    .where('itemId', '=', itemId)
    .orderBy('recordedAt', 'desc')
    .orderBy('id', 'desc')
    .executeTakeFirst()

async function addRecord(
  ctx: Ctx,
  branchId: string,
  item: Item,
  previousId: string | undefined,
  record: { issuedOn: string | null; expiresOn: string | null; note: string | null },
) {
  await ctx.tx
    .insertInto('compliance.itemRecord')
    .values({
      // The same on every server, so a record noted twice is one record.
      id: idOf(ctx, branchId, 'from_staff', item.id, previousId ?? 'first', record.expiresOn ?? 'open'),
      companyId: ctx.companyId,
      branchId,
      itemId: item.id,
      number: null,
      ...record,
      fileIds: [],
      recordedBy: null,
      recordedByName: FROM_STAFF_FILE,
      recordedAt: ctx.now.toISOString(),
      deviceId: null,
    })
    .onConflict((c) => c.doNothing())
    .execute()
  if (item.dismissedReason) {
    await ctx.tx
      .updateTable('compliance.item')
      .set({ dismissedReason: null })
      .where('id', '=', item.id)
      .execute()
  }
}

/** Two courses may satisfy one rule: only the one that lasts longest counts for a person. */
function longestPerRule(certificates: readonly StaffCertificate[]): [string, StaffCertificate][] {
  const best = new Map<string, [string, StaffCertificate]>()
  for (const c of certificates) {
    for (const key of rulesOf(c)) {
      const id = `${key}/${c.name}`
      const held = best.get(id)?.[1]
      if (!held || (c.expiresOn ?? '9999') > (held.expiresOn ?? '9999')) best.set(id, [key, c])
    }
  }
  return [...best.values()]
}

/** A newer certificate replaces what is there. A correction only replaces what came from the staff file. */
async function note(ctx: Ctx, branchId: string, item: Item, rule: Requirement, c: StaffCertificate) {
  // A paper that runs out needs its end date.
  if (rule.renewMonths !== null && !c.expiresOn) return false
  const latest = await latestRecord(ctx, item.id)
  const newer = !latest || (latest.expiresOn !== null && (c.expiresOn ?? '9999') > latest.expiresOn)
  const corrected = latest?.recordedByName === FROM_STAFF_FILE && latest.expiresOn !== c.expiresOn
  if (!item.id || (!newer && !corrected)) {
    return false
  }
  await addRecord(ctx, branchId, item, latest?.id, {
    issuedOn: c.completedOn,
    expiresOn: c.expiresOn,
    note: rule.holder === 'branch' ? c.name : null,
  })
  return true
}

export async function followStaffCertificates(ctx: Ctx, branchId: string): Promise<void> {
  const answers = await storedAnswers(ctx, branchId)
  // A branch whose list was never made gets it first; there is nothing to follow into.
  if (answers === null) return
  await ctx.lock(`compliance.setup:${branchId}`)
  const branch = await getBranch(ctx, branchId)
  const wanted = new Set(requirementsFor(profileOf(branch, answers.answers), today(ctx)).map((r) => r.key))
  const certificates: BranchCertificates = await certificatesOfBranch(ctx, branchId)
  const items: Item[] = await ctx.tx
    .selectFrom('compliance.item')
    .select(['id', 'ruleKey', 'holderName', 'dismissedReason'])
    .where('branchId', '=', branchId)
    .where('ruleKey', 'is not', null)
    .execute()
  let changed = false
  const inCharge: Requirement[] = []
  for (const key of COURSE_RULES.person_in_charge ?? []) {
    const rule = requirement(key)
    if (rule && wanted.has(key) && rule.holder === 'branch') inCharge.push(rule)
  }
  for (const [key, c] of longestPerRule(certificates.current)) {
    const rule = requirement(key)
    if (!rule || !wanted.has(key) || rule.holder !== 'staff') continue
    const item = await ensureItem(ctx, branchId, items, rule, c.name)
    // Back in the branch, or back under the old name.
    if (item.dismissedReason === NOT_ON_FILE) {
      await ctx.tx
        .updateTable('compliance.item')
        .set({ dismissedReason: null })
        .where('id', '=', item.id)
        .execute()
      item.dismissedReason = null
      changed = true
    }
    changed = (await note(ctx, branchId, item, rule, c)) || changed
  }
  for (const rule of inCharge) {
    const certified = certificates.current
      .filter((c) => c.course === 'person_in_charge' && (!c.expiresOn || c.expiresOn >= today(ctx)))
      .sort((a, b) => (b.expiresOn ?? '9999').localeCompare(a.expiresOn ?? '9999'))[0]
    const item = await ensureItem(ctx, branchId, items, rule, '')
    if (certified) {
      changed = (await note(ctx, branchId, item, rule, certified)) || changed
      continue
    }
    const latest = await latestRecord(ctx, item.id)
    if (latest?.recordedByName !== FROM_STAFF_FILE || (latest.expiresOn ?? '9999') < today(ctx)) continue
    // The certified person is no longer here. Dubai gives days to replace them; counted from when it is seen.
    if (latest.note === IN_CHARGE_LEFT) continue
    const graced = IN_CHARGE_GRACE.emirates.includes(branch.emirate)
    await addRecord(ctx, branchId, item, latest.id, {
      issuedOn: null,
      expiresOn: addDays(today(ctx), graced ? IN_CHARGE_GRACE.certifyWithinDays : -1),
      note: graced ? IN_CHARGE_LEFT : 'No certified person in the staff files',
    })
    changed = true
  }
  changed = (await followManagers(ctx, branchId, items, certificates, wanted)) || changed
  // What came from the staff file and is no longer in it stops counting.
  const working = new Set(certificates.working)
  const held = new Set(certificates.current.flatMap((c) => rulesOf(c).map((key) => `${key}/${c.name}`)))
  for (const item of items) {
    if (item.dismissedReason || !item.holderName || held.has(`${item.ruleKey}/${item.holderName}`)) continue
    const latest = await latestRecord(ctx, item.id)
    if (latest?.recordedByName !== FROM_STAFF_FILE) continue
    if (!working.has(item.holderName)) {
      await ctx.tx
        .updateTable('compliance.item')
        .set({ dismissedReason: NOT_ON_FILE })
        .where('id', '=', item.id)
        .execute()
    } else if ((latest.expiresOn ?? '9999') >= today(ctx)) {
      // The certificate was taken off the file.
      await addRecord(ctx, branchId, item, latest.id, {
        issuedOn: null,
        expiresOn: addDays(today(ctx), -1),
        note: 'Removed from the staff file',
      })
    } else continue
    changed = true
  }
  if (changed) await ctx.live('compliance', { branchId })
}

/**
 * Sharjah asks for two trained managers besides the handlers. The line holds while two have training in date,
 * until the second longest of theirs runs out.
 */
async function followManagers(
  ctx: Ctx,
  branchId: string,
  items: Item[],
  certificates: BranchCertificates,
  wanted: ReadonlySet<string>,
): Promise<boolean> {
  const rule = requirement(TRAINED_MANAGERS.ruleKey)
  if (!rule || !wanted.has(rule.key)) return false
  const until = new Map<string, string>()
  for (const c of certificates.current) {
    if (c.job !== 'manager' || !MANAGER_COURSES.includes(c.course ?? '')) continue
    // Training with no end date on it is counted for the cycle the product assumes.
    const end = c.expiresOn ?? (c.completedOn ? addMonths(c.completedOn, rule.renewMonths ?? 36) : null)
    if (!end || end < today(ctx)) continue
    if (end > (until.get(c.staffId) ?? '')) until.set(c.staffId, end)
  }
  const ends = [...until.values()].sort().reverse()
  const held = ends[TRAINED_MANAGERS.count - 1]
  const item = await ensureItem(ctx, branchId, items, rule, '')
  const latest = await latestRecord(ctx, item.id)
  if (held) {
    if (latest && latest.recordedByName !== FROM_STAFF_FILE) return false
    if (latest?.expiresOn === held || !item.id) return false
    await addRecord(ctx, branchId, item, latest?.id, { issuedOn: null, expiresOn: held, note: null })
    return true
  }
  if (latest?.recordedByName !== FROM_STAFF_FILE || (latest.expiresOn ?? '9999') < today(ctx)) return false
  await addRecord(ctx, branchId, item, latest.id, {
    issuedOn: null,
    expiresOn: addDays(today(ctx), -1),
    note: 'Fewer than two trained managers in the staff files',
  })
  return true
}

/** Every branch this server keeps the list of. */
export async function followStaffCertificatesHere(ctx: Ctx): Promise<void> {
  for (const branchId of await branchesRunHere(ctx)) await followStaffCertificates(ctx, branchId)
}
