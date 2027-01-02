import { featureOfPage } from '@mubinflow/contracts'
import { type ComponentType, lazy, type ReactNode, Suspense } from 'react'
import { createBrowserRouter, matchPath, Navigate, type RouteObject } from 'react-router'
import { useHasFeature } from '@/entities/account'
import { useVenueLink } from '@/entities/server'
import { useSession } from '@/entities/session'
import { helpId, PageHelp } from '@/features/help/page-help.tsx'
import { useT } from '@/shared/i18n'
import { fitsVenue, type PageRoute } from '@/shared/lib/route'
import { EmptyState, LinkButton, Loading } from '@/shared/ui'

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

function toRoute(route: PageRoute): RouteObject {
  const Page: ComponentType = lazy(route.page)
  // Every page in the side menu of the office and the working screens has a few sentences of help.
  const helped = route.nav && (route.area === 'console' || route.area === 'pos')
  // Inside the Suspense, so that help appears with its page. The key makes each page start with its own.
  const loaded = (
    <Suspense fallback={<Loading />}>
      {helped ? (
        <PageHelp key={route.path} id={helpId(route)} fill={route.area === 'pos'}>
          <Page />
        </PageHelp>
      ) : (
        <Page />
      )}
    </Suspense>
  )
  const whole = route.only === 'cloud' ? <InTheCloud path={route.path}>{loaded}</InTheCloud> : loaded
  // Only signed-in screens know the plan. A guest's or supplier's page has nobody signed in to ask.
  const signedIn = route.area === 'console' || route.area === 'pos' || route.area === 'print'
  const planned = signedIn && featureOfPage(route.path) ? <InPlan path={route.path}>{whole}</InPlan> : whole
  const page =
    route.venues || route.group || route.needsTables ? <ForVenue route={route}>{planned}</ForVenue> : planned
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
  area('operator', async () => (await import('./layouts/operator-layout.tsx')).OperatorLayout),
  { path: '*', element: <NotFound /> },
])
