import { floorApi } from '@mubinflow/contracts'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { nextNames, placeInRows } from './domain/layout.ts'
import { guestPictures, setRoomPictureMaker, tableByQrToken } from './index.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const HALL = { name: 'Hall', nameAr: 'الصالة', count: 12, seats: 4 }
const OUTSIDE = { name: 'Terrace', nameAr: 'التراس', count: 6, seats: 2, outdoor: true, smoking: true }

async function venue(): Promise<TestCompany> {
  const company = await t.company()
  await company.owner.call(floorApi.quickSetup, { body: { areas: [HALL, OUTSIDE] } })
  return company
}
const codeOf = (url: string) => url.split('/t/')[1] ?? ''

describe('naming and placing', () => {
  it('continues the numbers that are already used, per kind', () => {
    expect(nextNames(['1', '2', '7', 'B1', 'Window'], 'table', 2)).toEqual(['8', '9'])
    expect(nextNames(['1', 'B1'], 'bar_seat', 2)).toEqual(['B2', 'B3'])
  })

  it('never puts a new table on top of another', () => {
    const size = { width: 90, height: 90 }
    const first = placeInRows(
      [],
      Array.from({ length: 8 }, () => size),
    )
    const second = placeInRows(
      first.map((p) => ({ ...p, ...size })),
      [size],
    )
    const all = [...first, ...second]
    for (const [i, a] of all.entries())
      for (const b of all.slice(i + 1))
        expect(Math.abs(a.x - b.x) >= 90 || Math.abs(a.y - b.y) >= 90).toBe(true)
  })
})

describe('setting up a floor', () => {
  it('creates and names eighteen tables in one step, and a second hall is not made twice', async () => {
    const company = await venue()
    const tables = await company.owner.call(floorApi.listTables)
    expect(tables.map((x) => x.name)).toEqual(Array.from({ length: 18 }, (_, i) => String(i + 1)))
    expect(tables.at(-1)).toMatchObject({ areaName: 'Terrace', smoking: true, seats: 2 })
    const again = await company.owner.call(floorApi.quickSetup, { body: { areas: [{ ...HALL, count: 2 }] } })
    expect(again.areas).toHaveLength(2)
    expect(again.tables).toHaveLength(20)
  })

  it('makes the tables once when the same press arrives twice', async () => {
    const company = await t.company()
    const body = { areas: [HALL, OUTSIDE], sendingKey: crypto.randomUUID() }
    // Two taps before the first answer, then one more after it.
    await Promise.all([1, 2].map(() => company.owner.call(floorApi.quickSetup, { body })))
    const after = await company.owner.call(floorApi.quickSetup, { body })
    expect(after.tables).toHaveLength(18)
    // Asking anew, with a new key, adds tables.
    const more = await company.owner.call(floorApi.quickSetup, {
      body: { areas: [{ ...HALL, count: 2 }], sendingKey: crypto.randomUUID() },
    })
    expect(more.tables).toHaveLength(20)
  })

  it('keeps joins two-way, forgets a removed table and refuses a used name', async () => {
    const company = await venue()
    const plan = await company.owner.call(floorApi.getPlan)
    const [a, b] = plan.tables
    if (!a || !b) throw new Error('no tables')
    const body = { areaId: a.areaId, name: a.name, seats: 4, minSeats: 1, kind: a.kind, combinesWith: [b.id] }
    await company.owner.call(floorApi.saveTable, { params: { id: a.id }, body })
    const joined = await company.owner.call(floorApi.getPlan)
    expect(joined.tables.find((x) => x.id === b.id)?.combinesWith).toEqual([a.id])
    await expect(
      company.owner.call(floorApi.saveTable, { params: { id: a.id }, body: { ...body, name: b.name } }),
    ).rejects.toMatchObject({ code: 'table_name_taken' })
    await company.owner.call(floorApi.removeTable, { params: { id: b.id } })
    const after = await company.owner.call(floorApi.getPlan)
    expect(after.tables.find((x) => x.id === a.id)?.combinesWith).toEqual([])
    expect(after.tables).toHaveLength(17)
  })

  it('keeps a table’s code when it is renamed and moved to another area, and tells what kind it is', async () => {
    const company = await venue()
    const plan = await company.owner.call(floorApi.getPlan)
    const [table] = plan.tables
    const outside = plan.areas.at(-1)
    if (!table || !outside) throw new Error('no floor')
    const before = (await company.owner.call(floorApi.qrCards)).find((c) => c.tableId === table.id)
    await company.owner.call(floorApi.saveTable, {
      params: { id: table.id },
      body: { areaId: outside.id, name: 'Window', seats: 6, minSeats: 1, kind: 'room', combinesWith: [] },
    })
    await company.owner.call(floorApi.saveLayout, {
      body: {
        tables: [{ id: table.id, x: 900, y: 600, width: 120, height: 120, rotation: 45, shape: 'round' }],
      },
    })
    const after = (await company.owner.call(floorApi.qrCards)).find((c) => c.tableId === table.id)
    expect(after).toMatchObject({ url: before?.url, name: 'Window', kind: 'room' })
    // The card printed before the change still leads to the same table, under its new name.
    expect(await tableByQrToken(t.app, codeOf(before?.url ?? ''))).toMatchObject({
      tableId: table.id,
      tableName: 'Window',
    })
  })

  it('needs the permission, and never reaches another branch or company', async () => {
    const company = await venue()
    const rival = await venue()
    const waiter = await t.person(company, 'waiter')
    await expect(waiter.call(floorApi.listTables)).resolves.toHaveLength(18)
    await expect(waiter.call(floorApi.quickSetup, { body: { areas: [HALL] } })).rejects.toMatchObject({
      status: 403,
    })
    await expect(waiter.call(floorApi.qrCards)).rejects.toMatchObject({ status: 403 })
    const theirs = (await rival.owner.call(floorApi.getPlan)).tables[0]
    if (!theirs) throw new Error('no tables')
    const id = theirs.id
    await expect(company.owner.call(floorApi.removeTable, { params: { id } })).rejects.toMatchObject({
      status: 404,
    })
    await expect(company.owner.call(floorApi.replaceCode, { params: { id } })).rejects.toMatchObject({
      status: 404,
    })
    await expect(
      company.owner.call(floorApi.saveLayout, { body: { tables: [{ ...theirs, x: 5 }] } }),
    ).rejects.toMatchObject({ status: 404 })
    await expect(
      company.owner.call(floorApi.saveArea, { params: { id: theirs.areaId }, body: { name: 'Mine' } }),
    ).rejects.toMatchObject({ status: 404 })
  })
})

