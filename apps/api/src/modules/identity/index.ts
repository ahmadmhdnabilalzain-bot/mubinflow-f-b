import type { AppModule } from '../../platform/module.ts'
import { identityRoutes } from './http/routes.ts'

/** The only file other modules may import from identity. */
export {
  assertSelling,
  getBranch,
  getCompany,
  listBranches,
  listBrands,
} from './application/branches.ts'
export { recoverFromServer } from './application/recovery.ts'
export { createCompany } from './application/sign-up.ts'
export { listNames } from './application/users.ts'
export {
  type PasswordResetMessage,
  type PasswordResetSender,
  setPasswordResetSender,
} from './infrastructure/reset-sender.ts'

export const identityModule: AppModule = { name: 'identity', routes: identityRoutes }
