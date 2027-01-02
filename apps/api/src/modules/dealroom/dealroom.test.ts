import { dealroomApi as api, complianceApi, ledgerApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { saveFile } from '../../platform/files.ts'
import { safeUrl } from '../../platform/log-safe.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const at = (day: string) => t.clock.set(new Date(`${day}T10:00:00+04:00`).toISOString())

async function fresh() {
  at('2027-03-10')
  const company = await t.company()
  await t.drainEvents()
  return company
}

const paper = (c: TestCompany, text = '%PDF-1.4 lease') =>
  t.as(c, async (ctx) => {
    const { id } = await saveFile(ctx, {
      data: Buffer.from(text),
      mime: 'application/pdf',
      name: 'lease.pdf',
      origin: 'document',
      isPublic: false,
    })
    return id
  })
const folderOf = async (c: TestCompany, id: string) => {
  const found = (await c.owner.call(api.folders)).find((f) => f.id === id)
  if (!found) throw new Error('no folder')
  return found
}
const cost = async (c: TestCompany, date: string, fils: number) => {
  const accounts = await c.owner.call(ledgerApi.accounts)
  await c.owner.call(ledgerApi.addExpense, {
    body: {
      date,
      accountId: accounts.find((a) => a.code === '6100')?.id ?? '',
      grossFils: fils,
      paidFrom: 'bank',
      branchId: c.branchId,
    },
  })
}
const tokenOf = (url: string) => url.slice(url.lastIndexOf('/') + 1)
const view = (token: string) => t.anonymous().call(api.view, { params: { token } })
const download = (token: string, id: string) =>
  t.app.http.inject({ method: 'GET', url: `/api/public/dealroom/${token}/documents/${id}` })

async function sealedFolder(c: TestCompany) {
  const { id } = await c.owner.call(api.createFolder, { body: { name: 'For a buyer' } })
  await c.owner.call(api.addDocument, {
    params: { id },
    body: { title: 'Lease', kind: 'contract', fileId: await paper(c) },
  })
  await c.owner.call(api.seal, { params: { id } })
  return id
}

describe('the sale folder', () => {
  it('seals the figures: later bookings do not change what the reader sees', async () => {
    const c = await fresh()
    await cost(c, '2027-01-15', 10_000)
    const licence = (await c.owner.call(complianceApi.overview)).items.find(
      (i) => i.ruleKey === 'trade_licence_dxb',
    )
    await c.owner.call(complianceApi.addRecord, {
      params: { id: licence?.id ?? '' },
      body: { number: 'TL-9', expiresOn: '2027-12-31', fileIds: [await paper(c, '%PDF-1.4 licence')] },
    })
    const id = await sealedFolder(c)
    await cost(c, '2027-01-20', 55_000)
    const { url } = await c.owner.call(api.createLink, { params: { id }, body: { who: 'Buyer A', days: 7 } })
    const seen = await view(tokenOf(url))
    expect(seen.figures.months.map((m) => [m.month, m.otherFils, m.profitFils, m.closed])).toEqual([
      ['2027-01', 10_000, -10_000, false],
      ['2027-02', 0, 0, false],
    ])
    expect(seen.figures.papers.find((p) => p.number === 'TL-9')).toBeTruthy()
    expect(seen.documents.map((d) => d.kind).sort()).toEqual(['contract', 'licence'])
    expect(seen.documents.every((d) => /^[0-9a-f]{64}$/.test(d.sha256 ?? ''))).toBe(true)
    expect(seen.digest).toBe((await folderOf(c, id)).digest)
    await expect(c.owner.call(api.seal, { params: { id } })).rejects.toMatchObject({ code: 'folder_sealed' })
    await expect(
      c.owner.call(api.addDocument, {
        params: { id },
        body: { title: 'x', kind: 'other', fileId: await paper(c) },
      }),
    ).rejects.toMatchObject({ code: 'folder_sealed' })
    await expect(
      c.owner.call(api.removeDocument, { params: { id: seen.documents[0]?.id ?? '' } }),
    ).rejects.toMatchObject({ code: 'folder_sealed' })
  })

  it('records who opened what, and stops when the link ends or is ended', async () => {
    const c = await fresh()
    const id = await sealedFolder(c)
    const link = (who: string, days: number) =>
      c.owner.call(api.createLink, { params: { id }, body: { who, days } }).then((r) => tokenOf(r.url))
    const a = await link('Buyer A', 2)
    const b = await link('Buyer B', 30)
    const { documents } = await view(a)
    t.clock.advance({ minutes: 1 })
    const file = await download(a, documents[0]?.id ?? '')
    expect(file.statusCode).toBe(200)
    expect(file.body).toBe('%PDF-1.4 lease')
    expect(file.headers['content-disposition']).toContain('attachment')
    const folder = await folderOf(c, id)
    expect(folder.links.find((l) => l.who === 'Buyer A')?.openings.map((o) => o.documentTitle)).toEqual([
      'Lease',
      '',
    ])
    expect(folder.links.find((l) => l.who === 'Buyer B')?.openings).toEqual([])

    t.clock.advance({ days: 3 })
    await expect(view(a)).rejects.toMatchObject({ code: 'link_ended', status: 410 })
    expect((await download(a, documents[0]?.id ?? '')).statusCode).toBe(410)
    await view(b)
    const linkB = (await folderOf(c, id)).links.find((l) => l.who === 'Buyer B')
    await c.owner.call(api.endLink, { params: { id: linkB?.id ?? '' } })
    await expect(view(b)).rejects.toMatchObject({ code: 'link_ended' })
    await expect(t.as(c, (ctx) => ctx.tx.deleteFrom('dealroom.opening').execute())).rejects.toThrow(
      /permission denied|append-only/,
    )
  })

  it('never writes a link’s secret into the server’s log', () => {
    const secret = 'S'.repeat(43)
    for (const url of [`/sale-folder/${secret}`, `/api/public/dealroom/${secret}/documents/x`]) {
      expect(safeUrl(url)).not.toContain(secret)
    }
  })

  it('gives nothing to a wrong link, another folder’s document, another company or a manager', async () => {
    const c = await fresh()
    const id = await sealedFolder(c)
    const other = await fresh()
    const theirs = await sealedFolder(other)
    const { url } = await c.owner.call(api.createLink, { params: { id }, body: { who: 'A', days: 7 } })
    const foreign = (await folderOf(other, theirs)).documents[0]?.id ?? ''
    expect((await download(tokenOf(url), foreign)).statusCode).toBe(404)
    await expect(view('x'.repeat(43))).rejects.toMatchObject({ code: 'not_found' })
    await expect(
      other.owner.call(api.createLink, { params: { id }, body: { who: 'A', days: 7 } }),
    ).rejects.toMatchObject({ code: 'not_found' })
    const manager = await t.person(c, 'manager')
    await expect(manager.call(api.folders)).rejects.toMatchObject({ code: 'forbidden' })
    const { id: draft } = await c.owner.call(api.createFolder, { body: { name: 'Draft' } })
    await expect(
      c.owner.call(api.createLink, { params: { id: draft }, body: { who: 'A', days: 7 } }),
    ).rejects.toMatchObject({ code: 'folder_not_sealed' })
  })
})
