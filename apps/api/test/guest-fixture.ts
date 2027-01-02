import { floorApi } from '@mubinflow/contracts'
import { Client, type TestApp, type TestCompany } from './harness.ts'

/** Helpers for tests in which guests order from their own phones. */

const guestCookie = (response: { cookies: { name: string; value: string }[] }) => {
  const token = response.cookies.find((c) => c.name === 'mf_guest')?.value
  if (!token) throw new Error('No guest session was started')
  return token
}

async function start(t: TestApp, url: string, payload?: object) {
  const response = await t.app.http.inject({ method: 'POST', url, ...(payload ? { payload } : {}) })
  if (response.statusCode >= 400) {
    const { error } = response.json()
    throw Object.assign(new Error(error.code), { code: error.code, status: response.statusCode })
  }
  return new Client(t.app, { token: guestCookie(response) })
}

/** The code printed on a table's card. */
export async function tableCode(owner: Client, tableId: string): Promise<string> {
  const card = (await owner.call(floorApi.qrCards)).find((c) => c.tableId === tableId)
  if (!card) throw new Error('No card for this table')
  return card.url.split('/t/')[1] ?? ''
}

/** Somebody's phone that scanned the card on a table. */
export const phoneAt = async (t: TestApp, company: TestCompany, tableId: string) =>
  start(t, '/api/guest/scan', { code: await tableCode(company.owner, tableId) })

export const scanCode = (t: TestApp, code: string) => start(t, '/api/guest/scan', { code })

export const shopVisitor = (t: TestApp, branchId: string) => start(t, `/api/guest/shop/${branchId}/start`)
