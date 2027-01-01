import { floorApi } from '@mubinflow/contracts'
import type { AppModule } from '../../platform/module.ts'
import { listTables } from './application/tables.ts'

/** The only file other modules may import from floor. */
export { listTables } from './application/tables.ts'

export const floorModule: AppModule = {
  name: 'floor',
  routes(implement) {
    implement(floorApi.listTables, listTables)
  },
}