describe('table codes', () => {
  it('finds company, branch and table without anyone signed in, and a replaced code dies', async () => {
    const company = await venue()
    const cards = await company.owner.call(floorApi.qrCards)
    expect(new Set(cards.map((c) => c.url)).size).toBe(18)
    const [card] = cards
    if (!card) throw new Error('no card')
    expect(card.url).toMatch(/^http.*\/t\/[A-Za-z0-9_-]{16}$/)
    const services = t.app.services
    await expect(tableByQrToken({ services }, codeOf(card.url))).resolves.toMatchObject({
      companyId: company.companyId,
      branchId: company.branchId,
      tableId: card.tableId,
      tableName: '1',
    })
    const fresh = await company.owner.call(floorApi.replaceCode, { params: { id: card.tableId } })
    await expect(tableByQrToken({ services }, codeOf(card.url))).resolves.toBeNull()
    await expect(tableByQrToken({ services }, codeOf(fresh.url))).resolves.toMatchObject({
      tableId: card.tableId,
    })
    await company.owner.call(floorApi.removeTable, { params: { id: card.tableId } })
    await expect(tableByQrToken({ services }, codeOf(fresh.url))).resolves.toBeNull()
  })

  it('does not let one company look up another company’s code from its own session', async () => {
    const company = await venue()
    const rival = await venue()
    const [card] = await rival.owner.call(floorApi.qrCards)
    await expect(t.as(company, (ctx) => tableByQrToken(ctx, codeOf(card?.url ?? '')))).resolves.toBeNull()
    const seen = await t.as(company, (ctx) =>
      ctx.tx.selectFrom('floor.diningTable').select('companyId').distinct().execute(),
    )
    expect(seen).toEqual([{ companyId: company.companyId }])
  })
})

