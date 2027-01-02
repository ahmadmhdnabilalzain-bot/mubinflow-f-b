import { type OperatorRole, operatorAuthApi, operatorStaffApi } from '@mubinflow/contracts'
import { createFirstOwner } from '../src/modules/operator/index.ts'
import { totpCode } from '../src/platform/crypto.ts'
import { Client, type TestApp } from './harness.ts'

export const STAFF_PASSWORD = 'seller staff password'

export type StaffClient = Client & { staffId: string; secret: string; email: string }

/** Signs a member of staff in for the first time, setting up two-step sign-in on the way. */
export async function signInStaff(
  t: TestApp,
  email: string,
  password = STAFF_PASSWORD,
): Promise<StaffClient> {
  const anonymous = t.anonymous()
  const first = await anonymous.call(operatorAuthApi.operatorLogin, { body: { email, password } })
  if (first.next !== 'enrol') throw new Error(`Expected to set up two-step sign-in, got ${first.next}`)
  const session = await anonymous.call(operatorAuthApi.operatorEnrol, {
    body: { email, password, secret: first.secret, code: totpCode(first.secret, t.clock.now()) },
  })
  const client = new Client(t.app, { token: session.token })
  const { id } = await client.call(operatorStaffApi.operatorMe)
  return Object.assign(client, { staffId: id, secret: first.secret, email })
}

/** The seller's first owner, as the command line makes it. Call once per test app, before companies sign up. */
export async function operatorOwner(t: TestApp, email = 'seller@example.com'): Promise<StaffClient> {
  await createFirstOwner(t.app.services, { email, name: 'Seller', password: STAFF_PASSWORD })
  return signInStaff(t, email)
}

let count = 0
export async function staffWith(t: TestApp, owner: StaffClient, role: OperatorRole): Promise<StaffClient> {
  count += 1
  const email = `${role}${count}@seller.example.com`
  await owner.call(operatorStaffApi.createStaff, {
    body: { name: `${role} ${count}`, email, role, password: STAFF_PASSWORD },
  })
  return signInStaff(t, email)
}
