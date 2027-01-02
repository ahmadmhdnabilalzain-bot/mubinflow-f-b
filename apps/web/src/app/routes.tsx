import { featureOfPage } from '@mubinflow/contracts'
import { type ComponentType, lazy, type ReactNode, Suspense } from 'react'
import { createBrowserRouter, Navigate, type RouteObject } from 'react-router'
import { useHasFeature } from '@/entities/account'
import { useVenueLink } from '@/entities/server'
import { useSession } from '@/entities/session'
import { useT } from '@/shared/i18n'
import { fitsVenue, type PageRoute } from '@/shared/lib/route'
import { EmptyState, LinkButton, Loading } from '@/shared/ui'
import { ConsoleLayout } from './layouts/console-layout.tsx'
import { OperatorLayout } from './layouts/operator-layout.tsx'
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

/** A pack's page says so in a branch it is not made for. */
function ForVenue({ route, children }: { route: PageRoute; children: ReactNode }) {
  const t = useT('common')
  const { branch, me } = useSession()
  if (fitsVenue(route, branch, me.branches.length)) return children
  if (route.elsewhere) return <Navigate to={route.elsewhere} replace />
  return <EmptyState title={t('errors.pack_off')} />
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

/** A page of something the plan does not include says so, and who can change it. */
function InPlan({ path, children }: { path: string; children: ReactNode }) {
  const t = useT('common')
  const has = useHasFeature()
  const { can } = useSession()
  if (has(featureOfPage(path))) return children
  return (
    <EmptyState
      title={t('errors.not_in_plan')}
      action={
        can('operator.manage_subscription') && (
          <LinkButton to="/settings/subscription">{t('plan.see')}</LinkButton>
        )
      }
    />
  )
}

const SIGNED_IN: readonly PageRoute['area'][] = ['console', 'pos', 'print']

function toRoute(route: PageRoute): RouteObject {
  const Page: ComponentType = lazy(route.page)
  const loaded = (
    <Suspense fallback={<Loading />}>
      <Page />
    </Suspense>
  )
  const whole = route.only === 'cloud' ? <InTheCloud path={route.path}>{loaded}</InTheCloud> : loaded
  // What fits the plan and the kind of branch is asked of somebody signed in. Guests' pages have nobody to ask.
  const signedIn = SIGNED_IN.includes(route.area)
  const planned = signedIn && featureOfPage(route.path) ? <InPlan path={route.path}>{whole}</InPlan> : whole
  const page =
    signedIn && (route.venues || route.group || route.needsTables) ? (
      <ForVenue route={route}>{planned}</ForVenue>
    ) : (
      planned
    )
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
  { element: <OperatorLayout />, children: inArea('operator') },
  { path: '*', element: <NotFound /> },
])