describe('waiter sections', () => {
  it('gives a table to one section, assigns by day and shift and repeats the last plan', async () => {
    const company = await venue()
    const waiter = await t.person(company, 'waiter', { name: 'Sara' })
    const tables = await company.owner.call(floorApi.listTables)
    const ids = tables.map((x) => x.id)
    const front = crypto.randomUUID()
    const back = crypto.randomUUID()
    await company.owner.call(floorApi.saveSection, {
      params: { id: front },
      body: { name: 'Front', tableIds: ids.slice(0, 4) },
    })
    await company.owner.call(floorApi.saveSection, {
      params: { id: back },
      body: { name: 'Back', tableIds: ids.slice(3, 6) },
    })
    const monday = { day: '2027-01-04', shift: 'evening' as const }
    await company.owner.call(floorApi.assignSection, {
      params: { id: front },
      body: { ...monday, userId: waiter.userId },
    })
    const seen = await waiter.call(floorApi.getSections, { query: monday })
    expect(seen.sections.find((s) => s.id === front)).toMatchObject({ userId: waiter.userId })
    expect(seen.sections.find((s) => s.id === front)?.tableIds).toHaveLength(3)
    expect(seen.staff.map((p) => p.name)).toEqual(['Sara'])

    const next = { day: '2027-01-05', shift: 'evening' as const }
    await expect(company.owner.call(floorApi.repeatSections, { body: next })).resolves.toEqual({ filled: 1 })
    await expect(
      waiter.call(floorApi.assignSection, { params: { id: back }, body: { ...next, userId: waiter.userId } }),
    ).rejects.toMatchObject({ status: 403 })
    const rival = await venue()
    const stranger = await t.person(rival, 'waiter')
    await expect(
      company.owner.call(floorApi.assignSection, {
        params: { id: back },
        body: { ...next, userId: stranger.userId },
      }),
    ).rejects.toMatchObject({ status: 404 })
  })
})

describe('the room', () => {
  const wall = {
    id: crypto.randomUUID(),
    kind: 'wall' as const,
    x: 0,
    y: 0,
    width: 800,
    height: 20,
    rotation: 0,
  }
  const room = { width: 800, height: 600, elements: [wall], backdrop: null }

  it('keeps what is drawn, and refuses a save made from an older copy', async () => {
    const company = await venue()
    const [hall] = (await company.owner.call(floorApi.getPlan)).areas
    const id = hall?.id ?? ''
    expect(hall?.room).toEqual({ width: null, height: null, elements: [], backdrop: null })
    const saved = await company.owner.call(floorApi.saveRoom, { params: { id }, body: { room, version: 0 } })
    expect(saved.version).toBe(1)
    await expect(
      company.owner.call(floorApi.saveRoom, { params: { id }, body: { room, version: 0 } }),
    ).rejects.toMatchObject({ code: 'room_changed' })
    // Changing the name of the area leaves the room as it is.
    await company.owner.call(floorApi.saveArea, {
      params: { id },
      body: { name: 'Main hall', smoking: false, outdoor: false, licensed: false },
    })
    const [after] = (await company.owner.call(floorApi.getPlan)).areas
    expect(after).toMatchObject({ name: 'Main hall', room, roomVersion: 1 })
  })

  it('lets only one of two people who draw at the same moment win', async () => {
    const company = await venue()
    const [hall] = (await company.owner.call(floorApi.getPlan)).areas
    const save = () =>
      company.owner.call(floorApi.saveRoom, { params: { id: hall?.id ?? '' }, body: { room, version: 0 } })
    const results = await Promise.allSettled([save(), save(), save()])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
  })

  it('copies a table with its seats and features under the next free number, beside it', async () => {
    const company = await venue()
    const [first] = (await company.owner.call(floorApi.getPlan)).tables
    if (!first) throw new Error('no table')
    await company.owner.call(floorApi.saveTable, {
      params: { id: first.id },
      body: { ...first, combinesWith: [], features: ['view', 'accessible'] },
    })
    const copy = await company.owner.call(floorApi.copyTable, { params: { id: first.id } })
    expect(copy).toMatchObject({
      name: '19',
      seats: first.seats,
      areaId: first.areaId,
      features: ['view', 'accessible'],
      x: first.x + 50,
    })
    expect((await company.owner.call(floorApi.qrCards)).map((c) => c.url)).toHaveLength(19)
  })

  it('is closed to another company and to somebody who may not change the floor', async () => {
    const company = await venue()
    const rival = await venue()
    const [hall] = (await company.owner.call(floorApi.getPlan)).areas
    const [table] = (await company.owner.call(floorApi.getPlan)).tables
    const id = hall?.id ?? ''
    await expect(
      rival.owner.call(floorApi.saveRoom, { params: { id }, body: { room, version: 0 } }),
    ).rejects.toMatchObject({ status: 404 })
    await expect(
      rival.owner.call(floorApi.copyTable, { params: { id: table?.id ?? '' } }),
    ).rejects.toMatchObject({ status: 404 })
    const waiter = await t.person(company, 'waiter')
    await expect(
      waiter.call(floorApi.saveRoom, { params: { id }, body: { room, version: 0 } }),
    ).rejects.toMatchObject({ status: 403 })
  })
})

