import type { Permission, VenueType } from '@mubinflow/contracts'
import type { LucideIcon } from 'lucide-react'
import type { ComponentType } from 'react'

export const NAV_GROUPS = [
  /** Above all groups, without a heading. */
  'top',
  'sell',
  'menu',
  'guests',
  'stock',
  'money',
  'team',
  'compliance',
  'reports',
  'settings',
] as const
export type NavGroup = (typeof NAV_GROUPS)[number]

export interface PageRoute {
  /**
   * console: owner and manager screens with the side menu. pos: full-screen till, waiter, kitchen and door screens.
   * print: a bare sheet for paper, such as table cards. Signed in, no menus.
   * guest: opened by guests without signing in. operator: the product's own staff. public: sign-in and similar.
   */
  area: 'console' | 'pos' | 'print' | 'guest' | 'operator' | 'public'
  /** Without the leading slash. May contain :params. */
  path: string
  /** About the whole company, so it is worked on in the cloud. A venue's own server says so and hides the menu entry. */
  only?: 'cloud'
  /** Only for these kinds of venue. In every other branch the page and its menu entry do not exist. */
  venues?: readonly VenueType[]
  /** About tables, which a venue that only cooks for delivery does not have. */
  needsTables?: boolean
  /** Where somebody is sent instead, when this page is not for their venue. */
  elsewhere?: string
  /** Only for companies with more than one branch. */
  group?: boolean
  /** Hides the page and its menu entry from people without it. */
  permission?: Permission
  /** The whole page is about what all branches share: hidden from somebody who holds `permission` in one branch only. */
  wholeCompany?: boolean
  /** Some of the page changes what all branches share. Somebody with rights in one branch is told why it will not work. */
  sharedEdit?: Permission
  /** Adds an entry to the side menu. The label is a text key such as "identity:people.title". */
  nav?: {
    group: NavGroup
    label: string
    icon: LucideIcon
    order: number
    /** Something small beside the label, such as a count of what is unread. Shown beside a folded group too. */
    badge?: ComponentType
    /** Used all through a shift: stays at the top, outside its group, when the menu folds. */
    pinned?: boolean
  }
  page: () => Promise<{ default: ComponentType }>
}

/** Each page folder has a route.ts that default-exports this. Pages are found automatically. */
/** Whether a page belongs in the branch somebody is working in. */
export const hasTables = (branch: { venueTypes: readonly VenueType[] }): boolean =>
  branch.venueTypes.some((v) => v !== 'cloud_kitchen')

export const fitsVenue = (
  route: Pick<PageRoute, 'venues' | 'group' | 'needsTables'>,
  branch: { venueTypes: readonly VenueType[] },
  branches: number,
): boolean =>
  (!route.venues || route.venues.some((v) => branch.venueTypes.includes(v))) &&
  (!route.group || branches > 1) &&
  (!route.needsTables || hasTables(branch))

export const defineRoute = (route: PageRoute): PageRoute => route
