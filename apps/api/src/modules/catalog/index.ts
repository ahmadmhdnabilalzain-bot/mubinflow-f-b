import { catalogApi } from '@mubinflow/contracts'
import type { AppModule } from '../../platform/module.ts'
import { itemIndex } from './application/item-index.ts'
import { sellableMenu } from './application/sellable-menu.ts'

/** The only file other modules may import from catalog. */
export { itemIndex } from './application/item-index.ts'
export {
  type ResolvedLine,
  type ResolvedOption,
  type ResolvedPart,
  resolveLines,
} from './application/resolve-lines.ts'
export { sellableMenu } from './application/sellable-menu.ts'
export type { LineRequest } from './domain/selection.ts'

export const catalogModule: AppModule = {
  name: 'catalog',
  routes(implement) {
    implement(catalogApi.itemIndex, itemIndex)
    implement(catalogApi.sellableMenu, (ctx, { query }) => sellableMenu(ctx, query))
  },
}
