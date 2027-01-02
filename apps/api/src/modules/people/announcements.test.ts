import { identityApi, peopleApi, type StaffInput } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

let pins = 0
async function member(
  company: TestCompany,
  name: string,
  more: Partial<StaffInput> = {},
  branchId = company.branchId,
) {
  // No two people of a company may share a PIN.
  pins += 1
  const client = await t.person(company, 'waiter', { name, pin: String(2000 + pins) })
  const staffId = newId()
  await company.owner.call(peopleApi.saveStaff, {
    params: { id: staffId },
    body: {
      name,
      job: 'waiter',
      userId: client.userId,
      homeBranchId: branchId,
      branchIds: [branchId],
      startDate: '2025-01-01',
      ...more,
    } as StaffInput,
  })
  return { client, staffId }
}

const news = (more: object = {}) => ({
  texts: [
    { lang: 'en' as const, title: 'New hours on Friday', body: 'We open at 9.' },
    { lang: 'hi' as const, title: 'शुक्रवार को नया समय', body: 'हम 9 बजे खोलते हैं।' },
  ],
  ...more,
})

describe('announcements', () => {
  it('reach the people they are for, and count each reading once', async () => {
    t.clock.set('2027-01-04T08:00:00Z')
    const company = await t.company()
    const mall = await company.owner.call(identityApi.createBranch, {
      body: { name: 'Mall', emirate: 'DXB', venueTypes: ['cafe'] },
    })
    const sara = await member(company, 'Sara')
    const ali = await member(company, 'Ali', { job: 'cook' })
    const mona = await member(company, 'Mona', {}, mall.id)

    const everyone = newId()
    await company.owner.call(peopleApi.publishAnnouncement, { params: { id: everyone }, body: news() })
    // The same message sent twice is one message.
    await company.owner.call(peopleApi.publishAnnouncement, { params: { id: everyone }, body: news() })
    t.clock.advance({ hours: 1 })
    const cooks = newId()
    await company.owner.call(peopleApi.publishAnnouncement, {
      params: { id: cooks },
      body: news({ branchId: company.branchId, job: 'cook' }),
    })
    expect((await sara.client.call(peopleApi.myAnnouncements)).map((a) => a.id)).toEqual([everyone])
    expect((await ali.client.call(peopleApi.myAnnouncements)).map((a) => a.id)).toEqual([cooks, everyone])
    expect((await mona.client.call(peopleApi.myAnnouncements)).map((a) => a.id)).toEqual([everyone])
    const inbox = await sara.client.call(identityApi.listNotifications)
    expect(inbox.items.filter((n) => n.kind === 'people.announcement')).toHaveLength(1)

    const read = () => sara.client.call(peopleApi.readAnnouncement, { params: { id: everyone } })
    await Promise.all([read(), read()])
    await expect(
      sara.client.call(peopleApi.readAnnouncement, { params: { id: cooks } }),
    ).rejects.toMatchObject({ status: 404 })
    expect((await sara.client.call(peopleApi.myAnnouncements))[0]?.readAt).not.toBeNull()
    const list = await company.owner.call(peopleApi.listAnnouncements)
    expect(list.map((a) => [a.id, a.read, a.audience])).toEqual([
      [cooks, 0, 1],
      [everyone, 1, 3],
    ])
    const who = await company.owner.call(peopleApi.announcementReaders, { params: { id: everyone } })
    expect(who.read.map((p) => p.name)).toEqual(['Sara'])
    expect(who.unread.map((p) => p.name)).toEqual(['Ali', 'Mona'])

    await company.owner.call(peopleApi.withdrawAnnouncement, { params: { id: everyone } })
    expect(await mona.client.call(peopleApi.myAnnouncements)).toEqual([])
    await expect(
      company.owner.call(peopleApi.withdrawAnnouncement, { params: { id: everyone } }),
    ).rejects.toMatchObject({ code: 'already_withdrawn' })
  })

  it('keeps a branch manager to their own branch, and other companies out', async () => {
    t.clock.set('2027-01-04T08:00:00Z')
    const company = await t.company()
    const mall = await company.owner.call(identityApi.createBranch, {
      body: { name: 'Mall', emirate: 'DXB', venueTypes: ['cafe'] },
    })
    const manager = await t.person(company, 'manager', { branchId: company.branchId })
    const send = (body: object, id = newId()) =>
      manager.call(peopleApi.publishAnnouncement, { params: { id }, body: news(body) })
    await expect(send({})).rejects.toMatchObject({ status: 404 })
    await expect(send({ branchId: mall.id })).rejects.toMatchObject({ status: 404 })
    const own = newId()
    await send({ branchId: company.branchId }, own)
    const waiter = await member(company, 'Sara')
    await expect(
      waiter.client.call(peopleApi.publishAnnouncement, { params: { id: newId() }, body: news() }),
    ).rejects.toMatchObject({ status: 403 })
    await expect(
      manager.call(peopleApi.publishAnnouncement, {
        params: { id: newId() },
        body: {
          texts: [
            { lang: 'en', title: 'a', body: 'b' },
            { lang: 'en', title: 'c', body: 'd' },
          ],
          branchId: company.branchId,
        },
      }),
    ).rejects.toMatchObject({ status: 422 })

    const rival = await t.company()
    expect(await rival.owner.call(peopleApi.listAnnouncements)).toEqual([])
    await expect(
      rival.owner.call(peopleApi.announcementReaders, { params: { id: own } }),
    ).rejects.toMatchObject({ status: 404 })
    await expect(
      rival.owner.call(peopleApi.withdrawAnnouncement, { params: { id: own } }),
    ).rejects.toMatchObject({ status: 404 })
  })
})
