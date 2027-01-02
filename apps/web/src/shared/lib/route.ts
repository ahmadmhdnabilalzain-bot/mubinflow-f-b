import type { Permission } from '@mubinflow/contracts'
import type { LucideIcon } from 'lucide-react'
import type { ComponentType } from 'react'

export const NAV_GROUPS = [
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

export interface PageRoute {
  /**
   * console: owner and manager screens with the side menu. pos: full-screen till, waiter, kitchen and door screens.
   * print: a bare sheet for paper, such as table cards. Signed in, no menus.
   * guest: opened by guests without signing in. operator: the product's own staff. public: sign-in and similar.
   */
  area: 'console' | 'pos' | 'print' | 'guest' | 'operator' | 'public'
  /** Without the leading slash. May contain :params. */
  path: string
  /** Hides the page and its menu entry from people without it. */
  permission?: Permission
  /** Adds an entry to the side menu. The label is a text key such as "identity:people.title". */
  nav?: {
    group: (typeof NAV_GROUPS)[number]
    label: string
    icon: LucideIcon
    order: number
    /** Something small beside the label, such as a count of what is unread. */
    badge?: ComponentType
  }
  page: () => Promise<{ default: ComponentType }>
}

/** Each page folder has a route.ts that default-exports this. Pages are found automatically. */
export const defineRoute = (route: PageRoute): PageRoute => route
