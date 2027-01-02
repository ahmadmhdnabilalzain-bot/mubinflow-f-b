import { guestsApi, type SaleInput } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { feeProfile, issueInvoice } from '../tax/index.ts'
import { dueMessages, markMessage } from './index.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

interface Item {
  id: string
  name: string
  fils: number
  qty?: number
  type?: 'food' | 'drink'
}
const SOUP: Item = { id: crypto.randomUUID(), name: 'Soup', fils: 2_000 }

function sale(guestId: string | null, items: Item[]): Omit<SaleInput, 'feeProfile'> {
  const total = items.reduce((s, i) => s + i.fils * (i.qty ?? 1), 0)
  return {
    checkId: crypto.randomUUID(),
    orderId: null,
    orderNumber: '1',
    channel: 'counter',
    guestId,
    staffId: null,
    tableName: null,
    covers: 1,
    buyer: null,
    lines: items.map((i) => ({
      lineId: crypto.randomUUID(),
      menuItemId: i.id,
      name: i.name,
      nameAr: null,
      type: i.type ?? 'food',
      qty: (i.qty ?? 1) * 1_000,
      soldBy: 'portion' as const,
      unitPriceFils: i.fils,
      options: [],
      grossFils: i.fils * (i.qty ?? 1),
      discountFils: 0,
      amountFils: i.fils * (i.qty ?? 1),
      vatCategory: 'S' as const,
      chargeable: true,
    })),
    payments: [{ paymentId: crypto.randomUUID(), method: 'cash', amountFils: total, tipFils: 0 }],
  }
}

/** Guests who agreed to WhatsApp, and one who did not. */
async function regulars(company: TestCompany, count: number) {
  const ids: string[] = []
  for (let i = 0; i < count; i += 1) {
    const { id } = await company.owner.call(guestsApi.create, {
      body: { name: `Guest ${String(i).padStart(2, '0')}`, phones: [`05012${String(i).padStart(5, '0')}`] },
    })
    if (i > 0) {
      await company.owner.call(guestsApi.setMarketing, { params: { id }, body: { channels: ['whatsapp'] } })
      ids.push(id)
    }
  }
  return ids
}

describe('the marketing assistant', () => {
  it('proposes from a sentence, writes only to those approved, and counts against those held back', async () => {
    t.clock.set('2027-01-02T07:00:00Z')
    const company = await t.company()
    const agreed = await regulars(company, 27)
    await company.owner.call(guestsApi.saveMarketingSettings, {
      body: { from: '09:00', to: '18:00', maxPerWeek: 2, approvalConfirmed: true },
    })

    const proposal = await company.owner.call(guestsApi.assistantPropose, { body: { goal: 'Quiet Mondays' } })
    expect(proposal).toMatchObject({ kind: 'quiet_day', weekday: 1, channel: 'whatsapp' })
    expect(proposal.sendAt).toBe('2027-01-03T11:00:00+04:00')
    expect(proposal.messageEn).toContain('Monday')
    // Only those who agreed are ever proposed.
    expect(proposal.people.map((p) => p.id).sort()).toEqual([...agreed].sort())

    const approved = proposal.people.slice(0, 20).map((p) => p.id)
    const { id } = await company.owner.call(guestsApi.createCampaign, {
      body: {
        name: 'Mondays',
        goal: 'Quiet Mondays',
        audience: proposal.audience,
        channel: 'whatsapp',
        messageEn: proposal.messageEn,
        messageAr: proposal.messageAr,
        sendAt: proposal.sendAt,
        guestIds: approved,
        holdoutPercent: 20,
      },
    })
    t.clock.set(proposal.sendAt)
    await t.app.worker.runDueSchedules()
    const due = await t.as(company, (ctx) => dueMessages(ctx))
    expect(due).toHaveLength(16)
    expect(due.every((m) => approved.includes(m.guestId))).toBe(true)
    expect(due[0]?.text).toContain('/unsubscribe/')
    await t.as(company, async (ctx) => {
      for (const message of due) await markMessage(ctx, message.messageId, 'sent')
    })

    // Four were written to and came, one of those held back came too.
    const held = approved.filter((g) => !due.some((m) => m.guestId === g))
    t.clock.set('2027-01-04T09:00:00Z')
    for (const guestId of [...due.slice(0, 4).map((m) => m.guestId), held[0] as string]) {
      await t.as(company, async (ctx) =>
        issueInvoice(ctx, {
          ...sale(guestId, [SOUP]),
          feeProfile: await feeProfile(ctx, { channel: 'counter' }),
        }),
      )
    }
    await t.drainEvents()
    const read = async () => (await company.owner.call(guestsApi.campaigns)).items.find((c) => c.id === id)
    const early = await read()
    expect(early).toMatchObject({ recipients: 16, sent: 16 })
    expect(early?.comparison).toMatchObject({
      written: 16,
      writtenCame: 4,
      held: 4,
      heldCame: 1,
      complete: false,
    })
    expect(early?.comparison?.writtenSpendFils).toBe(4 * (early?.comparison?.heldSpendFils ?? 0))
    t.clock.set('2027-01-11T09:00:00Z')
    expect((await read())?.comparison?.complete).toBe(true)
  })

  it('names the quietest day itself, from what was taken', async () => {
    t.clock.set('2027-01-02T07:00:00Z')
    const company = await t.company()
    for (const [day, count] of [
      ['2026-12-28', 5],
      ['2026-12-29', 1],
      ['2026-12-30', 4],
    ] as const) {
      t.clock.set(`${day}T09:00:00Z`)
      await t.as(company, async (ctx) =>
        issueInvoice(ctx, {
          ...sale(null, [{ ...SOUP, qty: count }]),
          feeProfile: await feeProfile(ctx, { channel: 'counter' }),
        }),
      )
    }
    t.clock.set('2027-01-02T07:00:00Z')
    const proposal = await company.owner.call(guestsApi.assistantPropose, {
      body: { goal: 'our quiet day' },
    })
    expect(proposal.weekday).toBe(2)
    expect(proposal.dayFils).toBeLessThan(proposal.otherDaysFils ?? 0)
    expect(proposal).toMatchObject({ people: [], approvalConfirmed: false })
  })

  it('has the model word it where one is ready, and says so where none is', async () => {
    const company = await t.company()
    await expect(
      company.owner.call(guestsApi.assistantDraft, { body: { goal: 'quiet Mondays' } }),
    ).rejects.toMatchObject({ code: 'ai_off' })
  })
})
