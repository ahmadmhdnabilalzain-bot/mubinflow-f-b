import { type AppModule, onArrival } from '../../platform/module.ts'
import { identityRoutes } from './http/routes.ts'

export {
  describeAction,
  describeApproval,
  describedApprovals,
  type Subject,
} from './application/approval-requests.ts'
/** The only file other modules may import from identity. */
export {
  assertSelling,
  createBranch,
  getBranch,
  getCompany,
  listBranches,
  listBrands,
  markSetupComplete,
  updateBranch,
  updateCompany,
} from './application/branches.ts'
export { closeCompany } from './application/closing.ts'
export { accountsThere, allCompanyIds, isDemoCompany, markAsDemo } from './application/demo.ts'
export {
  createDevice,
  getDevice,
  listDevices,
  pinHolder,
  restartScreen,
  revokeDevice,
} from './application/devices.ts'
export { attempt, clearFailures, forgive } from './application/guard.ts'
export { entityAt, listBranchEntities, listLegalEntities } from './application/legal-entities.ts'
export { recoverFromServer } from './application/recovery.ts'
export { connectedScreens } from './application/screens.ts'
export { createCompany } from './application/sign-up.ts'
export { pairHere, setScreenKind } from './application/spare-screen.ts'
export {
  anotherMay,
  colleaguesWho,
  createUser,
  listNames,
  listUsers,
  mayWorkAt,
  ownerOf,
  setOwnerSignIn,
  updateUser,
} from './application/users.ts'
export {
  type PasswordResetMessage,
  type PasswordResetSender,
  setPasswordResetSender,
} from './infrastructure/reset-sender.ts'

export const identityModule: AppModule = {
  name: 'identity',
  routes: identityRoutes,
  handlers: [
    // A question or its answer from the other server: the screens waiting for it look again.
    onArrival(['identity.approval_request'], 'identity.approvals_arrived', async (ctx) => {
      await ctx.live('approvals', { branchId: null })
    }),
  ],
}
