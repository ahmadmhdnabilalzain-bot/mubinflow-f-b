import { IMPORT_FIELDS, type ImportField, type ItemDetail } from '@mubinflow/contracts'
import type { Ctx } from '../../../../platform/context.ts'
import {
  createMenu,
  getItem,
  importItems,
  listMenus,
  setItemStatus,
  setMenuStatus,
  updateItem,
} from '../../../catalog/index.ts'
import { listBrands } from '../../../identity/index.ts'
import type { Importer, Written } from './types.ts'

const isField = (key: string): key is ImportField => (IMPORT_FIELDS as readonly string[]).includes(key)

/** The menu goes through the catalog's own import, so a dish from here is checked like any other. */
export const menuImporter: Importer = {
  permission: 'catalog.manage_menu',

  async run(ctx, input) {
    const rows = input.rows.map((cells) =>
      Object.fromEntries(Object.entries(cells).filter(([key, value]) => isField(key) && value.trim())),
    )
    const written: Written[] = []
    const menus = await listMenus(ctx)
    const chosen = menus.find((m) => m.id === input.menuId)
    const brandId = chosen?.brandId ?? (await listBrands(ctx))[0]?.id ?? ''
    let menuId = chosen?.id ?? null
    // Dishes with sections need a menu to stand on. A new one stays a draft until the owner has looked at it.
    if (!menuId && rows.some((r) => r.section)) {
      const made = await createMenu(ctx, {
        brandId,
        ...(input.fileName.startsWith('sample:')
          ? { name: 'Sample menu', nameAr: 'قائمة تجريبية' }
          : { name: 'Imported menu', nameAr: 'القائمة المستوردة' }),
        channels: [],
        branchIds: null,
        schedule: null,
      })
      menuId = made.id
      written.push({ what: 'menu', recordId: made.id, name: 'Imported menu', action: 'created' })
    }
    const names = new Map<number, string>()
    const result = await importItems(
      ctx,
      { brandId, menuId, apply: true, rows },
      async ({ row, id, before }) => {
        const name = rows[row - 1]?.name ?? before?.name ?? ''
        names.set(row, name)
        written.push({
          what: 'item',
          recordId: id,
          name,
          action: before ? 'updated' : 'created',
          data: before ? { before } : {},
        })
      },
    )
    // A menu made for rows that all failed would be an empty shell.
    const kept = written.some((w) => w.what === 'item') ? written : []
    return { rows: result.rows, written: kept }
  },

  async undo(ctx: Ctx, change) {
    if (change.what === 'menu') {
      await setMenuStatus(ctx, change.recordId, 'archived')
      return 'removed'
    }
    if (change.action === 'created') {
      // Archived and not deleted: what was sold keeps its name.
      await setItemStatus(ctx, change.recordId, 'archived')
      return 'removed'
    }
    const { id: _, status: __, version: ___, placements: ____, ...before } = change.data.before as ItemDetail
    await getItem(ctx, change.recordId)
    await updateItem(ctx, change.recordId, before)
    return 'restored'
  },
}
