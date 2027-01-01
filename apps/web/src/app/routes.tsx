import { type ComponentType, lazy, type ReactNode, Suspense } from 'react'
import { createBrowserRouter, type RouteObject } from 'react-router'
import { useSession } from '@/entities/session'
import { useT } from '@/shared/i18n'
import type { PageRoute } from '@/shared/lib/route'
import { EmptyState, Loading } from '@/shared/ui'
import { ConsoleLayout } from './layouts/console-layout.tsx'
import { PosLayout } from './layouts/pos-layout.tsx'
import { PrintLayout } from './layouts/print-layout.tsx'
import { PublicLayout } from './layouts/public-layout.tsx'

const files = import.meta.glob<PageRoute>('../pages/**/route.ts', { eager: true, import: 'default' })
export const pageRoutes: PageRoute[] = Object.values(files)

function Allowed({
  permission,
  children,
}: {
  permission: NonNullable<PageRoute['permission']>
  children: ReactNode
}) {
  const t = useT('common')
  return useSession().can(permission) ? children : <EmptyState title={t('errors.forbidden')} />
}

function toRoute(route: PageRoute): RouteObject {
  const Page: ComponentType = lazy(route.page)
  const page = (
    <Suspense fallback={<Loading />}>
      <Page />
    </Suspense>
  )
  return {
    path: `/${route.path}`,
    element: route.permission ? <Allowed permission={route.permission}>{page}</Allowed> : page,
  }
}

const inArea = (area: PageRoute['area']) => pageRoutes.filter((r) => r.area === area).map(toRoute)

function NotFound() {
  const t = useT('common')
  return (
    <main className="p-8">
      <EmptyState title={t('errors.not_found')} />
    </main>
  )
}

export const router = createBrowserRouter([
  { element: <ConsoleLayout />, children: inArea('console') },
  { element: <PosLayout />, children: inArea('pos') },
  { element: <PrintLayout />, children: inArea('print') },
  { element: <PublicLayout />, children: inArea('public') },
  ...inArea('guest'),
  ...inArea('operator'),
  { path: '*', element: <NotFound /> },
])
