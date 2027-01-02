import { operatorAuthApi, operatorStaffApi } from '@mubinflow/contracts'
import type { Implement } from '../../../platform/http.ts'
import { operatorEnrol, operatorLogin } from '../application/sign-in.ts'
import * as staff from '../application/staff.ts'
import { forStaff, onlyInCloud } from './staff-route.ts'

export function operatorRoutes(implement: Implement): void {
  const console = forStaff(implement)

  implement.public(operatorAuthApi.operatorLogin, (ctx, { body }) => {
    onlyInCloud(ctx.services.config.nodeKind)
    return operatorLogin(ctx, body)
  })
  implement.public(operatorAuthApi.operatorEnrol, (ctx, { body }) => {
    onlyInCloud(ctx.services.config.nodeKind)
    return operatorEnrol(ctx, body)
  })

  console(operatorStaffApi.operatorLogout, (ctx) => staff.signOut(ctx))
  console(operatorStaffApi.operatorMe, (ctx) => staff.me(ctx))
  console(operatorStaffApi.changeOperatorPassword, (ctx, { body }) => staff.changePassword(ctx, body))
  console(operatorStaffApi.listStaff, (ctx) => staff.listStaff(ctx))
  console(operatorStaffApi.createStaff, (ctx, { body }) => staff.createStaff(ctx, body))
  console(operatorStaffApi.updateStaff, (ctx, { params, body }) => staff.updateStaff(ctx, params.id, body))
}
