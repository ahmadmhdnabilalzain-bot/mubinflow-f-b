import type { TestApp, TestCompany } from './harness.ts'

/** Tables T1 to T6 in a dining room and a bar seat, for tests of modules that seat people. */
export async function seedTables(
  t: Pick<TestApp, 'as'>,
  company: Pick<TestCompany, 'companyId' | 'branchId'>,
) {
  return t.as(company, async (ctx) => {
    const { companyId, branchId } = company
    const ids: Record<string, string> = {}
    const area = async (name: string, nameAr: string, position: number, tables: string[], kind = 'table') => {
      const areaId = ctx.newId()
      await ctx.tx
        .insertInto('floor.area')
        .values({ id: areaId, companyId, branchId, name, nameAr, position })
        .execute()
      for (const table of tables) {
        const id = ctx.newId()
        ids[table] = id
        await ctx.tx
          .insertInto('floor.diningTable')
          .values({
            id,
            companyId,
            branchId,
            areaId,
            name: table,
            seats: kind === 'table' ? 4 : 1,
            kind: kind as 'table',
            qrToken: `token-${id}`,
          })
          .execute()
      }
    }
    await area('Dining room', 'صالة الطعام', 0, ['T1', 'T2', 'T3', 'T4', 'T5', 'T6'])
    await area('Bar', 'البار', 1, ['B1', 'B2'], 'bar_seat')
    return ids as Record<'T1' | 'T2' | 'T3' | 'T4' | 'T5' | 'T6' | 'B1' | 'B2', string>
  })
}
