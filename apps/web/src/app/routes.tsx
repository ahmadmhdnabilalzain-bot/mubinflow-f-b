import { type ComponentType, lazy, type ReactNode, Suspense } from 'react'
import { createBrowserRouter, matchPath, type RouteObject } from 'react-router'
import { useVenueLink } from '@/entities/server'
import { useSession } from '@/entities/session'
import { useT } from '@/shared/i18n'
import type { PageRoute } from '@/shared/lib/route'
import { EmptyState, LinkButton, Loading } from '@/shared/ui'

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

/** On a venue's own server, a page about the whole company sends people to the cloud. */
function InTheCloud({ path, children }: { path: string; children: ReactNode }) {
  const t = useT('common')
  const venue = useVenueLink()
  if (!venue) return children
  return (
    <EmptyState
      title={t('cloud.title')}
      body={t('cloud.body')}
      action={venue.cloudUrl && <LinkButton to={`${venue.cloudUrl}/${path}`}>{t('cloud.open')}</LinkButton>}
    />
  )
}

function toRoute(route: PageRoute): RouteObject {
  const Page: ComponentType = lazy(route.page)
  const loaded = (
    <Suspense fallback={<Loading />}>
      <Page />
    </Suspense>
  )
  const page = route.only === 'cloud' ? <InTheCloud path={route.path}>{loaded}</InTheCloud> : loaded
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

/** The frame around the pages of one area, fetched when a page of that area is first opened. */
function area(name: PageRoute['area'], layout: () => Promise<ComponentType>): RouteObject {
  return { lazy: { Component: layout }, HydrateFallback: Loading, children: inArea(name) }
}

// The frame and the page of the address opened are fetched side by side, not one after the other.
pageRoutes
  .find((route) => matchPath(`/${route.path}`, location.pathname))
  ?.page()
  // A failure shows when the page is rendered, which asks again.
  .catch(() => undefined)

export const router = createBrowserRouter([
  area('console', async () => (await import('./layouts/console-layout.tsx')).ConsoleLayout),
  area('pos', async () => (await import('./layouts/pos-layout.tsx')).PosLayout),
  area('print', async () => (await import('./layouts/print-layout.tsx')).PrintLayout),
  area('public', async () => (await import('./layouts/public-layout.tsx')).PublicLayout),
  ...inArea('guest'),
  ...inArea('operator'),
  { path: '*', element: <NotFound /> },
])
