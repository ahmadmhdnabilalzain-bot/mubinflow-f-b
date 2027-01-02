/** Inspection reports (E89): the paper kept and found again, remarks as tasks, and reading a photo of the paper. */
import { complianceApi, identityApi, insightsApi } from '@mubinflow/contracts'
import sharp from 'sharp'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { AI_ENV, switchOn } from '../../../test/ai-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { runAiJobs, setAiFetch } from '../../platform/ai/ask.ts'
import { standIn } from '../../platform/ai/stand-in.ts'
import { saveFile } from '../../platform/files.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp({ env: AI_ENV })
})
afterAll(() => t.close())
afterEach(() => setAiFetch(null))

const visit = (c: TestCompany, over: Record<string, unknown> = {}) =>
  c.owner.call(complianceApi.addVisit, {
    body: {
      visitedOn: '2027-01-01',
      authority: 'Dubai Municipality',
      result: 'conditions',
      grade: 'B',
      reportText: 'Cold room door seal is torn. Seal to be replaced.',
      violations: [{ text: 'Torn door seal', severity: 'major', deadline: '2027-01-10' }],
      ...over,
    },
  })

describe('inspection reports', () => {
  it('are found again by the words of the paper, the authority, the dates and the branch', async () => {
    t.clock.set('2027-01-05T10:00:00+04:00')
    const c = await t.company()
    await visit(c)
    await visit(c, {
      visitedOn: '2027-01-04',
      authority: 'Civil Defence',
      reportText: 'الطفاية منتهية',
      violations: [],
    })
    const found = (query: Record<string, string>) =>
      c.owner.call(complianceApi.visits, { query }).then((rows) => rows.map((v) => v.authority))
    expect(await found({ text: 'door seal' })).toEqual(['Dubai Municipality'])
    expect(await found({ text: 'الطفاية' })).toEqual(['Civil Defence'])
    expect(await found({ text: 'torn door' })).toEqual(['Dubai Municipality'])
    // A percent sign is a word to look for, not a wildcard.
    expect(await found({ text: '%' })).toEqual([])
    expect(await found({ authority: 'Civil Defence' })).toEqual(['Civil Defence'])
    expect(await found({ from: '2027-01-02' })).toEqual(['Civil Defence'])
    expect(await found({ to: '2027-01-02' })).toEqual(['Dubai Municipality'])

    const mall = await c.owner.call(identityApi.createBranch, {
      body: { name: 'Mall', emirate: 'DXB', venueTypes: ['restaurant'] },
    })
    await c.owner.call(complianceApi.addVisit, {
      branchId: mall.id,
      body: { visitedOn: '2027-01-03', authority: 'Dubai Municipality', result: 'passed', grade: 'A' },
    })
    const here = await c.owner.call(complianceApi.visits)
    expect(here).toHaveLength(2)
    const all = await c.owner.call(complianceApi.visits, { query: { everyBranch: 'yes' } })
    expect(all.map((v) => [v.branchId === mall.id, v.grade])).toEqual([
      [false, 'B'],
      [true, 'A'],
      [false, 'B'],
    ])
  })

  it('turn each remark into a task with a person and a deadline, which stays on the home page until closed', async () => {
    t.clock.set('2027-01-02T10:00:00+04:00')
    const c = await t.company()
    await visit(c, { violations: [{ text: 'Torn door seal', severity: 'major' }] })
    const remark = async () => (await c.owner.call(complianceApi.visits))[0]?.violations[0]
    const id = (await remark())?.id ?? ''
    const plan = () =>
      c.owner.call(complianceApi.planViolation, {
        params: { id },
        body: { assigneeName: 'Rahim', deadline: '2027-01-10' },
      })
    await plan()
    expect(await remark()).toMatchObject({ assigneeName: 'Rahim', deadline: '2027-01-10', overdue: false })

    const onHome = async () =>
      (await c.owner.call(insightsApi.home)).attention.find((a) => a.kind === 'open_remarks')
    expect(await onHome()).toMatchObject({ params: { count: 1, overdue: 0 }, link: '/compliance/inspection' })
    t.clock.set('2027-01-12T10:00:00+04:00')
    expect(await onHome()).toMatchObject({ params: { count: 1, overdue: 1 } })

    const photo = await t.as(c, (ctx) =>
      saveFile(ctx, {
        data: Buffer.from('%PDF-1.4'),
        mime: 'application/pdf',
        name: 'r.pdf',
        origin: 'document',
        isPublic: false,
      }),
    )
    await c.owner.call(complianceApi.closeViolation, {
      params: { id },
      body: { note: 'Seal replaced', proofIds: [photo.id] },
    })
    expect(await onHome()).toBeUndefined()
    await expect(plan()).rejects.toMatchObject({ code: 'already_closed' })
  })

  it('read a photo of the paper behind the company AI account, and save nothing by themselves', async () => {
    t.clock.set('2027-01-05T10:00:00+04:00')
    const c = await t.company()
    const data = await sharp({ create: { width: 40, height: 60, channels: 3, background: '#fff' } })
      .png()
      .toBuffer()
    const file = await t.as(c, (ctx) =>
      saveFile(ctx, { data, mime: 'image/png', name: 'report.png', origin: 'document', isPublic: false }),
    )
    // Without an AI account there is no reading, and typing still works.
    await expect(c.owner.call(complianceApi.readReport, { body: { fileId: file.id } })).rejects.toThrow()
    await switchOn(c.owner)
    const s = standIn(() => ({
      json: {
        text: 'Torn door seal. Replace by 10/01/2027.',
        authority: 'Dubai Municipality',
        visitedOn: '2027-01-04',
        grade: 'B',
        score: '',
        remarks: [
          { text: 'Torn door seal', severity: 'major', deadline: '2027-01-10' },
          { text: 'Dusty shelf', severity: 'odd', deadline: 'soon' },
        ],
      },
    }))
    setAiFetch(s.fetcher)
    const { id } = await c.owner.call(complianceApi.readReport, { body: { fileId: file.id } })
    await runAiJobs(t.app.services)
    const reading = await c.owner.call(complianceApi.reportReading, { params: { id } })
    expect(s.asked).toHaveLength(1)
    expect(reading).toMatchObject({
      status: 'done',
      result: {
        authority: 'Dubai Municipality',
        visitedOn: '2027-01-04',
        score: null,
        remarks: [
          { text: 'Torn door seal', severity: 'major', deadline: '2027-01-10' },
          // What is not one of the choices or a real date is left for the person to fill.
          { text: 'Dusty shelf', severity: 'minor', deadline: null },
        ],
      },
    })
    expect(await c.owner.call(complianceApi.visits)).toEqual([])
  })
})
