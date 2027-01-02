import { UserInput } from '@mubinflow/contracts'
import { createUser, listUsers, updateUser } from '../../../identity/index.ts'
import { plain, readRole, same } from '../../domain/parse.ts'
import { bad, eachRow, type Importer, onceEach, type Written } from './types.ts'

/**
 * People who will sign in, with their role in this branch. Somebody with the same name or email is left alone: a
 * file never changes what a person may do.
 */
export const staffImporter: Importer = {
  permission: 'identity.manage_users',

  async run(ctx, input) {
    const written: Written[] = []
    const users = await listUsers(ctx)
    const names = new Set(users.filter((u) => u.status === 'active').map((u) => same(u.name)))
    const emails = new Set(users.flatMap((u) => (u.email ? [same(u.email)] : [])))
    const once = onceEach('name')
    const rows = await eachRow(
      ctx,
      input,
      (c) => c.name ?? '',
      async (cells) => {
        const name = plain(cells.name)
        if (!name) throw bad('name', 'needed')
        once(same(name))
        const role = readRole(cells.role)
        if (!role) throw bad('role', plain(cells.role) ? 'unknown_value' : 'needed')
        const email = plain(cells.email)
        if (names.has(same(name))) throw bad('name', 'exists')
        if (email && emails.has(same(email))) throw bad('email', 'exists')
        const pin = plain(cells.pin)
        if (pin && !/^\d{4,6}$/.test(pin)) throw bad('pin', 'not_a_pin')
        const user = await createUser(
          ctx,
          UserInput.parse({
            name,
            nameAr: plain(cells.nameAr) || null,
            email: email || null,
            phone: plain(cells.phone) || null,
            ...(pin ? { pin } : {}),
            roles: [{ branchId: ctx.branch, builtinRole: role, roleId: null }],
          }),
        )
        written.push({ what: 'user', recordId: user.id, name, action: 'created' })
        return 'create'
      },
    )
    return { rows, written }
  },

  // People are switched off and never deleted, so that what they did keeps their name.
  async undo(ctx, change) {
    const user = (await listUsers(ctx, change.recordId))[0]
    if (!user || user.status === 'disabled') return 'removed'
    await updateUser(ctx, user.id, UserInput.parse({ ...user, status: 'disabled' }))
    return 'removed'
  },
}
