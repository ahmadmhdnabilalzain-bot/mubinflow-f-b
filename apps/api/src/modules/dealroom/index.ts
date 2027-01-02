import type { AppModule } from '../../platform/module.ts'
import { dealroomFiles, dealroomRoutes } from './http/routes.ts'

export const dealroomModule: AppModule = {
  name: 'dealroom',
  routes: dealroomRoutes,
  rawRoutes: dealroomFiles,
}
