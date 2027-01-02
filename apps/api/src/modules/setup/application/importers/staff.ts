import { StaffInput, UserInput } from '@mubinflow/contracts'
import { runsCompanyWork } from '../../../../platform/responsibility.ts'
import { assertTellApart, createUser, listUsers, updateUser } from '../../../identity/index.ts'
import { addPay, listStaff, saveStaff, takeBackImportedStaff } from '../../../people/index.ts'
import { plain, readDate, readJob, readNumber, readRole, same } from '../../domain/parse.ts'
import { bad, type Cells, eachRow, type Importer, onceEach, type Written } from './types.ts'

const MONEY = ['basic', 'housing', 'transport', 'otherPay'] as const

/** What the row says about the person's employment, read before anything is written. */
function employment(cells: Cells, role: string | undefined) {
  const startDate = readDate(cells.startDate)
  if (startDate === null) throw bad('startDate', 'not_a_date')
  const typedJob = plain(cells.job)
  const job = readJob(typedJob || role)
  if (typedJob && !job) throw bad('job', 'unknown_value')
  const hours = readNumber(cells.weeklyHours)
  if (hours !== undefined && !(Number.isInteger(hours) && hours >= 1 && hours <= 48)) {
    throw bad('weeklyHours', 'not_a_number')
  }
  const pay = Object.fromEntries(
    MONEY.flatMap((key) => {
      const value = readNumber(cells[key])
      if (value === undefined) return []
      if (!(value >= 0) || value > 1_000_000) throw bad(key, 'not_a_number')
      return [[key, Math.round(value * 100)]]
    }),
  )
  if (!startDate && (typedJob || hours !== undefined || Object.keys(pay).length > 0)) {
    throw bad('startDate', 'needed')
  }
  if (Object.keys(pay).length > 0 && pay.basic === undefined) throw bad('basic', 'needed')
  return startDate ? { startDate, job: job ?? 'other', hours, pay } : null
}

/**
 * People who will sign in, and their staff files for the rota and payroll. A row with a start date gets a file; one
 * with a job here, a PIN or an email gets a sign-in. Somebody with the same name is left alone: a file never changes
 * what a person may do or earns.
 */
export const staffImporter: Importer = {
  permission: 'identity.manage_users',

  async run(ctx, input) {
    const written: Written[] = []
    const users = await listUsers(ctx)
    const names = new Set(users.filter((u) => u.status === 'active').map((u) => same(u.name)))
    const emails = new Set(users.flatMap((u) => (u.email ? [same(u.email)] : [])))
    const files = new Set(
      ctx.can('people.view_staff')
        ? (await listStaff(ctx)).filter((s) => !s.endDate).map((s) => same(s.name))
        : [],
    )
    const once = onceEach('name')
    const rows = await eachRow(
      ctx,
      input,
      (c) => c.name ?? '',
      async (cells) => {
        const name = plain(cells.name)
        if (!name) throw bad('name', 'needed')
        once(same(name))
        const typedRole = plain(cells.role)
        const role = readRole(typedRole)
        const email = plain(cells.email)
        const pin = plain(cells.pin)
        const file = employment(cells, typedRole)
        // A job title such as "cleaner" gives no sign-in, and is fine for somebody who only needs a file.
        if (typedRole && !role && !(file && readJob(typedRole))) throw bad('role', 'unknown_value')
        if (!role && (pin || email)) throw bad('role', 'needed')
        if (!role && !file) throw bad('role', 'needed')
        if (role && names.has(same(name))) throw bad('name', 'exists')
        if (file && files.has(same(name))) throw bad('name', 'exists')
        if (email && emails.has(same(email))) throw bad('email', 'exists')
        if (pin && !/^\d{4,6}$/.test(pin)) throw bad('pin', 'not_a_pin')
        // Staff files and pay are kept in the cloud.
        if (file && !(await runsCompanyWork(ctx))) throw bad('startDate', 'cloud_only')
        if (file && Object.keys(file.pay).length > 0 && !ctx.can('people.manage_pay')) {
          throw bad('basic', 'pay_not_allowed')
        }
        let userId: string | null = null
        if (role) {
          const person = UserInput.parse({
            name,
            nameAr: plain(cells.nameAr) || null,
            email: email || null,
            phone: plain(cells.phone) || null,
            ...(pin ? { pin } : {}),
            roles: [{ branchId: ctx.branch, builtinRole: role, roleId: null }],
          })
          await assertTellApart(ctx, person)
          const user = await createUser(ctx, person)
          userId = user.id
          written.push({ what: 'user', recordId: user.id, name, action: 'created' })
        }
        if (file) {
          ctx.require('people.manage_staff')
          const id = ctx.newId()
          await saveStaff(
            ctx,
            id,
            StaffInput.parse({
              name,
              nameAr: plain(cells.nameAr) || null,
              userId,
              job: file.job,
              homeBranchId: ctx.branch,
              branchIds: [ctx.branch],
              startDate: file.startDate,
              ...(file.hours ? { weeklyHours: file.hours } : {}),
              phone: plain(cells.phone) || null,
            }),
          )
          if (file.pay.basic !== undefined) {
            await addPay(ctx, id, {
              fromDate: file.startDate,
              basicFils: file.pay.basic,
              housingFils: file.pay.housing ?? 0,
              transportFils: file.pay.transport ?? 0,
              otherFils: file.pay.otherPay ?? 0,
            })
          }
          // One person is one line of the file, however many records it makes.
          written.push({
            what: 'staff_file',
            recordId: id,
            name,
            action: 'created',
            data: { withSignIn: userId !== null },
          })
        }
        return 'create'
      },
    )
    return { rows, written }
  },

  // People are switched off and never deleted, so that what they did keeps their name.
  async undo(ctx, change) {
    if (change.what === 'staff_file')
      return (await takeBackImportedStaff(ctx, change.recordId)) ? 'removed' : 'used'
    const user = (await listUsers(ctx, change.recordId))[0]
    if (!user || user.status === 'disabled') return 'removed'
    await updateUser(ctx, user.id, UserInput.parse({ ...user, status: 'disabled' }))
    return 'removed'
  },
}
