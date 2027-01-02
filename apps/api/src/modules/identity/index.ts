import type { AppModule } from '../../platform/module.ts'
import { identityRoutes } from './http/routes.ts'

export {
  getBranch,
  getCompany,
  listBranches,
  listBrands,
  updateBranch,
  updateCompany,
} from './application/branches.ts'
/** The only file other modules may import from identity. */
export { closeCompany } from './application/closing.ts'
export { clearFailures, noteFailure, refuseIfGuessing } from './application/guard.ts'
export { createCompany } from './application/sign-up.ts'
export { listNames, ownerOf, setOwnerSignIn } from './application/users.ts'

export const identityModule: AppModule = { name: 'identity', routes: identityRoutes }
