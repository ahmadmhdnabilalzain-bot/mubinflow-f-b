import { type ComponentType, lazy, type ReactNode, Suspense } from 'react'
import { createBrowserRouter, type RouteObject } from 'react-router'
import { useVenueLink } from '@/entities/server'
import { useSession } from '@/entities/session'
import { useT } from '@/shared/i18n'
import type { PageRoute } from '@/shared/lib/route'
import { EmptyState, LinkButton, Loading } from '@/shared/ui'
import { ConsoleLayout } from './layouts/console-layout.tsx'
import { PosLayout } from './layouts/pos-layout.tsx'
import { PrintLayout } from './layouts/print-layout.tsx'
import { PublicLayout } from './layouts/public-layout.tsx'

const files = import.meta.glob<PageRoute>('../pages/**/route.ts', { eager: true, import: 'default' })
export const pageRoutes: PageRoute[] = Object.values(files)

function Allowed({ route, children }: { route: PageRoute; children: ReactNode }) {
  const t = useT('common')
  const { can, canForAll } = useSession()
  const { permission, wholeCompany, sharedEdit } = route
  if (permission && !can(permission)) return <EmptyState title={t('errors.forbidden')} />
  if (permission && wholeCompany && !canForAll(permission)) {
    return <EmptyState title={t('errors.all_branches_needed')} />
  }
  return (
    <>
      {sharedEdit && can(sharedEdit) && !canForAll(sharedEdit) && (
        <p role="note" className="mb-4 rounded-card border border-line bg-sunken p-4 text-ink-soft">
          {t('shared_notice')}
        </p>
      )}
      {children}
    </>
  )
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
    element: route.permission ? <Allowed route={route}>{page}</Allowed> : page,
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
