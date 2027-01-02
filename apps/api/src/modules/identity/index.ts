import type { AppModule } from '../../platform/module.ts'
import { identityRoutes } from './http/routes.ts'

/** The only file other modules may import from identity. */
export {
  createBranch,
  getBranch,
  getCompany,
  listBranches,
  listBrands,
  updateBranch,
} from './application/branches.ts'
export { createCompany } from './application/sign-up.ts'
export { listNames } from './application/users.ts'

export const identityModule: AppModule = { name: 'identity', routes: identityRoutes }
