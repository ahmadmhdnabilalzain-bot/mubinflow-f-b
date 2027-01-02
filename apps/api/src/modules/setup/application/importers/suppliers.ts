import { type Supplier, SupplierInput } from '@mubinflow/contracts'
import { listSuppliers, saveSupplier } from '../../../purchasing/index.ts'
import { plain, readDate, readNumber, same } from '../../domain/parse.ts'
import { bad, eachRow, type Importer, onceEach, type Written } from './types.ts'

const TEXT = ['name', 'nameAr', 'contactName', 'phone', 'email', 'trn', 'licenceNo'] as const

export const supplierImporter: Importer = {
  permission: 'purchasing.suppliers',

  async run(ctx, input) {
    const written: Written[] = []
    const known = new Map(
      (await listSuppliers(ctx)).filter((s) => s.status === 'active').map((s) => [same(s.name), s]),
    )
    const once = onceEach('name')
    const rows = await eachRow(
      ctx,
      input,
      (c) => c.name ?? '',
      async (cells) => {
        const name = plain(cells.name)
        if (!name) throw bad('name', 'needed')
        once(same(name))
        // Empty cells keep what is already known.
        const given: Record<string, unknown> = {}
        for (const key of TEXT) if (plain(cells[key])) given[key] = plain(cells[key])
        const expires = readDate(cells.licenceExpiresOn)
        if (expires === null) throw bad('licenceExpiresOn', 'not_a_date')
        if (expires) given.licenceExpiresOn = expires
        const terms = readNumber(cells.termsDays)
        if (terms !== undefined) {
          if (!Number.isInteger(terms)) throw bad('termsDays', 'not_a_number')
          given.termsDays = terms
        }
        const found = known.get(same(name))
        const id = found?.id ?? ctx.newId()
        const saved = await saveSupplier(ctx, id, SupplierInput.parse({ ...found, ...given }))
        written.push({
          what: 'supplier',
          recordId: id,
          name: saved.name,
          action: found ? 'updated' : 'created',
          data: found ? { before: found } : {},
        })
        return found ? 'update' : 'create'
      },
    )
    return { rows, written }
  },

  async undo(ctx, change) {
    if (change.action === 'updated') {
      await saveSupplier(ctx, change.recordId, SupplierInput.parse(change.data.before as Supplier))
      return 'restored'
    }
    const now = (await listSuppliers(ctx)).find((s) => s.id === change.recordId)
    if (now && now.status === 'active') {
      await saveSupplier(ctx, change.recordId, SupplierInput.parse({ ...now, status: 'archived' }))
    }
    return 'removed'
  },
}
