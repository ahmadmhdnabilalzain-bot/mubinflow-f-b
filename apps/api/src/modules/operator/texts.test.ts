import { textsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { operatorOwner, type StaffClient, staffWith } from '../../../test/operator-fixture.ts'

let t: TestApp
let seller: StaffClient
beforeAll(async () => {
  t = await createTestApp()
  seller = await operatorOwner(t)
})
afterAll(() => t.close())

const params = { lang: 'hi' as const }
const item = { key: 'people:my.take', text: 'मैं लूँगा', english: 'Take it' }

describe('texts a speaker has confirmed', () => {
  it('are kept with who checked them and what was checked, and can be taken back', async () => {
    expect(await seller.call(textsApi.checkedTexts, { params })).toEqual([])
    const confirm = (text: string) =>
      seller.call(textsApi.confirmTexts, {
        params,
        body: { checkedBy: 'A. Speaker', items: [{ ...item, text }] },
      })
    await confirm(item.text)
    await confirm('मैं लूँगी')
    expect(await seller.call(textsApi.checkedTexts, { params })).toMatchObject([
      { key: item.key, text: 'मैं लूँगी', english: 'Take it', checkedBy: 'A. Speaker' },
    ])
    expect(await seller.call(textsApi.checkedTexts, { params: { lang: 'ur' } })).toEqual([])
    await seller.call(textsApi.unconfirmTexts, { params, body: { keys: [item.key] } })
    expect(await seller.call(textsApi.checkedTexts, { params })).toEqual([])
  })

  it('are not open to a company’s people', async () => {
    const company = await t.company()
    await expect(company.owner.call(textsApi.checkedTexts, { params })).rejects.toMatchObject({ status: 401 })
    const support = await staffWith(t, seller, 'support')
    await expect(support.call(textsApi.checkedTexts, { params })).resolves.toEqual([])
    // The record holds for every customer, so only the owner of the product writes it.
    await expect(
      support.call(textsApi.confirmTexts, { params, body: { checkedBy: 'A. Support', items: [item] } }),
    ).rejects.toMatchObject({ status: 403 })
    await expect(
      support.call(textsApi.unconfirmTexts, { params, body: { keys: [item.key] } }),
    ).rejects.toMatchObject({ status: 403 })
  })
})
