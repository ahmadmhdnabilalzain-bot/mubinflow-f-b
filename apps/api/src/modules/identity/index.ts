import type { AppModule } from '../../platform/module.ts'
import { identityRoutes } from './http/routes.ts'

/** The only file other modules may import from identity. */
export { getBranch, getCompany, listBranches, listBrands, markSetupComplete } from './application/branches.ts'
export { listDevices } from './application/devices.ts'
export { createCompany } from './application/sign-up.ts'
export { createUser, listNames, listUsers, updateUser } from './application/users.ts'

export const identityModule: AppModule = { name: 'identity', routes: identityRoutes }
