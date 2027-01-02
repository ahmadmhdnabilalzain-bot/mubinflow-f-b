import { identityApi } from '@mubinflow/contracts'
import type { Implement } from '../../../platform/http.ts'
import { listAudit, listNotifications, readNotifications } from '../application/activity.ts'
import {
  askApproval,
  collectApproval,
  decideApproval,
  waitingApprovals,
} from '../application/approval-requests.ts'
import { createBranch, saveBrand, updateBranch, updateCompany } from '../application/branches.ts'
import { addCard, cardLogin, listCards, removeCard } from '../application/cards.ts'
import {
  approve,
  createDevice,
  deviceStaff,
  listDevices,
  pairDevice,
  pinLogin,
  restartScreen,
  revokeDevice,
} from '../application/devices.ts'
import {
  listBranchEntities,
  listLegalEntities,
  moveBranch,
  saveLegalEntity,
} from '../application/legal-entities.ts'
import { confirmTwoStep, getMe, saveSecurity, setLanguage, signOut, startTwoStep } from '../application/me.ts'
import {
  newRecoveryCodes,
  recover,
  recoveryStatus,
  requestPasswordReset,
  resetPassword,
  resetTwoStep,
} from '../application/recovery.ts'
import { settingChanges, takeBack } from '../application/setting-changes.ts'
import { signIn } from '../application/sign-in.ts'
import { signUp } from '../application/sign-up.ts'
import { createUser, listRoles, listUsers, saveRole, updateUser } from '../application/users.ts'

export function identityRoutes(implement: Implement): void {
  implement.public(identityApi.signUp, (ctx, { body }) => signUp(ctx, body))
  implement.public(identityApi.login, (ctx, { body }) => signIn(ctx, body))
  implement.public(identityApi.requestPasswordReset, (ctx, { body }) => requestPasswordReset(ctx, body.email))
  implement.public(identityApi.resetPassword, (ctx, { body }) => resetPassword(ctx, body))
  implement.public(identityApi.recover, (ctx, { body }) => recover(ctx, body))
  implement.public(identityApi.pairDevice, (ctx, { body }) => pairDevice(ctx, body.code))

  implement(identityApi.logout, (ctx) => signOut(ctx))
  implement(identityApi.me, (ctx) => getMe(ctx))
  implement(identityApi.setLanguage, (ctx, { body }) => setLanguage(ctx, body.language))
  implement(identityApi.startTwoStep, (ctx) => startTwoStep(ctx))
  implement(identityApi.confirmTwoStep, (ctx, { body }) => confirmTwoStep(ctx, body))

  implement(identityApi.recoveryStatus, (ctx) => recoveryStatus(ctx))
  implement(identityApi.newRecoveryCodes, (ctx, { body }) => newRecoveryCodes(ctx, body.password))
  implement(identityApi.resetTwoStep, (ctx, { params }) => resetTwoStep(ctx, params.id))

  implement(identityApi.legalEntities, async (ctx) => ({
    entities: await listLegalEntities(ctx),
    moves: await listBranchEntities(ctx),
  }))
  implement(identityApi.saveLegalEntity, (ctx, { params, body }) => saveLegalEntity(ctx, params.id, body))
  implement(identityApi.moveBranch, async (ctx, { params, body }) => {
    await moveBranch(ctx, params.id, body)
    return { ok: true as const }
  })
  implement(identityApi.updateCompany, (ctx, { body }) => updateCompany(ctx, body))
  implement(identityApi.saveSecurity, (ctx, { body }) => saveSecurity(ctx, body))
  implement(identityApi.createBranch, (ctx, { body }) => createBranch(ctx, body))
  implement(identityApi.updateBranch, (ctx, { params, body }) => updateBranch(ctx, params.id, body))
  implement(identityApi.saveBrand, (ctx, { params, body }) => saveBrand(ctx, params.id, body))

  implement(identityApi.listUsers, (ctx) => listUsers(ctx))
  implement(identityApi.createUser, (ctx, { body }) => createUser(ctx, body))
  implement(identityApi.updateUser, (ctx, { params, body }) => updateUser(ctx, params.id, body))
  implement(identityApi.listRoles, (ctx) => listRoles(ctx))
  implement(identityApi.saveRole, (ctx, { params, body }) => saveRole(ctx, params.id, body))

  implement(identityApi.listDevices, (ctx) => listDevices(ctx))
  implement(identityApi.createDevice, (ctx, { body }) => createDevice(ctx, body))
  implement(identityApi.revokeDevice, (ctx, { params }) => revokeDevice(ctx, params.id))
  implement(identityApi.restartScreen, (ctx, { params }) => restartScreen(ctx, params.id))
  implement(identityApi.deviceStaff, (ctx) => deviceStaff(ctx))
  implement(identityApi.pinLogin, (ctx, { body }, http) => pinLogin(ctx, body, http))
  implement(identityApi.cardLogin, (ctx, { body }, http) => cardLogin(ctx, body.code, http))
  implement(identityApi.listCards, (ctx, { params }) => listCards(ctx, params.id))
  implement(identityApi.addCard, (ctx, { params, body }) => addCard(ctx, params.id, body))
  implement(identityApi.removeCard, (ctx, { params }) => removeCard(ctx, params.id))
  implement(identityApi.approve, (ctx, { body }) => approve(ctx, body))
  implement(identityApi.askApproval, (ctx, { body }) => askApproval(ctx, body))
  implement(identityApi.waitingApprovals, (ctx) => waitingApprovals(ctx))
  implement(identityApi.decideApproval, (ctx, { params, body }) =>
    decideApproval(ctx, params.id, body.approve),
  )
  implement(identityApi.collectApproval, (ctx, { params }) => collectApproval(ctx, params.id))

  implement(identityApi.settingChanges, (ctx) => settingChanges(ctx))
  implement(identityApi.takeBackSetting, async (ctx, { params }) => {
    await takeBack(ctx, params.id)
    return { ok: true as const }
  })
  implement(identityApi.listAudit, (ctx, { query }) => listAudit(ctx, query))
  implement(identityApi.listNotifications, (ctx, { query }) => listNotifications(ctx, query))
  implement(identityApi.readNotifications, (ctx, { body }) => readNotifications(ctx, body.ids))
}