describe('pictures', () => {
  const png = async () =>
    sharp({ create: { width: 40, height: 30, channels: 3, background: '#aa5522' } })
      .png()
      .toBuffer()
  const upload = async (company: TestCompany, publish: boolean) => {
    const boundary = 'x-boundary'
    const body = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\ncontent-disposition: form-data; name="file"; filename="p.png"\r\ncontent-type: image/png\r\n\r\n`,
      ),
      await png(),
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ])
    const answer = await t.app.http.inject({
      method: 'POST',
      url: `/api/files?public=${publish}`,
      headers: {
        authorization: `Bearer ${company.owner.token}`,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: body,
    })
    return answer.json().id as string
  }
  const words = { altEn: 'The hall', altAr: 'الصالة الرئيسية', view: false, showsPeople: false }

  it('adds, sorts and removes pictures, and asks for consent when people are on them', async () => {
    const company = await venue()
    const [hall] = (await company.owner.call(floorApi.getPlan)).areas
    const add = async (altEn: string, more: Partial<Parameters<typeof base>[0]> = {}) =>
      company.owner.call(floorApi.addPicture, {
        body: {
          ...words,
          ...more,
          altEn,
          subject: 'area',
          subjectId: hall?.id,
          fileId: await upload(company, true),
        },
      })
    const base = (x: typeof words) => x
    await expect(add('People', { showsPeople: true })).rejects.toMatchObject({ code: 'consent_needed' })
    const one = await add('First')
    const two = await add('Second', { showsPeople: true, consent: true } as never)
    await company.owner.call(floorApi.sortPictures, { body: { ids: [two.id, one.id] } })
    const list = async () => (await company.owner.call(floorApi.pictures)).pictures.map((p) => p.altEn)
    expect(await list()).toEqual(['Second', 'First'])
    await company.owner.call(floorApi.removePicture, { params: { id: two.id } })
    expect(await list()).toEqual(['First'])
  })

  it('takes no private file, no file of another company and no picture for a table that is not there', async () => {
    const company = await venue()
    const rival = await venue()
    const add = (fileId: string, subjectId?: string) =>
      company.owner.call(floorApi.addPicture, {
        body: { ...words, subject: subjectId ? 'table' : 'venue', subjectId, fileId },
      })
    await expect(add(await upload(company, false))).rejects.toMatchObject({ code: 'picture_missing' })
    await expect(add(await upload(rival, true))).rejects.toMatchObject({ code: 'picture_missing' })
    const [table] = (await rival.owner.call(floorApi.getPlan)).tables
    await expect(add(await upload(company, true), table?.id)).rejects.toMatchObject({ status: 404 })
  })

  it('keeps a made picture private until it is approved, and needs a model and a real photo to make one', async () => {
    const company = await venue()
    const [hall] = (await company.owner.call(floorApi.getPlan)).areas
    const id = hall?.id ?? ''
    const make = () => company.owner.call(floorApi.makeAreaPicture, { params: { id } })
    await expect(make()).rejects.toMatchObject({ code: 'no_image_maker' })
    const seen: string[] = []
    setRoomPictureMaker({
      make: async ({ photos, layout }) => {
        seen.push(`${photos.length} ${layout}`)
        return { data: await png(), mime: 'image/png' }
      },
    })
    try {
      await expect(make()).rejects.toMatchObject({ code: 'needs_photo' })
      await company.owner.call(floorApi.addPicture, {
        body: { ...words, subject: 'area', subjectId: id, fileId: await upload(company, true) },
      })
      const made = await make()
      expect(made).toMatchObject({ source: 'made', status: 'waiting' })
      expect(seen[0]).toMatch(/^1 An indoor dining area.*12 tables/)
      const anonymous = await t.app.http.inject(`/api/files/${made.fileId}`)
      expect(anonymous.statusCode).toBe(404)
      expect(await t.as(company, (ctx) => guestPictures(ctx.inBranch(company.branchId)))).toHaveLength(1)
      const shown = await company.owner.call(floorApi.approvePicture, { params: { id: made.id } })
      expect((await t.app.http.inject(`/api/files/${shown.fileId}`)).statusCode).toBe(200)
      expect(await t.as(company, (ctx) => guestPictures(ctx.inBranch(company.branchId)))).toHaveLength(2)
    } finally {
      setRoomPictureMaker(null)
    }
  })
})
